---
parent: Deep dives
---

# mise

---

We recommend [mise] to manage the Node.js and pnpm versions you develop with.

mise installs Node.js and pnpm itself,
so it works with Node.js 26 and later, which no longer bundle Corepack.
It reads the versions that **skuba** projects already declare,
and switches between them as you move between projects.

---

## Where versions come from

mise can read the following files once you [enable them](#setting-up-mise):

| Tool    | Files                                                                     |
| ------- | ------------------------------------------------------------------------- |
| Node.js | `.nvmrc`, `.node-version`, `package.json#/devEngines/runtime`             |
| pnpm    | `package.json#/devEngines/packageManager`, `package.json#/packageManager` |

**skuba** templates declare Node.js in `.nvmrc` and pnpm in `package.json`,
and [`skuba migrate`] and Renovate keep these versions up to date.
When both `devEngines.packageManager` and `packageManager` are set, mise uses `devEngines.packageManager`.

---

## Setting up mise

1. [Install mise] and activate it in your shell, for example on macOS with zsh:

   ```shell
   brew install mise
   echo 'eval "$(mise activate zsh)"' >> ~/.zshrc
   ```

   Restart your shell afterwards.

2. Let mise read the Node.js and pnpm versions declared in your projects:

   ```shell
   mise settings add idiomatic_version_file_enable_tools node
   mise settings add idiomatic_version_file_enable_tools pnpm
   ```

   This changes your global mise config, so it applies to every project.

If you used Corepack before, see [migrating from Corepack](#migrating-from-corepack).

## Migrating from Corepack

1. Remove the Corepack shims from your current Node.js install so they do not shadow the pnpm that mise installs:

   ```shell
   corepack disable
   ```

   If you installed Corepack globally, uninstall it too:

   ```shell
   npm uninstall --global corepack
   ```

2. [Set up mise](#setting-up-mise) and run `mise install` in your project.

3. Check that pnpm now comes from mise:

   ```shell
   mise which pnpm
   pnpm --version
   ```

You can leave `packageManager` or `devEngines.packageManager` in your `package.json` as is.
mise reads them, and pnpm itself checks that the running version matches.

---

## Troubleshooting

### `pnpm` or `node` has the wrong version

Check where the command comes from:

```shell
which pnpm
mise which pnpm
```

If `which` does not point into mise,
another tool earlier in your `PATH` is shadowing it.
Common culprits are Corepack shims (see [migrating from Corepack](#migrating-from-corepack)),
nvm and Homebrew's `node` or `pnpm` formulae.

### mise ignores the versions in my project

Check that the version files are enabled:

```shell
mise settings get idiomatic_version_file_enable_tools
```

The output should include `node` and `pnpm`.
If your project declares only a `package.json#/engines/node` range,
set `package.json#/devEngines/runtime` with `name` set to `node` and `version` set to that version:

```json
{
  "devEngines": {
    "runtime": {
      "name": "node",
      "version": "26.13.0"
    }
  }
}
```

[`skuba migrate`]: ../cli/migrate.md
[Install mise]: https://mise.jdx.dev/getting-started.html
[mise]: https://mise.jdx.dev/
