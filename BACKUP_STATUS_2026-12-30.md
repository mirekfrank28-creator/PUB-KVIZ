# Mozkovna backup snapshot — 2026-12-30

This branch is a point-in-time source snapshot created from main commit
a4c3fca85ea116649ada15a113ad3030c022ee93.

Branch: backup/pre-premium-2026-12-30

It preserves the application source, static assets, GitHub Pages workflow,
Supabase SQL files and migrations tracked in Git at the snapshot point.

Additional live Supabase migrations captured from the connected project:
- 20261230192918_secure_duel_favorites_list.sql
- 20261230193650_exclude_duels_from_regular_stats_and_leaderboards.sql

IMPORTANT: this is a source-code and migration backup, not a complete database
data backup. It does NOT contain auth.users, player personal data, quiz history,
duel records, storage objects, push subscription secrets, API keys, or other
live database rows. Do not put those in this public Git repository.

For production readiness, create a separate encrypted database export and
test restoring it into a separate Supabase project. Keep credentials and
service-role keys outside GitHub. Verify the backup by restoring it, not just
by checking that an export file exists.
