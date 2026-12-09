---
'skuba': minor
---

lint/migrate: Introduce `skuba migrate node26`

[`skuba migrate node26`](https://seek-oss.github.io/skuba/docs/cli/migrate.html#skuba-migrate-node26) attempts to automatically upgrade your:

- Project to Node.js 26
- Package targets to Node.js 24.11.0+
- `aws-cdk-lib`, `datadog-cdk-constructs-v2`, `osls`, `serverless`, `serverless-plugin-datadog`, and `@types/node` dependencies to versions that support Node.js 26
- Pinned Datadog Node.js Lambda layer versions in CDK code to a version that supports Node.js 26
- Dockerfiles to install a pinned pnpm version instead of using Corepack, as Node.js 26 no longer bundles it
- `package.json#/packageManager` fields to `package.json#/devEngines/packageManager`, including Buildkite pipelines and shell scripts that cache on the field

Keep the pinned pnpm version in your Dockerfiles in sync with your `package.json` when you upgrade pnpm. [Rynovate](https://github.com/seek-oss/rynovate/pull/269) bumps these pins alongside your `package.json`. If your Renovate config does not extend `github>seek-oss/rynovate`, add the following to keep them in sync:

```json
{
  "customManagers": [
    {
      "customType": "regex",
      "description": "Bump manual pnpm installation pins in Dockerfiles",
      "managerFilePatterns": ["/(^|/)([^/]*\\.)?[Dd]ockerfile[^/]*$/"],
      "matchStrings": [
        "npm (?:i|install)[^\\n]*?\\bpnpm@(?<currentValue>[^\\s'\"&]+)"
      ],
      "depNameTemplate": "pnpm",
      "datasourceTemplate": "npm"
    }
  ]
}
```

Your local Node.js 26 install no longer includes Corepack either. We recommend [mise](https://mise.jdx.dev/lang/node.html) to manage your Node.js and pnpm versions instead, as it can read the Node.js version from `.nvmrc`, `.node-version` or `package.json#/devEngines/runtime`, and the pnpm version from `package.json#/devEngines/packageManager` or `package.json#/packageManager`. To migrate from Corepack to mise:

1. [Install mise](https://mise.jdx.dev/getting-started.html) and activate it in your shell

2. Remove the Corepack shims from your current Node.js install, and uninstall Corepack if you installed it globally:

   ```shell
   corepack disable
   npm uninstall --global corepack
   ```

3. Let mise read the Node.js and pnpm versions declared in your projects:

   ```shell
   mise settings add idiomatic_version_file_enable_tools node
   mise settings add idiomatic_version_file_enable_tools pnpm
   ```

4. Run `mise install` from your project directory, then check `node --version` and `pnpm --version`

See the [mise deep dive](https://seek-oss.github.io/skuba/deep-dives/mise.html) for more on using mise with **skuba** projects.

Changes should be reviewed before committing and pushing the migration output. If you have an npm package that previously supported Node.js ≤22 and was upgraded to target Node.js 24.11.0+, follow semantic versioning and publish the change as a new major version. See [`skuba migrate node`](https://seek-oss.github.io/skuba/docs/cli/migrate.html#skuba-migrate-node) for more information on this feature and how to use it responsibly.

**skuba** may not be able to upgrade all projects. Check your project for files that may have been missed, review and test the modified code as appropriate before releasing to production, and [open an issue](https://github.com/seek-oss/skuba/issues/new) if your project files were corrupted by the migration.

Node.js 26 includes breaking changes. For more information on the upgrade, refer to the [Node.js release notes](https://nodejs.org/en/blog/release/v26.0.0).
