---
'skuba': major
---

pkg: Remove Yarn support

**skuba** now manages pnpm projects exclusively. Package manager detection, the Yarn output filters, and Yarn-specific lockfile handling have been removed, and all internal commands run against pnpm.

Projects still using Yarn 1.x should migrate to pnpm before upgrading. See [Migrating from Yarn 1.x to pnpm](https://seek-oss.github.io/skuba/docs/deep-dives/pnpm.html#migrating-from-yarn-1x-to-pnpm).

`skuba lint`, `skuba format`, `skuba migrate` and the pre-test upgrade in `skuba test` now fail with this guidance when they find a `yarn.lock`, rather than running pnpm against a Yarn project. `skuba init` likewise rejects templates that set `packageManager` to anything other than `pnpm`.
