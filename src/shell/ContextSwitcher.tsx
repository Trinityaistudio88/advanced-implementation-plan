import { Briefcase, Check, ChevronsUpDown, Lock, Settings2, User } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { hasFeature, maxBusinesses } from "@/domain/entitlements";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { useApp } from "@/store/store";
import { openUpgrade } from "./ui-store";

/** Switches between the personal context and each business. Contexts never share data. */
export function ContextSwitcher({ className }: { className?: string }) {
  const { t } = useI18n();
  const context = useApp((s) => s.context);
  const businesses = useApp((s) => s.businesses);
  const tier = useApp((s) => s.license.tier);
  const active =
    context.mode === "business" ? businesses.find((b) => b.id === context.businessId) : null;
  const allowed = maxBusinesses(tier);

  const choose = (businessId: string | null, index = 0) => {
    if (businessId && (!hasFeature(tier, "workspace.business") || index >= allowed)) {
      openUpgrade(index >= 1 ? "workspace.multiBusiness" : "workspace.business");
      return;
    }
    const result = services.workspace.setContext(
      businessId ? { mode: "business", businessId } : { mode: "personal", businessId: null },
    );
    if (result.ok)
      toast(
        businessId
          ? t("Business context: {name}", {
              name: businesses.find((b) => b.id === businessId)?.name ?? "",
            })
          : t("Personal context"),
        { description: t("Only this context's information is in view.") },
      );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("Switch context")}
        className={cn(
          "grid min-h-11 cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-full border border-border px-3 text-left text-sm transition-colors hover:border-input",
          className,
        )}
      >
        {active ? (
          <Briefcase className="size-4 text-primary-text" aria-hidden />
        ) : (
          <User className="size-4 text-primary-text" aria-hidden />
        )}
        <span className="truncate font-medium">{active ? active.name : t("Personal")}</span>
        <ChevronsUpDown className="size-3.5 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="eyebrow">{t("Context")}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => choose(null)} className="min-h-10 gap-2.5">
          <User className="size-4" aria-hidden />
          <span className="flex-1">{t("Personal")}</span>
          {!active ? <Check className="size-4 text-primary-text" aria-hidden /> : null}
        </DropdownMenuItem>
        {businesses.map((b, i) => (
          <DropdownMenuItem
            key={b.id}
            onSelect={() => choose(b.id, i)}
            className="min-h-10 gap-2.5"
          >
            <Briefcase className="size-4" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{b.name}</span>
            {i >= allowed ? (
              <Lock className="size-3.5 text-muted-foreground" aria-label={t("Locked")} />
            ) : active?.id === b.id ? (
              <Check className="size-4 text-primary-text" aria-hidden />
            ) : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="min-h-10 gap-2.5">
          <Link to="/workspace/business">
            <Settings2 className="size-4" aria-hidden />
            {t("Manage business workspaces")}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
