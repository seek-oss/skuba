---
has_children: true
nav_order: 2
---

# CLI

---

**skuba** includes a set of CLI commands for developing your project,
which replace direct calls to underlying tooling such as [Oxlint] and [tsc].

In other development environments,
you may see common commands and tasks encapsulated in standalone shell scripts,
or build tools like [Make] and [Gradle].

Within the JavaScript ecosystem,
the lowest-friction way of defining reusable scripts is within your [package.json] manifest:

```json
{
  "scripts": {
    "build": "skuba build",
    "format": "skuba format"
  }
}
```

These scripts are executable through your package manager:

```shell
pnpm build
pnpm format
```

[oxlint]: https://oxc.rs/docs/guide/usage/linter.html
[gradle]: https://gradle.org/
[make]: https://www.gnu.org/software/make/
[package.json]: https://nodejs.dev/learn/the-package-json-guide
[tsc]: https://www.typescriptlang.org/docs/handbook/compiler-options.html
