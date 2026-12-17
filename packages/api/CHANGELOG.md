# @skuba-lib/api

## 4.0.0

### Major Changes

- **deps:** Require Node.js 24.11.0+ ([#2687](https://github.com/seek-oss/skuba/pull/2687) [`817699f`](https://github.com/seek-oss/skuba/commit/817699f667074d95622d44cdde8ef141b31a8b2f))

## 3.1.0

### Minor Changes

- **Buildkite.getJobUrl:** Add a helper for the current job URL ([#2680](https://github.com/seek-oss/skuba/pull/2680) [`63057f2`](https://github.com/seek-oss/skuba/commit/63057f20ca6ecdba77cc7deaa20a68776e2be05e))

- **api:** Add `Rolldown.build` ([#2668](https://github.com/seek-oss/skuba/pull/2668) [`8122f4b`](https://github.com/seek-oss/skuba/commit/8122f4bbe689d912d3eed45da5b7e3d570ea3986))

  This builds and writes one or more rolldown configs, as exported from a `rolldown.config.ts`. It accepts what `defineConfig` returns, including configs with multiple outputs.

  ```typescript
  import { Rolldown } from 'skuba';

  import worker1 from '../rolldown.worker1.config.js';
  import worker2 from '../rolldown.worker2.config.js';

  beforeAll(() => Rolldown.build([worker1, worker2]));
  ```

  Pass `cwd` to resolve relative paths in your configs from somewhere other than `process.cwd()`:

  ```typescript
  Rolldown.build(config, { cwd: path.join(import.meta.dirname, '..') });
  ```

- **GitHub.createCheckRun:** Support `detailsUrl` parameter ([#2655](https://github.com/seek-oss/skuba/pull/2655) [`5428f79`](https://github.com/seek-oss/skuba/commit/5428f797079c0eb10dbd85634a968362494cc050))

- **Git.getOwnerAndRepo:** Handle GitHub HTTPS remotes without a `.git` suffix ([#2667](https://github.com/seek-oss/skuba/pull/2667) [`886f485`](https://github.com/seek-oss/skuba/commit/886f485066477e3555e595690dc062b76adfcbb6))

- **GitHub:** Add `getFileUrl` and `getFileUrlFromEnvironment` ([#2667](https://github.com/seek-oss/skuba/pull/2667) [`886f485`](https://github.com/seek-oss/skuba/commit/886f485066477e3555e595690dc062b76adfcbb6))

- **GitHub:** Accept `pullRequestNumber: null` in `getFileUrlFromEnvironment` to return a blob URL at the commit ([#2679](https://github.com/seek-oss/skuba/pull/2679) [`c854730`](https://github.com/seek-oss/skuba/commit/c854730458713fb73123721215768032f3d7dad3))

- **Git:** Add `getOwnerAndRepoFromUrl` ([#2667](https://github.com/seek-oss/skuba/pull/2667) [`886f485`](https://github.com/seek-oss/skuba/commit/886f485066477e3555e595690dc062b76adfcbb6))

- **api:** Emit a stub `Rolldown.lambdaAsset` under Vitest ([#2668](https://github.com/seek-oss/skuba/pull/2668) [`8122f4b`](https://github.com/seek-oss/skuba/commit/8122f4bbe689d912d3eed45da5b7e3d570ea3986))

  When `VITEST` is `true`, the plugin replaces each entry module with a placeholder handler that throws if invoked, and skips installing `nodeModules` and copying `assets`. This lets CDK stack tests build your rolldown config and synthesise `Code.fromAsset` without first building the real bundles.

  ```typescript
  // infra/appStack.test.ts
  import { Rolldown } from 'skuba';

  import config from '../rolldown.config.js';

  beforeAll(() => Rolldown.build(config));
  ```

## 3.0.1

### Patch Changes

- **deps:** execa ^10.0.0 ([#2529](https://github.com/seek-oss/skuba/pull/2529) [`41bf484`](https://github.com/seek-oss/skuba/commit/41bf484caf7c722bd0b220c3b9c46a732c5c939b))

## 3.0.0

### Major Changes

- Remove `moduleResolution` `node10`/`node` compatibility layer ([#2600](https://github.com/seek-oss/skuba/pull/2600) [`eebe4b4`](https://github.com/seek-oss/skuba/commit/eebe4b4250a0aae8812960362a99e7cfc48536ea))

  Subpath imports require `moduleResolution` `node16`, `nodenext`, or `bundler`

### Patch Changes

- **Git.commitAllChanges:** Fix change filtering when `dir` is a subdirectory of the Git root ([#2547](https://github.com/seek-oss/skuba/pull/2547) [`dc61c18`](https://github.com/seek-oss/skuba/commit/dc61c18eddf7efd58dc47c557ddf181296cf69ca))

  The working-directory filter compared a Git-root-relative file path against a
  `dir` resolved from the current working directory, so running against a
  subdirectory of the repository could skip every change and produce an empty
  commit. Both paths are now resolved to absolute before comparison.

- **deps:** Drop direct dependencies on `concurrently` and `npm-run-path` ([#2602](https://github.com/seek-oss/skuba/pull/2602) [`c490d44`](https://github.com/seek-oss/skuba/commit/c490d443166a107cc80a88ae8538327add910283))

- **api:** `Cdk.normaliseTemplate` now normalises `CurrentVersion` asset hashes for any construct id, not just `worker`. Previously, Lambda version logical IDs like `notifierCurrentVersion...` were left with volatile hashes, causing cross-platform snapshot churn. ([#2554](https://github.com/seek-oss/skuba/pull/2554) [`28704fb`](https://github.com/seek-oss/skuba/commit/28704fbfb002eb4d67fb1bb9d3fc5e20279b2cd1))

- **deps:** @octokit/types ^17.0.0 ([#2548](https://github.com/seek-oss/skuba/pull/2548) [`222af24`](https://github.com/seek-oss/skuba/commit/222af245efc4e843e5297c088122464bd10b4609))

- **deps:** @octokit/types ^18.0.0 ([#2579](https://github.com/seek-oss/skuba/pull/2579) [`dd96c23`](https://github.com/seek-oss/skuba/commit/dd96c234af4f1da44d8c10a7a10bb94e57cb352c))

## 2.3.0

### Minor Changes

- **Git.getChangedFiles:** Support `src` and `dst` parameters for diffing ([#2490](https://github.com/seek-oss/skuba/pull/2490))

  See the [documentation](https://seek-oss.github.io/skuba/docs/development-api/git.html#getchangedfiles) for more information.

## 2.2.0

### Minor Changes

- **api:** Add `Cdk.normaliseTemplate` ([#2418](https://github.com/seek-oss/skuba/pull/2418))

  This function produces stable snapshots of CDK stack templates by stripping volatile, environment-specific values. This is particularly useful when testing to avoid snapshot churn on inconsequential differences in the generated templates.

### Patch Changes

- **deps:** concurrently ^10.0.0 ([#2446](https://github.com/seek-oss/skuba/pull/2446))

## 2.1.2

### Patch Changes

- **deps:** Remove inlined dependencies ([#2411](https://github.com/seek-oss/skuba/pull/2411))

## 2.1.1

### Patch Changes

- **deps:** isomorphic-git 1.37.6 ([#2395](https://github.com/seek-oss/skuba/pull/2395))

## 2.1.0

### Minor Changes

- Migrate to ESM ([#2124](https://github.com/seek-oss/skuba/pull/2124))

  This package is still being published as a dual ESM/CJS package, but the source code is now ESM.

## 2.0.2

### Patch Changes

- Fix `moduleResolution` `node` types ([#2233](https://github.com/seek-oss/skuba/pull/2233))

## 2.0.1

### Patch Changes

- **deps:** zod ^4.3.5 ([#2218](https://github.com/seek-oss/skuba/pull/2218))

  This resolves errors such as "ID X already exists in the registry" caused by multiple Zod versions.

  If your package declares a dependency on Zod, ensure you use unpinned versioning (e.g. `"zod": "^4.3.5"` instead of `"zod": "4.3.5"`) to avoid installing multiple versions.

## 2.0.0

### Major Changes

- **deps:** Require Node.js 22.14.0+ ([#2165](https://github.com/seek-oss/skuba/pull/2165))

## 1.0.1

### Patch Changes

- **types:** Fix `Node16` module resolution compatibility ([#2086](https://github.com/seek-oss/skuba/pull/2086))

## 1.0.0

### Major Changes

- **api:** Publish standalone `@skuba-lib/api` package ([#2072](https://github.com/seek-oss/skuba/pull/2072))

  Our [development API](https://seek-oss.github.io/skuba/docs/development-api/) is now available in a standalone package. Its namespaces are available through the root `@skuba-lib/api` import, or individual submodule imports such as `@skuba-lib/api/buildkite`.

  The `@skuba-lib/api` package may be useful for projects that include:
  - A dev tool/package that makes use of the development API. The package can now replace the larger `skuba` toolkit with `@skuba-lib/api` in `dependencies`.
  - A back-end application that makes use of the development API but has its own tooling to build and test code. The application can now replace the larger `skuba` toolkit with `@skuba-lib/api` in `devDependencies` .

  The `skuba` package retains its re-exports of these API namespaces for convenience.
