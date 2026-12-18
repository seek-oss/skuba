import { defineConfig } from 'oxlint';
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
  ignorePatterns: [
    ...ignorePatterns,
    'config/',
    'integration/base/',
    'integration/format/',
    'template/',
    'packages/**/*/lib*/',
    'tsdown.config.mts',
  ],
  rules: {
    'unicorn/no-process-exit': 'off',
  },
  overrides: [
    {
      files: ['src/**/*.{ts,cts,mts,tsx}'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: [
              {
                name: 'fs',
                message:
                  'Prefer fs-extra as it implements graceful-fs behaviour.',
              },
              {
                name: 'fs/promises',
                message:
                  'Prefer fs-extra as it implements graceful-fs behaviour.',
              },
              {
                name: '@ast-grep/napi',
                importNames: ['parse'],
                message:
                  "Please use 'parseAsync' from '@ast-grep/napi' instead.",
              },
            ],
          },
        ],
        'no-restricted-properties': [
          'error',
          {
            object: 'fs',
            property: 'readFile',
            message: 'Please use fs.promises.readFile instead.',
          },
          {
            object: 'fs',
            property: 'writeFile',
            message: 'Please use fs.promises.writeFile instead.',
          },
          {
            object: 'fs',
            property: 'readdir',
            message: 'Please use fs.promises.readdir instead.',
          },
        ],
      },
    },
  ],
});
