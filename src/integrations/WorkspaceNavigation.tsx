import {
  FolderOpen,
  LayoutDashboard,
  ListTodo,
  MessageCircle,
  Plug,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { WORKSPACE_VIEWS, type WorkspaceView } from "@/domain/customer-workspace";
import { useI18n } from "@/i18n";

const ITEMS = {
  overview: { label: "Overview", icon: LayoutDashboard },
  assistant: { label: "Assistant", icon: MessageCircle },
  tasks: { label: "Tasks and approvals", icon: ListTodo },
  apps: { label: "Apps and providers", icon: Plug },
  automations: { label: "Automations", icon: Workflow },
  library: { label: "Memory and artifacts", icon: FolderOpen },
  control: { label: "Safety and budget", icon: ShieldCheck },
} as const;

export function WorkspaceNavigation({
  view,
  onSelect,
}: {
  view: WorkspaceView;
  onSelect: (view: WorkspaceView) => void;
}) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("Workspace sections")}
      className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
    >
      {WORKSPACE_VIEWS.map((id) => {
        const { icon: Icon, label } = ITEMS[id];
        return (
          <Button
            key={id}
            variant={view === id ? "default" : "outline"}
            aria-pressed={view === id}
            className="min-h-12 h-auto justify-start whitespace-normal text-left"
            onClick={() => onSelect(id)}
          >
            <Icon aria-hidden className="size-4 shrink-0" />
            {t(label)}
          </Button>
        );
      })}
    </nav>
  );
}
