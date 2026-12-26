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
  OVERRIDE_PREFIX,
  type OxlintMigrateRunner,
  SORT_IMPORTS_PLACEHOLDER,
  createOxlintMigrateRunner,
  resolveBaselineSpecifier,
} from './oxlintMigrateDlx.js';

const GLOB_IGNORE = ['**/.git', '**/node_modules'];

const ESLINT_CONFIG_GLOB = '**/eslint.config.{js,cjs,mjs,ts,cts,mts}';

/** The order in which ESLint looks for a config in a directory. */
const ESLINT_CONFIG_PRECEDENCE = ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts'];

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
 * Plugins of `eslint-config-skuba` that `oxlint-config-skuba` does not provide.
 */
const UNSUPPORTED_PLUGINS = ['cypress', 'skuba', 'tsdoc', 'yml'];

/**
 * JS plugins that `@oxlint/migrate` adds for rules in `eslint-config-skuba`.
 * Projects cannot load them, and `oxc-config-seek` already provides the
 * `eslint-js/*` and `import-zod/*` rules.
 */
const REMOVED_JS_PLUGINS = new Set<unknown>(
  [...UNSUPPORTED_PLUGINS, 'eslint-js', 'import-zod'].map(
    (name) => `eslint-plugin-${name}`,
  ),
);

/**
 * Native plugins that `oxc-config-seek` enables for every file. An override
 * needs to enable any others that its rules use.
 */
const PRESET_PLUGINS = ['eslint', 'import', 'node', 'typescript', 'unicorn'];

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? (value as unknown[]) : [];

const isUnsupportedRule = (rule: string) =>
  UNSUPPORTED_PLUGINS.some((plugin) => rule.startsWith(`${plugin}/`));

const isOff = (value: unknown) => normaliseSeverity(value) === 'off';

/**
 * Translates an ESLint glob to the syntax that Oxlint supports.
 *
 * ESLint matches a pattern without a slash against the config's directory only,
 * whereas Oxlint matches it at any depth unless it starts with `root`.
 */
const translateGlob = (
  pattern: unknown,
  root: './' | '/',
  warnings: Set<string>,
): unknown => {
  if (typeof pattern !== 'string') {
    return pattern;
  }

  const negation = pattern.startsWith('!') && pattern[1] !== '(' ? '!' : '';

  const glob = pattern
    .slice(negation.length)
    .replace(
      /([@?])\(([^()]*)\)/g,
      (_, operator: string, alternatives: string) => {
        const options = [
          ...(operator === '?' ? [''] : []),
          ...alternatives.split('|'),
        ];
        return options.length > 1 ? `{${options.join(',')}}` : options.join('');
      },
    );

  if (/[@?+*!]\(/.test(glob)) {
    warnings.add(`Oxlint does not support the glob syntax in ${pattern}`);
  }

  const matchesAnyDepth = /^[^/]+\/?$/.test(glob) && !glob.startsWith('**');

  return `${negation}${matchesAnyDepth ? root : ''}${glob}`;
};

/**
 * Restores the `files` and `excludeFiles` of an override. `@oxlint/migrate`
 * combines the `files` of adjacent overrides that are otherwise identical.
 */
const restoreFiles = (override: Override): Override[] =>
  override.files.map((file) => {
    if (!file.startsWith(OVERRIDE_PREFIX)) {
      return { ...override, files: [file] };
    }

    const { files, excludeFiles } = JSON.parse(
      file.slice(OVERRIDE_PREFIX.length),
    ) as Pick<Override, 'files' | 'excludeFiles'>;

    return { ...override, files, ...(excludeFiles && { excludeFiles }) };
  });

/**
 * Cleans up `@oxlint/migrate` output before it is diffed.
 */
export const postProcessMigratedConfig = ({
  config,
  ...result
}: MigratedConfig): MigratedConfig => {
  const skippedRules = new Set(result.skippedRules);
  const warnings = new Set(result.warnings);

  const processScope = <T extends Record<string, unknown>>(scope: T): T => {
    const processed: Record<string, unknown> = { ...scope };

    if (Array.isArray(scope.jsPlugins)) {
      processed.jsPlugins = scope.jsPlugins.filter(
        (plugin) => !REMOVED_JS_PLUGINS.has(plugin),
      );
    }

    if (isPlainObject(scope.rules)) {
      processed.rules = Object.fromEntries(
        Object.entries(scope.rules).flatMap(([name, value]) => {
          if (isUnsupportedRule(name)) {
            if (!isOff(value)) {
              skippedRules.add(name);
            }
            return [];
          }

          return [
            [name === SORT_IMPORTS_PLACEHOLDER ? 'sort-imports' : name, value],
          ];
        }),
      );
    }

    return processed as T;
  };

  const translateAll = (globs: unknown, root: './' | '/') =>
    asArray(globs).map((glob) => translateGlob(glob, root, warnings));

  return {
    config: {
      ...processScope(config),
      ...(Array.isArray(config.ignorePatterns) && {
        ignorePatterns: translateAll(config.ignorePatterns, '/'),
      }),
      overrides: overridesOf(config)
        .flatMap(restoreFiles)
        .map((override) => ({
          ...processScope(override),
          files: translateAll(override.files, './'),
          ...(override.excludeFiles && {
            excludeFiles: translateAll(override.excludeFiles, './'),
          }),
        })),
    },
    skippedRules,
    warnings,
  };
};

type Rules = Record<string, unknown>;

type Override = {
  files: string[];
  excludeFiles?: string[];
  [key: string]: unknown;
};

const SEVERITY_ALIASES = new Map<unknown, string>([
  [0, 'off'],
  ['allow', 'off'],
  [1, 'warn'],
  [2, 'error'],
  ['deny', 'error'],
]);

const normaliseSeverity = (value: unknown): unknown => {
  const severity: unknown = Array.isArray(value) ? value[0] : value;
  return SEVERITY_ALIASES.get(severity) ?? severity;
};

const normaliseRuleValue = (value: unknown): unknown => {
  const options = asArray(value).slice(1);
  const severity = normaliseSeverity(value);

  return options.length ? [severity, ...options] : severity;
};

type TopLevelRules = {
  /** Rules at the top level of the migrated consumer config. */
  all: Rules;
  /** Those that differ from the baseline, which apply to every file. */
  changed: Rules;
};

/**
 * Without a baseline, as for a file set that only the consumer configures,
 * every rule is kept: an `'off'` there may override another file set.
 */
const diffRules = (
  rules: Rules,
  baseline: Rules | undefined,
  topLevel: TopLevelRules = { all: {}, changed: {} },
): Rules =>
  Object.fromEntries(
    Object.keys({ ...baseline, ...rules }).flatMap((name) => {
      // `@oxlint/migrate` removes a rule from overrides when a later config
      // object sets it for every file, and omits it if that turns it off.
      const value = normaliseRuleValue(
        rules[name] ?? topLevel.all[name] ?? 'off',
      );

      const matches = (other: Rules) =>
        name in other &&
        isDeepStrictEqual(value, normaliseRuleValue(other[name]));

      // The top-level change already covers a rule that was moved there.
      if (!(name in rules) && matches(topLevel.changed)) {
        return [];
      }

      // Restate an unchanged rule if a top-level change would replace it.
      const isUnchanged =
        baseline &&
        matches(baseline) &&
        (!(name in topLevel.changed) || matches(topLevel.changed));

      return isUnchanged ? [] : [[name, value]];
    }),
  );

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

const filesKey = ({ files, excludeFiles }: Override) =>
  JSON.stringify([files, excludeFiles]);

const rulesOf = (scope: Record<string, unknown>): Rules =>
  isPlainObject(scope.rules) ? scope.rules : {};

/**
 * Scores how likely it is that a consumer override came from a baseline one.
 */
const similarity = (override: Override, base: Override): number => {
  if (filesKey(override) !== filesKey(base)) {
    return 0;
  }

  const rules = rulesOf(override);
  const baseRules = Object.entries(rulesOf(base));
  const unchanged = baseRules.filter(([name, value]) =>
    isDeepStrictEqual(rules[name], value),
  ).length;

  return 0.1 + (baseRules.length ? unchanged / baseRules.length : 1);
};

/**
 * Pairs baseline overrides with the consumer overrides that they came from.
 *
 * `@oxlint/migrate` keeps the order of ESLint config objects, so a consumer
 * config that spreads `eslint-config-skuba` contains the baseline overrides in
 * sequence, except for any that lost all of their rules. This finds the best
 * scoring common subsequence, so a missing override does not pair with another
 * that targets the same files.
 */
const matchOverrides = (consumer: Override[], baseline: Override[]) => {
  // `scores[i][j]` is the best score from `consumer[i]` and `baseline[j]` on.
  const scores = Array.from({ length: consumer.length + 1 }, () =>
    new Array<number>(baseline.length + 1).fill(0),
  );
  const scoreAt = (i: number, j: number) => scores[i]?.[j] ?? 0;

  const pairScore = (i: number, j: number) => {
    const override = consumer[i];
    const base = baseline[j];
    const score = override && base ? similarity(override, base) : 0;
    return score && score + scoreAt(i + 1, j + 1);
  };

  for (let i = consumer.length - 1; i >= 0; i--) {
    const row = scores[i] ?? [];
    for (let j = baseline.length - 1; j >= 0; j--) {
      row[j] = Math.max(scoreAt(i + 1, j), scoreAt(i, j + 1), pairScore(i, j));
    }
  }

  const matches = new Map<number, Override>();
  const unmatched: Override[] = [];

  let i = 0;
  for (const [j, base] of baseline.entries()) {
    while (i < consumer.length && scoreAt(i + 1, j) === scoreAt(i, j)) {
      i++;
    }

    if (i < consumer.length && pairScore(i, j) === scoreAt(i, j)) {
      matches.set(i, base);
      i++;
    } else {
      unmatched.push(base);
    }
  }

  return { matches, unmatched };
};

export type OxlintConfigDiff = {
  ignorePatterns: unknown[];
  settings: Record<string, unknown>;
  /** Overrides that `eslint-config-skuba` takes precedence over. */
  precedingOverrides: Override[];
  overrides: Override[];
};

/**
 * Returns the parts of a config scope that differ from the baseline scope, as
 * an override for its files, or `undefined` when nothing differs.
 */
const diffScope = (
  { files, excludeFiles, ...scope }: Override,
  base: Record<string, unknown> | undefined,
  migrated: OxlintConfig,
  topLevelRules?: TopLevelRules,
): Override | undefined => {
  const rules = diffRules(rulesOf(scope), base && rulesOf(base), topLevelRules);

  // `@oxlint/migrate` omits plugins from an override when the top level enables
  // them, but the top level of `oxc-config-seek` enables fewer.
  const inheritedPlugins = asArray(migrated.plugins).filter((plugin) =>
    Object.keys(rules).some((name) => name.startsWith(`${String(plugin)}/`)),
  );

  const plugins = new Set([
    ...diffArray(scope.plugins, base?.plugins),
    ...inheritedPlugins,
  ]);

  const diff = nonEmpty({
    plugins: [...plugins].filter(
      (plugin) => !PRESET_PLUGINS.includes(String(plugin)),
    ),
    jsPlugins: diffArray(scope.jsPlugins, base?.jsPlugins),
    env: diffRecord(scope.env, base?.env),
    globals: diffRecord(scope.globals, base?.globals),
    rules,
  });

  return Object.keys(diff).length
    ? { files, ...(excludeFiles && { excludeFiles }), ...diff }
    : undefined;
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
  const topLevel = diffScope({ ...m, files: ['**/*'] }, b, m);

  const topLevelRules = {
    all: rulesOf(m),
    changed: rulesOf(topLevel ?? {}),
  };

  const consumerOverrides = overridesOf(m);
  const { matches, unmatched } = matchOverrides(
    consumerOverrides,
    overridesOf(b),
  );

  const isDefined = (diff: Override | undefined) => diff !== undefined;

  const firstMatch = Math.min(...matches.keys(), consumerOverrides.length);
  // Without a match, there is nothing to say which overrides came first.
  const precedingCount = matches.size ? firstMatch : 0;

  return {
    ignorePatterns: diffArray(m.ignorePatterns, b.ignorePatterns),
    settings: diffRecord(m.settings, b.settings),
    precedingOverrides: consumerOverrides
      .slice(0, precedingCount)
      .map((override) => diffScope(override, undefined, m))
      .filter(isDefined),
    overrides: [
      topLevel,
      // A baseline override missing from the consumer config had all of its
      // rules turned off, or replaced at the top level.
      ...unmatched.map(({ files, excludeFiles, ...base }) =>
        diffScope({ files, excludeFiles }, base, m, topLevelRules),
      ),
      ...consumerOverrides
        .slice(precedingCount)
        .map((override, index) =>
          diffScope(
            override,
            matches.get(precedingCount + index),
            m,
            topLevelRules,
          ),
        ),
    ].filter(isDefined),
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

  if (
    !diff.ignorePatterns.length &&
    !diff.precedingOverrides.length &&
    Object.keys(properties).length === 0
  ) {
    return DEFAULT_OXLINT_CONFIG_TS;
  }

  const serialised = [
    diff.precedingOverrides.length
      ? `  extends: [\n    // Overrides that skuba takes precedence over\n    ${serializeTsValue({ overrides: diff.precedingOverrides }, 2)},\n    skuba,\n  ],`
      : '  extends: [skuba],',
    serializeIgnorePatterns(diff.ignorePatterns),
    ...Object.entries(properties).map(
      ([key, value]) => `  ${key}: ${serializeTsValue(value, 1)},`,
    ),
  ].join('\n');

  return `import { defineConfig } from 'oxlint';
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

export default defineConfig({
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

const RELATIVE_IMPORT_PATTERN =
  /\b(?:from|import|require)\s*\(?\s*(['"])(\.{1,2}(?:\/[^'"]*)?)\1/g;

/** Returns the files that a relative import could resolve to. */
const importCandidates = (importPath: string): string[] => [
  importPath,
  // TypeScript configs can import a `.ts` file by its `.js` name.
  importPath.replace(/\.([cm]?)js$/, '.$1ts'),
  ...['', '/index'].flatMap((suffix) =>
    ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map(
      (extension) => `${importPath}${suffix}.${extension}`,
    ),
  ),
];

/**
 * Reads a config along with the local files that it imports, such as a config
 * in the root of a monorepo.
 */
const readConfigSources = async (
  filePath: string,
  seen = new Set<string>(),
): Promise<string> => {
  seen.add(filePath);
  const contents = await fs.promises.readFile(filePath, 'utf8');
  const sources = [contents];

  for (const [, , specifier = ''] of stripComments(contents).matchAll(
    RELATIVE_IMPORT_PATTERN,
  )) {
    const importPath = path.resolve(path.dirname(filePath), specifier);

    for (const candidate of importCandidates(importPath)) {
      if (seen.has(candidate)) {
        break;
      }

      try {
        sources.push(await readConfigSources(candidate, seen));
        break;
      } catch {
        // Not a file, so try the next candidate.
        seen.delete(candidate);
      }
    }
  }

  return sources.join('\n');
};

type EslintConfigFile = {
  relativePath: string;
  filePath: string;
  dir: string;
  /** Contents of the config and the local files that it imports. */
  sources: string;
};

/**
 * Finds the ESLint configs to migrate, and those that ESLint will still use.
 */
const findEslintConfigs = async (root: string) => {
  const relativePaths = await globFiles(ESLINT_CONFIG_GLOB, {
    cwd: root,
    exclude: GLOB_IGNORE,
  });

  const configs = await Promise.all(
    relativePaths.map(async (relativePath): Promise<EslintConfigFile> => {
      const filePath = path.join(root, relativePath);

      return {
        relativePath,
        filePath,
        dir: path.dirname(filePath),
        sources: await readConfigSources(filePath),
      };
    }),
  );

  const precedence = ({ filePath }: EslintConfigFile) =>
    ESLINT_CONFIG_PRECEDENCE.indexOf(path.extname(filePath));

  const migrate: EslintConfigFile[] = [];
  const remaining: EslintConfigFile[] = [];

  for (const [dir, candidates] of Map.groupBy(configs, (c) => c.dir)) {
    const [active, ...unused] = candidates.toSorted(
      (a, b) => precedence(a) - precedence(b),
    );

    if (!active) {
      continue;
    }

    for (const config of unused) {
      log.warn(
        `Skipping ${config.relativePath} as ESLint loads ${active.relativePath} instead.`,
      );
    }

    const hasOxlintConfig = (
      await Promise.all(
        OXLINT_CONFIG_FILENAMES.map((name) => pathExists(path.join(dir, name))),
      )
    ).some(Boolean);

    if (hasOxlintConfig) {
      log.warn(
        `Skipping ${active.relativePath} as an Oxlint config already exists alongside it.`,
      );
      remaining.push(active);
    } else if (!usesSkubaEslintConfig(active.sources)) {
      log.warn(
        `Skipping ${active.relativePath} as it does not use eslint-config-skuba.`,
      );
      remaining.push(active);
    } else {
      migrate.push(active);
    }
  }

  return { migrate, remaining };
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

  const migrateSpecifier = async (...args: [string, string?]) =>
    postProcessMigratedConfig(await (await getRunner()).migrate(...args));

  return {
    migrate: async (filePath) => {
      // Compare against the copy of eslint-config-skuba that the config itself
      // loads, so rules from a different version are not read as turned off.
      const specifier = resolveBaselineSpecifier(filePath);

      // Run serially: both share one dlx install.
      const baseline = baselines.get(specifier) ?? migrateSpecifier(specifier);
      baselines.set(specifier, baseline);
      const baselineResult = await baseline;
      const migrated = await migrateSpecifier(
        pathToFileURL(filePath).href,
        path.dirname(filePath),
      );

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

    for (const warning of migrated.warnings) {
      if (!baseline.warnings.has(warning)) {
        log.warn(`${relativePath}: ${warning}`);
      }
    }
  }

  return oxlintConfig;
};

type PackageJson = Record<string, unknown> & {
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
};

/**
 * Removes skuba's ESLint packages, except where an ESLint config that has been
 * left in place still uses them.
 */
const removeEslintDependencies = async (
  root: string,
  remaining: EslintConfigFile[],
) => {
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

      const packageDir = path.dirname(filePath);
      const isUsed = (name: string) =>
        remaining.some(
          ({ dir, sources }) =>
            sources.includes(name) &&
            !path.relative(packageDir, dir).startsWith('..'),
        );

      let patched = false;
      for (const field of ['dependencies', 'devDependencies'] as const) {
        const deps = packageJson[field];
        if (!isPlainObject(deps)) {
          continue;
        }

        for (const name of DEPENDENCIES_TO_REMOVE) {
          if (name in deps && !isUsed(name)) {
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

  const { migrate: eslintConfigs, remaining } = await findEslintConfigs(root);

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

  await removeEslintDependencies(root, remaining);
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
    // skuba records its new version even though this patch did not apply.
    log.warn(
      `Failed to migrate ESLint config to Oxlint. Resolve the error below, then run ${log.bold(
        'pnpm exec skuba format --force-apply-all-patches',
      )} to try again.`,
    );
    log.subtle(inspect(err));
    return { result: 'skip', reason: 'due to an error' };
  }
};
