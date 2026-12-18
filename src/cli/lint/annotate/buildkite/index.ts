import * as Buildkite from '@skuba-lib/api/buildkite';

import type { OxfmtResult } from '../../../adapter/oxfmt.js';
import type { OxlintOutput } from '../../../adapter/oxlint.js';
import type { StreamInterceptor } from '../../../lint/external.js';
import type { InternalLintResult } from '../../internal.js';

import { createInternalAnnotations } from './internal.js';
import { createOxfmtAnnotations } from './oxfmt.js';
import { createOxlintAnnotations } from './oxlint.js';
import { createTscAnnotations } from './tsc.js';

export const createBuildkiteAnnotations = async (
  internal: InternalLintResult,
  oxlint: OxlintOutput,
  oxfmt: OxfmtResult,
  tscOk: boolean,
  tscOutputStream: StreamInterceptor,
): Promise<void> => {
  if (internal.ok && oxlint.ok && oxfmt.ok && tscOk) {
    return;
  }

  const buildkiteOutput = [
    '`skuba lint` found issues that require triage:',
    ...createInternalAnnotations(internal),
    ...createOxlintAnnotations(oxlint),
    ...createOxfmtAnnotations(oxfmt),
    ...createTscAnnotations(tscOk, tscOutputStream),
  ].join('\n\n');

  await Buildkite.annotate(buildkiteOutput, {
    context: 'skuba-lint',
    scopeContextToStep: true,
    style: 'error',
  });
};
