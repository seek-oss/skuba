import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';

import { execa } from 'execa';
import fs from 'fs-extra';
import { defaultConfig } from 'pnpm-plugin-skuba';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createExec } from '../../../../../../utils/exec.js';
import { detectPnpmMajorVersion } from '../../../../../../utils/pnpmVersion.js';

import {
  DLX_PACKAGES,
  RESOLVE_HOOK_SOURCE,
  createOxlintMigrateRunner,
  createWrapperSource,
  parseSkippedRules,
  parseWarnings,
  pnpmDlxConfigFlags,
  resolveBaselineSpecifier,
} from './oxlintMigrateDlx.js';

vi.mock('../../../../../../utils/exec.js');
vi.mock('../../../../../../utils/pnpmVersion.js');

let tempDir: string;

beforeEach(async () => {
  tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'skuba-test-'));
});

afterEach(async () => {
  vi.resetAllMocks();
  await fs.promises.rm(tempDir, { force: true, recursive: true });
});

const write = async (filePath: string, contents: string) => {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  await fs.promises.writeFile(filePath, contents);
};

describe('DLX_PACKAGES', () => {
  it('keeps @oxlint/migrate in step with oxlint', async () => {
    const packageJson = JSON.parse(
      await fs.promises.readFile(
        path.join(import.meta.dirname, '../../../../../../../package.json'),
        'utf8',
      ),
    ) as { dependencies: Record<string, string> };

    expect(DLX_PACKAGES['@oxlint/migrate']).toBe(
      packageJson.dependencies.oxlint,
    );
  });
});

describe('pnpmDlxConfigFlags', () => {
  it('passes the supply-chain settings from pnpm-plugin-skuba', () => {
    const flags = pnpmDlxConfigFlags(defaultConfig);

    expect(flags).toContain('--config.blockExoticSubdeps=true');
    expect(flags).toContain(
      `--config.minimumReleaseAge=${defaultConfig.minimumReleaseAge}`,
    );
    expect(flags).toContain('--config.trustPolicy=no-downgrade');

    for (const name of defaultConfig.minimumReleaseAgeExclude) {
      expect(flags).toContain(`--config.minimumReleaseAgeExclude=${name}`);
    }

    for (const name of defaultConfig.trustPolicyExclude) {
      expect(flags).toContain(`--config.trustPolicyExclude=${name}`);
    }
  });

  it('ignores settings that cannot be passed on the command line', () => {
    expect(
      pnpmDlxConfigFlags({
        allowBuilds: { esbuild: true },
        publicHoistPattern: ['eslint'],
        strictDepBuilds: true,
      }),
    ).toStrictEqual([]);
  });
});

describe('parseSkippedRules', () => {
  it('reads the skipped rules from --details output', () => {
    const stdout = `
✨ /tmp/out.json created with 149 rules.

   Skipped 3 rules:
     - 1 Nursery
       - @typescript-eslint/prefer-optional-chain
     - 2 Unsupported
       - import-x/no-unresolved: Will always contain false positives due to module resolution complexity.
       - quotes: Deprecated stylistic rule, can be used via the stylistic eslint plugin as a JS Plugin if necessary.

👉 Re-run with flags to include more:
     npx @oxlint/migrate eslint.config.js --with-nursery
`;

    expect(parseSkippedRules(stdout)).toStrictEqual(
      new Set([
        '@typescript-eslint/prefer-optional-chain',
        'import-x/no-unresolved',
        'quotes',
      ]),
    );
  });
});

describe('parseWarnings', () => {
  it('joins warnings with their details', () => {
    const stderr = `Progress: resolved 1, done
⚠️  Warnings (2):
   * Settings not migrated (not supported by oxlint):
     * \`import-x/resolver\`
     * \`n\`
   * special parser detected: foo`;

    expect(parseWarnings(stderr)).toStrictEqual(
      new Set([
        'Settings not migrated (not supported by oxlint): `import-x/resolver` `n`',
        'special parser detected: foo',
      ]),
    );
  });

  it('ignores other output', () => {
    expect(parseWarnings('   * not a warning')).toStrictEqual(new Set());
  });
});

describe('createWrapperSource', () => {
  it('loads a config from its own directory', async () => {
    const configPath = path.join(tempDir, 'packages/a/eslint.config.mjs');
    const wrapperPath = path.join(tempDir, 'wrapper.mjs');

    await write(path.join(tempDir, 'packages/a/ignores.json'), '["lib/"]');
    await write(
      configPath,
      `import fs from 'node:fs';
export default [{ ignores: JSON.parse(fs.readFileSync('./ignores.json', 'utf8')) }];
`,
    );
    await write(
      wrapperPath,
      createWrapperSource(
        pathToFileURL(configPath).href,
        path.dirname(configPath),
      ),
    );

    const { stdout } = await execa(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `console.log(JSON.stringify((await import(${JSON.stringify(
          pathToFileURL(wrapperPath).href,
        )})).default));`,
      ],
      { cwd: tempDir },
    );

    expect(JSON.parse(stdout)).toStrictEqual([{ ignores: ['lib/'] }]);
  });

  it('renames rules that @oxlint/migrate would drop', async () => {
    const configPath = path.join(tempDir, 'eslint.config.mjs');
    const wrapperPath = path.join(tempDir, 'wrapper.mjs');

    await write(
      configPath,
      `export default [
  { ignores: ['lib/'] },
  { rules: { 'no-sync': 'error', 'no-console': 'warn' } },
];
`,
    );
    await write(
      wrapperPath,
      createWrapperSource(pathToFileURL(configPath).href),
    );

    const { default: config } = (await import(
      pathToFileURL(wrapperPath).href
    )) as { default: unknown };

    expect(config).toStrictEqual([
      { ignores: ['lib/'] },
      { rules: { 'node/no-sync': 'error', 'no-console': 'warn' } },
    ]);
  });
});

describe('RESOLVE_HOOK_SOURCE', () => {
  it('falls back to resolving bare imports from the entrypoint', async () => {
    const hookPath = path.join(tempDir, 'hook.mjs');
    const entryPath = path.join(tempDir, 'dlx/entry.mjs');
    const configPath = path.join(tempDir, 'consumer/eslint.config.mjs');

    await write(hookPath, RESOLVE_HOOK_SOURCE);
    await write(
      path.join(tempDir, 'dlx/node_modules/fake-config/package.json'),
      JSON.stringify({ name: 'fake-config', type: 'module', main: 'index.js' }),
    );
    await write(
      path.join(tempDir, 'dlx/node_modules/fake-config/index.js'),
      "export default 'from dlx';\n",
    );
    await write(configPath, "export { default } from 'fake-config';\n");
    await write(
      entryPath,
      `const { default: value } = await import(process.argv[2]);\nconsole.log(value);\n`,
    );

    const stdout = (
      await execa(process.execPath, [
        `--import=${pathToFileURL(hookPath).href}`,
        entryPath,
        pathToFileURL(configPath).href,
      ])
    ).stdout;

    expect(stdout.trim()).toBe('from dlx');
  });

  const runWithHook = async (configSource: string, configName: string) => {
    const hookPath = path.join(tempDir, 'hook.mjs');
    const entryPath = path.join(tempDir, 'dlx/entry.mjs');
    const configPath = path.join(tempDir, 'consumer', configName);

    await write(hookPath, RESOLVE_HOOK_SOURCE);
    await write(
      path.join(tempDir, 'dlx/node_modules/eslint-config-skuba/package.json'),
      JSON.stringify({ name: 'eslint-config-skuba', main: 'index.js' }),
    );
    await write(
      path.join(tempDir, 'dlx/node_modules/eslint-config-skuba/index.js'),
      "module.exports = [{ rules: { 'no-console': 'error' } }];\n",
    );
    await write(configPath, configSource);
    await write(
      entryPath,
      `const { default: value } = await import(process.argv[2]);\nconsole.log(JSON.stringify(value));\n`,
    );

    const { stdout } = await execa(
      process.execPath,
      [
        `--import=${pathToFileURL(hookPath).href}`,
        entryPath,
        pathToFileURL(configPath).href,
      ],
      // pnpm sets NODE_PATH, which would find this repo's eslint-config-skuba.
      { env: { NODE_PATH: '' } },
    );

    return JSON.parse(stdout) as unknown;
  };

  it('falls back for a CommonJS require', async () => {
    await expect(
      runWithHook(
        "module.exports = [...require('eslint-config-skuba')];\n",
        'eslint.config.cjs',
      ),
    ).resolves.toStrictEqual([{ rules: { 'no-console': 'error' } }]);
  });

  it.each(['skuba/config/eslint', 'skuba/config/eslint.js'])(
    'redirects the removed %s export to eslint-config-skuba',
    async (specifier) => {
      await expect(
        runWithHook(
          `export { default } from '${specifier}';\n`,
          'eslint.config.mjs',
        ),
      ).resolves.toStrictEqual([{ rules: { 'no-console': 'error' } }]);
    },
  );

  it('falls back to the dependencies of ESLint', async () => {
    const eslintDir = path.join(tempDir, 'store/node_modules/eslint');
    await write(
      path.join(eslintDir, 'package.json'),
      JSON.stringify({ name: 'eslint', main: 'index.js' }),
    );
    await write(path.join(eslintDir, 'index.js'), '');
    await write(
      path.join(tempDir, 'store/node_modules/@eslint/js/package.json'),
      JSON.stringify({ name: '@eslint/js', main: 'index.js' }),
    );
    await write(
      path.join(tempDir, 'store/node_modules/@eslint/js/index.js'),
      "module.exports = 'from eslint';\n",
    );
    await fs.promises.mkdir(path.join(tempDir, 'dlx/node_modules'), {
      recursive: true,
    });
    await fs.promises.symlink(
      eslintDir,
      path.join(tempDir, 'dlx/node_modules/eslint'),
    );

    await expect(
      runWithHook("export { default } from '@eslint/js';\n", 'config.mjs'),
    ).resolves.toBe('from eslint');
    await expect(
      runWithHook("module.exports = require('@eslint/js');\n", 'config.cjs'),
    ).resolves.toBe('from eslint');
  });

  it('keeps the error code when an optional package is missing', async () => {
    await expect(
      runWithHook(
        `let code;
try {
  require('skuba-no-such-package');
} catch (error) {
  code = error.code;
}
module.exports = code;
`,
        'config.cjs',
      ),
    ).resolves.toBe('MODULE_NOT_FOUND');
  });

  it('loads a TypeScript config with jiti like ESLint does', async () => {
    const hookPath = path.join(tempDir, 'hook.mjs');
    const entryPath = path.join(tempDir, 'dlx/entry.mjs');
    const wrapperPath = path.join(tempDir, 'wrapper/wrapper.mjs');
    const configPath = path.join(tempDir, 'consumer/eslint.config.ts');

    await write(hookPath, RESOLVE_HOOK_SOURCE);
    await fs.promises.mkdir(path.join(tempDir, 'dlx/node_modules'), {
      recursive: true,
    });
    await fs.promises.symlink(
      path.dirname(createRequire(import.meta.url).resolve('jiti/package.json')),
      path.join(tempDir, 'dlx/node_modules/jiti'),
    );
    await write(
      path.join(tempDir, 'dlx/node_modules/fake-config/package.json'),
      JSON.stringify({ name: 'fake-config', type: 'module', main: 'index.js' }),
    );
    await write(
      path.join(tempDir, 'dlx/node_modules/fake-config/index.js'),
      "export default [{ rules: { 'no-console': 'error' } }];\n",
    );
    await write(
      configPath,
      `import base from 'fake-config';
import { level } from './level';

enum Severity {
  Off = 'off',
}

export default [
  ...base,
  { rules: { 'no-sync': level, 'no-console': Severity.Off } },
];
`,
    );
    await write(
      path.join(tempDir, 'consumer/level.ts'),
      "export const level: string = 'error';\n",
    );
    await write(
      wrapperPath,
      createWrapperSource(pathToFileURL(configPath).href),
    );
    await write(
      entryPath,
      `const { default: value } = await import(process.argv[2]);\nconsole.log(JSON.stringify(value));\n`,
    );

    const stdout = (
      await execa(process.execPath, [
        `--import=${pathToFileURL(hookPath).href}`,
        entryPath,
        pathToFileURL(wrapperPath).href,
      ])
    ).stdout;

    expect(JSON.parse(stdout)).toStrictEqual([
      { rules: { 'no-console': 'error' } },
      { rules: { 'node/no-sync': 'error', 'no-console': 'off' } },
    ]);
  });
});

describe('resolveBaselineSpecifier', () => {
  it('resolves the copy of eslint-config-skuba next to the config', async () => {
    const entry = path.join(
      tempDir,
      'node_modules/eslint-config-skuba/index.cjs',
    );
    await write(
      path.join(tempDir, 'node_modules/eslint-config-skuba/package.json'),
      JSON.stringify({ name: 'eslint-config-skuba', main: 'index.cjs' }),
    );
    await write(entry, 'module.exports = [];\n');

    expect(
      resolveBaselineSpecifier(
        path.join(tempDir, 'packages/a/eslint.config.js'),
      ),
    ).toBe(pathToFileURL(await fs.promises.realpath(entry)).href);
  });
});

describe('createOxlintMigrateRunner', () => {
  it('runs @oxlint/migrate through pnpm dlx', async () => {
    vi.mocked(detectPnpmMajorVersion).mockResolvedValue(11);

    const execInRoot = vi.fn(async (_command: string, ...args: string[]) => {
      await write(args.at(-1)!, JSON.stringify({ rules: { eqeqeq: 'error' } }));
      return {
        stdout: '       - quotes: Deprecated.\n',
        stderr: '⚠️  Warnings (1):\n   * careful\n',
      };
    });
    vi.mocked(createExec).mockReturnValue(execInRoot as never);

    const runner = await createOxlintMigrateRunner(tempDir);

    await expect(runner.migrate('eslint-config-skuba')).resolves.toStrictEqual({
      config: { rules: { eqeqeq: 'error' } },
      skippedRules: new Set(['quotes']),
      warnings: new Set(['careful']),
    });

    const [command, ...args] = execInRoot.mock.calls[0]!;

    expect(command).toBe('pnpm');
    expect(args).toContain(
      `--config.minimumReleaseAge=${defaultConfig.minimumReleaseAge}`,
    );
    expect(args).toContain('--package=eslint-config-skuba@^10.0.0');
    expect(args.slice(args.indexOf('dlx'), args.indexOf('dlx') + 2)).toEqual([
      'dlx',
      'migrate',
    ]);

    const [options] = vi.mocked(createExec).mock.calls[0]!;

    expect(options).toMatchObject({
      cwd: tempDir,
      env: { NODE_OPTIONS: expect.stringContaining('--import=file://') },
    });

    const wrapperPath = args[args.indexOf('migrate') + 1]!;

    await expect(fs.promises.readFile(wrapperPath, 'utf8')).resolves.toContain(
      `const specifier = "eslint-config-skuba";`,
    );

    await runner.cleanup();

    await expect(fs.promises.access(wrapperPath)).rejects.toThrow();
  });
});
