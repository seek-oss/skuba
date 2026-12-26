---
parent: Deep dives
---

# Oxlint

---

[Oxlint] is the linter used by **skuba**.
It replaces ESLint and runs TypeScript type-aware rules through [`oxlint-tsgolint`].

**skuba** ships [oxlint-config-skuba],
which extends SEEK's shared [oxc-config-seek] preset with stricter rules around unsafe type usage.

---

## TypeScript configuration

Type-aware rules run on the native TypeScript compiler,
which rejects options that TypeScript 6 only deprecates.
Remove `baseUrl` from your `tsconfig.json`,
even if `tsc` accepts it with `ignoreDeprecations`;
otherwise `skuba lint` fails with `Option 'baseUrl' has been removed`.
Use [subpath imports] in place of path aliases that rely on it.

---

## Extend configuration

Please contribute to the [oxc-config-seek] preset if you feel something is missing!
It may be worthwhile starting with a discussion in [#typescriptification] to garner feedback.

If you wish to enforce additional rules within a given codebase or team,
you can extend your `oxlint.config.ts`:

```typescript
import { defineConfig } from 'oxlint';
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
  ignorePatterns,
  overrides: [
    {
      files: ['**/*'],
      rules: {
        // Your custom rules here
      },
    },
  ],
});
```

Oxlint does not inherit `ignorePatterns` through `extends`,
so keep `ignorePatterns` from `oxlint-config-skuba` in your root config to skip build output such as `lib/` and `dist/`.
Spread it to add your own patterns: `ignorePatterns: [...ignorePatterns, 'generated/']`.

Add rule changes under `overrides` rather than top-level `rules`.
The shared config sets many rules in file-specific overrides,
and Oxlint applies overrides from an extended config ahead of the extending config's top-level `rules`.
A top-level change to one of those rules would be silently ignored.

Let's check that our new rule has taken effect.
Add `'max-depth': ['error', 2]` to your rules, then craft some nonsense in a source file:

```typescript
export const evilFn = () => {
  if (NaN) {
    if (NaN) {
      if (NaN) {
      }
    }
  }
};
```

Run `skuba lint` and you should see an error for the innermost `if` block.

---

## Disable a rule

Oxlint understands both `oxlint-disable` and `eslint-disable` comments.
Rules provided natively by Oxlint can be referred to by their ESLint names, such as `@typescript-eslint/no-explicit-any`.

A small number of ESLint core rules are provided by a JS plugin under the `eslint-js/` prefix,
such as `eslint-js/no-restricted-syntax`:

```typescript
// oxlint-disable-next-line eslint-js/no-restricted-syntax
get value() {
  return this.#value;
}
```

`skuba lint` reports disable comments that no longer suppress anything.
Oxlint cannot fix these automatically, so `skuba format` leaves them for you to remove.

---

## Migrate from ESLint

`skuba format` migrates an existing `eslint.config.js` to `oxlint.config.ts` as part of its upgrade patches.
It translates your customisations relative to `eslint-config-skuba`,
renames rules in disable comments that Oxlint knows by a different name,
and warns about rules that Oxlint does not support.

**skuba** no longer depends on ESLint.
To read a custom config, the migration installs ESLint, `eslint-config-skuba`, `@oxlint/migrate` and `jiti` with `pnpm dlx`,
applying the release age and trust policy settings from `pnpm-plugin-skuba`.
A config that only re-exports `eslint-config-skuba` is migrated without this step.

If the migration fails, your ESLint config is left in place.
Resolve the error that it logs, then run `skuba format --force-apply-all-patches` to try again.

ESLint configs that do not use `eslint-config-skuba` are also left in place,
along with the disable comments in those packages.

Some rules are not available in Oxlint and are dropped:

- `skuba/no-sync-in-promise-iterable` from [eslint-plugin-skuba], as Oxlint JS plugins cannot access TypeScript type information
- YAML linting through `eslint-plugin-yml`
- `@typescript-eslint/naming-convention`, `@typescript-eslint/prefer-optional-chain` and `import-x/no-unresolved` for JavaScript

---

## Avoid `any` and `object`

Our Oxlint rules flag [unsound type] usage that may cause unexpected runtime behaviour or crashes.

Consider the following alternatives:

1. Use `unknown` for a value whose type is truly unknown. This is a type-safe alternative to `any` that the TypeScript ecosystem is moving towards.

   ```diff
   - const data = JSON.parse(str);
   + const data = JSON.parse(str) as unknown;
   ```

1. Prove the value has a specific type using a [type guard] or runtime validation library.

   ```diff
   - const safeData = inputData as any;
   + const safeData = RuntimeValidator.check(inputData);
   ```

1. Use `Record<PropertyKey, unknown>` to indicate an object with unknown properties.

   ```diff
   - const isObject = (data: unknown): data is object => { ... };
   + const isObject = (data: unknown): data is Record<PropertyKey, unknown> => { ... };
   ```

1. Disable the specific rule for the problematic line.

   ```typescript
   // oxlint-disable-next-line typescript/no-unsafe-assignment
   const takeAnyBody = ctx.request.body;
   ```

[#typescriptification]: https://slack.com/app_redirect?channel=CDCPCEPV3
[`oxlint-tsgolint`]: https://oxc.rs/docs/guide/usage/linter/type-aware.html
[eslint-plugin-skuba]: ../eslint-plugin/index.md
[oxc-config-seek]: https://github.com/seek-oss/oxc-config-seek
[oxlint-config-skuba]: https://github.com/seek-oss/skuba/tree/main/packages/oxlint-config-skuba
[oxlint]: https://oxc.rs/docs/guide/usage/linter.html
[subpath imports]: ./esm.md
[type guard]: https://www.typescriptlang.org/docs/handbook/advanced-types.html#user-defined-type-guards
[unsound type]: https://effectivetypescript.com/2021/05/06/unsoundness/#any
