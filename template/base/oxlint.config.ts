import { defineConfig } from 'oxlint';
import skuba, { ignorePatterns } from 'oxlint-config-skuba';

export default defineConfig({
  extends: [skuba],
  ignorePatterns,
});
