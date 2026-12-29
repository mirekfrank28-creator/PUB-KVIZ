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
