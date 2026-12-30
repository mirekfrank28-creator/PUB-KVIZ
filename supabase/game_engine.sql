-- PUB KVIZ: serverovy herni engine a zaklad ochrany proti podvadeni
-- Spust v Supabase SQL Editoru az po predchozim schema.sql.
create extension if not exists pgcrypto;

create table if not exists public.question_bank (
  id bigint generated always as identity primary key,
  category text not null,
  difficulty smallint not null default 2 check (difficulty between 1 and 3),
  question_text text not null,
  options jsonb not null check (jsonb_typeof(options)='array' and jsonb_array_length(options)=4),
  correct_index smallint not null check (correct_index between 0 and 3),
  explanation text,
  active boolean not null default true
);

create table if not exists public.quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (char_length(nickname) between 2 and 18),
  token_hash text not null unique,
  current_position smallint not null default 1,
  total_points integer not null default 0,
  correct_count smallint not null default 0,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.session_questions (
  session_id uuid not null references public.quiz_sessions(id) on delete cascade,
  position smallint not null check (position between 1 and 20),
  question_id bigint not null references public.question_bank(id),
  shown_at timestamptz,
  answered_at timestamptz,
  chosen_index smallint,
  awarded_points smallint not null default 0,
  primary key(session_id, position),
  unique(session_id, question_id)
);

alter table public.question_bank enable row level security;
alter table public.quiz_sessions enable row level security;
alter table public.session_questions enable row level security;
revoke all on public.question_bank, public.quiz_sessions, public.session_questions from anon, authenticated;

-- Vlozime vzorovou banku. V produkci ji budeme rozsirovat a pravidelne obmenovat.
insert into public.question_bank(category,difficulty,question_text,options,correct_index,explanation)
select v.category,v.difficulty,v.question_text,v.options::jsonb,v.correct_index,v.explanation
from (values
('Zeměpis',1,'Jaké je hlavní město Austrálie?','["Sydney","Canberra","Melbourne","Perth"]',1,'Hlavním městem Austrálie je Canberra.'),
('Věda',1,'Jaká je chemická značka zlata?','["Ag","Au","Fe","Zn"]',1,'Značka Au pochází z latinského aurum.'),
('Film',1,'Kdo režíroval film Jurský park z roku 1993?','["James Cameron","Steven Spielberg","Ridley Scott","George Lucas"]',1,'Film režíroval Steven Spielberg.'),
('Sport',1,'Kolik hráčů jednoho týmu je při zahájení fotbalového utkání na hřišti?','["9","10","11","12"]',2,'Standardní tým má na hřišti jedenáct hráčů.'),
('Historie',1,'Ve kterém roce padla Berlínská zeď?','["1987","1989","1991","1993"]',1,'Berlínská zeď padla v listopadu 1989.'),
('Česko',1,'Která řeka protéká Prahou?','["Labe","Morava","Vltava","Ohře"]',2,'Prahou protéká Vltava.'),
('Příroda',1,'Který savec klade vejce?','["Netopýr","Ptakopysk","Vydra","Ježek"]',1,'Ptakopysk patří mezi vejcorodé savce.'),
('Hudba',1,'Kolik strun má běžná šestistrunná kytara?','["4","5","6","7"]',2,'Standardní kytara má šest strun.'),
('Auta',1,'Která značka vyrábí model Corolla?','["Honda","Toyota","Mazda","Nissan"]',1,'Corolla je model automobilky Toyota.'),
('Zeměpis',2,'Který stát má největší rozlohu na světě?','["Kanada","Čína","USA","Rusko"]',3,'Největší rozlohu má Rusko.'),
('Věda',2,'Jaký plyn rostliny přijímají při fotosyntéze?','["Kyslík","Dusík","Oxid uhličitý","Vodík"]',2,'Rostliny při fotosyntéze přijímají oxid uhličitý.'),
('Historie',2,'Kdo byl prvním československým prezidentem?','["Edvard Beneš","Tomáš Garrigue Masaryk","Milan Rastislav Štefánik","Antonín Švehla"]',1,'Prvním prezidentem byl T. G. Masaryk.'),
('Sport',2,'Kolik minut trvá standardní fotbalový zápas bez nastavení?','["80","90","100","120"]',1,'Základní hrací doba je 2 × 45 minut.'),
('Film',2,'Jak se jmenuje škola čar a kouzel v příbězích Harryho Pottera?','["Beauxbatons","Bradavice","Durmstrang","Ilvermorny"]',1,'Český název školy Hogwarts je Bradavice.'),
('Příroda',2,'Které zvíře je největší současně žijící suchozemský savec?','["Nosorožec","Hroch","Slon africký","Žirafa"]',2,'Největším suchozemským savcem je slon africký.'),
('Česko',2,'Na jaké hoře stojí televizní vysílač Ještěd?','["Luž","Ještěd","Klíč","Radhošť"]',1,'Vysílač stojí na vrcholu Ještědu u Liberce.'),
('Hudba',2,'Která skupina vydala album The Dark Side of the Moon?','["The Beatles","Queen","Pink Floyd","The Who"]',2,'Album vydali Pink Floyd v roce 1973.'),
('Auta',2,'Co označuje zkratka ABS v automobilu?','["Automatické brzdové světlo","Protiblokovací brzdový systém","Aktivní bezpečnostní senzor","Asistent boční stability"]',1,'ABS brání zablokování kol při brzdění.'),
('Zeměpis',3,'Které moře omývá pobřeží města Baku?','["Černé moře","Kaspické moře","Rudé moře","Arabské moře"]',1,'Baku leží na západním břehu Kaspického moře.'),
('Věda',3,'Jaká je přibližná rychlost světla ve vakuu?','["30 000 km/s","150 000 km/s","300 000 km/s","1 000 000 km/s"]',2,'Rychlost světla je přibližně 299 792 km/s.')
) as v(category,difficulty,question_text,options,correct_index,explanation)
where not exists (select 1 from public.question_bank q where q.question_text=v.question_text);

CREATE OR REPLACE FUNCTION public.pubkviz_start(p_nickname text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $function$
DECLARE v_token text; v_session uuid; v_count integer; v_uid uuid; v_player_id uuid;
BEGIN
 v_uid:=auth.uid();
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Nejdřív se přihlas nebo vytvoř hráčský profil.'; END IF;
 IF p_nickname IS NULL OR char_length(trim(p_nickname)) NOT BETWEEN 2 AND 18 THEN RAISE EXCEPTION 'Přezdívka musí mít 2 až 18 znaků.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.player_profiles WHERE user_id=v_uid) THEN RAISE EXCEPTION 'Nejdřív dokonči vytvoření hráčského profilu.'; END IF;
 IF EXISTS(SELECT 1 FROM public.player_profiles WHERE user_id=v_uid AND nickname<>trim(p_nickname)) THEN RAISE EXCEPTION 'Přezdívka nesouhlasí s profilem.'; END IF;
 SELECT count(*) INTO v_count FROM public.question_bank WHERE active;
 IF v_count<20 THEN RAISE EXCEPTION 'V databázi není alespoň 20 aktivních otázek.'; END IF;
 IF (SELECT count(DISTINCT category) FROM public.question_bank WHERE active)<>13 THEN RAISE EXCEPTION 'Kvíz vyžaduje přesně 13 aktivních kategorií.'; END IF;
 SELECT CASE WHEN NOT u.is_anonymous AND u.email_confirmed_at IS NOT NULL THEN u.id ELSE NULL END INTO v_player_id FROM auth.users u WHERE u.id=v_uid;
 v_token:=encode(gen_random_bytes(32),'hex');
 INSERT INTO public.quiz_sessions(nickname,token_hash,round_id,player_id) VALUES(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),NULL,v_player_id) RETURNING id INTO v_session;
 WITH categories AS (SELECT DISTINCT category FROM public.question_bank WHERE active),
 extra_categories AS (SELECT category FROM categories ORDER BY md5(category||(now() AT TIME ZONE 'Europe/Prague')::date::text) LIMIT 7),
 quotas AS (SELECT c.category,1+CASE WHEN e.category IS NOT NULL THEN 1 ELSE 0 END question_count FROM categories c LEFT JOIN extra_categories e USING(category)),
 ranked_questions AS (SELECT qb.id,qb.category,row_number() OVER(PARTITION BY qb.category ORDER BY random()) category_position FROM public.question_bank qb WHERE qb.active),
 selected_questions AS (SELECT rq.id FROM ranked_questions rq JOIN quotas q USING(category) WHERE rq.category_position<=q.question_count)
 INSERT INTO public.session_questions(session_id,position,question_id)
 SELECT v_session,row_number() OVER(ORDER BY random()),id FROM selected_questions;
 RETURN jsonb_build_object('session_id',v_session,'session_token',v_token,'total_questions',20);
END
$function$;

create or replace function public.pubkviz_question(p_token text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.quiz_sessions%rowtype; q record;
begin
 select * into s from public.quiz_sessions
 where token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex')
 for update;
 if not found then raise exception 'Neplatná herní relace.'; end if;
 if s.completed_at is not null then raise exception 'Kvíz už byl dokončen.'; end if;
 select sq.position,sq.shown_at,qb.category,qb.question_text,qb.options
 into q from public.session_questions sq join public.question_bank qb on qb.id=sq.question_id
 where sq.session_id=s.id and sq.position=s.current_position;
 if not found then raise exception 'Otázka nebyla nalezena.'; end if;
 if q.shown_at is null then
   update public.session_questions set shown_at=clock_timestamp()
   where session_id=s.id and position=s.current_position;
 end if;
 return jsonb_build_object('position',q.position,'category',q.category,'question',q.question_text,'options',q.options,'seconds',5);
end $$;

create or replace function public.pubkviz_answer(p_token text,p_choice smallint)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.quiz_sessions%rowtype; sq public.session_questions%rowtype; q public.question_bank%rowtype;
 v_elapsed numeric; v_points integer:=0; v_correct boolean:=false; v_done boolean:=false;
begin
 select * into s from public.quiz_sessions
 where token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex')
 for update;
 if not found or s.completed_at is not null then raise exception 'Neplatná nebo ukončená relace.'; end if;
 select * into sq from public.session_questions
 where session_id=s.id and position=s.current_position for update;
 if not found or sq.answered_at is not null or sq.shown_at is null then raise exception 'Odpověď nelze přijmout.'; end if;
 v_elapsed:=extract(epoch from (clock_timestamp()-sq.shown_at));
 if v_elapsed < 0 or v_elapsed > 5.35 then p_choice:=null; end if;
 select * into q from public.question_bank where id=sq.question_id;
 v_correct:=p_choice is not null and p_choice=q.correct_index;
 if v_correct then v_points:=100+greatest(0,least(50,floor((5.0-v_elapsed)*10)::integer)); end if;
 update public.session_questions set answered_at=clock_timestamp(),chosen_index=p_choice,awarded_points=v_points
 where session_id=s.id and position=s.current_position;
 update public.quiz_sessions set total_points=total_points+v_points,
 correct_count=correct_count+case when v_correct then 1 else 0 end,
 current_position=current_position+1
 where id=s.id returning * into s;
 if s.current_position>20 then
   update public.quiz_sessions set completed_at=clock_timestamp() where id=s.id;
   v_done:=true;
 end if;
 return jsonb_build_object('correct',v_correct,'points',v_points,'finished',v_done,
   'score',s.total_points,'correct_answers',s.correct_count);
end $$;

create or replace view public.leaderboard_public with (security_invoker=false) as
select nickname,sum(total_points)::integer as total_points,count(*)::integer as quizzes_played
from public.quiz_sessions where completed_at is not null
group by nickname order by sum(total_points) desc,count(*) desc limit 100;

grant execute on function public.pubkviz_start(text) to anon,authenticated;
grant execute on function public.pubkviz_question(text) to anon,authenticated;
grant execute on function public.pubkviz_answer(text,smallint) to anon,authenticated;
grant select on public.leaderboard_public to anon,authenticated;


-- Migration: promichani moznosti pro kazde herni kolo a vyhodnoceni podle zobrazenych moznosti.
alter table public.session_questions
  add column if not exists display_options jsonb,
  add column if not exists display_correct_index smallint;

create or replace function public.pubkviz_question(p_token text)
returns jsonb language plpgsql security definer
set search_path=public,extensions as $function$
declare s public.quiz_sessions%rowtype; q record; v_options jsonb; v_correct smallint;
begin
  select * into s from public.quiz_sessions
  where token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex') for update;
  if not found then raise exception 'Neplatná herní relace.'; end if;
  if s.completed_at is not null then raise exception 'Kvíz už byl dokončen.'; end if;
  select sq.position,sq.shown_at,sq.display_options,sq.display_correct_index,
         qb.category,qb.question_text,qb.options
  into q from public.session_questions sq
  join public.question_bank qb on qb.id=sq.question_id
  where sq.session_id=s.id and sq.position=s.current_position for update of sq;
  if not found then raise exception 'Otázka nebyla nalezena.'; end if;
  if q.display_options is null then
    with shuffled as (
      select e.value as option_value,e.ordinality,
             row_number() over(order by random())-1 as new_index
      from jsonb_array_elements(q.options) with ordinality as e(value,ordinality)
    )
    select jsonb_agg(option_value order by new_index),
           max(new_index) filter(where ordinality-1 =
             (select qb.correct_index from public.session_questions sq2
              join public.question_bank qb on qb.id=sq2.question_id
              where sq2.session_id=s.id and sq2.position=s.current_position))
    into v_options,v_correct from shuffled;
    update public.session_questions
    set display_options=v_options,display_correct_index=v_correct,
        shown_at=coalesce(shown_at,clock_timestamp())
    where session_id=s.id and position=s.current_position
    returning display_options,display_correct_index,shown_at
    into q.display_options,q.display_correct_index,q.shown_at;
  elsif q.shown_at is null then
    update public.session_questions set shown_at=clock_timestamp()
    where session_id=s.id and position=s.current_position returning shown_at into q.shown_at;
  end if;
  return jsonb_build_object('position',q.position,'category',q.category,
    'question',q.question_text,'options',q.display_options,'seconds',5);
end $function$;

create or replace function public.pubkviz_answer(p_token text,p_choice smallint)
returns jsonb language plpgsql security definer
set search_path=public,extensions as $function$
declare s public.quiz_sessions%rowtype; sq public.session_questions%rowtype;
q public.question_bank%rowtype; v_elapsed numeric; v_points integer:=0;
v_bonus integer:=0; v_base integer:=0; v_correct boolean:=false;
v_done boolean:=false; v_correct_index smallint;
begin
  select * into s from public.quiz_sessions
  where token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex') for update;
  if not found or s.completed_at is not null then raise exception 'Neplatná nebo ukončená relace.'; end if;
  select * into sq from public.session_questions
  where session_id=s.id and position=s.current_position for update;
  if not found or sq.answered_at is not null or sq.shown_at is null then
    raise exception 'Odpověď nelze přijmout.';
  end if;
  v_elapsed:=extract(epoch from (clock_timestamp()-sq.shown_at));
  if v_elapsed < 0 or v_elapsed > 5.35 then p_choice:=null; end if;
  select * into q from public.question_bank where id=sq.question_id;
  v_correct_index:=coalesce(sq.display_correct_index,q.correct_index);
  v_correct:=p_choice is not null and p_choice=v_correct_index;
  if v_correct then
    v_base:=100; v_bonus:=greatest(0,least(50,floor((5.0-v_elapsed)*10)::integer));
    v_points:=v_base+v_bonus;
  end if;
  update public.session_questions set answered_at=clock_timestamp(),
    chosen_index=p_choice,awarded_points=v_points
  where session_id=s.id and position=s.current_position;
  update public.quiz_sessions set total_points=total_points+v_points,
    correct_count=correct_count+case when v_correct then 1 else 0 end,
    current_position=current_position+1 where id=s.id returning * into s;
  if s.current_position>20 then
    update public.quiz_sessions set completed_at=clock_timestamp() where id=s.id;
    v_done:=true;
  end if;
  return jsonb_build_object('correct',v_correct,'points',v_points,
    'base_points',v_base,'speed_bonus',v_bonus,'elapsed_seconds',round(v_elapsed::numeric,2),
    'finished',v_done,'score',s.total_points,'correct_answers',s.correct_count);
end $function$;

create or replace function public.pubkviz_review(p_token text)
returns jsonb language plpgsql security definer
set search_path=public,extensions as $function$
declare v_session public.quiz_sessions%rowtype; v_questions jsonb;
begin
  select * into v_session from public.quiz_sessions
  where token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  if not found then raise exception 'Neplatná herní relace.'; end if;
  if v_session.completed_at is null then
    raise exception 'Vyhodnocení je dostupné až po dokončení kvízu.';
  end if;
  select jsonb_agg(jsonb_build_object(
    'position',sq.position,'category',qb.category,'question',qb.question_text,
    'options',coalesce(sq.display_options,qb.options),
    'correct_index',coalesce(sq.display_correct_index,qb.correct_index),
    'chosen_index',sq.chosen_index,
    'correct',sq.chosen_index=coalesce(sq.display_correct_index,qb.correct_index),
    'points',sq.awarded_points,
    'base_points',case when sq.chosen_index=coalesce(sq.display_correct_index,qb.correct_index) then 100 else 0 end,
    'speed_bonus',greatest(0,sq.awarded_points-100),'explanation',qb.explanation
  ) order by sq.position) into v_questions
  from public.session_questions sq join public.question_bank qb on qb.id=sq.question_id
  where sq.session_id=v_session.id;
  return jsonb_build_object('nickname',v_session.nickname,'score',v_session.total_points,
    'correct_answers',v_session.correct_count,'total_questions',20,
    'questions',coalesce(v_questions,'[]'::jsonb));
end $function$;



-- Kazdy hrac dostava vlastni nahodny vyber 20 otazek.
create or replace function public.pubkviz_start(p_nickname text)
returns jsonb language plpgsql security definer
set search_path=public,extensions as $function$
declare v_token text; v_session uuid; v_count integer;
begin
 if p_nickname is null or char_length(trim(p_nickname)) not between 2 and 18 then
  raise exception 'Přezdívka musí mít 2 až 18 znaků.';
 end if;
 select count(*) into v_count from public.question_bank where active;
 if v_count<20 then raise exception 'V databázi není alespoň 20 aktivních otázek.'; end if;
 v_token:=encode(gen_random_bytes(32),'hex');
 insert into public.quiz_sessions(nickname,token_hash,round_id)
 values(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),null)
 returning id into v_session;
 insert into public.session_questions(session_id,position,question_id)
 select v_session,row_number() over(order by random()),id
 from (select id from public.question_bank where active order by random() limit 20) selected_questions;
 return jsonb_build_object('session_id',v_session,'session_token',v_token,'total_questions',20);
end
$function$;
grant execute on function public.pubkviz_start(text) to anon,authenticated;


-- Trvale hracske profily, soukroma historie a anonymni Auth identita.
create table if not exists public.player_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(trim(nickname)) between 2 and 18),
  avatar text not null default '🍺',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists player_profiles_nickname_lower_uidx on public.player_profiles (lower(nickname));
alter table public.quiz_sessions add column if not exists player_id uuid references auth.users(id) on delete set null;
create index if not exists quiz_sessions_player_completed_idx on public.quiz_sessions(player_id,completed_at desc);
alter table public.player_profiles enable row level security;
alter table public.quiz_sessions enable row level security;
drop policy if exists "Players read own profile" on public.player_profiles;
create policy "Players read own profile" on public.player_profiles for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists "Players create own profile" on public.player_profiles;
create policy "Players create own profile" on public.player_profiles for insert to authenticated with check (user_id=(select auth.uid()));
drop policy if exists "Players update own profile" on public.player_profiles;
create policy "Players update own profile" on public.player_profiles for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
drop policy if exists "Players read own quiz history" on public.quiz_sessions;
create policy "Players read own quiz history" on public.quiz_sessions for select to authenticated using (player_id=(select auth.uid()));
grant select,insert,update on public.player_profiles to authenticated;
grant select on public.quiz_sessions to authenticated;
create or replace view public.leaderboard_public with (security_invoker=false) as
select p.nickname,coalesce(sum(s.total_points),0)::integer total_points,count(s.id)::integer quizzes_played
from public.player_profiles p left join public.quiz_sessions s on s.player_id=p.user_id and s.completed_at is not null
group by p.user_id,p.nickname order by coalesce(sum(s.total_points),0) desc,count(s.id) desc limit 100;
grant select on public.leaderboard_public to anon,authenticated;
create or replace function public.pubkviz_start(p_nickname text)
returns jsonb language plpgsql security definer set search_path=public,extensions as $function$
declare v_token text; v_session uuid; v_count integer; v_uid uuid;
begin
 v_uid:=auth.uid();
 if v_uid is null then raise exception 'Nejdřív se přihlas nebo vytvoř hráčský profil.'; end if;
 if p_nickname is null or char_length(trim(p_nickname)) not between 2 and 18 then raise exception 'Přezdívka musí mít 2 až 18 znaků.'; end if;
 if not exists(select 1 from public.player_profiles where user_id=v_uid) then raise exception 'Nejdřív dokonči vytvoření hráčského profilu.'; end if;
 if exists(select 1 from public.player_profiles where user_id=v_uid and nickname<>trim(p_nickname)) then raise exception 'Přezdívka nesouhlasí s profilem.'; end if;
 select count(*) into v_count from public.question_bank where active;
 if v_count<20 then raise exception 'V databázi není alespoň 20 aktivních otázek.'; end if;
 v_token:=encode(gen_random_bytes(32),'hex');
 insert into public.quiz_sessions(nickname,token_hash,round_id,player_id)
 values(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),null,v_uid) returning id into v_session;
 insert into public.session_questions(session_id,position,question_id)
 select v_session,row_number() over(order by random()),id from (select id from public.question_bank where active order by random() limit 20) q;
 return jsonb_build_object('session_id',v_session,'session_token',v_token,'total_questions',20);
end $function$;
revoke all on function public.pubkviz_start(text) from public,anon;
grant execute on function public.pubkviz_start(text) to authenticated;
create or replace function public.pubkviz_history_detail(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions as $function$
declare v_session public.quiz_sessions%rowtype; v_questions jsonb;
begin
 select * into v_session from public.quiz_sessions where id=p_session_id and player_id=auth.uid() and completed_at is not null;
 if not found then raise exception 'Výsledek nebyl nalezen.'; end if;
 select jsonb_agg(jsonb_build_object('position',sq.position,'category',qb.category,'question',qb.question_text,
 'options',coalesce(sq.display_options,qb.options),'correct_index',coalesce(sq.display_correct_index,qb.correct_index),
 'chosen_index',sq.chosen_index,'correct',sq.chosen_index=coalesce(sq.display_correct_index,qb.correct_index),
 'points',sq.awarded_points,'base_points',case when sq.chosen_index=coalesce(sq.display_correct_index,qb.correct_index) then 100 else 0 end,
 'speed_bonus',greatest(0,sq.awarded_points-100),'explanation',qb.explanation) order by sq.position)
 into v_questions from public.session_questions sq join public.question_bank qb on qb.id=sq.question_id where sq.session_id=v_session.id;
 return jsonb_build_object('session_id',v_session.id,'played_at',v_session.created_at,'completed_at',v_session.completed_at,
 'score',v_session.total_points,'correct_answers',v_session.correct_count,'total_questions',20,'questions',coalesce(v_questions,'[]'::jsonb));
end $function$;
revoke all on function public.pubkviz_history_detail(uuid) from public,anon;
grant execute on function public.pubkviz_history_detail(uuid) to authenticated;


-- Email-only account security hardening (2026-12-29)
-- Gameplay runs through Supabase anonymous/authenticated sessions, not the public anon API role.
revoke execute on function public.pubkviz_question(text) from public, anon;
revoke execute on function public.pubkviz_answer(text, smallint) from public, anon;
revoke execute on function public.pubkviz_review(text) from public, anon;
grant execute on function public.pubkviz_question(text) to authenticated;
grant execute on function public.pubkviz_answer(text, smallint) to authenticated;
grant execute on function public.pubkviz_review(text) to authenticated;

-- Bind bearer game tokens to the Supabase user that owns the session.
do $migration$
declare
  f record;
  v_definition text;
  v_old text := $old$where token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex')$old$;
  v_new text := $new$where token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex')
    and player_id=auth.uid()$new$;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.proname in ('pubkviz_question','pubkviz_answer','pubkviz_review')
  loop
    v_definition := pg_get_functiondef(f.oid);
    if position(v_old in v_definition)=0 then
      raise exception 'Expected token lookup not found in function definition';
    end if;
    v_definition := replace(v_definition,v_old,v_new);
    execute v_definition;
  end loop;
end
$migration$;


-- Period leaderboards: daily, weekly, monthly and yearly (Europe/Prague calendar).
create or replace function public.pubkviz_leaderboard_period(p_period text)
returns table (
  place bigint,
  nickname text,
  total_points bigint,
  quizzes_played bigint
)
language sql
stable
security definer
set search_path = ''
as $function$
  with local_clock as (
    select now() at time zone 'Europe/Prague' as local_now
  ),
  bounds as (
    select
      case lower(p_period)
        when 'day' then date_trunc('day', local_now)
        when 'week' then date_trunc('week', local_now)
        when 'month' then date_trunc('month', local_now)
        when 'year' then date_trunc('year', local_now)
        else null
      end as start_local,
      case lower(p_period)
        when 'day' then date_trunc('day', local_now) + interval '1 day'
        when 'week' then date_trunc('week', local_now) + interval '1 week'
        when 'month' then date_trunc('month', local_now) + interval '1 month'
        when 'year' then date_trunc('year', local_now) + interval '1 year'
        else null
      end as end_local
    from local_clock
  ),
  totals as (
    select p.nickname,
      coalesce(sum(s.total_points), 0)::bigint as points,
      count(s.id)::bigint as games
    from public.player_profiles p
    cross join bounds b
    left join public.quiz_sessions s
      on s.player_id = p.user_id
      and s.completed_at is not null
      and s.completed_at >= (b.start_local at time zone 'Europe/Prague')
      and s.completed_at < (b.end_local at time zone 'Europe/Prague')
    where b.start_local is not null
    group by p.user_id, p.nickname
  )
  select row_number() over (order by points desc, games desc, nickname asc),
    nickname, points, games
  from totals
  order by points desc, games desc, nickname asc;
$function$;
revoke all on function public.pubkviz_leaderboard_period(text) from public;
grant execute on function public.pubkviz_leaderboard_period(text) to anon, authenticated;

 
-- 2026-12-30: max. 3 multiplication questions per quiz + player answer statistics.
create or replace function public.pubkviz_start(p_nickname text)
returns jsonb language plpgsql security definer
set search_path=public,extensions as $function$
declare v_token text; v_session uuid; v_count integer; v_uid uuid;
begin
 v_uid:=auth.uid();
 if v_uid is null then raise exception 'Nejdřív se přihlas nebo vytvoř hráčský profil.'; end if;
 if p_nickname is null or char_length(trim(p_nickname)) not between 2 and 18 then
  raise exception 'Přezdívka musí mít 2 až 18 znaků.';
 end if;
 if not exists(select 1 from public.player_profiles where user_id=v_uid) then
  raise exception 'Nejdřív dokonči vytvoření hráčského profilu.';
 end if;
 if exists(select 1 from public.player_profiles where user_id=v_uid and nickname<>trim(p_nickname)) then
  raise exception 'Přezdívka nesouhlasí s profilem.';
 end if;
 select count(*) into v_count from public.question_bank where active;
 if v_count<20 then raise exception 'V databázi není alespoň 20 aktivních otázek.'; end if;
 v_token:=encode(gen_random_bytes(32),'hex');
 insert into public.quiz_sessions(nickname,token_hash,round_id,player_id)
 values(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),null,v_uid)
 returning id into v_session;
 insert into public.session_questions(session_id,position,question_id)
 select v_session,row_number() over(order by random()),id
 from (
   (select id from public.question_bank where active and category='Malá násobilka' order by random() limit 3)
   union all
   (select id from public.question_bank where active and category<>'Malá násobilka' order by random() limit 17)
 ) selected_questions;
 return jsonb_build_object('session_id',v_session,'session_token',v_token,'total_questions',20);
end
$function$;
revoke all on function public.pubkviz_start(text) from public,anon;
grant execute on function public.pubkviz_start(text) to authenticated;

create or replace function public.pubkviz_player_answer_stats()
returns jsonb language sql stable security definer set search_path=''
as $function$
 with totals as (
  select count(sq.question_id)::bigint as total_questions,
         count(*) filter (
           where sq.chosen_index is not null
             and sq.chosen_index=coalesce(sq.display_correct_index,qb.correct_index)
         )::bigint as correct_questions
  from public.quiz_sessions s
  join public.session_questions sq on sq.session_id=s.id
  join public.question_bank qb on qb.id=sq.question_id
  where s.player_id=(select auth.uid()) and s.completed_at is not null
 )
 select jsonb_build_object(
  'total_questions',total_questions,
  'correct_questions',correct_questions,
  'wrong_questions',total_questions-correct_questions,
  'success_rate',case when total_questions=0 then 0
    else round(correct_questions::numeric*100/total_questions,1) end
 )
 from totals
$function$;
revoke all on function public.pubkviz_player_answer_stats() from public,anon;
grant execute on function public.pubkviz_player_answer_stats() to authenticated;


-- 2026-12-30: nejlepší umístění pouze v uzavřených soutěžních obdobích.
create or replace function public.pubkviz_player_closed_best_places()
returns jsonb language sql stable security definer set search_path=''
as $function$
with player as (select (select auth.uid()) as user_id),
completed as (
 select s.player_id,s.completed_at,s.total_points,s.completed_at at time zone 'Europe/Prague' as local_completed
 from public.quiz_sessions s join auth.users u on u.id=s.player_id
 where s.completed_at is not null and coalesce(u.is_anonymous,true)=false and u.email_confirmed_at is not null
), first_day as (select date_trunc('day',min(local_completed)) as first_local from completed),
now_local as (select now() at time zone 'Europe/Prague' as local_now),
periods as (
 select 'day'::text kind,g.period_start from first_day f cross join now_local n
 cross join lateral generate_series(f.first_local,date_trunc('day',n.local_now)-interval '1 day',interval '1 day') g(period_start) where f.first_local is not null
 union all
 select 'week',g.period_start from first_day f cross join now_local n
 cross join lateral generate_series(date_trunc('week',f.first_local),date_trunc('week',n.local_now)-interval '1 week',interval '1 week') g(period_start) where f.first_local is not null
 union all
 select 'month',g.period_start from first_day f cross join now_local n
 cross join lateral generate_series(date_trunc('month',f.first_local),date_trunc('month',n.local_now)-interval '1 month',interval '1 month') g(period_start) where f.first_local is not null
 union all
 select 'year',g.period_start from first_day f cross join now_local n
 cross join lateral generate_series(date_trunc('year',f.first_local),date_trunc('year',n.local_now)-interval '1 year',interval '1 year') g(period_start) where f.first_local is not null
), bounds as (
 select kind,period_start,case kind when 'day' then period_start+interval '1 day' when 'week' then period_start+interval '1 week' when 'month' then period_start+interval '1 month' else period_start+interval '1 year' end period_end from periods
), totals as (
 select b.kind,b.period_start,p.user_id,p.nickname,sum(c.total_points)::bigint points,count(*)::bigint games
 from bounds b join completed c on c.local_completed>=b.period_start and c.local_completed<b.period_end
 join public.player_profiles p on p.user_id=c.player_id group by b.kind,b.period_start,p.user_id,p.nickname
), ranked as (
 select kind,user_id,row_number() over(partition by kind,period_start order by points desc,games desc,nickname asc) place from totals
), best as (
 select kind,min(place)::bigint best_place from ranked,player where ranked.user_id=player.user_id group by kind
)
select jsonb_build_object('day',(select best_place from best where kind='day'),'week',(select best_place from best where kind='week'),'month',(select best_place from best where kind='month'),'year',(select best_place from best where kind='year'));
$function$;
revoke all on function public.pubkviz_player_closed_best_places() from public,anon;
grant execute on function public.pubkviz_player_closed_best_places() to authenticated;


-- 2026-12-30: Web Push subscriptions and scheduled quiz unlock notifications.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.pubkviz_web_push_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 endpoint text not null unique,
 p256dh text not null,
 auth_key text not null,
 app_url text not null,
 morning boolean not null default false,
 afternoon boolean not null default false,
 special boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.pubkviz_web_push_subscriptions enable row level security;
revoke all on public.pubkviz_web_push_subscriptions from public,anon,authenticated;
grant select,insert,update,delete on public.pubkviz_web_push_subscriptions to authenticated;
drop policy if exists "Players manage own push subscriptions" on public.pubkviz_web_push_subscriptions;
create policy "Players manage own push subscriptions"
on public.pubkviz_web_push_subscriptions for all to authenticated
using ((select auth.uid())=user_id)
with check ((select auth.uid())=user_id);

create table if not exists public.pubkviz_push_dispatches (
 release_key text primary key,
 quiz_kind text not null,
 sent_at timestamptz not null default now()
);
alter table public.pubkviz_push_dispatches enable row level security;
revoke all on public.pubkviz_push_dispatches from public,anon,authenticated;
grant all on public.pubkviz_web_push_subscriptions to service_role;
grant all on public.pubkviz_push_dispatches to service_role;

create or replace function public.pubkviz_store_push_keys(p_public_key text,p_private_key text,p_cron_secret text)
returns void language plpgsql security definer set search_path=''
as $function$
begin
 if p_public_key is null or length(p_public_key)<40 or p_private_key is null or length(p_private_key)<40 or p_cron_secret is null or length(p_cron_secret)<40 then
  raise exception 'Invalid push key material';
 end if;
 if not exists(select 1 from vault.decrypted_secrets where name='pubkviz_push_vapid_public_key') then
  perform vault.create_secret(p_public_key,'pubkviz_push_vapid_public_key','Public VAPID key for Mozkovna web push');
 end if;
 if not exists(select 1 from vault.decrypted_secrets where name='pubkviz_push_vapid_private_key') then
  perform vault.create_secret(p_private_key,'pubkviz_push_vapid_private_key','Private VAPID key for Mozkovna web push');
 end if;
 if not exists(select 1 from vault.decrypted_secrets where name='pubkviz_push_cron_secret') then
  perform vault.create_secret(p_cron_secret,'pubkviz_push_cron_secret','Internal cron authentication for Mozkovna web push');
 end if;
end
$function$;
revoke all on function public.pubkviz_store_push_keys(text,text,text) from public,anon,authenticated;
grant execute on function public.pubkviz_store_push_keys(text,text,text) to service_role;

create or replace function public.pubkviz_get_push_public_key()
returns text language sql stable security definer set search_path=''
as $function$
 select decrypted_secret from vault.decrypted_secrets where name='pubkviz_push_vapid_public_key' limit 1
$function$;
revoke all on function public.pubkviz_get_push_public_key() from public;
grant execute on function public.pubkviz_get_push_public_key() to anon,authenticated,service_role;

create or replace function public.pubkviz_get_push_private_key(p_cron_secret text)
returns text language plpgsql security definer set search_path=''
as $function$
declare v_expected text; v_private text;
begin
 select decrypted_secret into v_expected from vault.decrypted_secrets where name='pubkviz_push_cron_secret';
 if v_expected is null or p_cron_secret is distinct from v_expected then raise exception 'Forbidden'; end if;
 select decrypted_secret into v_private from vault.decrypted_secrets where name='pubkviz_push_vapid_private_key';
 if v_private is null then raise exception 'Push key is not configured'; end if;
 return v_private;
end
$function$;
revoke all on function public.pubkviz_get_push_private_key(text) from public,anon,authenticated;
grant execute on function public.pubkviz_get_push_private_key(text) to service_role;

create or replace function public.pubkviz_schedule_push_dispatch()
returns void language plpgsql security definer set search_path=''
as $function$
begin
 if not exists(select 1 from cron.job where jobname='pubkviz-web-push-dispatch') then
  perform cron.schedule(
   'pubkviz-web-push-dispatch',
   '* * * * *',
   $job$
   select net.http_post(
    url:='https://bzzdimfxddkstoqkzcps.supabase.co/functions/v1/pubkviz-push',
    headers:=jsonb_build_object(
      'Content-Type','application/json',
      'apikey','sb_publishable_EXTnsHzIEdYuO8Ssm2LXwg_fqJpKkBn',
      'x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='pubkviz_push_cron_secret')
    ),
    body:='{"action":"dispatch"}'::jsonb
   );
   $job$
  );
 end if;
end
$function$;
revoke all on function public.pubkviz_schedule_push_dispatch() from public,anon,authenticated;
grant execute on function public.pubkviz_schedule_push_dispatch() to service_role;


-- Public nickname search used by the Hall of Fame player finder.
create or replace function public.pubkviz_search_players(p_query text)
returns table(user_id uuid,nickname text,avatar text,avatar_url text)
language sql stable security definer set search_path=''
as $function$
 select p.user_id,p.nickname,p.avatar,p.avatar_url
 from public.player_profiles p
 where length(trim(coalesce(p_query,''))) >= 2
   and position(lower(trim(p_query)) in lower(p.nickname)) > 0
 order by case when lower(p.nickname) like lower(trim(p_query)) || '%' then 0 else 1 end, lower(p.nickname)
 limit 20;
$function$;
revoke all on function public.pubkviz_search_players(text) from public;
grant execute on function public.pubkviz_search_players(text) to anon,authenticated;

-- 2026-12-30: Only email-confirmed, non-anonymous accounts earn leaderboard results.
-- Guest sessions remain playable but are stored without player_id, so converting
-- a guest account later cannot retroactively add trial games to the player's stats.
create or replace function public.pubkviz_start(p_nickname text)
returns jsonb language plpgsql security definer
set search_path='public','extensions'
as $function$
declare v_token text; v_session uuid; v_count integer; v_uid uuid; v_player_id uuid;
begin
 v_uid:=auth.uid();
 if v_uid is null then raise exception 'Nejdřív se přihlas nebo vytvoř hráčský profil.'; end if;
 if p_nickname is null or char_length(trim(p_nickname)) not between 2 and 18 then raise exception 'Přezdívka musí mít 2 až 18 znaků.'; end if;
 if not exists(select 1 from public.player_profiles where user_id=v_uid) then raise exception 'Nejdřív dokonči vytvoření hráčského profilu.'; end if;
 if exists(select 1 from public.player_profiles where user_id=v_uid and nickname<>trim(p_nickname)) then raise exception 'Přezdívka nesouhlasí s profilem.'; end if;
 select count(*) into v_count from public.question_bank where active;
 if v_count<20 then raise exception 'V databázi není alespoň 20 aktivních otázek.'; end if;
 select case when not u.is_anonymous and u.email_confirmed_at is not null then u.id else null end into v_player_id from auth.users u where u.id=v_uid;
 v_token:=encode(gen_random_bytes(32),'hex');
 insert into public.quiz_sessions(nickname,token_hash,round_id,player_id)
 values(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),null,v_player_id)
 returning id into v_session;
 insert into public.session_questions(session_id,position,question_id)
 select v_session,row_number() over(order by random()),id
 from ((select id from public.question_bank where active and category='Malá násobilka' order by random() limit 3)
 union all (select id from public.question_bank where active and category<>'Malá násobilka' order by random() limit 17)) selected_questions;
 return jsonb_build_object('session_id',v_session,'session_token',v_token,'total_questions',20);
end $function$;
revoke all on function public.pubkviz_start(text) from public,anon;
grant execute on function public.pubkviz_start(text) to authenticated;

create or replace function public.pubkviz_leaderboard_period(p_period text)
returns table(place bigint,nickname text,total_points bigint,quizzes_played bigint)
language sql stable security definer set search_path=''
as $function$
with local_clock as (select now() at time zone 'Europe/Prague' as local_now),
bounds as (
 select case lower(p_period) when 'day' then date_trunc('day',local_now) when 'week' then date_trunc('week',local_now) when 'month' then date_trunc('month',local_now) when 'year' then date_trunc('year',local_now) else null end as start_local,
 case lower(p_period) when 'day' then date_trunc('day',local_now)+interval '1 day' when 'week' then date_trunc('week',local_now)+interval '1 week' when 'month' then date_trunc('month',local_now)+interval '1 month' when 'year' then date_trunc('year',local_now)+interval '1 year' else null end as end_local from local_clock
),
totals as (
 select p.nickname,coalesce(sum(s.total_points),0)::bigint as points,count(s.id)::bigint as games
 from public.player_profiles p
 join auth.users u on u.id=p.user_id and u.is_anonymous=false and u.email_confirmed_at is not null
 cross join bounds b
 left join public.quiz_sessions s on s.player_id=p.user_id and s.completed_at is not null and s.completed_at >= (b.start_local at time zone 'Europe/Prague') and s.completed_at < (b.end_local at time zone 'Europe/Prague')
 where b.start_local is not null group by p.user_id,p.nickname
)
select row_number() over(order by points desc,games desc,nickname asc) as place,nickname,points as total_points,games as quizzes_played from totals order by points desc,games desc,nickname asc;
$function$;
revoke all on function public.pubkviz_leaderboard_period(text) from public;
grant execute on function public.pubkviz_leaderboard_period(text) to anon,authenticated;
