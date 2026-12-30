-- Snapshot of the live Supabase migration applied on 2026-12-30.
create or replace function public.pubkviz_duel_favorite_players()
returns table(user_id uuid, nickname text, avatar text, avatar_url text)
language sql
stable
security definer
set search_path = ''
as $function$
  select p.user_id,p.nickname,p.avatar,p.avatar_url
  from public.player_favorites f
  join public.player_profiles p on p.user_id=f.player_id
  where f.owner_id=auth.uid()
    and coalesce((auth.jwt()->>'is_anonymous')::boolean,true)=false
    and auth.jwt()->>'email' is not null
  order by lower(p.nickname);
$function$;
revoke all on function public.pubkviz_duel_favorite_players() from public;
grant execute on function public.pubkviz_duel_favorite_players() to authenticated;
