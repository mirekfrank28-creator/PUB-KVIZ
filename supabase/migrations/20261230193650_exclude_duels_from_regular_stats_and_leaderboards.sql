-- Snapshot of the live Supabase migration applied on 2026-12-30.
alter table public.quiz_sessions
  add column if not exists is_duel boolean not null default false;

update public.quiz_sessions s
set is_duel=true
where exists (
 select 1 from public.pubkviz_duels d
 where d.challenger_session_id=s.id or d.opponent_session_id=s.id
);

create or replace function public.pubkviz_mark_duel_sessions()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
 if new.challenger_session_id is not null then
  update public.quiz_sessions set is_duel=true where id=new.challenger_session_id;
 end if;
 if new.opponent_session_id is not null then
  update public.quiz_sessions set is_duel=true where id=new.opponent_session_id;
 end if;
 return new;
end;
$$;

drop trigger if exists trg_pubkviz_mark_duel_sessions on public.pubkviz_duels;
create trigger trg_pubkviz_mark_duel_sessions
after insert or update of challenger_session_id,opponent_session_id on public.pubkviz_duels
for each row execute function public.pubkviz_mark_duel_sessions();

do $$
declare
 v_def text;
 v_old text;
 v_new text;
 v_sig regprocedure;
begin
 v_sig := 'public.pubkviz_public_profile_by_nickname(text)'::regprocedure;
 v_def := pg_get_functiondef(v_sig);
 v_old := 'WHERE s.completed_at IS NOT NULL AND s.player_id IS NOT NULL';
 v_new := 'WHERE s.completed_at IS NOT NULL AND s.player_id IS NOT NULL AND s.is_duel = false';
 if position(v_old in v_def)=0 then raise exception 'Profile stats filter pattern not found'; end if;
 execute replace(v_def,v_old,v_new);

 for v_sig in
  select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('pubkviz_leaderboard_period','pubkviz_leaderboard_tag')
 loop
  v_def:=pg_get_functiondef(v_sig);
  if position('and s.completed_at is not null' in lower(v_def))>0 then
   v_def:=regexp_replace(v_def,'(?i)and s\.completed_at is not null','and s.completed_at is not null and s.is_duel = false','g');
   execute v_def;
  end if;
 end loop;

 for v_sig in
  select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('pubkviz_player_answer_stats','pubkviz_player_closed_best_places')
 loop
  v_def:=pg_get_functiondef(v_sig);
  if position('s.completed_at is not null' in lower(v_def))>0 then
   v_def:=regexp_replace(v_def,'(?i)s\.completed_at is not null','s.completed_at is not null and s.is_duel = false','g');
   execute v_def;
  end if;
 end loop;

 v_sig := 'public.pubkviz_history_detail(uuid)'::regprocedure;
 v_def:=pg_get_functiondef(v_sig);
 if position('and completed_at is not null' in lower(v_def))=0 then raise exception 'History detail filter pattern not found'; end if;
 v_def:=regexp_replace(v_def,'(?i)and completed_at is not null;','and completed_at is not null and is_duel = false;');
 execute v_def;
end;
$$;
