---
'skuba': major
---

release: Remove `skuba release`

skuba now recommends [changesets](https://github.com/changesets/changesets) for publishing packages. `skuba format` replaces `skuba release` in `package.json` scripts with `semantic-release --success false` and adds `semantic-release` as a dev dependency. Arguments after `skuba release` are now passed to semantic-release, where `skuba release` used to ignore them. To move to changesets instead, see the [`oss-npm-package`](https://github.com/seek-oss/skuba/tree/main/template/oss-npm-package) template.
