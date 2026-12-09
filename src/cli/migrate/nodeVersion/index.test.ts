import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import memfs, { vol } from '../../../testing/memfs.js';

import { migrateDockerfileCorepack } from './corepack.js';
import { migratePackageManagerToDevEngines } from './devEngines.js';
import { lookupImageDigest } from './imageDigest.js';

import { nodeVersionMigration } from './index.js';

vi.mock('fs-extra', () => ({
  ...memfs,
  default: memfs,
}));
vi.mock('node:fs', () => ({
  default: memfs,
  ...memfs,
}));
vi.mock('node:fs/promises', () => ({
  default: memfs.promises,
  ...memfs.promises,
}));
vi.mock('../../../utils/logging');

const NEW_DIGEST = `sha256:${'f'.repeat(64)}`;

vi.mock('./imageDigest.js', () => ({
  lookupImageDigest: vi.fn(() => Promise.resolve(NEW_DIGEST)),
}));

const volToJson = () => vol.toJSON(process.cwd(), undefined, true);

const tsconfigWithLib = (lib: string) =>
  `{\n  "compilerOptions": {\n    "lib": ${lib}\n  }\n}\n`;

beforeEach(() => vol.reset());

afterEach(() => vi.clearAllMocks());

describe('nodeVersionMigration', () => {
  const scenarios: Array<{
    filesBefore: Record<string, string>;
    filesAfter?: Record<string, string>;
    isPatchableServerlessVersion?: boolean;
    isPatchableSkubaType?: boolean;
    isPatchableNodeVersion?: boolean;
    scenario: string;
  }> = [
    {
      scenario: 'an empty project',
      filesBefore: {},
    },
    {
      scenario: 'several files to patch',
      filesBefore: {
        '.nvmrc': 'v18.1.2\n',
        Dockerfile: 'FROM node:18.1.2\nRUN echo "hello"',
        'Dockerfile.dev-deps':
          'FROM --platform=linux/amd64 node:18-slim AS dev-deps\nRUN echo "hello"',
        'serverless.yml':
          'provider:\n  logRetentionInDays: 30\n  runtime: nodejs18.x\n  region: ap-southeast-2',
        'serverless.melb.yaml':
          "provider:\n  logRetentionInDays: 7\n  runtime: nodejs16.x\n  region: ap-southeast-4\n  target: 'node20'",
        'infra/myCoolStack.ts': `const worker = new aws_lambda.Function(this, 'worker', {\n  architecture: aws_lambda.Architecture[architecture],\n  code: new aws_lambda.AssetCode('./lib'),\n  runtime: aws_lambda.Runtime.NODEJS_18_X,\n}`,
        'infra/myCoolFolder/evenCoolerStack.ts': `const worker = new aws_lambda.Function(this, 'worker', {\n  architecture: aws_lambda.Architecture[architecture],\n  code: new aws_lambda.AssetCode('./lib'),\n  runtime: aws_lambda.Runtime.NODEJS_16_X,\n}`,
        '.buildkite/pipeline.yml':
          'plugins:\n  - docker#v3.0.0:\n      image: node:18.1.2-slim\n',
        '.buildkite/pipeline2.yml':
          'plugins:\n  - docker#v3.0.0:\n      image: node:18\n',
        '.buildkite/pipeline3.yml':
          'plugins:\n  - docker#v3.0.0:\n      image: public.ecr.aws/docker/library/node:20-alpine\n',
        '.node-version': '18.1.2\n',
        '.node-version2': 'v20.15.0\n',
      },
      filesAfter: {
        '.nvmrc': '24\n',
        Dockerfile: 'FROM node:24\nRUN echo "hello"',
        'Dockerfile.dev-deps':
          'FROM --platform=linux/amd64 node:24-slim AS dev-deps\nRUN echo "hello"',
        'serverless.yml':
          'provider:\n  logRetentionInDays: 30\n  runtime: nodejs24.x\n  region: ap-southeast-2',
        'serverless.melb.yaml':
          "provider:\n  logRetentionInDays: 7\n  runtime: nodejs24.x\n  region: ap-southeast-4\n  target: 'node24'",
        'infra/myCoolStack.ts': `const worker = new aws_lambda.Function(this, 'worker', {\n  architecture: aws_lambda.Architecture[architecture],\n  code: new aws_lambda.AssetCode('./lib'),\n  runtime: aws_lambda.Runtime.NODEJS_24_X,\n}`,
        'infra/myCoolFolder/evenCoolerStack.ts': `const worker = new aws_lambda.Function(this, 'worker', {\n  architecture: aws_lambda.Architecture[architecture],\n  code: new aws_lambda.AssetCode('./lib'),\n  runtime: aws_lambda.Runtime.NODEJS_24_X,\n}`,
        '.buildkite/pipeline.yml':
          'plugins:\n  - docker#v3.0.0:\n      image: node:24-slim\n',
        '.buildkite/pipeline2.yml':
          'plugins:\n  - docker#v3.0.0:\n      image: node:24\n',
        '.buildkite/pipeline3.yml':
          'plugins:\n  - docker#v3.0.0:\n      image: public.ecr.aws/docker/library/node:24-alpine\n',
        '.node-version': '24\n',
        '.node-version2': 'v24\n',
      },
    },
    {
      scenario: 'various node formats',
      filesBefore: {
        '.nvmrc': '18.3.4\n',
        'Dockerfile.1': 'FROM node:18.1.2\nRUN echo "hello"',
        'Dockerfile.2': 'FROM node:18\nRUN echo "hello"',
        'Dockerfile.3': 'FROM node:18-slim\nRUN echo "hello"',
        'Dockerfile.4': 'FROM node:18.1.2-slim\nRUN echo "hello"',
        'Dockerfile.5':
          'FROM --platform=linux/amd64 node:18.1.2 AS dev-deps\nRUN echo "hello"',
        'Dockerfile.6':
          'FROM --platform=linux/amd64 node:18 AS dev-deps\nRUN echo "hello"',
        'Dockerfile.7':
          'FROM --platform=linux/amd64 node:18-slim AS dev-deps\nRUN echo "hello"',
        'Dockerfile.8':
          'FROM --platform=linux/amd64 node:18.1.2-slim AS dev-deps\nRUN echo "hello"',
        'Dockerfile.9':
          'FROM gcr.io/distroless/nodejs18-debian12\nRUN echo "hello"',
        'Dockerfile.10':
          'FROM --platform=linux/amd64 gcr.io/distroless/nodejs18-debian12 AS dev-deps\nRUN echo "hello"',
        'Dockerfile.11':
          'FROM --platform=${BUILDPLATFORM:-arm64} gcr.io/distroless/nodejs20-debian12@sha256:9f43117c3e33c3ed49d689e51287a246edef3af0afed51a54dc0a9095b2b3ef9 AS runtime',
        'Dockerfile.12':
          '# syntax=docker/dockerfile:1.10@sha256:865e5dd094beca432e8c0a1d5e1c465db5f998dca4e439981029b3b81fb39ed5\nFROM --platform=arm64 node:20@sha256:a5e0ed56f2c20b9689e0f7dd498cac7e08d2a3a283e92d9304e7b9b83e3c6ff3 AS dev-deps',
        'Dockerfile.13':
          'FROM public.ecr.aws/docker/library/node:20-alpine@sha256:c13b26e7e602ef2f1074aef304ce6e9b7dd284c419b35d89fcf3cc8e44a8def9 AS runtime',
      },
      filesAfter: {
        '.nvmrc': '24\n',
        'Dockerfile.1': 'FROM node:24\nRUN echo "hello"',
        'Dockerfile.2': 'FROM node:24\nRUN echo "hello"',
        'Dockerfile.3': 'FROM node:24-slim\nRUN echo "hello"',
        'Dockerfile.4': 'FROM node:24-slim\nRUN echo "hello"',
        'Dockerfile.5':
          'FROM --platform=linux/amd64 node:24 AS dev-deps\nRUN echo "hello"',
        'Dockerfile.6':
          'FROM --platform=linux/amd64 node:24 AS dev-deps\nRUN echo "hello"',
        'Dockerfile.7':
          'FROM --platform=linux/amd64 node:24-slim AS dev-deps\nRUN echo "hello"',
        'Dockerfile.8':
          'FROM --platform=linux/amd64 node:24-slim AS dev-deps\nRUN echo "hello"',
        'Dockerfile.9':
          'FROM gcr.io/distroless/nodejs24-debian12\nRUN echo "hello"',
        'Dockerfile.10':
          'FROM --platform=linux/amd64 gcr.io/distroless/nodejs24-debian12 AS dev-deps\nRUN echo "hello"',
        'Dockerfile.11': `FROM --platform=\${BUILDPLATFORM:-arm64} gcr.io/distroless/nodejs24-debian12@${NEW_DIGEST} AS runtime`,
        'Dockerfile.12': `# syntax=docker/dockerfile:1.10@sha256:865e5dd094beca432e8c0a1d5e1c465db5f998dca4e439981029b3b81fb39ed5\nFROM --platform=arm64 node:24@${NEW_DIGEST} AS dev-deps`,
        'Dockerfile.13': `FROM public.ecr.aws/docker/library/node:24-alpine@${NEW_DIGEST} AS runtime`,
      },
    },
    {
      scenario: 'Granite golden images',
      filesBefore: {
        Dockerfile:
          'FROM public.ecr.aws/seek-hirer-granite/node-22-alpine:latest AS build\nRUN echo "hello"\nFROM public.ecr.aws/seek-hirer-granite/distroless-node-22:42@sha256:9f43117c3e33c3ed49d689e51287a246edef3af0afed51a54dc0a9095b2b3ef9 AS runtime',
        'Dockerfile.dev-deps':
          'FROM --platform=linux/arm64 public.ecr.aws/seek-hirer-granite/node-22:a1b2c3d\nRUN echo "hello"',
        'Dockerfile.arg':
          'ARG BASE_IMAGE=public.ecr.aws/i3c7m4r8/node-22\nFROM ${BASE_IMAGE}',
        'Dockerfile.other':
          'FROM public.ecr.aws/some-other-team/node-22:latest\nRUN echo "hello"',
        'Dockerfile.unknown':
          'FROM public.ecr.aws/seek-hirer-granite/node-22-slim:1.0.0\nFROM public.ecr.aws/i3c7m4r8/node-22-alpine3.20',
        'docker-compose.yml':
          'services:\n  app:\n    image: public.ecr.aws/seek-hirer-granite/node-22-alpine:1.2.3\n',
        '.buildkite/pipeline.yml':
          'plugins:\n  - docker#v3.0.0:\n      image: public.ecr.aws/seek-hirer-granite/node-22:latest\n',
      },
      filesAfter: {
        Dockerfile: `FROM public.ecr.aws/seek-hirer-granite/node-24-alpine:latest AS build\nRUN echo "hello"\nFROM public.ecr.aws/seek-hirer-granite/distroless-node-24:latest@${NEW_DIGEST} AS runtime`,
        'Dockerfile.dev-deps':
          'FROM --platform=linux/arm64 public.ecr.aws/seek-hirer-granite/node-24:latest\nRUN echo "hello"',
        'Dockerfile.arg':
          'ARG BASE_IMAGE=public.ecr.aws/i3c7m4r8/node-24:latest\nFROM ${BASE_IMAGE}',
        'Dockerfile.other':
          'FROM public.ecr.aws/some-other-team/node-22:latest\nRUN echo "hello"',
        'Dockerfile.unknown':
          'FROM public.ecr.aws/seek-hirer-granite/node-22-slim:1.0.0\nFROM public.ecr.aws/i3c7m4r8/node-22-alpine3.20',
        'docker-compose.yml':
          'services:\n  app:\n    image: public.ecr.aws/seek-hirer-granite/node-24-alpine:latest\n',
        '.buildkite/pipeline.yml':
          'plugins:\n  - docker#v3.0.0:\n      image: public.ecr.aws/seek-hirer-granite/node-24:latest\n',
      },
    },
    {
      scenario: 'images in Docker Compose files and Buildkite pipelines',
      filesBefore: {
        'docker-compose.yml': `services:\n  app:\n    image: "node:22-alpine3.20" # pinned\n  runtime:\n    image: gcr.io/distroless/nodejs22-debian12:nonroot@sha256:${'a'.repeat(64)}\n`,
        '.buildkite/pipeline.yml': `steps:\n  - plugins:\n      - docker#v5.12.0:\n          image: 'public.ecr.aws/docker/library/node:22-bookworm-slim@sha256:${'b'.repeat(64)}'\n      - docker#v5.12.0:\n          image: node:22\n`,
      },
      filesAfter: {
        'docker-compose.yml': `services:\n  app:\n    image: "node:24-alpine3.20" # pinned\n  runtime:\n    image: gcr.io/distroless/nodejs24-debian12:nonroot@${NEW_DIGEST}\n`,
        '.buildkite/pipeline.yml': `steps:\n  - plugins:\n      - docker#v5.12.0:\n          image: 'public.ecr.aws/docker/library/node:24-bookworm-slim@${NEW_DIGEST}'\n      - docker#v5.12.0:\n          image: node:24\n`,
      },
    },
    {
      scenario: 'images in .Dockerfile and .dockerfile files',
      filesBefore: {
        'api.Dockerfile': 'FROM node:22-alpine AS build\n',
        'docker/worker.Dockerfile': 'FROM node:20\n',
        'docker/jobs.dockerfile': 'FROM node:22-slim\n',
      },
      filesAfter: {
        'api.Dockerfile': 'FROM node:24-alpine AS build\n',
        'docker/worker.Dockerfile': 'FROM node:24\n',
        'docker/jobs.dockerfile': 'FROM node:24-slim\n',
      },
    },
    {
      scenario: 'node references that are not images',
      filesBefore: {
        Dockerfile:
          'FROM node:24\nUSER node:1000\nCOPY --chown=node:node . .\nRUN echo "image: node:22"',
      },
    },
    {
      scenario: 'mixed node versions in one file',
      filesBefore: {
        Dockerfile: 'FROM node:26 AS build\nFROM node:22-slim AS runtime',
      },
      filesAfter: {
        Dockerfile: 'FROM node:26 AS build\nFROM node:24-slim AS runtime',
      },
    },
    {
      scenario: 'Granite golden images already on node 24 or later',
      filesBefore: {
        Dockerfile:
          'FROM public.ecr.aws/seek-hirer-granite/node-24-alpine:42@sha256:9f43117c3e33c3ed49d689e51287a246edef3af0afed51a54dc0a9095b2b3ef9\nRUN echo "hello"',
        'Dockerfile.26':
          'FROM public.ecr.aws/seek-hirer-granite/distroless-node-26:latest',
      },
    },
    {
      scenario: 'already node 24',
      filesBefore: {
        '.nvmrc': '24\n',
        Dockerfile: 'FROM node:24\nRUN echo "hello"',
        'Dockerfile.dev-deps':
          'FROM --platform=linux/amd64 node:24-slim AS dev-deps\nRUN echo "hello"',
        'serverless.yml':
          'provider:\n  logRetentionInDays: 30\n  runtime: nodejs24.x\n  region: ap-southeast-2',
      },
    },
    {
      scenario: 'not detectable',
      filesBefore: {
        Dockerfile: 'FROM node:latest\nRUN echo "hello"',
      },
    },
    {
      scenario: 'outdated engine version',
      filesBefore: {
        '1/package.json': `{"engines": {\n"node": ">=18"\n},\n"skuba": {\n"type": "package"\n}}`,
      },
      filesAfter: {
        '1/package.json': `{"engines": {\n"node": ">=20"\n},\n"skuba": {\n"type": "package"\n}}`,
      },
    },
    {
      scenario: 'tsconfig target',
      filesBefore: {
        'tsconfig.json': '"target": "ES2020"',
        '1/tsconfig.json': '"target": "es2014"',
        '2/tsconfig.json': '"target": "ESNext"',
        '3/tsconfig.base.json': '"target": "ES2020"',
      },
      filesAfter: {
        'tsconfig.json': '"target": "ES2024"',
        '1/tsconfig.json': '"target": "ES2024"',
        '2/tsconfig.json': '"target": "ESNext"',
        '3/tsconfig.base.json': '"target": "ES2024"',
      },
    },
    {
      scenario: 'tsconfig lib',
      filesBefore: {
        'tsconfig.json': tsconfigWithLib('["ES2020"]'),
        '1/tsconfig.json': tsconfigWithLib('["es2014"]'),
        '2/tsconfig.json': tsconfigWithLib('["ESNext"]'),
        '3/tsconfig.json': tsconfigWithLib(
          '["ESNext",\n"dom",\n"ES2020", "webworker"]',
        ),
        '4/tsconfig.base.json': tsconfigWithLib('["ES2020"]'),
        '5/tsconfig.json': tsconfigWithLib(
          '["ES2022", "ES2023.Array", "ESNext.Iterator"]',
        ),
      },
      filesAfter: {
        'tsconfig.json': tsconfigWithLib(
          '["ES2024", "ES2025.Iterator", "ESNext.Disposable"]',
        ),
        '1/tsconfig.json': tsconfigWithLib(
          '["ES2024", "ES2025.Iterator", "ESNext.Disposable"]',
        ),
        '2/tsconfig.json': tsconfigWithLib('["ESNext"]'),
        '3/tsconfig.json': tsconfigWithLib(
          '["ESNext",\n"dom",\n"ES2024",\n"webworker"]',
        ),
        '4/tsconfig.base.json': tsconfigWithLib(
          '["ES2024", "ES2025.Iterator", "ESNext.Disposable"]',
        ),
        '5/tsconfig.json': tsconfigWithLib(
          '["ES2024", "ES2025.Iterator", "ESNext.Disposable"]',
        ),
      },
    },
    {
      scenario: 'tsconfig lib already on the target ECMAScript version',
      filesBefore: {
        'tsconfig.json': tsconfigWithLib('["ES2024"]'),
      },
      filesAfter: {
        'tsconfig.json': tsconfigWithLib(
          '["ES2024", "ES2025.Iterator", "ESNext.Disposable"]',
        ),
      },
    },
    {
      scenario: 'tsconfig lib in an application and a package',
      filesBefore: {
        'packages/api/package.json': JSON.stringify({
          skuba: { type: 'application' },
        }),
        'packages/api/tsconfig.json': tsconfigWithLib('["ES2020"]'),
        'packages/package/package.json': JSON.stringify({
          skuba: { type: 'package' },
        }),
        'packages/package/tsconfig.json': tsconfigWithLib(
          '["ES2020", "ESNext.Iterator"]',
        ),
      },
      filesAfter: {
        'packages/api/package.json': JSON.stringify({
          skuba: { type: 'application' },
        }),
        'packages/api/tsconfig.json': tsconfigWithLib(
          '["ES2024", "ES2025.Iterator", "ESNext.Disposable"]',
        ),
        'packages/package/package.json': JSON.stringify({
          skuba: { type: 'package' },
        }),
        'packages/package/tsconfig.json': tsconfigWithLib(
          '["ES2023", "ESNext.Iterator"]',
        ),
      },
    },
    {
      scenario: 'docker-compose.yml target',
      filesBefore: {
        'docker-compose.yml': 'image: node:18.1.2\n',
        'docker-compose.dev.yml': 'image: node:18\n',
        'docker-compose.prod.yml': 'image: node:18-slim\n',
      },
      filesAfter: {
        'docker-compose.yml': 'image: node:24\n',
        'docker-compose.dev.yml': 'image: node:24\n',
        'docker-compose.prod.yml': 'image: node:24-slim\n',
      },
    },
    {
      scenario: 'snapshot files with runtime',
      filesBefore: {
        'infra/__snapshots__/appStack.test.ts.snap':
          'exports[`test 1`] = `\n{\n  "Resources": {\n    "worker28EA3E30": {\n      "Properties": {\n        "Runtime": "nodejs18.x",\n        "Handler": "index.handler"\n      }\n    }\n  }\n}\n`;',
        'src/__snapshots__/lambda.test.ts.snap':
          '// Jest Snapshot v1\n\nexports[`lambda config 1`] = `\n{\n  "Runtime": "nodejs20.x",\n  "MemorySize": 512\n}\n`;',
      },
      filesAfter: {
        'infra/__snapshots__/appStack.test.ts.snap':
          'exports[`test 1`] = `\n{\n  "Resources": {\n    "worker28EA3E30": {\n      "Properties": {\n        "Runtime": "nodejs24.x",\n        "Handler": "index.handler"\n      }\n    }\n  }\n}\n`;',
        'src/__snapshots__/lambda.test.ts.snap':
          '// Jest Snapshot v1\n\nexports[`lambda config 1`] = `\n{\n  "Runtime": "nodejs24.x",\n  "MemorySize": 512\n}\n`;',
      },
    },
    {
      scenario: 'monorepo with api and package',
      filesBefore: {
        'package.json': JSON.stringify({
          private: true,
          workspaces: ['packages/*'],
          engines: {
            node: '>=18',
          },
        }),
        'packages/api/package.json': JSON.stringify({
          skuba: { type: 'application' },
        }),
        'packages/api/Dockerfile': 'FROM node:18.1.2\nRUN echo "hello"',
        'packages/api/serverless.yml':
          'provider:\n  logRetentionInDays: 30\n  runtime: nodejs18.x\n  region: ap-southeast-2',
        'packages/package/package.json': JSON.stringify({
          skuba: { type: 'package' },
          engines: {
            node: '>=16',
          },
        }),
        'packages/package/Dockerfile': 'FROM node:18.1.2\nRUN echo "hello"',
      },
      filesAfter: {
        'package.json': JSON.stringify({
          private: true,
          workspaces: ['packages/*'],
          engines: {
            node: '>=24',
          },
        }),
        'packages/api/package.json': JSON.stringify({
          skuba: { type: 'application' },
        }),
        'packages/api/Dockerfile': 'FROM node:24\nRUN echo "hello"',
        'packages/api/serverless.yml':
          'provider:\n  logRetentionInDays: 30\n  runtime: nodejs24.x\n  region: ap-southeast-2',
        'packages/package/package.json': JSON.stringify({
          skuba: { type: 'package' },
          engines: {
            node: '>=20',
          },
        }),
        'packages/package/Dockerfile': 'FROM node:24\nRUN echo "hello"',
      },
    },
  ];

  it.each(scenarios)(
    'handles $scenario',
    async ({ filesBefore, filesAfter }) => {
      vol.fromJSON(filesBefore, process.cwd());

      await nodeVersionMigration({
        nodeVersion: '24',
        ECMAScriptVersion: 'ES2024',
        packageNodeVersion: '20',
        packageECMAScriptVersion: 'ES2023',
        tsconfigLib: {
          default: {
            add: ['ES2025.Iterator', 'ESNext.Disposable'],
            remove: ['ESNext.Iterator'],
          },
        },
        infraPackages: [],
      });

      expect(volToJson()).toEqual(filesAfter ?? filesBefore);
    },
  );

  const migrate = () =>
    nodeVersionMigration({
      nodeVersion: '24',
      ECMAScriptVersion: 'ES2024',
      packageNodeVersion: '20',
      packageECMAScriptVersion: 'ES2023',
      infraPackages: [],
    });

  it('looks up digests for the upgraded images once', async () => {
    vol.fromJSON(
      {
        'Dockerfile.1': `FROM node:22-alpine@sha256:${'a'.repeat(64)}`,
        'Dockerfile.2': `FROM node:20-alpine@sha256:${'b'.repeat(64)}`,
        'Dockerfile.3': 'FROM node:22-slim',
      },
      process.cwd(),
    );

    await migrate();

    expect(lookupImageDigest).toHaveBeenCalledTimes(1);
    expect(lookupImageDigest).toHaveBeenCalledWith('node:24-alpine');
  });

  it('upgrades pinned Datadog Node layer versions', async () => {
    // Versions are interpolated so that skuba's own upgrade patches do not
    // rewrite these fixtures when they run against this repository.
    const [old, oldInline, target] = [126, 130, 144];

    vol.fromJSON(
      {
        'infra/appStack.ts': `const DATADOG_EXTENSION_LAYER_VERSION = 90;\nconst DATADOG_NODE_LAYER_VERSION = ${old};\n`,
        'src/config.ts': `export const config = { nodeLayerVersion: ${oldInline} };\n`,
      },
      process.cwd(),
    );

    await nodeVersionMigration({
      nodeVersion: '26',
      ECMAScriptVersion: 'ES2025',
      packageNodeVersion: '24.11.0',
      packageECMAScriptVersion: 'ES2025',
      datadogNodeLayerVersion: target,
      infraPackages: [],
    });

    expect(volToJson()).toEqual({
      'infra/appStack.ts': `const DATADOG_EXTENSION_LAYER_VERSION = 90;\nconst DATADOG_NODE_LAYER_VERSION = ${target};\n`,
      'src/config.ts': `export const config = { nodeLayerVersion: ${target} };\n`,
    });
  });

  it('runs additional patches after the upgrade', async () => {
    vol.fromJSON({ '.nvmrc': '24\n' }, process.cwd());

    const patch = vi.fn((dir: string) => {
      expect(volToJson()).toEqual({ '.nvmrc': '26\n' });
      expect(dir).toBe(process.cwd());
      return Promise.resolve();
    });

    await nodeVersionMigration({
      nodeVersion: '26',
      ECMAScriptVersion: 'ES2025',
      packageNodeVersion: '24.11.0',
      packageECMAScriptVersion: 'ES2025',
      infraPackages: [],
      patches: [patch],
    });

    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('replaces Corepack with a pinned pnpm install in Dockerfiles', async () => {
    const rootPackageJson = JSON.stringify({
      packageManager: 'pnpm@12.20.0+sha512-abc123',
    });
    const apiPackageJson = JSON.stringify({
      devEngines: { packageManager: { name: 'pnpm', version: '11.8.0' } },
    });

    vol.fromJSON(
      {
        'package.json': rootPackageJson,
        Dockerfile:
          'FROM node:26-alpine AS dev-deps\n\nRUN npm install --global corepack@0.31.0\n\nENV COREPACK_DEFAULT_TO_LATEST=0\n\nRUN --mount=type=bind,source=package.json,target=package.json \\\n    corepack enable pnpm && corepack install\n',
        'packages/api/package.json': apiPackageJson,
        'packages/api/Dockerfile.dev-deps':
          'FROM node:26-alpine\nRUN corepack enable pnpm && corepack install\n',
        'packages/web/Dockerfile':
          'FROM node:26-alpine\nRUN corepack enable pnpm\n',
      },
      process.cwd(),
    );

    await nodeVersionMigration({
      nodeVersion: '26',
      ECMAScriptVersion: 'ES2025',
      packageNodeVersion: '24.11.0',
      packageECMAScriptVersion: 'ES2025',
      infraPackages: [],
      patches: [migrateDockerfileCorepack],
    });

    expect(volToJson()).toEqual({
      'package.json': rootPackageJson,
      Dockerfile:
        'FROM node:26-alpine AS dev-deps\n\nRUN npm install --global pnpm@12.20.0\n',
      'packages/api/package.json': apiPackageJson,
      'packages/api/Dockerfile.dev-deps':
        'FROM node:26-alpine\nRUN npm install --global pnpm@11.8.0\n',
      'packages/web/Dockerfile':
        'FROM node:26-alpine\nRUN npm install --global pnpm@12.20.0\n',
    });
  });

  it('leaves Corepack usage alone without an exact pnpm version', async () => {
    const files = {
      'package.json': JSON.stringify({
        devEngines: { packageManager: { name: 'pnpm', version: '^12.0.0' } },
      }),
      Dockerfile:
        'FROM node:26-alpine\nRUN corepack enable pnpm && corepack install\n',
    };

    vol.fromJSON(files, process.cwd());

    await nodeVersionMigration({
      nodeVersion: '26',
      ECMAScriptVersion: 'ES2025',
      packageNodeVersion: '24.11.0',
      packageECMAScriptVersion: 'ES2025',
      infraPackages: [],
      patches: [migrateDockerfileCorepack],
    });

    expect(volToJson()).toEqual(files);
  });

  it('migrates packageManager to devEngines', async () => {
    vol.fromJSON(
      {
        'package.json': JSON.stringify({
          name: 'my-app',
          packageManager: 'pnpm@12.20.0',
        }),
        '.buildkite/pipeline.yml':
          'cache-on:\n  - package.json#.packageManager\n  - pnpm-lock.yaml\n',
        '.buildkite/pipeline.sh':
          'echo "      - package.json#.packageManager"\n',
        'scripts/pipeline.sh': 'echo "      - package.json#.packageManager"\n',
      },
      process.cwd(),
    );

    await nodeVersionMigration({
      nodeVersion: '26',
      ECMAScriptVersion: 'ES2025',
      packageNodeVersion: '24.11.0',
      packageECMAScriptVersion: 'ES2025',
      infraPackages: [],
      patches: [migratePackageManagerToDevEngines],
    });

    const files = volToJson();

    expect(JSON.parse(files['package.json'] ?? '')).toEqual({
      name: 'my-app',
      devEngines: {
        packageManager: { name: 'pnpm', version: '12.20.0', onFail: 'error' },
      },
    });
    expect(files['.buildkite/pipeline.yml']).toBe(
      'cache-on:\n  - package.json#.devEngines.packageManager\n  - pnpm-lock.yaml\n',
    );
    expect(files['.buildkite/pipeline.sh']).toBe(
      'echo "      - package.json#.devEngines.packageManager"\n',
    );
    expect(files['scripts/pipeline.sh']).toBe(
      'echo "      - package.json#.devEngines.packageManager"\n',
    );
  });

  it('removes digests that cannot be looked up', async () => {
    vi.mocked(lookupImageDigest).mockResolvedValueOnce(undefined);

    vol.fromJSON(
      { Dockerfile: `FROM node:22-alpine@sha256:${'a'.repeat(64)} AS build` },
      process.cwd(),
    );

    await migrate();

    expect(volToJson()).toEqual({
      Dockerfile: 'FROM node:24-alpine AS build',
    });
  });

  it('re-pins images pinned to a sha512 digest', async () => {
    vol.fromJSON(
      { Dockerfile: `FROM node:22-alpine@sha512:${'a'.repeat(128)} AS build` },
      process.cwd(),
    );

    await migrate();

    expect(volToJson()).toEqual({
      Dockerfile: `FROM node:24-alpine@${NEW_DIGEST} AS build`,
    });
  });

  it('upgrades the Debian version of upgraded distroless images', async () => {
    vol.fromJSON(
      {
        'Dockerfile.1': 'FROM gcr.io/distroless/nodejs24-debian12:nonroot',
        'Dockerfile.2': `FROM gcr.io/distroless/nodejs22-debian12@sha256:${'a'.repeat(64)} AS runtime`,
        'Dockerfile.3': 'FROM gcr.io/distroless/nodejs24-debian14',
        'Dockerfile.4': 'FROM gcr.io/distroless/nodejs26-debian12',
      },
      process.cwd(),
    );

    await nodeVersionMigration({
      nodeVersion: '26',
      ECMAScriptVersion: 'ES2025',
      packageNodeVersion: '24.11.0',
      packageECMAScriptVersion: 'ES2025',
      debianVersion: '13',
      infraPackages: [],
    });

    expect(volToJson()).toEqual({
      'Dockerfile.1': 'FROM gcr.io/distroless/nodejs26-debian13:nonroot',
      'Dockerfile.2': `FROM gcr.io/distroless/nodejs26-debian13@${NEW_DIGEST} AS runtime`,
      'Dockerfile.3': 'FROM gcr.io/distroless/nodejs26-debian14',
      'Dockerfile.4': 'FROM gcr.io/distroless/nodejs26-debian12',
    });
    expect(lookupImageDigest).toHaveBeenCalledWith(
      'gcr.io/distroless/nodejs26-debian13',
    );
  });
});
