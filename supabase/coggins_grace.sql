alter table public.series
  add column if not exists coggins_grace_days int not null default 0;
