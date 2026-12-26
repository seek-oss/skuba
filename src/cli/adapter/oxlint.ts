import { isDeepStrictEqual, styleText } from 'node:util';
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
  /** Omitted when Oxlint cannot read the file, e.g. as it is not UTF-8. */
  filename?: string;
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

/**
 * Reads the rules that `oxlint --fix` can fix, as Oxlint's JSON report does not
 * say whether a diagnostic is fixable.
 */
const getFixableRules = async (): Promise<Map<string, boolean> | undefined> => {
  try {
    const { stdout } = await createExec({ stdio: 'pipe' })(
      'oxlint',
      '--rules',
      '--format=json',
    );

    const rules = JSON.parse(String(stdout)) as Array<{
      scope: string;
      value: string;
      /** e.g. `none`, `conditional_fix`, `fixable_suggestion` */
      fix: string;
    }>;

    // `--fix` does not apply suggestions or dangerous fixes.
    return new Map(
      rules.map(({ scope, value, fix }) => [
        `${scope}/${value}`,
        /_(safe_)?fix(_or_suggestion)?$/.test(fix) &&
          !fix.includes('dangerous'),
      ]),
    );
  } catch {
    return undefined;
  }
};

const isFixable = (
  { code }: OxlintDiagnostic,
  fixableRules: Map<string, boolean> | undefined,
): boolean => {
  const rule = ruleNameFromCode(code);

  // Diagnostics without a rule include unreadable files and unused disable
  // comments, neither of which Oxlint can fix.
  if (!rule) {
    return false;
  }

  const fixable = fixableRules?.get(rule);
  if (fixable !== undefined) {
    return fixable;
  }

  // Oxlint does not list rules from JS plugins, so assume they are fixable. An
  // unlisted name in a native scope, such as `typescript/tsconfig-error`, is
  // not a rule.
  const scope = `${rule.split('/')[0]}/`;
  return ![...(fixableRules?.keys() ?? [])].some((name) =>
    name.startsWith(scope),
  );
};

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

  const byFile = Map.groupBy(diagnostics, (d) => d.filename ?? '(no file)');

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

type OxlintRun = {
  diagnostics: OxlintDiagnostic[];
  exitCode: number | undefined;
  /** Why Oxlint failed, or what it printed if there is no report. */
  message: string;
  report: OxlintJsonReport | undefined;
};

const execOxlint = async (args: string[]): Promise<OxlintRun> => {
  const exec = createExec({ stdio: 'pipe' });

  let stdout: string;
  let stderr: string;
  let exitCode: number | undefined = 0;
  let shortMessage = '';
  try {
    ({ stdout, stderr } = await exec('oxlint', ...args));
  } catch (error) {
    if (!(error instanceof ExecaError)) {
      throw error;
    }

    stdout = typeof error.stdout === 'string' ? error.stdout : '';
    stderr = typeof error.stderr === 'string' ? error.stderr : '';
    exitCode = error.exitCode;
    shortMessage = error.shortMessage;
  }

  const report = parseReport(stdout);

  return {
    // Oxlint lints files in parallel, so sort for deterministic output.
    diagnostics: (report?.diagnostics ?? []).toSorted(
      (a, b) =>
        (a.filename ?? '').localeCompare(b.filename ?? '') ||
        (a.labels[0]?.span.offset ?? 0) - (b.labels[0]?.span.offset ?? 0),
    ),
    exitCode,
    // Oxlint prints nothing when it cannot start or is killed.
    message:
      [stderr, report ? '' : stdout].filter(Boolean).join('\n').trim() ||
      shortMessage,
    report,
  };
};

/**
 * Oxlint makes a single pass and skips fixes that overlap, so repeat until
 * nothing changes. ESLint uses the same limit.
 */
const MAX_FIX_PASSES = 10;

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

  const args = [
    '--config',
    configFile,
    '--format=json',
    '--no-error-on-unmatched-pattern',
    '--report-unused-disable-directives',
    ...(mode === 'format' ? ['--fix'] : []),
  ];

  const start = process.hrtime.bigint();

  let run = await execOxlint(args);

  const fixableRules = run.diagnostics.length
    ? await getFixableRules()
    : undefined;

  const hasFixable = () =>
    run.diagnostics.some((diagnostic) => isFixable(diagnostic, fixableRules));

  if (mode === 'format') {
    for (let pass = 1; pass < MAX_FIX_PASSES && hasFixable(); pass++) {
      const previous = run;
      run = await execOxlint(args);

      if (isDeepStrictEqual(run.diagnostics, previous.diagnostics)) {
        break;
      }
    }
  }

  const end = process.hrtime.bigint();

  const { diagnostics, exitCode, message, report } = run;

  if (!report) {
    logger.err('oxlint failed to run.');
    logger.plain(message);
    return failure(message);
  }

  logger.plain(
    `Processed ${pluralise(report.number_of_files, 'file')} in ${logger.timing(
      start,
      end,
    )}.`,
  );

  const errors = diagnostics.filter((d) => d.severity === 'error');
  const warnings = diagnostics.filter((d) => d.severity !== 'error');

  // Oxlint can fail without reporting an error, such as when a config sets
  // `denyWarnings` or `maxWarnings`.
  const failedWithoutErrors = exitCode !== 0 && errors.length === 0;

  const output = [
    formatDiagnostics(diagnostics),
    failedWithoutErrors ? message : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  if (output) {
    logger.plain(output);
  }

  return {
    errors,
    fixable: hasFixable(),
    ok: exitCode === 0 && errors.length === 0,
    output,
    warnings,
  };
};
