begin;

create table if not exists public.standings_binomio_riders (
  series_id  uuid not null references public.series(id) on delete cascade,
  rider_id   uuid not null references public.show_riders(id) on delete cascade,
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (series_id, rider_id)
);

alter table public.standings_binomio_riders enable row level security;

update public.series
set standings_config = jsonb_set(
  jsonb_set(
    coalesce(standings_config, '{}'::jsonb),
    '{scopes,mini_series}',
    '{"basis":"class","eligibility":"all","per_day_cap":"first_class"}'::jsonb
  ),
  '{scopes,season}',
  '{"basis":"class","eligibility":"all","per_day_cap":"first_class"}'::jsonb
)
where slug = 'cesqroo';

commit;
