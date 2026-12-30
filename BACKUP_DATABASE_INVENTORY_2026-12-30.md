# Mozkovna — database inventory at 2026-12-30

Supabase project: bzzdimfxddkstoqkzcps
Region: eu-west-1
Status at capture: ACTIVE_HEALTHY
Postgres major version: 17

## Public tables visible in the connected project

Approximate row counts at capture time:
- question_bank: 800
- quiz_sessions: 50
- session_questions: 1,000
- pubkviz_question_deck: 529
- pubkviz_rotation_state: 1
- pubkviz_rounds: 1
- pubkviz_round_questions: 20
- player_profiles: 6
- pubkviz_difficulty_feedback: 1
- player_favorites: 2
- pubkviz_web_push_subscriptions: 0
- pubkviz_push_dispatches: 0
- quiz_feedback_reports: 1
- player_private_tags: 1
- pubkviz_duels: 6

Counts are approximate snapshots, not a backup of row contents.

## Migration ledger reported by Supabase

- 20261229101913 pubkviz_game_engine
- 20261229110348 pubkviz_fix_crypto_search_path
- 20261229111029 pubkviz_detailed_answer_review
- 20261229113433 pubkviz_shuffle_options_per_session
- 20261229114346 pubkviz_shared_12_hour_question_rotation
- 20261229114518 pubkviz_individual_random_question_sets
- 20261229114805 pubkviz_persistent_player_profiles_and_history
- 20261229115913 pubkviz_auth_rpc_restrictions
- 20261229115932 pubkviz_bind_game_tokens_to_user
- 20261229182737 add_period_leaderboards
- 20261229183216 leaderboard_sort_modes
- 20261229185204 public_player_profiles_and_game_history
- 20261229185242 calculate_public_best_rank_across_all_players
- 20261229201433 private_quiz_difficulty_feedback
- 20261229211512 exclude_guest_players_from_leaderboard
- 20261230093313 add_hall_of_fame_player_search
- 20261230100548 add_world_flags_quiz_questions
- 20261230104519 add_quiz_feedback_reports
- 20261230115428 preserve_feedback_when_player_sessions_reset
- 20261230135608 add_private_player_tags
- 20261230142735 add_foreign_key_indexes
- 20261230142822 restrict_legacy_leaderboard_view
- 20261230142909 align_question_time_limits
- 20261230145024 add_photo_landmarks_quiz
- 20261230145110 give_landmark_photos_more_time
- 20261230150255 serve_landmark_photos_from_site
- 20261230192118 restrict_duel_cancellation_after_one_hour
- 20261230192918 secure_duel_favorites_list
- 20261230193650 exclude_duels_from_regular_stats_and_leaderboards

## Backup boundary

This repository branch preserves source code, tracked SQL, and this database
inventory. It is not a full database dump. It does not contain table row data,
Auth users, Storage objects, push endpoints/keys, secrets, or service-role keys.

Before public commercial launch, create an encrypted off-site PostgreSQL dump
and a separate Storage export, store them outside this public repository, and
test restoration into a separate Supabase project. Do not commit credentials,
personal data, auth records, or push secrets to Git.
