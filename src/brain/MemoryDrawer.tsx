import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, Check, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { ConfidenceTag, Pill, SettingRow } from "@/design-system/ui";
import { maxBusinesses } from "@/domain/entitlements";
import { memoryOrigin, ORIGIN_LABEL, ORIGIN_WHY } from "@/domain/memory";
import { PERSONAL_SCOPE, type MemoryRecord } from "@/domain/types";
import { formatDate, useI18n } from "@/i18n";
import { services } from "@/services";
import { useApp } from "@/store/store";
import { CATEGORY_META } from "./meta";

const RETENTION = {
  until_deleted: "Kept until you delete it",
  review_yearly: "Trinity asks you to review it once a year",
} as const;
const CONSENT = {
  explicit: "You agreed to keep this",
  pending: "Waiting for your decision",
} as const;

/** Everything about one memory: where it came from, why it is kept and every control over it. */
export function MemoryDrawer({
  memoryId,
  onClose,
}: {
  memoryId: string | null;
  onClose: () => void;
}) {
  const { t, tx, lang } = useI18n();
  const memory = useApp((s) => s.memories.find((m) => m.id === memoryId));
  const businesses = useApp((s) => s.businesses);
  const tier = useApp((s) => s.license.tier);
  const [now, setNow] = useState(0);
  useEffect(() => setNow(Date.now()), [memoryId]);
  // Keeps the last memory on screen while the drawer closes.
  const [shown, setShown] = useState<MemoryRecord | undefined>(memory);
  useEffect(() => {
    if (memory) setShown(memory);
  }, [memory]);
  const m = memory ?? shown;
  const origin = m ? memoryOrigin(m, now) : "confirmed_fact";
  const day = (iso: string) =>
    formatDate(iso, lang, { year: "numeric", month: "short", day: "numeric" });
  const scopes = [
    { id: PERSONAL_SCOPE, name: t("Personal") },
    ...businesses.slice(0, maxBusinesses(tier)).map((b) => ({ id: b.id, name: b.name })),
  ];
  const act = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <Sheet
      open={Boolean(memory)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        {m ? (
          <>
            <SheetHeader className="text-left">
              <div className="mb-2 flex flex-wrap gap-2">
                <Pill tone={origin === "inferred" || origin === "outdated" ? "warning" : "success"}>
                  {t(ORIGIN_LABEL[origin])}
                </Pill>
                <Pill>{t(CATEGORY_META[m.category].label)}</Pill>
                {m.sensitive ? <Pill tone="primary">{t("Sensitive")}</Pill> : null}
              </div>
              <SheetTitle className="text-lg leading-snug">{tx(m.content)}</SheetTitle>
              <SheetDescription className="sr-only">{t("Memory details")}</SheetDescription>
            </SheetHeader>

            <div className="mt-6 grid gap-6 px-4 pb-8">
              <div className="rounded-2xl border border-border p-4">
                <p className="eyebrow mb-2">{t("Why does Trinity remember this?")}</p>
                <p className="text-sm leading-relaxed">{t(ORIGIN_WHY[origin])}</p>
              </div>

              <dl className="grid gap-3 text-sm">
                {(
                  [
                    [t("Source"), tx(m.source)],
                    [t("Workspace"), scopes.find((x) => x.id === m.scope)?.name ?? t("Business")],
                    [t("Last updated"), day(m.updatedAt)],
                    [t("Last reviewed by you"), m.reviewedAt ? day(m.reviewedAt) : t("Never")],
                    [t("Your consent"), t(CONSENT[m.consent])],
                    [t("How long it is kept"), t(RETENTION[m.retention])],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
                <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3">
                  <dt className="text-xs text-muted-foreground">{t("Confidence")}</dt>
                  <dd>
                    <ConfidenceTag value={m.confidence} />
                  </dd>
                </div>
              </dl>

              <SettingRow
                htmlFor="mem-sensitive"
                title={t("Sensitive")}
                description={t("Labelled wherever it appears and kept out of suggestions.")}
                control={
                  <Switch
                    id="mem-sensitive"
                    checked={m.sensitive}
                    onCheckedChange={(v) => services.memory.setSensitive(m.id, v)}
                  />
                }
              />

              <div>
                <p className="eyebrow mb-3">{t("Move to a workspace")}</p>
                <div className="flex flex-wrap gap-2">
                  {scopes.map((x) => (
                    <Button
                      key={x.id}
                      size="sm"
                      variant={x.id === m.scope ? "secondary" : "outline"}
                      disabled={x.id === m.scope}
                      onClick={() => {
                        if (services.memory.move(m.id, x.id).ok) {
                          toast(t("Moved to {name}", { name: x.name }));
                          onClose();
                        }
                      }}
                    >
                      {x.name}
                    </Button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("A memory lives in one workspace. It is moved only when you ask.")}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {m.provenance === "inferred" ? (
                  <>
                    <Button size="sm" onClick={() => services.memory.confirm(m.id)}>
                      <Check aria-hidden />
                      {t("Confirm")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => act(() => services.memory.reject(m.id))}
                    >
                      <X aria-hidden />
                      {t("Reject")}
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant={origin === "outdated" ? "default" : "outline"}
                    onClick={() => {
                      services.memory.review(m.id);
                      toast(t("Marked as still true"));
                    }}
                  >
                    <Check aria-hidden />
                    {t("Still true")}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => services.memory.archive(m.id, !m.archived)}
                >
                  {m.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                  {m.archived ? t("Restore") : t("Archive")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => act(() => services.memory.remove(m.id))}
                >
                  <Trash2 aria-hidden />
                  {t("Forget")}
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
