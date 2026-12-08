import { describe, expect, it } from 'vitest';

import { patchDatadogNodeLayerVersion } from './datadogLayer.js';

// Versions are interpolated so that skuba's own upgrade patches do not rewrite
// these fixtures when they run against this repository.
const OLD = 126;
const OLD_TYPED = 130;
const TARGET = 144;
const NEWER = 150;

describe('patchDatadogNodeLayerVersion', () => {
  it.each([
    [
      'the Rynovate constant',
      `const DATADOG_NODE_LAYER_VERSION = ${OLD};`,
      `const DATADOG_NODE_LAYER_VERSION = ${TARGET};`,
    ],
    [
      'a typed constant',
      `export const DATADOG_NODE_LAYER_VERSION: number = ${OLD_TYPED};`,
      `export const DATADOG_NODE_LAYER_VERSION: number = ${TARGET};`,
    ],
    [
      'an inline nodeLayerVersion',
      `new DatadogLambda(this, "datadog", {\n  nodeLayerVersion: ${OLD},\n});`,
      `new DatadogLambda(this, "datadog", {\n  nodeLayerVersion: ${TARGET},\n});`,
    ],
  ])('upgrades %s', (_, before, after) => {
    expect(patchDatadogNodeLayerVersion(before, TARGET)).toBe(after);
  });

  it.each([
    ['a newer version', `const DATADOG_NODE_LAYER_VERSION = ${NEWER};`],
    ['the same version', `nodeLayerVersion: ${TARGET},`],
    ['a constant reference', 'nodeLayerVersion: DATADOG_NODE_LAYER_VERSION,'],
    ['the extension layer', 'const DATADOG_EXTENSION_LAYER_VERSION = 90;'],
    ['other layer versions', 'pythonLayerVersion: 100,'],
  ])('leaves %s alone', (_, contents) => {
    expect(patchDatadogNodeLayerVersion(contents, TARGET)).toBe(contents);
  });
});
