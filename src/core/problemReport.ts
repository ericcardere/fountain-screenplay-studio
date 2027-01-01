/** What the form for reporting a problem is filled in with. Never anything about a script. */
export interface ProblemFacts {
  /** Version of the extension. */
  readonly extension: string;
  /** Version of VS Code. */
  readonly vscode: string;
  /** macOS, Windows or Linux. */
  readonly system: string;
}

/**
 * The address of the public form (`.github/ISSUE_TEMPLATE/problem.yml`), whose fields have the
 * names of these facts. `issues` is the address of the list of problems, from package.json.
 */
export function problemFormAddress(issues: string, facts: ProblemFacts): string {
  const fields = [['template', 'problem.yml'], ['extension', facts.extension], ['vscode', facts.vscode], ['system', facts.system]];
  return `${issues}/new?${fields.map(([name, value]) => `${name}=${encodeURIComponent(value!)}`).join('&')}`;
}
