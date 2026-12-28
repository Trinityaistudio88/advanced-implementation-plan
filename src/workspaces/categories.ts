export interface CategoryDef {
  key: string;
  label: string;
  description: string;
  dated?: boolean;
  progress?: boolean;
  value?: boolean;
}

export const PERSONAL_CATEGORIES: CategoryDef[] = [
  {
    key: "goals",
    label: "Personal goals",
    description: "What you are working toward.",
    progress: true,
  },
  {
    key: "habits",
    label: "Habits and routines",
    description: "Small things you want to do regularly.",
  },
  {
    key: "calendar",
    label: "Calendar and appointments",
    description: "Appointments you added here. No external calendar is read.",
    dated: true,
  },
  {
    key: "tasks",
    label: "Tasks and reminders",
    description: "Things to do, with an optional date.",
    dated: true,
  },
  {
    key: "projects",
    label: "Personal projects",
    description: "Bigger efforts with several steps.",
    progress: true,
  },
  {
    key: "relationships",
    label: "Important relationships",
    description: "People you want to stay close to.",
  },
  {
    key: "dates",
    label: "Important dates",
    description: "Birthdays, anniversaries and other days to remember.",
    dated: true,
  },
  {
    key: "travel",
    label: "Travel planning",
    description: "Trips you are considering or preparing.",
    dated: true,
  },
  {
    key: "learning",
    label: "Learning goals",
    description: "Skills and subjects you are studying.",
    progress: true,
  },
  {
    key: "documents",
    label: "Personal documents",
    description: "Notes about documents. Files are not uploaded in this release.",
  },
  {
    key: "finances",
    label: "Financial organization",
    description: "Budgets and due dates to keep in order. Trinity never moves money.",
    dated: true,
  },
  { key: "notes", label: "Personal notes", description: "Anything else worth keeping." },
];

export const BUSINESS_CATEGORIES: CategoryDef[] = [
  {
    key: "projects",
    label: "Projects",
    description: "Work in progress for this business.",
    progress: true,
  },
  {
    key: "goals",
    label: "Goals",
    description: "What this business is aiming for.",
    progress: true,
  },
  {
    key: "kpis",
    label: "KPIs",
    description: "Figures you track. Enter them yourself until a data source is connected.",
    value: true,
  },
  { key: "customers", label: "Customers", description: "People and companies you serve." },
  {
    key: "opportunities",
    label: "Opportunities",
    description: "Leads and openings worth pursuing.",
    dated: true,
  },
  { key: "tasks", label: "Tasks", description: "Things to do for this business.", dated: true },
  { key: "meetings", label: "Meetings", description: "Meetings you added here.", dated: true },
  {
    key: "communications",
    label: "Communications",
    description: "Messages that need a reply or a follow-up.",
  },
  { key: "documents", label: "Documents", description: "Notes about key documents." },
  {
    key: "marketing",
    label: "Marketing plans",
    description: "Campaigns and plans.",
    progress: true,
  },
  {
    key: "recommendations",
    label: "Strategic recommendations",
    description: "Ideas to consider for this business.",
  },
  { key: "workflows", label: "Workflows", description: "Repeatable processes in this business." },
  {
    key: "briefings",
    label: "Intelligence briefings",
    description: "Regular summaries for this business.",
  },
];
