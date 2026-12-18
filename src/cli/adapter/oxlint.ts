import { styleText } from 'node:util';
import path from 'path';

import { ExecaError } from 'execa';
import { findUp } from 'find-up';

import { createExec } from '../../utils/exec.js';
import { type Logger, pluralise } from '../../utils/logging.js';

export const OXLINT_CONFIG_FILENAMES = [
  'oxlint.config.ts',
  'oxlint.config.mts',
  '.oxlintrc.json',
  '.oxlintrc.jsonc',
];

export interface OxlintDiagnostic {
  message: string;
  /** e.g. `typescript(no-floating-promises)` */
  code?: string;
  severity: 'error' | 'warning' | 'advice';
  url?: string;
  help?: string;
  filename: string;
  labels: Array<{
    label?: string;
    span: {
      offset: number;
      length: number;
      line: number;
      column: number;
    };
  }>;
}

interface OxlintJsonReport {
  diagnostics: OxlintDiagnostic[];
  number_of_files: number;
}

export interface OxlintOutput {
  errors: OxlintDiagnostic[];
  fixable: boolean;
  ok: boolean;
  output: string;
  warnings: OxlintDiagnostic[];
}

/**
 * Converts an Oxlint diagnostic code like `typescript(no-floating-promises)`
 * into the rule name used in config, like `typescript/no-floating-promises`.
 */
export const ruleNameFromCode = (code: string | undefined) =>
  code?.replace(/^(.+)\((.+)\)$/, '$1/$2');

const formatDiagnostic = (diagnostic: OxlintDiagnostic) => {
  const span = diagnostic.labels[0]?.span;
  const position = span ? `${span.line}:${span.column}` : '0:0';
  const severity =
    diagnostic.severity === 'error'
      ? styleText('red', 'error')
      : styleText('yellow', 'warning');
  const rule = ruleNameFromCode(diagnostic.code);

  const line = `  ${styleText('dim', position)}  ${severity}  ${diagnostic.message}${
    rule ? `  ${styleText('dim', rule)}` : ''
  }`;

  // Oxlint puts configured messages, such as those of `no-restricted-imports`,
  // in `help` rather than `message`.
  return diagnostic.help
    ? `${line}\n${' '.repeat(4 + position.length)}${styleText('dim', diagnostic.help)}`
    : line;
};

export const formatDiagnostics = (diagnostics: OxlintDiagnostic[]): string => {
  if (!diagnostics.length) {
    return '';
  }

  const byFile = Map.groupBy(diagnostics, (d) => d.filename);

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.length - errorCount;

  return [
    ...[...byFile].map(([filename, fileDiagnostics]) =>
      [
        styleText('underline', filename),
        ...fileDiagnostics.map(formatDiagnostic),
      ].join('\n'),
    ),
    styleText(
      errorCount ? 'red' : 'yellow',
      `✖ ${pluralise(diagnostics.length, 'problem')} (${pluralise(
        errorCount,
        'error',
      )}, ${pluralise(warningCount, 'warning')})`,
    ),
  ].join('\n\n');
};

const parseReport = (stdout: string): OxlintJsonReport | undefined => {
  // Oxlint may print plain text, such as a notice that no files were found,
  // ahead of the JSON report.
  const start = stdout.indexOf('{');

  if (start === -1) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(stdout.slice(start)) as unknown;

    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'diagnostics' in parsed &&
      Array.isArray(parsed.diagnostics)
    ) {
      return parsed as OxlintJsonReport;
    }
  } catch {}

  return undefined;
};

const failure = (output: string): OxlintOutput => ({
  errors: [],
  fixable: false,
  ok: false,
  output,
  warnings: [],
});

export const runOxlint = async (
  mode: 'format' | 'lint',
  logger: Logger,
  overrideConfigFile?: string,
): Promise<OxlintOutput> => {
  const configFile =
    overrideConfigFile ?? (await findUp(OXLINT_CONFIG_FILENAMES));

  if (!configFile) {
    const output =
      'skuba could not find an oxlint config file. Do you need to run format?';
    logger.plain(output);
    return failure(output);
  }

  logger.debug(`Using config ${path.relative(process.cwd(), configFile)}`);
  logger.debug('Processing files...');

  const exec = createExec({ stdio: 'pipe' });

  const args = [
    '--config',
    configFile,
    '--format=json',
    '--no-error-on-unmatched-pattern',
    '--report-unused-disable-directives',
    ...(mode === 'format' ? ['--fix'] : []),
  ];

  const start = process.hrtime.bigint();

  let stdout: string;
  let stderr: string;
  try {
    ({ stdout, stderr } = await exec('oxlint', ...args));
  } catch (error) {
    if (!(error instanceof ExecaError)) {
      throw error;
    }

    stdout = typeof error.stdout === 'string' ? error.stdout : '';
    stderr = typeof error.stderr === 'string' ? error.stderr : '';
  }

  const end = process.hrtime.bigint();

  const report = parseReport(stdout);

  if (!report) {
    const output = [stderr, stdout].filter(Boolean).join('\n').trim();
    logger.err('oxlint failed to run.');
    logger.plain(output);
    return failure(output);
  }

  logger.plain(
    `Processed ${pluralise(report.number_of_files, 'file')} in ${logger.timing(
      start,
      end,
    )}.`,
  );

  // Oxlint lints files in parallel, so sort for deterministic output.
  const diagnostics = report.diagnostics.toSorted(
    (a, b) =>
      a.filename.localeCompare(b.filename) ||
      (a.labels[0]?.span.offset ?? 0) - (b.labels[0]?.span.offset ?? 0),
  );

  const errors = diagnostics.filter((d) => d.severity === 'error');
  const warnings = diagnostics.filter((d) => d.severity !== 'error');

  const ok = errors.length === 0;

  const output = formatDiagnostics(diagnostics);

  if (output) {
    logger.plain(output);
  }

  return {
    errors,
    // Oxlint's JSON output does not indicate whether a diagnostic is
    // autofixable, so we optimistically attempt a fix on failure.
    fixable: !ok,
    ok,
    output,
    warnings,
  };
};
