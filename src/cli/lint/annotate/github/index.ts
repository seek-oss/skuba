import * as Git from '@skuba-lib/api/git';
import * as GitHub from '@skuba-lib/api/github';

import { log } from '../../../../utils/logging.js';
import type { OxfmtResult } from '../../../adapter/oxfmt.js';
import type { OxlintOutput } from '../../../adapter/oxlint.js';
import type { StreamInterceptor } from '../../../lint/external.js';
import type { InternalLintResult } from '../../internal.js';

import { createInternalAnnotations } from './internal.js';
import { createOxfmtAnnotations } from './oxfmt.js';
import { createOxlintAnnotations } from './oxlint.js';
import { createTscAnnotations } from './tsc.js';

export const createGitHubAnnotations = async (
  internal: InternalLintResult,
  oxlint: OxlintOutput,
  oxfmt: OxfmtResult,
  tscOk: boolean,
  tscOutputStream: StreamInterceptor,
) => {
  if (!GitHub.enabledFromEnvironment()) {
    return;
  }

  if (!(await Git.findRoot({ dir: process.cwd() }))) {
    log.warn('GitHub annotations skipped because no .git directory was found.');
    return;
  }

  const annotations: GitHub.Annotation[] = [
    ...createInternalAnnotations(internal),
    ...createOxlintAnnotations(oxlint),
    ...createOxfmtAnnotations(oxfmt),
    ...createTscAnnotations(tscOk, tscOutputStream),
  ];

  const isOk = oxlint.ok && oxfmt.ok && internal.ok && tscOk;

  const summary = isOk
    ? '`skuba lint` passed.'
    : '`skuba lint` found issues that require triage.';

  const build = GitHub.buildNameFromEnvironment();

  await GitHub.createCheckRun({
    name: 'skuba/lint',
    summary,
    annotations,
    conclusion: isOk ? 'success' : 'failure',
    title: `${build} ${isOk ? 'passed' : 'failed'}`,
  });
};
