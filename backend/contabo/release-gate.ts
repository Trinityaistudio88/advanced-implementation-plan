import { releaseReadiness } from "../../src/domain/release-readiness";

// Explicit offline operator check; no network, approvals, changes, inference or billing.
if (import.meta.main) {
  const [path, commit] = Bun.argv.slice(2);
  let raw: unknown = null;
  try {
    if (!path || !commit) throw new Error("missing_arguments");
    const file = Bun.file(path);
    if (file.size > 262144) throw new Error("size_limit");
    raw = await file.json();
  } catch {
    // Do not print file contents, user-provided paths or error details.
  }
  const result = releaseReadiness(raw, commit ?? "");
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.readyForReleaseReview ? 0 : 1;
}
