create table if not exists public.change_log (
  id bigserial primary key,
  tx bigint not null default txid_current(),
  table_name text not null,
  op text not null,
  pk jsonb not null,
  old_row jsonb,
  new_row jsonb,
  club_ids uuid[] not null default '{}',
  actor uuid,
  created_at timestamptz not null default now(),
  undo_of bigint,
  undone_at timestamptz,
  undone_by uuid
);

create index if not exists change_log_created_idx on public.change_log (created_at desc);
create index if not exists change_log_tx_idx on public.change_log (tx);
create index if not exists change_log_pk_idx on public.change_log (table_name, pk);
create index if not exists change_log_clubs_idx on public.change_log using gin (club_ids);
alter table public.change_log enable row level security;

create or replace function public.current_actor()
returns uuid
language plpgsql
stable
as $$
declare
  v uuid;
begin
  begin
    v := auth.uid();
  exception when others then
    v := null;
  end;
  if v is null then
    begin
      v := nullif(current_setting('request.headers', true)::json->>'x-actor-id', '')::uuid;
    exception when others then
      v := null;
    end;
  end if;
  return v;
end;
$$;

create or replace function public.log_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(to_jsonb(new), to_jsonb(old));
  v_pk jsonb := '{}';
  v_clubs uuid[];
  c text;
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;

  for c in
    select a.attname
    from pg_index i
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
    where i.indrelid = tg_relid and i.indisprimary
  loop
    v_pk := v_pk || jsonb_build_object(c, v_row->c);
  end loop;

  if tg_table_name = 'clubs' then
    v_clubs := array[(v_row->>'id')::uuid];
  elsif tg_table_name = 'circuit_membership_horses' then
    select array_agg(distinct m.club_id) into v_clubs
    from public.circuit_memberships m
    where m.id in ((v_old->>'membership_id')::uuid, (v_new->>'membership_id')::uuid);
  elsif tg_table_name = 'rider_horses' then
    select array_agg(distinct x) into v_clubs from (
      select (v_old->>'club_id')::uuid as x
      union select (v_new->>'club_id')::uuid
      union select r.club_id from public.riders r where r.id = (v_row->>'rider_id')::uuid
      union select h.club_id from public.horses h where h.id = (v_row->>'horse_id')::uuid
    ) s where x is not null;
  else
    select array_agg(distinct x) into v_clubs from (
      select (v_old->>'club_id')::uuid as x
      union select (v_new->>'club_id')::uuid
    ) s where x is not null;
  end if;

  insert into public.change_log (table_name, op, pk, old_row, new_row, club_ids, actor)
  values (tg_table_name, tg_op, v_pk, v_old, v_new, coalesce(v_clubs, '{}'), public.current_actor());

  if random() < 0.02 then
    delete from public.change_log where created_at < now() - interval '7 days';
  end if;

  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['horses', 'riders', 'rider_horses', 'horse_tests', 'circuit_memberships', 'circuit_membership_horses', 'clubs'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists zz_log_change on public.%I', t);
      execute format('create trigger zz_log_change after insert or update or delete on public.%I for each row execute function public.log_change()', t);
    end if;
  end loop;
end $$;

create or replace function public.undo_change_tx(p_tx bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e record;
  pending bigint[];
  still bigint[];
  v_where text;
  v_cols text;
  progress boolean;
begin
  if not exists (select 1 from public.change_log where tx = p_tx) then
    raise exception 'Operación no encontrada.';
  end if;
  if exists (select 1 from public.change_log where tx = p_tx and undone_at is not null) then
    raise exception 'Esta operación ya fue deshecha.';
  end if;
  if exists (
    select 1
    from public.change_log a
    join public.change_log b on b.table_name = a.table_name and b.pk = a.pk and b.id > a.id and b.tx <> p_tx
    where a.tx = p_tx and b.undone_at is null and b.undo_of is null
  ) then
    raise exception 'Hay cambios posteriores sobre estos registros. Deshaga primero los más recientes.';
  end if;

  select array_agg(id order by id desc) into pending from public.change_log where tx = p_tx;

  loop
    still := '{}';
    progress := false;
    for e in select * from public.change_log where id = any (pending) order by id desc loop
      select string_agg(format('%I = %L', k, e.pk->>k), ' and ') into v_where from jsonb_object_keys(e.pk) k;
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
      from pg_attribute a
      where a.attrelid = ('public.' || e.table_name)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
        and (e.old_row ? a.attname);
      begin
        if e.op = 'INSERT' then
          execute format('delete from public.%I where %s', e.table_name, v_where);
        elsif e.op = 'DELETE' then
          execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing', e.table_name, v_cols, v_cols, e.table_name) using e.old_row;
        else
          execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where %s', e.table_name, v_cols, v_cols, e.table_name,
            (select string_agg(format('%I = %L', k, e.new_row->>k), ' and ') from jsonb_object_keys(e.pk) k)) using e.old_row;
        end if;
        progress := true;
      exception when foreign_key_violation then
        still := still || e.id;
      end;
    end loop;
    exit when cardinality(still) = 0;
    if not progress then
      raise exception 'No se pudo deshacer: hay registros relacionados que ya no existen.';
    end if;
    pending := still;
  end loop;

  update public.change_log set undone_at = now(), undone_by = public.current_actor() where tx = p_tx;
  update public.change_log set undo_of = p_tx where tx = txid_current();
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.undo_change_tx(bigint) from public, anon, authenticated;

create table if not exists public.club_transfers (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('horse', 'rider')),
  record_id uuid not null,
  record_name text,
  from_club_id uuid not null references public.clubs(id) on delete cascade,
  to_club_id uuid not null references public.clubs(id) on delete cascade,
  move_horses boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled')),
  requested_by uuid,
  requested_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz
);

create unique index if not exists club_transfers_one_pending on public.club_transfers (kind, record_id) where status = 'pending';
create index if not exists club_transfers_to_idx on public.club_transfers (to_club_id, status);
create index if not exists club_transfers_from_idx on public.club_transfers (from_club_id, status);
alter table public.club_transfers enable row level security;
