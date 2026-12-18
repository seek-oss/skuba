import path from 'path';
import { pathToFileURL } from 'url';
import { inspect, isDeepStrictEqual } from 'util';

import * as Git from '@skuba-lib/api/git';
import fs from 'fs-extra';

import { isErrorWithCode } from '../../../../../../utils/error.js';
import { exec } from '../../../../../../utils/exec.js';
import { globFiles } from '../../../../../../utils/glob.js';
import { log } from '../../../../../../utils/logging.js';
import { patchPnpmWorkspace } from '../../../patchPnpmWorkspace.js';
import type { PatchFunction, PatchReturnType } from '../../index.js';
import { isPlainObject, serializeTsValue } from '../../serializeTs.js';

import {
  type MigratedConfig,
  type OxlintMigrateRunner,
  createOxlintMigrateRunner,
} from './oxlintMigrateDlx.js';

const GLOB_IGNORE = ['**/.git', '**/node_modules'];

const ESLINT_CONFIG_GLOB = '**/eslint.config.{js,cjs,mjs,ts,cts,mts}';

const OXLINT_CONFIG_FILENAMES = [
  'oxlint.config.ts',
  'oxlint.config.mts',
  '.oxlintrc.json',
  '.oxlintrc.jsonc',
];

const DEPENDENCIES_TO_REMOVE = ['eslint-config-skuba', 'eslint-plugin-skuba'];

const ESLINT_VSCODE_EXTENSION = 'dbaeumer.vscode-eslint';
const OXC_VSCODE_EXTENSION = 'oxc.oxc-vscode';

export const DEFAULT_OXLINT_CONFIG_TS = `import { defineConfig } from 'oxlint';
import skuba from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
});
`;

/**
 * Matches ESLint configs that only re-export the stock skuba config, such as
 * the one shipped in skuba's templates.
 */
const DEFAULT_ESLINT_CONFIG_PATTERNS = [
  /^export\s*\{\s*default\s*\}\s*from\s*(['"])(eslint-config-skuba|skuba\/config\/eslint(\.js)?)\1;?$/,
  /^module\.exports\s*=\s*require\(\s*(['"])(eslint-config-skuba|skuba\/config\/eslint(\.js)?)\1\s*\);?$/,
  /^import\s+(\w+)\s+from\s*(['"])eslint-config-skuba\2;?\s*export\s+default\s+(\1|\[\s*\.\.\.\1\s*,?\s*\]);?$/,
];

const stripComments = (contents: string) =>
  contents.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

export const isDefaultEslintConfig = (contents: string): boolean => {
  const normalised = stripComments(contents).trim();

  return DEFAULT_ESLINT_CONFIG_PATTERNS.some((pattern) =>
    pattern.test(normalised),
  );
};

type OxlintConfig = Record<string, unknown>;

/**
 * The JS plugin that `@oxlint/migrate` guesses for `eslint-js/*` rules. The
 * rules are already provided by `oxc-config-seek`, so drop the guess.
 */
const GUESSED_ESLINT_JS_PLUGIN = 'eslint-plugin-eslint-js';

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? (value as unknown[]) : [];

const stripGuessedJsPlugins = (config: Record<string, unknown>): void => {
  for (const target of [config, ...asArray(config.overrides)]) {
    if (isPlainObject(target) && Array.isArray(target.jsPlugins)) {
      target.jsPlugins = asArray(target.jsPlugins).filter(
        (plugin) => plugin !== GUESSED_ESLINT_JS_PLUGIN,
      );
    }
  }
};

/**
 * Cleans up `@oxlint/migrate` output before it is diffed.
 */
export const postProcessMigratedConfig = (
  config: OxlintConfig,
): OxlintConfig => {
  stripGuessedJsPlugins(config);
  return config;
};

type Rules = Record<string, unknown>;

type Override = {
  files: string[];
  [key: string]: unknown;
};

const SEVERITY_ALIASES = new Map<unknown, string>([
  [0, 'off'],
  ['allow', 'off'],
  [1, 'warn'],
  [2, 'error'],
  ['deny', 'error'],
]);

const normaliseRuleValue = (value: unknown): unknown => {
  const [severity, ...options] = Array.isArray(value)
    ? (value as unknown[])
    : [value];

  const normalisedSeverity = SEVERITY_ALIASES.get(severity) ?? severity;

  return options.length ? [normalisedSeverity, ...options] : normalisedSeverity;
};

/**
 * `@oxlint/migrate` omits a rule when a later config turns it off, so a rule
 * that is in the baseline but missing from the consumer config was turned off.
 */
const diffRules = (rules: Rules = {}, baseline: Rules = {}): Rules => {
  const consumerRules: Rules = {
    ...Object.fromEntries(Object.keys(baseline).map((name) => [name, 'off'])),
    ...rules,
  };

  return Object.fromEntries(
    Object.entries(consumerRules)
      .map(([name, value]) => [name, normaliseRuleValue(value)] as const)
      .filter(
        ([name, value]) =>
          !isDeepStrictEqual(
            value,
            normaliseRuleValue(baseline[name] ?? 'off'),
          ),
      ),
  );
};

const diffRecord = (
  record: unknown,
  baseline: unknown,
): Record<string, unknown> => {
  if (!isPlainObject(record)) {
    return {};
  }

  const baselineRecord = isPlainObject(baseline) ? baseline : {};

  return Object.fromEntries(
    Object.entries(record).filter(
      ([key, value]) => !isDeepStrictEqual(value, baselineRecord[key]),
    ),
  );
};

const diffArray = (values: unknown, baseline: unknown): unknown[] => {
  const baselineValues = asArray(baseline);

  return asArray(values).filter(
    (value) => !baselineValues.some((b) => isDeepStrictEqual(value, b)),
  );
};

const isEmpty = (value: unknown): boolean => {
  if (Array.isArray(value)) {
    return value.length === 0;
  }

  if (isPlainObject(value)) {
    return Object.keys(value).length === 0;
  }

  return value === undefined;
};

const nonEmpty = <T extends Record<string, unknown>>(record: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(record).filter(([, value]) => !isEmpty(value)),
  ) as Partial<T>;

/**
 * Merges overrides that target the same set of files, in order, so a
 * consumer's config can be compared against the baseline per file set.
 */
const mergeOverridesByFiles = (overrides: unknown) => {
  const merged = new Map<string, Override>();

  for (const override of asArray(overrides)) {
    if (!isPlainObject(override) || !Array.isArray(override.files)) {
      continue;
    }

    const key = JSON.stringify(override.files);
    const existing = merged.get(key) ?? { files: override.files as string[] };

    merged.set(key, {
      ...existing,
      ...override,
      rules: {
        ...(isPlainObject(existing.rules) ? existing.rules : {}),
        ...(isPlainObject(override.rules) ? override.rules : {}),
      },
      jsPlugins: [
        ...asArray(existing.jsPlugins),
        ...asArray(override.jsPlugins),
      ],
      plugins: [...asArray(existing.plugins), ...asArray(override.plugins)],
    });
  }

  return merged;
};

export type OxlintConfigDiff = {
  ignorePatterns: unknown[];
  settings: Record<string, unknown>;
  overrides: Override[];
};

/**
 * Returns the parts of a config scope that differ from the baseline scope, as
 * an override for `files`, or `undefined` when nothing differs.
 */
const diffScope = (
  files: string[],
  scope: Record<string, unknown>,
  base: Record<string, unknown> | undefined,
): Override | undefined => {
  const diff = nonEmpty({
    plugins: diffArray(scope.plugins, base?.plugins),
    jsPlugins: diffArray(scope.jsPlugins, base?.jsPlugins),
    env: diffRecord(scope.env, base?.env),
    globals: diffRecord(scope.globals, base?.globals),
    rules: diffRules(
      isPlainObject(scope.rules) ? scope.rules : {},
      isPlainObject(base?.rules) ? base.rules : {},
    ),
  });

  return Object.keys(diff).length ? { files, ...diff } : undefined;
};

/**
 * Computes the parts of a migrated consumer config that differ from the
 * migrated stock `eslint-config-skuba` config.
 */
export const diffOxlintConfig = (
  migrated: OxlintConfig,
  baseline: OxlintConfig,
): OxlintConfigDiff => {
  const m = migrated;
  const b = baseline;

  // Top-level rules in an extending config lose to the overrides of the config
  // it extends, so apply top-level changes through an override instead.
  const topLevel = diffScope(['**/*'], m, b);

  const baselineOverrides = mergeOverridesByFiles(b.overrides);
  const consumerOverrides = mergeOverridesByFiles(m.overrides);

  // Include baseline-only file sets, whose rules the consumer turned off.
  for (const [key, { files }] of baselineOverrides) {
    if (!consumerOverrides.has(key)) {
      consumerOverrides.set(key, { files });
    }
  }

  const overrides = [...consumerOverrides].flatMap(([key, override]) => {
    const diff = diffScope(
      override.files,
      override,
      baselineOverrides.get(key),
    );
    return diff ? [diff] : [];
  });

  return {
    ignorePatterns: diffArray(m.ignorePatterns, b.ignorePatterns),
    settings: diffRecord(m.settings, b.settings),
    overrides: [...(topLevel ? [topLevel] : []), ...overrides],
  };
};

export const buildOxlintConfigTs = (diff: OxlintConfigDiff): string => {
  const properties = nonEmpty({
    ignorePatterns: diff.ignorePatterns,
    settings: diff.settings,
    overrides: diff.overrides,
  });

  if (Object.keys(properties).length === 0) {
    return DEFAULT_OXLINT_CONFIG_TS;
  }

  const serialised = Object.entries(properties)
    .map(([key, value]) => `  ${key}: ${serializeTsValue(value, 1)},`)
    .join('\n');

  return `import { defineConfig } from 'oxlint';
import skuba from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
${serialised}
});
`;
};

const pathExists = async (filePath: string) => {
  try {
    await fs.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
};

const tryUnlink = async (filePath: string): Promise<void> => {
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (!isErrorWithCode(err, 'ENOENT')) {
      throw err;
    }
  }
};

const findEslintConfigs = async (root: string) => {
  const configs = await globFiles(ESLINT_CONFIG_GLOB, {
    cwd: root,
    exclude: GLOB_IGNORE,
  });

  const results = await Promise.all(
    configs.map(async (relativePath) => {
      const dir = path.dirname(path.join(root, relativePath));

      const hasOxlintConfig = (
        await Promise.all(
          OXLINT_CONFIG_FILENAMES.map((name) =>
            pathExists(path.join(dir, name)),
          ),
        )
      ).some(Boolean);

      if (hasOxlintConfig) {
        log.warn(
          `Skipping ${relativePath} as an Oxlint config already exists alongside it.`,
        );
        return null;
      }

      return { relativePath, filePath: path.join(root, relativePath), dir };
    }),
  );

  return results.filter((result) => result !== null);
};

type Migrator = {
  /** Migrates a consumer ESLint config and the stock skuba baseline. */
  migrate: (
    filePath: string,
  ) => Promise<{ migrated: MigratedConfig; baseline: MigratedConfig }>;
  cleanup: () => Promise<void>;
};

/**
 * Creates the dlx runner only when a custom config needs to be loaded, and
 * migrates the baseline at most once.
 */
const createMigrator = (root: string): Migrator => {
  let runner: Promise<OxlintMigrateRunner> | undefined;
  let baseline: Promise<MigratedConfig> | undefined;

  const getRunner = () => (runner ??= createOxlintMigrateRunner(root));

  const migrateSpecifier = async (specifier: string) => {
    const result = await (await getRunner()).migrate(specifier);

    return {
      ...result,
      config: postProcessMigratedConfig(result.config),
    };
  };

  return {
    migrate: async (filePath) => {
      // Run serially: both share one dlx install.
      baseline ??= migrateSpecifier('eslint-config-skuba');
      const baselineResult = await baseline;
      const migrated = await migrateSpecifier(pathToFileURL(filePath).href);

      return { migrated, baseline: baselineResult };
    },
    cleanup: async () => {
      if (runner) {
        await (await runner).cleanup();
      }
    },
  };
};

const migrateEslintConfig = async (
  {
    relativePath,
    filePath,
    dir,
  }: { relativePath: string; filePath: string; dir: string },
  migrator: Migrator,
) => {
  const contents = await fs.promises.readFile(filePath, 'utf8');

  let oxlintConfig = DEFAULT_OXLINT_CONFIG_TS;

  if (!isDefaultEslintConfig(contents)) {
    const { migrated, baseline } = await migrator.migrate(filePath);

    oxlintConfig = buildOxlintConfigTs(
      diffOxlintConfig(migrated.config, baseline.config),
    );

    const unmigrated = [...migrated.skippedRules].filter(
      (rule) => !baseline.skippedRules.has(rule),
    );

    if (unmigrated.length) {
      log.warn(
        `${relativePath}: the following ESLint rules could not be migrated to Oxlint and have been dropped:`,
      );
      for (const rule of unmigrated.toSorted()) {
        log.warn(`  - ${rule}`);
      }
    }
  }

  await fs.promises.writeFile(
    path.join(dir, 'oxlint.config.ts'),
    oxlintConfig,
    'utf8',
  );
  await tryUnlink(filePath);
};

type PackageJson = Record<string, unknown> & {
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
};

const removeEslintDependencies = async (root: string) => {
  const packageJsonPaths = await globFiles('**/package.json', {
    cwd: root,
    exclude: GLOB_IGNORE,
  });

  await Promise.all(
    packageJsonPaths.map(async (relativePath) => {
      const filePath = path.join(root, relativePath);

      let packageJson: PackageJson;
      try {
        packageJson = JSON.parse(
          await fs.promises.readFile(filePath, 'utf8'),
        ) as PackageJson;
      } catch {
        return;
      }

      let patched = false;
      for (const field of ['dependencies', 'devDependencies'] as const) {
        const deps = packageJson[field];
        if (!isPlainObject(deps)) {
          continue;
        }

        for (const name of DEPENDENCIES_TO_REMOVE) {
          if (name in deps) {
            delete deps[name];
            patched = true;
          }
        }
      }

      if (patched) {
        await fs.promises.writeFile(
          filePath,
          `${JSON.stringify(packageJson, null, 2)}\n`,
          'utf8',
        );
      }
    }),
  );
};

const migrateVscodeRecommendations = async (root: string) => {
  const extensionsJsonPaths = await globFiles('**/.vscode/extensions.json', {
    cwd: root,
    exclude: GLOB_IGNORE,
  });

  await Promise.all(
    extensionsJsonPaths.map(async (relativePath) => {
      const filePath = path.join(root, relativePath);

      let extensions: unknown;
      try {
        extensions = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
      } catch {
        return;
      }

      if (
        !isPlainObject(extensions) ||
        !Array.isArray(extensions.recommendations) ||
        !extensions.recommendations.includes(ESLINT_VSCODE_EXTENSION)
      ) {
        return;
      }

      const recommendations = extensions.recommendations.filter(
        (extension) => extension !== ESLINT_VSCODE_EXTENSION,
      );

      if (!recommendations.includes(OXC_VSCODE_EXTENSION)) {
        recommendations.push(OXC_VSCODE_EXTENSION);
      }

      await fs.promises.writeFile(
        filePath,
        `${JSON.stringify({ ...extensions, recommendations }, null, 2)}\n`,
        'utf8',
      );
    }),
  );
};

export const migrateEslintToOxlint: PatchFunction = async ({
  mode,
  dir = process.cwd(),
}): Promise<PatchReturnType> => {
  const root = (await Git.findRoot({ dir })) ?? dir;

  const eslintConfigs = await findEslintConfigs(root);

  if (eslintConfigs.length === 0) {
    return {
      result: 'skip',
      reason: 'no ESLint config files found',
    };
  }

  if (mode === 'lint') {
    return {
      result: 'apply',
    };
  }

  const migrator = createMigrator(root);

  try {
    // Migrate serially to keep any warnings grouped per config file.
    for (const eslintConfig of eslintConfigs) {
      await migrateEslintConfig(eslintConfig, migrator);
    }
  } finally {
    await migrator.cleanup();
  }

  await removeEslintDependencies(root);
  await migrateVscodeRecommendations(root);
  await patchPnpmWorkspace(mode, root);

  try {
    await exec(
      'pnpm',
      'install',
      '--frozen-lockfile=false',
      '--prefer-offline',
    );
  } catch (error) {
    log.warn(
      'Failed to install dependencies after migrating to Oxlint. Run pnpm install manually.',
    );
    log.subtle(inspect(error));
  }

  return {
    result: 'apply',
  };
};

export const tryMigrateEslintToOxlint: PatchFunction = async (config) => {
  try {
    return await migrateEslintToOxlint(config);
  } catch (err) {
    log.warn('Failed to migrate ESLint config to Oxlint');
    log.subtle(inspect(err));
    return { result: 'skip', reason: 'due to an error' };
  }
};
