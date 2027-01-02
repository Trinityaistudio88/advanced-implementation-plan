import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { HandsFree } from "@/assistant/HandsFree";
import { Bell, FlaskConical, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useI18n } from "@/i18n";
import { TierBadge } from "@/licensing/Gate";
import { cn } from "@/lib/utils";
import { PRIMARY_NAV, SECONDARY_NAV, type NavItem } from "@/navigation/nav";
import { useInboxCount } from "@/integrations/live/use-inbox-count";
import { useApp, useLive } from "@/store/store";
import { ContextSwitcher } from "./ContextSwitcher";
import { CommandCenter } from "./CommandCenter";
import { PauseBanner, PauseControl } from "./PauseControl";
import { DemoPlanSwitch } from "./DemoPlanSwitch";
import { restoreFocus, setDemoPanel, setMenu, useUi } from "./ui-store";

function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display text-[1.05rem] tracking-[-0.01em]", className)}>
      TRINITY <span className="text-primary">ONE</span>
    </span>
  );
}

function isActive(pathname: string, to: string) {
  return to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
}

function NavLink({
  item,
  pathname,
  onNavigate,
  badge,
}: {
  item: NavItem;
  pathname: string;
  onNavigate?: () => void;
  badge?: number;
}) {
  const { t } = useI18n();
  const active = isActive(pathname, item.to);
  return (
    <Link
      to={item.to}
      {...(onNavigate ? { onClick: onNavigate } : {})}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 text-sm transition-colors",
        active
          ? "bg-linear-to-r from-primary/18 to-foreground/4 font-medium text-foreground before:absolute before:inset-y-2.5 before:left-0 before:w-0.75 before:rounded-full before:bg-primary before:shadow-[0_0_14px_var(--primary)]"
          : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
      )}
    >
      <item.icon className={cn("size-[1.125rem]", active && "text-primary-text")} aria-hidden />
      <span className="truncate">{t(item.label)}</span>
      {badge ? (
        <span className="rounded-full bg-primary px-1.5 text-[0.6875rem] font-semibold text-primary-foreground">
          {badge}
        </span>
      ) : null}
    </Link>
  );
}

function SecondaryNav({
  pathname,
  onNavigate,
  unread,
}: {
  pathname: string;
  onNavigate?: () => void;
  unread: number;
}) {
  const live = useLive();
  const { t } = useI18n();
  return (
    <>
      {SECONDARY_NAV.map((group) => (
        <div key={group.group} className="mt-6">
          <p className="eyebrow mb-2 px-3">{t(group.group)}</p>
          <div className="grid gap-0.5">
            {group.items
              .filter((item) => !(live && item.to === "/plans"))
              .map((item) => (
                <NavLink
                  key={item.to}
                  item={item}
                  pathname={pathname}
                  {...(onNavigate ? { onNavigate } : {})}
                  {...(item.to === "/notifications" && unread ? { badge: unread } : {})}
                />
              ))}
          </div>
        </div>
      ))}
    </>
  );
}

function DemoButton({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => setDemoPanel(true)}
      className={cn(
        "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-primary/35 px-3 text-xs font-medium text-primary-text transition-colors hover:bg-primary/10",
        className,
      )}
    >
      <FlaskConical className="size-3.5" aria-hidden />
      {t("Demonstration")}
    </button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const menuOpen = useUi((s) => s.menu);
  const tier = useApp((s) => s.license.tier);
  const unread = useInboxCount();
  const live = useLive();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        {t("Skip to content")}
      </a>

      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-hairline bg-foreground/2 px-4 py-6 lg:flex">
        <div className="flex items-center justify-between px-3">
          <Link to="/" aria-label="TRINITY ONE">
            <Wordmark />
          </Link>
          <TierBadge tier={tier} />
        </div>
        <ContextSwitcher className="mt-6 w-full" />
        <nav aria-label={t("Primary")} className="mt-6 grid gap-0.5">
          {PRIMARY_NAV.map((item) => (
            <NavLink key={item.to} item={item} pathname={pathname} />
          ))}
        </nav>
        <nav aria-label={t("More")} className="no-scrollbar -mx-1 flex-1 overflow-y-auto px-1 pb-4">
          <SecondaryNav pathname={pathname} unread={unread} />
        </nav>
        <div className="grid gap-2 border-t border-hairline pt-4">
          <PauseControl variant="full" />
          {!live ? <DemoButton className="justify-center" /> : null}
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        {/* Mobile top bar */}
        <header className="pt-safe sticky top-0 z-30 border-b border-hairline bg-background/85 backdrop-blur-xl lg:hidden">
          <div className="grid h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Open menu")}
              onClick={() => setMenu(true)}
            >
              <Menu aria-hidden />
            </Button>
            <ContextSwitcher className="max-w-52 justify-self-start" />
            <div className="flex items-center">
              <Button asChild variant="ghost" size="icon" className="relative">
                <Link
                  to="/notifications"
                  aria-label={
                    unread ? t("Notifications, {n} unread", { n: unread }) : t("Notifications")
                  }
                >
                  <Bell aria-hidden />
                  {unread ? (
                    <span
                      aria-hidden
                      className="absolute right-2.5 top-2.5 size-2 rounded-full bg-primary"
                    />
                  ) : null}
                </Link>
              </Button>
              <PauseControl />
            </div>
          </div>
        </header>

        {/* Desktop utility bar */}
        <div className="flex items-center justify-end gap-2 px-5 pt-4 sm:px-8 lg:pt-5">
          <CommandCenter />
          <Button asChild variant="ghost" size="icon" className="relative hidden lg:inline-flex">
            <Link
              to="/notifications"
              aria-label={
                unread ? t("Notifications, {n} unread", { n: unread }) : t("Notifications")
              }
            >
              <Bell aria-hidden />
              {unread ? (
                <span
                  aria-hidden
                  className="absolute right-2.5 top-2.5 size-2 rounded-full bg-primary"
                />
              ) : null}
            </Link>
          </Button>
        </div>

        <PauseBanner />
        {!live ? <DemoPlanSwitch /> : null}

        <main
          id="main"
          className="mx-auto w-full max-w-5xl flex-1 xl:max-w-6xl px-5 pb-36 pt-6 sm:px-8 lg:pb-16 lg:pt-4"
        >
          {children}
        </main>

        {/* Mobile bottom navigation */}
        <nav
          aria-label={t("Primary")}
          className="surface fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-30 mx-auto max-w-lg rounded-[1.75rem] shadow-float backdrop-blur-2xl lg:hidden"
        >
          <ul className="grid grid-cols-5 px-1">
            {PRIMARY_NAV.map((item) => {
              const active = isActive(pathname, item.to);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-16 flex-col items-center justify-center gap-1 rounded-[1.5rem] text-[0.6875rem] font-medium transition-colors",
                      active
                        ? "bg-radial-[at_50%_0%] from-primary/22 to-transparent to-70% text-foreground before:absolute before:top-0 before:h-0.5 before:w-7 before:rounded-full before:bg-primary before:shadow-[0_0_14px_var(--primary)]"
                        : "text-muted-foreground",
                    )}
                  >
                    <item.icon
                      className={cn("size-5", active && "text-primary-text")}
                      aria-hidden
                    />
                    {t(item.label)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      <HandsFree />
      <div aria-hidden className="ambient" />

      {/* Mobile secondary navigation */}
      <Sheet open={menuOpen} onOpenChange={setMenu}>
        <SheetContent
          side="left"
          className="w-[19rem] overflow-y-auto px-4"
          onCloseAutoFocus={(e) => {
            if (restoreFocus("menu")) e.preventDefault();
          }}
        >
          <SheetHeader className="px-3 text-left">
            <SheetTitle className="flex items-center gap-3">
              <Wordmark />
              <TierBadge tier={tier} />
            </SheetTitle>
          </SheetHeader>
          <nav aria-label={t("More")} className="pb-6">
            <SecondaryNav pathname={pathname} unread={unread} onNavigate={() => setMenu(false)} />
            <div className="mt-6 grid gap-2 border-t border-hairline pt-4">
              {!live ? <DemoButton className="justify-center" /> : null}
            </div>
          </nav>
        </SheetContent>
      </Sheet>
    </div>
  );
}

export { Wordmark };
