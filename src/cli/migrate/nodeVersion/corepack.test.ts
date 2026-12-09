import { describe, expect, it } from 'vitest';

import { patchDockerfileCorepack } from './corepack.js';

describe('patchDockerfileCorepack', () => {
  it.each([
    [
      'the template instruction',
      'FROM node:26-alpine AS dev-deps\n\nRUN --mount=type=bind,source=package.json,target=package.json \\\n    corepack enable pnpm && corepack install\n\nRUN pnpm fetch\n',
      'FROM node:26-alpine AS dev-deps\n\nRUN npm install --global pnpm@12.20.0\n\nRUN pnpm fetch\n',
    ],
    [
      'a single line instruction',
      'RUN --mount=type=bind,source=package.json,target=package.json corepack enable pnpm && corepack install',
      'RUN npm install --global pnpm@12.20.0',
    ],
    [
      'an instruction without a mount',
      'COPY package.json .\nRUN corepack enable pnpm && corepack install\n',
      'COPY package.json .\nRUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'an instruction that enables every package manager',
      'RUN --mount=type=bind,source=package.json,target=package.json \\\n  corepack enable && corepack install\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'an instruction without corepack install',
      'RUN corepack enable pnpm\nRUN pnpm fetch\n',
      'RUN npm install --global pnpm@12.20.0\nRUN pnpm fetch\n',
    ],
    [
      'CRLF line endings',
      'RUN --mount=type=bind,source=package.json,target=package.json \\\r\n    corepack enable pnpm && corepack install\r\nRUN pnpm fetch\r\n',
      'RUN npm install --global pnpm@12.20.0\r\nRUN pnpm fetch\r\n',
    ],
    [
      'multiple stages',
      'FROM node:26 AS a\nRUN corepack enable pnpm && corepack install\nFROM node:26 AS b\nRUN corepack enable pnpm && corepack install\n',
      'FROM node:26 AS a\nRUN npm install --global pnpm@12.20.0\nFROM node:26 AS b\nRUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'a Corepack install and COREPACK_DEFAULT_TO_LATEST',
      'FROM node:26-alpine AS dev-deps\n\nRUN npm install --global corepack@0.31.0\n\nENV COREPACK_DEFAULT_TO_LATEST=0\n\nRUN --mount=type=bind,source=package.json,target=package.json \\\n    corepack enable pnpm && corepack install\n\nRUN pnpm fetch\n',
      'FROM node:26-alpine AS dev-deps\n\nRUN npm install --global pnpm@12.20.0\n\nRUN pnpm fetch\n',
    ],
    [
      'adjacent instructions',
      'FROM node:26\nENV COREPACK_DEFAULT_TO_LATEST=0\nRUN npm i -g corepack@0.36.0\nRUN corepack enable pnpm && corepack install\nRUN pnpm fetch\n',
      'FROM node:26\nRUN npm install --global pnpm@12.20.0\nRUN pnpm fetch\n',
    ],
    [
      'the legacy ENV syntax',
      'ENV COREPACK_DEFAULT_TO_LATEST 0\nRUN pnpm fetch\n',
      'RUN pnpm fetch\n',
    ],
    [
      'a standalone Corepack install',
      'FROM node:26\n\nRUN npm install corepack --global\n\nRUN pnpm fetch\n',
      'FROM node:26\n\nRUN pnpm fetch\n',
    ],
    [
      'CRLF line endings with a Corepack install',
      'RUN npm install --global corepack@0.31.0\r\nENV COREPACK_DEFAULT_TO_LATEST=0\r\nRUN corepack enable pnpm && corepack install\r\n',
      'RUN npm install --global pnpm@12.20.0\r\n',
    ],
    [
      'a Corepack install alongside a comment that mentions Corepack',
      '# Install pnpm with Corepack\nRUN npm install --global corepack@0.31.0\nRUN corepack enable pnpm\n',
      '# Install pnpm with Corepack\nRUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'a chained Corepack install',
      'FROM node:26\nRUN npm install -g corepack@latest && corepack enable\nRUN pnpm fetch\n',
      'FROM node:26\nRUN npm install --global pnpm@12.20.0\nRUN pnpm fetch\n',
    ],
    [
      'a chained Corepack install without a version',
      'RUN npm i corepack --global && corepack enable pnpm\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'a chained Corepack install with corepack install',
      'RUN npm install -g corepack@0.31.0 && \\\n    corepack enable pnpm && corepack install\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'a chained Corepack install with a leading line continuation',
      'ENV COREPACK_DEFAULT_TO_LATEST=0\nRUN npm install --global corepack@0.34.5 \\\n    && corepack enable pnpm\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'a chained Corepack install with a mount',
      'RUN --mount=type=bind,source=package.json,target=package.json \\\n    npm install -g corepack@0.31.0 && corepack enable pnpm && corepack install\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'a chained Corepack install with CRLF line endings',
      'RUN npm install -g corepack@0.31.0 && \\\r\n    corepack enable pnpm && corepack install\r\nRUN pnpm fetch\r\n',
      'RUN npm install --global pnpm@12.20.0\r\nRUN pnpm fetch\r\n',
    ],
    [
      'corepack prepare',
      'FROM node:26\nRUN corepack enable && corepack prepare pnpm@10.0.0 --activate\nRUN pnpm fetch\n',
      'FROM node:26\nRUN npm install --global pnpm@12.20.0\nRUN pnpm fetch\n',
    ],
    [
      'corepack prepare with a leading --activate',
      'RUN corepack enable && corepack prepare --activate pnpm@10.0.0\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'corepack prepare without a version',
      'RUN corepack enable pnpm && corepack prepare pnpm --activate\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'corepack prepare without a package',
      'RUN --mount=type=bind,source=package.json,target=package.json \\\n    corepack enable && corepack prepare --activate\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'corepack prepare after corepack install',
      'RUN corepack enable pnpm && corepack install && corepack prepare pnpm@10.0.0 --activate\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'corepack prepare with a Corepack install',
      'RUN npm install --global corepack@0.31.0\nRUN corepack enable && corepack prepare pnpm@10.0.0+sha512.abc --activate\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'corepack prepare with a chained Corepack install',
      'RUN npm install -g corepack@0.31.0 && \\\n    corepack enable && \\\n    corepack prepare pnpm@10.0.0 --activate\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'corepack prepare without corepack enable',
      'FROM node:26\nRUN corepack prepare pnpm@10.0.0 --activate\nRUN pnpm fetch\n',
      'FROM node:26\nRUN npm install --global pnpm@12.20.0\nRUN pnpm fetch\n',
    ],
    [
      'corepack prepare without corepack enable or a package',
      'RUN --mount=type=bind,source=package.json,target=package.json \\\n    corepack prepare --activate\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'corepack prepare with a chained Corepack install and without corepack enable',
      'RUN npm install -g corepack@0.31.0 && corepack prepare pnpm@10.0.0 --activate && pnpm fetch\n',
      'RUN npm install --global pnpm@12.20.0 && pnpm fetch\n',
    ],
    [
      'separate corepack enable and corepack prepare instructions',
      'FROM node:26\nRUN corepack enable\nRUN corepack prepare pnpm@10.0.0 --activate\nRUN pnpm fetch\n',
      'FROM node:26\nRUN npm install --global pnpm@12.20.0\nRUN pnpm fetch\n',
    ],
    [
      'separate corepack enable and corepack prepare instructions with blank lines',
      'FROM node:26\n\nRUN corepack enable\n\nRUN corepack prepare pnpm@10.0.0 --activate\n\nRUN pnpm fetch\n',
      'FROM node:26\n\nRUN npm install --global pnpm@12.20.0\n\nRUN pnpm fetch\n',
    ],
    [
      'separate corepack enable and corepack prepare instructions with CRLF line endings',
      'RUN corepack enable\r\nRUN corepack prepare pnpm@10.0.0 --activate\r\nRUN pnpm fetch\r\n',
      'RUN npm install --global pnpm@12.20.0\r\nRUN pnpm fetch\r\n',
    ],
    [
      'the same instruction in separate stages',
      'FROM node:26 AS a\nRUN corepack enable pnpm\nFROM node:26 AS b\nRUN corepack prepare pnpm@10.0.0 --activate\n',
      'FROM node:26 AS a\nRUN npm install --global pnpm@12.20.0\nFROM node:26 AS b\nRUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'a chained local Corepack install',
      'RUN npm install corepack@0.31.0 && corepack enable pnpm\n',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    [
      'an instruction with additional commands',
      'RUN corepack enable pnpm && corepack install && pnpm fetch\n',
      'RUN npm install --global pnpm@12.20.0 && pnpm fetch\n',
    ],
    [
      'corepack prepare with additional commands',
      'RUN corepack enable && corepack prepare pnpm@10.0.0 --activate && pnpm fetch\n',
      'RUN npm install --global pnpm@12.20.0 && pnpm fetch\n',
    ],
    [
      'a chained Corepack install with additional commands',
      'RUN npm install --global corepack@0.31.0 && corepack enable pnpm && pnpm fetch\n',
      'RUN npm install --global pnpm@12.20.0 && pnpm fetch\n',
    ],
    [
      'additional commands on continuation lines',
      'RUN npm install -g corepack@0.31.0 \\\n  && corepack enable pnpm \\\n  && pnpm config set store-dir /pnpm \\\n  && pnpm fetch\n',
      'RUN npm install --global pnpm@12.20.0 \\\n  && pnpm config set store-dir /pnpm \\\n  && pnpm fetch\n',
    ],
    [
      'additional commands with a package.json mount',
      'RUN --mount=type=bind,source=package.json,target=package.json \\\n    corepack enable pnpm && corepack install && pnpm fetch\n',
      'RUN --mount=type=bind,source=package.json,target=package.json \\\n    npm install --global pnpm@12.20.0 && pnpm fetch\n',
    ],
    [
      'an instruction with a secret mount',
      'RUN --mount=type=secret,id=npm,dst=/root/.npmrc \\\n    corepack enable pnpm && corepack install\n',
      'RUN --mount=type=secret,id=npm,dst=/root/.npmrc \\\n    npm install --global pnpm@12.20.0\n',
    ],
    [
      'a Corepack install used by an instruction with other bind mounts',
      'RUN npm install --global corepack@0.31.0\nRUN --mount=type=bind,source=package.json,target=package.json \\\n    --mount=type=bind,source=pnpm-workspace.yaml,target=pnpm-workspace.yaml \\\n    corepack enable pnpm && corepack install\n',
      'RUN --mount=type=bind,source=pnpm-workspace.yaml,target=pnpm-workspace.yaml \\\n    npm install --global pnpm@12.20.0\n',
    ],
    [
      'a Corepack install used by an instruction with a secret mount',
      'RUN npm install --global corepack@0.31.0\nENV COREPACK_DEFAULT_TO_LATEST=0\nRUN --mount=type=secret,id=npm,dst=/root/.npmrc \\\n    corepack enable pnpm && corepack install\n',
      'RUN --mount=type=secret,id=npm,dst=/root/.npmrc \\\n    npm install --global pnpm@12.20.0\n',
    ],
  ])('migrates %s', (_, before, after) => {
    expect(patchDockerfileCorepack(before, '12.20.0')).toBe(after);
  });

  it.each([
    [
      'an already migrated instruction',
      'RUN npm install --global pnpm@12.20.0\n',
    ],
    ['a comment', '# corepack enable pnpm && corepack install\n'],
    [
      'other COREPACK_DEFAULT_TO_LATEST values',
      'ENV COREPACK_DEFAULT_TO_LATEST=1\n',
    ],
    ['a local Corepack install', 'RUN npm install corepack@0.31.0\n'],
    [
      'Corepack after other commands',
      'RUN npm install --global corepack@0.31.0\nRUN apk add git && corepack enable pnpm\n',
    ],
    [
      'corepack prepare for every package manager',
      'RUN corepack enable && corepack prepare --activate --all\n',
    ],
    [
      'a rewritable instruction in a Dockerfile with other Corepack usage',
      'FROM node:26 AS a\nRUN corepack enable pnpm\nFROM node:26 AS b\nRUN corepack enable && corepack prepare --activate --all\n',
    ],
  ])('leaves %s alone', (_, contents) => {
    expect(patchDockerfileCorepack(contents, '12.20.0')).toBe(contents);
  });
});
