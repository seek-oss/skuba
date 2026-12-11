import { hasHelpFlag } from '../../utils/args.js';
import { log } from '../../utils/logging.js';
import { assertNotYarn } from '../../utils/packageManager.js';

import { addFileExtensions } from './esm/addFileExtensions.js';
import { migrateToESM } from './esm/index.js';
import { migrateDockerfileCorepack } from './nodeVersion/corepack.js';
import { migratePackageManagerToDevEngines } from './nodeVersion/devEngines.js';
import { nodeVersionMigration } from './nodeVersion/index.js';
import { migrateOxfmtVscode } from './oxfmtVscode/index.js';

export const migrations = {
  node20: () =>
    nodeVersionMigration({
      nodeVersion: '20',
      ECMAScriptVersion: 'ES2023',
      packageNodeVersion: '16',
      packageECMAScriptVersion: 'ES2021',
      infraPackages: [],
    }),
  node22: () =>
    nodeVersionMigration({
      nodeVersion: '22',
      ECMAScriptVersion: 'ES2024',
      packageNodeVersion: '18',
      packageECMAScriptVersion: 'ES2022',
      infraPackages: [],
    }),
  node24: () =>
    nodeVersionMigration({
      nodeVersion: '24',
      ECMAScriptVersion: 'ES2025',
      packageNodeVersion: '22.14.0',
      packageECMAScriptVersion: 'ES2023',
      tsconfigLib: {
        default: {
          add: ['ESNext.Array', 'ESNext.Disposable', 'ESNext.Error'],
          remove: [
            'ESNext.Collection',
            'ESNext.Float16',
            'ESNext.Iterator',
            'ESNext.Promise',
          ],
        },
      },
      infraPackages: [
        {
          name: 'aws-cdk-lib',
          version: '2.224.0',
        },
        {
          name: 'datadog-cdk-constructs-v2',
          version: '3.4.0',
        },
        {
          name: 'osls',
          version: '3.61.0',
        },
        {
          name: 'serverless',
          version: '4.25.0',
        },
        {
          name: 'serverless-plugin-datadog',
          version: '5.114.0',
        },
        {
          name: '@types/node',
          version: '24.10.1',
        },
      ],
    }),
  node26: () =>
    nodeVersionMigration({
      nodeVersion: '26',
      ECMAScriptVersion: 'ES2025',
      packageNodeVersion: '24.11.0',
      packageECMAScriptVersion: 'ES2025',
      tsconfigLib: {
        default: {
          add: [
            'ESNext.Array',
            'ESNext.Collection',
            'ESNext.Date',
            'ESNext.Disposable',
            'ESNext.Error',
            'ESNext.Intl',
            'ESNext.SharedMemory',
            'ESNext.Temporal',
            'ESNext.TypedArrays',
          ],
          remove: ['ESNext.Float16', 'ESNext.Iterator', 'ESNext.Promise'],
        },
        package: {
          add: ['ESNext.Array', 'ESNext.Disposable', 'ESNext.Error'],
          remove: [
            'ESNext.Collection',
            'ESNext.Float16',
            'ESNext.Iterator',
            'ESNext.Promise',
          ],
        },
      },
      debianVersion: '13',
      datadogNodeLayerVersion: 144,
      patches: [migrateDockerfileCorepack, migratePackageManagerToDevEngines],
      infraPackages: [
        {
          name: 'aws-cdk-lib',
          version: '2.277.0',
        },
        {
          name: 'datadog-cdk-constructs-v2',
          version: '5.2.0',
        },
        {
          name: 'osls',
          version: '4.5.0',
        },
        {
          name: 'serverless',
          version: '4.42.0',
        },
        {
          name: 'serverless-plugin-datadog',
          version: '5.135.0',
        },
        {
          name: '@types/node',
          version: '26.6.6',
        },
      ],
    }),
  esm: () => migrateToESM({ mode: 'format' }),
  'file-extensions': () => addFileExtensions({ mode: 'format' }),
  'oxfmt-vscode': () => migrateOxfmtVscode(),
} satisfies Record<string, () => Promise<unknown>>;

export const logAvailableMigrations = () => {
  log.ok('Available migrations:');
  Object.keys(migrations).forEach((migration) => {
    log.ok(`- ${migration}`);
  });
};

export const migrate = async (args = process.argv.slice(2)) => {
  if (!args[0]) {
    log.err('Provide a migration to run.');
    logAvailableMigrations();
    process.exitCode = 1;
    return;
  }

  if (hasHelpFlag(args)) {
    logAvailableMigrations();
    return;
  }

  const migration = migrations[args[0] as keyof typeof migrations];

  if (!migration) {
    log.err(`Migration "${args[0]}" is not a valid option.`);
    logAvailableMigrations();
    process.exitCode = 1;
    return;
  }

  await assertNotYarn();

  await migration();
};
