import { fileURLToPath } from 'node:url';
import { defineConfig } from '@vscode/test-cli';

const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  label: 'screenshot',
  version: 'stable',
  extensionDevelopmentPath: root,
  files: "../../out/visual/**/*.test.js",
  workspaceFolder: `${root}examples`,
  launchArgs: ['--disable-extensions'],
  mocha: { ui: 'tdd', timeout: 60000 },
});
