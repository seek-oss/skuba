# @skuba-lib/vitest-koa-mocks

## 2.0.0

### Major Changes

- **deps:** Require Node.js 24.11.0+ ([#2687](https://github.com/seek-oss/skuba/pull/2687) [`817699f`](https://github.com/seek-oss/skuba/commit/817699f667074d95622d44cdde8ef141b31a8b2f))

## 1.1.0

### Minor Changes

- Update the `vitest` peer range to include v5.0.0 ([#2575](https://github.com/seek-oss/skuba/pull/2575) [`5bc2247`](https://github.com/seek-oss/skuba/commit/5bc22473ce166a07c62dbcb36a46d0d9f5a33d1e))

## 1.0.2

### Patch Changes

- Relax `session` and `state` option types in `createMockContext` from `Record<string, unknown>` to `Record<string, any>` ([#2331](https://github.com/seek-oss/skuba/pull/2331))

## 1.0.1

### Patch Changes

- **build:** Update npm package build outputs ([#2252](https://github.com/seek-oss/skuba/pull/2252))

## 1.0.0

### Major Changes

- Initial release of vitest-koa-mocks, providing Vitest-compatible mocks for Koa applications. ([#2167](https://github.com/seek-oss/skuba/pull/2167))

  This package is inspired by [Shopify's jest-koa-mocks](https://github.com/Shopify/quilt/tree/main/packages/jest-koa-mocks) but designed specifically for Vitest without relying on Jest globals. It provides utilities to create mock Koa contexts and cookies for testing Koa middleware and applications.

  Publish new package

  `@skuba-lib/vitest-koa-mocks` provides utilities to create mock Koa contexts and cookies for testing Koa middleware and applications. It is based on [`@shopify/jest-koa-mocks`](https://github.com/Shopify/quilt/tree/main/packages/jest-koa-mocks) but has been adapted for Vitest.

  Projects that are migrating from CommonJS + Jest to ESM + Vitest may use this package as a drop-in replacement for `@shopify/jest-koa-mocks`.
