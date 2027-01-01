import { defineConfig } from '@vscode/test-cli';

const common = {
  files: 'out/integration/**/*.test.js',
  workspaceFolder: './test/fixtures/workspace',
  // English whatever the system language, so texts in tests are predictable.
  launchArgs: ['--disable-extensions', '--locale=en'],
  // The automatic paper follows the region: the tests expect A4 on any computer.
  env: { TZ: 'Europe/Paris' },
  mocha: { ui: 'tdd', timeout: 30000 },
};

export default defineConfig([
  { label: 'minimum', version: '1.90.0', ...common },
  { label: 'stable', version: 'stable', ...common },
]);
