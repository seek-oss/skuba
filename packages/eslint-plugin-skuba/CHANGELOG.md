# eslint-plugin-skuba

## 4.0.0

### Major Changes

- **deps:** Require Node.js 24.11.0+ ([#2687](https://github.com/seek-oss/skuba/pull/2687) [`817699f`](https://github.com/seek-oss/skuba/commit/817699f667074d95622d44cdde8ef141b31a8b2f))

## 3.1.0

### Minor Changes

- **deps:** Update `eslint` peer dependency to ^9.22.0 from >=9.22.0 ([#2540](https://github.com/seek-oss/skuba/pull/2540))

  This resolves a compatibility issue with version 10 of `eslint`.

## 3.0.0

### Major Changes

- **deps:** Bump typescript-eslint peer dep requirement to 8.59.2 ([#2309](https://github.com/seek-oss/skuba/pull/2309))

## 2.1.0

### Minor Changes

- Migrate to ESM ([#2124](https://github.com/seek-oss/skuba/pull/2124))

  This package is still being published as a dual ESM/CJS package, but the source code is now ESM.

## 2.0.1

### Patch Changes

- **build:** Export type declarations ([#2194](https://github.com/seek-oss/skuba/pull/2194))

## 2.0.0

### Major Changes

- **deps:** Update eslint peer dependency requirement to ^9.22.0 ([#2179](https://github.com/seek-oss/skuba/pull/2179))

- **deps:** Require Node.js 22.14.0+ ([#2165](https://github.com/seek-oss/skuba/pull/2165))

### Patch Changes

- **deps:** Add missing dependency on `@typescript-eslint/utils` ([#2171](https://github.com/seek-oss/skuba/pull/2171))

## 1.0.3

### Patch Changes

- **skuba/no-sync-in-promise-iterable:** Check curried functions ([#2127](https://github.com/seek-oss/skuba/pull/2127))

- **skuba/no-sync-in-promise-iterable:** Check member expressions ([#2127](https://github.com/seek-oss/skuba/pull/2127))

## 1.0.2

### Patch Changes

- **skuba/no-sync-in-promise-iterable:** Reclassify `new Promise(executor)` as safe ([#2058](https://github.com/seek-oss/skuba/pull/2058))

- **skuba/no-sync-in-promise-iterable:** Support static `Array.from()`, `Array.fromAsync()`, `Array.of()` methods ([#2060](https://github.com/seek-oss/skuba/pull/2060))

## 1.0.1

### Patch Changes

- **skuba/no-sync-in-promise-iterable:** Exempt more scenarios ([#2024](https://github.com/seek-oss/skuba/pull/2024))
  - Files in a `/testing/` subdirectory or named `.test.ts`
  - Global object constructors like `new Map()` and `new Set()` (`new Promise(executor)` has been reclassified as unsafe)
  - Knex builders like `knex.builder().method()`
  - Nested spread identifiers like `fn(...iterable)`

- **skuba/no-sync-in-promise-iterable:** Improve warning location ([#2029](https://github.com/seek-oss/skuba/pull/2029))

  Previously, each warning was anchored to the underlying expression that may have thrown a synchronous error, which could be confusing to triage. The rule now emits each warning against the root argument to the static `Promise` method, and includes details about the underlying expression in its message.

## 1.0.0

### Major Changes

- **lint:** Add `skuba/no-sync-in-promise-iterable` rule ([#1969](https://github.com/seek-oss/skuba/pull/1969))

  [`skuba/no-sync-in-promise-iterable`](https://seek-oss.github.io/skuba/docs/eslint-plugin/no-sync-in-promise-iterable.html) heuristically flags synchronous logic in the iterable argument of [static `Promise` methods](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise#static_methods) that could leave preceding promises dangling.

  ```typescript
  await Promise.allSettled([
    promiseReject() /* This will result in an unhandled rejection */,
    promiseResolve(syncFn() /* If this throws an error synchronously  */),
    //             ~~~~~~~~
    // syncFn() may synchronously throw an error and leave preceding promises dangling.
    // Evaluate synchronous expressions outside of the iterable argument to Promise.allSettled,
    // or safely wrap with the async keyword, Promise.try(), or Promise.resolve().then().
  ]);
  ```

  A [Promise](https://nodejs.org/en/learn/asynchronous-work/discover-promises-in-nodejs) that is not awaited and later moves to a rejected state is referred to as an unhandled rejection. When an unhandled rejection is encountered, a Node.js application that does not use process clustering will default to crashing out.

  This new rule defaults to the [`warn` severity](https://eslint.org/docs/latest/use/configure/rules#rule-severities) while we monitor feedback. Please share examples of false positives if you regularly run into them.
