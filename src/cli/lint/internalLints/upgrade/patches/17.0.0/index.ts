import type { Patches } from '../../index.js';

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
];
