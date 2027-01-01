import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Download, Lock, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CATEGORY_META, CYCLE, downloadText } from "@/brain/meta";
import { MemoryCard } from "@/brain/MemoryCard";
import { MemoryDrawer } from "@/brain/MemoryDrawer";
import {
  DemoTag,
  PageHeader,
  Pill,
  ProgressBar,
  Section,
  SettingRow,
  StateView,
  Surface,
  TabStrip,
} from "@/design-system/ui";
import { activeScope, inScope } from "@/domain/context";
import { canUseMemoryCategory } from "@/domain/entitlements";
import {
  memoryOrigin,
  ORIGIN_LABEL,
  searchMemories,
  splitByStatus,
  type MemoryOrigin,
} from "@/domain/memory";
import { MEMORY_CATEGORIES, type MemoryCategory } from "@/domain/types";
import { formatDate, formatRelative, useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { openUpgrade } from "@/shell/ui-store";
import { useApp } from "@/store/store";

const TABS = ["memories", "suggestions", "learning", "controls"] as const;
type Tab = (typeof TABS)[number];
import artwork from "@/assets/art/brain.webp.asset.json";

export const Route = createFileRoute("/brain")({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } => {
    const tab = search["tab"];
    return TABS.includes(tab as Tab) && tab !== "memories" ? { tab: tab as Tab } : {};
  },
  head: () => ({
    meta: [
      { title: "Personal Brain — TRINITY ONE" },
      {
        name: "description",
        content:
          "See, correct and control everything your assistant remembers. Confirmed facts and inferred preferences are always kept apart.",
      },
      { property: "og:title", content: "Personal Brain — TRINITY ONE" },
      {
        property: "og:description",
        content: "See, correct and control everything your assistant remembers.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Brain,
});

function Brain() {
  const { t } = useI18n();
  const { tab = "memories" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const scope = useApp((s) => activeScope(s.context));
  const suggestions = useApp((s) => s.memorySuggestions);
  const pendingCount = inScope(suggestions, scope).length;
  const paused = useApp((s) => s.learning.paused);

  return (
    <>
      <PageHeader
        art={artwork.url}
        eyebrow={t("Personal Brain")}
        title={t("Your intelligence belongs to you")}
        description={t(
          "Everything your assistant remembers is here to view, correct, export or delete. Facts you confirmed are kept apart from things it only inferred.",
        )}
        actions={paused ? <Pill tone="warning">{t("Learning paused")}</Pill> : undefined}
      />
      <TabStrip
        label={t("Brain sections")}
        value={tab}
        onChange={(id) => void navigate({ to: ".", search: id === "memories" ? {} : { tab: id } })}
        tabs={[
          { id: "memories", label: t("Memories") },
          { id: "suggestions", label: t("Pending suggestions"), count: pendingCount },
          { id: "learning", label: t("Learning") },
          { id: "controls", label: t("Controls") },
        ]}
      />
      {tab === "memories" ? <Memories /> : null}
      {tab === "suggestions" ? <Suggestions /> : null}
      {tab === "learning" ? <Learning /> : null}
      {tab === "controls" ? <Controls /> : null}
    </>
  );
}

const ORIGIN_FILTERS: (MemoryOrigin | "all")[] = [
  "all",
  "confirmed_fact",
  "user_supplied",
  "authorized_source",
  "inferred",
  "outdated",
];

function Memories() {
  const { t, lang } = useI18n();
  const scope = useApp((s) => activeScope(s.context));
  const all = useApp((s) => s.memories);
  const tier = useApp((s) => s.license.tier);
  const [category, setCategory] = useState<MemoryCategory | "all">("all");
  const [origin, setOrigin] = useState<MemoryOrigin | "all">("all");
  const [view, setView] = useState<"active" | "recent" | "archived">("active");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [details, setDetails] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => setNow(Date.now()), []);

  const scoped = inScope(all, scope);
  const week = now - 7 * 24 * 3600000;
  const list = searchMemories(scoped, query, lang)
    .filter((m) => category === "all" || m.category === category)
    .filter((m) => (view === "archived" ? m.archived : !m.archived))
    .filter((m) => view !== "recent" || new Date(m.updatedAt).getTime() >= week)
    .filter((m) => origin === "all" || memoryOrigin(m, now) === origin)
    .sort((a, c) => c.updatedAt.localeCompare(a.updatedAt));
  const { confirmed, inferred } = splitByStatus(list);
  const meta = category === "all" ? null : CATEGORY_META[category];
  const allowed = category === "all" || canUseMemoryCategory(tier, category);
  const filtered = query.trim() !== "" || origin !== "all" || view !== "active";
  const cards = (items: typeof list) => (
    <div className="grid gap-3">
      {items.map((m) => (
        <MemoryCard key={m.id} memory={m} onDetails={setDetails} />
      ))}
    </div>
  );

  return (
    <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav
        aria-label={t("Memory categories")}
        className="no-scrollbar -mx-5 flex gap-1.5 overflow-x-auto px-5 lg:mx-0 lg:grid lg:content-start lg:gap-0.5 lg:px-0"
      >
        {(["all", ...MEMORY_CATEGORIES] as const).map((c) => {
          const count = scoped.filter(
            (m) => (c === "all" || m.category === c) && !m.archived,
          ).length;
          const locked = c !== "all" && !canUseMemoryCategory(tier, c);
          return (
            <button
              key={c}
              type="button"
              aria-current={category === c ? "true" : undefined}
              onClick={() => setCategory(c)}
              className={cn(
                "grid min-h-11 shrink-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors",
                category === c
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {c === "all" ? t("Everything") : t(CATEGORY_META[c].label)}
              {locked ? (
                <Lock className="size-3.5" aria-label={t("Locked")} />
              ) : (
                <span className="text-xs">{count}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="min-w-0">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            aria-label={t("Search memories")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search memories")}
            className="h-11 pl-11"
          />
        </div>
        <div role="group" aria-label={t("Show")} className="mt-3 flex flex-wrap gap-1.5">
          {(
            [
              ["active", "Current"],
              ["recent", "Recently updated"],
              ["archived", "Archived"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={cn(
                "min-h-9 cursor-pointer rounded-full border px-3 text-sm transition-colors",
                view === id
                  ? "border-primary bg-primary/10"
                  : "border-border text-muted-foreground",
              )}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <div
          role="group"
          aria-label={t("Where it came from")}
          className="mt-2 flex flex-wrap gap-1.5"
        >
          {ORIGIN_FILTERS.map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={origin === o}
              onClick={() => setOrigin(o)}
              className={cn(
                "min-h-9 cursor-pointer rounded-full border px-3 text-sm transition-colors",
                origin === o
                  ? "border-primary bg-primary/10"
                  : "border-border text-muted-foreground",
              )}
            >
              {o === "all" ? t("Any origin") : t(ORIGIN_LABEL[o])}
            </button>
          ))}
        </div>

        {meta ? (
          <>
            <h2 className="mt-8 text-lg font-semibold">{t(meta.label)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t(meta.description)}</p>
          </>
        ) : null}

        {category === "all" ? null : !allowed ? (
          <div className="mt-6 surface p-6">
            <p className="text-sm font-medium">{t("Advanced memory is part of TRINITY ONE PRO")}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t(
                "Existing memories in this category are kept and stay yours. Adding new ones needs PRO.",
              )}
            </p>
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => openUpgrade("memory.advanced")}
            >
              {t("See what {tier} adds", { tier: "PRO" })}
            </Button>
          </div>
        ) : (
          <form
            className="mt-6 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              const result = services.memory.add({ category, content: draft.trim(), scope });
              if (result.ok) setDraft("");
            }}
          >
            <Input
              aria-label={t("Add a memory")}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t("Tell Trinity something to remember…")}
              className="h-11"
            />
            <Button type="submit" variant="secondary" disabled={!draft.trim()}>
              <Plus aria-hidden />
              {t("Add")}
            </Button>
          </form>
        )}

        <div className="mt-8 grid gap-8">
          {list.length === 0 ? (
            <StateView
              kind="empty"
              title={filtered ? t("Nothing matches") : t("Nothing stored here yet")}
              description={
                filtered
                  ? t("Try another word or remove a filter.")
                  : t("Facts you state or approve appear here.")
              }
            />
          ) : view === "archived" ? (
            cards(list)
          ) : (
            <>
              {confirmed.length > 0 ? (
                <div>
                  <h3 className="eyebrow mb-3">{t("Facts")}</h3>
                  {cards(confirmed)}
                </div>
              ) : null}
              {inferred.length > 0 ? (
                <div>
                  <h3 className="eyebrow mb-1">{t("Inferred by Trinity")}</h3>
                  <p className="mb-3 text-sm text-muted-foreground">
                    {t(
                      "Unverified guesses. Confirm them to make them facts, or reject them to remove them.",
                    )}
                  </p>
                  {cards(inferred)}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
      <MemoryDrawer memoryId={details} onClose={() => setDetails(null)} />
    </div>
  );
}

function Suggestions() {
  const { t, tx, lang } = useI18n();
  const scope = useApp((s) => activeScope(s.context));
  const suggestions = inScope(
    useApp((s) => s.memorySuggestions),
    scope,
  );

  const accept = (id: string) => {
    const result = services.memory.acceptSuggestion(id);
    if (result.ok) toast.success(t("Saved as a confirmed memory"));
    else if (result.error === "paused")
      toast.error(t("Learning is paused or turned off for this category"), {
        description: t("Change it under Controls to accept this suggestion."),
      });
    else openUpgrade("memory.advanced");
  };

  if (suggestions.length === 0)
    return (
      <StateView
        kind="empty"
        title={t("No pending suggestions")}
        description={t(
          "When Trinity thinks something is worth remembering, it asks you here first.",
        )}
      />
    );
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {suggestions.map((s) => (
        <article key={s.id} className="surface p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Pill tone="warning">{t(ORIGIN_LABEL.suggestion)}</Pill>
            <Pill>{t(CATEGORY_META[s.category].label)}</Pill>
            <span className="text-xs text-muted-foreground">
              {formatRelative(s.createdAt, lang)}
            </span>
          </div>
          <p className="text-[0.9375rem] leading-relaxed">{tx(s.content)}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {t("Why")}: {tx(s.reason)}
          </p>
          <div className="mt-4 flex gap-2">
            <Button size="sm" onClick={() => accept(s.id)}>
              {t("Remember this")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => services.memory.dismissSuggestion(s.id)}
            >
              {t("Don't remember")}
            </Button>
          </div>
        </article>
      ))}
    </div>
  );
}

function Learning() {
  const { t, tx, lang } = useI18n();
  const scope = useApp((s) => activeScope(s.context));
  const activity = inScope(
    useApp((s) => s.activity),
    scope,
  ).filter((a) => a.kind === "learning" || a.kind === "memory");
  const goals = inScope(
    useApp((s) => s.items),
    scope,
  ).filter((i) => i.category === "goals" && i.status === "open");
  const memories = inScope(
    useApp((s) => s.memories),
    scope,
  ).filter((m) => !m.archived);
  const feedback = useApp((s) => s.feedback);
  const up = feedback.filter((f) => f.rating === "up" && !f.correction).length;
  const down = feedback.filter((f) => f.rating === "down" && !f.correction).length;
  const corrections = feedback.filter((f) => f.correction);

  return (
    <>
      <Section
        title={t("How your assistant learns")}
        description={t(
          "The cycle the product is designed around. In this release, only the steps you trigger yourself are real.",
        )}
      >
        <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {CYCLE.map((step, i) => (
            <li key={step.name} className="surface p-4">
              <p className="eyebrow text-primary-text">{String(i + 1).padStart(2, "0")}</p>
              <p className="font-display mt-2 text-lg uppercase">{t(step.name)}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {t(step.description)}
              </p>
            </li>
          ))}
        </ol>
      </Section>

      <div className="grid gap-x-8 lg:grid-cols-2">
        <Section title={t("Learning activity")} action={<DemoTag>{t("Sample data")}</DemoTag>}>
          {activity.length === 0 ? (
            <StateView kind="empty" title={t("No learning activity yet")} />
          ) : (
            <ul className="grid">
              {activity.slice(0, 8).map((a) => (
                <li
                  key={a.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-hairline py-3 last:border-b-0"
                >
                  <span className="text-sm leading-relaxed">{tx(a.text)}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatRelative(a.at, lang)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t("Goal progress")} description={t("Progress you recorded yourself.")}>
          {goals.length === 0 ? (
            <StateView kind="empty" title={t("No goals yet.")} />
          ) : (
            <ul className="grid gap-4">
              {goals.map((g) => (
                <li key={g.id}>
                  <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate">{tx(g.title)}</span>
                    <span className="text-muted-foreground">{g.progress ?? 0}%</span>
                  </div>
                  <ProgressBar value={g.progress ?? 0} label={tx(g.title)} />
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title={t("Knowledge freshness")}
          description={t("When each kind of memory was last updated.")}
        >
          <ul className="grid">
            {MEMORY_CATEGORIES.map((c) => {
              const latest = memories
                .filter((m) => m.category === c)
                .map((m) => m.updatedAt)
                .sort()
                .at(-1);
              return (
                <li
                  key={c}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-hairline py-3 text-sm last:border-b-0"
                >
                  <span>{t(CATEGORY_META[c].label)}</span>
                  <span className="text-muted-foreground">
                    {latest
                      ? formatDate(latest, lang, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })
                      : t("Nothing stored")}
                  </span>
                </li>
              );
            })}
          </ul>
        </Section>

        <Section
          title={t("Your feedback")}
          description={t(
            "Counted from the ratings you gave in conversations. No score is invented.",
          )}
        >
          <dl className="grid grid-cols-3 gap-4">
            {(
              [
                [up, t("Helpful")],
                [down, t("Not helpful")],
                [corrections.length, t("Corrections")],
              ] as const
            ).map(([value, label]) => (
              <div key={label} className="surface p-4">
                <dd className="font-display text-2xl">{value}</dd>
                <dt className="mt-1 text-xs text-muted-foreground">{label}</dt>
              </div>
            ))}
          </dl>
          <h3 className="eyebrow mb-2 mt-6">{t("Recent corrections")}</h3>
          {corrections.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("Correct a reply in a conversation and it will be listed here.")}
            </p>
          ) : (
            <ul className="grid gap-2">
              {corrections.slice(0, 5).map((f) => (
                <li key={f.id} className="text-sm leading-relaxed">
                  “{f.correction}”{" "}
                  <span className="text-xs text-muted-foreground">
                    · {formatRelative(f.at, lang)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section title={t("Suggested preferences and workflow improvements")}>
        <StateView
          kind="disconnected"
          title={t("Not available in the demonstration")}
          description={t(
            "Improvement proposals need the learning engine, which is not connected yet. Pending memory suggestions show how they will be presented.",
          )}
        />
      </Section>
    </>
  );
}

function Controls() {
  const { t } = useI18n();
  const learning = useApp((s) => s.learning);
  const total = useApp((s) => s.memories.length);
  const [category, setCategory] = useState<MemoryCategory>("episodic");

  const exportData = () => {
    const file = services.memory.exportData();
    downloadText(file.filename, file.content);
    toast.success(t("Export downloaded"), { description: file.filename });
  };

  return (
    <div className="grid gap-x-8 lg:grid-cols-2">
      <Section title={t("Learning")}>
        <Surface>
          <SettingRow
            htmlFor="pause-learning"
            title={t("Pause learning")}
            description={t("Nothing new is remembered while paused. Existing memories are kept.")}
            control={
              <Switch
                id="pause-learning"
                checked={learning.paused}
                onCheckedChange={(v) => services.memory.setPaused(v)}
              />
            }
          />
          {MEMORY_CATEGORIES.map((c) => (
            <SettingRow
              key={c}
              htmlFor={`learn-${c}`}
              title={t(CATEGORY_META[c].label)}
              description={t(CATEGORY_META[c].description)}
              control={
                <Switch
                  id={`learn-${c}`}
                  disabled={learning.paused}
                  checked={!learning.disabledCategories.includes(c)}
                  onCheckedChange={(v) => services.memory.setCategoryEnabled(c, v)}
                />
              }
            />
          ))}
        </Surface>
      </Section>

      <div>
        <Section
          title={t("Export your data")}
          description={t(
            "A file with your memories, workspace items, automations and conversations from this browser.",
          )}
        >
          <Button variant="secondary" onClick={exportData}>
            <Download aria-hidden />
            {t("Download export")}
          </Button>
        </Section>

        <Section
          title={t("Clear selected memories")}
          description={t("Removes every memory in one category, in all contexts.")}
        >
          <div className="mb-4 flex flex-wrap gap-1.5">
            {MEMORY_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
                className={cn(
                  "min-h-9 cursor-pointer rounded-full border px-3 text-sm transition-colors",
                  category === c
                    ? "border-primary bg-primary/10"
                    : "border-border text-muted-foreground",
                )}
              >
                {t(CATEGORY_META[c].label)}
              </button>
            ))}
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline">
                {t("Clear {category}", { category: t(CATEGORY_META[category].label) })}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t("Clear {category}?", { category: t(CATEGORY_META[category].label) })}
                </AlertDialogTitle>
                <AlertDialogDescription>{t("This cannot be undone.")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() =>
                    toast(t("{n} memories removed", { n: services.memory.clearCategory(category) }))
                  }
                >
                  {t("Clear")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </Section>

        <Section
          title={t("Delete stored intelligence")}
          description={t(
            "Removes all {n} memories and pending suggestions. Your account and settings stay.",
            { n: total },
          )}
        >
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">{t("Delete all memories")}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t("Delete everything your assistant remembers?")}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {t("This cannot be undone. Consider downloading an export first.")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    services.memory.deleteAll();
                    toast(t("All memories deleted"));
                  }}
                >
                  {t("Delete all memories")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </Section>
      </div>
    </div>
  );
}
