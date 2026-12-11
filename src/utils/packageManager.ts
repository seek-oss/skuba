import path from 'path';

import { findUp } from 'find-up';
import isInstalledGlobally from 'is-installed-globally';

/**
 * The command used to upgrade a globally- or locally-installed package.
 *
 * skuba manages pnpm projects exclusively.
 */
export const pnpmUpdate = isInstalledGlobally
  ? 'pnpm update --global'
  : 'pnpm update';

const YARN_MIGRATION_GUIDE =
  'https://seek-oss.github.io/skuba/docs/deep-dives/pnpm.html#migrating-from-yarn-1x-to-pnpm';

const findLockfile = async (filename: string, cwd?: string) => {
  const found = await findUp(filename, { cwd });
  return found ? { path: found, depth: found.split(path.sep).length } : null;
};

/**
 * Throws if the project at `cwd` is still managed by Yarn.
 *
 * A project counts as Yarn when its nearest `yarn.lock` is at least as close
 * as its nearest `pnpm-lock.yaml`. This keeps skuba from running pnpm against
 * a Yarn project and leaving it with two lockfiles.
 */
export const assertNotYarn = async (cwd?: string): Promise<void> => {
  const [yarn, pnpm] = await Promise.all([
    findLockfile('yarn.lock', cwd),
    findLockfile('pnpm-lock.yaml', cwd),
  ]);

  if (!yarn || (pnpm && pnpm.depth > yarn.depth)) {
    return;
  }

  throw new Error(
    `skuba no longer supports Yarn, but found ${yarn.path}. Migrate this project to pnpm: ${YARN_MIGRATION_GUIDE}`,
  );
};
