alter table public.clubs add column if not exists archived_at timestamptz;

create table if not exists public.club_archive_snapshot (
  club_id uuid not null references public.clubs(id) on delete cascade,
  kind text not null check (kind in ('horse', 'rider')),
  record_id uuid not null,
  prev_status text,
  primary key (club_id, kind, record_id)
);
alter table public.club_archive_snapshot enable row level security;

create or replace function public.set_club_archived(p_club uuid, p_archive boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_riders int := 0;
  v_horses int := 0;
begin
  if not exists (select 1 from public.clubs where id = p_club) then
    raise exception 'Club no encontrado.';
  end if;

  if p_archive then
    if exists (select 1 from public.clubs where id = p_club and archived_at is not null) then
      raise exception 'El club ya está archivado.';
    end if;
    delete from public.club_archive_snapshot where club_id = p_club;
    insert into public.club_archive_snapshot (club_id, kind, record_id, prev_status)
    select p_club, 'rider', id, status from public.riders where club_id = p_club and status is distinct from 'archived';
    insert into public.club_archive_snapshot (club_id, kind, record_id, prev_status)
    select p_club, 'horse', id, status from public.horses where club_id = p_club and status is distinct from 'archived';

    update public.clubs set archived_at = now() where id = p_club;
    update public.riders set status = 'archived' where club_id = p_club and status is distinct from 'archived';
    get diagnostics v_riders = row_count;
    update public.horses set status = 'archived' where club_id = p_club and status is distinct from 'archived';
    get diagnostics v_horses = row_count;
    if to_regclass('public.club_transfers') is not null then
      update public.club_transfers set status = 'cancelled', decided_at = now()
      where status = 'pending' and (from_club_id = p_club or to_club_id = p_club);
    end if;
  else
    update public.riders r set status = coalesce(s.prev_status, 'active')
    from public.club_archive_snapshot s
    where s.club_id = p_club and s.kind = 'rider' and s.record_id = r.id and r.club_id = p_club and r.status = 'archived';
    get diagnostics v_riders = row_count;
    update public.horses h set status = coalesce(s.prev_status, 'active')
    from public.club_archive_snapshot s
    where s.club_id = p_club and s.kind = 'horse' and s.record_id = h.id and h.club_id = p_club and h.status = 'archived';
    get diagnostics v_horses = row_count;
    delete from public.club_archive_snapshot where club_id = p_club;
    update public.clubs set archived_at = null where id = p_club;
  end if;

  return jsonb_build_object('riders', v_riders, 'horses', v_horses);
end;
$$;

revoke all on function public.set_club_archived(uuid, boolean) from public, anon, authenticated;
