(()=>{
'use strict';
const $=id=>document.getElementById(id);
const cfg=window.PUBKVIZ_CONFIG||{};
const db=window.supabase?.createClient&&cfg.supabaseUrl&&cfg.supabasePublishableKey
 ?window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:false,autoRefreshToken:false}})
 :null;
let token=null,clock=null,deadline=0,locked=false,score=0,correct=0,answerTimer=null;
const TOKEN_KEY='pubkviz_active_token_v1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function say(s){const el=$('status');if(el)el.textContent=s}
function stopClock(){if(clock)clearInterval(clock);clock=null;if(answerTimer)clearTimeout(answerTimer);answerTimer=null}
function friendlyError(error){
 const m=String(error?.message||error||'Neznámá chyba');
 if(/fetch|network|load failed|failed to fetch/i.test(m))return 'Nepodařilo se spojit se serverem. Zkontroluj internet a zkus to znovu.';
 if(/neplatn|ukončen|relace/i.test(m))return 'Herní relace vypršela. Vrať se na úvod a spusť nový kvíz.';
 return 'Chyba hry: '+m;
}
async function board(){
 const el=$('leaderboard');if(!el)return;
 if(!db){el.textContent='Žebříček není dostupný – chybí připojení k databázi.';return}
 try{
  const {data,error}=await db.from('leaderboard_public').select('nickname,total_points,quizzes_played').order('total_points',{ascending:false}).limit(10);
  if(error)throw error;
  if(!data?.length){el.className='empty';el.textContent='Zatím tu nikdo nedohrál kvíz. Buď první!';return}
  el.className='leaderboard';
  el.innerHTML=data.map((p,n)=>'<p><b>'+(n+1)+'. '+esc(p.nickname)+'</b><strong>'+Number(p.total_points).toLocaleString('cs-CZ')+' b.</strong><small>'+Number(p.quizzes_played)+' dokončených kvízů</small></p>').join('');
 }catch(e){el.className='empty';el.textContent=friendlyError(e)}
}
function ensureGame(){
 if(!$('game')){const s=document.createElement('section');s.id='game';s.className='panel quiz hidden';document.querySelector('.shell').insertBefore(s,document.querySelector('.stats'))}
}
function endToHome(message){
 stopClock();token=null;try{localStorage.removeItem(TOKEN_KEY)}catch{}
 const game=$('game');if(game)game.classList.add('hidden');
 $('home')?.classList.remove('hidden');
 const play=$('play');if(play)play.disabled=false;
 if(message)say(message);
}
function renderQuestion(q){
 if(!q||!Array.isArray(q.options)||q.options.length!==4||!q.question)throw new Error('Server vrátil neplatná data otázky.');
 locked=false;
 const position=Number(q.position)||1;
 $('game').innerHTML='<div class="quiz-head"><span>OTÁZKA '+position+' / 20</span><span id="seconds">5.0 s</span></div><div class="track"><div style="width:'+((position-1)*5)+'%"></div></div><div class="eyebrow">'+esc(q.category||'TOTÁLNÍ MIX')+'</div><div class="question-card"><h2>'+esc(q.question)+'</h2><div class="answers">'+q.options.map((a,n)=>'<button type="button" class="answer" data-n="'+n+'"><b>'+String.fromCharCode(65+n)+'.</b> '+esc(a)+'</button>').join('')+'</div></div><p class="hint">Odpověz rychle. Čas běží!</p>';
 $('game').querySelectorAll('.answer').forEach(b=>b.addEventListener('click',()=>submitAnswer(Number(b.dataset.n))));
 deadline=Date.now()+5000;stopClock();
 clock=setInterval(()=>{const ms=Math.max(0,deadline-Date.now());const timer=$('seconds');if(timer)timer.textContent=(ms/1000).toFixed(1)+' s';if(ms<=0){stopClock();submitAnswer(-1)}},50);
}
async function loadQuestion(){
 if(!db||!token){endToHome('Herní relace není aktivní. Spusť nový kvíz.');return}
 try{
  const {data,error}=await db.rpc('pubkviz_question',{p_token:token});
  if(error)throw error;
  renderQuestion(data);
 }catch(e){$('game').innerHTML='<h2>Otázku se nepodařilo načíst</h2><p class="hint">'+esc(friendlyError(e))+'</p><button type="button" class="primary" id="retry">Zkusit znovu</button><button type="button" class="secondary" id="quit">Zpět na úvod</button>';$('retry').onclick=loadQuestion;$('quit').onclick=()=>endToHome('Můžeš spustit nový kvíz.')}
}
async function submitAnswer(choice){
 if(locked||!token)return;locked=true;stopClock();
 $('game').querySelectorAll('.answer').forEach(b=>b.disabled=true);
 try{
  const {data,error}=await db.rpc('pubkviz_answer',{p_token:token,p_choice:choice});
  if(error)throw error;
  score=Number(data.score||0);correct=Number(data.correct_answers||0);
  const selected=$('game').querySelector('[data-n="'+choice+'"]');if(selected)selected.classList.add('selected');
  const card=$('game').querySelector('.question-card');
  if(card){
   const result=document.createElement('div');result.className='answer-feedback '+(data.correct?'is-correct':'is-wrong');
   result.innerHTML=data.correct
    ?'<strong>Správně! +'+Number(data.points)+' bodů</strong><span>Základ 100 b. + časový bonus '+Number(data.speed_bonus||0)+' b. ('+Number(data.elapsed_seconds||0).toFixed(2)+' s)</span>'
    :'<strong>'+(choice<0?'Čas vypršel.':'Špatná odpověď. 0 bodů.')+'</strong><span>Správná odpověď se zobrazí ve výsledném přehledu.</span>';
   card.appendChild(result);
  }
  if(data.finished){try{localStorage.removeItem(TOKEN_KEY)}catch{};setTimeout(showResult,500);return}
  answerTimer=setTimeout(loadQuestion,700);
 }catch(e){
  locked=false;
  $('game').innerHTML='<h2>Odpověď se nepodařilo uložit</h2><p class="hint">'+esc(friendlyError(e))+'</p><button type="button" class="primary" id="retry">Zkusit znovu</button><button type="button" class="secondary" id="quit">Zpět na úvod</button>';
  $('retry').onclick=loadQuestion;$('quit').onclick=()=>endToHome('Relace byla opuštěna.');
 }
}
async function showResult(){
 stopClock();
 $('game').innerHTML='<div class="eyebrow">KONEC KVÍZU · TOTÁLNÍ MIX</div><h2>Tvůj výsledek</h2><div class="score">'+score.toLocaleString('cs-CZ')+'</div><p class="result-copy">Správně '+correct+' z 20 otázek.</p><div id="review-loading" class="hint">Načítám podrobné vyhodnocení…</div><div id="review"></div><button type="button" class="primary" id="back">Zpět na úvod</button>';
 $('back').onclick=()=>endToHome('Výsledek je uložen. Můžeš si zahrát znovu.');
 board();
 try{
  const {data,error}=await db.rpc('pubkviz_review',{p_token:token});
  if(error)throw error;
  const rows=Array.isArray(data.questions)?data.questions:[];
  let base=0,bonus=0,wrong=0,missed=0;
  rows.forEach(r=>{base+=Number(r.base_points||0);bonus+=Number(r.speed_bonus||0);if(r.chosen_index===null)missed++;else if(!r.correct)wrong++});
  $('review-loading').remove();
  $('review').innerHTML='<div class="review-summary"><div><strong>'+rows.filter(r=>r.correct).length+'</strong><span>správně</span></div><div><strong>'+wrong+'</strong><span>špatně</span></div><div><strong>'+missed+'</strong><span>bez odpovědi</span></div></div><div class="points-breakdown"><p><span>Základní body</span><b>'+base+' b.</b></p><p><span>Časové bonusy</span><b>+'+bonus+' b.</b></p><p class="total"><span>Celkem</span><b>'+(base+bonus)+' b.</b></p></div><h3 class="review-title">Vyhodnocení všech otázek</h3>'+rows.map(r=>{
   const chosen=r.chosen_index===null||r.chosen_index===undefined?'<em>Bez odpovědi</em>':esc(r.options[Number(r.chosen_index)]);
   const right=esc(r.options[Number(r.correct_index)]);
   return '<article class="review-item '+(r.correct?'good':'bad')+'"><div class="review-item-head"><span>OTÁZKA '+r.position+' · '+esc(r.category||'MIX')+'</span><b>'+(r.correct?'✓ SPRÁVNĚ':'✕ ŠPATNĚ')+'</b></div><h4>'+esc(r.question)+'</h4><p class="review-line"><small>Tvoje odpověď:</small> '+chosen+'</p>'+(r.correct?'':'<p class="review-line correct-line"><small>Správná odpověď:</small> <strong>'+right+'</strong></p>')+'<p class="review-points">'+Number(r.points||0)+' b. · základ '+Number(r.base_points||0)+' + bonus '+Number(r.speed_bonus||0)+'</p>'+(r.explanation?'<p class="explanation">'+esc(r.explanation)+'</p>':'')+'</article>';
  }).join('');
 }catch(e){$('review-loading').textContent='Podrobné vyhodnocení se nepodařilo načíst: '+friendlyError(e)}
}
async function start(){
 if(!db){say('Databáze není dostupná. Obnov stránku nebo zkus jiný prohlížeč.');return}
 const name=$('nickname').value.trim().replace(/\s+/g,' ');
 if(name.length<2||name.length>18){say('Přezdívka musí mít 2 až 18 znaků.');return}
 const play=$('play');play.disabled=true;say('Připravuji tvůj náhodný mix otázek…');
 try{
  const {data,error}=await db.rpc('pubkviz_start',{p_nickname:name});
  if(error)throw error;
  if(!data?.session_token)throw new Error('Server nevytvořil herní relaci.');
  token=data.session_token;score=0;correct=0;
  try{localStorage.setItem(TOKEN_KEY,token)}catch{}
  ensureGame();$('home').classList.add('hidden');$('game').classList.remove('hidden');
  await loadQuestion();
 }catch(e){say(friendlyError(e));play.disabled=false}
}
function init(){
 ensureGame();
 if(!db){say('Nepodařilo se načíst herní databázi. Zkontroluj připojení a obnov stránku.')}
 else{say('Databáze připojena. Připraveno na totální mix!');board()}
 $('play')?.addEventListener('click',start);
 $('nickname')?.addEventListener('keydown',e=>{if(e.key==='Enter')start()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&token){/* serverový čas běží i při přepnutí aplikace */}});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();