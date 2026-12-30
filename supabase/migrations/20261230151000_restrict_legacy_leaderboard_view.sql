-- The browser app uses the guarded leaderboard RPCs, not this legacy view.
-- Remove direct Data API access so the SECURITY DEFINER view cannot bypass RLS.
REVOKE SELECT ON TABLE public.leaderboard_public FROM anon, authenticated;
