create table if not exists public.coggins_reminder_log (
  id uuid primary key default gen_random_uuid(),
  club_id uuid references public.clubs(id) on delete cascade,
  sent_at timestamptz not null default now(),
  trigger text not null default 'cron',
  recipients text[] not null default '{}',
  expired_count int not null default 0,
  expiring_count int not null default 0,
  status text not null,
  error text
);

create index if not exists coggins_reminder_log_sent_idx on public.coggins_reminder_log(sent_at desc);

alter table public.coggins_reminder_log enable row level security;
