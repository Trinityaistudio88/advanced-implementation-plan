import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Search, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { isCommandCenterShortcut, isCommandDestinationVisible } from "@/domain/command-center";
import { useI18n } from "@/i18n";
import { PRIMARY_NAV, SECONDARY_NAV } from "@/navigation/nav";
import { useLive } from "@/store/store";

/** One navigation surface on all screens. Selecting an item never executes an agent or changes data. */
export function CommandCenter() {
  const { t } = useI18n();
  const live = useLive();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const groups = [{ group: "Primary", items: PRIMARY_NAV }, ...SECONDARY_NAV];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        open ||
        !isCommandCenterShortcut(event) ||
        document.querySelector('[role="dialog"][data-state="open"]')
      )
        return;
      event.preventDefault();
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) opener.current = null;
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="min-h-10 w-full justify-start gap-2 border-primary/25 bg-foreground/3 lg:w-auto"
        >
          <Search className="size-4 text-primary-text" aria-hidden />
          <span className="flex-1 text-left">{t("Command center")}</span>
          <kbd className="hidden rounded border border-hairline px-1.5 py-0.5 font-mono text-xs text-muted-foreground lg:inline">
            Ctrl / ⌘ K
          </kbd>
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-w-xl gap-3 overflow-hidden border-primary/25 p-4 sm:p-6"
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus();
          }
          opener.current = null;
        }}
      >
        <DialogTitle className="pr-8 font-display text-2xl">{t("Command center")}</DialogTitle>
        <DialogDescription>
          {t("Navigate your workspace without leaving the keyboard.")}
        </DialogDescription>
        <Command className="border border-hairline bg-transparent">
          <CommandInput
            placeholder={t("Search destinations")}
            aria-label={t("Search destinations")}
          />
          <CommandList className="max-h-[min(52dvh,26rem)]">
            <CommandEmpty>{t("No destinations found")}</CommandEmpty>
            {groups.map((group) => {
              const items = group.items.filter((item) =>
                isCommandDestinationVisible(item.to, live),
              );
              return (
                items.length > 0 && (
                  <CommandGroup key={group.group} heading={t(group.group)}>
                    {items.map((item) => (
                      <CommandItem
                        key={item.to}
                        value={item.to}
                        keywords={[item.label, t(item.label), t(group.group)]}
                        className="min-h-11 gap-3"
                        onSelect={() => {
                          setOpen(false);
                          void navigate({ to: item.to });
                        }}
                      >
                        <item.icon className="text-primary-text" aria-hidden />
                        <span className="flex-1">{t(item.label)}</span>
                        <ArrowUpRight className="text-muted-foreground" aria-hidden />
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )
              );
            })}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
