import { describe, expect, it } from 'vitest';

import { templateConfigSchema } from './template.js';

describe('templateConfigSchema', () => {
  it('accepts a template without a package manager', () => {
    expect(templateConfigSchema.parse({ fields: [] })).toEqual({ fields: [] });
  });

  it('accepts a pnpm template', () => {
    expect(
      templateConfigSchema.parse({ fields: [], packageManager: 'pnpm' }),
    ).toEqual({ fields: [], packageManager: 'pnpm' });
  });

  it('rejects a Yarn template', () => {
    expect(() =>
      templateConfigSchema.parse({ fields: [], packageManager: 'yarn' }),
    ).toThrow(
      'skuba no longer supports Yarn templates; set packageManager to pnpm or remove it',
    );
  });
});
