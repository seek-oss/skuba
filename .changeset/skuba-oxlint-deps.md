---
'skuba': minor
---

deps: oxc-config-seek 2.x, oxlint, oxlint-config-skuba, oxlint-tsgolint

`skuba format` and `skuba lint` now manage `oxlint`, `oxlint-config-skuba` and `oxlint-tsgolint` entries in `pnpm-workspace.yaml` under `publicHoistPattern`, and `oxlint-config-skuba` under `minimumReleaseAgeExclude`.
