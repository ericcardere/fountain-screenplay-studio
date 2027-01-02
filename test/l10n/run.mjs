/**
 * Runs VS Code in French with the official French language pack, in folders of
 * its own (.vscode-test/*-fr) so the other test runs stay in English.
 * The minimum supported version is used: on the latest release the published
 * language pack may lag behind and be ignored.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath, runTests } from '@vscode/test-electron';

// When launched from inside VS Code, this variable would make VS Code start as plain Node.
delete process.env.ELECTRON_RUN_AS_NODE;

const root = fileURLToPath(new URL('../..', import.meta.url));
const extensionsDir = `${root}.vscode-test/extensions-fr`;
const userDataDir = `${root}.vscode-test/user-data-fr`;
const dirs = [`--extensions-dir=${extensionsDir}`, `--user-data-dir=${userDataDir}`];

const exe = await downloadAndUnzipVSCode('1.90.0');
const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(exe);
const own = cliArgs.filter((a) => !a.startsWith('--extensions-dir') && !a.startsWith('--user-data-dir'));
const install = spawnSync(cli, [...own, ...dirs, '--install-extension', 'ms-ceintl.vscode-language-pack-fr'], { stdio: 'inherit', shell: process.platform === 'win32' });
if (install.status !== 0) process.exit(install.status ?? 1);

const launchArgs = [`${root}test/fixtures/workspace`, '--locale=fr', '--disable-workspace-trust', ...dirs];
try {
  // VS Code applies a newly installed language pack from its next start: start it once first, until it has it.
  await runTests({
    vscodeExecutablePath: exe,
    extensionDevelopmentPath: root,
    extensionTestsPath: `${root}out/l10n/warmup.js`,
    extensionTestsEnv: { LANGUAGE_PACKS: `${userDataDir}/languagepacks.json` },
    launchArgs,
  });
  await runTests({
    vscodeExecutablePath: exe,
    extensionDevelopmentPath: root,
    extensionTestsPath: `${root}out/l10n/index.js`,
    launchArgs,
  });
} catch {
  process.exit(1);
}
