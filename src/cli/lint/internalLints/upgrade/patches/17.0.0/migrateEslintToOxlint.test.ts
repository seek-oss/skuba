import { pathToFileURL } from 'url';

import migrate from '@oxlint/migrate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import memfs, { vol } from '../../../../../../testing/memfs.js';
import { exec } from '../../../../../../utils/exec.js';
import type { PatchConfig, PatchReturnType } from '../../index.js';

import { ESLINT_RULE_RENAMES } from './eslintRuleRenames.js';
import {
  DEFAULT_OXLINT_CONFIG_TS,
  buildOxlintConfigTs,
  diffOxlintConfig,
  isDefaultEslintConfig,
  migrateEslintToOxlint,
  postProcessMigratedConfig,
  tryMigrateEslintToOxlint,
} from './migrateEslintToOxlint.js';
import {
  type MigratedConfig,
  createOxlintMigrateRunner,
  resolveBaselineSpecifier,
} from './oxlintMigrateDlx.js';

vi.mock('fs-extra', () => ({
  default: memfs,
  ...memfs,
}));

vi.mock('@skuba-lib/api/git', async () => ({
  ...(await vi.importActual<object>('@skuba-lib/api/git')),
  findRoot: vi.fn(),
}));

vi.mock('../../../../../../utils/exec.js');
vi.mock('../../../patchPnpmWorkspace.js');
vi.mock('./oxlintMigrateDlx.js');

import * as Git from '@skuba-lib/api/git';

const findRoot = vi.mocked(Git.findRoot);

type EslintConfig = Array<Record<string, unknown>>;

/**
 * Mirrors the rename wrapper and `@oxlint/migrate` call that run under
 * `pnpm dlx`, which is covered in `oxlintMigrateDlx.test.ts`.
 */
const migrateConfig = async (config: EslintConfig): Promise<MigratedConfig> => {
  const renamed = config.map((entry) =>
    entry.rules
      ? {
          ...entry,
          rules: Object.fromEntries(
            Object.entries(entry.rules).map(([name, value]) => [
              ESLINT_RULE_RENAMES[name] ?? name,
              value,
            ]),
          ),
        }
      : entry,
  );

  const migrated = await migrate(renamed, undefined, {
    typeAware: true,
    jsPlugins: true,
  });

  return {
    config: postProcessMigratedConfig(migrated),
    skippedRules: new Set(),
  };
};

const volToJson = () => vol.toJSON(process.cwd(), undefined, true);

const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const baseArgs: PatchConfig = {
  manifest: {
    packageJson: {
      name: 'test',
      version: '1.0.0',
      readme: 'README.md',
      _id: 'test',
    },
    path: 'package.json',
  },
  mode: 'format',
};

/**
 * A small stand-in for `eslint-config-skuba`.
 */
const BASELINE_ESLINT_CONFIG: EslintConfig = [
  {
    ignores: ['**/lib*/'],
  },
  {
    rules: {
      'no-console': 'error',
      'no-process-exit': 'error',
      'no-restricted-syntax': ['error', { selector: 'WithStatement' }],
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
];

const CUSTOM_ESLINT_CONFIG_JS = `import skuba from 'eslint-config-skuba';

export default [
  { ignores: ['generated/'] },
  ...skuba,
  {
    rules: {
      'no-process-exit': 'off',
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: ['fs'] }],
    },
  },
];
`;

const CUSTOM_ESLINT_CONFIG: EslintConfig = [
  { ignores: ['generated/'] },
  ...BASELINE_ESLINT_CONFIG,
  {
    rules: {
      'no-process-exit': 'off',
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: ['fs'] }],
    },
  },
];

const EXPECTED_CUSTOM_OXLINT_CONFIG_TS = `import { defineConfig } from 'oxlint';
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
  ignorePatterns: [
    ...ignorePatterns,
    'generated/',
  ],
  overrides: [
    {
      files: [
        '**/*',
      ],
      rules: {
        'unicorn/no-process-exit': 'off',
      },
    },
    {
      files: [
        '**/*.ts',
      ],
      rules: {
        'typescript/no-explicit-any': 'off',
      },
    },
    {
      files: [
        'src/**/*.ts',
      ],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: [
              'fs',
            ],
          },
        ],
      },
    },
  ],
});
`;

describe('isDefaultEslintConfig', () => {
  it.each([
    "export { default } from 'eslint-config-skuba';\n",
    'export { default } from "eslint-config-skuba"',
    "export { default } from 'skuba/config/eslint.js';",
    "module.exports = require('eslint-config-skuba');",
    "import skuba from 'eslint-config-skuba';\n\nexport default skuba;\n",
    "import skuba from 'eslint-config-skuba';\nexport default [...skuba];\n",
    "// A comment\nexport { default } from 'eslint-config-skuba';\n",
  ])('matches %j', (contents) => {
    expect(isDefaultEslintConfig(contents)).toBe(true);
  });

  it.each([
    CUSTOM_ESLINT_CONFIG_JS,
    "export { default } from 'eslint-config-seek';",
    "import skuba from 'eslint-config-skuba';\nexport default [...skuba, { rules: {} }];\n",
  ])('does not match %j', (contents) => {
    expect(isDefaultEslintConfig(contents)).toBe(false);
  });
});

describe('diffOxlintConfig', () => {
  it('returns no differences for the baseline itself', async () => {
    const [migrated, baseline] = await Promise.all([
      migrateConfig(BASELINE_ESLINT_CONFIG),
      migrateConfig(BASELINE_ESLINT_CONFIG),
    ]);

    const diff = diffOxlintConfig(migrated.config, baseline.config);

    expect(diff).toStrictEqual({
      ignorePatterns: [],
      settings: {},
      overrides: [],
    });
    expect(buildOxlintConfigTs(diff)).toBe(DEFAULT_OXLINT_CONFIG_TS);
  });

  it('captures added ignores, rules and rules turned off', async () => {
    const [migrated, baseline] = await Promise.all([
      migrateConfig(CUSTOM_ESLINT_CONFIG),
      migrateConfig(BASELINE_ESLINT_CONFIG),
    ]);

    expect(
      buildOxlintConfigTs(diffOxlintConfig(migrated.config, baseline.config)),
    ).toBe(EXPECTED_CUSTOM_OXLINT_CONFIG_TS);
  });

  it('renames rules that Oxlint provides under a different name', async () => {
    const [migrated, baseline] = await Promise.all([
      migrateConfig([
        ...BASELINE_ESLINT_CONFIG,
        {
          rules: {
            'no-restricted-syntax': [
              'error',
              { selector: 'DebuggerStatement' },
            ],
            'no-sync': 'error',
          },
        },
      ]),
      migrateConfig(BASELINE_ESLINT_CONFIG),
    ]);

    const diff = diffOxlintConfig(migrated.config, baseline.config);

    expect(diff.overrides).toStrictEqual([
      {
        files: ['**/*'],
        plugins: ['node'],
        rules: {
          'eslint-js/no-restricted-syntax': [
            'error',
            { selector: 'DebuggerStatement' },
          ],
          'node/no-sync': 'error',
        },
      },
    ]);
  });

  it('keeps rules turned off in a file set the baseline does not have', async () => {
    const [migrated, baseline] = await Promise.all([
      migrateConfig([
        ...BASELINE_ESLINT_CONFIG,
        { files: ['scripts/**'], rules: { 'no-console': 'off' } },
      ]),
      migrateConfig(BASELINE_ESLINT_CONFIG),
    ]);

    const diff = diffOxlintConfig(migrated.config, baseline.config);

    expect(diff.overrides).toStrictEqual([
      { files: ['scripts/**'], rules: { 'no-console': 'off' } },
    ]);
    expect(buildOxlintConfigTs(diff))
      .toBe(`import { defineConfig } from 'oxlint';
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
  ignorePatterns,
  overrides: [
    {
      files: [
        'scripts/**',
      ],
      rules: {
        'no-console': 'off',
      },
    },
  ],
});
`);
  });

  it('keeps the precedence of overrides that target the same files', async () => {
    const [migrated, baseline] = await Promise.all([
      migrateConfig([
        ...BASELINE_ESLINT_CONFIG,
        { files: ['src/**'], rules: { 'no-console': 'off' } },
        { files: ['**/*.ts'], rules: { 'no-console': 'warn' } },
      ]),
      migrateConfig(BASELINE_ESLINT_CONFIG),
    ]);

    expect(
      diffOxlintConfig(migrated.config, baseline.config).overrides,
    ).toStrictEqual([
      { files: ['src/**'], rules: { 'no-console': 'off' } },
      { files: ['**/*.ts'], rules: { 'no-console': 'warn' } },
    ]);
  });

  it('keeps globals from separate overrides that target the same files', async () => {
    const [migrated, baseline] = await Promise.all([
      migrateConfig([
        ...BASELINE_ESLINT_CONFIG,
        { files: ['**/*.ts'], languageOptions: { globals: { a: 'readonly' } } },
        { files: ['src/**'], rules: { 'no-console': 'off' } },
        { files: ['**/*.ts'], languageOptions: { globals: { b: 'readonly' } } },
      ]),
      migrateConfig(BASELINE_ESLINT_CONFIG),
    ]);

    expect(
      diffOxlintConfig(migrated.config, baseline.config).overrides,
    ).toStrictEqual([
      { files: ['**/*.ts'], globals: { a: 'readonly' } },
      { files: ['src/**'], rules: { 'no-console': 'off' } },
      { files: ['**/*.ts'], globals: { b: 'readonly' } },
    ]);
  });

  it('carries settings to the root of the config', async () => {
    const [migrated, baseline] = await Promise.all([
      migrateConfig([
        ...BASELINE_ESLINT_CONFIG,
        { settings: { react: { version: '19' } } },
      ]),
      migrateConfig(BASELINE_ESLINT_CONFIG),
    ]);

    expect(diffOxlintConfig(migrated.config, baseline.config)).toStrictEqual({
      ignorePatterns: [],
      settings: { react: { version: '19' } },
      overrides: [],
    });
  });
});

describe('migrateEslintToOxlint', () => {
  afterEach(() => {
    vi.resetAllMocks();
    vol.reset();
  });

  const runner = {
    migrate: vi.fn((specifier: string) =>
      migrateConfig(
        specifier === 'eslint-config-skuba'
          ? BASELINE_ESLINT_CONFIG
          : CUSTOM_ESLINT_CONFIG,
      ),
    ),
    cleanup: vi.fn(),
  };

  beforeEach(async () => {
    await vol.promises.mkdir(process.cwd(), { recursive: true });
    findRoot.mockResolvedValue(process.cwd());
    vi.mocked(createOxlintMigrateRunner).mockResolvedValue(runner);
    vi.mocked(resolveBaselineSpecifier).mockReturnValue('eslint-config-skuba');
  });

  it('skips when there is no ESLint config', async () => {
    vol.fromJSON({ 'package.json': toJson({}) }, process.cwd());

    await expect(migrateEslintToOxlint(baseArgs)).resolves.toStrictEqual({
      result: 'skip',
      reason: 'no ESLint config files found',
    } satisfies PatchReturnType);

    expect(exec).not.toHaveBeenCalled();
  });

  it('skips a directory that already has an Oxlint config', async () => {
    vol.fromJSON(
      {
        'eslint.config.js': "export { default } from 'eslint-config-skuba';\n",
        'oxlint.config.ts': DEFAULT_OXLINT_CONFIG_TS,
      },
      process.cwd(),
    );

    await expect(migrateEslintToOxlint(baseArgs)).resolves.toStrictEqual({
      result: 'skip',
      reason: 'no ESLint config files found',
    } satisfies PatchReturnType);
  });

  it('skips a config that does not use eslint-config-skuba', async () => {
    const files = {
      'eslint.config.js': "export { default } from 'eslint-config-seek';\n",
      'package.json': toJson({
        devDependencies: { 'eslint-config-skuba': '1' },
      }),
    };
    vol.fromJSON(files, process.cwd());

    await expect(migrateEslintToOxlint(baseArgs)).resolves.toStrictEqual({
      result: 'skip',
      reason: 'no ESLint config files found',
    } satisfies PatchReturnType);

    expect(volToJson()).toStrictEqual(files);
  });

  it('compares each config with the eslint-config-skuba copy it loads', async () => {
    vi.mocked(resolveBaselineSpecifier).mockImplementation((configPath) =>
      configPath.includes('packages/a')
        ? 'file:///a/eslint-config-skuba/index.cjs'
        : 'eslint-config-skuba',
    );

    vol.fromJSON(
      {
        'packages/a/eslint.config.js': CUSTOM_ESLINT_CONFIG_JS,
        'packages/b/eslint.config.js': CUSTOM_ESLINT_CONFIG_JS,
        'packages/c/eslint.config.js': CUSTOM_ESLINT_CONFIG_JS,
      },
      process.cwd(),
    );

    await migrateEslintToOxlint(baseArgs);

    const baselines = runner.migrate.mock.calls
      .map(([specifier]) => specifier)
      .filter((specifier) => !specifier.endsWith('eslint.config.js'));

    // Each copy is migrated once, and packages b and c share one.
    expect(baselines.toSorted()).toStrictEqual([
      'eslint-config-skuba',
      'file:///a/eslint-config-skuba/index.cjs',
    ]);
  });

  it('does not modify files in lint mode', async () => {
    const files = {
      'eslint.config.js': "export { default } from 'eslint-config-skuba';\n",
      'package.json': toJson({
        devDependencies: { 'eslint-config-skuba': '1' },
      }),
    };
    vol.fromJSON(files, process.cwd());

    await expect(
      migrateEslintToOxlint({ ...baseArgs, mode: 'lint' }),
    ).resolves.toStrictEqual({ result: 'apply' } satisfies PatchReturnType);

    expect(volToJson()).toStrictEqual(files);
    expect(exec).not.toHaveBeenCalled();
  });

  it('migrates a default config without loading it', async () => {
    vol.fromJSON(
      {
        'eslint.config.js': "export { default } from 'eslint-config-skuba';\n",
        'package.json': toJson({
          devDependencies: {
            'eslint-config-skuba': '^10.0.0',
            skuba: '^16.5.0',
          },
        }),
        '.vscode/extensions.json': toJson({
          recommendations: ['dbaeumer.vscode-eslint', 'oxc.oxc-vscode'],
        }),
      },
      process.cwd(),
    );

    await expect(migrateEslintToOxlint(baseArgs)).resolves.toStrictEqual({
      result: 'apply',
    } satisfies PatchReturnType);

    expect(volToJson()).toStrictEqual({
      'oxlint.config.ts': DEFAULT_OXLINT_CONFIG_TS,
      'package.json': toJson({
        devDependencies: {
          skuba: '^16.5.0',
        },
      }),
      '.vscode/extensions.json': toJson({
        recommendations: ['oxc.oxc-vscode'],
      }),
    });

    expect(createOxlintMigrateRunner).not.toHaveBeenCalled();
    expect(exec).toHaveBeenCalledWith(
      'pnpm',
      'install',
      '--frozen-lockfile=false',
      '--prefer-offline',
    );
  });

  it('migrates a custom config with its differences from skuba', async () => {
    vol.fromJSON(
      {
        'eslint.config.js': CUSTOM_ESLINT_CONFIG_JS,
        'package.json': toJson({}),
      },
      process.cwd(),
    );

    await expect(migrateEslintToOxlint(baseArgs)).resolves.toStrictEqual({
      result: 'apply',
    } satisfies PatchReturnType);

    expect(volToJson()).toStrictEqual({
      'oxlint.config.ts': EXPECTED_CUSTOM_OXLINT_CONFIG_TS,
      'package.json': toJson({}),
    });

    expect(runner.migrate.mock.calls).toStrictEqual([
      ['eslint-config-skuba'],
      [pathToFileURL(`${process.cwd()}/eslint.config.js`).href],
    ]);
    expect(runner.cleanup).toHaveBeenCalledTimes(1);
  });

  it('migrates each config in a monorepo', async () => {
    vol.fromJSON(
      {
        'eslint.config.js': "export { default } from 'eslint-config-skuba';\n",
        'packages/a/eslint.config.mjs': CUSTOM_ESLINT_CONFIG_JS,
        'packages/a/package.json': toJson({
          devDependencies: { 'eslint-plugin-skuba': '^3.0.0' },
        }),
        'node_modules/foo/eslint.config.js':
          "export { default } from 'eslint-config-skuba';\n",
      },
      process.cwd(),
    );

    await expect(migrateEslintToOxlint(baseArgs)).resolves.toStrictEqual({
      result: 'apply',
    } satisfies PatchReturnType);

    expect(volToJson()).toStrictEqual({
      'oxlint.config.ts': DEFAULT_OXLINT_CONFIG_TS,
      'packages/a/oxlint.config.ts': EXPECTED_CUSTOM_OXLINT_CONFIG_TS,
      'packages/a/package.json': toJson({ devDependencies: {} }),
      'node_modules/foo/eslint.config.js':
        "export { default } from 'eslint-config-skuba';\n",
    });

    expect(createOxlintMigrateRunner).toHaveBeenCalledTimes(1);
    expect(runner.migrate).toHaveBeenCalledTimes(2);
  });

  it('writes nothing when a config in a monorepo fails to migrate', async () => {
    runner.migrate.mockImplementation((specifier: string) =>
      specifier.includes('packages/b')
        ? Promise.reject(new Error('cannot load config'))
        : migrateConfig(
            specifier === 'eslint-config-skuba'
              ? BASELINE_ESLINT_CONFIG
              : CUSTOM_ESLINT_CONFIG,
          ),
    );

    const files = {
      'packages/a/eslint.config.mjs': CUSTOM_ESLINT_CONFIG_JS,
      'packages/b/eslint.config.ts': CUSTOM_ESLINT_CONFIG_JS,
    };
    vol.fromJSON(files, process.cwd());

    await expect(migrateEslintToOxlint(baseArgs)).rejects.toThrow(
      'cannot load config',
    );

    expect(volToJson()).toStrictEqual(files);
    expect(runner.cleanup).toHaveBeenCalledTimes(1);
    expect(exec).not.toHaveBeenCalled();
  });

  it('still applies when the install fails', async () => {
    vi.mocked(exec).mockRejectedValue(new Error('install failed'));

    vol.fromJSON(
      {
        'eslint.config.js': "export { default } from 'eslint-config-skuba';\n",
      },
      process.cwd(),
    );

    await expect(migrateEslintToOxlint(baseArgs)).resolves.toStrictEqual({
      result: 'apply',
    } satisfies PatchReturnType);
  });
});

describe('tryMigrateEslintToOxlint', () => {
  afterEach(() => {
    vi.resetAllMocks();
    vol.reset();
  });

  it('skips on error', async () => {
    findRoot.mockRejectedValue(new Error('boom'));

    await expect(tryMigrateEslintToOxlint(baseArgs)).resolves.toStrictEqual({
      result: 'skip',
      reason: 'due to an error',
    } satisfies PatchReturnType);
  });
});
