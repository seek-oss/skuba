import type { Patches } from '../../index.js';

import { tryMigrateNode26 } from './migrateNode26.js';
import { tryMigrateSkubaRelease } from './migrateSkubaRelease.js';

export const patches: Patches = [
  {
    apply: tryMigrateNode26,
    description: 'Migrate Node.js 26',
  },
  {
    apply: tryMigrateSkubaRelease,
    description: 'Replace skuba release with semantic-release',
  },
];
