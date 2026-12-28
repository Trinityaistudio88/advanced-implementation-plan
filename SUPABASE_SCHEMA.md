# TRINITY ONE - Supabase Database Schema

This document describes the complete database schema required for TRINITY ONE, covering all intelligence engine modules, user data, commercial features, and system operations.

## Core Tables

### users
Extends Supabase auth.users with TRINITY-specific profile data.

```sql
create table public.users (
  id uuid references auth.users(id) on delete cascade primary key,
  email text not null,
  display_name text,
  avatar_url text,
  phone text,
  timezone text default 'America/New_York',
  language text default 'en' check (language in ('en', 'es')),
  preferences jsonb default '{}',
  home_widgets jsonb default '[]',
  theme_preset text default 'trinity-signature',
  pulse_style text default 'ember',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_active_at timestamptz default now(),
  onboarding_completed boolean default false,
  onboarding_step integer default 0
);
```

### customers
Commercial customer data and entitlements.

```sql
create table public.customers (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade unique,
  stripe_customer_id text unique,
  subscription_tier text check (subscription_tier in ('essential', 'pro', 'omni')),
  subscription_status text check (subscription_status in ('active', 'trialing', 'past_due', 'canceled', 'unpaid')),
  subscription_period_end timestamptz,
  credits_balance integer default 0,
  credits_used integer default 0,
  monthly_usage_limit integer default 100,
  features_enabled jsonb default '{}',
  billing_address jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### conversations
AI conversation history and context.

```sql
create table public.conversations (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  title text,
  context_type text check (context_type in ('general', 'work', 'personal', 'creative', 'business')),
  messages jsonb default '[]',
  summary text,
  sentiment text,
  topics text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_message_at timestamptz default now(),
  message_count integer default 0
);

create index idx_conversations_user on public.conversations(user_id);
create index idx_conversations_last_message on public.conversations(last_message_at desc);
```

### memories
Personal Brain memory storage with privacy controls.

```sql
create table public.memories (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  category text check (category in ('fact', 'preference', 'relationship', 'event', 'goal', 'habit', 'learning')),
  content text not null,
  confidence float default 1.0 check (confidence >= 0 and confidence <= 1),
  sensitivity text check (sensitivity in ('public', 'private', 'sensitive')) default 'private',
  source text check (source in ('user', 'ai', 'system')),
  embedding vector(1536),
  metadata jsonb default '{}',
  expires_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  access_count integer default 0,
  last_accessed_at timestamptz
);

create index idx_memories_user_category on public.memories(user_id, category);
create index idx_memories_embedding on public.memories using ivfflat (embedding vector_cosine_ops);
```

## Intelligence Engine Tables

### ai_usage
Track AI model usage and costs.

```sql
create table public.ai_usage (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  model_id text not null,
  provider text not null,
  input_tokens integer,
  output_tokens integer,
  cost_cents integer,
  latency_ms integer,
  success boolean default true,
  error_message text,
  metadata jsonb default '{}',
  created_at timestamptz default now()
);

create index idx_ai_usage_user_date on public.ai_usage(user_id, created_at desc);
create index idx_ai_usage_model on public.ai_usage(model_id, created_at desc);
```

### voice_sessions
Voice conversation sessions.

```sql
create table public.voice_sessions (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  device_id text,
  duration_seconds integer,
  transcription text,
  audio_url text,
  sentiment text,
  topics text[],
  actions_taken jsonb default '[]',
  created_at timestamptz default now()
);
```

### agent_tasks
Agent workforce task tracking.

```sql
create table public.agent_tasks (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  agent_id text not null,
  task_type text not null,
  status text check (status in ('pending', 'running', 'completed', 'failed', 'cancelled')),
  input jsonb,
  output jsonb,
  progress integer default 0 check (progress >= 0 and progress <= 100),
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index idx_agent_tasks_user_status on public.agent_tasks(user_id, status);
create index idx_agent_tasks_agent on public.agent_tasks(agent_id, created_at desc);
```

### agent_messages
Inter-agent communication log.

```sql
create table public.agent_messages (
  id uuid default gen_random_uuid() primary key,
  from_agent_id text not null,
  to_agent_id text not null,
  message_type text not null,
  content jsonb,
  correlation_id uuid,
  created_at timestamptz default now()
);
```

## Automation Tables

### automation_workflows
User-defined automation workflows.

```sql
create table public.automation_workflows (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  name text not null,
  description text,
  trigger_type text check (trigger_type in ('schedule', 'event', 'webhook', 'manual')),
  trigger_config jsonb,
  actions jsonb default '[]',
  conditions jsonb,
  enabled boolean default true,
  last_run_at timestamptz,
  next_run_at timestamptz,
  run_count integer default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### automation_executions
Automation run history.

```sql
create table public.automation_executions (
  id uuid default gen_random_uuid() primary key,
  workflow_id uuid references public.automation_workflows(id) on delete cascade,
  user_id uuid references public.users(id) on delete cascade,
  status text check (status in ('running', 'completed', 'failed', 'skipped')),
  input_data jsonb,
  output_data jsonb,
  error_message text,
  duration_ms integer,
  started_at timestamptz default now(),
  completed_at timestamptz
);
```

## Personal Data Tables

### goals
User goals and objectives.

```sql
create table public.goals (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  title text not null,
  description text,
  category text check (category in ('personal', 'business', 'health', 'learning', 'financial')),
  target_date date,
  progress integer default 0 check (progress >= 0 and progress <= 100),
  status text check (status in ('active', 'completed', 'paused', 'cancelled')) default 'active',
  priority text check (priority in ('low', 'medium', 'high', 'critical')) default 'medium',
  metadata jsonb default '{}',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### habits
Habit tracking.

```sql
create table public.habits (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  name text not null,
  description text,
  frequency text check (frequency in ('daily', 'weekly', 'monthly')) default 'daily',
  target_count integer default 1,
  current_streak integer default 0,
  longest_streak integer default 0,
  last_completed_at timestamptz,
  completions jsonb default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### relationships
Relationship management.

```sql
create table public.relationships (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  name text not null,
  relationship_type text,
  contact_info jsonb,
  notes text,
  last_contact_at timestamptz,
  next_followup_at timestamptz,
  tags text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### travel
Travel planning and tracking.

```sql
create table public.travel (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  title text not null,
  destination text,
  start_date date,
  end_date date,
  status text check (status in ('planning', 'booked', 'in_progress', 'completed', 'cancelled')),
  itinerary jsonb default '[]',
  budget numeric,
  actual_cost numeric,
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### tasks
General task management.

```sql
create table public.tasks (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  title text not null,
  description text,
  priority text check (priority in ('low', 'medium', 'high', 'critical')) default 'medium',
  status text check (status in ('pending', 'in_progress', 'completed', 'cancelled')) default 'pending',
  due_date timestamptz,
  completed_at timestamptz,
  category text,
  tags text[],
  metadata jsonb default '{}',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index idx_tasks_user_status on public.tasks(user_id, status);
create index idx_tasks_due_date on public.tasks(due_date) where status != 'completed';
```

### daily_plans
Daily planning and scheduling.

```sql
create table public.daily_plans (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  date date not null,
  schedule jsonb default '[]',
  priorities text[],
  reflections text,
  energy_level integer check (energy_level >= 1 and energy_level <= 10),
  mood text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(user_id, date)
);
```

## Business Tables

### businesses
Business entity tracking.

```sql
create table public.businesses (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  name text not null,
  description text,
  industry text,
  size text check (size in ('startup', 'small', 'medium', 'large', 'enterprise')),
  website text,
  contact_info jsonb,
  goals jsonb default '[]',
  kpis jsonb default '{}',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### projects
Project management.

```sql
create table public.projects (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  name text not null,
  description text,
  status text check (status in ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  priority text check (priority in ('low', 'medium', 'high', 'critical')),
  start_date date,
  end_date date,
  budget numeric,
  actual_cost numeric,
  team_members text[],
  milestones jsonb default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### clients
Client relationship management.

```sql
create table public.clients (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  name text not null,
  company text,
  email text,
  phone text,
  status text check (status in ('active', 'inactive', 'prospect', 'former')),
  value numeric,
  last_contact_at timestamptz,
  notes text,
  tags text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### deals
Sales pipeline tracking.

```sql
create table public.deals (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  title text not null,
  value numeric,
  stage text check (stage in ('lead', 'qualified', 'proposal', 'negotiation', 'closed_won', 'closed_lost')),
  probability integer check (probability >= 0 and probability <= 100),
  expected_close_date date,
  actual_close_date date,
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### kpis
Key performance indicators.

```sql
create table public.kpis (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  name text not null,
  description text,
  target_value numeric,
  current_value numeric,
  unit text,
  frequency text check (frequency in ('daily', 'weekly', 'monthly', 'quarterly', 'yearly')),
  trend text check (trend in ('up', 'down', 'stable')),
  last_updated_at timestamptz default now(),
  created_at timestamptz default now()
);
```

### campaigns
Marketing campaign tracking.

```sql
create table public.campaigns (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  name text not null,
  type text check (type in ('email', 'social', 'ads', 'content', 'event')),
  status text check (status in ('draft', 'scheduled', 'active', 'paused', 'completed')),
  budget numeric,
  spend numeric default 0,
  revenue numeric default 0,
  roi numeric,
  start_date date,
  end_date date,
  metrics jsonb default '{}',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

## Integration Tables

### integration_configs
Third-party integration configurations.

```sql
create table public.integration_configs (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  provider text not null,
  config jsonb,
  credentials_encrypted text,
  status text check (status in ('connected', 'disconnected', 'error', 'pending')),
  last_sync_at timestamptz,
  sync_frequency text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(user_id, provider)
);
```

### sync_history
Integration sync logs.

```sql
create table public.sync_history (
  id uuid default gen_random_uuid() primary key,
  integration_id uuid references public.integration_configs(id) on delete cascade,
  user_id uuid references public.users(id) on delete cascade,
  sync_type text,
  status text check (status in ('success', 'partial', 'failed')),
  records_processed integer,
  records_failed integer,
  error_message text,
  started_at timestamptz default now(),
  completed_at timestamptz
);
```

## Marketplace Tables

### skill_packs
Marketplace skill packages.

```sql
create table public.skill_packs (
  id uuid default gen_random_uuid() primary key,
  creator_id uuid references public.users(id) on delete cascade,
  name text not null,
  description text,
  category text,
  price_cents integer,
  rating float check (rating >= 0 and rating <= 5),
  install_count integer default 0,
  version text,
  contents jsonb,
  license text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### installed_skills
User's installed skills.

```sql
create table public.installed_skills (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  skill_pack_id uuid references public.skill_packs(id) on delete cascade,
  enabled boolean default true,
  configured_at timestamptz default now(),
  last_used_at timestamptz,
  usage_count integer default 0,
  settings jsonb default '{}',
  unique(user_id, skill_pack_id)
);
```

### skill_reviews
Skill ratings and reviews.

```sql
create table public.skill_reviews (
  id uuid default gen_random_uuid() primary key,
  skill_pack_id uuid references public.skill_packs(id) on delete cascade,
  user_id uuid references public.users(id) on delete cascade,
  rating integer check (rating >= 1 and rating <= 5),
  review text,
  created_at timestamptz default now(),
  unique(skill_pack_id, user_id)
);
```

## Security Tables

### security_threats
Detected security threats.

```sql
create table public.security_threats (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  threat_type text not null,
  severity text check (severity in ('low', 'medium', 'high', 'critical')),
  description text,
  source_ip text,
  user_agent text,
  blocked boolean default false,
  resolved_at timestamptz,
  created_at timestamptz default now()
);
```

### emergency_pauses
Emergency pause configurations.

```sql
create table public.emergency_pauses (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  pause_type text check (pause_type in ('all', 'ai', 'integrations', 'automations')),
  reason text,
  triggered_by text,
  expires_at timestamptz,
  created_at timestamptz default now()
);
```

### devices
Connected devices.

```sql
create table public.devices (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  device_type text check (device_type in ('desktop', 'mobile', 'tablet', 'watch', 'iot')),
  device_name text,
  device_id text unique,
  platform text,
  capabilities jsonb default '{}',
  last_seen_at timestamptz,
  paired_at timestamptz default now(),
  status text check (status in ('active', 'inactive', 'revoked')) default 'active',
  created_at timestamptz default now()
);
```

## Commercial Tables

### product_offers
Product catalog and offers.

```sql
create table public.product_offers (
  id uuid default gen_random_uuid() primary key,
  product_id text not null,
  name text not null,
  description text,
  price_cents integer not null,
  currency text default 'USD',
  tier text check (tier in ('essential', 'pro', 'omni')),
  features jsonb default '[]',
  limits jsonb default '{}',
  active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### customer_journeys
Customer journey tracking.

```sql
create table public.customer_journeys (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete cascade,
  stage text check (stage in ('discovery', 'consideration', 'purchase', 'onboarding', 'retention', 'advocacy')),
  touchpoints jsonb default '[]',
  conversion_probability float,
  next_action text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### upsell_opportunities
Upsell and cross-sell tracking.

```sql
create table public.upsell_opportunities (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete cascade,
  current_product text,
  suggested_product text,
  reason text,
  confidence float,
  status text check (status in ('pending', 'shown', 'accepted', 'declined', 'expired')),
  shown_at timestamptz,
  responded_at timestamptz,
  created_at timestamptz default now()
);
```

### marketing_campaigns
Marketing automation campaigns.

```sql
create table public.marketing_campaigns (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  type text check (type in ('email', 'sms', 'push', 'in_app')),
  status text check (status in ('draft', 'scheduled', 'active', 'paused', 'completed')),
  audience_filter jsonb,
  content jsonb,
  schedule jsonb,
  metrics jsonb default '{}',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

## Support Tables

### support_tickets
Customer support tickets.

```sql
create table public.support_tickets (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade,
  ticket_number text unique,
  subject text not null,
  description text,
  category text,
  priority text check (priority in ('low', 'medium', 'high', 'urgent')),
  status text check (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  assigned_to text,
  resolution text,
  satisfaction_rating integer check (satisfaction_rating >= 1 and satisfaction_rating <= 5),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  resolved_at timestamptz
);
```

### support_guides
Knowledge base articles.

```sql
create table public.support_guides (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  content text,
  category text,
  tags text[],
  view_count integer default 0,
  helpful_count integer default 0,
  published boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

## Infrastructure Tables

### deployments
Deployment tracking.

```sql
create table public.deployments (
  id uuid default gen_random_uuid() primary key,
  environment text check (environment in ('development', 'staging', 'production')),
  version text not null,
  commit_sha text,
  status text check (status in ('pending', 'in_progress', 'completed', 'failed', 'rolled_back')),
  started_at timestamptz,
  completed_at timestamptz,
  deployed_by text,
  metadata jsonb default '{}',
  created_at timestamptz default now()
);
```

### backups
Backup tracking.

```sql
create table public.backups (
  id uuid default gen_random_uuid() primary key,
  backup_type text check (backup_type in ('full', 'incremental', 'differential')),
  status text check (status in ('pending', 'in_progress', 'completed', 'failed')),
  size_bytes bigint,
  location text,
  checksum text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz default now()
);
```

### health_checks
System health monitoring.

```sql
create table public.health_checks (
  id uuid default gen_random_uuid() primary key,
  service_name text not null,
  status text check (status in ('healthy', 'degraded', 'unhealthy', 'unknown')),
  response_time_ms integer,
  error_message text,
  metadata jsonb default '{}',
  checked_at timestamptz default now()
);

create index idx_health_checks_service on public.health_checks(service_name, checked_at desc);
```

### alerts
System alerts and notifications.

```sql
create table public.alerts (
  id uuid default gen_random_uuid() primary key,
  alert_type text not null,
  severity text check (severity in ('info', 'warning', 'error', 'critical')),
  title text not null,
  message text,
  source text,
  acknowledged boolean default false,
  acknowledged_by text,
  acknowledged_at timestamptz,
  resolved boolean default false,
  resolved_at timestamptz,
  metadata jsonb default '{}',
  created_at timestamptz default now()
);
```

### system_metrics
Performance and usage metrics.

```sql
create table public.system_metrics (
  id uuid default gen_random_uuid() primary key,
  metric_name text not null,
  metric_value numeric not null,
  unit text,
  dimensions jsonb default '{}',
  recorded_at timestamptz default now()
);

create index idx_system_metrics_name_time on public.system_metrics(metric_name, recorded_at desc);
```

## Row Level Security (RLS)

Enable RLS on all tables and create policies:

```sql
-- Enable RLS
alter table public.users enable row level security;
alter table public.customers enable row level security;
alter table public.conversations enable row level security;
alter table public.memories enable row level security;
-- ... enable for all tables

-- Users can only access their own data
create policy "Users can view own profile" on public.users
  for select using (auth.uid() = id);

create policy "Users can update own profile" on public.users
  for update using (auth.uid() = id);

-- Customers
create policy "Users can view own customer record" on public.customers
  for select using (auth.uid() = user_id);

-- Conversations
create policy "Users can view own conversations" on public.conversations
  for select using (auth.uid() = user_id);

create policy "Users can insert own conversations" on public.conversations
  for insert with check (auth.uid() = user_id);

create policy "Users can update own conversations" on public.conversations
  for update using (auth.uid() = user_id);

-- Memories (with privacy controls)
create policy "Users can view own memories" on public.memories
  for select using (auth.uid() = user_id);

create policy "Users can insert own memories" on public.memories
  for insert with check (auth.uid() = user_id);

create policy "Users can update own memories" on public.memories
  for update using (auth.uid() = user_id);

-- ... similar policies for all user-owned tables
```

## Indexes

Create indexes for performance:

```sql
-- User lookups
create index idx_users_email on public.users(email);

-- Customer queries
create index idx_customers_stripe_id on public.customers(stripe_customer_id);
create index idx_customers_tier on public.customers(subscription_tier);

-- Conversation queries
create index idx_conversations_user_updated on public.conversations(user_id, updated_at desc);

-- Memory queries
create index idx_memories_user_category_created on public.memories(user_id, category, created_at desc);

-- AI usage queries
create index idx_ai_usage_user_created on public.ai_usage(user_id, created_at desc);
create index idx_ai_usage_model_created on public.ai_usage(model_id, created_at desc);

-- Task queries
create index idx_tasks_user_status_due on public.tasks(user_id, status, due_date);

-- Business queries
create index idx_businesses_user on public.businesses(user_id);
create index idx_projects_business on public.projects(business_id);
create index idx_clients_business on public.clients(business_id);
create index idx_deals_business_stage on public.deals(business_id, stage);

-- Integration queries
create index idx_integrations_user_provider on public.integration_configs(user_id, provider);

-- Marketplace queries
create index idx_skill_packs_category_rating on public.skill_packs(category, rating desc);
create index idx_installed_skills_user on public.installed_skills(user_id);

-- Support queries
create index idx_support_tickets_user_status on public.support_tickets(user_id, status);
create index idx_support_tickets_status_priority on public.support_tickets(status, priority);

-- Infrastructure queries
create index idx_health_checks_service_time on public.health_checks(service_name, checked_at desc);
create index idx_alerts_created on public.alerts(created_at desc);
create index idx_system_metrics_name_time on public.system_metrics(metric_name, recorded_at desc);
```

## Functions and Triggers

### Updated_at trigger

```sql
create or replace function update_updated_at_column()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- Apply to all tables with updated_at
create trigger update_users_updated_at before update on public.users
  for each row execute function update_updated_at_column();

create trigger update_customers_updated_at before update on public.customers
  for each row execute function update_updated_at_column();

-- ... apply to all relevant tables
```

### Conversation message count trigger

```sql
create or replace function update_conversation_stats()
returns trigger as $$
begin
  update public.conversations
  set message_count = message_count + 1,
      last_message_at = now(),
      updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$ language plpgsql;

create trigger update_conversation_on_message
  after insert on public.conversation_messages
  for each row execute function update_conversation_stats();
```

## Views

### User dashboard summary

```sql
create view public.user_dashboard as
select
  u.id as user_id,
  u.email,
  u.display_name,
  c.subscription_tier,
  c.subscription_status,
  c.credits_balance,
  c.credits_used,
  count(distinct conv.id) as conversation_count,
  count(distinct mem.id) as memory_count,
  count(distinct task.id) as task_count,
  count(distinct goal.id) as goal_count,
  max(conv.last_message_at) as last_conversation_at,
  max(mem.created_at) as last_memory_at,
  max(task.created_at) as last_task_at
from public.users u
left join public.customers c on c.user_id = u.id
left join public.conversations conv on conv.user_id = u.id
left join public.memories mem on mem.user_id = u.id
left join public.tasks task on task.user_id = u.id
left join public.goals goal on goal.user_id = u.id
group by u.id, u.email, u.display_name, c.subscription_tier, c.subscription_status, c.credits_balance, c.credits_used;
```

### Business performance summary

```sql
create view public.business_performance as
select
  b.id as business_id,
  b.user_id,
  b.name,
  count(distinct p.id) as project_count,
  count(distinct cl.id) as client_count,
  count(distinct d.id) as deal_count,
  sum(d.value) as total_deal_value,
  sum(case when d.stage = 'closed_won' then d.value else 0 end) as won_revenue,
  sum(case when d.stage = 'closed_lost' then d.value else 0 end) as lost_revenue,
  avg(d.probability) as avg_deal_probability,
  count(distinct camp.id) as campaign_count,
  sum(camp.spend) as total_marketing_spend,
  sum(camp.revenue) as total_marketing_revenue
from public.businesses b
left join public.projects p on p.business_id = b.id
left join public.clients cl on cl.business_id = b.id
left join public.deals d on d.business_id = b.id
left join public.campaigns camp on camp.business_id = b.id
group by b.id, b.user_id, b.name;
```

## Migration Strategy

### Phase 1: Core Tables
1. Create users, customers, conversations, memories
2. Enable RLS and create basic policies
3. Create indexes for performance

### Phase 2: Intelligence Engine
1. Create AI usage, voice sessions, agent tasks tables
2. Create automation workflows and executions
3. Add foreign key constraints

### Phase 3: Personal Data
1. Create goals, habits, relationships, travel, tasks tables
2. Create daily plans table
3. Add RLS policies

### Phase 4: Business Data
1. Create businesses, projects, clients, deals, KPIs, campaigns
2. Add relationships and constraints
3. Create business performance view

### Phase 5: Integrations & Marketplace
1. Create integration configs and sync history
2. Create skill packs, installed skills, reviews
3. Add marketplace indexes

### Phase 6: Security & Commercial
1. Create security threats, emergency pauses, devices
2. Create product offers, customer journeys, upsell opportunities
3. Add commercial indexes

### Phase 7: Support & Infrastructure
1. Create support tickets, guides
2. Create deployments, backups, health checks, alerts, metrics
3. Create system views

## Data Retention Policies

```sql
-- Delete old AI usage records (keep 90 days)
create or replace function cleanup_old_ai_usage()
returns void as $$
begin
  delete from public.ai_usage
  where created_at < now() - interval '90 days';
end;
$$ language plpgsql;

-- Delete expired memories
create or replace function cleanup_expired_memories()
returns void as $$
begin
  delete from public.memories
  where expires_at is not null and expires_at < now();
end;
$$ language plpgsql;

-- Schedule cleanup jobs (using pg_cron)
select cron.schedule('cleanup-ai-usage', '0 2 * * *', 'select cleanup_old_ai_usage()');
select cron.schedule('cleanup-memories', '0 3 * * *', 'select cleanup_expired_memories()');
```

## Backup and Recovery

```sql
-- Create backup function
create or replace function create_backup()
returns uuid as $$
declare
  backup_id uuid;
begin
  insert into public.backups (backup_type, status)
  values ('full', 'in_progress')
  returning id into backup_id;
  
  -- Backup logic here (using pg_dump or similar)
  
  update public.backups
  set status = 'completed',
      completed_at = now(),
      size_bytes = 0 -- Calculate actual size
  where id = backup_id;
  
  return backup_id;
end;
$$ language plpgsql;
```

## Monitoring Queries

```sql
-- Active users in last 24 hours
select count(distinct user_id)
from public.ai_usage
where created_at > now() - interval '24 hours';

-- Daily active users
select date_trunc('day', created_at) as date,
       count(distinct user_id) as dau
from public.ai_usage
where created_at > now() - interval '30 days'
group by date_trunc('day', created_at)
order by date desc;

-- Revenue by tier
select subscription_tier,
       count(*) as customers,
       sum(case when subscription_status = 'active' then 1 else 0 end) as active_customers
from public.customers
group by subscription_tier;

-- System health summary
select service_name,
       status,
       avg(response_time_ms) as avg_response_time,
       max(checked_at) as last_check
from public.health_checks
where checked_at > now() - interval '1 hour'
group by service_name, status;
```

## Security Considerations

1. **Encryption**: Encrypt sensitive data at rest (credentials, personal info)
2. **Row Level Security**: Enforce data isolation between users
3. **Audit Logging**: Track all data access and modifications
4. **Backup Encryption**: Encrypt backups with customer-managed keys
5. **API Rate Limiting**: Implement rate limits on all endpoints
6. **Input Validation**: Validate all user inputs server-side
7. **SQL Injection Prevention**: Use parameterized queries
8. **Cross-Site Scripting**: Sanitize all user-generated content

## Performance Optimization

1. **Partitioning**: Partition large tables (ai_usage, system_metrics) by date
2. **Materialized Views**: Pre-compute expensive aggregations
3. **Connection Pooling**: Use PgBouncer for connection management
4. **Read Replicas**: Separate read/write workloads
5. **Caching**: Cache frequently accessed data in Redis
6. **Query Optimization**: Use EXPLAIN ANALYZE for slow queries
7. **Index Maintenance**: Regular VACUUM and ANALYZE

## Compliance

- **GDPR**: Implement data export and deletion requests
- **CCPA**: Provide data access and deletion rights
- **SOC 2**: Maintain audit logs and access controls
- **HIPAA**: Encrypt health-related data if applicable

## Migration Commands

```bash
# Apply migrations
supabase db push

# Generate TypeScript types
supabase gen types typescript --local > src/types/supabase.ts

# Reset database (development only)
supabase db reset

# Create new migration
supabase migration new add_feature_name
```

## Environment Variables

```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
DATABASE_URL=postgresql://postgres:password@db.your-project.supabase.co:5432/postgres
```

## Testing

```sql
-- Test RLS policies
set request.jwt.claim.sub = 'user-uuid';
select * from public.users; -- Should only return current user

-- Test indexes
explain analyze select * from public.ai_usage where user_id = 'user-uuid' and created_at > now() - interval '7 days';

-- Test constraints
insert into public.customers (user_id, subscription_tier) values ('invalid-uuid', 'invalid-tier'); -- Should fail
```

## Troubleshooting

1. **Slow queries**: Check indexes and query plans
2. **RLS issues**: Verify auth.uid() and policies
3. **Connection errors**: Check connection string and SSL settings
4. **Migration failures**: Check for conflicts and dependencies
5. **Performance**: Monitor pg_stat_statements and slow query log

## Support

For issues or questions:
- Check Supabase documentation: https://supabase.com/docs
- Review migration logs: `supabase migration list`
- Monitor database health: Supabase dashboard
- Contact support: support@trinityai.studio
