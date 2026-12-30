-- Restrict privileged RPCs to authenticated Supabase sessions.
-- Anonymous quiz play still uses Supabase anonymous auth, which has the
-- authenticated Postgres role; these grants remain intact.
REVOKE EXECUTE ON FUNCTION public.pubkviz_duel_accept(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pubkviz_duel_cancel(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pubkviz_duel_create(text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pubkviz_duel_decline(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pubkviz_duel_detail(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pubkviz_duel_list() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pubkviz_duel_players(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pubkviz_question(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pubkviz_rate_difficulty(text, text) FROM PUBLIC, anon;

-- This is a trigger-only function, not a client RPC.
REVOKE EXECUTE ON FUNCTION public.pubkviz_mark_duel_sessions() FROM PUBLIC, anon, authenticated;
