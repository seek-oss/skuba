---
'pnpm-plugin-skuba': minor
---

lint: Hoist `oxlint`, `oxlint-config-skuba` and `oxlint-tsgolint`

These packages are now publicly hoisted so editors and other tools can resolve them without installing them as direct dependencies.

`oxlint-config-skuba` is also excluded from `minimumReleaseAge` alongside skuba's other packages.
