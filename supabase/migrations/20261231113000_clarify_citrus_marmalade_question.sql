-- Clarify the EU legal meaning of citrus marmalade in question 710.
update public.question_bank
set question_text = 'Které ovoce se používá pro výrobu výrobku označovaného podle evropských pravidel jako citrusová marmeláda?',
    options = '["Citrusové plody (např. pomeranče a citrony)","Jahody a maliny","Jablka a hrušky","Švestky a meruňky"]'::jsonb,
    correct_index = 0,
    explanation = 'Podle evropských pravidel se označení marmeláda používá pro výrobky z citrusových plodů. Džem se vyrábí i z jiného ovoce, například jahod nebo meruněk.'
where id = 710;
