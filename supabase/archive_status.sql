do $$
declare
  c text;
  v text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.horses'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.horses drop constraint %I', c);
  end loop;
  update public.horses set status = 'archived' where status = 'retired';
  update public.horses set status = 'inactive' where status = 'no_compite';
  select string_agg(quote_literal(s), ', ') into v from (
    select unnest(array['active', 'inactive', 'archived']) as s
    union
    select distinct status from public.horses where status is not null
  ) x;
  execute format('alter table public.horses add constraint horses_status_check check (status in (%s))', v);

  for c in
    select conname from pg_constraint
    where conrelid = 'public.riders'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.riders drop constraint %I', c);
  end loop;
  select string_agg(quote_literal(s), ', ') into v from (
    select unnest(array['active', 'inactive', 'archived']) as s
    union
    select distinct status from public.riders where status is not null
  ) x;
  execute format('alter table public.riders add constraint riders_status_check check (status in (%s))', v);
end $$;
