import { useState } from "react";
import { Button } from "@/components/ui/button";
import { parsePlugin, type PluginDependency, type PluginManifest } from "@/domain/workflow/plugin";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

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
  const [list, setList] = useState<Installed[] | null>(null);
  const [pending, setPending] = useState<PluginManifest | null>(null);
  const [error, setError] = useState("");
  const [review, setReview] = useState<{
    reviewDigest: string;
    skills: unknown[];
    dependencyIssues: string[];
  } | null>(null);
  const load = async () => setList((await callApi("plugins")).plugins);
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
        <label className="grid gap-1">
          {t("Open a package file")}
          <input
            type="file"
            accept="application/json,.json"
            disabled={busy || !canWrite}
            onChange={(e) => {
              setReview(null);
              setPending(null);
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file || file.size > 64_000) return setError(file ? "invalid_plugin" : "");
              void file.text().then((text) => {
                try {
                  const parsed = parsePlugin(JSON.parse(text));
                  setPending(parsed.ok ? parsed.manifest : null);
                  setError(parsed.ok ? "" : parsed.error);
                } catch {
                  setPending(null);
                  setReview(null);
                  setError("invalid_plugin");
                }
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
                onClick={() =>
                  void run(async () =>
                    setReview(await callApi("plugins/inspect", { manifest: pending })),
                  )
                }
              >
                {t("Inspect package execution and permissions")}
              </Button>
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
              disabled={busy || !canWrite || !review || !!review.dependencyIssues.length}
              onClick={() =>
                act(async () => {
                  await callApi("plugins", {
                    manifest: pending,
                    permissions: pending.permissions,
                    reviewDigest: review?.reviewDigest,
                  });
                  setPending(null);
                })
              }
            >
              {t("Allow and install")}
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
              disabled={busy}
              onClick={() =>
                act(() => callApi(`plugins/${p.id}/${p.enabled ? "disable" : "enable"}`, {}))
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
                onChange={(e) =>
                  e.target.value &&
                  act(() => callApi(`plugins/${p.id}/rollback`, { version: e.target.value }))
                }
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
