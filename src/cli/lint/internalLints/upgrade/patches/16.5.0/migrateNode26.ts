import { inspect } from 'util';

import { log } from '../../../../../../utils/logging.js';
import { migrations } from '../../../../../migrate/index.js';
import type { PatchFunction } from '../../index.js';

export const tryMigrateNode26: PatchFunction = async (config) => {
  // skuba's templates and test fixtures look like project code to the
  // migration, so the repository is upgraded by hand instead.
  if (config.manifest.packageJson.name === 'skuba') {
    return { result: 'skip', reason: 'skuba is upgraded manually' };
  }

  try {
    if (config.mode === 'lint') {
      return {
        result: 'apply',
      };
    }

    await migrations.node26();

    return {
      result: 'apply',
    };
  } catch (err) {
    log.warn('Failed to migrate Node.js 26');
    log.subtle(inspect(err));
    return { result: 'skip', reason: 'due to an error' };
  }
};
