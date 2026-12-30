-- Add photo-based landmark questions to the regular 20-question quiz.
ALTER TABLE public.question_bank
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS image_source_url text;

-- 12 curated landmark questions. Image files are hosted on Wikimedia Commons;
-- each question stores its source page so attribution/licensing remains accessible.
INSERT INTO public.question_bank
(category,difficulty,question_text,options,correct_index,explanation,image_url,image_source_url,active)
VALUES
('Památky',1,'Kterou památku vidíš na fotografii?','["Pražský hrad","Karlštejn","Hrad Bouzov","Zámek Hluboká"]'::jsonb,0,'Pražský hrad je rozsáhlý hradní komplex v Praze.','https://commons.wikimedia.org/wiki/Special:FilePath/Prague%20-%20Prague%20Castle.jpg','https://commons.wikimedia.org/wiki/File:Prague_-_Prague_Castle.jpg',true),
('Památky',1,'Kterou památku vidíš na fotografii?','["Karlův most","Most Legií","Čechův most","Mánesův most"]'::jsonb,0,'Karlův most vede přes Vltavu v historickém centru Prahy.','https://commons.wikimedia.org/wiki/Special:FilePath/Prag%2C%20Karlsbr%C3%BCcke%20--%202019%20--%206694.jpg','https://commons.wikimedia.org/wiki/File:Prag,_Karlsbr%C3%BCcke_--_2019_--_6694.jpg',true),
('Památky',1,'Kterou světovou památku vidíš na fotografii?','["Eiffelova věž","Šikmá věž v Pise","Braniborská brána","Vítězný oblouk"]'::jsonb,0,'Eiffelova věž stojí v Paříži a byla dokončena v roce 1889.','https://commons.wikimedia.org/wiki/Special:FilePath/Eiffel%20Tower%2001.jpg','https://commons.wikimedia.org/wiki/File:Eiffel_Tower_01.jpg',true),
('Památky',1,'Kterou antickou památku vidíš na fotografii?','["Koloseum","Pantheon","Akropole","Circus Maximus"]'::jsonb,0,'Koloseum je antický amfiteátr v Římě.','https://commons.wikimedia.org/wiki/Special:FilePath/Colosseo%20-%20panoramica%20-%20Scuba%20Beer.jpg','https://commons.wikimedia.org/wiki/File:Colosseo_-_panoramica_-_Scuba_Beer.jpg',true),
('Památky',2,'Kterou slavnou stavbu vidíš na fotografii?','["Tádž Mahal","Chrám v Kjótu","Modrá mešita","Lotusový chrám"]'::jsonb,0,'Tádž Mahal je mramorové mauzoleum v indické Ágře.','https://commons.wikimedia.org/wiki/Special:FilePath/Taj-Mahal.jpg','https://commons.wikimedia.org/wiki/File:Taj-Mahal.jpg',true),
('Památky',1,'Kterou starověkou památku vidíš na fotografii?','["Velká pyramida v Gíze","Pyramida v Chichén Itzá","Džoserova pyramida","Červená pyramida"]'::jsonb,0,'Velká pyramida v Gíze je největší z egyptských pyramid v Gíze.','https://commons.wikimedia.org/wiki/Special:FilePath/Great%20Pyramid%20Giza.jpg','https://commons.wikimedia.org/wiki/File:Great_Pyramid_Giza.jpg',true),
('Památky',2,'Kterou pravěkou památku vidíš na fotografii?','["Stonehenge","Avebury","Newgrange","Carnac"]'::jsonb,0,'Stonehenge je prehistorický kamenný kruh v anglickém Wiltshiru.','https://commons.wikimedia.org/wiki/Special:FilePath/Stonehenge_Closeup.jpg','https://commons.wikimedia.org/wiki/File:Stonehenge_Closeup.jpg',true),
('Památky',2,'Kterou slavnou stavbu vidíš na fotografii?','["Velká čínská zeď","Hadriánův val","Berlínská zeď","Zeď nářků"]'::jsonb,0,'Velká čínská zeď je rozsáhlý systém opevnění v severní Číně.','https://commons.wikimedia.org/wiki/Special:FilePath/Great_wall_of_china-mutianyu_4.JPG','https://commons.wikimedia.org/wiki/File:Great_wall_of_china-mutianyu_4.JPG',true),
('Památky',2,'Kterou londýnskou památku vidíš na fotografii?','["Big Ben a Westminsterský palác","Tower Bridge","Katedrála sv. Pavla","Buckinghamský palác"]'::jsonb,0,'Big Ben je přezdívka velkého zvonu ve věži Elizabeth Tower v Londýně.','https://commons.wikimedia.org/wiki/Special:FilePath/Bigben.jpg','https://commons.wikimedia.org/wiki/File:Bigben.jpg',true),
('Památky',2,'Kterou antickou stavbu vidíš na fotografii?','["Parthenón","Koloseum","Pantheon","Chrám Dia Olympského"]'::jsonb,0,'Parthenón stojí na athénské Akropoli a je zasvěcen bohyni Athéně.','https://commons.wikimedia.org/wiki/Special:FilePath/Parthenon.jpg','https://commons.wikimedia.org/wiki/File:Parthenon.jpg',true),
('Památky',2,'Kterou moderní kulturní stavbu vidíš na fotografii?','["Opera v Sydney","Harbour Bridge","Royal Exhibition Building","Marina Bay Sands"]'::jsonb,0,'Opera v Sydney je známá svou střechou připomínající plachty.','https://commons.wikimedia.org/wiki/Special:FilePath/MC%20Sydney%20Opera%20House.jpg','https://commons.wikimedia.org/wiki/File:MC_Sydney_Opera_House.jpg',true),
('Památky',2,'Který chrámový komplex vidíš na fotografii?','["Angkor Wat","Borobudur","Bagan","Wat Arun"]'::jsonb,0,'Angkor Wat je rozsáhlý chrámový komplex v Kambodži.','https://commons.wikimedia.org/wiki/Special:FilePath/Evening%20view%20of%20Angkor%20Wat%20Temple%2C%20Angkor%2C%20Cambodia.jpg','https://commons.wikimedia.org/wiki/File:Evening_view_of_Angkor_Wat_Temple,_Angkor,_Cambodia.jpg',true)
ON CONFLICT DO NOTHING;

-- Return the photo and attribution link with the normal question payload.
CREATE OR REPLACE FUNCTION public.pubkviz_question(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path='public','extensions'
AS $function$
DECLARE s public.quiz_sessions%rowtype; q record; v_options jsonb; v_correct smallint; v_seconds integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Herní relace není přihlášená.'; END IF;
 SELECT * INTO s FROM public.quiz_sessions
 WHERE token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex')
 AND (player_id=auth.uid() OR player_id IS NULL) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Neplatná herní relace.'; END IF;
 IF s.completed_at IS NOT NULL THEN RAISE EXCEPTION 'Kvíz už byl dokončen.'; END IF;
 SELECT sq.position,sq.shown_at,sq.display_options,sq.display_correct_index,
 qb.category,qb.question_text,qb.options,qb.image_url,qb.image_source_url
 INTO q FROM public.session_questions sq JOIN public.question_bank qb ON qb.id=sq.question_id
 WHERE sq.session_id=s.id AND sq.position=s.current_position FOR UPDATE OF sq;
 IF NOT FOUND THEN RAISE EXCEPTION 'Otázka nebyla nalezena.'; END IF;
 IF q.display_options IS NULL THEN
  WITH shuffled AS (
   SELECT e.value AS option_value,e.ordinality,row_number() OVER(ORDER BY random())-1 AS new_index
   FROM jsonb_array_elements(q.options) WITH ORDINALITY AS e(value,ordinality)
  )
  SELECT jsonb_agg(option_value ORDER BY new_index),
  max(new_index) FILTER(WHERE ordinality-1=(SELECT qb.correct_index FROM public.session_questions sq2
   JOIN public.question_bank qb ON qb.id=sq2.question_id WHERE sq2.session_id=s.id AND sq2.position=s.current_position))
  INTO v_options,v_correct FROM shuffled;
  UPDATE public.session_questions SET display_options=v_options,display_correct_index=v_correct,
  shown_at=coalesce(shown_at,clock_timestamp()) WHERE session_id=s.id AND position=s.current_position
  RETURNING display_options,display_correct_index,shown_at INTO q.display_options,q.display_correct_index,q.shown_at;
 ELSIF q.shown_at IS NULL THEN
  UPDATE public.session_questions SET shown_at=clock_timestamp() WHERE session_id=s.id AND position=s.current_position
  RETURNING shown_at INTO q.shown_at;
 END IF;
 v_seconds:=CASE WHEN char_length(q.question_text)<=70 THEN 7 WHEN char_length(q.question_text)<=85 THEN 8
 WHEN char_length(q.question_text)<=102 THEN 10 ELSE 12 END;
 RETURN jsonb_build_object('position',q.position,'category',q.category,'question',q.question_text,
 'options',q.display_options,'seconds',v_seconds,'image_url',q.image_url,'image_source_url',q.image_source_url);
END $function$;

-- Every quiz includes two photo questions, alongside one question from each other category.
CREATE OR REPLACE FUNCTION public.pubkviz_start(p_nickname text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path='public','extensions'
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
 IF (SELECT count(DISTINCT category) FROM public.question_bank WHERE active)<>14 THEN RAISE EXCEPTION 'Kvíz vyžaduje přesně 14 aktivních kategorií.'; END IF;
 SELECT CASE WHEN NOT u.is_anonymous AND u.email_confirmed_at IS NOT NULL THEN u.id ELSE NULL END INTO v_player_id FROM auth.users u WHERE u.id=v_uid;
 v_token:=encode(gen_random_bytes(32),'hex');
 INSERT INTO public.quiz_sessions(nickname,token_hash,round_id,player_id)
 VALUES(trim(p_nickname),encode(digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),NULL,v_player_id) RETURNING id INTO v_session;
 WITH categories AS (SELECT DISTINCT category FROM public.question_bank WHERE active),
 extra_categories AS (
  SELECT category FROM categories WHERE category<>'Památky'
  ORDER BY md5(category||(now() AT TIME ZONE 'Europe/Prague')::date::text) LIMIT 5
 ),
 quotas AS (
  SELECT c.category,CASE WHEN c.category='Památky' THEN 2 WHEN e.category IS NOT NULL THEN 2 ELSE 1 END AS question_count
  FROM categories c LEFT JOIN extra_categories e USING(category)
 ),
 ranked_questions AS (
  SELECT qb.id,qb.category,row_number() OVER(PARTITION BY qb.category ORDER BY random()) AS category_position
  FROM public.question_bank qb WHERE qb.active
 ),
 selected_questions AS (
  SELECT rq.id FROM ranked_questions rq JOIN quotas q USING(category) WHERE rq.category_position<=q.question_count
 )
 INSERT INTO public.session_questions(session_id,position,question_id)
 SELECT v_session,row_number() OVER(ORDER BY random()),id FROM selected_questions;
 RETURN jsonb_build_object('session_id',v_session,'session_token',v_token,'total_questions',20);
END $function$;

GRANT EXECUTE ON FUNCTION public.pubkviz_question(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pubkviz_start(text) TO authenticated;
