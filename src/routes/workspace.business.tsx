import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Briefcase, Check, Lock, Pencil, Plus, Trash2 } from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DemoTag, PageHeader, Pill, Section, StateView, Surface } from "@/design-system/ui";
import { maxBusinesses } from "@/domain/entitlements";
import type { Business } from "@/domain/types";
import { useI18n } from "@/i18n";
import { Gate } from "@/licensing/Gate";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { openUpgrade } from "@/shell/ui-store";
import { LiveOperationsBoard } from "@/workspaces/LiveOperationsBoard";
import { LIVE_BUSINESS_ID } from "@/integrations/live/adapter";
import { useApp, useLive } from "@/store/store";
import { BUSINESS_CATEGORIES } from "@/workspaces/categories";
import { ItemBoard } from "@/workspaces/ItemBoard";
import artwork from "@/assets/art/business.webp.asset.json";

export const Route = createFileRoute("/workspace/business")({
  head: () => ({
    meta: [
      { title: "Business — TRINITY ONE" },
      {
        name: "description",
        content:
          "A separate workspace for each business: projects, goals, KPIs, customers, opportunities and briefings, never mixed with your personal life.",
      },
      { property: "og:title", content: "Business — TRINITY ONE" },
      {
        property: "og:description",
        content: "A separate, private workspace for each business you run.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BusinessWorkspace,
});

function BusinessDialog({ business, onClose }: { business: Business | null; onClose: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(business?.name ?? "");
  const [industry, setIndustry] = useState(business?.industry ?? "");
  const [description, setDescription] = useState(business?.description ?? "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {business ? t("Business profile") : t("New business workspace")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Each business keeps its own information. Nothing is shared with your personal context or with another business.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            const input = {
              name: name.trim(),
              industry: industry.trim(),
              description: description.trim(),
            };
            if (business) services.workspace.updateBusiness(business.id, input);
            else {
              const result = services.workspace.addBusiness(input);
              if (!result.ok) {
                openUpgrade("workspace.multiBusiness");
                return;
              }
              services.workspace.setContext({ mode: "business", businessId: result.value.id });
            }
            onClose();
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="biz-name">{t("Business name")}</Label>
            <Input id="biz-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-industry">{t("Industry")}</Label>
            <Input
              id="biz-industry"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-desc">{t("What it does")}</Label>
            <Textarea
              id="biz-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {t("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BusinessWorkspace() {
  const { t } = useI18n();
  const live = useLive();
  return (
    <>
      <PageHeader
        art={artwork.url}
        eyebrow={t("Workspace")}
        title={t("Business")}
        description={
          live
            ? t("Your business tasks, goals and deadlines stay separate from personal items.")
            : t(
                "Each business has its own separate workspace. Personal and business information are never mixed without your explicit authorization.",
              )
        }
      />
      <Gate feature="workspace.business">
        <BusinessContent />
      </Gate>
    </>
  );
}

function BusinessContent() {
  const live = useLive();
  return live ? <LiveBusinessContent /> : <DemoBusinessContent />;
}

function LiveBusinessContent() {
  const { t } = useI18n();
  const context = useApp((s) => s.context);
  if (context.mode !== "business" || context.businessId !== LIVE_BUSINESS_ID)
    return (
      <StateView
        kind="empty"
        title={t("Open your business workspace")}
        action={
          <Button
            onClick={() =>
              services.workspace.setContext({ mode: "business", businessId: LIVE_BUSINESS_ID })
            }
          >
            {t("Open workspace")}
          </Button>
        }
      />
    );
  return <LiveOperationsBoard scope="business" />;
}

function DemoBusinessContent() {
  const { t, tx } = useI18n();
  const businesses = useApp((s) => s.businesses);
  const context = useApp((s) => s.context);
  const tier = useApp((s) => s.license.tier);
  const items = useApp((s) => s.items);
  const [dialog, setDialog] = useState<{ business: Business | null } | null>(null);
  const allowed = maxBusinesses(tier);
  const active =
    context.mode === "business" ? businesses.find((b) => b.id === context.businessId) : undefined;

  const select = (b: Business, index: number) => {
    if (index >= allowed) {
      openUpgrade("workspace.multiBusiness");
      return;
    }
    services.workspace.setContext({ mode: "business", businessId: b.id });
  };
  const add = () => {
    if (businesses.length >= allowed) openUpgrade("workspace.multiBusiness");
    else setDialog({ business: null });
  };

  const scoped = active ? items.filter((i) => i.scope === active.id) : [];
  const open = scoped.filter((i) => i.status === "open");
  const kpis = open.filter((i) => i.category === "kpis");
  const stats: [number, string][] = [
    [open.filter((i) => i.category === "projects").length, t("Projects")],
    [open.filter((i) => i.category === "tasks").length, t("Open tasks")],
    [open.filter((i) => i.category === "customers").length, t("Customers")],
    [open.filter((i) => i.category === "opportunities").length, t("Opportunities")],
  ];

  return (
    <>
      <Section
        title={t("Your businesses")}
        action={
          <Button variant="secondary" size="sm" onClick={add}>
            <Plus aria-hidden />
            {t("Add business")}
          </Button>
        }
      >
        <ul aria-label={t("Your businesses")} className="grid gap-3 sm:grid-cols-2">
          {businesses.map((b, i) => {
            const selected = active?.id === b.id;
            const locked = i >= allowed;
            return (
              <li
                key={b.id}
                aria-current={selected ? "true" : undefined}
                className={cn("surface p-5", selected && "border-primary")}
              >
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
                  <span
                    className={cn(
                      "flex size-10 items-center justify-center rounded-full",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-muted-foreground",
                    )}
                  >
                    {locked ? (
                      <Lock className="size-4" aria-hidden />
                    ) : (
                      <Briefcase className="size-4" aria-hidden />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold">{b.name}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {b.industry || t("No industry set")}
                    </p>
                  </div>
                  {selected ? (
                    <Pill tone="primary">
                      <Check className="size-3" aria-hidden />
                      {t("Active")}
                    </Pill>
                  ) : null}
                </div>
                {b.description ? (
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {b.description}
                  </p>
                ) : null}
                <div className="mt-4 flex flex-wrap gap-1">
                  {!selected ? (
                    <Button size="sm" variant="secondary" onClick={() => select(b, i)}>
                      {locked
                        ? t("Included in {tier}", { tier: "OMNI" })
                        : t("Open this workspace")}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => setDialog({ business: b })}>
                    <Pencil aria-hidden />
                    {t("Profile")}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="ghost">
                        <Trash2 aria-hidden />
                        {t("Delete")}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{t("Delete {name}?", { name: b.name })}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {t(
                            "Everything stored for this business is removed: items, memories, automations and approvals. Your personal context is not affected. This cannot be undone.",
                          )}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => {
                            services.workspace.removeBusiness(b.id);
                            toast(t("Business workspace deleted"));
                          }}
                        >
                          {t("Delete")}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </li>
            );
          })}
          {businesses.length === 0 ? (
            <li className="surface p-6 sm:col-span-2">
              <p className="text-sm font-medium">{t("No business workspace yet")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t(
                  "Create one to keep its projects, customers and goals separate from your personal life.",
                )}
              </p>
              <Button className="mt-4" onClick={add}>
                {t("Add business")}
              </Button>
            </li>
          ) : null}
        </ul>
      </Section>

      {active ? (
        <>
          <Section
            title={t("Overview — {name}", { name: active.name })}
            action={<DemoTag>{t("Sample data")}</DemoTag>}
          >
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {stats.map(([value, label]) => (
                <Surface key={label} className="p-4">
                  <dd className="font-display text-3xl">{value}</dd>
                  <dt className="mt-1 text-xs text-muted-foreground">{label}</dt>
                </Surface>
              ))}
            </dl>
            {kpis.length > 0 ? (
              <dl className="mt-3 grid gap-3 sm:grid-cols-3">
                {kpis.map((k) => (
                  <Surface key={k.id} className="p-4">
                    <dt className="text-xs text-muted-foreground">{tx(k.title)}</dt>
                    <dd className="font-display mt-2 text-2xl">{k.value || "—"}</dd>
                    {k.detail ? (
                      <p className="mt-1 text-xs text-muted-foreground">{tx(k.detail)}</p>
                    ) : null}
                  </Surface>
                ))}
              </dl>
            ) : null}
            <Gate
              feature="business.intelligence"
              fallback={
                <p className="mt-4 text-sm text-muted-foreground">
                  {t("Advanced business intelligence briefings are part of TRINITY ONE OMNI.")}{" "}
                  <button
                    type="button"
                    className="cursor-pointer text-primary-text underline-offset-4 hover:underline"
                    onClick={() => openUpgrade("business.intelligence")}
                  >
                    {t("View plans")}
                  </button>
                </p>
              }
            >
              <Surface className="mt-3">
                <p className="eyebrow mb-2">{t("Business intelligence briefing")}</p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {t(
                    "Briefings need a connected AI provider and data sources. Until then, this space shows the figures and items you enter yourself.",
                  )}
                </p>
              </Surface>
            </Gate>
          </Section>
          <ItemBoard
            key={active.id}
            scope={active.id}
            kind="business"
            categories={BUSINESS_CATEGORIES}
          />
        </>
      ) : businesses.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("Open a business above to see its workspace.")}
        </p>
      ) : null}

      {dialog ? (
        <BusinessDialog business={dialog.business} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}
