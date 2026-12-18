# oxlint-config-skuba

[![npm package](https://img.shields.io/npm/v/oxlint-config-skuba?labelColor=cb0000&color=5b5b5b)](https://www.npmjs.com/package/oxlint-config-skuba)
[![Node.js version](https://img.shields.io/node/v/oxlint-config-skuba?labelColor=5fa04e&color=5b5b5b)](https://www.npmjs.com/package/oxlint-config-skuba)

Shareable Oxlint config for **[skuba]**, built on [oxc-config-seek].

```typescript
import { defineConfig } from 'oxlint';
// oxlint.config.ts
import skuba from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
});
```

[oxc-config-seek]: https://github.com/seek-oss/oxc-config-seek
[skuba]: https://github.com/seek-oss/skuba
