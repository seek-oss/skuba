import type { Patches } from '../../index.js';

import { tryMigrateNode26 } from './migrateNode26.js';
import { tryPatchTsdownUnbundle } from './patchTsdownUnbundle.js';

export const patches: Patches = [
  {
    apply: tryMigrateNode26,
    description: 'Migrate Node.js 26',
  },
  {
    apply: tryPatchTsdownUnbundle,
    description:
      'Unbundle tsdown.config files to avoid shipping translations and CSS in packages that use tsdown for non-translation purposes',
  },
];
