import type * as GitHub from '@skuba-lib/api/github';
import { expect, it } from 'vitest';

import type {
  OxlintDiagnostic,
  OxlintOutput,
} from '../../../adapter/oxlint.js';

import { createOxlintAnnotations } from './oxlint.js';

const noUnusedVars: OxlintDiagnostic = {
  message: "Variable 'unused' is declared but never used.",
  code: 'typescript(no-unused-vars)',
  severity: 'error',
  help: 'Consider removing this declaration.',
  filename: 'src/index.ts',
  labels: [{ span: { offset: 40, length: 6, line: 4, column: 3 } }],
};

const noConsole: OxlintDiagnostic = {
  message: 'Unexpected console statement.',
  code: 'eslint(no-console)',
  severity: 'warning',
  filename: 'src/other.ts',
  labels: [{ span: { offset: 0, length: 11, line: 1, column: 1 } }],
};

it('should create failure annotations for Oxlint errors', () => {
  const oxlintOutput: OxlintOutput = {
    errors: [noUnusedVars],
    fixable: false,
    ok: false,
    output: '',
    warnings: [],
  };

  const expectedAnnotations: GitHub.Annotation[] = [
    {
      annotation_level: 'failure',
      end_column: 3,
      end_line: 4,
      message:
        "Variable 'unused' is declared but never used.\n\nConsider removing this declaration.",
      path: 'src/index.ts',
      start_column: 3,
      start_line: 4,
      title: 'Oxlint (typescript/no-unused-vars)',
    },
  ];

  expect(createOxlintAnnotations(oxlintOutput)).toStrictEqual(
    expectedAnnotations,
  );
});

it('should create warning annotations for Oxlint warnings', () => {
  const oxlintOutput: OxlintOutput = {
    errors: [],
    fixable: false,
    ok: true,
    output: '',
    warnings: [noConsole],
  };

  expect(createOxlintAnnotations(oxlintOutput)).toStrictEqual([
    {
      annotation_level: 'warning',
      end_column: 1,
      end_line: 1,
      message: 'Unexpected console statement.',
      path: 'src/other.ts',
      start_column: 1,
      start_line: 1,
      title: 'Oxlint (eslint/no-console)',
    },
  ]);
});

it('should default to line 1 without a title rule for diagnostics without labels or codes', () => {
  const oxlintOutput: OxlintOutput = {
    errors: [
      {
        message: 'Unused eslint-disable directive.',
        severity: 'error',
        filename: 'src/index.ts',
        labels: [],
      },
    ],
    fixable: false,
    ok: false,
    output: '',
    warnings: [],
  };

  expect(createOxlintAnnotations(oxlintOutput)).toStrictEqual([
    {
      annotation_level: 'failure',
      end_line: 1,
      message: 'Unused eslint-disable directive.',
      path: 'src/index.ts',
      start_line: 1,
      title: 'Oxlint',
    },
  ]);
});

it('should annotate package.json for diagnostics without a file', () => {
  const message =
    'Failed to open file src/latin1.ts with error "invalid utf-8 sequence"';

  expect(
    createOxlintAnnotations({
      errors: [{ message, severity: 'error', labels: [] }],
      fixable: false,
      ok: false,
      output: '',
      warnings: [],
    }),
  ).toStrictEqual([
    {
      annotation_level: 'failure',
      end_line: 1,
      message,
      path: 'package.json',
      start_line: 1,
      title: 'Oxlint',
    },
  ]);
});
