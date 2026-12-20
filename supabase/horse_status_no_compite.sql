do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.horses'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.horses drop constraint %I', c);
  end loop;
end $$;

alter table public.horses
  add constraint horses_status_check check (status in ('active', 'inactive', 'retired', 'no_compite'));
