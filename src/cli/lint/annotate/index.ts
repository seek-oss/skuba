import type { OxfmtResult } from '../../../cli/adapter/oxfmt.js';
import type { OxlintOutput } from '../../../cli/adapter/oxlint.js';
import type { StreamInterceptor } from '../external.js';
import type { InternalLintResult } from '../internal.js';

import { createBuildkiteAnnotations } from './buildkite/index.js';
import { createGitHubAnnotations } from './github/index.js';

export const createAnnotations = async (
  internal: InternalLintResult,
  oxlint: OxlintOutput,
  oxfmt: OxfmtResult,
  tscOk: boolean,
  tscOutputStream: StreamInterceptor,
): Promise<void> => {
  await Promise.all([
    createGitHubAnnotations(internal, oxlint, oxfmt, tscOk, tscOutputStream),
    createBuildkiteAnnotations(internal, oxlint, oxfmt, tscOk, tscOutputStream),
  ]);
};
