import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import memfs, { vol } from '../../../../../../testing/memfs.js';
import { exec } from '../../../../../../utils/exec.js';
import { findLatestAllowedVersion } from '../../../../../../utils/findLatestAllowedVersion.js';
import type { PatchConfig, PatchReturnType } from '../../index.js';

import {
  migrateSkubaRelease,
  replaceSkubaRelease,
  tryMigrateSkubaRelease,
} from './migrateSkubaRelease.js';

vi.mock('fs-extra', () => ({
  default: memfs,
  ...memfs,
}));

vi.mock('@skuba-lib/api/git', async () => ({
  ...(await vi.importActual<object>('@skuba-lib/api/git')),
  findRoot: vi.fn(),
}));

vi.mock('../../../../../../utils/exec.js');
vi.mock('../../../../../../utils/findLatestAllowedVersion.js');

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

const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

describe('replaceSkubaRelease', () => {
  it.each([
    ['skuba release', 'semantic-release --success false'],
    [
      'pnpm --silent skuba release',
      'pnpm --silent semantic-release --success false',
    ],
    ['skuba release --dry-run', 'semantic-release --success false --dry-run'],
    [
      'pnpm build && skuba release',
      'pnpm build && semantic-release --success false',
    ],
  ])('replaces %s', (input, expected) => {
    expect(replaceSkubaRelease(input)).toBe(expected);
  });

  it.each(['skuba build', 'changeset publish', 'skuba releases'])(
    'leaves %s alone',
    (input) => {
      expect(replaceSkubaRelease(input)).toBe(input);
    },
  );
});

describe('migrateSkubaRelease', () => {
  afterEach(() => {
    vi.resetAllMocks();
    vol.reset();
  });

  beforeEach(async () => {
    await vol.promises.mkdir(process.cwd(), { recursive: true });
    findRoot.mockResolvedValue(process.cwd());
    vi.mocked(findLatestAllowedVersion).mockResolvedValue('25.0.3');
  });

  it('skips when skuba release is not used', async () => {
    vol.fromJSON(
      {
        'package.json': toJson({ scripts: { release: 'changeset publish' } }),
      },
      process.cwd(),
    );

    await expect(migrateSkubaRelease(baseArgs)).resolves.toEqual({
      result: 'skip',
      reason: 'no skuba release usage found',
    } satisfies PatchReturnType);
  });

  it('does not modify files in lint mode', async () => {
    const contents = toJson({ scripts: { release: 'skuba release' } });

    vol.fromJSON({ 'package.json': contents }, process.cwd());

    await expect(
      migrateSkubaRelease({ ...baseArgs, mode: 'lint' }),
    ).resolves.toEqual({ result: 'apply' } satisfies PatchReturnType);

    expect(volToJson()).toEqual({ 'package.json': contents });
    expect(exec).not.toHaveBeenCalled();
  });

  it('replaces skuba release and installs semantic-release', async () => {
    vol.fromJSON(
      {
        'package.json': toJson({
          name: 'my-package',
          scripts: {
            build: 'skuba build-package',
            release: 'pnpm --silent build && skuba release --dry-run',
          },
          devDependencies: { skuba: '16.5.0' },
        }),
      },
      process.cwd(),
    );

    await expect(migrateSkubaRelease(baseArgs)).resolves.toEqual({
      result: 'apply',
    } satisfies PatchReturnType);

    expect(volToJson()).toEqual({
      'package.json': toJson({
        name: 'my-package',
        scripts: {
          build: 'skuba build-package',
          release:
            'pnpm --silent build && semantic-release --success false --dry-run',
        },
        devDependencies: { skuba: '16.5.0', 'semantic-release': '25.0.3' },
      }),
    });
    expect(findLatestAllowedVersion).toHaveBeenCalledWith(
      'semantic-release',
      '^25.0.0',
    );
    expect(exec).toHaveBeenCalledWith(
      'pnpm',
      'install',
      '--frozen-lockfile=false',
      '--prefer-offline',
    );
  });

  it('does not add semantic-release when it is already a dependency', async () => {
    vol.fromJSON(
      {
        'package.json': toJson({
          scripts: { release: 'skuba release' },
          devDependencies: { 'semantic-release': '^24.0.0' },
        }),
      },
      process.cwd(),
    );

    await expect(migrateSkubaRelease(baseArgs)).resolves.toEqual({
      result: 'apply',
    } satisfies PatchReturnType);

    expect(volToJson()).toEqual({
      'package.json': toJson({
        scripts: { release: 'semantic-release --success false' },
        devDependencies: { 'semantic-release': '^24.0.0' },
      }),
    });
    expect(findLatestAllowedVersion).not.toHaveBeenCalled();
  });

  it('skips without writing when no semantic-release version satisfies the minimum release age', async () => {
    vi.mocked(findLatestAllowedVersion).mockResolvedValueOnce(null);

    const contents = toJson({ scripts: { release: 'skuba release' } });

    vol.fromJSON({ 'package.json': contents }, process.cwd());

    await expect(migrateSkubaRelease(baseArgs)).resolves.toEqual({
      result: 'skip',
      reason:
        'no semantic-release version satisfying the minimum release age was found; will retry later',
    } satisfies PatchReturnType);

    expect(volToJson()).toEqual({ 'package.json': contents });
    expect(exec).not.toHaveBeenCalled();
  });

  it('patches only the package.json files that use skuba release', async () => {
    const untouched = toJson({ scripts: { build: 'skuba build' } });

    vol.fromJSON(
      {
        'package.json': toJson({ private: true }),
        'packages/a/package.json': toJson({
          scripts: { release: 'skuba release' },
        }),
        'packages/b/package.json': untouched,
        'node_modules/c/package.json': toJson({
          scripts: { release: 'skuba release' },
        }),
      },
      process.cwd(),
    );

    await expect(migrateSkubaRelease(baseArgs)).resolves.toEqual({
      result: 'apply',
    } satisfies PatchReturnType);

    const files = volToJson();

    expect(files['packages/a/package.json']).toBe(
      toJson({
        scripts: { release: 'semantic-release --success false' },
        devDependencies: { 'semantic-release': '25.0.3' },
      }),
    );
    expect(files['packages/b/package.json']).toBe(untouched);
    expect(files['package.json']).toBe(toJson({ private: true }));
    expect(files['node_modules/c/package.json']).toBe(
      toJson({ scripts: { release: 'skuba release' } }),
    );
  });
});

describe('tryMigrateSkubaRelease', () => {
  afterEach(() => {
    vi.resetAllMocks();
    vol.reset();
  });

  it('skips on error', async () => {
    findRoot.mockRejectedValue(new Error('boom'));

    await expect(tryMigrateSkubaRelease(baseArgs)).resolves.toEqual({
      result: 'skip',
      reason: 'due to an error',
    } satisfies PatchReturnType);
  });
});
