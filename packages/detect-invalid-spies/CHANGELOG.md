# @skuba-lib/detect-invalid-spies

## 2.0.0

### Major Changes

- **deps:** Require Node.js 24.11.0+ ([#2687](https://github.com/seek-oss/skuba/pull/2687) [`817699f`](https://github.com/seek-oss/skuba/commit/817699f667074d95622d44cdde8ef141b31a8b2f))

## 1.1.4

### Patch Changes

- **deps:** @ast-grep/napi ~0.51.0 ([#2651](https://github.com/seek-oss/skuba/pull/2651) [`41b926c`](https://github.com/seek-oss/skuba/commit/41b926c21b8bc8f8ccb57979796603ab943af6f4))

## 1.1.3

### Patch Changes

- **deps:** @ast-grep/napi ~0.50.0 ([#2640](https://github.com/seek-oss/skuba/pull/2640) [`e4062a7`](https://github.com/seek-oss/skuba/commit/e4062a777cf12ba1af57546e7744c81bbac7d584))

## 1.1.2

### Patch Changes

- **deps:** Replace `fast-glob` with Node.js `fs.glob` ([#2603](https://github.com/seek-oss/skuba/pull/2603) [`52acb5a`](https://github.com/seek-oss/skuba/commit/52acb5a9ac9bf045fad92f5e2b593c683e24b975))

## 1.1.1

### Patch Changes

- **deps:** @ast-grep/napi ~0.45.0 ([#2535](https://github.com/seek-oss/skuba/pull/2535))

- **deps:** @ast-grep/napi ~0.44.0 ([#2493](https://github.com/seek-oss/skuba/pull/2493))

## 1.1.0

### Minor Changes

- **deps:** typescript ~6.0.0 ([#2309](https://github.com/seek-oss/skuba/pull/2309))

  This major release contains breaking changes. See the [TypeScript 6.0.0](https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/) announcement for more information.

  If your tsconfig currently extends `skuba/config/tsconfig.json`, you may not need to update anything. However, if you have a custom configuration, you may need to manually add `node` to the `types` array.

  ```diff
  {
    "compilerOptions": {
  +   "types": ["node"]
    }
  }
  ```

### Patch Changes

- **deps:** @ast-grep/napi ~0.43.0 ([#2439](https://github.com/seek-oss/skuba/pull/2439))

## 1.0.1

### Patch Changes

- Fix detection of spies spanning multiple lines ([#2406](https://github.com/seek-oss/skuba/pull/2406))

## 1.0.0

### Major Changes

- Publish first version ([#2318](https://github.com/seek-oss/skuba/pull/2318))
