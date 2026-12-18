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
  resolveBaselineSpecifier,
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
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
  ignorePatterns,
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

/**
 * Only configs built on skuba's ESLint config are migrated, so a package that
 * uses another ESLint config, such as `eslint-config-seek`, is left alone.
 */
const SKUBA_ESLINT_CONFIG_PATTERN =
  /(['"])(eslint-config-skuba|skuba\/config\/eslint(\.js)?)\1/;

export const usesSkubaEslintConfig = (contents: string): boolean =>
  SKUBA_ESLINT_CONFIG_PATTERN.test(contents);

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
 *
 * Without a baseline, as for a file set that only the consumer configures,
 * every rule is kept: an `'off'` there may override another file set.
 */
const diffRules = (rules: Rules, baseline: Rules | undefined): Rules => {
  if (!baseline) {
    return Object.fromEntries(
      Object.entries(rules).map(([name, value]) => [
        name,
        normaliseRuleValue(value),
      ]),
    );
  }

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

const isOverride = (value: unknown): value is Override =>
  isPlainObject(value) && Array.isArray(value.files);

const overridesOf = (config: OxlintConfig): Override[] =>
  asArray(config.overrides).filter(isOverride);

const filesKey = (override: Override) => JSON.stringify(override.files);

/**
 * Pairs each baseline override with the next consumer override that targets
 * the same files, in order.
 *
 * `@oxlint/migrate` keeps the order of ESLint config objects and already merges
 * adjacent ones that target the same files, so a consumer config that spreads
 * `eslint-config-skuba` contains the baseline overrides in sequence. Overrides
 * are never merged across others, which would change their precedence.
 */
const matchOverrides = (consumer: Override[], baseline: Override[]) => {
  const matches = new Map<number, Override>();
  const unmatched: Override[] = [];

  let next = 0;

  for (const base of baseline) {
    const key = filesKey(base);
    const offset = consumer
      .slice(next)
      .findIndex((override) => filesKey(override) === key);

    if (offset === -1) {
      unmatched.push(base);
      continue;
    }

    const index = next + offset;
    matches.set(index, base);
    next = index + 1;
  }

  return { matches, unmatched };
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
      base && (isPlainObject(base.rules) ? base.rules : {}),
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

  const consumerOverrides = overridesOf(m);
  const { matches, unmatched } = matchOverrides(
    consumerOverrides,
    overridesOf(b),
  );

  const overrides = [
    // A baseline override missing from the consumer config had all of its
    // rules turned off.
    ...unmatched.map((base) => diffScope(base.files, {}, base)),
    ...consumerOverrides.map((override, index) =>
      diffScope(override.files, override, matches.get(index)),
    ),
  ].filter((diff) => diff !== undefined);

  return {
    ignorePatterns: diffArray(m.ignorePatterns, b.ignorePatterns),
    settings: diffRecord(m.settings, b.settings),
    overrides: [...(topLevel ? [topLevel] : []), ...overrides],
  };
};

/**
 * Oxlint does not inherit `ignorePatterns` through `extends`, so each config
 * spreads the patterns exported by `oxlint-config-skuba`.
 */
const serializeIgnorePatterns = (patterns: unknown[]): string =>
  patterns.length
    ? `  ignorePatterns: [\n    ...ignorePatterns,\n${patterns
        .map((pattern) => `    ${serializeTsValue(pattern, 2)},`)
        .join('\n')}\n  ],`
    : '  ignorePatterns,';

export const buildOxlintConfigTs = (diff: OxlintConfigDiff): string => {
  const properties = nonEmpty({
    settings: diff.settings,
    overrides: diff.overrides,
  });

  if (!diff.ignorePatterns.length && Object.keys(properties).length === 0) {
    return DEFAULT_OXLINT_CONFIG_TS;
  }

  const serialised = [
    serializeIgnorePatterns(diff.ignorePatterns),
    ...Object.entries(properties).map(
      ([key, value]) => `  ${key}: ${serializeTsValue(value, 1)},`,
    ),
  ].join('\n');

  return `import { defineConfig } from 'oxlint';
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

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

      const filePath = path.join(root, relativePath);

      if (
        !usesSkubaEslintConfig(await fs.promises.readFile(filePath, 'utf8'))
      ) {
        log.warn(
          `Skipping ${relativePath} as it does not use eslint-config-skuba.`,
        );
        return null;
      }

      return { relativePath, filePath, dir };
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
 * migrates each copy of `eslint-config-skuba` at most once.
 */
const createMigrator = (root: string): Migrator => {
  let runner: Promise<OxlintMigrateRunner> | undefined;
  const baselines = new Map<string, Promise<MigratedConfig>>();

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
      // Compare against the copy of eslint-config-skuba that the config itself
      // loads, so rules from a different version are not read as turned off.
      const specifier = resolveBaselineSpecifier(filePath);

      // Run serially: both share one dlx install.
      const baseline = baselines.get(specifier) ?? migrateSpecifier(specifier);
      baselines.set(specifier, baseline);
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

/**
 * Returns the `oxlint.config.ts` contents for an ESLint config, without
 * writing anything.
 */
const migrateEslintConfig = async (
  { relativePath, filePath }: { relativePath: string; filePath: string },
  migrator: Migrator,
): Promise<string> => {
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

  return oxlintConfig;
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

  const migrations: Array<{ dir: string; filePath: string; contents: string }> =
    [];

  try {
    // Migrate serially to keep any warnings grouped per config file.
    for (const eslintConfig of eslintConfigs) {
      migrations.push({
        ...eslintConfig,
        contents: await migrateEslintConfig(eslintConfig, migrator),
      });
    }
  } finally {
    await migrator.cleanup();
  }

  // Write only once every config has migrated, so a failure part way through a
  // monorepo leaves every package on ESLint rather than some on each.
  for (const { dir: configDir, filePath, contents } of migrations) {
    await fs.promises.writeFile(
      path.join(configDir, 'oxlint.config.ts'),
      contents,
      'utf8',
    );
    await tryUnlink(filePath);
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
