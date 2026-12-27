import {
  Activity,
  Aperture,
  Bell,
  Brain,
  Briefcase,
  Gem,
  HeartPulse,
  LifeBuoy,
  Orbit,
  Plug,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  User,
  Zap,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to:
    | "/"
    | "/today"
    | "/actions"
    | "/brain"
    | "/settings"
    | "/workspace/personal"
    | "/workspace/business"
    | "/capabilities"
    | "/connections"
    | "/activity"
    | "/notifications"
    | "/privacy"
    | "/plans"
    | "/health"
    | "/install"
    | "/pulse"
    | "/help";
  label: string;
  icon: LucideIcon;
}

/** The five primary destinations. */
export const PRIMARY_NAV: NavItem[] = [
  { to: "/", label: "Home", icon: Orbit },
  { to: "/today", label: "Today", icon: Sun },
  { to: "/actions", label: "Actions", icon: Zap },
  { to: "/brain", label: "Brain", icon: Brain },
  { to: "/settings", label: "Settings", icon: SlidersHorizontal },
];

export const SECONDARY_NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Workspaces",
    items: [
      { to: "/workspace/personal", label: "Personal life", icon: User },
      { to: "/workspace/business", label: "Business", icon: Briefcase },
    ],
  },
  {
    group: "Intelligence",
    items: [
      { to: "/capabilities", label: "Capabilities", icon: Sparkles },
      { to: "/connections", label: "Connections", icon: Plug },
      { to: "/pulse", label: "Pulse lab", icon: Aperture },
    ],
  },
  {
    group: "Control",
    items: [
      { to: "/notifications", label: "Notifications", icon: Bell },
      { to: "/activity", label: "Activity", icon: Activity },
      { to: "/privacy", label: "Privacy & autonomy", icon: ShieldCheck },
      { to: "/health", label: "System health", icon: HeartPulse },
    ],
  },
  {
    group: "Account",
    items: [
      { to: "/plans", label: "Plan & license", icon: Gem },
      { to: "/install", label: "Install & devices", icon: Smartphone },
      { to: "/help", label: "Help", icon: LifeBuoy },
    ],
  },
];
