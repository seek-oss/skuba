# pnpm-plugin-skuba

## 5.0.0

### Major Changes

- **deps:** Require Node.js 24.11.0+ ([#2687](https://github.com/seek-oss/skuba/pull/2687) [`817699f`](https://github.com/seek-oss/skuba/commit/817699f667074d95622d44cdde8ef141b31a8b2f))

### Patch Changes

- **lint:** Remove `semver@6.3.1` from `pnpm-workspace.yaml` `trustPolicyExclude` list ([#2724](https://github.com/seek-oss/skuba/pull/2724) [`6329ebc`](https://github.com/seek-oss/skuba/commit/6329ebcd8c2f573a419aa152bfe04bd88ccc5aad))

  This legacy package version is no longer a transitive dependency of skuba.

## 4.0.1

### Patch Changes

- Add support for pnpm 12 ([#2646](https://github.com/seek-oss/skuba/pull/2646) [`11061c0`](https://github.com/seek-oss/skuba/commit/11061c0054e766e38491fa76543b03f1904331d1))

## 4.0.0

### Major Changes

- Require pnpm 11 ([#2388](https://github.com/seek-oss/skuba/pull/2388) [`acf31c2`](https://github.com/seek-oss/skuba/commit/acf31c299439dea623e7406cbbe6e4b486ba1723))

  The plugin now enforces stricter security controls and adopts pnpm 11 configuration:

  - The config is split into `pnpmfile.v10.mjs` and `pnpmfile.v11.mjs`, exposed as a `defaultConfigs` map keyed by pnpm major version; `pnpmfile.mjs` remains the package entry point and targets pnpm 11
  - `strictDepBuilds` is now enforced under pnpm 11
  - `trustPolicy` is now enforced as `no-downgrade` under pnpm 11
  - `pmOnFail: error` replaces `packageManagerStrictVersion` under pnpm 11
  - `ignorePatchFailures: false` is removed as it is now the default

### Minor Changes

- **lint:** Hoist `oxfmt` and `oxc-config-seek` ([#2557](https://github.com/seek-oss/skuba/pull/2557) [`438204c`](https://github.com/seek-oss/skuba/commit/438204c41e65c7390032f3dfc556e9256dad8cdc))

  These packages are now publicly hoisted so editors and other tools can resolve them without installing them as direct dependencies.

  `prettier` is no longer hoisted now that skuba formats with Oxfmt.

## 3.1.0

### Minor Changes

- Allow @ast-grep/lang-bash build ([#2465](https://github.com/seek-oss/skuba/pull/2465))

- **lint:** Hoist `@skuba-lib/*` and `@changesets/cli` ([#2441](https://github.com/seek-oss/skuba/pull/2441))

  This allows you to use both `@changesets/cli` and [`@skuba-lib/changesets-changelog`](https://github.com/seek-oss/skuba/tree/main/packages/changesets-changelog) in your project without having to install them as direct dependencies.

  `package.json`:

  ```diff
    {
      "devDependencies": {
  -     "@changesets/cli": "2.31.0",
  -     "@changesets/get-github-info": "0.8.0",
  -     "@skuba-lib/changesets-changelog": "1.0.1",
        "skuba": "16.2.0"
      }
    }
  ```

  `@skuba-lib/changesets-changelog` is a direct replacement for `@changesets/get-github-info` and provides a more opinionated changelog generator that is suitable for skuba-managed projects.

  `.changeset/config.json`:

  ```diff
    {
      "changelog": [
  -     "@changesets/get-github-info",
  +     "@skuba-lib/changesets-changelog",
        { "repo": "SEEK-Jobs/my-repo" }
      ]
    }
  ```

- **lint:** Remove `@arethetypeswrong/core@0.18.2>fflate` pnpm override ([#2447](https://github.com/seek-oss/skuba/pull/2447))

## 3.0.1

### Patch Changes

- **lint:** Add managed pnpm override for `fflate` in `@arethetypeswrong/core` ([#2435](https://github.com/seek-oss/skuba/pull/2435))

  This should resolve any `Cannot read properties of undefined (reading 'filename')` issue running `skuba build-package`

## 3.0.0

### Major Changes

- **lint:** Replace hoisted Jest dependencies with Vitest ([#2124](https://github.com/seek-oss/skuba/pull/2124))

### Patch Changes

- **lint:** Remove `semver@5.7.2` from `pnpm-workspace.yaml` `trustPolicyExclude` list ([#2300](https://github.com/seek-oss/skuba/pull/2300))

  This legacy package version is no longer a transitive dependency of skuba.

## 2.1.1

### Patch Changes

- **lint:** Disable `trustPolicy` and `strictDepBuilds` ([#2276](https://github.com/seek-oss/skuba/pull/2276))

  Due to issues with how `pnpm` parses the `trustPolicy` and `strictDepBuilds` options, we are disabling them temporarily

  These will be re-enabled in a future release once the underlying issues have been resolved.

- **lint:** Add [rolldown](https://rolldown.rs/) to `publicHoistPattern` ([#2275](https://github.com/seek-oss/skuba/pull/2275))

## 2.1.0

### Minor Changes

- Allow @ast-grep/lang-yaml build ([#2265](https://github.com/seek-oss/skuba/pull/2265))

## 2.0.0

### Major Changes

- Release stable version ([#2188](https://github.com/seek-oss/skuba/pull/2188))
