---
has_children: true
nav_order: 5
---

# ESLint plugin

---

> **skuba** now lints with [Oxlint](../deep-dives/oxlint.md) and no longer bundles `eslint-plugin-skuba`.
> Its rules rely on TypeScript type information, which Oxlint JS plugins cannot access yet,
> so they are not enforced by `skuba lint`.
> The plugin remains available for projects that still run ESLint.

`eslint-plugin-skuba` can be configured in an ESLint config:

```console
pnpm install --dev eslint-plugin-skuba
```

```typescript
const skuba = require('eslint-plugin-skuba');

module.exports = [
  ...skuba.configs.recommended.map((config) => ({
    ...config,
    files: [`**/*.{cts,mts,ts,tsx}`],
  })),
];
```
