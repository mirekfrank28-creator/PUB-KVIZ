-- Give image-identification questions enough viewing time.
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
 v_seconds:=CASE WHEN q.category='Památky' THEN 12 WHEN char_length(q.question_text)<=70 THEN 7
 WHEN char_length(q.question_text)<=85 THEN 8 WHEN char_length(q.question_text)<=102 THEN 10 ELSE 12 END;
 RETURN jsonb_build_object('position',q.position,'category',q.category,'question',q.question_text,
 'options',q.display_options,'seconds',v_seconds,'image_url',q.image_url,'image_source_url',q.image_source_url);
END $function$;
