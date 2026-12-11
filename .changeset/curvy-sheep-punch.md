---
'skuba': major
---

release: Remove `skuba release`

skuba now recommends [changesets](https://github.com/changesets/changesets) for publishing packages. To move to changesets, see the [`oss-npm-package`](https://github.com/seek-oss/skuba/tree/main/template/oss-npm-package) template.

Existing `skuba release` usage is automatically migrated to `semantic-release` by `skuba format`.
