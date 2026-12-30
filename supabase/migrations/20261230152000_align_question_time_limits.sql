-- Align the visible question timer and server-side answer deadline.
-- Speed bonus remains limited to the first five seconds (maximum 50 points).
CREATE OR REPLACE FUNCTION public.pubkviz_question(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  s public.quiz_sessions%rowtype;
  q record;
  v_options jsonb;
  v_correct smallint;
  v_seconds integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Herní relace není přihlášená.'; END IF;
  SELECT * INTO s FROM public.quiz_sessions
  WHERE token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex')
    AND (player_id=auth.uid() OR player_id IS NULL) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Neplatná herní relace.'; END IF;
  IF s.completed_at IS NOT NULL THEN RAISE EXCEPTION 'Kvíz už byl dokončen.'; END IF;
  SELECT sq.position,sq.shown_at,sq.display_options,sq.display_correct_index,
         qb.category,qb.question_text,qb.options
  INTO q FROM public.session_questions sq
  JOIN public.question_bank qb ON qb.id=sq.question_id
  WHERE sq.session_id=s.id AND sq.position=s.current_position FOR UPDATE OF sq;
  IF NOT FOUND THEN RAISE EXCEPTION 'Otázka nebyla nalezena.'; END IF;
  IF q.display_options IS NULL THEN
    WITH shuffled AS (
      SELECT e.value AS option_value,e.ordinality,
             row_number() OVER(ORDER BY random())-1 AS new_index
      FROM jsonb_array_elements(q.options) WITH ORDINALITY AS e(value,ordinality)
    )
    SELECT jsonb_agg(option_value ORDER BY new_index),
           max(new_index) FILTER(WHERE ordinality-1 =
             (SELECT qb.correct_index FROM public.session_questions sq2
              JOIN public.question_bank qb ON qb.id=sq2.question_id
              WHERE sq2.session_id=s.id AND sq2.position=s.current_position))
    INTO v_options,v_correct FROM shuffled;
    UPDATE public.session_questions
    SET display_options=v_options,display_correct_index=v_correct,
        shown_at=coalesce(shown_at,clock_timestamp())
    WHERE session_id=s.id AND position=s.current_position
    RETURNING display_options,display_correct_index,shown_at
    INTO q.display_options,q.display_correct_index,q.shown_at;
  ELSIF q.shown_at IS NULL THEN
    UPDATE public.session_questions SET shown_at=clock_timestamp()
    WHERE session_id=s.id AND position=s.current_position
    RETURNING shown_at INTO q.shown_at;
  END IF;
  v_seconds := CASE
    WHEN char_length(q.question_text)<=70 THEN 7
    WHEN char_length(q.question_text)<=85 THEN 8
    WHEN char_length(q.question_text)<=102 THEN 10
    ELSE 12
  END;
  RETURN jsonb_build_object('position',q.position,'category',q.category,
    'question',q.question_text,'options',q.display_options,'seconds',v_seconds);
END
$function$;

CREATE OR REPLACE FUNCTION public.pubkviz_answer(p_token text, p_choice smallint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  s public.quiz_sessions%rowtype;
  sq public.session_questions%rowtype;
  q public.question_bank%rowtype;
  v_elapsed numeric;
  v_time_limit integer := 7;
  v_points integer := 0;
  v_bonus integer := 0;
  v_base integer := 0;
  v_correct boolean := false;
  v_done boolean := false;
  v_correct_index smallint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Herní relace není přihlášená.'; END IF;
  SELECT * INTO s FROM public.quiz_sessions
  WHERE token_hash=encode(digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex')
    AND (player_id=auth.uid() OR player_id IS NULL) FOR UPDATE;
  IF NOT FOUND OR s.completed_at IS NOT NULL THEN RAISE EXCEPTION 'Neplatná nebo ukončená relace.'; END IF;
  SELECT * INTO sq FROM public.session_questions
  WHERE session_id=s.id AND position=s.current_position FOR UPDATE;
  IF NOT FOUND OR sq.answered_at IS NOT NULL OR sq.shown_at IS NULL THEN RAISE EXCEPTION 'Odpověď nelze přijmout.'; END IF;
  SELECT * INTO q FROM public.question_bank WHERE id=sq.question_id;
  v_time_limit := CASE
    WHEN char_length(q.question_text)<=70 THEN 7
    WHEN char_length(q.question_text)<=85 THEN 8
    WHEN char_length(q.question_text)<=102 THEN 10
    ELSE 12
  END;
  v_elapsed := extract(epoch FROM (clock_timestamp()-sq.shown_at));
  IF v_elapsed<0 OR v_elapsed>v_time_limit+0.35 THEN p_choice:=NULL; END IF;
  v_correct_index := coalesce(sq.display_correct_index,q.correct_index);
  v_correct := p_choice IS NOT NULL AND p_choice=v_correct_index;
  IF v_correct THEN
    v_base:=100;
    v_bonus:=greatest(0,least(50,floor((5.0-v_elapsed)*10)::integer));
    v_points:=v_base+v_bonus;
  END IF;
  UPDATE public.session_questions SET answered_at=clock_timestamp(),chosen_index=p_choice,awarded_points=v_points
  WHERE session_id=s.id AND position=s.current_position;
  UPDATE public.quiz_sessions
  SET total_points=total_points+v_points,
      correct_count=correct_count+CASE WHEN v_correct THEN 1 ELSE 0 END,
      current_position=current_position+1
  WHERE id=s.id RETURNING * INTO s;
  IF s.current_position>20 THEN
    UPDATE public.quiz_sessions SET completed_at=clock_timestamp() WHERE id=s.id;
    v_done:=true;
  END IF;
  RETURN jsonb_build_object('correct',v_correct,'points',v_points,
    'base_points',v_base,'speed_bonus',v_bonus,
    'elapsed_seconds',round(v_elapsed::numeric,2),'time_limit_seconds',v_time_limit,
    'finished',v_done,'score',s.total_points,'correct_answers',s.correct_count);
END
$function$;
