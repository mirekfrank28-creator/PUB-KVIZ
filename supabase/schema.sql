-- PUB KVIZ: základní veřejný žebříček
-- Spusť celý skript v Supabase Dashboard -> SQL Editor -> New query.
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  nickname text not null unique check (char_length(nickname) between 2 and 18),
  total_points integer not null default 0 check (total_points >= 0),
  quizzes_played integer not null default 0 check (quizzes_played >= 0),
  created_at timestamptz not null default now()
);
alter table public.players enable row level security;
drop policy if exists "Anyone can read leaderboard" on public.players;
create policy "Anyone can read leaderboard"
on public.players for select to anon, authenticated using (true);
create or replace view public.leaderboard_public
with (security_invoker = true) as
select nickname, total_points, quizzes_played
from public.players
order by total_points desc, quizzes_played desc
limit 100;
grant select on public.leaderboard_public to anon, authenticated;
grant select on public.players to anon, authenticated;
