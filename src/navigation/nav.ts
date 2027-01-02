import {
  Activity,
  BookOpen,
  ListChecks,
  Bell,
  Brain,
  Briefcase,
  Command,
  Gem,
  KeyRound,
  Milestone,
  PackagePlus,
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
    | "/skills"
    | "/setup"
    | "/help"
    | "/commands"
    | "/journey"
    | "/license"
    | "/enhancements/quickstart";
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
    group: "Your life",
    items: [
      { to: "/workspace/personal", label: "Personal life", icon: User },
      { to: "/workspace/business", label: "Business", icon: Briefcase },
    ],
  },
  {
    group: "Your assistant",
    items: [
      { to: "/setup", label: "Set up", icon: ListChecks },
      { to: "/skills", label: "Skills and about you", icon: BookOpen },
      { to: "/commands", label: "Commands", icon: Command },
      { to: "/journey", label: "Learning journey", icon: Milestone },
      { to: "/capabilities", label: "Capabilities", icon: Sparkles },
      { to: "/connections", label: "Connections", icon: Plug },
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
      { to: "/plans", label: "Plans", icon: Gem },
      { to: "/license", label: "License center", icon: KeyRound },
      { to: "/enhancements/quickstart", label: "QuickStart pack", icon: PackagePlus },
      { to: "/install", label: "Install & devices", icon: Smartphone },
      { to: "/help", label: "Help", icon: LifeBuoy },
    ],
  },
];
