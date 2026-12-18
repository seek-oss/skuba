# oxlint-config-skuba

[![npm package](https://img.shields.io/npm/v/oxlint-config-skuba?labelColor=cb0000&color=5b5b5b)](https://www.npmjs.com/package/oxlint-config-skuba)
[![Node.js version](https://img.shields.io/node/v/oxlint-config-skuba?labelColor=5fa04e&color=5b5b5b)](https://www.npmjs.com/package/oxlint-config-skuba)

Shareable Oxlint config for **[skuba]**, built on [oxc-config-seek].

```typescript
// oxlint.config.ts
import { defineConfig } from 'oxlint';
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
  ignorePatterns,
});
```

Oxlint does not inherit `ignorePatterns` through `extends`,
so set them in your root config to skip build output such as `lib/` and `dist/`.
Spread them to add your own:

```typescript
ignorePatterns: [...ignorePatterns, 'generated/'],
```

[oxc-config-seek]: https://github.com/seek-oss/oxc-config-seek
[skuba]: https://github.com/seek-oss/skuba
