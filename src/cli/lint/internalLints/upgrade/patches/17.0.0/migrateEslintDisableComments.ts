import path from 'path';
import { inspect } from 'util';

import { type Edit, parseAsync } from '@ast-grep/napi';
import * as Git from '@skuba-lib/api/git';
import fs from 'fs-extra';

import { globFiles } from '../../../../../../utils/glob.js';
import { log } from '../../../../../../utils/logging.js';
import type { PatchFunction, PatchReturnType } from '../../index.js';
import {
  formatEslintComment,
  parseEslintDisableComment,
} from '../16.3.0/migrateImportOrderEslintDisables.js';

import { ESLINT_RULE_RENAMES } from './eslintRuleRenames.js';

const GLOB_IGNORE = ['**/.git', '**/node_modules'];

const SOURCE_FILE_GLOB = '**/*.{js,cjs,mjs,jsx,ts,cts,mts,tsx}';

const languageForFile = (file: string) => {
  switch (path.extname(file)) {
    case '.tsx':
      return 'Tsx';
    case '.ts':
    case '.cts':
    case '.mts':
      return 'TypeScript';
    default:
      return 'JavaScript';
  }
};

/**
 * Rewrites an ESLint disable/enable comment that names rules which Oxlint
 * knows by a different name. Returns `null` when the comment is unchanged.
 */
export const rewriteEslintDisableComment = (
  commentText: string,
): string | null => {
  const parsed = parseEslintDisableComment(commentText);
  if (!parsed) {
    return null;
  }

  const rules = parsed.rules.map((rule) => ESLINT_RULE_RENAMES[rule] ?? rule);

  if (rules.every((rule, index) => rule === parsed.rules[index])) {
    return null;
  }

  return formatEslintComment(parsed, rules);
};

const DIRECTIVE_PATTERN = /eslint-(disable|enable)/;

// Checked across the whole file, as a block comment can list its rules on
// later lines.
const RENAMED_RULE_PATTERN = new RegExp(
  `\\b(${Object.keys(ESLINT_RULE_RENAMES).join('|')})\\b`,
);

export const rewriteFileEslintDisableComments = async (
  file: string,
  contents: string,
): Promise<string> => {
  if (
    !DIRECTIVE_PATTERN.test(contents) ||
    !RENAMED_RULE_PATTERN.test(contents)
  ) {
    return contents;
  }

  const astRoot = (await parseAsync(languageForFile(file), contents)).root();
  const comments = astRoot.findAll({ rule: { kind: 'comment' } });

  const edits: Edit[] = [];

  for (const comment of comments) {
    const replacement = rewriteEslintDisableComment(comment.text());
    if (replacement !== null) {
      edits.push(comment.replace(replacement));
    }
  }

  return edits.length ? astRoot.commitEdits(edits) : contents;
};

/**
 * Finds directories that still have an ESLint config, such as packages that do
 * not use `eslint-config-skuba`, where ESLint needs the original rule names.
 */
const createIsLintedByEslint = async (root: string) => {
  const findDirs = async (pattern: string) =>
    new Set(
      (await globFiles(pattern, { cwd: root, exclude: GLOB_IGNORE })).map(
        (file) => path.dirname(file),
      ),
    );

  const [eslintDirs, oxlintDirs] = await Promise.all([
    findDirs('**/eslint.config.{js,cjs,mjs,ts,cts,mts}'),
    findDirs('**/{oxlint.config.{ts,mts},.oxlintrc.{json,jsonc}}'),
  ]);

  const isLintedByEslint = (relativePath: string): boolean => {
    const dir = path.dirname(relativePath);

    // The nearest config applies.
    if (oxlintDirs.has(dir)) {
      return false;
    }

    return eslintDirs.has(dir) || (dir !== '.' && isLintedByEslint(dir));
  };

  return isLintedByEslint;
};

export const migrateEslintDisableComments: PatchFunction = async ({
  mode,
  dir = process.cwd(),
}): Promise<PatchReturnType> => {
  const root = (await Git.findRoot({ dir })) ?? dir;

  const isLintedByEslint = await createIsLintedByEslint(root);

  const sourceFilePaths = (
    await globFiles([SOURCE_FILE_GLOB], {
      cwd: root,
      exclude: GLOB_IGNORE,
    })
  ).filter((file) => !isLintedByEslint(file));

  const patchedFiles = (
    await Promise.all(
      sourceFilePaths.map(async (relativePath) => {
        const file = path.join(root, relativePath);
        const contents = await fs.promises.readFile(file, 'utf8');

        try {
          const patched = await rewriteFileEslintDisableComments(
            file,
            contents,
          );
          return patched === contents ? null : { file, contents: patched };
        } catch {
          return null;
        }
      }),
    )
  ).filter((file) => file !== null);

  if (patchedFiles.length === 0) {
    return {
      result: 'skip',
      reason: 'no ESLint disable comments to rename',
    };
  }

  if (mode === 'lint') {
    return {
      result: 'apply',
    };
  }

  await Promise.all(
    patchedFiles.map(({ file, contents }) =>
      fs.promises.writeFile(file, contents, 'utf8'),
    ),
  );

  return {
    result: 'apply',
  };
};

export const tryMigrateEslintDisableComments: PatchFunction = async (
  config,
) => {
  try {
    return await migrateEslintDisableComments(config);
  } catch (err) {
    log.warn('Failed to rename rules in ESLint disable comments for Oxlint');
    log.subtle(inspect(err));
    return { result: 'skip', reason: 'due to an error' };
  }
};
