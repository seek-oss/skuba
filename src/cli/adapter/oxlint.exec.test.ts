import { execa } from 'execa';
import { afterEach, expect, it, vi } from 'vitest';

import { createExec } from '../../utils/exec.js';
import { createLogger } from '../../utils/logging.js';

import { runOxlint } from './oxlint.js';

vi.mock('../../utils/exec.js');

vi.spyOn(console, 'log').mockReturnValue();
vi.spyOn(console, 'error').mockReturnValue();

afterEach(() => {
  vi.resetAllMocks();
});

it.each`
  description  | command                | args                                              | expected
  ${'missing'} | ${'skuba-no-such-bin'} | ${[]}                                             | ${'ENOENT'}
  ${'killed'}  | ${process.execPath}    | ${['-e', 'process.kill(process.pid, "SIGKILL")']} | ${'SIGKILL'}
`(
  'explains why a $description oxlint failed',
  async ({ command, args, expected }) => {
    vi.mocked(createExec).mockReturnValue(() =>
      execa(command as string, args as string[], { stdio: 'pipe' }),
    );

    const result = await runOxlint(
      'lint',
      createLogger({ debug: false }),
      'oxlint.config.ts',
    );

    expect(result.ok).toBe(false);
    expect(result.output).toContain(expected);
  },
);
