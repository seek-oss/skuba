import * as Buildkite from '@skuba-lib/api/buildkite';

import type { OxlintOutput } from '../../../adapter/oxlint.js';

export const createOxlintAnnotations = (oxlint: OxlintOutput): string[] =>
  !oxlint.ok ? ['**Oxlint**', Buildkite.md.terminal(oxlint.output.trim())] : [];
