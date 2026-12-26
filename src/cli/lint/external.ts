import stream from 'stream';

import { runOxfmtInNewProcess } from './oxfmt.js';
import { runOxlintInNewProcess } from './oxlint.js';
import { runTscInNewProcess } from './tsc.js';
import type { Input } from './types.js';

const tscPrefixRegex = /^(.*?tsc\s+│.*?\s)/gm;

export class StreamInterceptor extends stream.Transform {
  private chunks: Uint8Array[] = [];

  public output() {
    return Buffer.concat(this.chunks).toString().replace(tscPrefixRegex, '');
  }

  _transform(
    chunk: Uint8Array,
    _encoding: BufferEncoding,
    callback: stream.TransformCallback,
  ) {
    this.chunks.push(chunk);

    callback(null, chunk);
  }
}

const lintConcurrently = async ({ tscOutputStream, ...input }: Input) => {
  const [oxlint, oxfmt, tscOk] = await Promise.all([
    runOxlintInNewProcess(input),
    runOxfmtInNewProcess(input),
    runTscInNewProcess({ ...input, tscOutputStream }),
  ]);

  return { oxlint, oxfmt, tscOk };
};

/**
 * Run linting tools `--serial`ly for resource-constrained environments.
 */
const lintSerially = async ({ tscOutputStream, ...input }: Input) => {
  const oxlint = await runOxlintInNewProcess(input);
  const oxfmt = await runOxfmtInNewProcess(input);
  const tscOk = await runTscInNewProcess({ ...input, tscOutputStream });

  return { oxlint, oxfmt, tscOk };
};

const selectLintFunction = (input: Input) => {
  // `--debug` implies `--serial`.
  const isSerial = input.debug || input.serial;

  return isSerial ? lintSerially : lintConcurrently;
};

export const externalLint = async (input: Input) => {
  const lint = selectLintFunction(input);

  const tscOutputStream = new StreamInterceptor();
  tscOutputStream.pipe(input.tscOutputStream ?? process.stdout);

  const { oxlint, oxfmt, tscOk } = await lint({ ...input, tscOutputStream });

  return {
    oxlint,
    oxfmt,
    tscOk,
    tscOutputStream,
  };
};
