import { ts as tsExtensions } from 'oxc-config-seek/extensions';
import { allGlob, testGlobs, tsGlob } from 'oxc-config-seek/globs';
import seekVitestBase from 'oxc-config-seek/vitest/base';
import { defineConfig } from 'oxlint';

const tsTestGlobs = [
  `**/*.test.{${tsExtensions.join(',')}}`,
  `**/testing/**/*.{${tsExtensions.join(',')}}`,
];

/**
 * Files that skuba projects should not lint.
 *
 * Oxlint does not inherit `ignorePatterns` through `extends`, so spread these
 * into the `ignorePatterns` of your root `oxlint.config.ts`.
 */
export const ignorePatterns: string[] = [
  '**/*.vocab/index.ts',
  // Gantry resource files support non-standard syntax (Go templating)
  '**/.gantry/**/*.yaml',
  '**/.gantry/**/*.yml',
  '**/gantry*.yaml',
  '**/gantry*.yml',
  '.idea/*',
  '.vscode/*',
  '**/.cdk.staging/',
  '**/.pnpm-store/',
  '**/.serverless/',
  '**/cdk.out/',
  '**/node_modules*/',
  '**/coverage*/',
  '**/dist*/',
  '**/lib*/',
  '**/tmp*/',
];

const skuba = defineConfig({
  extends: [seekVitestBase],

  // Only applies when this config is passed directly to `oxlint --config`.
  ignorePatterns,

  overrides: [
    {
      files: [allGlob],
      rules: {
        // Import declaration order is handled by Oxfmt `sortImports`.
        'sort-imports': ['error', { ignoreDeclarationSort: true }],

        // oxc-config-seek enables this for JavaScript files.
        'no-use-before-define': 'off',
      },
    },
    {
      files: [tsGlob],
      rules: {
        // typescript-eslint `recommendedTypeChecked` and `stylisticTypeChecked`
        // rules that are not already enabled by oxc-config-seek.
        'typescript/await-thenable': 'error',
        'typescript/ban-ts-comment': 'error',
        'typescript/no-array-delete': 'error',
        'typescript/no-base-to-string': 'error',
        'typescript/no-duplicate-type-constituents': 'error',
        'typescript/no-explicit-any': 'error',
        'typescript/no-floating-promises': 'error',
        'typescript/no-for-in-array': 'error',
        'no-implied-eval': 'off',
        'typescript/no-implied-eval': 'error',
        'typescript/no-misused-promises': 'error',
        'typescript/no-redundant-type-constituents': 'error',
        'typescript/no-unnecessary-type-assertion': 'error',
        'typescript/no-unsafe-argument': 'error',
        'typescript/no-unsafe-assignment': 'error',
        'typescript/no-unsafe-call': 'error',
        'typescript/no-unsafe-enum-comparison': 'error',
        'typescript/no-unsafe-member-access': 'error',
        'typescript/no-unsafe-return': 'error',
        'typescript/no-unsafe-unary-minus': 'error',
        'no-throw-literal': 'off',
        'typescript/only-throw-error': 'error',
        'typescript/prefer-find': 'error',
        'typescript/prefer-includes': 'error',
        'typescript/prefer-promise-reject-errors': 'error',
        'typescript/prefer-regexp-exec': 'error',
        'typescript/prefer-string-starts-ends-with': 'error',
        'typescript/require-await': 'error',
        'typescript/restrict-plus-operands': 'error',
        'typescript/restrict-template-expressions': 'error',
        'typescript/unbound-method': 'error',
        'no-empty-function': 'error',

        // skuba preferences
        // allow || on strings and booleans
        'typescript/prefer-nullish-coalescing': [
          'error',
          {
            ignorePrimitives: {
              string: true,
              boolean: true,
            },
          },
        ],
        // prefer type assertions over null assertions
        'typescript/no-non-null-assertion': 'error',
      },
    },
    {
      files: [...testGlobs],
      plugins: ['vitest'],
      rules: {
        'vitest/expect-expect': 'off',
        'vitest/prefer-expect-resolves': 'error',
        'vitest/prefer-spy-on': 'error',
        'vitest/prefer-to-be': 'error',
        'vitest/prefer-to-contain': 'error',
        'vitest/prefer-to-have-length': 'error',
        'vitest/prefer-todo': 'error',
        'vitest/valid-title': 'error',
      },
    },
    {
      files: tsTestGlobs,
      rules: {
        // Allow `any` in tests
        'typescript/no-unsafe-argument': 'off',
        'typescript/no-unsafe-assignment': 'off',
        'typescript/no-unsafe-call': 'off',
        'typescript/no-unsafe-member-access': 'off',
        'typescript/no-unsafe-return': 'off',
        'typescript/no-explicit-any': 'off',

        // Allow e.g. `String(unknown)`
        'typescript/no-base-to-string': 'off',

        // Allow ! in tests
        'typescript/no-non-null-assertion': 'off',

        // Allow e.g. `expect(logger.child).toBeCalledWith()`
        'typescript/unbound-method': 'off',

        // Allow edge-case error handling tests, including from skuba's templates
        'typescript/only-throw-error': 'off',
        'typescript/prefer-promise-reject-errors': 'off',

        // Allow potential floating promises in tests only for Koa compatibility
        // https://github.com/typescript-eslint/typescript-eslint/blob/main/packages/eslint-plugin/docs/rules/no-misused-promises.md#checksvoidreturn
        'typescript/no-misused-promises': [
          'error',
          {
            checksVoidReturn: false,
          },
        ],

        // Allow type imports for vi.importActual
        'typescript/consistent-type-imports': [
          'error',
          {
            disallowTypeAnnotations: false,
          },
        ],
      },
    },
  ],
});

export default skuba;
