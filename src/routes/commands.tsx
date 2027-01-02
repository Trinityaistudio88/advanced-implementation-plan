import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Lock, Search, Star } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageHeader, Pill, Section, StateView } from "@/design-system/ui";
import { ACTION_STATE_LABEL, actionTone } from "@/domain/actions";
import {
  COMMAND_CATEGORIES,
  COMMANDS,
  commandById,
  searchCommands,
  type SmartCommand,
} from "@/domain/commands";
import { hasFeature } from "@/domain/entitlements";
import { personalize } from "@/domain/personalization";
import { formatRelative, useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { openCommand } from "@/shell/ui-store";
import { useApp, useLive } from "@/store/store";
import artwork from "@/assets/art/commands.webp.asset.json";

export const Route = createFileRoute("/commands")({
  head: () => ({
    meta: [
      { title: "Commands — TRINITY ONE" },
      {
        name: "description",
        content:
          "One command center for everything your assistant can do: search, preview what will happen and what it needs, then run it.",
      },
      { property: "og:title", content: "Commands — TRINITY ONE" },
      {
        property: "og:description",
        content: "Search, preview and run everything your assistant can do.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Commands,
});

function CommandRow({ command }: { command: SmartCommand }) {
  const { t } = useI18n();
  const tier = useApp((s) => s.license.tier);
  const favorite = useApp((s) => s.commandFavorites.includes(command.id));
  const locked = Boolean(command.feature && !hasFeature(tier, command.feature));
  return (
    <li className="relative grid">
      <button
        type="button"
        onClick={() => openCommand(command.id)}
        className="surface grid min-h-20 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4 pl-5 pr-14 text-left transition-colors hover:border-primary/50"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{t(command.label)}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">{t(command.preview)}</span>
        </span>
        {locked ? (
          <Lock className="size-4 text-muted-foreground" aria-label={t("Locked")} />
        ) : (
          <ArrowRight className="size-4 text-primary-text" aria-hidden />
        )}
      </button>
      <button
        type="button"
        aria-pressed={favorite}
        aria-label={
          favorite
            ? t("Remove {name} from favorites", { name: t(command.label) })
            : t("Add {name} to favorites", { name: t(command.label) })
        }
        onClick={() => services.commands.toggleFavorite(command.id)}
        className="absolute inset-y-0 right-1 flex w-11 cursor-pointer items-center justify-center rounded-2xl text-muted-foreground transition-colors hover:text-foreground"
      >
        <Star className={cn("size-4", favorite && "fill-primary text-primary")} aria-hidden />
      </button>
    </li>
  );
}

function Group({ title, commands }: { title: string; commands: SmartCommand[] }) {
  if (commands.length === 0) return null;
  return (
    <Section title={title}>
      <ul className="grid gap-3 lg:grid-cols-2">
        {commands.map((c) => (
          <CommandRow key={c.id} command={c} />
        ))}
      </ul>
    </Section>
  );
}

function Commands() {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState("");
  const tier = useApp((s) => s.license.tier);
  const objectives = useApp((s) => s.preferences.objectives);
  const recent = useApp((s) => s.commandRecent);
  const favorites = useApp((s) => s.commandFavorites);
  const actions = useApp((s) => s.actions);
  const pick = (ids: readonly string[]) =>
    ids.map((id) => commandById(id)).filter((c): c is SmartCommand => c !== undefined);
  const suggested = useMemo(
    () =>
      pick(personalize(objectives, tier, (id) => commandById(id)?.feature).commands).slice(0, 4),
    [objectives, tier],
  );
  const live = useLive();
  const results = searchCommands(query, t);
  const searching = query.trim().length > 0;

  return (
    <>
      <PageHeader
        art={artwork.url}
        eyebrow={t("Commands")}
        title={t("Ask for anything")}
        demo={!live}
        description={t(
          live
            ? "Pick a request and Trinity answers it in your chat. Nothing is changed without you."
            : "Every command shows what it will do and what it needs before it runs. In this release each one works only on the sample data stored in this browser.",
        )}
      />
      <div className="relative mb-8">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          aria-label={t("Search commands")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("Search commands")}
          className="h-14 rounded-full pl-11"
        />
      </div>

      {searching ? (
        results.length === 0 ? (
          <StateView
            kind="empty"
            title={t("No command matches")}
            description={t("Try another word, or ask in your own words on Home.")}
          />
        ) : (
          <Group title={t("Results")} commands={results} />
        )
      ) : (
        <>
          <Group title={t("Favorites")} commands={pick(favorites)} />
          <Group title={t("Suggested for you")} commands={suggested} />
          <Group title={t("Recently used")} commands={pick(recent)} />
          {COMMAND_CATEGORIES.map((category) => (
            <Group
              key={category}
              title={t(category)}
              commands={COMMANDS.filter((c) => c.category === category)}
            />
          ))}
        </>
      )}

      <Section
        title={t("Latest results")}
        action={
          <Link
            to="/actions"
            search={{ tab: "timeline" }}
            className="inline-flex min-h-6 items-center text-sm text-primary-text"
          >
            {t("Open timeline")}
          </Link>
        }
      >
        {actions.length === 0 ? (
          <StateView
            kind="empty"
            title={t("Nothing has run yet")}
            description={t("Run a command and its result appears here with its evidence.")}
          />
        ) : (
          <ul className="grid">
            {actions.slice(0, 5).map((a) => (
              <li
                key={a.id}
                className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-hairline py-2 text-sm last:border-b-0"
              >
                <span className="truncate">{t(a.title)}</span>
                <Pill tone={actionTone(a.status)}>{t(ACTION_STATE_LABEL[a.status])}</Pill>
                <span className="text-xs text-muted-foreground">
                  {formatRelative(a.updatedAt, lang)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
