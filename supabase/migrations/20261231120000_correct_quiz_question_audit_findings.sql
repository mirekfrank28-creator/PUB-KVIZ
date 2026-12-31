-- Audit corrections for confirmed inaccurate or ambiguous quiz items.
update public.question_bank
set question_text = 'V jaké kategorii se standardně běhá závod na 110 metrů překážek?',
    explanation = 'Závod na 110 metrů překážek je standardní mužská překážková disciplína; ženy běhají na 100 metrů překážek.'
where id = 233;

update public.question_bank
set question_text = 'Který film Wese Andersona se odehrává částečně v hotelu Grand Budapest?',
    explanation = 'Grandhotel Budapešť je film Wese Andersona z roku 2014. Získal několik Oscarů, ale ne Oscara za nejlepší film.'
where id = 242;

update public.question_bank
set question_text = 'Ve kterém městě se vyrábějí pravé olomoucké tvarůžky?',
    options = '["Loštice","Olomouc","Litovel","Prostějov"]'::jsonb,
    correct_index = 0,
    explanation = 'Olomoucké tvarůžky se tradičně vyrábějí v Lošticích, nikoli přímo v Olomouci.'
where id = 283;

update public.question_bank
set question_text = 'Který český lékař jako první v českých zemích popsal a klasifikoval čtyři krevní skupiny?',
    explanation = 'Jan Janský v roce 1907 popsal čtyři krevní skupiny. Samotný systém ABO před ním objevil Karl Landsteiner.'
where id = 289;

update public.question_bank
set question_text = 'Který živočich je největší žijící ještěr?',
    options = '["Varan komodský","Krokodýl mořský","Želva obrovská","Leguán zelený"]'::jsonb,
    correct_index = 0,
    explanation = 'Varan komodský je největší žijící ještěr. Krokodýl mořský je větší plaz, ale nepatří mezi ještěry.'
where id = 526;

update public.question_bank
set options = '["Trombon","Činely","Hoboj","Violoncello"]'::jsonb
where id = 460;
