import type { Patches } from '../../index.js';

import { tryMigrateNode26 } from './migrateNode26.js';

export const patches: Patches = [
  {
    apply: tryMigrateNode26,
    description: 'Migrate Node.js 26',
  },
];
