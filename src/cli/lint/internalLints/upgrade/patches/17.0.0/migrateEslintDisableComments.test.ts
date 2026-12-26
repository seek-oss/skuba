import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import memfs, { vol } from '../../../../../../testing/memfs.js';
import type { PatchConfig, PatchReturnType } from '../../index.js';

import {
  migrateEslintDisableComments,
  rewriteEslintDisableComment,
  rewriteFileEslintDisableComments,
  tryMigrateEslintDisableComments,
} from './migrateEslintDisableComments.js';

vi.mock('fs-extra', () => ({
  default: memfs,
  ...memfs,
}));

vi.mock('@skuba-lib/api/git', async () => ({
  ...(await vi.importActual<object>('@skuba-lib/api/git')),
  findRoot: vi.fn(),
}));

import * as Git from '@skuba-lib/api/git';

const findRoot = vi.mocked(Git.findRoot);

const volToJson = () => vol.toJSON(process.cwd(), undefined, true);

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

describe('rewriteEslintDisableComment', () => {
  it.each([
    [
      '// eslint-disable-next-line no-restricted-syntax',
      '// eslint-disable-next-line eslint-js/no-restricted-syntax',
    ],
    [
      '/* eslint-disable no-restricted-syntax */',
      '/* eslint-disable eslint-js/no-restricted-syntax */',
    ],
    [
      '/* eslint-enable no-restricted-syntax */',
      '/* eslint-enable eslint-js/no-restricted-syntax */',
    ],
    [
      '// eslint-disable-line no-console, spaced-comment -- legacy',
      '// eslint-disable-line no-console, eslint-js/spaced-comment -- legacy',
    ],
    [
      '// eslint-disable-next-line no-process-exit',
      '// eslint-disable-next-line unicorn/no-process-exit',
    ],
    [
      // Matches the name that oxc-config-seek enables the rule under.
      '// eslint-disable-next-line no-sync',
      '// eslint-disable-next-line node/no-sync',
    ],
  ])('rewrites %s', (input, expected) => {
    expect(rewriteEslintDisableComment(input)).toBe(expected);
  });

  it.each([
    '// eslint-disable-next-line no-console',
    '// eslint-disable-next-line eslint-js/no-restricted-syntax',
    '/* eslint-disable */',
    '// a regular comment about no-restricted-syntax',
  ])('leaves %s alone', (input) => {
    expect(rewriteEslintDisableComment(input)).toBeNull();
  });
});

describe('rewriteFileEslintDisableComments', () => {
  it('rewrites block comments that list rules on later lines', async () => {
    const contents = `/* eslint-disable
  no-console,
  no-process-exit
*/
process.exit(1);
`;

    await expect(rewriteFileEslintDisableComments('src/foo.ts', contents))
      .resolves.toBe(`/* eslint-disable no-console, unicorn/no-process-exit */
process.exit(1);
`);
  });

  it('does not rewrite strings', async () => {
    const contents = `const message = '// eslint-disable-next-line no-restricted-syntax';

export class Foo {
  // eslint-disable-next-line no-restricted-syntax
  get bar() {
    return message;
  }
}
`;

    await expect(rewriteFileEslintDisableComments('src/foo.ts', contents))
      .resolves
      .toBe(`const message = '// eslint-disable-next-line no-restricted-syntax';

export class Foo {
  // eslint-disable-next-line eslint-js/no-restricted-syntax
  get bar() {
    return message;
  }
}
`);
  });

  it('handles TSX files', async () => {
    const contents = `export const Foo = () => (
  // eslint-disable-next-line no-restricted-syntax
  <div />
);
`;

    await expect(
      rewriteFileEslintDisableComments('src/foo.tsx', contents),
    ).resolves.toContain('eslint-js/no-restricted-syntax');
  });
});

describe('migrateEslintDisableComments', () => {
  afterEach(() => {
    vi.resetAllMocks();
    vol.reset();
  });

  beforeEach(async () => {
    await vol.promises.mkdir(process.cwd(), { recursive: true });
    findRoot.mockResolvedValue(process.cwd());
  });

  it('skips when there is nothing to rename', async () => {
    vol.fromJSON(
      { 'src/index.ts': '// eslint-disable-next-line no-console\n' },
      process.cwd(),
    );

    await expect(migrateEslintDisableComments(baseArgs)).resolves.toStrictEqual(
      {
        result: 'skip',
        reason: 'no ESLint disable comments to rename',
      } satisfies PatchReturnType,
    );
  });

  it('does not modify files in lint mode', async () => {
    const files = {
      'src/index.ts':
        '// eslint-disable-next-line no-restricted-syntax\nexport const a = 1;\n',
    };
    vol.fromJSON(files, process.cwd());

    await expect(
      migrateEslintDisableComments({ ...baseArgs, mode: 'lint' }),
    ).resolves.toStrictEqual({ result: 'apply' } satisfies PatchReturnType);

    expect(volToJson()).toStrictEqual(files);
  });

  it('rewrites comments in format mode', async () => {
    vol.fromJSON(
      {
        'src/index.ts':
          '// eslint-disable-next-line no-restricted-syntax\nexport const a = 1;\n',
        'scripts/run.js':
          '// eslint-disable-next-line no-process-exit\nprocess.exit(1);\n',
        'node_modules/foo/index.js':
          '// eslint-disable-next-line no-restricted-syntax\n',
      },
      process.cwd(),
    );

    await expect(migrateEslintDisableComments(baseArgs)).resolves.toStrictEqual(
      { result: 'apply' } satisfies PatchReturnType,
    );

    expect(volToJson()).toStrictEqual({
      'src/index.ts':
        '// eslint-disable-next-line eslint-js/no-restricted-syntax\nexport const a = 1;\n',
      'scripts/run.js':
        '// eslint-disable-next-line unicorn/no-process-exit\nprocess.exit(1);\n',
      'node_modules/foo/index.js':
        '// eslint-disable-next-line no-restricted-syntax\n',
    });
  });
});

describe('files that ESLint still lints', () => {
  afterEach(() => {
    vi.resetAllMocks();
    vol.reset();
  });

  it('only rewrites comments where Oxlint applies', async () => {
    await vol.promises.mkdir(process.cwd(), { recursive: true });
    findRoot.mockResolvedValue(process.cwd());

    const comment = '// eslint-disable-next-line no-sync\n';
    const renamed = '// eslint-disable-next-line node/no-sync\n';

    vol.fromJSON(
      {
        '.oxlintrc.json': '{}',
        'src/index.ts': comment,
        'packages/eslint/eslint.config.js': '',
        'packages/eslint/src/index.ts': comment,
        'packages/eslint/nested/oxlint.config.ts': '',
        'packages/eslint/nested/index.ts': comment,
        'packages/both/eslint.config.js': '',
        'packages/both/oxlint.config.ts': '',
        'packages/both/index.ts': comment,
      },
      process.cwd(),
    );

    await expect(migrateEslintDisableComments(baseArgs)).resolves.toStrictEqual(
      { result: 'apply' } satisfies PatchReturnType,
    );

    expect(volToJson()).toMatchObject({
      'src/index.ts': renamed,
      'packages/eslint/src/index.ts': comment,
      'packages/eslint/nested/index.ts': renamed,
      'packages/both/index.ts': renamed,
    });
  });
});

describe('tryMigrateEslintDisableComments', () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('skips on error', async () => {
    findRoot.mockRejectedValue(new Error('boom'));

    await expect(
      tryMigrateEslintDisableComments(baseArgs),
    ).resolves.toStrictEqual({
      result: 'skip',
      reason: 'due to an error',
    } satisfies PatchReturnType);
  });
});
