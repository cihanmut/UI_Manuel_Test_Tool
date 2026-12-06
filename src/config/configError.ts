export interface ConfigIssue {
  file: string;
  line?: number;
  message: string;
}

export function formatIssue(issue: ConfigIssue): string {
  return issue.line === undefined
    ? `${issue.file}: ${issue.message}`
    : `${issue.file}, satır ${issue.line}: ${issue.message}`;
}

/** Ayar ya da URL listesi hatası. Bütün sorunları birlikte taşır; çıkış kodu 2'dir. */
export class ConfigError extends Error {
  readonly issues: ConfigIssue[];

  constructor(issues: ConfigIssue[]) {
    super(issues.map(formatIssue).join('\n'));
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

export function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
