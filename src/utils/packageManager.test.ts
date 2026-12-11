import { type Options, findUp } from 'find-up';
import { describe, expect, it, vi } from 'vitest';

vi.mock('find-up');

import { assertNotYarn } from './packageManager.js';

type FindUpStringOverload = Extract<
  typeof findUp,
  (
    name: string | readonly string[],
    options?: Options,
  ) => Promise<string | undefined>
>;

const mockLockfiles = (lockfiles: Record<string, string>) =>
  vi
    .mocked(findUp)
    .mockImplementation(((file: string) =>
      Promise.resolve(lockfiles[file])) as FindUpStringOverload);

describe('assertNotYarn', () => {
  it('passes a pnpm project', async () => {
    mockLockfiles({ 'pnpm-lock.yaml': '/root/pnpm-lock.yaml' });

    await expect(assertNotYarn()).resolves.toBeUndefined();
  });

  it('passes a project with no lockfile', async () => {
    mockLockfiles({});

    await expect(assertNotYarn()).resolves.toBeUndefined();
  });

  it('passes when pnpm-lock.yaml is closer than yarn.lock', async () => {
    mockLockfiles({
      'pnpm-lock.yaml': '/root/a/b/pnpm-lock.yaml',
      'yarn.lock': '/root/yarn.lock',
    });

    await expect(assertNotYarn()).resolves.toBeUndefined();
  });

  it('rejects a Yarn project', async () => {
    mockLockfiles({ 'yarn.lock': '/root/yarn.lock' });

    await expect(assertNotYarn()).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: skuba no longer supports Yarn, but found /root/yarn.lock. Migrate this project to pnpm: https://seek-oss.github.io/skuba/docs/deep-dives/pnpm.html#migrating-from-yarn-1x-to-pnpm]`,
    );
  });

  it('rejects sibling lockfiles', async () => {
    mockLockfiles({
      'pnpm-lock.yaml': '/root/pnpm-lock.yaml',
      'yarn.lock': '/root/yarn.lock',
    });

    await expect(assertNotYarn()).rejects.toThrow('/root/yarn.lock');
  });

  it('rejects when yarn.lock is closer than pnpm-lock.yaml', async () => {
    mockLockfiles({
      'pnpm-lock.yaml': '/root/pnpm-lock.yaml',
      'yarn.lock': '/root/a/b/yarn.lock',
    });

    await expect(assertNotYarn()).rejects.toThrow('/root/a/b/yarn.lock');
  });
});
