---
'skuba': major
---

release: Remove `skuba release`

skuba now recommends [changesets](https://github.com/changesets/changesets) for publishing packages. To move to changesets, see the [`private-npm-package`](https://github.com/SEEK-Jobs/skuba-templates/tree/main/templates/private-npm-package) template.

Existing `skuba release` usage is automatically migrated to `semantic-release` by `skuba format`.
