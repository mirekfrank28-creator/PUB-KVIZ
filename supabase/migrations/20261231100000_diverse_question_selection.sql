-- 2026-12-31: rozmanitejsi vyber otazek a ochrana proti nedavnym opakovanim.
-- Vybira 20 otazek ze vsech aktivnich kategorii a uprednostni otazky,
-- ktere hrac nedostal v poslednich peti kvizech. Pokud by po odfiltrovani
-- nezbylo 20 otazek, okno se automaticky zmensi (5 -> 3 -> 1 -> 0).
create or replace function public.pubkviz_start(p_nickname text)
returns jsonb language plpgsql security definer
set search_path='public','extensions'
as $function$
declare
 v_token text; v_session uuid; v_count integer; v_uid uuid; v_player_id uuid;
 v_avoid_sessions integer := 5;
begin
 v_uid:=auth.uid();
 if v_uid is null then raise exception 'Nejdřív se přihlas nebo vytvoř hráčský profil.'; end if;
 if p_nickname is null or char_length(trim(p_nickname)) not between 2 and 18 then raise exception 'Přezdívka musí mít 2 až 18 znaků.'; end if;
 if not exists(select 1 from public.player_profiles where user_id=v_uid) then raise exception 'Nejdřív dokonči vytvoření hráčského profilu.'; end if;
 if exists(select 1 from public.player_profiles where user_id=v_uid and nickname<>trim(p_nickname)) then raise exception 'Přezdívka nesouhlasí s profilem.'; end if;
 select count(*) into v_count from public.question_bank where active;
 if v_count<20 then raise exception 'V databázi není alespoň 20 aktivních otázek.'; end if;
 if (select count(distinct category) from public.question_bank where active)<13 then raise exception 'Kvíz vyžaduje alespoň 13 aktivních kategorií.'; end if;
 select case when not u.is_anonymous and u.email_confirmed_at is not null then u.id else null end into v_player_id from auth.users u where u.id=v_uid;

 if v_player_id is not null then
   select count(*) into v_count from public.question_bank qb
   where qb.active and not exists (
     select 1 from (
       select s.id from public.quiz_sessions s where s.player_id=v_player_id
       order by s.created_at desc limit v_avoid_sessions
     ) recent_sessions
     join public.session_questions sq on sq.session_id=recent_sessions.id where sq.question_id=qb.id
   );
   if v_count<20 then v_avoid_sessions:=3; end if;
   select count(*) into v_count from public.question_bank qb
   where qb.active and not exists (
     select 1 from (
       select s.id from public.quiz_sessions s where s.player_id=v_player_id
       order by s.created_at desc limit v_avoid_sessions
     ) recent_sessions
     join public.session_questions sq on sq.session_id=recent_sessions.id where sq.question_id=qb.id
   );
   if v_count<20 then v_avoid_sessions:=1; end if;
   select count(*) into v_count from public.question_bank qb
   where qb.active and not exists (
     select 1 from (
       select s.id from public.quiz_sessions s where s.player_id=v_player_id
       order by s.created_at desc limit v_avoid_sessions
     ) recent_sessions
     join public.session_questions sq on sq.session_id=recent_sessions.id where sq.question_id=qb.id
   );
   if v_count<20 then v_avoid_sessions:=0; end if;
 end if;

 v_token:=encode(gen_random_bytes(32),'hex');
 insert into public.quiz_sessions(nickname,token_hash,round_id,player_id)
 values(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),null,v_player_id)
 returning id into v_session;

 with recent_sessions as (
   select s.id from public.quiz_sessions s
   where v_player_id is not null and s.player_id=v_player_id and s.id<>v_session
   order by s.created_at desc limit 5
 ),
 category_history as (
   select qb.category,count(*)::integer as seen_count
   from recent_sessions rs join public.session_questions sq on sq.session_id=rs.id
   join public.question_bank qb on qb.id=sq.question_id group by qb.category
 ),
 categories as (select distinct qb.category from public.question_bank qb where qb.active),
 extra_categories as (
   select c.category from categories c left join category_history h on h.category=c.category
   order by coalesce(h.seen_count,0),random() limit 7
 ),
 ranked_questions as (
   select qb.id,qb.category,row_number() over(partition by qb.category order by random()) as category_position
   from public.question_bank qb where qb.active
     and (v_avoid_sessions=0 or not exists (
       select 1 from (
         select s.id from public.quiz_sessions s
         where s.player_id=v_player_id and s.id<>v_session
         order by s.created_at desc limit v_avoid_sessions
       ) recent join public.session_questions sq on sq.session_id=recent.id
       where sq.question_id=qb.id
     ))
 ),
 selected_questions as (
   select rq.id from ranked_questions rq
   where rq.category_position=1 or (rq.category_position=2 and exists(select 1 from extra_categories ec where ec.category=rq.category))
 )
 insert into public.session_questions(session_id,position,question_id)
 select v_session,row_number() over(order by random()),id from selected_questions;

 get diagnostics v_count = row_count;
 if v_count<>20 then raise exception 'Nepodařilo se sestavit pestrý kvíz o 20 otázkách (vybráno %).',v_count; end if;
 return jsonb_build_object('session_id',v_session,'session_token',v_token,'total_questions',20);
end
$function$;
revoke all on function public.pubkviz_start(text) from public,anon;
grant execute on function public.pubkviz_start(text) to authenticated;
