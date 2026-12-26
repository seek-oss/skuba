import type * as GitHub from '@skuba-lib/api/github';

import {
  type OxlintOutput,
  ruleNameFromCode,
} from '../../../adapter/oxlint.js';

export const createOxlintAnnotations = (
  oxlint: OxlintOutput,
): GitHub.Annotation[] =>
  [...oxlint.errors, ...oxlint.warnings].map(
    (diagnostic): GitHub.Annotation => {
      const span = diagnostic.labels[0]?.span;
      const line = span?.line ?? 1;
      const rule = ruleNameFromCode(diagnostic.code);

      return {
        annotation_level:
          diagnostic.severity === 'error' ? 'failure' : 'warning',
        start_line: line,
        end_line: line,
        ...(span && { start_column: span.column, end_column: span.column }),
        message: diagnostic.help
          ? `${diagnostic.message}\n\n${diagnostic.help}`
          : diagnostic.message,
        // GitHub requires a path. The message names any file that Oxlint could
        // not read.
        path: diagnostic.filename ?? 'package.json',
        title: `Oxlint${rule ? ` (${rule})` : ''}`,
      };
    },
  );
