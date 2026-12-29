/** Looks for a short list of risky patterns in source text. It is a search, not an audit: code can
 * do harm in ways no pattern shows, so finding nothing is never reported as safe. */
export const SCAN_LIMITS = { files: 30, bytes: 64_000, findings: 50, line: 2_000 };

const SOURCE = /\.(?:[cm]?[jt]sx?|py|sh|rb|go|rs|php|ps1)$/i;
const IGNORED =
  /(?:^|\/)(?:node_modules|vendor|dist|build|coverage|test|tests|__tests__|examples?|docs)\/|\.(?:test|spec)\.|\.min\.|\.d\.ts$/i;

const RULES = {
  runs_commands:
    /child_process|\bexecSync\b|\bspawnSync\b|\bos\.system\(|\bsubprocess\.|Bun\.spawn|Deno\.Command/,
  builds_code_at_run_time: /(?<![.$\w])eval\(|\bnew Function\(|\bexec\(compile\(/,
  long_encoded_text: /["'`][A-Za-z0-9+/]{200,}={0,2}["'`]/,
  // Loopback and private ranges are ordinary in development defaults.
  public_ip_address:
    /https?:\/\/(?!(?:127|10|0)\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)\d{1,3}(?:\.\d{1,3}){3}/,
  reads_credential_files: /\.ssh\/|id_rsa|id_ed25519|\.aws\/credentials|\.npmrc|\.git-credentials/,
  reads_environment: /\bprocess\.env\b|\bBun\.env\b|\bos\.environ\b/,
  downloads_and_runs: /\b(?:curl|wget)\b[^|\n]{0,300}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/,
} as const;
export type ScanRule = keyof typeof RULES;

export interface Finding {
  rule: ScanRule;
  path: string;
  line: number;
}

/** The files worth reading first: shallow ones, where entry points live. */
export function sourceFiles(tree: { path: string; size: number }[]) {
  const eligible = tree.filter(
    (f) => SOURCE.test(f.path) && !IGNORED.test(f.path) && f.path.length <= 300,
  );
  const depth = (p: string) => p.split("/").length;
  const chosen = eligible
    .filter((f) => f.size <= SCAN_LIMITS.bytes)
    .sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path))
    .slice(0, SCAN_LIMITS.files)
    .map((f) => f.path);
  return { chosen, eligible: eligible.length };
}

/** The first place each rule matches in each file. */
export function scanSource(files: { path: string; content: string }[]): Finding[] {
  const found: Finding[] = [];
  for (const { path, content } of files) {
    const lines = content.split("\n").map((l) => l.slice(0, SCAN_LIMITS.line));
    for (const [rule, pattern] of Object.entries(RULES) as [ScanRule, RegExp][]) {
      const at = lines.findIndex((l) => pattern.test(l));
      if (at >= 0) found.push({ rule, path, line: at + 1 });
    }
  }
  return found.slice(0, SCAN_LIMITS.findings);
}
