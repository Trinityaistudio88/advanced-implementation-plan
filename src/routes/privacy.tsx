import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Download, ShieldCheck } from "lucide-react";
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
import { CATEGORY_META, downloadText } from "@/brain/meta";
import {
  ChoiceChip,
  PageHeader,
  Section,
  SettingRow,
  StateView,
  Surface,
} from "@/design-system/ui";
import { SENSITIVE_KINDS } from "@/domain/approvals";
import { MEMORY_CATEGORIES, type ActionKind } from "@/domain/types";
import { formatRelative, useI18n } from "@/i18n";
import { Gate } from "@/licensing/Gate";
import { AutonomyPicker } from "@/personalization/pickers";
import { Devices } from "@/security/Devices";
import { services } from "@/services";
import { PauseControl } from "@/shell/PauseControl";
import { LiveSessions } from "@/integrations/LiveSessions";
import { useApp, useLive } from "@/store/store";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy & autonomy — TRINITY ONE" },
      {
        name: "description",
        content:
          "You decide what your assistant may know and do: permissions, autonomy boundaries, action history, devices, export and deletion, and an emergency pause.",
      },
      { property: "og:title", content: "Privacy & autonomy — TRINITY ONE" },
      {
        property: "og:description",
        content: "Full control over what your assistant may know and do.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Privacy,
});

const SENSITIVE_LABEL: Record<ActionKind, string> = {
  purchase: "Purchases",
  transfer: "Financial transfers",
  message: "Consequential communications",
  access_change: "Access changes",
  irreversible: "Irreversible operations",
  draft: "",
  organize: "",
  reminder: "",
};

function Privacy() {
  const live = useLive();
  return live ? <LivePrivacy /> : <DemoPrivacy />;
}

function LivePrivacy() {
  const { t } = useI18n();
  const paused = useApp((s) => s.paused);
  return (
    <>
      <PageHeader
        eyebrow={t("Privacy & autonomy")}
        title={t("You are in control")}
        description={t(
          "Manage actual account sessions, the emergency pause, and authorized actions.",
        )}
      />
      <Surface className="mb-6 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div>
          <p className="font-semibold">
            {paused ? t("Emergency pause is on") : t("Stop everything with one tap")}
          </p>
          <p className="text-sm text-muted-foreground">
            {t(
              "New autonomous work is blocked when paused. Already dispatched external actions may still finish.",
            )}
          </p>
        </div>
        <PauseControl variant="full" className="sm:w-52" />
      </Surface>
      <Section title={t("Active sessions")}>
        <LiveSessions />
      </Section>
      <Section title={t("Account controls")}>
        <Surface className="grid gap-3">
          <Link to="/brain" className="text-sm font-medium text-primary-text">
            {t("Memory controls")}
          </Link>
          <Link to="/connections" className="text-sm font-medium text-primary-text">
            {t("Integration permissions")}
          </Link>
          <Link
            to="/actions"
            search={{ view: "tasks" }}
            className="text-sm font-medium text-primary-text"
          >
            {t("Review pending approvals")}
          </Link>
          <Link to="/health" className="text-sm font-medium text-primary-text">
            {t("Usage limits")}
          </Link>
          <Link to="/activity" className="text-sm font-medium text-primary-text">
            {t("Activity history")}
          </Link>
        </Surface>
      </Section>
      <Section title={t("Account data")}>
        <StateView
          kind="empty"
          title={t("Full account export and deletion are not available yet")}
          description={t(
            "Individual memory controls and session revocation are available. This screen does not claim to erase your account.",
          )}
        />
      </Section>
    </>
  );
}

function DemoPrivacy() {
  const { t, tx, lang } = useI18n();
  const navigate = useNavigate();
  const paused = useApp((s) => s.paused);
  const integrations = useApp((s) => s.integrations).filter(
    (i) => i.state === "connected" || i.state === "expired",
  );
  const providers = useApp((s) => s.providers).filter((p) => p.state !== "not_connected");
  const memories = useApp((s) => s.memories);
  const learning = useApp((s) => s.learning);
  const automations = useApp((s) => s.automations).filter((a) => a.enabled);
  const pending = useApp((s) => s.approvals).filter((a) => a.status === "pending").length;
  const activity = useApp((s) => s.activity).slice(0, 5);
  const boundaries = useApp((s) => s.boundaries);

  return (
    <>
      <PageHeader
        eyebrow={t("Privacy & autonomy")}
        title={t("You are in control")}
        description={t(
          "See and change what your assistant may know and do. You can stop all autonomous activity at any moment.",
        )}
      />

      <Surface className="mb-10 grid gap-5 p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div>
          <p className="eyebrow mb-2">{t("Emergency pause")}</p>
          <p className="text-base font-semibold">
            {paused ? t("Everything is stopped") : t("Stop everything with one tap")}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {t(
              "Pausing stops running tasks, blocks approvals and tests, and keeps routines from starting until you resume.",
            )}
          </p>
        </div>
        <PauseControl variant="full" className="sm:w-56" />
      </Surface>

      <div className="grid gap-x-8 lg:grid-cols-2">
        <div>
          <Section title={t("Autonomy")}>
            <AutonomyPicker />
          </Section>

          <Section
            title={t("Autonomy boundaries")}
            description={t("Limits that apply to anything done without asking first.")}
          >
            <Gate feature="autonomy.expanded">
              <Surface>
                <SettingRow
                  htmlFor="b-daily"
                  title={t("Actions per day")}
                  description={t("Routine actions allowed before the assistant asks again.")}
                  control={
                    <Input
                      id="b-daily"
                      type="number"
                      min={0}
                      max={100}
                      className="h-11 w-24"
                      value={boundaries.dailyActions}
                      onChange={(e) =>
                        services.safety.setBoundaries({
                          dailyActions: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                  }
                />
                <SettingRow
                  htmlFor="b-budget"
                  title={t("Monthly spending budget")}
                  description={t(
                    "US dollars. At 0 the assistant can never spend. Purchases still need approval every time.",
                  )}
                  control={
                    <Input
                      id="b-budget"
                      type="number"
                      min={0}
                      step={10}
                      className="h-11 w-24"
                      value={boundaries.monthlyBudget}
                      onChange={(e) =>
                        services.safety.setBoundaries({
                          monthlyBudget: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                  }
                />
                <div className="pt-4">
                  <p className="mb-3 text-sm font-medium">{t("When it may act")}</p>
                  <div className="flex flex-wrap gap-2">
                    <ChoiceChip
                      selected={boundaries.hours === "working"}
                      onClick={() => services.safety.setBoundaries({ hours: "working" })}
                    >
                      {t("Outside quiet hours only")}
                    </ChoiceChip>
                    <ChoiceChip
                      selected={boundaries.hours === "any"}
                      onClick={() => services.safety.setBoundaries({ hours: "any" })}
                    >
                      {t("Any time")}
                    </ChoiceChip>
                  </div>
                </div>
              </Surface>
            </Gate>
          </Section>

          <Section
            title={t("Always needs your approval")}
            description={t("These keep their approval requirement in every autonomy mode.")}
          >
            <ul className="grid gap-2">
              {SENSITIVE_KINDS.map((k) => (
                <li key={k} className="flex items-center gap-2.5 text-sm">
                  <ShieldCheck className="size-4 text-primary-text" aria-hidden />
                  {t(SENSITIVE_LABEL[k])}
                </li>
              ))}
            </ul>
          </Section>

          <Section
            title={t("Authorized routine actions")}
            description={t("Automations that are currently switched on.")}
            action={
              <Link
                to="/actions"
                search={{ tab: "routines" }}
                className="inline-flex min-h-6 items-center text-sm text-primary-text"
              >
                {t("Manage")}
              </Link>
            }
          >
            {automations.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("No automation is enabled.")}</p>
            ) : (
              <Surface>
                {automations.map((a) => (
                  <SettingRow
                    key={a.id}
                    htmlFor={`pr-${a.id}`}
                    title={a.name}
                    description={a.trigger}
                    control={
                      <Switch
                        id={`pr-${a.id}`}
                        checked
                        onCheckedChange={() => services.automation.setEnabled(a.id, false)}
                      />
                    }
                  />
                ))}
              </Surface>
            )}
          </Section>

          <Section title={t("Pending approvals")}>
            <Link
              to="/actions"
              search={{ tab: "approvals" }}
              className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-5 text-sm transition-colors hover:border-primary/50"
            >
              <span>
                {pending > 0
                  ? t("{n} actions are waiting for your approval", { n: pending })
                  : t("Nothing is waiting for you")}
              </span>
              <span className="text-primary-text">{t("Open")}</span>
            </Link>
          </Section>
        </div>

        <div>
          <Section
            title={t("Connected applications and permissions")}
            action={
              <Link
                to="/connections"
                className="inline-flex min-h-6 items-center text-sm text-primary-text"
              >
                {t("Manage")}
              </Link>
            }
          >
            {integrations.length + providers.length === 0 ? (
              <StateView
                kind="empty"
                title={t("Nothing is connected")}
                description={t("Your assistant currently has no access to any outside service.")}
              />
            ) : (
              <ul className="grid gap-2">
                {providers.map((p) => (
                  <li
                    key={p.id}
                    className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {t("AI provider — receives the text of your requests")}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => services.providers.disconnect(p.id)}
                    >
                      {t("Disconnect")}
                    </Button>
                  </li>
                ))}
                {integrations.map((i) => (
                  <li
                    key={i.id}
                    className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{i.name}</p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {tx(i.permissions)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => services.integrations.disconnect(i.id)}
                    >
                      {t("Disconnect")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title={t("Personal data and learning")}
            description={t(
              "What is stored, by category. Switch a category off to stop learning in it.",
            )}
            action={
              <Link
                to="/brain"
                search={{ tab: "controls" }}
                className="inline-flex min-h-6 items-center text-sm text-primary-text"
              >
                {t("All controls")}
              </Link>
            }
          >
            <Surface>
              <SettingRow
                htmlFor="pv-pause"
                title={t("Pause learning")}
                control={
                  <Switch
                    id="pv-pause"
                    checked={learning.paused}
                    onCheckedChange={(v) => services.memory.setPaused(v)}
                  />
                }
              />
              {MEMORY_CATEGORIES.map((c) => (
                <SettingRow
                  key={c}
                  htmlFor={`pv-${c}`}
                  title={t(CATEGORY_META[c].label)}
                  description={t("{n} stored", {
                    n: memories.filter((m) => m.category === c).length,
                  })}
                  control={
                    <Switch
                      id={`pv-${c}`}
                      disabled={learning.paused}
                      checked={!learning.disabledCategories.includes(c)}
                      onCheckedChange={(v) => services.memory.setCategoryEnabled(c, v)}
                    />
                  }
                />
              ))}
            </Surface>
          </Section>

          <Section
            title={t("Action history")}
            action={
              <Link
                to="/activity"
                className="inline-flex min-h-6 items-center text-sm text-primary-text"
              >
                {t("View all")}
              </Link>
            }
          >
            {activity.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("No activity recorded.")}</p>
            ) : (
              <ul className="grid">
                {activity.map((a) => (
                  <li
                    key={a.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-hairline py-3 text-sm last:border-b-0"
                  >
                    <span className="leading-relaxed">{tx(a.text)}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatRelative(a.at, lang)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title={t("Sessions and devices")}
            description={t("Sample devices, apart from this browser.")}
          >
            <Devices />
          </Section>

          <Section title={t("Notification preferences")}>
            <Button asChild variant="secondary">
              <Link to="/notifications">{t("Open notification settings")}</Link>
            </Button>
          </Section>

          <Section title={t("Export and deletion")}>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  const file = services.memory.exportData();
                  downloadText(file.filename, file.content);
                  toast.success(t("Export downloaded"), { description: file.filename });
                }}
              >
                <Download aria-hidden />
                {t("Download export")}
              </Button>
              <Button asChild variant="outline">
                <Link to="/brain" search={{ tab: "controls" }}>
                  {t("Delete memories")}
                </Link>
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive">{t("Delete account")}</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Delete your account?")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t(
                        "Your profile, memories, workspaces, automations and conversations are erased from this browser. In the demonstration the account exists only here. This cannot be undone.",
                      )}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => {
                        void services.auth.deleteAccount().then(() => {
                          toast(t("Account deleted"));
                          void navigate({ to: "/welcome" });
                        });
                      }}
                    >
                      {t("Delete account")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </Section>
        </div>
      </div>
    </>
  );
}
