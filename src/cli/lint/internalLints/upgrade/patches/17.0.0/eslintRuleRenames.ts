/**
 * ESLint core rules that `@oxlint/migrate` drops as deprecated or
 * unsupported, mapped to the names that Oxlint and `oxc-config-seek` use.
 *
 * `eslint-js/*` rules are provided by a JS plugin alias in `oxc-config-seek`.
 * `@oxlint/migrate` reads `node/*` as eslint-plugin-n rules.
 */
export const ESLINT_RULE_RENAMES: Record<string, string> = {
  'handle-callback-err': 'node/handle-callback-err',
  'no-new-require': 'node/no-new-require',
  'no-octal-escape': 'eslint-js/no-octal-escape',
  'no-path-concat': 'node/no-path-concat',
  'no-process-exit': 'unicorn/no-process-exit',
  'no-restricted-syntax': 'eslint-js/no-restricted-syntax',
  'no-sync': 'node/no-sync',
  'no-undef-init': 'eslint-js/no-undef-init',
  'spaced-comment': 'eslint-js/spaced-comment',
};
