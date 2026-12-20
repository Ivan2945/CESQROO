create or replace function public.recalc_membership_horse_fees(p_membership uuid)
returns void
language sql
as $$
  with fee as (
    select s.extra_horse_fee_mxn as extra
    from public.circuit_memberships m
    join public.circuit_seasons s on s.id = m.season_id
    where m.id = p_membership
  ),
  ranked as (
    select id, row_number() over (order by created_at, id) as rn
    from public.circuit_membership_horses
    where membership_id = p_membership and status = 'active'
  )
  update public.circuit_membership_horses h
  set is_included = (r.rn = 1),
      fee_mxn = case when r.rn = 1 then 0 else (select extra from fee) end
  from ranked r
  where h.id = r.id;
$$;

create or replace function public.merge_club_horses(p_keep uuid, p_dup uuid)
returns jsonb
language plpgsql
as $$
declare
  t record;
  o_t record;
  m record;
  v_keep record;
  v_dup record;
  ks uuid;
  ds uuid;
  fk record;
  rh record;
begin
  if p_keep = p_dup then raise exception 'Seleccione dos caballos distintos.'; end if;
  select * into v_keep from public.horses where id = p_keep;
  if not found then raise exception 'Caballo a conservar no encontrado.'; end if;
  select * into v_dup from public.horses where id = p_dup;
  if not found then raise exception 'Caballo duplicado no encontrado.'; end if;

  for t in select * from public.horse_tests where horse_id = p_dup loop
    select * into o_t from public.horse_tests
    where horse_id = p_keep and test_type = t.test_type
    order by test_date desc limit 1;
    if not found then
      update public.horse_tests set horse_id = p_keep, club_id = v_keep.club_id where id = t.id;
    elsif t.test_date > o_t.test_date then
      delete from public.horse_tests where id = o_t.id;
      update public.horse_tests set horse_id = p_keep, club_id = v_keep.club_id where id = t.id;
    else
      delete from public.horse_tests where id = t.id;
    end if;
  end loop;

  if to_regclass('public.horse_tests_archive') is not null then
    execute 'update public.horse_tests_archive set horse_id = $1 where horse_id = $2' using p_keep, p_dup;
  end if;

  for rh in select l.*, coalesce(r.full_name, r.first_name || ' ' || r.last_name) as rider_label
           from public.rider_horses l left join public.riders r on r.id = l.rider_id
           where l.horse_id = p_dup loop
    begin
      insert into public.rider_horses (club_id, rider_id, horse_id, relationship)
      values (v_keep.club_id, rh.rider_id, p_keep, rh.relationship)
      on conflict do nothing;
    exception when foreign_key_violation then
      begin
        insert into public.rider_horses (club_id, rider_id, horse_id, relationship)
        values (rh.club_id, rh.rider_id, p_keep, rh.relationship)
        on conflict do nothing;
      exception when foreign_key_violation then
        raise exception 'No se pudo pasar el jinete % al caballo que se conserva.', rh.rider_label;
      end;
    end;
  end loop;
  delete from public.rider_horses where horse_id = p_dup;

  for m in select distinct membership_id from public.circuit_membership_horses where horse_id = p_dup loop
    update public.circuit_membership_horses h set horse_id = p_keep
    where h.horse_id = p_dup and h.membership_id = m.membership_id
      and not exists (select 1 from public.circuit_membership_horses x where x.membership_id = m.membership_id and x.horse_id = p_keep);
    delete from public.circuit_membership_horses where horse_id = p_dup and membership_id = m.membership_id;
    perform public.recalc_membership_horse_fees(m.membership_id);
  end loop;

  select id into ks from public.show_horses where circuit_horse_id = p_keep limit 1;
  for ds in select id from public.show_horses where circuit_horse_id = p_dup loop
    if ks is null then
      update public.show_horses set circuit_horse_id = p_keep where id = ds;
      ks := ds;
    else
      update public.event_entries set horse_id = ks, horse_name = (select name from public.show_horses where id = ks) where horse_id = ds;
      update public.catalog_review set resolved_at = coalesce(resolved_at, now()) where kind = 'horse' and show_id = ds;
      delete from public.show_horses where id = ds;
    end if;
  end loop;
  update public.catalog_review set target_id = p_keep where kind = 'horse' and target_id = p_dup;
  update public.horse_tests_ocr_staging set horse_id = p_keep where horse_id = p_dup;

  update public.horses set
    microchip = coalesce(nullif(microchip, ''), v_dup.microchip),
    sex = coalesce(nullif(sex, ''), v_dup.sex),
    birth_year = coalesce(birth_year, v_dup.birth_year),
    notes = coalesce(nullif(notes, ''), v_dup.notes)
  where id = p_keep;

  for fk in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.horses'::regclass and c.conrelid <> 'public.horses'::regclass and array_length(c.conkey, 1) = 1
  loop
    begin
      execute format('update %s set %I = $1 where %I = $2', fk.tbl, fk.col, fk.col) using p_keep, p_dup;
    exception when unique_violation then
      raise exception 'No se pudo fusionar: la tabla % ya tiene un registro equivalente para el caballo que se conserva.', fk.tbl;
    end;
  end loop;

  delete from public.horses where id = p_dup;
  return jsonb_build_object('kept', v_keep.name, 'merged', v_dup.name);
end;
$$;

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

revoke all on function public.merge_club_horses(uuid, uuid) from public, anon, authenticated;
revoke all on function public.merge_club_riders(uuid, uuid) from public, anon, authenticated;
revoke all on function public.recalc_membership_horse_fees(uuid) from public, anon, authenticated;

create or replace function public.attach_show_record(p_kind text, p_show uuid, p_target uuid)
returns text
language plpgsql
as $$
declare
  existing uuid;
begin
  if p_kind = 'horse' then
    select id into existing from public.show_horses where circuit_horse_id = p_target and id <> p_show limit 1;
    if existing is null then
      update public.show_horses set circuit_horse_id = p_target where id = p_show;
      return 'linked';
    end if;
    update public.event_entries set horse_id = existing, horse_name = (select name from public.show_horses where id = existing) where horse_id = p_show;
    update public.catalog_review set resolved_at = coalesce(resolved_at, now()) where kind = 'horse' and show_id = p_show;
    delete from public.show_horses where id = p_show;
    return 'merged';
  elsif p_kind = 'rider' then
    select id into existing from public.show_riders where circuit_rider_id = p_target and id <> p_show limit 1;
    if existing is null then
      update public.show_riders set circuit_rider_id = p_target where id = p_show;
      return 'linked';
    end if;
    update public.event_entries set rider_id = existing,
      rider_name = (select coalesce(nullif(trim(full_name), ''), trim(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))) from public.show_riders where id = existing)
    where rider_id = p_show;
    if to_regclass('public.standings_binomio_riders') is not null then
      update public.standings_binomio_riders b set rider_id = existing
      where b.rider_id = p_show
        and not exists (select 1 from public.standings_binomio_riders x where x.series_id = b.series_id and x.rider_id = existing);
    end if;
    update public.catalog_review set resolved_at = coalesce(resolved_at, now()) where kind = 'rider' and show_id = p_show;
    delete from public.show_riders where id = p_show;
    return 'merged';
  else
    update public.show_clubs set circuit_club_id = p_target where id = p_show;
    return 'linked';
  end if;
end;
$$;

revoke all on function public.attach_show_record(text, uuid, uuid) from public, anon, authenticated;
