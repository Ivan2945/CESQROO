alter table public.series add column if not exists season_calendar jsonb not null default '{}'::jsonb;
