create sequence if not exists public.rider_reg_seq;
create sequence if not exists public.horse_reg_seq;

create or replace function public.next_reg_number(prefix text, seq regclass, tbl regclass)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v bigint;
  candidate text;
  taken boolean;
begin
  loop
    v := nextval(seq);
    candidate := prefix || lpad(v::text, greatest(4, length(v::text)), '0');
    execute format('select exists (select 1 from %s where reg_number = $1)', tbl) into taken using candidate;
    exit when not taken;
  end loop;
  return candidate;
end;
$$;

grant execute on function public.next_reg_number(text, regclass, regclass) to authenticated, service_role;

alter table public.riders add column if not exists reg_number text;
alter table public.horses add column if not exists reg_number text;

update public.riders set reg_number = v.reg
from (values ('ivan arcila', 'J0001'), ('clemence wirtz', 'J0002')) as v(name, reg)
where public.riders.id = (
  select r.id from public.riders r
  where regexp_replace(translate(lower(coalesce(nullif(trim(r.full_name), ''), r.first_name || ' ' || r.last_name)), 'áéíóúüñ', 'aeiouun'), '\s+', ' ', 'g') = v.name
  order by r.created_at nulls last, r.id
  limit 1
)
and not exists (select 1 from public.riders x where x.reg_number = v.reg);

update public.horses set reg_number = v.reg
from (values ('darrys champ', 'C0001'), ('pacifico azul lp', 'C0002')) as v(name, reg)
where public.horses.id = (
  select h.id from public.horses h
  where regexp_replace(translate(lower(trim(h.name)), 'áéíóúüñ', 'aeiouun'), '\s+', ' ', 'g') = v.name
  order by h.created_at nulls last, h.id
  limit 1
)
and not exists (select 1 from public.horses x where x.reg_number = v.reg);

do $$
declare r record;
begin
  for r in select id from public.riders where reg_number is null order by created_at nulls last, id loop
    update public.riders
    set reg_number = public.next_reg_number('J', 'public.rider_reg_seq', 'public.riders')
    where id = r.id;
  end loop;
  for r in select id from public.horses where reg_number is null order by created_at nulls last, id loop
    update public.horses
    set reg_number = public.next_reg_number('C', 'public.horse_reg_seq', 'public.horses')
    where id = r.id;
  end loop;
end $$;

alter table public.riders
  alter column reg_number set default public.next_reg_number('J', 'public.rider_reg_seq', 'public.riders'),
  alter column reg_number set not null;
alter table public.horses
  alter column reg_number set default public.next_reg_number('C', 'public.horse_reg_seq', 'public.horses'),
  alter column reg_number set not null;

create unique index if not exists riders_reg_number_key on public.riders(reg_number);
create unique index if not exists horses_reg_number_key on public.horses(reg_number);

select 'rider' as tipo, reg_number, coalesce(full_name, first_name || ' ' || last_name) as nombre from public.riders where reg_number in ('J0001', 'J0002', 'J0003')
union all
select 'horse', reg_number, name from public.horses where reg_number in ('C0001', 'C0002', 'C0003')
order by 1, 2;
