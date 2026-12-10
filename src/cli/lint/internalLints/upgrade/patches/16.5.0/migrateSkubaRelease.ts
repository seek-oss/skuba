import path from 'path';
import { inspect } from 'util';

import * as Git from '@skuba-lib/api/git';
import fs from 'fs-extra';

import { exec } from '../../../../../../utils/exec.js';
import { globFiles } from '../../../../../../utils/glob.js';
import { log } from '../../../../../../utils/logging.js';
import type { PatchFunction, PatchReturnType } from '../../index.js';

const SEMANTIC_RELEASE_RANGE = '^25.0.0';

type PackageJson = {
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
};

export const replaceSkubaRelease = (script: string): string =>
  script.replaceAll(/\bskuba\s+release\b/g, 'semantic-release --success false');

const patchScripts = ({ scripts = {} }: PackageJson): boolean => {
  let patched = false;

  for (const [name, script] of Object.entries(scripts)) {
    const updated =
      typeof script === 'string' ? replaceSkubaRelease(script) : script;

    if (updated !== script) {
      scripts[name] = updated;
      patched = true;
    }
  }

  return patched;
};

const findPackageJsonsToPatch = async (root: string) => {
  const packageJsonPaths = await globFiles('**/package.json', {
    cwd: root,
    exclude: ['**/.git', '**/node_modules'],
  });

  const results = await Promise.all(
    packageJsonPaths.map(async (file) => {
      const filePath = path.join(root, file);

      let packageJson: PackageJson;
      try {
        packageJson = JSON.parse(
          await fs.promises.readFile(filePath, 'utf8'),
        ) as PackageJson;
      } catch {
        return null;
      }

      return patchScripts(packageJson) ? { filePath, packageJson } : null;
    }),
  );

  return results.filter((result) => result !== null);
};

export const migrateSkubaRelease: PatchFunction = async ({
  mode,
  packageManager,
  dir = process.cwd(),
}): Promise<PatchReturnType> => {
  const root = (await Git.findRoot({ dir })) ?? dir;

  const packageJsons = await findPackageJsonsToPatch(root);

  if (packageJsons.length === 0) {
    return {
      result: 'skip',
      reason: 'no skuba release usage found',
    };
  }

  if (mode === 'lint') {
    return {
      result: 'apply',
    };
  }

  await Promise.all(
    packageJsons.map(async ({ filePath, packageJson }) => {
      if (!packageJson.dependencies?.['semantic-release']) {
        (packageJson.devDependencies ??= {})['semantic-release'] ??=
          SEMANTIC_RELEASE_RANGE;
      }

      await fs.promises.writeFile(
        filePath,
        `${JSON.stringify(packageJson, null, 2)}\n`,
        'utf8',
      );
    }),
  );

  try {
    await exec(
      packageManager.command,
      'install',
      ...(packageManager.command === 'pnpm' ? ['--frozen-lockfile=false'] : []),
      '--prefer-offline',
    );
  } catch (err) {
    log.warn('Failed to install semantic-release');
    log.subtle(inspect(err));
  }

  return {
    result: 'apply',
  };
};

export const tryMigrateSkubaRelease: PatchFunction = async (config) => {
  try {
    return await migrateSkubaRelease(config);
  } catch (err) {
    log.warn('Failed to replace skuba release with semantic-release');
    log.subtle(inspect(err));
    return { result: 'skip', reason: 'due to an error' };
  }
};
