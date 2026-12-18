import { styleText } from 'node:util';

import { createLogger } from '../../utils/logging.js';
import { runOxlint } from '../adapter/oxlint.js';

import type { Input } from './types.js';

const LOG_PREFIX = styleText('magenta', 'Oxlint │');

export const runOxlintInNewProcess = ({ debug, oxlintConfigFile }: Input) =>
  runOxlint(
    'lint',
    createLogger({ debug, prefixes: [LOG_PREFIX] }),
    oxlintConfigFile,
  );
