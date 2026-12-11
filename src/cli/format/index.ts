import { styleText } from 'node:util';

import { hasDebugFlag } from '../../utils/args.js';
import { createLogger, log } from '../../utils/logging.js';
import { assertNotYarn } from '../../utils/packageManager.js';
import { runESLint } from '../adapter/eslint.js';
import { runOxfmt } from '../adapter/oxfmt.js';
import { internalLint } from '../lint/internal.js';

export const format = async (
  args = process.argv.slice(2),
  overrideConfigFile?: string,
): Promise<void> => {
  await assertNotYarn();

  const debug = hasDebugFlag(args);

  log.plain(styleText('blueBright', 'skuba lints'));

  const internal = await internalLint('format', {
    debug,
    additionalFlags: args.includes('--force-apply-all-patches')
      ? ['--force-apply-all-patches']
      : [],
    serial: true,
  });

  const logger = createLogger({ debug });

  log.newline();
  log.plain(styleText('magenta', 'ESLint'));

  const eslint = await runESLint('format', logger, overrideConfigFile);

  log.newline();
  log.plain(styleText('cyan', 'Oxfmt'));

  const oxfmt = await runOxfmt('format', logger);

  if (eslint.ok && internal.ok && oxfmt.ok) {
    return;
  }

  const tools = [
    ...(eslint.ok ? [] : ['ESLint']),
    ...(oxfmt.ok ? [] : ['Oxfmt']),
    ...(internal.ok ? [] : ['skuba']),
  ];

  log.newline();
  log.err(tools.join(', '), 'found issues that require triage.');

  process.exitCode = 1;
};
