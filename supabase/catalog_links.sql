alter table public.clubs
  add column if not exists kind text not null default 'circuito';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clubs_kind_check') then
    alter table public.clubs add constraint clubs_kind_check check (kind in ('circuito', 'visitante'));
  end if;
end $$;

alter table public.show_clubs add column if not exists circuit_club_id uuid references public.clubs(id) on delete set null;
alter table public.show_riders add column if not exists circuit_rider_id uuid references public.riders(id) on delete set null;
alter table public.show_horses add column if not exists circuit_horse_id uuid references public.horses(id) on delete set null;

create index if not exists show_clubs_circuit_club_idx on public.show_clubs(circuit_club_id);
create index if not exists show_riders_circuit_rider_idx on public.show_riders(circuit_rider_id);
create index if not exists show_horses_circuit_horse_idx on public.show_horses(circuit_horse_id);

create table if not exists public.catalog_review (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('club', 'rider', 'horse')),
  show_id uuid not null,
  target_id uuid,
  club_id uuid references public.clubs(id) on delete set null,
  reason text not null check (reason in ('new', 'approx', 'other_club', 'ambiguous')),
  typed_name text not null,
  candidates jsonb,
  created_record boolean not null default false,
  event_id uuid,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);

create unique index if not exists catalog_review_open_key on public.catalog_review(kind, show_id) where resolved_at is null;
create index if not exists catalog_review_open_idx on public.catalog_review(resolved_at, kind);

alter table public.catalog_review enable row level security;
