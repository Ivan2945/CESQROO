do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.rider_horses'::regclass and contype = 'f'
      and confrelid in ('public.horses'::regclass, 'public.riders'::regclass)
      and array_length(conkey, 1) > 1
  loop
    execute format('alter table public.rider_horses drop constraint %I', c.conname);
  end loop;

  if not exists (select 1 from pg_constraint where conrelid = 'public.rider_horses'::regclass and contype = 'f' and confrelid = 'public.horses'::regclass) then
    alter table public.rider_horses add constraint rider_horses_horse_fk foreign key (horse_id) references public.horses(id) on delete cascade;
  end if;

  if not exists (select 1 from pg_constraint where conrelid = 'public.rider_horses'::regclass and contype = 'f' and confrelid = 'public.riders'::regclass) then
    alter table public.rider_horses add constraint rider_horses_rider_fk foreign key (rider_id) references public.riders(id) on delete cascade;
  end if;
end $$;

create or replace function public.merge_club_riders(p_keep uuid, p_dup uuid)
returns jsonb
language plpgsql
as $$
declare
  dm record;
  km record;
  v_keep record;
  v_dup record;
  ks uuid;
  ds uuid;
  fk record;
  rh record;
begin
  if p_keep = p_dup then raise exception 'Seleccione dos jinetes distintos.'; end if;
  select * into v_keep from public.riders where id = p_keep;
  if not found then raise exception 'Jinete a conservar no encontrado.'; end if;
  select * into v_dup from public.riders where id = p_dup;
  if not found then raise exception 'Jinete duplicado no encontrado.'; end if;

  for rh in select l.*, h.name as horse_label
           from public.rider_horses l left join public.horses h on h.id = l.horse_id
           where l.rider_id = p_dup loop
    begin
      insert into public.rider_horses (club_id, rider_id, horse_id, relationship)
      values (rh.club_id, p_keep, rh.horse_id, rh.relationship)
      on conflict do nothing;
    exception when foreign_key_violation then
      begin
        insert into public.rider_horses (club_id, rider_id, horse_id, relationship)
        values (v_keep.club_id, p_keep, rh.horse_id, rh.relationship)
        on conflict do nothing;
      exception when foreign_key_violation then
        raise exception 'No se pudo pasar el caballo % al jinete que se conserva.', rh.horse_label;
      end;
    end;
  end loop;
  delete from public.rider_horses where rider_id = p_dup;

  for dm in select * from public.circuit_memberships where rider_id = p_dup loop
    select * into km from public.circuit_memberships where rider_id = p_keep and season_id = dm.season_id;
    if not found then
      update public.circuit_memberships set rider_id = p_keep where id = dm.id;
    else
      update public.circuit_membership_horses h set membership_id = km.id
      where h.membership_id = dm.id
        and not exists (select 1 from public.circuit_membership_horses x where x.membership_id = km.id and x.horse_id = h.horse_id);
      delete from public.circuit_membership_horses where membership_id = dm.id;
      if dm.status = 'active' and km.status <> 'active' then
        update public.circuit_memberships set status = 'active', registered_on = least(km.registered_on, dm.registered_on) where id = km.id;
      elsif dm.status = 'active' then
        update public.circuit_memberships set registered_on = least(km.registered_on, dm.registered_on) where id = km.id;
      end if;
      delete from public.circuit_memberships where id = dm.id;
      perform public.recalc_membership_horse_fees(km.id);
    end if;
  end loop;

  select id into ks from public.show_riders where circuit_rider_id = p_keep limit 1;
  for ds in select id from public.show_riders where circuit_rider_id = p_dup loop
    if ks is null then
      update public.show_riders set circuit_rider_id = p_keep where id = ds;
      ks := ds;
    else
      update public.event_entries set rider_id = ks,
        rider_name = (select coalesce(nullif(trim(full_name), ''), trim(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))) from public.show_riders where id = ks)
      where rider_id = ds;
      if to_regclass('public.standings_binomio_riders') is not null then
        update public.standings_binomio_riders b set rider_id = ks
        where b.rider_id = ds
          and not exists (select 1 from public.standings_binomio_riders x where x.series_id = b.series_id and x.rider_id = ks);
      end if;
      update public.catalog_review set resolved_at = coalesce(resolved_at, now()) where kind = 'rider' and show_id = ds;
      delete from public.show_riders where id = ds;
    end if;
  end loop;
  update public.catalog_review set target_id = p_keep where kind = 'rider' and target_id = p_dup;

  update public.riders set
    email = coalesce(nullif(email, ''), v_dup.email),
    phone = coalesce(nullif(phone, ''), v_dup.phone)
  where id = p_keep;

  for fk in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.riders'::regclass and c.conrelid <> 'public.riders'::regclass and array_length(c.conkey, 1) = 1
  loop
    begin
      execute format('update %s set %I = $1 where %I = $2', fk.tbl, fk.col, fk.col) using p_keep, p_dup;
    exception when unique_violation then
      raise exception 'No se pudo fusionar: la tabla % ya tiene un registro equivalente para el jinete que se conserva.', fk.tbl;
    end;
  end loop;

  delete from public.riders where id = p_dup;
  return jsonb_build_object('kept', coalesce(v_keep.full_name, v_keep.first_name || ' ' || v_keep.last_name), 'merged', coalesce(v_dup.full_name, v_dup.first_name || ' ' || v_dup.last_name));
end;
$$;

revoke all on function public.merge_club_riders(uuid, uuid) from public, anon, authenticated;

select conname, pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid = 'public.rider_horses'::regclass
union all
select tgname, 'trigger' from pg_trigger where tgrelid = 'public.rider_horses'::regclass and not tgisinternal;
