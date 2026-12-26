import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';

import fs from 'fs-extra';
import { defaultConfig, defaultConfigs } from 'pnpm-plugin-skuba';

import { createExec } from '../../../../../../utils/exec.js';
import { detectPnpmMajorVersion } from '../../../../../../utils/pnpmVersion.js';

import { ESLINT_RULE_RENAMES } from './eslintRuleRenames.js';

/**
 * Packages that `pnpm dlx` installs to load ESLint configs, so skuba itself
 * does not depend on ESLint.
 *
 * `@oxlint/migrate` tracks skuba's `oxlint` version, while the ESLint packages
 * match what skuba 16 shipped to consumers.
 */
export const DLX_PACKAGES = {
  '@oxlint/migrate': '~1.98.0',
  eslint: '^9.39.1',
  'eslint-config-skuba': '^10.0.0',
  // ESLint 9 loads TypeScript configs with jiti.
  jiti: '^2.6.1',
  typescript: '~6.0.0',
} as const;

/**
 * Supply-chain settings from `pnpm-plugin-skuba` to apply to the dlx install.
 *
 * `allowBuilds` cannot be passed on the command line, so build-related
 * settings such as `strictDepBuilds` are left to pnpm's defaults.
 */
const DLX_CONFIG_KEYS = [
  'blockExoticSubdeps',
  'minimumReleaseAge',
  'minimumReleaseAgeExclude',
  'trustPolicy',
  'trustPolicyExclude',
] as const;

export const pnpmDlxConfigFlags = (config: Record<string, unknown>): string[] =>
  DLX_CONFIG_KEYS.flatMap((key) => {
    const value = config[key];

    if (Array.isArray(value)) {
      return value.map((item) => `--config.${key}=${String(item)}`);
    }

    if (
      typeof value === 'boolean' ||
      typeof value === 'number' ||
      typeof value === 'string'
    ) {
      return [`--config.${key}=${String(value)}`];
    }

    return [];
  });

/**
 * Consumer ESLint configs import packages like `eslint-config-skuba` that are
 * no longer installed in the project. This hook retries a bare import that
 * fails from the dlx entrypoint, which can see the packages dlx installed, then
 * from ESLint and `eslint-config-skuba`, as skuba 16 also hoisted `@eslint/*`.
 *
 * jiti loads TypeScript configs through `require`, whose resolution ignores
 * `parentURL`, so a failed `require` is retried with `createRequire` instead.
 *
 * skuba 17 removes the `skuba/config/eslint` export, which re-exported
 * `eslint-config-skuba`, so imports of it are redirected to the package.
 */
export const RESOLVE_HOOK_SOURCE = `import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const aliases = new Map([
  ['skuba/config/eslint', 'eslint-config-skuba'],
  ['skuba/config/eslint.js', 'eslint-config-skuba'],
]);

const isBare = (specifier) =>
  !specifier.startsWith('.') &&
  !specifier.startsWith('/') &&
  !specifier.includes(':');

// Resolving through createRequire runs this hook again.
let isRetrying = false;

const retry = (resolveFrom) => {
  const entrypoint = process.argv[1];
  if (!entrypoint) {
    return;
  }

  isRetrying = true;
  try {
    for (const parent of [undefined, 'eslint', 'eslint-config-skuba']) {
      try {
        return resolveFrom(
          parent ? createRequire(entrypoint).resolve(parent) : entrypoint,
        );
      } catch {}
    }
  } finally {
    isRetrying = false;
  }
};

registerHooks({
  resolve(requested, context, nextResolve) {
    const specifier = aliases.get(requested) ?? requested;

    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (isRetrying || !isBare(specifier)) {
        throw error;
      }

      let resolved;

      if (error?.code === 'MODULE_NOT_FOUND') {
        resolved = retry((parent) => ({
          shortCircuit: true,
          url: pathToFileURL(createRequire(parent).resolve(specifier)).href,
        }));
      } else if (error?.code === 'ERR_MODULE_NOT_FOUND') {
        resolved = retry((parent) =>
          nextResolve(specifier, {
            ...context,
            parentURL: pathToFileURL(parent).href,
          }),
        );
      }

      if (!resolved) {
        throw error;
      }

      return resolved;
    }
  },
});
`;

/**
 * `@oxlint/migrate` always drops `sort-imports`, so pass it through as a rule
 * of a JS plugin and restore its name afterwards.
 */
export const SORT_IMPORTS_PLACEHOLDER = 'eslint-js/sort-imports';

/**
 * Marks a `files` entry that carries `{ files, excludeFiles }` as JSON.
 */
export const OVERRIDE_PREFIX = 'skuba-override:';

/**
 * Prepares an ESLint config for `@oxlint/migrate`:
 *
 * - Rules that it would drop are renamed to their Oxlint equivalents.
 * - `files` are replaced with a unique entry that also carries `ignores`.
 *   Otherwise, it merges adjacent overrides, which hides whether a rule was set
 *   before or after `eslint-config-skuba`, and drops `ignores` or applies them
 *   to every rule if the config object does not set `files`.
 */
export const PREPARE_CONFIG_SOURCE = `const renames = ${JSON.stringify({
  ...ESLINT_RULE_RENAMES,
  'sort-imports': SORT_IMPORTS_PLACEHOLDER,
})};

const isObject = (value) => typeof value === 'object' && value !== null;

let nextId = 0;

const prepareFiles = (files, excludeFiles) => {
  // Leave combined patterns such as [['a', 'b']] for @oxlint/migrate to report.
  const isCombined = (file) => Array.isArray(file) && file.length > 1;
  const simple = [files]
    .flat()
    .filter((file) => !isCombined(file))
    .flat()
    .filter((file) => typeof file === 'string');

  return [
    ...(simple.length
      ? [
          ${JSON.stringify(OVERRIDE_PREFIX)} +
            JSON.stringify({ id: nextId++, files: simple, excludeFiles }),
        ]
      : []),
    ...[files].flat().filter((file) => isCombined(file) || typeof file === 'function'),
  ];
};

const prepare = (value) => {
  if (Array.isArray(value)) {
    return value.map(prepare);
  }

  if (!isObject(value)) {
    return value;
  }

  const { ignores, ...entry } = value;

  // Like ESLint, treat ignores as global when they are the only setting.
  const isScoped =
    Array.isArray(ignores) && Object.keys(entry).some((key) => key !== 'name');

  const files = value.files ?? (isScoped ? ['**/*'] : undefined);

  return {
    ...(isScoped ? entry : value),
    ...(files && { files: prepareFiles(files, isScoped ? ignores : undefined) }),
    ...(isObject(value.rules) && {
      rules: Object.fromEntries(
        Object.entries(value.rules).map(([name, setting]) => [
          renames[name] ?? name,
          setting,
        ]),
      ),
    }),
  };
};
`;

/**
 * Wraps an ESLint config so it is prepared for `@oxlint/migrate` first.
 *
 * The config is loaded from its own directory, as ESLint would when it runs in
 * that package, so paths relative to the working directory resolve.
 *
 * TypeScript configs are loaded with jiti, as ESLint 9 does, rather than with
 * Node.js type stripping, which rejects syntax such as enums and extensionless
 * relative imports that ESLint accepted.
 */
export const createWrapperSource = (
  specifier: string,
  configDir?: string,
): string => `const specifier = ${JSON.stringify(specifier)};
${configDir ? `\nprocess.chdir(${JSON.stringify(configDir)});\n` : ''}
const load = async () => {
  if (/\\.[cm]?ts$/.test(specifier)) {
    const { createJiti } = await import('jiti');
    const jiti = createJiti(import.meta.url, { moduleCache: false });
    const config = await jiti.import(specifier);
    return config?.default ?? config;
  }

  return (await import(specifier)).default;
};

const config = await load();

${PREPARE_CONFIG_SOURCE}
export default prepare(await config);
`;

/**
 * Reads the rules listed under "Skipped" in `@oxlint/migrate --details`.
 */
export const parseSkippedRules = (stdout: string): Set<string> =>
  new Set(
    [...stdout.matchAll(/^ {7}- ([^\s:]+)/gm)].flatMap(([, rule]) =>
      rule ? [rule] : [],
    ),
  );

/**
 * Reads the warnings that `@oxlint/migrate` prints to stderr, joining each with
 * its indented details.
 */
export const parseWarnings = (stderr: string): Set<string> => {
  const [, list = ''] = stderr.split(/^.*Warnings \(\d+\):$/m);
  const warnings: string[] = [];

  for (const [, indent, text] of list.matchAll(/^( {3}| {5})\* (.+)$/gm)) {
    if (indent?.length === 3 || !warnings.length) {
      warnings.push(text ?? '');
    } else {
      warnings.push(`${warnings.pop()} ${text}`);
    }
  }

  return new Set(warnings);
};

/**
 * Returns the copy of `eslint-config-skuba` that an ESLint config at
 * `configPath` would load: the project's own when installed, otherwise the one
 * that dlx installs.
 */
export const resolveBaselineSpecifier = (configPath: string): string => {
  try {
    return pathToFileURL(
      createRequire(configPath).resolve('eslint-config-skuba'),
    ).href;
  } catch {
    return 'eslint-config-skuba';
  }
};

export type MigratedConfig = {
  config: Record<string, unknown>;
  skippedRules: Set<string>;
  warnings: Set<string>;
};

export type OxlintMigrateRunner = {
  /**
   * Migrates the ESLint config at `specifier`: a file URL, or a package name
   * such as `eslint-config-skuba`. A config that belongs to the project is
   * loaded from its directory, `configDir`.
   */
  migrate: (specifier: string, configDir?: string) => Promise<MigratedConfig>;
  cleanup: () => Promise<void>;
};

const resolvePnpmConfig = async (
  root: string,
): Promise<Record<string, unknown>> => {
  const major = await detectPnpmMajorVersion(root);

  return major !== undefined && major in defaultConfigs
    ? defaultConfigs[major as keyof typeof defaultConfigs]
    : defaultConfig;
};

export const createOxlintMigrateRunner = async (
  root: string,
): Promise<OxlintMigrateRunner> => {
  const tempDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), 'skuba-oxlint-migrate-'),
  );

  const hookPath = path.join(tempDir, 'resolve-hook.mjs');
  await fs.promises.writeFile(hookPath, RESOLVE_HOOK_SOURCE, 'utf8');

  const configFlags = pnpmDlxConfigFlags(await resolvePnpmConfig(root));

  const packageFlags = Object.entries(DLX_PACKAGES).map(
    ([name, range]) => `--package=${name}@${range}`,
  );

  const execInRoot = createExec({
    cwd: root,
    env: {
      NODE_OPTIONS: [
        process.env.NODE_OPTIONS,
        `--import=${pathToFileURL(hookPath).href}`,
      ]
        .filter(Boolean)
        .join(' '),
    },
    stdio: 'pipe',
  });

  let count = 0;

  return {
    migrate: async (specifier, configDir) => {
      const id = count++;
      const wrapperPath = path.join(tempDir, `eslint.config.${id}.mjs`);
      const outputPath = path.join(tempDir, `oxlintrc.${id}.json`);

      await fs.promises.writeFile(
        wrapperPath,
        createWrapperSource(specifier, configDir),
        'utf8',
      );

      const { stdout, stderr } = await execInRoot(
        'pnpm',
        ...configFlags,
        ...packageFlags,
        'dlx',
        'migrate',
        wrapperPath,
        '--type-aware',
        '--details',
        '--output-file',
        outputPath,
      );

      const config = JSON.parse(
        await fs.promises.readFile(outputPath, 'utf8'),
      ) as Record<string, unknown>;

      return {
        config,
        skippedRules: parseSkippedRules(String(stdout)),
        warnings: parseWarnings(String(stderr)),
      };
    },
    cleanup: () => fs.promises.rm(tempDir, { force: true, recursive: true }),
  };
};
