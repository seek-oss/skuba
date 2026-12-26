import os from 'os';
import path from 'path';
import { stripVTControlCharacters } from 'util';

import { mkdtemp, readFile, rm, writeFile } from 'fs-extra';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Logger } from '../../utils/logging.js';

import { formatDiagnostics, ruleNameFromCode, runOxlint } from './oxlint.js';

const originalCwd = process.cwd();

let capturedOutput: string[] = [];

const output = () =>
  stripVTControlCharacters(capturedOutput.join('\n')).replace(
    /in [\d.]+m?s/g,
    'in <time>',
  );

const logger = {
  debug: vi.fn(),
  err: vi.fn((...args: unknown[]) => {
    capturedOutput.push(args.join(' '));
  }),
  plain: vi.fn((...args: unknown[]) => {
    capturedOutput.push(args.join(' '));
  }),
  timing: () => '<time>',
} as Partial<Logger> as Logger;

let dir: string;

const writeFixture = (name: string, contents: string) =>
  writeFile(path.join(dir, name), contents);

const readFixture = (name: string) => readFile(path.join(dir, name), 'utf-8');

// A minimal config that avoids type-aware rules, so the test doesn't depend on
// a TypeScript project or `oxlint-tsgolint` resolving from the temp directory.
const CONFIG = JSON.stringify({
  categories: { correctness: 'off' },
  rules: {
    'no-console': 'warn',
    'no-var': 'error',
    'no-debugger': 'error',
  },
});

beforeEach(async () => {
  capturedOutput = [];
  dir = await mkdtemp(path.join(os.tmpdir(), 'skuba-oxlint-'));
  process.chdir(dir);
});

afterEach(async () => {
  process.chdir(originalCwd);
  await rm(dir, { recursive: true, force: true });
});

describe('runOxlint', () => {
  it('fails when no config file is found', async () => {
    await writeFixture('a.js', 'export const a = 1;\n');

    // Supply a nonexistent override so the test isn't affected by any config
    // file above the temp directory.
    const result = await runOxlint(
      'lint',
      logger,
      path.join(dir, 'oxlint.config.ts'),
    );

    expect(result.ok).toBe(false);
    expect(result.errors).toStrictEqual([]);
  });

  it('reports no issues for clean files', async () => {
    await writeFixture('.oxlintrc.json', CONFIG);
    await writeFixture('a.js', 'export const a = 1;\n');

    const result = await runOxlint(
      'lint',
      logger,
      path.join(dir, '.oxlintrc.json'),
    );

    expect(result).toStrictEqual({
      errors: [],
      fixable: false,
      ok: true,
      output: '',
      warnings: [],
    });
    expect(output()).toBe('Processed 1 file in <time>.');
  });

  it('separates errors from warnings in lint mode', async () => {
    await writeFixture('.oxlintrc.json', CONFIG);
    await writeFixture(
      'a.js',
      'var a = 1;\nconsole.log(a);\nexport default a;\n',
    );

    const result = await runOxlint(
      'lint',
      logger,
      path.join(dir, '.oxlintrc.json'),
    );

    expect(result.ok).toBe(false);
    expect(result.fixable).toBe(true);
    expect(result.errors.map((d) => d.code)).toStrictEqual(['eslint(no-var)']);
    expect(result.warnings.map((d) => d.code)).toStrictEqual([
      'eslint(no-console)',
    ]);
    expect(result.errors[0]?.labels[0]?.span).toMatchObject({
      line: 1,
      column: 1,
    });

    expect(output()).toContain('a.js');
    expect(output()).toContain('1:1  error  Unexpected var');
    expect(output()).toContain('eslint/no-var');
    expect(output()).toContain('2 problems (1 error, 1 warning)');

    // Lint mode must not modify files.
    await expect(readFixture('a.js')).resolves.toBe(
      'var a = 1;\nconsole.log(a);\nexport default a;\n',
    );
  });

  it('succeeds when there are no files to lint', async () => {
    await writeFixture('.oxlintrc.json', CONFIG);

    const result = await runOxlint(
      'lint',
      logger,
      path.join(dir, '.oxlintrc.json'),
    );

    expect(result.ok).toBe(true);
    expect(output()).toBe('Processed 0 files in <time>.');
  });

  it('prints configured rule messages', async () => {
    await writeFixture(
      '.oxlintrc.json',
      JSON.stringify({
        categories: { correctness: 'off' },
        rules: {
          'no-restricted-imports': [
            'error',
            { paths: [{ name: 'fs', message: 'Prefer fs-extra.' }] },
          ],
        },
      }),
    );
    await writeFixture('a.js', "import fs from 'fs';\nexport default fs;\n");

    const result = await runOxlint(
      'lint',
      logger,
      path.join(dir, '.oxlintrc.json'),
    );

    expect(result.ok).toBe(false);
    expect(output()).toContain('      Prefer fs-extra.');
  });

  it('applies fixes in format mode', async () => {
    await writeFixture('.oxlintrc.json', CONFIG);
    await writeFixture('a.js', 'var a = 1;\nexport default a;\n');

    const result = await runOxlint(
      'format',
      logger,
      path.join(dir, '.oxlintrc.json'),
    );

    expect(result.ok).toBe(true);
    await expect(readFixture('a.js')).resolves.toBe(
      'const a = 1;\nexport default a;\n',
    );
  });

  it('repeats fixes that overlap until none remain', async () => {
    await writeFixture(
      '.oxlintrc.json',
      JSON.stringify({
        categories: { correctness: 'off' },
        rules: { 'no-else-return': 'error', 'no-implicit-coercion': 'error' },
      }),
    );
    // Oxlint needs three passes to fix this.
    await writeFixture(
      'a.js',
      `export function f(a, b) {
  if (a) {
    return 1;
  } else {
    if (b) {
      return 2;
    } else {
      return !!b;
    }
  }
}
`,
    );

    const result = await runOxlint(
      'format',
      logger,
      path.join(dir, '.oxlintrc.json'),
    );

    expect(result.ok).toBe(true);

    const fixed = await readFixture('a.js');
    expect(fixed).toContain('return Boolean(b);');
    expect(fixed).not.toContain('else');
  });

  it('reports a file that is not UTF-8', async () => {
    await writeFixture('.oxlintrc.json', CONFIG);
    await writeFile(
      path.join(dir, 'a.js'),
      Buffer.from('export const a = "caf\xe9";\n', 'latin1'),
    );

    const result = await runOxlint(
      'lint',
      logger,
      path.join(dir, '.oxlintrc.json'),
    );

    expect(result.ok).toBe(false);
    expect(result.fixable).toBe(false);
    expect(result.errors[0]?.filename).toBeUndefined();
    expect(output()).toContain('(no file)');
    expect(output()).toContain('invalid utf-8 sequence');
  });

  it.each([{ denyWarnings: true }, { maxWarnings: 0 }])(
    'fails on warnings when the config sets %j',
    async (options) => {
      await writeFixture(
        '.oxlintrc.json',
        JSON.stringify({
          options,
          categories: { correctness: 'off' },
          rules: { 'no-console': 'warn' },
        }),
      );
      await writeFixture('a.js', 'console.log(1);\n');

      const result = await runOxlint(
        'lint',
        logger,
        path.join(dir, '.oxlintrc.json'),
      );

      expect(result.ok).toBe(false);
      expect(result.errors).toStrictEqual([]);
      expect(result.warnings).toHaveLength(1);
      expect(result.output).toContain('Unexpected console statement.');
    },
  );

  it.each`
    rule            | severity   | source                       | ok       | fixable
    ${'no-var'}     | ${'warn'}  | ${'var a = 1;'}              | ${true}  | ${true}
    ${'no-console'} | ${'warn'}  | ${'console.log(1);'}         | ${true}  | ${false}
    ${'no-console'} | ${'error'} | ${'console.log(1);'}         | ${false} | ${false}
    ${'no-var'}     | ${'error'} | ${'var a = 1; export { a }'} | ${false} | ${true}
  `(
    'reports $rule at $severity as fixable: $fixable',
    async ({ rule, severity, source, ok, fixable }) => {
      await writeFixture(
        '.oxlintrc.json',
        JSON.stringify({
          categories: { correctness: 'off' },
          rules: { [rule as string]: severity as string },
        }),
      );
      await writeFixture('a.js', `${source as string}\n`);

      await expect(
        runOxlint('lint', logger, path.join(dir, '.oxlintrc.json')),
      ).resolves.toMatchObject({ ok, fixable });
    },
  );

  it('reports an exec failure for an invalid config', async () => {
    await writeFixture('.oxlintrc.json', '{ "rules": { "no-var": "nope" } }');
    await writeFixture('a.js', 'export const a = 1;\n');

    const result = await runOxlint(
      'lint',
      logger,
      path.join(dir, '.oxlintrc.json'),
    );

    expect(result.ok).toBe(false);
    expect(result.errors).toStrictEqual([]);
    expect(result.output).not.toBe('');
    expect(logger.err).toHaveBeenCalledWith('oxlint failed to run.');
  });
});

describe('ruleNameFromCode', () => {
  it.each`
    code                                  | expected
    ${'typescript(no-floating-promises)'} | ${'typescript/no-floating-promises'}
    ${'eslint-js(no-restricted-syntax)'}  | ${'eslint-js/no-restricted-syntax'}
    ${'no-parens'}                        | ${'no-parens'}
    ${undefined}                          | ${undefined}
  `('$code -> $expected', ({ code, expected }) => {
    expect(ruleNameFromCode(code as string | undefined)).toBe(expected);
  });
});

describe('formatDiagnostics', () => {
  it('returns an empty string for no diagnostics', () => {
    expect(formatDiagnostics([])).toBe('');
  });

  it('groups diagnostics by file', () => {
    expect(
      stripVTControlCharacters(
        formatDiagnostics([
          {
            message: 'Unexpected var, use let or const instead.',
            code: 'eslint(no-var)',
            severity: 'error',
            filename: 'src/a.ts',
            labels: [{ span: { offset: 0, length: 3, line: 1, column: 1 } }],
          },
          {
            message: 'Unexpected console statement.',
            code: 'eslint(no-console)',
            severity: 'warning',
            filename: 'src/b.ts',
            help: 'Delete this console statement.',
            labels: [{ span: { offset: 10, length: 11, line: 2, column: 3 } }],
          },
          {
            message: 'Unexpected debugger statement.',
            code: 'eslint(no-debugger)',
            severity: 'error',
            filename: 'src/a.ts',
            labels: [{ span: { offset: 20, length: 9, line: 4, column: 1 } }],
          },
        ]),
      ),
    ).toMatchInlineSnapshot(`
      "src/a.ts
        1:1  error  Unexpected var, use let or const instead.  eslint/no-var
        4:1  error  Unexpected debugger statement.  eslint/no-debugger

      src/b.ts
        2:3  warning  Unexpected console statement.  eslint/no-console
             Delete this console statement.

      ✖ 3 problems (2 errors, 1 warning)"
    `);
  });
});
