import { beforeEach, describe, expect, it, vi } from 'vitest';

import memfs, { vol } from '../../../testing/memfs.js';
import { createExec } from '../../../utils/exec.js';
import { detectPnpmMajorVersion } from '../../../utils/pnpmVersion.js';

import {
  patchPnpmWorkspace,
  tryPatchPnpmWorkspace,
} from './patchPnpmWorkspace.js';

const volToJson = () => vol.toJSON(process.cwd(), undefined, true);

vi.mock('../../../utils/exec.js', () => ({
  createExec: vi.fn().mockImplementation(() => vi.fn()),
}));

vi.mock('../../../utils/logging.js');

vi.mock('../../../utils/pnpmVersion.js');

vi.mock('fs-extra', () => ({
  ...memfs,
  default: memfs,
}));

const detectPnpmMajorVersionMock = vi.mocked(detectPnpmMajorVersion);

beforeEach(() => {
  vol.reset();
  vi.clearAllMocks();
  detectPnpmMajorVersionMock.mockResolvedValue(11);
});

describe('patchPnpmWorkspace', () => {
  it('should ignore the patch if pnpm-workspace.yaml is not present', async () => {
    await vol.promises.mkdir(process.cwd(), { recursive: true });

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });
  });

  it('should apply defaults to an empty pnpm-workspace.yaml', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': '',
      },
      process.cwd(),
    );

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toMatchInlineSnapshot(`
      "allowBuilds:
        '@ast-grep/lang-bash': true # Managed by skuba
        '@ast-grep/lang-json': true # Managed by skuba
        '@ast-grep/lang-yaml': true # Managed by skuba
        '@datadog/native-appsec': true # Managed by skuba
        '@datadog/native-iast-taint-tracking': true # Managed by skuba
        '@datadog/native-metrics': true # Managed by skuba
        '@datadog/pprof': true # Managed by skuba
        dd-trace: true # Managed by skuba
        esbuild: true # Managed by skuba
        protobufjs: true # Managed by skuba
        unix-dgram: true # Managed by skuba
        unrs-resolver: true # Managed by skuba
      blockExoticSubdeps: true # Managed by skuba
      minimumReleaseAge: 4320 # Managed by skuba
      minimumReleaseAgeExclude:
        - '@seek/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - eslint-config-seek # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - eslint-plugin-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - pnpm-plugin-skuba # Managed by skuba
        - skuba # Managed by skuba
        - skuba-dive # Managed by skuba
        - tsconfig-seek # Managed by skuba
      pmOnFail: error # Managed by skuba
      publicHoistPattern:
        - '@arethetypeswrong/core' # Managed by skuba
        - '@changesets/cli' # Managed by skuba
        - '@eslint/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - '@types*' # Managed by skuba
        - '@vitest/*' # Managed by skuba
        - esbuild # Managed by skuba
        - eslint # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxfmt # Managed by skuba
        - oxlint # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - oxlint-tsgolint # Managed by skuba
        - publint # Managed by skuba
        - rolldown # Managed by skuba
        - tsconfig-seek # Managed by skuba
        - tsdown # Managed by skuba
        - typescript # Managed by skuba
        - vitest # Managed by skuba
      strictDepBuilds: true # Managed by skuba
      trustPolicy: no-downgrade # Managed by skuba
      trustPolicyExclude:
        - semver@6.3.1 # Managed by skuba
      "
    `);
  });

  it('should be idempotent', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': '',
      },
      process.cwd(),
    );

    const firstResult = await patchPnpmWorkspace('format');
    expect(firstResult).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });
    const result1 = volToJson()['pnpm-workspace.yaml'];

    const secondResult = await patchPnpmWorkspace('format');
    expect(secondResult).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    const result2 = volToJson()['pnpm-workspace.yaml'];

    expect(result1).toBe(result2);
  });

  it('should handle regular comments in pnpm-workspace.yaml', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': `
# This is a comment
allowBuilds:
  some-package: false # Inline comment
  '@ast-grep/lang-json': true # Managed by skuba
  '@ast-grep/lang-yaml': true # Managed by skuba
  # Managed by skuba
# Another comment
publicHoistPattern:
  - some-package # Comment after list item
trustPolicyExclude:
  - some-package@1.0.0 # Comment after list item
  # Comment on empty list item
  # Managed by skuba
  - semver@6.3.1 # Managed by skuba
  # Managed by skuba
`,
      },
      process.cwd(),
    );

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toMatchInlineSnapshot(`
      "# This is a comment
      allowBuilds:
        '@ast-grep/lang-bash': true # Managed by skuba
        '@ast-grep/lang-json': true # Managed by skuba
        '@ast-grep/lang-yaml': true # Managed by skuba
        '@datadog/native-appsec': true # Managed by skuba
        '@datadog/native-iast-taint-tracking': true # Managed by skuba
        '@datadog/native-metrics': true # Managed by skuba
        '@datadog/pprof': true # Managed by skuba
        dd-trace: true # Managed by skuba
        esbuild: true # Managed by skuba
        protobufjs: true # Managed by skuba
        unix-dgram: true # Managed by skuba
        unrs-resolver: true # Managed by skuba
        some-package: false # Inline comment
        # Another comment
      publicHoistPattern:
        - '@arethetypeswrong/core' # Managed by skuba
        - '@changesets/cli' # Managed by skuba
        - '@eslint/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - '@types*' # Managed by skuba
        - '@vitest/*' # Managed by skuba
        - esbuild # Managed by skuba
        - eslint # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxfmt # Managed by skuba
        - oxlint # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - oxlint-tsgolint # Managed by skuba
        - publint # Managed by skuba
        - rolldown # Managed by skuba
        - tsconfig-seek # Managed by skuba
        - tsdown # Managed by skuba
        - typescript # Managed by skuba
        - vitest # Managed by skuba
        - some-package # Comment after list item
      trustPolicyExclude:
        # Comment on empty list item
        - semver@6.3.1 # Managed by skuba
        - some-package@1.0.0 # Comment after list item
      blockExoticSubdeps: true # Managed by skuba
      minimumReleaseAge: 4320 # Managed by skuba
      minimumReleaseAgeExclude:
        - '@seek/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - eslint-config-seek # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - eslint-plugin-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - pnpm-plugin-skuba # Managed by skuba
        - skuba # Managed by skuba
        - skuba-dive # Managed by skuba
        - tsconfig-seek # Managed by skuba
      pmOnFail: error # Managed by skuba
      strictDepBuilds: true # Managed by skuba
      trustPolicy: no-downgrade # Managed by skuba
      "
    `);
  });

  it('should skip saving if the mode is lint', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': '',
      },
      process.cwd(),
    );

    const result = await patchPnpmWorkspace('lint');

    expect(result).toEqual({
      ok: false,
      fixable: true,
      annotations: [
        {
          message:
            'pnpm-workspace.yaml is out of date. Run `pnpm skuba format` to update it.',
          path: 'pnpm-workspace.yaml',
        },
      ],
    });

    // Should not save changes in lint mode
    expect(volToJson()['pnpm-workspace.yaml']).toBe('');
  });

  it('should preserve existing values in pnpm-workspace.yaml', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': `
blockExoticSubdeps: false
publicHoistPattern:
  - some-package
allowBuilds:
  some-package: false
trustPolicyExclude:
  - some-package@1.0.0`,
      },
      process.cwd(),
    );

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toMatchInlineSnapshot(`
      "blockExoticSubdeps: true # Managed by skuba
      publicHoistPattern:
        - '@arethetypeswrong/core' # Managed by skuba
        - '@changesets/cli' # Managed by skuba
        - '@eslint/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - '@types*' # Managed by skuba
        - '@vitest/*' # Managed by skuba
        - esbuild # Managed by skuba
        - eslint # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxfmt # Managed by skuba
        - oxlint # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - oxlint-tsgolint # Managed by skuba
        - publint # Managed by skuba
        - rolldown # Managed by skuba
        - tsconfig-seek # Managed by skuba
        - tsdown # Managed by skuba
        - typescript # Managed by skuba
        - vitest # Managed by skuba
        - some-package
      allowBuilds:
        '@ast-grep/lang-bash': true # Managed by skuba
        '@ast-grep/lang-json': true # Managed by skuba
        '@ast-grep/lang-yaml': true # Managed by skuba
        '@datadog/native-appsec': true # Managed by skuba
        '@datadog/native-iast-taint-tracking': true # Managed by skuba
        '@datadog/native-metrics': true # Managed by skuba
        '@datadog/pprof': true # Managed by skuba
        dd-trace: true # Managed by skuba
        esbuild: true # Managed by skuba
        protobufjs: true # Managed by skuba
        unix-dgram: true # Managed by skuba
        unrs-resolver: true # Managed by skuba
        some-package: false
      trustPolicyExclude:
        - semver@6.3.1 # Managed by skuba
        - some-package@1.0.0
      minimumReleaseAge: 4320 # Managed by skuba
      minimumReleaseAgeExclude:
        - '@seek/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - eslint-config-seek # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - eslint-plugin-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - pnpm-plugin-skuba # Managed by skuba
        - skuba # Managed by skuba
        - skuba-dive # Managed by skuba
        - tsconfig-seek # Managed by skuba
      pmOnFail: error # Managed by skuba
      strictDepBuilds: true # Managed by skuba
      trustPolicy: no-downgrade # Managed by skuba
      "
    `);
  });

  it('should fix flipped boolean values in pnpm-workspace.yaml', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': `
blockExoticSubdeps: false
ignorePatchFailures: true
strictDepBuilds: false
packageManagerStrictVersion: false`,
      },
      process.cwd(),
    );

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toMatchInlineSnapshot(`
      "blockExoticSubdeps: true # Managed by skuba
      ignorePatchFailures: true
      strictDepBuilds: true # Managed by skuba
      packageManagerStrictVersion: false
      allowBuilds:
        '@ast-grep/lang-bash': true # Managed by skuba
        '@ast-grep/lang-json': true # Managed by skuba
        '@ast-grep/lang-yaml': true # Managed by skuba
        '@datadog/native-appsec': true # Managed by skuba
        '@datadog/native-iast-taint-tracking': true # Managed by skuba
        '@datadog/native-metrics': true # Managed by skuba
        '@datadog/pprof': true # Managed by skuba
        dd-trace: true # Managed by skuba
        esbuild: true # Managed by skuba
        protobufjs: true # Managed by skuba
        unix-dgram: true # Managed by skuba
        unrs-resolver: true # Managed by skuba
      minimumReleaseAge: 4320 # Managed by skuba
      minimumReleaseAgeExclude:
        - '@seek/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - eslint-config-seek # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - eslint-plugin-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - pnpm-plugin-skuba # Managed by skuba
        - skuba # Managed by skuba
        - skuba-dive # Managed by skuba
        - tsconfig-seek # Managed by skuba
      pmOnFail: error # Managed by skuba
      publicHoistPattern:
        - '@arethetypeswrong/core' # Managed by skuba
        - '@changesets/cli' # Managed by skuba
        - '@eslint/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - '@types*' # Managed by skuba
        - '@vitest/*' # Managed by skuba
        - esbuild # Managed by skuba
        - eslint # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxfmt # Managed by skuba
        - oxlint # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - oxlint-tsgolint # Managed by skuba
        - publint # Managed by skuba
        - rolldown # Managed by skuba
        - tsconfig-seek # Managed by skuba
        - tsdown # Managed by skuba
        - typescript # Managed by skuba
        - vitest # Managed by skuba
      trustPolicy: no-downgrade # Managed by skuba
      trustPolicyExclude:
        - semver@6.3.1 # Managed by skuba
      "
    `);
  });

  it('should handle missing items in arrays in pnpm-workspace.yaml', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': `
publicHoistPattern:
  - some-package
  - esbuild
  - eslint-config-skuba # Managed by skuba
  - jest
trustPolicyExclude:
  - some-package@1.0.0
  - semver@5.7.2 || 6.3.1
allowBuilds:
  redundant: true # Managed by skuba
`,
      },
      process.cwd(),
    );

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toMatchInlineSnapshot(`
      "publicHoistPattern:
        - '@arethetypeswrong/core' # Managed by skuba
        - '@changesets/cli' # Managed by skuba
        - '@eslint/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - '@types*' # Managed by skuba
        - '@vitest/*' # Managed by skuba
        - esbuild # Managed by skuba
        - eslint # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxfmt # Managed by skuba
        - oxlint # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - oxlint-tsgolint # Managed by skuba
        - publint # Managed by skuba
        - rolldown # Managed by skuba
        - tsconfig-seek # Managed by skuba
        - tsdown # Managed by skuba
        - typescript # Managed by skuba
        - vitest # Managed by skuba
        - some-package
        - jest
      trustPolicyExclude:
        - semver@6.3.1 # Managed by skuba
        - some-package@1.0.0
        - semver@5.7.2 || 6.3.1
      allowBuilds:
        '@ast-grep/lang-bash': true # Managed by skuba
        '@ast-grep/lang-json': true # Managed by skuba
        '@ast-grep/lang-yaml': true # Managed by skuba
        '@datadog/native-appsec': true # Managed by skuba
        '@datadog/native-iast-taint-tracking': true # Managed by skuba
        '@datadog/native-metrics': true # Managed by skuba
        '@datadog/pprof': true # Managed by skuba
        dd-trace: true # Managed by skuba
        esbuild: true # Managed by skuba
        protobufjs: true # Managed by skuba
        unix-dgram: true # Managed by skuba
        unrs-resolver: true # Managed by skuba
      blockExoticSubdeps: true # Managed by skuba
      minimumReleaseAge: 4320 # Managed by skuba
      minimumReleaseAgeExclude:
        - '@seek/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - eslint-config-seek # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - eslint-plugin-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - pnpm-plugin-skuba # Managed by skuba
        - skuba # Managed by skuba
        - skuba-dive # Managed by skuba
        - tsconfig-seek # Managed by skuba
      pmOnFail: error # Managed by skuba
      strictDepBuilds: true # Managed by skuba
      trustPolicy: no-downgrade # Managed by skuba
      "
    `);
  });

  it('should remove skuba-managed items that are no longer in the default config', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': `removedOption: true # Managed by skuba
minimumReleaseAge: 4320 # Managed by skuba
anotherRemovedOption: abcd # Managed by skuba
minimumReleaseAgeExclude:
  - '@seek/*' # Managed by skuba
  - not-managed-anymore # Managed by skuba
andAnotherRemovedOption: 1234 # Managed by skuba
# Managed by skuba
allowBuilds:
  '@ast-grep/lang-json': true # Managed by skuba
  '@ast-grep/lang-yaml': true # Managed by skuba
  not-managed-anymore: true # Managed by skuba
  # Managed by skuba
  not-managed-either: true # Managed by skuba
  some-option: true
  # Managed by skuba
someOtherSection:
  someOtherOption: true # Managed by skuba
somelistSection:
  - some-item # Managed by skuba`,
      },
      process.cwd(),
    );

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toMatchInlineSnapshot(`
      "minimumReleaseAge: 4320 # Managed by skuba
      minimumReleaseAgeExclude:
        - '@seek/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - eslint-config-seek # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - eslint-plugin-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - pnpm-plugin-skuba # Managed by skuba
        - skuba # Managed by skuba
        - skuba-dive # Managed by skuba
        - tsconfig-seek # Managed by skuba
      allowBuilds:
        '@ast-grep/lang-bash': true # Managed by skuba
        '@ast-grep/lang-json': true # Managed by skuba
        '@ast-grep/lang-yaml': true # Managed by skuba
        '@datadog/native-appsec': true # Managed by skuba
        '@datadog/native-iast-taint-tracking': true # Managed by skuba
        '@datadog/native-metrics': true # Managed by skuba
        '@datadog/pprof': true # Managed by skuba
        dd-trace: true # Managed by skuba
        esbuild: true # Managed by skuba
        protobufjs: true # Managed by skuba
        unix-dgram: true # Managed by skuba
        unrs-resolver: true # Managed by skuba
        some-option: true
      blockExoticSubdeps: true # Managed by skuba
      pmOnFail: error # Managed by skuba
      publicHoistPattern:
        - '@arethetypeswrong/core' # Managed by skuba
        - '@changesets/cli' # Managed by skuba
        - '@eslint/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - '@types*' # Managed by skuba
        - '@vitest/*' # Managed by skuba
        - esbuild # Managed by skuba
        - eslint # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxfmt # Managed by skuba
        - oxlint # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - oxlint-tsgolint # Managed by skuba
        - publint # Managed by skuba
        - rolldown # Managed by skuba
        - tsconfig-seek # Managed by skuba
        - tsdown # Managed by skuba
        - typescript # Managed by skuba
        - vitest # Managed by skuba
      strictDepBuilds: true # Managed by skuba
      trustPolicy: no-downgrade # Managed by skuba
      trustPolicyExclude:
        - semver@6.3.1 # Managed by skuba
      "
    `);
  });

  it('should preserve top-level order, user comments and quoting while sorting managed items first', async () => {
    const source = `packages:
  - .
  - packages/*

blockExoticSubdeps: true # Managed by skuba
overrides:
  foo: 1.0.0
publicHoistPattern:
  # Comment above user-package
  - "user-package"
  # Comment above esbuild
  - "esbuild"
  - '@types*' # Managed by skuba
allowBuilds:
  # Comment above user build
  user-build: true
  esbuild: false

# Comment above trustPolicy
trustPolicy: off
`;

    vol.fromJSON({ 'pnpm-workspace.yaml': source }, process.cwd());

    await expect(patchPnpmWorkspace('format')).resolves.toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    const result = volToJson()['pnpm-workspace.yaml'];

    expect(result).toMatchInlineSnapshot(`
      "packages:
        - .
        - packages/*

      blockExoticSubdeps: true # Managed by skuba
      overrides:
        foo: 1.0.0
      publicHoistPattern:
        - '@arethetypeswrong/core' # Managed by skuba
        - '@changesets/cli' # Managed by skuba
        - '@eslint/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - '@types*' # Managed by skuba
        - '@vitest/*' # Managed by skuba
        # Comment above esbuild
        - "esbuild" # Managed by skuba
        - eslint # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxfmt # Managed by skuba
        - oxlint # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - oxlint-tsgolint # Managed by skuba
        - publint # Managed by skuba
        - rolldown # Managed by skuba
        - tsconfig-seek # Managed by skuba
        - tsdown # Managed by skuba
        - typescript # Managed by skuba
        - vitest # Managed by skuba
        # Comment above user-package
        - "user-package"
      allowBuilds:
        '@ast-grep/lang-bash': true # Managed by skuba
        '@ast-grep/lang-json': true # Managed by skuba
        '@ast-grep/lang-yaml': true # Managed by skuba
        '@datadog/native-appsec': true # Managed by skuba
        '@datadog/native-iast-taint-tracking': true # Managed by skuba
        '@datadog/native-metrics': true # Managed by skuba
        '@datadog/pprof': true # Managed by skuba
        dd-trace: true # Managed by skuba
        esbuild: true # Managed by skuba
        protobufjs: true # Managed by skuba
        unix-dgram: true # Managed by skuba
        unrs-resolver: true # Managed by skuba
        # Comment above user build
        user-build: true

      # Comment above trustPolicy
      trustPolicy: no-downgrade # Managed by skuba
      minimumReleaseAge: 4320 # Managed by skuba
      minimumReleaseAgeExclude:
        - '@seek/*' # Managed by skuba
        - '@skuba-lib/*' # Managed by skuba
        - eslint-config-seek # Managed by skuba
        - eslint-config-skuba # Managed by skuba
        - eslint-plugin-skuba # Managed by skuba
        - oxc-config-seek # Managed by skuba
        - oxlint-config-skuba # Managed by skuba
        - pnpm-plugin-skuba # Managed by skuba
        - skuba # Managed by skuba
        - skuba-dive # Managed by skuba
        - tsconfig-seek # Managed by skuba
      pmOnFail: error # Managed by skuba
      strictDepBuilds: true # Managed by skuba
      trustPolicyExclude:
        - semver@6.3.1 # Managed by skuba
      "
    `);

    await patchPnpmWorkspace('format');

    expect(volToJson()['pnpm-workspace.yaml']).toBe(result);
    expect(createExec).not.toHaveBeenCalled();
  });

  it('should run pnpm install when overrides change', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': `overrides:
  foo: 1.0.0
  stale: 1.0.0 # Managed by skuba
`,
      },
      process.cwd(),
    );

    await patchPnpmWorkspace('format');

    expect(volToJson()['pnpm-workspace.yaml']).toContain(
      'overrides:\n  foo: 1.0.0\n',
    );
    expect(volToJson()['pnpm-workspace.yaml']).not.toContain('stale');
    expect(createExec).toHaveBeenCalledTimes(1);
  });

  it.each(['\n', '# Just a comment\n', '---\n'])(
    'should apply defaults to a pnpm-workspace.yaml with no content: %j',
    async (source) => {
      vol.fromJSON({ 'pnpm-workspace.yaml': source }, process.cwd());

      await expect(patchPnpmWorkspace('format')).resolves.toEqual({
        ok: true,
        fixable: false,
        annotations: [],
      });

      expect(volToJson()['pnpm-workspace.yaml']).toContain(
        'blockExoticSubdeps: true # Managed by skuba\n',
      );
    },
  );

  it('should report a non-mapping pnpm-workspace.yaml without modifying the file', async () => {
    vol.fromJSON({ 'pnpm-workspace.yaml': '- a\n' }, process.cwd());

    await expect(tryPatchPnpmWorkspace('format')).resolves.toEqual({
      ok: false,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toBe('- a\n');
  });

  it('should report invalid YAML without modifying the file', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': 'publicHoistPattern: [unclosed\n',
      },
      process.cwd(),
    );

    await expect(tryPatchPnpmWorkspace('format')).resolves.toEqual({
      ok: false,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toBe(
      'publicHoistPattern: [unclosed\n',
    );
  });

  it('should apply pnpm v10 defaults to a project pinned to pnpm v10', async () => {
    detectPnpmMajorVersionMock.mockResolvedValue(10);

    vol.fromJSON({ 'pnpm-workspace.yaml': '' }, process.cwd());

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    const workspace = volToJson()['pnpm-workspace.yaml'];

    expect(workspace).toContain(
      'ignorePatchFailures: false # Managed by skuba',
    );
    expect(workspace).toContain(
      'packageManagerStrictVersion: true # Managed by skuba',
    );
    expect(workspace).toContain('strictDepBuilds: false # Managed by skuba');
    expect(workspace).toContain('trustPolicy: off # Managed by skuba');
    expect(workspace).not.toContain('pmOnFail');
  });

  it('should migrate a pnpm v10 workspace to the v11 defaults', async () => {
    vol.fromJSON(
      {
        'pnpm-workspace.yaml': `ignorePatchFailures: false # Managed by skuba
packageManagerStrictVersion: true # Managed by skuba
strictDepBuilds: false # Managed by skuba
trustPolicy: off # Managed by skuba`,
      },
      process.cwd(),
    );

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    const workspace = volToJson()['pnpm-workspace.yaml'];

    expect(workspace).toContain('pmOnFail: error # Managed by skuba');
    expect(workspace).toContain('strictDepBuilds: true # Managed by skuba');
    expect(workspace).toContain('trustPolicy: no-downgrade # Managed by skuba');
    expect(workspace).not.toContain('ignorePatchFailures');
    expect(workspace).not.toContain('packageManagerStrictVersion');
  });

  it('should skip if the project does not pin a supported pnpm version', async () => {
    detectPnpmMajorVersionMock.mockResolvedValue(undefined);

    vol.fromJSON({ 'pnpm-workspace.yaml': '' }, process.cwd());

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toBe('');
  });

  it('should skip if the project pins an unsupported pnpm major', async () => {
    detectPnpmMajorVersionMock.mockResolvedValue(9);

    vol.fromJSON({ 'pnpm-workspace.yaml': '' }, process.cwd());

    const result = await patchPnpmWorkspace('format');

    expect(result).toEqual({
      ok: true,
      fixable: false,
      annotations: [],
    });

    expect(volToJson()['pnpm-workspace.yaml']).toBe('');
  });
});
