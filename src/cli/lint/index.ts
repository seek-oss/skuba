import type { Writable } from 'stream';
import { inspect } from 'util';

import { hasDebugFlag, hasSerialFlag } from '../../utils/args.js';
import { log } from '../../utils/logging.js';
import { assertNotYarn } from '../../utils/packageManager.js';
import { throwOnTimeout } from '../../utils/wait.js';

import { createAnnotations } from './annotate/index.js';
import { autofix } from './autofix.js';
import { externalLint } from './external.js';
import { internalLint } from './internal.js';
import type { Input } from './types.js';

export const lint = async (
  args = process.argv.slice(2),
  tscWriteable: Writable | undefined = undefined,
  options: { pendingChanges?: boolean } = {},
) => {
  await assertNotYarn();

  const opts: Input = {
    debug: hasDebugFlag(args),
    serial: hasSerialFlag(args),
    tscOutputStream: tscWriteable,
  };

  const { oxlint, oxfmt, tscOk, tscOutputStream } = await externalLint(opts);
  const internal = await internalLint('lint', opts);

  try {
    await throwOnTimeout(
      createAnnotations(internal, oxlint, oxfmt, tscOk, tscOutputStream),
      { s: 30 },
    );
  } catch (err) {
    log.warn('Failed to annotate lint results.');
    log.subtle(inspect(err));
  }

  if (!internal.ok || !oxlint.ok || !oxfmt.ok || !tscOk) {
    process.exitCode = 1;

    const tools = [
      ...(internal.ok ? [] : ['skuba']),
      ...(oxlint.ok ? [] : ['Oxlint']),
      ...(oxfmt.ok ? [] : ['Oxfmt']),
      ...(tscOk ? [] : ['tsc']),
    ];

    log.err(`${tools.join(', ')} found issues that require triage.`);

    if (internal.fixable || oxlint.fixable || !oxfmt.ok) {
      log.newline();
      log.warn(
        `Try running ${log.bold('pnpm exec skuba format')} to fix them.`,
      );
    }
  }

  await autofix({
    debug: opts.debug,
    oxlint: oxlint.fixable,
    oxfmt: !oxfmt.ok,
    internal: internal.fixable,
    // An upgrade may already have written patches. Push them even when this
    // lint run is clean, which is when autofix would otherwise return early.
    pendingChanges: options.pendingChanges,
  });
};
