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

create or replace function public.pubkviz_start(p_nickname text)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare v_token text; v_session uuid; v_count integer;
begin
 if p_nickname is null or char_length(trim(p_nickname)) not between 2 and 18 then
   raise exception 'Přezdívka musí mít 2 až 18 znaků.';
 end if;
 select count(*) into v_count from public.question_bank where active;
 if v_count < 20 then raise exception 'V databázi není alespoň 20 aktivních otázek.'; end if;
 v_token := encode(gen_random_bytes(32),'hex');
 insert into public.quiz_sessions(nickname,token_hash)
 values(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'))
 returning id into v_session;
 insert into public.session_questions(session_id,position,question_id)
 select v_session,row_number() over(order by random()),id
 from (select id from public.question_bank where active order by random() limit 20) q;
 return jsonb_build_object('session_id',v_session,'session_token',v_token,'total_questions',20);
end $$;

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


-- Spolecna rotace 20 otazek pro vsechny hrace, nova sada v 09:00 a 21:00 Europe/Prague.
create table if not exists public.pubkviz_question_deck (
  cycle_no integer not null,
  position integer not null,
  question_id bigint not null references public.question_bank(id),
  primary key(cycle_no,position),
  unique(cycle_no,question_id)
);
create table if not exists public.pubkviz_rotation_state (
  singleton boolean primary key default true check(singleton),
  cycle_no integer not null default 1,
  next_position integer not null default 1
);
insert into public.pubkviz_rotation_state(singleton,cycle_no,next_position)
values(true,1,1) on conflict(singleton) do nothing;
create table if not exists public.pubkviz_rounds (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null unique,
  changes_at timestamptz not null,
  cycle_no integer,
  created_at timestamptz not null default now()
);
create table if not exists public.pubkviz_round_questions (
  round_id uuid not null references public.pubkviz_rounds(id) on delete cascade,
  position smallint not null check(position between 1 and 20),
  question_id bigint not null references public.question_bank(id),
  primary key(round_id,position),
  unique(round_id,question_id)
);
alter table public.quiz_sessions add column if not exists round_id uuid references public.pubkviz_rounds(id);
alter table public.pubkviz_question_deck enable row level security;
alter table public.pubkviz_rotation_state enable row level security;
alter table public.pubkviz_rounds enable row level security;
alter table public.pubkviz_round_questions enable row level security;
revoke all on public.pubkviz_question_deck,public.pubkviz_rotation_state,
 public.pubkviz_rounds,public.pubkviz_round_questions from anon,authenticated;
insert into public.pubkviz_question_deck(cycle_no,position,question_id)
select 1,row_number() over(order by random()),id from public.question_bank where active
on conflict do nothing;

create or replace function public.pubkviz_start(p_nickname text)
returns jsonb language plpgsql security definer
set search_path=public,extensions as $function$
declare
 v_token text; v_session uuid; v_round uuid;
 v_round_start_local timestamp; v_round_start timestamptz; v_changes_at timestamptz;
 v_local timestamp; v_hour integer;
 v_state public.pubkviz_rotation_state%rowtype;
 v_cycle_max integer; v_take integer; v_added integer:=0;
 v_exclude bigint[]; v_previous_round uuid; v_active_count integer;
begin
 if p_nickname is null or char_length(trim(p_nickname)) not between 2 and 18 then
  raise exception 'Přezdívka musí mít 2 až 18 znaků.';
 end if;
 select count(*) into v_active_count from public.question_bank where active;
 if v_active_count<20 then raise exception 'V databázi není alespoň 20 aktivních otázek.'; end if;
 v_local:=timezone('Europe/Prague',now());
 v_hour:=extract(hour from v_local);
 if v_hour>=21 then
  v_round_start_local:=date_trunc('day',v_local)+interval '21 hours';
 elsif v_hour>=9 then
  v_round_start_local:=date_trunc('day',v_local)+interval '9 hours';
 else
  v_round_start_local:=date_trunc('day',v_local)-interval '3 hours';
 end if;
 v_round_start:=v_round_start_local at time zone 'Europe/Prague';
 v_changes_at:=(v_round_start_local+interval '12 hours') at time zone 'Europe/Prague';
 insert into public.pubkviz_rounds(starts_at,changes_at)
 values(v_round_start,v_changes_at) on conflict(starts_at) do nothing;
 select id into v_round from public.pubkviz_rounds where starts_at=v_round_start for update;
 select * into v_state from public.pubkviz_rotation_state where singleton=true for update;
 if not exists(select 1 from public.pubkviz_round_questions where round_id=v_round) then
  while v_added<20 loop
   select max(position) into v_cycle_max from public.pubkviz_question_deck where cycle_no=v_state.cycle_no;
   if v_cycle_max is null or v_state.next_position>v_cycle_max then
    v_state.cycle_no:=v_state.cycle_no+1;
    v_previous_round:=null;
    select id into v_previous_round from public.pubkviz_rounds
     where starts_at<v_round_start order by starts_at desc limit 1;
    select array_agg(question_id) into v_exclude from (
      select question_id from public.pubkviz_round_questions where round_id=v_previous_round
      union
      select question_id from public.pubkviz_round_questions where round_id=v_round
    ) x;
    insert into public.pubkviz_question_deck(cycle_no,position,question_id)
    select v_state.cycle_no,row_number() over(order by random()),q.id
    from public.question_bank q
    where q.active and not(q.id=any(coalesce(v_exclude,'{}'::bigint[])));
    v_state.next_position:=1;
    update public.pubkviz_rotation_state set cycle_no=v_state.cycle_no,next_position=1 where singleton=true;
    select max(position) into v_cycle_max from public.pubkviz_question_deck where cycle_no=v_state.cycle_no;
   end if;
   v_take:=least(20-v_added,v_cycle_max-v_state.next_position+1);
   if v_take<=0 then raise exception 'Nepodařilo se doplnit další sadu otázek.'; end if;
   insert into public.pubkviz_round_questions(round_id,position,question_id)
   select v_round,(v_added+row_number() over(order by position))::smallint,question_id
   from public.pubkviz_question_deck
   where cycle_no=v_state.cycle_no and position between v_state.next_position and v_state.next_position+v_take-1
   order by position;
   v_added:=v_added+v_take;
   v_state.next_position:=v_state.next_position+v_take;
   update public.pubkviz_rotation_state set cycle_no=v_state.cycle_no,next_position=v_state.next_position where singleton=true;
  end loop;
  update public.pubkviz_rounds set cycle_no=v_state.cycle_no where id=v_round;
 end if;
 v_token:=encode(gen_random_bytes(32),'hex');
 insert into public.quiz_sessions(nickname,token_hash,round_id)
 values(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),v_round)
 returning id into v_session;
 insert into public.session_questions(session_id,position,question_id)
 select v_session,rq.position,rq.question_id from public.pubkviz_round_questions rq
 where rq.round_id=v_round order by rq.position;
 return jsonb_build_object('session_id',v_session,'session_token',v_token,
  'total_questions',20,'round_starts_at',v_round_start,'round_changes_at',v_changes_at,'round_id',v_round);
end $function$;
grant execute on function public.pubkviz_start(text) to anon,authenticated;
