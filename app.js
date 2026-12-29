(()=>{
const $=id=>document.getElementById(id);
const cfg=window.PUBKVIZ_CONFIG||{};
const db=window.supabase?.createClient&&cfg.supabaseUrl?window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey):null;
let token=null,position=0,clock=null,deadline=0,locked=false,score=0,correct=0;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function say(s){$('status').textContent=s}
function stopClock(){if(clock)clearInterval(clock);clock=null}
async function board(){
 if(!db)return;
 const {data,error}=await db.from('leaderboard_public').select('nickname,total_points,quizzes_played').order('total_points',{ascending:false}).limit(10);
 const el=$('leaderboard');
 if(error){el.textContent='Žebříček se nepodařilo načíst.';return}
 if(!data?.length){el.textContent='Zatím tu nikdo nedohrál kvíz. Buď první!';return}
 el.className='leaderboard';
 el.innerHTML=data.map((p,n)=>'<p><b>'+(n+1)+'. '+esc(p.nickname)+'</b><strong style="float:right">'+Number(p.total_points).toLocaleString('cs-CZ')+' b.</strong><small style="display:block;color:#9aa8bb;margin-top:3px">'+Number(p.quizzes_played)+' dokončených kvízů</small></p>').join('');
}
function ensureGame(){if(!$('game')){const s=document.createElement('section');s.id='game';s.className='panel quiz hidden';document.querySelector('.shell').insertBefore(s,document.querySelector('.stats'))}}
function renderQuestion(q){
 position=Number(q.position);locked=false;
 const opts=Array.isArray(q.options)?q.options:[];
 $('game').innerHTML='<div class="quiz-head"><span>OTÁZKA '+position+' / 20</span><span id="seconds">5.0 s</span></div><div class="track"><div style="width:'+((position-1)*5)+'%"></div></div><div class="eyebrow">'+esc(q.category||'TOTÁLNÍ MIX')+'</div><div class="question-card"><h2>'+esc(q.question)+'</h2><div class="answers">'+opts.map((a,n)=>'<button class="answer" data-n="'+n+'"><b>'+String.fromCharCode(65+n)+'.</b> '+esc(a)+'</button>').join('')+'</div></div><p class="hint">Odpověz rychle. Čas běží!</p>';
 $('game').querySelectorAll('.answer').forEach(b=>b.addEventListener('click',()=>submitAnswer(Number(b.dataset.n))));
 deadline=Date.now()+5000;stopClock();
 clock=setInterval(()=>{const ms=Math.max(0,deadline-Date.now());$('seconds').textContent=(ms/1000).toFixed(1)+' s';if(ms<=0)submitAnswer(-1)},80);
}
async function loadQuestion(){
 const {data,error}=await db.rpc('pubkviz_question',{p_token:token});
 if(error){say('Nepodařilo se načíst otázku: '+error.message);return}
 renderQuestion(data);
}
async function submitAnswer(choice){
 if(locked)return;locked=true;stopClock();
 $('game').querySelectorAll('.answer').forEach(b=>b.disabled=true);
 const {data,error}=await db.rpc('pubkviz_answer',{p_token:token,p_choice:choice});
 if(error){$('game').innerHTML='<h2>Odpověď se nepodařilo uložit</h2><p>'+esc(error.message)+'</p><button class="primary" id="retry">Zkusit znovu</button>'; $('retry').onclick=loadQuestion;return}
 score=Number(data.score||0);correct=Number(data.correct_answers||0);
 const selected=$('game').querySelector('[data-n="'+choice+'"]');
 if(selected)selected.classList.add('selected');
 const result=document.createElement('p');result.className='hint';result.textContent=data.correct?'Správně! +'+data.points+' bodů':choice<0?'Čas vypršel.':'Tentokrát ne.';
 $('game').querySelector('.question-card').appendChild(result);
 if(data.finished){setTimeout(showResult,650);return}
 setTimeout(loadQuestion,650);
}
function showResult(){
 stopClock();
 $('game').innerHTML='<div class="eyebrow">KONEC KVÍZU · TOTÁLNÍ MIX</div><h2>Tvůj výsledek</h2><div class="score">'+score.toLocaleString('cs-CZ')+'</div><p style="text-align:center">Správně '+correct+' z 20 otázek.</p><p class="hint">Výsledek byl uložen do společného žebříčku.</p><button class="primary" id="back">Zpět na úvod</button>';
 $('back').onclick=()=>location.reload();board();
}
async function start(){
 if(!db){say('Databáze není dostupná. Zkus stránku obnovit.');return}
 const name=$('nickname').value.trim();
 if(name.length<2){say('Zadej přezdívku alespoň o 2 znacích.');return}
 $('play').disabled=true;say('Připravuji tvůj náhodný mix otázek…');
 const {data,error}=await db.rpc('pubkviz_start',{p_nickname:name});
 if(error){say(error.message);$('play').disabled=false;return}
 token=data.session_token;score=0;correct=0;ensureGame();$('home').classList.add('hidden');$('game').classList.remove('hidden');
 await loadQuestion();
}
$('play').addEventListener('click',start);
$('nickname').addEventListener('keydown',e=>{if(e.key==='Enter')start()});
ensureGame();
if(db){say('Databáze připojena. Připraveno na totální mix!');board()}else say('Databáze není dostupná.');
})();