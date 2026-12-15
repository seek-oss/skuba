---
'skuba': major
---

lint: Replace `skuba release` with `semantic-release`

`skuba format` now replaces `skuba release` in `package.json` scripts with `semantic-release --success false` and adds `semantic-release` as a dev dependency, pinned to the latest 25.x version that satisfies your pnpm `minimumReleaseAge`:

```diff
- "release": "pnpm --silent build && skuba release"
+ "release": "pnpm --silent build && semantic-release --success false"
```

Arguments after `skuba release` are now passed to semantic-release, where `skuba release` used to ignore them.
