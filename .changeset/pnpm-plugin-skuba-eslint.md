---
'pnpm-plugin-skuba': major
---

lint: Stop hoisting `eslint`, `@eslint/*` and `eslint-config-skuba`

skuba now lints with Oxlint and no longer installs these packages.

If your project still runs ESLint directly, declare `eslint` and any other packages that your ESLint config imports in your `package.json`, or add them to `publicHoistPattern` in your `pnpm-workspace.yaml`.
