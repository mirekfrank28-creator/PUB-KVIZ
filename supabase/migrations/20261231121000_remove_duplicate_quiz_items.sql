-- Deactivate duplicate questions that test the same fact as an earlier active item.
update public.question_bank set active=false where id in (124,129,512,544);
