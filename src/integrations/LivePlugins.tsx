import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { parsePlugin, type PluginDependency, type PluginManifest } from "@/domain/workflow/plugin";
import { useI18n } from "@/i18n";
import { marketplaceService } from "@/services/live-marketplace";
import { Input } from "@/components/ui/input";

type Provenance =
  | { status: "verified"; keyId: string }
  | { status: "unsigned" }
  | { status: "blocked"; reason: string };

interface Installed {
  id: string;
  name: string;
  publisher: string;
  version: string;
  enabled: boolean;
  permissions: string[];
  versions: string[];
  key: string;
  digest: string;
  dependencies: PluginDependency[];
  provenance: Provenance;
}

/** Skill packages: data only, and nothing is installed before the permissions are shown. */
export function LivePlugins({
  busy,
  run,
  canWrite,
  onChanged,
}: {
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  canWrite: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [catalog, setCatalog] = useState<
    {
      manifest: PluginManifest;
      provenance: Provenance;
      installed: boolean;
      source: "starter" | "publisher";
      status: string;
      currentVersion: string | null;
    }[]
  >([]);
  const [catalogValid, setCatalogValid] = useState(true);
  const [query, setQuery] = useState("");
  const [updates, setUpdates] = useState(false);
  const [list, setList] = useState<Installed[] | null>(null);
  const [pending, setPending] = useState<PluginManifest | null>(null);
  const [error, setError] = useState("");
  const fileSequence = useRef(0);
  const [review, setReview] = useState<{
    reviewDigest: string;
    skills: unknown[];
    dependencyIssues: string[];
    provenance: Provenance;
    currentVersion: string | null;
    permissionsAdded: string[];
    permissionsRemoved: string[];
  } | null>(null);
  const load = async () => {
    const [installed, curated] = await Promise.all([
      marketplaceService.list(),
      marketplaceService.catalog(),
    ]);
    setList(installed.plugins);
    setCatalog(curated.packages);
    setCatalogValid(curated.publisherCatalogValid === true);
  };
  const inspect = async (manifest: PluginManifest, sequence: number) => {
    const result = await marketplaceService.inspect(manifest);
    if (sequence === fileSequence.current) setReview(result);
  };
  const reviewVersion = (id: string, version: string) => {
    const sequence = ++fileSequence.current;
    setPending(null);
    setReview(null);
    setError("");
    void run(async () => {
      const result = await marketplaceService.reviewVersion(id, version);
      if (sequence === fileSequence.current) {
        setPending(result.manifest);
        setReview(result);
      }
    });
  };
  const filtered = catalog.filter(
    (entry) =>
      (!updates || entry.status === "update_available") &&
      [
        entry.manifest.name,
        entry.manifest.publisher,
        entry.manifest.description,
        entry.manifest.key,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const act = (work: () => Promise<unknown>) =>
    void run(async () => {
      await work();
      await load();
      await onChanged();
    });

  return (
    <details
      className="rounded-md border p-3 text-sm"
      onToggle={(e) => e.currentTarget.open && !list && void run(load)}
    >
      <summary className="cursor-pointer font-medium">{t("Skill packages")}</summary>
      <div className="mt-2 grid gap-2">
        <div className="grid gap-2">
          <h3 className="font-medium">{t("Curated skill marketplace")}</h3>
          <p className="text-xs text-muted-foreground">
            {t(
              "Starter kits install as skills, not running automations. AI steps may use your existing budget when you run them.",
            )}
          </p>
          {!catalogValid && (
            <p role="alert">
              {t(
                "Publisher catalog configuration rejected; only repository starter kits are shown.",
              )}
            </p>
          )}
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search marketplace")}
            aria-label={t("Search marketplace")}
          />
          <label className="flex gap-2 items-center">
            <input
              type="checkbox"
              checked={updates}
              onChange={(e) => setUpdates(e.target.checked)}
            />
            {t("Updates available only")}
          </label>
          {!filtered.length && <p>{t("No matching packages")}</p>}
          {filtered.map((entry) => (
            <div key={entry.manifest.key} className="rounded-md border p-3">
              <p className="font-medium">
                {entry.manifest.name} · {entry.manifest.version}
              </p>
              <p className="text-xs">
                {entry.source === "publisher"
                  ? t("Verified publisher catalog")
                  : t("Repository starter kit")}
                {entry.currentVersion
                  ? " · " + t("Installed version") + ": " + entry.currentVersion
                  : ""}
              </p>
              <p className="text-xs text-muted-foreground">{entry.manifest.description}</p>
              <ProvenanceLabel value={entry.provenance} />
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                disabled={
                  busy ||
                  !canWrite ||
                  !["available", "update_available"].includes(entry.status) ||
                  entry.provenance.status === "blocked"
                }
                onClick={() => {
                  const sequence = ++fileSequence.current;
                  setError("");
                  setReview(null);
                  setPending(entry.manifest);
                  void run(() => inspect(entry.manifest, sequence));
                }}
              >
                {entry.status === "update_available"
                  ? t("Review update")
                  : entry.status === "available"
                    ? t("Review package")
                    : entry.status === "publisher_conflict"
                      ? t("Publisher conflict")
                      : entry.status === "version_conflict"
                        ? t("Version conflict")
                        : entry.status === "newer_installed"
                          ? t("Newer version installed")
                          : entry.status === "disabled"
                            ? t("Disabled")
                            : t("Installed")}
              </Button>
            </div>
          ))}
        </div>
        <label className="grid gap-1">
          {t("Open a package file")}
          <input
            type="file"
            accept="application/json,.json"
            disabled={busy || !canWrite}
            onChange={(e) => {
              const sequence = ++fileSequence.current;
              setReview(null);
              setPending(null);
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file || file.size > 64_000) return setError(file ? "invalid_plugin" : "");
              void file
                .text()
                .then((text) => {
                  if (sequence !== fileSequence.current) return;
                  try {
                    const parsed = parsePlugin(JSON.parse(text));
                    setPending(parsed.ok ? parsed.manifest : null);
                    setError(parsed.ok ? "" : parsed.error);
                  } catch {
                    setPending(null);
                    setReview(null);
                    setError("invalid_plugin");
                  }
                })
                .catch(() => {
                  if (sequence === fileSequence.current) setError("invalid_plugin");
                });
            }}
          />
        </label>
        {error && <p role="alert">{t("Not done: {code}", { code: error })}</p>}
        {pending && (
          <div className="rounded-md border p-2">
            <p>
              <strong>{pending.name}</strong> {pending.version} · {pending.publisher}
            </p>
            <p>{pending.description}</p>
            <p>
              {t("Tools it may use: {tools}", {
                tools: pending.permissions.join(", ") || t("none"),
              })}
            </p>
            {!!pending.dependencies?.length && (
              <p>
                {t("Pinned dependencies")}:{" "}
                {pending.dependencies.map((d) => `${d.key}@${d.version} (${d.digest})`).join(", ")}
              </p>
            )}
            {(!review || review.dependencyIssues.length > 0) && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !canWrite}
                onClick={() => void run(() => inspect(pending, fileSequence.current))}
              >
                {t("Inspect package execution and permissions")}
              </Button>
            )}
            {review && (
              <>
                <ProvenanceLabel value={review.provenance} />
                {review.currentVersion && (
                  <p>
                    {t("Installed version")}: {review.currentVersion} → {pending.version}
                  </p>
                )}
                <p>
                  {t("New permissions")}: {review.permissionsAdded.join(", ") || t("none")}
                </p>
                <p>
                  {t("Removed permissions")}: {review.permissionsRemoved.join(", ") || t("none")}
                </p>
              </>
            )}
            {!!review?.dependencyIssues.length && (
              <p role="alert">
                {t("Unresolved dependencies")}: {review.dependencyIssues.join(", ")}
              </p>
            )}
            {review && (
              <pre className="overflow-auto whitespace-pre-wrap break-all text-xs">
                {JSON.stringify(review.skills, null, 2)}
              </pre>
            )}
            <Button
              size="sm"
              disabled={
                busy ||
                !canWrite ||
                !review ||
                !review.provenance ||
                review.provenance.status === "blocked" ||
                !!review.dependencyIssues.length
              }
              onClick={() =>
                act(async () => {
                  if (!review) return;
                  await marketplaceService.install(pending, review.reviewDigest);
                  setPending(null);
                  setReview(null);
                })
              }
            >
              {review?.currentVersion
                ? t("Allow and activate reviewed version")
                : t("Allow and install")}
            </Button>
          </div>
        )}
        {list?.length === 0 && <p>{t("No packages installed.")}</p>}
        {list?.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
            <span>
              <strong>{p.name}</strong> {p.version} · {p.publisher}
              <span className="block break-all text-xs">
                {p.key} · SHA-256: {p.digest}
              </span>
              <ProvenanceLabel value={p.provenance} />
              {!!p.dependencies.length && (
                <span className="block text-xs">
                  {t("Pinned dependencies")}:{" "}
                  {p.dependencies.map((d) => `${d.key}@${d.version}`).join(", ")}
                </span>
              )}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || (!p.enabled && (!canWrite || p.provenance?.status === "blocked"))}
              onClick={() =>
                p.enabled
                  ? act(() => marketplaceService.disable(p.id))
                  : reviewVersion(p.id, p.version)
              }
            >
              {p.enabled ? t("Switch off") : t("Switch on")}
            </Button>
            {p.versions.length > 1 && (
              <select
                className="rounded-md border bg-background p-2"
                aria-label={t("Return to another version")}
                value=""
                disabled={busy || !canWrite}
                onChange={(e) => e.target.value && reviewVersion(p.id, e.target.value)}
              >
                <option value="">{t("Return to another version")}</option>
                {p.versions
                  .filter((v) => v !== p.version)
                  .map((v) => (
                    <option key={v}>{v}</option>
                  ))}
              </select>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

function ProvenanceLabel({ value }: { value: Provenance | undefined }) {
  const { t } = useI18n();
  if (value?.status === "verified")
    return (
      <span className="block text-sm font-medium text-primary-text">
        {t("Publisher signature verified")} · {value.keyId}
      </span>
    );
  if (value?.status === "unsigned")
    return (
      <span className="block text-xs text-muted-foreground">
        {t("Unsigned package — publisher not verified.")}
      </span>
    );
  return (
    <span role="alert" className="block text-xs text-destructive">
      {t("Publisher verification blocked")}
      {value?.status === "blocked" ? ": " + value.reason : ""}
    </span>
  );
}
