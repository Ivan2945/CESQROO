alter table public.clubs
  add column if not exists short_name text,
  add column if not exists representative text,
  add column if not exists coach text,
  add column if not exists phone text,
  add column if not exists email text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists address text,
  add column if not exists notes text;
