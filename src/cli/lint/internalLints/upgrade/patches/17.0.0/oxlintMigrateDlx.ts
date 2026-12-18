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
 * fails from the dlx entrypoint, which can see the packages dlx installed.
 */
export const RESOLVE_HOOK_SOURCE = `import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const isBare = (specifier) =>
  !specifier.startsWith('.') &&
  !specifier.startsWith('/') &&
  !specifier.includes(':');

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (
        error?.code !== 'ERR_MODULE_NOT_FOUND' ||
        !isBare(specifier) ||
        !process.argv[1]
      ) {
        throw error;
      }

      return nextResolve(specifier, {
        ...context,
        parentURL: pathToFileURL(process.argv[1]).href,
      });
    }
  },
});
`;

/**
 * Wraps an ESLint config so rules that `@oxlint/migrate` would drop are
 * renamed to their Oxlint equivalents first.
 */
export const createWrapperSource = (
  specifier: string,
): string => `import config from ${JSON.stringify(specifier)};

const renames = ${JSON.stringify(ESLINT_RULE_RENAMES)};

const isObject = (value) => typeof value === 'object' && value !== null;

const rename = (value) => {
  if (Array.isArray(value)) {
    return value.map(rename);
  }

  if (!isObject(value) || !isObject(value.rules)) {
    return value;
  }

  return {
    ...value,
    rules: Object.fromEntries(
      Object.entries(value.rules).map(([name, setting]) => [
        renames[name] ?? name,
        setting,
      ]),
    ),
  };
};

export default rename(await config);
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

export type MigratedConfig = {
  config: Record<string, unknown>;
  skippedRules: Set<string>;
};

export type OxlintMigrateRunner = {
  /**
   * Migrates the ESLint config at `specifier`: a file URL, or a package name
   * such as `eslint-config-skuba`.
   */
  migrate: (specifier: string) => Promise<MigratedConfig>;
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
    migrate: async (specifier) => {
      const id = count++;
      const wrapperPath = path.join(tempDir, `eslint.config.${id}.mjs`);
      const outputPath = path.join(tempDir, `oxlintrc.${id}.json`);

      await fs.promises.writeFile(
        wrapperPath,
        createWrapperSource(specifier),
        'utf8',
      );

      const { stdout } = await execInRoot(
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

      return { config, skippedRules: parseSkippedRules(String(stdout)) };
    },
    cleanup: () => fs.promises.rm(tempDir, { force: true, recursive: true }),
  };
};
