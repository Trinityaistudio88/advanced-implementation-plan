/** Judges a repository from its public metadata only. Nothing is cloned, installed or run. */
export interface RepositoryFacts {
  name: string;
  license: string | null;
  language: string | null;
  archived: boolean;
  pushedAt: string;
  stars: number;
  files: string[];
  /** Parsed package.json, when there is one. */
  manifest: {
    dependencies?: Record<string, string>;
    scripts?: Record<string, string>;
  } | null;
}

const PERMISSIVE = [
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "Unlicense",
];
const COPYLEFT = /^(A?GPL|SSPL|OSL|EUPL)/i;

export function assessRepository(f: RepositoryFacts, at = new Date()) {
  const dependencies = Object.keys(f.manifest?.dependencies ?? {});
  const license = !f.license
    ? "none"
    : PERMISSIVE.includes(f.license)
      ? "compatible"
      : COPYLEFT.test(f.license)
        ? "copyleft"
        : "review";
  const risks: string[] = [];
  if (license === "none") risks.push("no_license");
  if (license === "copyleft") risks.push("copyleft_license");
  if (f.archived) risks.push("archived");
  if (at.getTime() - Date.parse(f.pushedAt) > 365 * 86_400_000) risks.push("unmaintained");
  if (["preinstall", "install", "postinstall"].some((s) => f.manifest?.scripts?.[s]))
    risks.push("runs_code_on_install");
  const mcp = dependencies.some((d) => d.startsWith("@modelcontextprotocol/"));
  const container = f.files.some((x) =>
    /^(Dockerfile|compose\.ya?ml|docker-compose\.ya?ml)$/i.test(x),
  );
  // Without a licence that allows it, code is not copied; it can only be called as a service.
  const strategy =
    mcp || /mcp/i.test(f.name)
      ? "mcp_server"
      : container
        ? "separate_container"
        : license === "compatible" && f.manifest
          ? "library"
          : "call_its_api";
  return {
    license,
    risks,
    strategy,
    dependencies: dependencies.length,
    infrastructure: container ? "container_host" : "none_found",
    complexity:
      dependencies.length > 40 || !f.manifest
        ? "high"
        : dependencies.length > 10
          ? "medium"
          : "low",
  };
}

/** Each runtime dependency at the lowest version its range accepts, which is what can be checked
 * without installing anything. Ranges with no number (git, workspace, "*") are reported as skipped. */
export function dependencyVersions(manifest: RepositoryFacts["manifest"], limit = 200) {
  const checked: { name: string; version: string }[] = [];
  let skipped = 0;
  for (const [name, range] of Object.entries(manifest?.dependencies ?? {})) {
    const version = /^[\s^~>=v]*(\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(String(range))?.[1];
    if (version && checked.length < limit) checked.push({ name, version });
    else skipped++;
  }
  return { checked, skipped };
}

export function repositorySlug(input: unknown) {
  if (typeof input !== "string") return null;
  const m =
    /^(?:https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/.exec(
      input.trim(),
    );
  return m && !/^\.+$/.test(m[2]!) ? `${m[1]}/${m[2]}` : null;
}
