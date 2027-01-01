// Bundles the extension into a single CommonJS file loaded by VS Code.
import * as esbuild from 'esbuild';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const extensionOptions = {
  entryPoints: ['src/extension/extension.ts'],
  outfile: 'dist/extension.js',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20', // VS Code 1.90 ships Node.js 20
  external: ['vscode'],
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
};

/** @type {import('esbuild').BuildOptions} */
const webviewOptions = {
  entryPoints: ['src/webview/main.ts'],
  outfile: 'dist/webview.js',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome120', // VS Code 1.90 ships Chromium 122
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
};

/** @type {import('esbuild').BuildOptions} */
const statsOptions = { ...webviewOptions, entryPoints: ['src/webview/stats/main.ts'], outfile: 'dist/stats.js' };

/** @type {import('esbuild').BuildOptions} */
const titlePageOptions = { ...webviewOptions, entryPoints: ['src/webview/titlePage/main.ts'], outfile: 'dist/titlePage.js' };

const all = [extensionOptions, webviewOptions, statsOptions, titlePageOptions];

if (watch) {
  for (const options of all) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
  }
} else {
  await Promise.all(all.map((options) => esbuild.build(options)));
}
