begin;

alter table public.payments add column if not exists season_id uuid references public.circuit_seasons(id);
create index if not exists payments_season_idx on public.payments(season_id);

create or replace view public.v_club_membership_ledger with (security_invoker = true) as
with paid as (
  select club_id, season_id, sum(amount) as amount_paid_mxn
  from public.payments
  where season_id is not null
  group by club_id, season_id
)
select
  coalesce(d.club_id, p.club_id) as club_id,
  coalesce(d.season_id, p.season_id) as season_id,
  coalesce(d.amount_due_mxn, 0) as amount_due_mxn,
  coalesce(p.amount_paid_mxn, 0) as amount_paid_mxn,
  coalesce(d.amount_due_mxn, 0) - coalesce(p.amount_paid_mxn, 0) as balance_owed_mxn
from public.v_club_membership_due d
full join paid p on p.club_id = d.club_id and p.season_id = d.season_id;

commit;
