import { defineConfig } from 'tsdown/config';

export default defineConfig({
  failOnWarn: true,
  entry: ['src/index.ts'],
  dts: true,
  format: ['esm'],
  outDir: 'lib',
  exports: true,
  attw: {
    profile: 'esm-only',
  },
  publint: true,
});
