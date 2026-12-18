alter table public.horse_tests_ocr_staging
  add column if not exists club_id uuid references public.clubs(id) on delete cascade,
  add column if not exists created_by uuid,
  add column if not exists orden_servicio text,
  add column if not exists sex text,
  add column if not exists age int,
  add column if not exists breed text,
  add column if not exists flags text[] not null default '{}';

alter table public.horse_tests
  add column if not exists source_path text;

create index if not exists horse_tests_reg_number_idx on public.horse_tests(reg_number);
create index if not exists horse_tests_ocr_staging_batch_idx on public.horse_tests_ocr_staging(batch_id);
