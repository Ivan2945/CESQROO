do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.event_class_setup'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%time_only%'
  loop
    execute format('alter table public.event_class_setup drop constraint %I', c);
  end loop;
end $$;
