import type { Patches } from '../../index.js';
import { tryPatchTsconfig } from '../16.1.0/patchTsconfig.js';

import { tryMigrateEslintDisableComments } from './migrateEslintDisableComments.js';
import { tryMigrateEslintToOxlint } from './migrateEslintToOxlint.js';

export const patches: Patches = [
  {
    apply: tryMigrateEslintToOxlint,
    description: 'Migrate ESLint config to Oxlint',
  },
  {
    apply: tryMigrateEslintDisableComments,
    description: 'Rename rules in ESLint disable comments for Oxlint',
  },
  {
    // Oxlint's type-aware rules reject `baseUrl`, which may have been added
    // since the 16.1.0 patch removed it.
    apply: tryPatchTsconfig,
    description: 'Remove baseUrl from tsconfig.json for Oxlint',
  },
];
