import vm from 'vm';

import { describe, expect, it } from 'vitest';

import { serializeTsValue } from './serializeTs.js';

describe('serializeTsValue', () => {
  it.each([
    'plain',
    "it's",
    'back\\slash',
    'line one\nline two',
    'carriage\r\nreturn',
    'separators\u2028and\u2029',
  ])('round-trips %j', (value) => {
    const serialized = serializeTsValue(value, 0);

    expect(serialized).not.toMatch(/[\n\r\u2028\u2029]/);
    expect(vm.runInNewContext(serialized)).toBe(value);
  });

  it('serialises nested values', () => {
    expect(
      serializeTsValue({ 'no-console': ['error', { message: 'a\nb' }] }, 0),
    ).toBe(`{
  'no-console': [
    'error',
    {
      message: 'a\\nb',
    },
  ],
}`);
  });
});
