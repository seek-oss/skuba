---
'skuba': major
---

lint, format: Replace ESLint with Oxlint

`skuba lint` and `skuba format` now run [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) with [oxlint-config-skuba](https://github.com/seek-oss/skuba/tree/main/packages/oxlint-config-skuba), which builds on [oxc-config-seek](https://github.com/seek-oss/oxc-config-seek). Type-aware rules run through `oxlint-tsgolint`.

`skuba format` migrates each `eslint.config.js` built on `eslint-config-skuba` to an `oxlint.config.ts`; other ESLint configs are left in place with a warning. Customisations relative to `eslint-config-skuba` are carried over as overrides, and rules that Oxlint does not support are listed in a warning. Each `oxlint.config.ts` sets `ignorePatterns` from `oxlint-config-skuba`, as Oxlint does not inherit them through `extends`. It also renames rules in `eslint-disable` comments that Oxlint knows by a different name, removes `eslint-config-skuba` and `eslint-plugin-skuba` from your dependencies, and replaces the ESLint VS Code recommendation with Oxc.

`baseUrl` is removed from `tsconfig.json` files, as Oxlint's type-aware rules do not support it.

Some rules are no longer enforced:

- `skuba/no-sync-in-promise-iterable`, as Oxlint JS plugins cannot access TypeScript type information
- YAML linting through `eslint-plugin-yml`
- `@typescript-eslint/naming-convention`, `@typescript-eslint/prefer-optional-chain` and `import-x/no-unresolved` for JavaScript

skuba no longer depends on ESLint or `eslint-config-skuba`, and no longer hoists `eslint`, `@eslint/*` or `eslint-config-skuba`. To read a custom ESLint config, the migration installs ESLint, `eslint-config-skuba`, `@oxlint/migrate` and `jiti` with `pnpm dlx`, applying the release age and trust policy settings from `pnpm-plugin-skuba`.

The `skuba/config/eslint.js` export has been removed.
