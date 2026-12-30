-- Add indexes for foreign-key columns flagged by Supabase advisors.
-- These indexes improve joins and cascading deletes without changing row access.
CREATE INDEX IF NOT EXISTS player_favorites_player_id_idx ON public.player_favorites (player_id);
CREATE INDEX IF NOT EXISTS pubkviz_question_deck_question_id_idx ON public.pubkviz_question_deck (question_id);
CREATE INDEX IF NOT EXISTS pubkviz_round_questions_question_id_idx ON public.pubkviz_round_questions (question_id);
CREATE INDEX IF NOT EXISTS pubkviz_web_push_subscriptions_user_id_idx ON public.pubkviz_web_push_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS quiz_feedback_reports_session_id_idx ON public.quiz_feedback_reports (session_id);
CREATE INDEX IF NOT EXISTS quiz_sessions_round_id_idx ON public.quiz_sessions (round_id);
CREATE INDEX IF NOT EXISTS session_questions_question_id_idx ON public.session_questions (question_id);
