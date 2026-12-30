-- Keep the duel status constraint aligned with pubkviz_duel_cancel().
-- Cancelled challenges are hidden from the active duel list but must be a valid state.
alter table public.pubkviz_duels
  drop constraint if exists pubkviz_duels_status_check;

alter table public.pubkviz_duels
  add constraint pubkviz_duels_status_check
  check (status in ('pending', 'accepted', 'completed', 'declined', 'cancelled'));
