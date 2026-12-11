-- =============================================================================
-- Hanzi HSK 1–2 · Esquema Supabase (Google OAuth + Ranking de clase + Sync)
-- Ejecuta este script completo en el SQL Editor de tu proyecto Supabase.
-- =============================================================================

-- 1. Tabla pública (para usuarios autenticados) con el perfil y ranking de estadísticas
create table if not exists public.leaderboard_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Estudiante',
  avatar_url text,
  class_code text not null default 'GENERAL',
  total_xp integer not null default 0 check (total_xp >= 0),
  weekly_xp integer not null default 0 check (weekly_xp >= 0),
  week_key text not null default '',
  mastered_count integer not null default 0 check (mastered_count >= 0),
  hsk1_mastered integer not null default 0 check (hsk1_mastered >= 0),
  hsk2_mastered integer not null default 0 check (hsk2_mastered >= 0),
  practiced_count integer not null default 0 check (practiced_count >= 0),
  quiz_accuracy integer not null default 0 check (quiz_accuracy >= 0 and quiz_accuracy <= 100),
  current_streak integer not null default 0 check (current_streak >= 0),
  best_streak integer not null default 0 check (best_streak >= 0),
  total_reviews integer not null default 0 check (total_reviews >= 0),
  total_quizzes integer not null default 0 check (total_quizzes >= 0),
  updated_at timestamptz not null default now()
);

-- Índices para consultas rápidas de ranking por clase y global
create index if not exists idx_lb_class_total_xp
  on public.leaderboard_profiles (class_code, total_xp desc);

create index if not exists idx_lb_class_weekly_xp
  on public.leaderboard_profiles (class_code, week_key, weekly_xp desc);

create index if not exists idx_lb_global_total_xp
  on public.leaderboard_profiles (total_xp desc);

create index if not exists idx_lb_mastered
  on public.leaderboard_profiles (mastered_count desc, quiz_accuracy desc);

create index if not exists idx_lb_streak
  on public.leaderboard_profiles (current_streak desc, best_streak desc);

-- 2. Tabla privada para sincronizar progreso y mnemotecnias entre dispositivos del mismo usuario
create table if not exists public.user_cloud_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  store_json jsonb not null,
  updated_at timestamptz not null default now()
);

-- 3. Seguridad a nivel de fila (Row Level Security)
alter table public.leaderboard_profiles enable row level security;
alter table public.user_cloud_state enable row level security;

-- Políticas de leaderboard_profiles:
-- Cualquier compañero autenticado puede ver el ranking
drop policy if exists "Authenticated users can view leaderboard" on public.leaderboard_profiles;
create policy "Authenticated users can view leaderboard"
  on public.leaderboard_profiles
  for select
  to authenticated
  using (true);

-- Cada usuario solo puede crear/editar/borrar su propia fila
drop policy if exists "Users can insert own leaderboard profile" on public.leaderboard_profiles;
create policy "Users can insert own leaderboard profile"
  on public.leaderboard_profiles
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own leaderboard profile" on public.leaderboard_profiles;
create policy "Users can update own leaderboard profile"
  on public.leaderboard_profiles
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own leaderboard profile" on public.leaderboard_profiles;
create policy "Users can delete own leaderboard profile"
  on public.leaderboard_profiles
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Políticas de user_cloud_state (estrictamente privadas por usuario):
drop policy if exists "Users manage own cloud state" on public.user_cloud_state;
create policy "Users manage own cloud state"
  on public.user_cloud_state
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Trigger automático al registrarse con Google para crear el perfil inicial
create or replace function public.handle_new_hanzi_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_avatar text;
begin
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(coalesce(new.email, 'Estudiante'), '@', 1)
  );
  v_avatar := coalesce(
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'picture'
  );

  insert into public.leaderboard_profiles (user_id, display_name, avatar_url)
  values (new.id, left(v_name, 40), v_avatar)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_hanzi on auth.users;
create trigger on_auth_user_created_hanzi
  after insert on auth.users
  for each row
  execute function public.handle_new_hanzi_user();
