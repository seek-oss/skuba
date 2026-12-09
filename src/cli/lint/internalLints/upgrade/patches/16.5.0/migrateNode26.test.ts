import { afterEach, describe, expect, it, vi } from 'vitest';

import { configForPackageManager } from '../../../../../../utils/packageManager.js';
import { migrations } from '../../../../../migrate/index.js';
import type { PatchConfig } from '../../index.js';

import { tryMigrateNode26 } from './migrateNode26.js';

vi.mock('../../../../../migrate/index.js', () => ({
  migrations: { node26: vi.fn() },
}));

const configFor = (name: string, mode: PatchConfig['mode']): PatchConfig => ({
  manifest: {
    packageJson: { name, version: '1.0.0', readme: 'README.md', _id: name },
    path: 'package.json',
  },
  packageManager: configForPackageManager('pnpm'),
  mode,
});

describe('tryMigrateNode26', () => {
  afterEach(() => vi.resetAllMocks());

  it('migrates a project in format mode', async () => {
    await expect(tryMigrateNode26(configFor('app', 'format'))).resolves.toEqual(
      { result: 'apply' },
    );

    expect(migrations.node26).toHaveBeenCalledTimes(1);
  });

  it('reports the migration in lint mode without running it', async () => {
    await expect(tryMigrateNode26(configFor('app', 'lint'))).resolves.toEqual({
      result: 'apply',
    });

    expect(migrations.node26).not.toHaveBeenCalled();
  });

  it.each(['format', 'lint'] as const)(
    'skips the skuba repository in %s mode',
    async (mode) => {
      await expect(tryMigrateNode26(configFor('skuba', mode))).resolves.toEqual(
        { result: 'skip', reason: 'skuba is upgraded manually' },
      );

      expect(migrations.node26).not.toHaveBeenCalled();
    },
  );
});
