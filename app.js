(()=>{
'use strict';
const $=id=>document.getElementById(id);
const cfg=window.PUBKVIZ_CONFIG||{};
let db=null,dbInitPromise=null,authInitPromise=null,profileLoadPromise=null,profileCreatePromise=null;
function ensureDb(){if(db)return Promise.resolve(db);if(dbInitPromise)return dbInitPromise;dbInitPromise=(async()=>{
 if(!cfg.supabaseUrl||!cfg.supabasePublishableKey)throw new Error('Chybí konfigurace databáze.');
 const load=src=>new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=src;script.async=true;script.onload=()=>window.supabase?.createClient?resolve():reject(new Error('Supabase knihovna se nenačetla správně.'));script.onerror=()=>reject(new Error('CDN knihovny Supabase není dostupné.'));document.head.appendChild(script)});
 if(!window.supabase?.createClient){try{await load('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2')}catch(e){if(!window.supabase?.createClient)await load('https://unpkg.com/@supabase/supabase-js@2')}}
 db=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});return db;
})().catch(e=>{dbInitPromise=null;throw e});return dbInitPromise;}
let token=null,clock=null,deadline=0,locked=false,score=0,correct=0,answerTimer=null,user=null,profile=null,nicknameStep=false,starting=false,playMode='fun',registrationOpen=false,activeDuelId=null;
let duelDetailOpen=false;
const TOKEN_KEY='pubkviz_active_token_v1';
const authRedirectUrl=()=>new URL('./',location.href).href;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function avatarMarkup(url,emoji='🍺',cls=''){return url?'<img class="'+cls+'" src="'+esc(url)+'" alt="Avatar" loading="lazy">':'<span class="avatar-emoji '+cls+'" aria-hidden="true">'+esc(emoji||'🍺')+'</span>'}
async function compressAvatar(file){if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Vyber JPG, PNG nebo WebP obrázek.');if(file.size>10*1024*1024)throw new Error('Obrázek může mít maximálně 10 MB.');const bitmap=await createImageBitmap(file);const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Obrázek se nepodařilo zpracovat.')),'image/webp',0.84))}
async function uploadProfileAvatar(file){const status=$('profile-save-status');if(!user||user.is_anonymous||!user.email||!user.email_confirmed_at){status.textContent='Nahrávání fotky je dostupné pouze pro registrovaný účet s potvrzeným e-mailem.';return}const input=$('avatar-file');if(input)input.disabled=true;status.textContent='Zpracovávám obrázek…';let newPath=null;try{const blob=await compressAvatar(file);const path=user.id+'/'+crypto.randomUUID()+'.webp';newPath=path;status.textContent='Nahrávám avatar…';const {error:uploadError}=await db.storage.from('avatars').upload(path,blob,{contentType:'image/webp',cacheControl:'31536000'});if(uploadError)throw uploadError;const {data}=db.storage.from('avatars').getPublicUrl(path);const oldUrl=profile?.avatar_url||null;const {data:updated,error}=await db.from('player_profiles').update({avatar_url:data.publicUrl}).eq('user_id',user.id).select('user_id,nickname,avatar,avatar_url,age,city,education,occupation,created_at').single();if(error)throw error;profile=updated;renderAccount();status.textContent='Fotka avatara byla nahrána.';if(oldUrl){const marker='/storage/v1/object/public/avatars/';const at=oldUrl.indexOf(marker);if(at>=0){const oldPath=oldUrl.slice(at+marker.length).split('?')[0];if(oldPath.startsWith(user.id+'/')&&oldPath!==path)await db.storage.from('avatars').remove([oldPath])}}await board()}catch(e){if(newPath)await db.storage.from('avatars').remove([newPath]).catch(()=>{});status.textContent=friendlyError(e)}finally{if(input){input.disabled=false;input.value=''}}}
async function removeProfileAvatar(){if(!profile||!user)return;const oldUrl=profile.avatar_url;if(!oldUrl)return;const status=$('profile-save-status');status.textContent='Odebírám fotku…';try{const {error}=await db.from('player_profiles').update({avatar_url:null}).eq('user_id',user.id);if(error)throw error;profile.avatar_url=null;renderAccount();status.textContent='Fotka byla odebrána. Zobrazuje se vybraný emoji avatar.';const marker='/storage/v1/object/public/avatars/';const at=oldUrl.indexOf(marker);if(at>=0){const path=oldUrl.slice(at+marker.length).split('?')[0];if(path.startsWith(user.id+'/'))await db.storage.from('avatars').remove([path])}await board()}catch(e){status.textContent=friendlyError(e)}}
function say(s){const el=$('status');if(el)el.textContent=s}
function showAuthNotice(message,type='error'){
 let overlay=document.getElementById('auth-notice-overlay');
 if(!overlay){
  overlay=document.createElement('div');overlay.id='auth-notice-overlay';overlay.className='auth-notice-overlay';
  const dialog=document.createElement('div');dialog.className='auth-notice-dialog';dialog.setAttribute('role','alertdialog');dialog.setAttribute('aria-modal','true');
  const icon=document.createElement('div');icon.className='auth-notice-icon';icon.textContent='!';
  const heading=document.createElement('h3');heading.className='auth-notice-title';heading.textContent='Přihlášení se nezdařilo';
  const body=document.createElement('p');body.className='auth-notice-message';body.id='auth-notice-message';
  const close=document.createElement('button');close.type='button';close.className='auth-notice-close';close.textContent='Rozumím';close.addEventListener('click',()=>overlay.remove());
  dialog.append(icon,heading,body,close);overlay.append(dialog);document.body.append(overlay);
  overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove()});
 }
 overlay.querySelector('#auth-notice-message').textContent=message;
 overlay.querySelector('.auth-notice-title').textContent=type==='success'?'Hotovo':type==='info'?'Informace':'Přihlášení se nezdařilo';
 overlay.querySelector('.auth-notice-icon').textContent=type==='success'?'✓':type==='info'?'i':'!';
 overlay.classList.toggle('is-success',type==='success');overlay.classList.toggle('is-info',type==='info');
 overlay.querySelector('.auth-notice-close').focus();
}
function stopClock(){if(clock)clearInterval(clock);clock=null;if(answerTimer)clearTimeout(answerTimer);answerTimer=null}
function friendlyError(error){
 const m=String(error?.message||error||'Neznámá chyba');
 if(/anonymous.*disabled|anonymous sign-ins are disabled/i.test(m))return 'Anonymní přihlášení zatím není v Supabase povolené. Je potřeba ho zapnout v nastavení Authentication.';
 if(/fetch|network|load failed|failed to fetch/i.test(m))return 'Nepodařilo se spojit se serverem. Zkontroluj internet a zkus to znovu.';
 if(/email_exists|already registered|already been registered|user already exists/i.test(m))return 'Účet s tímto e-mailem už existuje. Přihlas se, nebo použij „Zapomněl/a jsem heslo“.';
 if(/invalid login credentials|invalid credentials/i.test(m))return 'E-mail nebo heslo není správné. Pokud ještě nemáš účet, zvol „Zaregistruj se“. Pokud účet máš, zkontroluj heslo nebo ho obnov.';
 if(/email not confirmed/i.test(m))return 'E-mail ještě není potvrzený. Otevři potvrzovací zprávu v e-mailu a potom se přihlas znovu.';
 if(/password should be at least|password.*characters/i.test(m))return 'Heslo nesplňuje požadovanou délku. Použij alespoň 8 znaků.';
 if(/duplicate key|player_profiles_nickname_lower_uidx/i.test(m))return 'Tahle přezdívka už je obsazená. Vyber jinou.';
 return m;
}
async function ensureAuth(){
 if(authInitPromise)return authInitPromise;
 authInitPromise=(async()=>{await ensureDb();let {data:{session},error}=await db.auth.getSession();if(error)throw error;
 if(!session){let pending=false;try{pending=localStorage.getItem('pubkviz_pending_signup')==='1'}catch{}if(pending){user=null;return}
 const result=await db.auth.signInAnonymously();if(result.error)throw result.error;session=result.data.session}
 user=session.user;})().finally(()=>{authInitPromise=null});return authInitPromise;
}
function renderAuthStatus(){
 const el=$('auth-status');if(!el||!user)return;
 const hasEmail=!!user.email,linked=hasEmail&&!user.is_anonymous;
 $('email-link-controls')?.classList.toggle('hidden',hasEmail);
 $('registration-box')?.classList.toggle('hidden',hasEmail||!registrationOpen);
 $('signed-in-controls')?.classList.toggle('hidden',!hasEmail);
 $('restore-box')?.classList.toggle('hidden',hasEmail||registrationOpen);
 if(linked){el.textContent='Přihlášený účet: '+user.email+' · tvůj postup je propojený s e-mailem.';}
 else if(hasEmail){el.textContent='Registrace proběhla. Pokud máš zapnuté potvrzení e-mailu, zkontroluj doručenou poštu i spam.';}
 else{el.textContent='Hraješ jako host. Registrací zabezpečíš přezdívku i historii.';}
}
async function loadProfile(){
 if(profileLoadPromise)return profileLoadPromise;if(!user)return;
 profileLoadPromise=(async()=>{await ensureDb();const uid=user.id;
 const {data,error}=await db.from('player_profiles').select('user_id,nickname,avatar,avatar_url,age,city,education,occupation,created_at').eq('user_id',uid).maybeSingle();if(error)throw error;profile=data||null;
 if(!profile&&user.email&&user.user_metadata?.nickname){const nickname=String(user.user_metadata.nickname).trim().replace(/\s+/g,' ');
 if(nickname.length>=2&&nickname.length<=18){const created=await db.from('player_profiles').insert({user_id:uid,nickname}).select().single();
 if(created.error&&created.error.code!=='23505')throw created.error;
 if(created.error){const existing=await db.from('player_profiles').select('user_id,nickname,avatar,avatar_url,age,city,education,occupation,created_at').eq('user_id',uid).maybeSingle();if(existing.error)throw existing.error;profile=existing.data||null}else profile=created.data}}
 renderAuthStatus();renderAccount();})().finally(()=>{profileLoadPromise=null});return profileLoadPromise;
}
function openAuthModal(view='login'){
 const modal=$('auth-modal');if(!modal)return;
 modal.classList.remove('hidden');
 const hasProfile=!!profile;
 if(view==='register'){
  registrationOpen=true;nicknameStep=!hasProfile;playMode='competition';
  $('restore-box')?.classList.add('hidden');
  $('profile-create')?.classList.remove('hidden');
  $('competition-register-fields')?.classList.remove('hidden');
  if(hasProfile){$('nickname').value=profile.nickname;$('nickname').disabled=true;}
  else{$('nickname').disabled=false;}
  $('create-profile').innerHTML='Zaregistrovat se <span>→</span>';
 }else if(view==='nickname'&&!hasProfile){
  nicknameStep=true;registrationOpen=false;
  $('restore-box')?.classList.add('hidden');
  $('profile-create')?.classList.remove('hidden');
  $('competition-register-fields')?.classList.toggle('hidden',playMode!=='competition');
 }else{
  $('profile-create')?.classList.add('hidden');
  $('restore-box')?.classList.remove('hidden');
  $('restore-status').textContent='';
 }
 setTimeout(()=>$(view==='login'?'restore-email':'nickname')?.focus({preventScroll:true}),80);
}
function closeAuthModal(){ $('auth-modal')?.classList.add('hidden'); }
function renderAccount(){
 const accountReady=!!profile;
 $('restore-box')?.classList.toggle('hidden',accountReady||!!(user?.email&&!user?.is_anonymous));
 $('signed-in-controls')?.classList.toggle('hidden',!accountReady);
 $('profile-create')?.classList.toggle('hidden',accountReady||!nicknameStep||!!(user?.email&&!user?.is_anonymous));
 $('profile-home').classList.toggle('hidden',!profile);
 $('play')?.classList.toggle('hidden',!profile);
 $('start-intro').classList.remove('hidden');
 $('start-intro').innerHTML=profile?'HRÁT DALŠÍ KVÍZ <span>→</span>':'HRÁT KVÍZ <span>→</span>';
 $('account-status').textContent=profile?'Profil je připraven. Tvoje výsledky se ukládají pod tento účet.':'';
 $('top-auth-open').textContent=profile?'Můj účet':'Přihlásit se';
 if(profile){
  $('profile-name').textContent=profile.nickname;$('profile-avatar').innerHTML=avatarMarkup(profile.avatar_url,profile.avatar,'avatar-photo');selectedProfileAvatar=profile.avatar||'🍺';
  $('nickname').value=profile.nickname;
  $('profile-age').value=profile.age??'';
  $('profile-city').value=profile.city||'';
  $('profile-education').value=profile.education||'';
  $('profile-occupation').value=profile.occupation||'';
  loadPrivateTags().catch(e=>{$('profile-save-status').textContent=friendlyError(e)});
  document.querySelectorAll('#avatar-picker button').forEach(b=>b.classList.toggle('selected',b.dataset.avatar===(profile.avatar||'🍺')));
  loadHistory();
  closeAuthModal();
 }
}
async function createProfileInner(){
 await ensureDb();const name=$('nickname').value.trim().replace(/\s+/g,' ');
 if(name.length<2||name.length>18){say('Přezdívka musí mít 2 až 18 znaků.');return}
 if(playMode==='competition'){
 const email=$('competition-email').value.trim().toLowerCase(),password=$('competition-password').value,confirm=$('competition-password-confirm').value;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){$('competition-register-status').textContent='Zadej platný e-mail.';return}
 if(password.length<8){$('competition-register-status').textContent='Heslo musí mít alespoň 8 znaků.';return}
 if(password!==confirm){$('competition-register-status').textContent='Hesla se neshodují.';return}
 const button=$('create-profile');button.textContent='Vytvářím účet…';
 try{let data,error;if(user?.is_anonymous)({data,error}=await db.auth.updateUser({email,password,data:{nickname:profile?.nickname||name}}));
 else ({data,error}=await db.auth.signUp({email,password,options:{data:{nickname:name},emailRedirectTo:authRedirectUrl()}}));if(error)throw error;
 if(data.user&&user?.is_anonymous){user=data.user;$('competition-register-status').textContent='Účet je propojený. Potvrď e-mail v doručené poště, potom se přihlas.';say('Profil i historie zůstaly zachované. Ještě potvrď e-mail.')}
 else if(data.session&&data.user){user=data.user;try{localStorage.removeItem('pubkviz_pending_signup')}catch{}await loadProfile();$('registration-box')?.classList.add('hidden');$('restore-box')?.classList.add('hidden');say('Registrace je hotová. Spouštím soutěžní kvíz…');await start()}
 else{try{localStorage.setItem('pubkviz_pending_signup','1')}catch{}$('registration-box')?.classList.add('hidden');$('restore-box')?.classList.remove('hidden');$('restore-status').textContent='Účet je vytvořen. Potvrď e-mail od Supabase a potom se přihlas e-mailem a heslem.';say('Ještě potvrď e-mail. Potom se přihlas a tvá přezdívka se načte automaticky.')}
 }catch(e){$('competition-register-status').textContent=friendlyError(e);say(friendlyError(e))}return;
 }
 if(!user)await ensureAuth();
 const {data,error}=await db.from('player_profiles').insert({user_id:user.id,nickname:name}).select().single();
 if(error&&error.code!=='23505')throw error;
 if(error){const existing=await db.from('player_profiles').select('user_id,nickname,avatar,avatar_url,age,city,education,occupation,created_at').eq('user_id',user.id).maybeSingle();if(existing.error)throw existing.error;if(!existing.data)throw error;profile=existing.data}else profile=data;
 nicknameStep=false;renderAccount();say('Profil je připraven. Jdeme na to!');await start();
}
async function createProfile(){if(profileCreatePromise)return profileCreatePromise;const button=$('create-profile');if(button)button.disabled=true;
 profileCreatePromise=(async()=>{try{await createProfileInner()}catch(e){say(friendlyError(e));$('competition-register-status').textContent=friendlyError(e)}finally{if(button)button.disabled=false;profileCreatePromise=null}})();return profileCreatePromise;
}
async function loadHistory(){
 if(!profile)return;
 const el=$('my-history');el.innerHTML='<p class="hint">Načítám historii…</p>';
 const {data,error}=await db.from('quiz_sessions').select('id,created_at,completed_at,total_points,correct_count').eq('player_id',user.id).eq('is_duel',false).not('completed_at','is',null).order('completed_at',{ascending:false}).limit(50);
 if(error){el.textContent=friendlyError(error);return}
 const rows=data||[];
 const [{data:pub,error:pubError},{data:answers,error:answersError},{data:closedPlaces,error:placesError},{data:duels,error:duelsError}]=await Promise.all([
  db.rpc('pubkviz_public_profile_by_nickname',{p_nickname:profile.nickname}),
  db.rpc('pubkviz_player_answer_stats'),
  db.rpc('pubkviz_player_closed_best_places'),
  db.rpc('pubkviz_duel_list')
 ]);
 if(pubError)throw pubError;
 if(answersError)throw answersError;
 if(placesError)throw placesError;
 if(duelsError)throw duelsError;
 const completedDuels=(Array.isArray(duels)?duels:[]).filter(d=>d.status==='completed'&&d.my_score!=null&&d.opponent_score!=null);
 const duelWins=completedDuels.filter(d=>Number(d.my_score)>Number(d.opponent_score)).length;
 const duelLosses=completedDuels.filter(d=>Number(d.my_score)<Number(d.opponent_score)).length;
 const duelWinRate=completedDuels.length?Math.round(duelWins/completedDuels.length*100):0;
 const totalQuestions=Number(answers?.total_questions||0);
 const correctQuestions=Number(answers?.correct_questions||0);
 const wrongQuestions=Number(answers?.wrong_questions||0);
 const successRate=Number(answers?.success_rate||0);
 const placeLabel=value=>value?Number(value)+'.':'—';
 $('profile-stats').innerHTML=
  '<div><b>'+totalQuestions.toLocaleString('cs-CZ')+'</b><small>otázek celkem</small></div>'+
  '<div><b>'+correctQuestions.toLocaleString('cs-CZ')+'</b><small>správně</small></div>'+
  '<div><b>'+wrongQuestions.toLocaleString('cs-CZ')+'</b><small>špatně</small></div>'+
  '<div><b>'+successRate.toLocaleString('cs-CZ')+' %</b><small>úspěšnost</small></div>'+
  '<div><b>'+Number(pub?.games_played||0).toLocaleString('cs-CZ')+'</b><small>odehraných kvízů</small></div>'+
  '<div><b>'+Number(pub?.best_score||0).toLocaleString('cs-CZ')+'</b><small>nejvíce bodů v kvízu</small></div>'+
  '<div><b>'+placeLabel(closedPlaces?.day)+'</b><small>nejlepší umístění · den</small></div>'+
  '<div><b>'+placeLabel(closedPlaces?.week)+'</b><small>nejlepší umístění · týden</small></div>'+
  '<div><b>'+placeLabel(closedPlaces?.month)+'</b><small>nejlepší umístění · měsíc</small></div>'+
  '<div><b>'+placeLabel(closedPlaces?.year)+'</b><small>nejlepší umístění · rok</small></div>'+
  '<div><b>'+duelWins.toLocaleString('cs-CZ')+'</b><small>vyhrané duely</small></div>'+
  '<div><b>'+duelLosses.toLocaleString('cs-CZ')+'</b><small>prohrané duely</small></div>'+
  '<div><b>'+duelWinRate.toLocaleString('cs-CZ')+' %</b><small>úspěšnost duelů</small></div>';
 if(!rows.length){el.innerHTML='<p class="hint">Zatím nemáš dokončený žádný kvíz.</p>';return}
 el.innerHTML=rows.map((r,i)=>'<button class="history-row" data-id="'+r.id+'"><span><b>'+new Date(r.completed_at).toLocaleDateString('cs-CZ')+'</b><small>'+new Date(r.completed_at).toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit'})+' · '+r.correct_count+'/20 správně</small></span><strong>'+Number(r.total_points).toLocaleString('cs-CZ')+' b.</strong></button>').join('');
 el.querySelectorAll('.history-row').forEach(b=>b.addEventListener('click',()=>showPastResult(b.dataset.id)));
}
async function showPastResult(id){
 const el=$('my-history');el.insertAdjacentHTML('afterbegin','<p class="hint" id="past-loading">Načítám detail výsledku…</p>');
 try{
  const {data,error}=await db.rpc('pubkviz_history_detail',{p_session_id:id});if(error)throw error;
  const rows=data.questions||[];
  const detail=document.createElement('div');detail.className='past-detail';
  detail.innerHTML='<button class="secondary" id="close-past">Zavřít detail</button><h3>Výsledek: '+Number(data.score).toLocaleString('cs-CZ')+' bodů</h3>'+rows.map(r=>{const unanswered=r.chosen_index==null||Number(r.chosen_index)<0;const state=r.correct?'good':unanswered?'missed':'bad';const label=r.correct?'✓ SPRÁVNĚ':unanswered?'⌛ NESTIHL JSI ODPOVĚDĚT':'✕ ŠPATNĚ';return '<article class="review-item '+state+'"><div class="review-item-head"><span>OTÁZKA '+r.position+' · '+esc(r.category)+'</span><b>'+label+'</b></div><h4>'+esc(r.question)+'</h4><p class="review-line"><small>Tvoje odpověď:</small> '+(unanswered?'<em>Nestihl jsi odpovědět</em>':esc(r.options[Number(r.chosen_index)]))+'</p>'+(r.correct?'':'<p class="review-line correct-line"><small>Správná odpověď:</small> <strong>'+esc(r.options[r.correct_index])+'</strong></p>')+'<p class="review-points">'+r.points+' b.</p>'+(r.explanation?'<p class="explanation">'+esc(r.explanation)+'</p>':'')+'</article>'}).join('');
  $('past-loading')?.remove();el.prepend(detail);detail.querySelector('#close-past').onclick=()=>detail.remove();
 }catch(e){$('past-loading')?.remove();say(friendlyError(e))}
}
async function linkRecoveryEmail(){
 const email=$('recovery-email').value.trim().toLowerCase();
 const password=$('account-password').value;
 const confirm=$('account-password-confirm').value;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){$('recovery-status').textContent='Zadej platný e-mail.';return}
 if(password.length<8){$('recovery-status').textContent='Heslo musí mít alespoň 8 znaků.';return}
 if(password!==confirm){$('recovery-status').textContent='Hesla se neshodují.';return}
 $('link-email').disabled=true;
 try{
  const {data,error}=await db.auth.updateUser({email,password},{emailRedirectTo:authRedirectUrl()});
  if(error)throw error;
  if(data?.user)user=data.user;
  renderAuthStatus();
  $('recovery-status').textContent='Registrace proběhla. Pokud je vyžadováno potvrzení, přijde ti e-mail. Zkontroluj také spam.';
 }catch(e){$('recovery-status').textContent=friendlyError(e)}
 finally{$('link-email').disabled=false}
}
async function restoreAccount(){
 const email=$('restore-email')?.value.trim().toLowerCase()||'';
 const password=$('restore-password')?.value||'';
 const status=$('restore-status'),button=$('restore-account');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){if(status)status.textContent='Zadej platný e-mail.';return}
 if(!password){if(status)status.textContent='Zadej heslo.';return}
 if(!db){if(status)status.textContent='Databáze není dostupná. Obnov stránku a zkus to znovu.';return}
 nicknameStep=false;$('profile-create')?.classList.add('hidden');
 if(button){button.disabled=true;button.textContent='Přihlašuji…'}
 if(status){status.textContent='Ověřuji e-mail a heslo…';status.classList.remove('auth-feedback-error');status.classList.add('auth-feedback-pending')}
 try{
  const {data,error}=await db.auth.signInWithPassword({email,password});
  if(error)throw error;
  user=data.user;try{localStorage.removeItem('pubkviz_pending_signup')}catch{}
  await loadProfile();
  $('restore-box')?.classList.add('hidden');$('profile-create')?.classList.add('hidden');nicknameStep=false;registrationOpen=false;
  if(status){status.textContent='Přihlášení proběhlo úspěšně.';status.classList.remove('auth-feedback-error','auth-feedback-pending')}
  if(playMode==='competition'&&profile&&user?.email&&!user?.is_anonymous&&user?.email_confirmed_at){
   closeAuthModal();say('Přihlášení proběhlo. Spouštím soutěžní kvíz…');await start();
  }else{
   showAuthNotice('Vítej zpět! Jsi úspěšně přihlášený.','success');
  }
 }catch(e){const message=friendlyError(e);if(status){status.textContent='';status.classList.remove('auth-feedback-error','auth-feedback-pending')}showAuthNotice(message,'error')}
 finally{if(button){button.disabled=false;button.textContent='Přihlásit se'}}
}
async function requestPasswordReset(){
 const email=$('restore-email').value.trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){$('restore-status').textContent='Nejdřív zadej e-mail.';return}
 $('forgot-password').disabled=true;
 try{
  const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:authRedirectUrl()});if(error)throw error;
  $('restore-status').textContent='Pokud je e-mail registrovaný, poslali jsme odkaz pro obnovu hesla.';
 }catch(e){$('restore-status').textContent=friendlyError(e)}
 finally{$('forgot-password').disabled=false}
}
async function saveNewPassword(){
 const password=$('new-password').value;
 if(password.length<8){$('restore-status').textContent='Heslo musí mít alespoň 8 znaků.';return}
 $('save-new-password').disabled=true;
 try{
  const {error}=await db.auth.updateUser({password});if(error)throw error;
  $('password-recovery').classList.add('hidden');$('restore-status').textContent='Heslo bylo změněno. Nyní se můžeš přihlásit novým heslem.';
 }catch(e){$('restore-status').textContent=friendlyError(e)}
 finally{$('save-new-password').disabled=false}
}
async function signOutAccount(){
 if(!window.confirm('Opravdu se chceš odhlásit? Tvůj profil a výsledky zůstanou uložené a můžeš se kdykoliv vrátit e-mailem.'))return;
 const button=$('sign-out');if(button)button.disabled=true;
 try{
  try{localStorage.removeItem(TOKEN_KEY)}catch{}
  const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;
  user=null;profile=null;token=null;favoritePlayerIds=new Set();favoritesOnly=false;
  await ensureAuth();await loadProfile();
  $('restore-box')?.classList.add('hidden');
  $('recovery-status').textContent='Byl/a jsi odhlášen/a. Tvůj původní účet a výsledky zůstávají bezpečně uložené.';
  say('Odhlášení proběhlo. Nyní hraješ jako nový host.');
 }catch(e){$('recovery-status').textContent=friendlyError(e)}
 finally{if(button)button.disabled=false}
}
function showAccountSwitch(){
 registrationOpen=false;
 $('registration-box')?.classList.add('hidden');
 openAuthModal('login');
 $('restore-email')?.focus({preventScroll:true});
}
let boardSort='points';
let favoritesOnly=false;
let activePrivateTag='';
let favoritePlayerIds=new Set();
const canUseFavorites=()=>!!(user?.email&&!user?.is_anonymous&&user?.email_confirmed_at);
async function loadFavoriteIds(){if(!canUseFavorites()){favoritePlayerIds=new Set();return}const {data,error}=await db.from('player_favorites').select('player_id').eq('owner_id',user.id);if(error)throw error;favoritePlayerIds=new Set((data||[]).map(x=>x.player_id))}
async function loadProfileFriends(){
 const list=$('profile-friends-list');if(!list)return;
 if(!canUseFavorites()){list.innerHTML='<p class="hint">Přidávání přátel je dostupné po přihlášení k registrovanému účtu s potvrzeným e-mailem.</p>';return}
 list.innerHTML='<p class="hint">Načítám oblíbené hráče…</p>';
 try{
  await loadFavoriteIds();
  const {data,error}=await db.rpc('pubkviz_duel_favorite_players');if(error)throw error;
  if(!data?.length){list.innerHTML='<p class="hint">Zatím nemáš žádné přátele. Vyhledej hráče výše a přidej si ho do oblíbených.</p>';return}
  list.innerHTML=data.map(p=>'<div class="duel-favorite-player">'+avatarMarkup(p.avatar_url,p.avatar||'🍺','avatar-photo')+'<button type="button" class="player-link" data-player-search="'+esc(p.nickname)+'">'+esc(p.nickname)+'</button><button type="button" class="favorite-toggle is-favorite" data-favorite-toggle="'+esc(p.user_id)+'" aria-pressed="true">★ Odebrat</button></div>').join('');
 }catch(e){list.innerHTML='<p class="hint">Oblíbené hráče se nepodařilo načíst: '+esc(friendlyError(e))+'</p>'}
}
async function searchProfileFriends(){
 const input=$('profile-friend-search-input'),box=$('profile-friend-search-results');if(!input||!box)return;
 const q=input.value.trim();if(q.length<2){box.innerHTML='<p class="hint">Zadej alespoň 2 znaky přezdívky.</p>';return}
 box.innerHTML='<p class="hint">Hledám hráče…</p>';
 try{
  const {data,error}=await db.rpc('pubkviz_search_players',{p_query:q});if(error)throw error;
  const rows=(data||[]).filter(p=>p.user_id!==user?.id);
  if(!rows.length){box.innerHTML='<p class="hint">Žádný hráč s touto přezdívkou nebyl nalezen.</p>';return}
  box.innerHTML=rows.map(p=>'<div class="duel-favorite-player">'+avatarMarkup(p.avatar_url,p.avatar||'🍺','avatar-photo')+'<button type="button" class="player-link" data-player-search="'+esc(p.nickname)+'">'+esc(p.nickname)+'</button><button type="button" class="favorite-toggle '+(favoritePlayerIds.has(p.user_id)?'is-favorite':'')+'" data-favorite-toggle="'+esc(p.user_id)+'" aria-pressed="'+String(favoritePlayerIds.has(p.user_id))+'">'+(favoritePlayerIds.has(p.user_id)?'★ Odebrat':'☆ Přidat')+'</button></div>').join('');
 }catch(e){box.innerHTML='<p class="hint">Vyhledávání se nepodařilo: '+esc(friendlyError(e))+'</p>'}
}
async function loadDuelFavorites(){
 const box=$('duel-favorites-list');if(!box)return;
 if(!canUseFavorites()){box.innerHTML='<p class="hint">Oblíbení jsou dostupní po přihlášení k ověřenému účtu.</p>';return}
 box.innerHTML='<p class="hint">Načítám oblíbené hráče…</p>';
 try{
  await loadFavoriteIds();
  if(!favoritePlayerIds.size){box.innerHTML='<p class="hint">Zatím nemáš žádné oblíbené hráče. Přidej je hvězdičkou na veřejném profilu.</p>';return}
  const ids=[...favoritePlayerIds].filter(id=>id!==user.id);
  if(!ids.length){box.innerHTML='<p class="hint">Zatím nemáš žádné oblíbené soupeře.</p>';return}
  const {data,error}=await db.rpc('pubkviz_duel_favorite_players');
  if(error)throw error;
  if(!data?.length){box.innerHTML='<p class="hint">Oblíbené hráče se nepodařilo najít.</p>';return}
  box.innerHTML=data.map(p=>'<button type="button" class="duel-favorite-player" data-duel-favorite="'+esc(p.user_id)+'" data-nickname="'+esc(p.nickname)+'">'+avatarMarkup(p.avatar_url,p.avatar||'🍺','avatar-photo')+'<span>'+esc(p.nickname)+'</span><b>Vybrat</b></button>').join('');
 }catch(e){box.innerHTML='<p class="hint">Oblíbené se nepodařilo načíst: '+esc(friendlyError(e))+'</p>'}
}
async function sendFavoriteDuel(nickname,button){
 if(!canUseFavorites()){showAuthNotice('Pro vyzvání k duelu se přihlas k ověřenému účtu.','info');openAuthModal('login');return}
 button.disabled=true;const original=button.textContent;button.textContent='Kontroluji výzvy…';
 try{
  if(await hasPendingOutgoingDuel(nickname)){button.disabled=false;button.textContent=original;showAuthNotice('Tomuto hráči už máš odeslanou výzvu. Otevři Moje duely a spusť svůj pokus.','info');return}
  button.textContent='Odesílám výzvu…';
  const {data,error}=await db.rpc('pubkviz_duel_create',{p_nickname:nickname,p_rematch_of:null});if(error)throw error;
  $('duel-favorite-confirm')?.classList.add('hidden');
  const input=$('duel-opponent');if(input)input.value='';
  await refreshDuels(true);
  await launchDuelSession(data.session_token,data.duel_id);
 }catch(e){button.disabled=false;button.textContent=original;const message=friendlyError(e);const duplicate=/Tomuto hráči už čeká tvoje výzva/i.test(message);showAuthNotice(message,duplicate?'info':'error')}
}
async function toggleFavorite(playerId,button){if(!canUseFavorites()){showAuthNotice('Pro ukládání oblíbených hráčů se přihlas k registrovanému účtu s potvrzeným e-mailem.','info');return}if(!playerId||playerId===user.id)return;button.disabled=true;try{if(favoritePlayerIds.has(playerId)){const {error}=await db.from('player_favorites').delete().eq('owner_id',user.id).eq('player_id',playerId);if(error)throw error;favoritePlayerIds.delete(playerId)}else{const {error}=await db.from('player_favorites').insert({owner_id:user.id,player_id:playerId});if(error)throw error;favoritePlayerIds.add(playerId)}button.classList.toggle('is-favorite',favoritePlayerIds.has(playerId));button.setAttribute('aria-pressed',String(favoritePlayerIds.has(playerId)));button.textContent=favoritePlayerIds.has(playerId)?'★ V oblíbených':'☆ Přidat do oblíbených';const active=document.querySelector('[data-favorite-toggle="'+playerId+'"]');if(active&&active!==button){active.classList.toggle('is-favorite',favoritePlayerIds.has(playerId));active.setAttribute('aria-pressed',String(favoritePlayerIds.has(playerId)));active.textContent=favoritePlayerIds.has(playerId)?'★ V oblíbených':'☆ Přidat do oblíbených'}if(favoritesOnly)await board(document.querySelector('.hall-tab.active')?.dataset.board||'day',boardSort);if($('profile-friends-list'))await loadProfileFriends();if($('profile-friend-search-results')?.innerHTML)await searchProfileFriends()}catch(e){showAuthNotice(friendlyError(e))}finally{button.disabled=false}}
async function board(period='day',sort=boardSort){
 const el=$('leaderboard');if(!el)return;
 boardSort=sort;
 const labels={day:['Denní žebříček','Dnes'],week:['Týdenní žebříček','Pondělí až neděle'],month:['Měsíční žebříček','Tento měsíc'],year:['Roční žebříček','Tento rok']};
 const [heading,sub]=labels[period]||labels.day;
 if($('board-title'))$('board-title').textContent=heading;
 if($('board-subtitle'))$('board-subtitle').textContent=sub;
 if(activePrivateTag){if($('board-title'))$('board-title').textContent='Parta #'+activePrivateTag;if($('board-subtitle'))$('board-subtitle').textContent='Společný hashtag'}
 document.querySelectorAll('.board-sort-btn').forEach(b=>b.classList.toggle('active',b.dataset.sort===sort));
 const duelRatioHelp=$('duel-ratio-help');if(duelRatioHelp)duelRatioHelp.hidden=sort!=='duel_ratio';
 el.className='empty';el.textContent='Načítám žebříček…';
 try{
  if(!db)throw new Error('Databáze není dostupná. Obnov stránku a zkus to znovu.');
  const {data,error}=activePrivateTag?await db.rpc('pubkviz_leaderboard_tag',{p_tag:activePrivateTag,p_period:period,p_sort:sort}):await db.rpc('pubkviz_leaderboard_period',{p_period:period,p_sort:sort});
  if(error)throw error;
  if(!Array.isArray(data))throw new Error('Server vrátil neplatná data žebříčku.');
  let rows=data;
  if(favoritesOnly){await loadFavoriteIds();rows=rows.filter(p=>favoritePlayerIds.has(p.user_id)||p.user_id===user?.id)}
  $('favorites-filter')?.classList.toggle('active',favoritesOnly);
  $('favorites-filter')?.setAttribute('aria-pressed',String(favoritesOnly));
  const score=p=>sort==='quizzes'?Number(p.quizzes_played).toLocaleString('cs-CZ')+' kvízů':sort==='average'?Number(p.average_points).toLocaleString('cs-CZ',{maximumFractionDigits:1})+' b./kvíz':sort==='duel_ratio'?(Number(p.duel_ratio||0)>=999999999?'∞ K/D':Number(p.duel_ratio||0).toLocaleString('cs-CZ',{maximumFractionDigits:2})+' K/D'):Number(p.total_points).toLocaleString('cs-CZ')+' b.';
  const podium=$('hall')?.querySelector('.podium');
  if(podium){
   const order=[1,0,2],slots=podium.querySelectorAll('.podium-place');
   order.forEach((idx,i)=>{
    const p=rows[idx],slot=slots[i];if(!slot)return;
    const medal=idx===0?'👑':idx===1?'🥈':'🥉';
    slot.innerHTML='<div class="podium-medal">'+medal+'</div>'+(p?'<span class="podium-avatar">'+avatarMarkup(p.avatar_url,'🍺','avatar-photo')+'</span>':'')+'<strong>'+(idx+1)+'.</strong><span>'+(p?'<button type="button" class="player-link" data-player="'+esc(p.nickname)+'">'+esc(p.nickname)+'</button>':'Čeká na hráče')+'</span>'+(p?'<b class="podium-score">'+score(p)+'</b>':'');
   });
  }
  podium?.querySelectorAll('.player-link').forEach(b=>b.addEventListener('click',()=>openPublicProfile(b.dataset.player)));
  if(!rows.length){el.className='empty';el.textContent=activePrivateTag?'Tento hashtag zatím nemá žádné hráče s výsledkem v tomto období.':favoritesOnly?'V tomto období zatím žádný z tvých oblíbených hráčů nemá výsledek. Označ hráče hvězdičkou v jejich profilu.':'V tomto období zatím nikdo nedokončil kvíz. Buď první!';return}
  el.className='leaderboard';
  el.innerHTML=rows.map(p=>'<p><span class="leaderboard-player">'+avatarMarkup(p.avatar_url,'🍺','avatar-photo')+'<b>'+Number(p.place)+'. <button type="button" class="player-link" data-player="'+esc(p.nickname)+'">'+esc(p.nickname)+'</button></b></span><strong>'+score(p)+'</strong><small>'+Number(p.quizzes_played)+' dokončených kvízů · průměr '+Number(p.average_points).toLocaleString('cs-CZ',{maximumFractionDigits:1})+' b./kvíz</small></p>').join('');
  el.querySelectorAll('.player-link').forEach(b=>b.addEventListener('click',()=>openPublicProfile(b.dataset.player)));
 }catch(e){
  el.className='empty';
  el.textContent='Žebříček se nepodařilo načíst: '+friendlyError(e);
 }
}

let selectedProfileAvatar='🍺';
let privateTags=[];

async function loadPrivateTags(){
 if(!user||!profile){privateTags=[];return}
 const {data,error}=await db.from('player_private_tags').select('tag').eq('user_id',user.id).order('tag');
 if(error)throw error;
 privateTags=(data||[]).map(x=>x.tag);
 const input=$('profile-private-tags');if(input)input.value=privateTags.map(tag=>'#'+tag).join(', ');
}
function normalizePrivateTags(value){
 const items=String(value||'').split(/[,;\n]+/).map(x=>x.trim().toLowerCase()).filter(Boolean);
 const unique=[...new Set(items)];
 if(unique.length>10)throw new Error('Můžeš mít maximálně 10 hashtagů.');
 for(const tag of unique){if(!tag.startsWith('#'))throw new Error('Každý hashtag musí začínat znakem #, například #moneta.');const name=tag.slice(1);if(!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(name))throw new Error('Hashtag "'+tag+'" musí mít 2–32 znaků za znakem #: písmena bez diakritiky, čísla, _ nebo -.');}
 return unique.map(tag=>tag.slice(1));
}
async function savePrivateTags(tags){
 const {error:deleteError}=await db.from('player_private_tags').delete().eq('user_id',user.id);
 if(deleteError)throw deleteError;
 if(tags.length){const {error}=await db.from('player_private_tags').insert(tags.map(tag=>({user_id:user.id,tag})));if(error)throw error}
 privateTags=tags;
}
function showPrivateTagsHelp(){
 let modal=$('private-tags-help-modal');
 if(!modal){
  modal=document.createElement('div');modal.id='private-tags-help-modal';modal.className='public-player-modal';
  modal.innerHTML='<div class="public-player-card private-tags-help-card" role="dialog" aria-modal="true" aria-labelledby="private-tags-help-title"><button type="button" class="public-player-close" aria-label="Zavřít">×</button><h3 id="private-tags-help-title">Jak fungují soukromé hashtagy?</h3><p>Vymyslete si s rodinou, kamarády nebo kolegy společný hashtag a každý si ho přidejte do svého profilu.</p><ol><li>Do profilu zadej stejný hashtag jako ostatní a vždy před něj napiš <b>#</b>, například <b>#rodina2027</b>. Pokud zadáváš více hashtagů, každý musí začínat znakem #.</li><li>Ostatní členové party udělají totéž.</li><li>V Síni slávy vyhledej přesně stejný hashtag.</li><li>Zobrazí se žebříček hráčů, kteří ho mají uložený.</li></ol><p><b>Hashtagy jsou soukromé:</b> na veřejném profilu nejsou vidět. Kdo ale zná přesný hashtag, může podle něj vyhledat členy party.</p><button type="button" class="primary" id="private-tags-help-ok">Rozumím</button></div>';
  document.body.append(modal);
  modal.addEventListener('click',e=>{if(e.target===modal)modal.classList.add('hidden')});
  modal.querySelector('.public-player-close').onclick=()=>modal.classList.add('hidden');
  modal.querySelector('#private-tags-help-ok').onclick=()=>modal.classList.add('hidden');
 }
 modal.classList.remove('hidden');
}
async function savePublicProfile(){
 if(!profile||!user)return;
 const ageRaw=$('profile-age').value.trim(),age=ageRaw?Number(ageRaw):null;
 if(age!==null&&(!Number.isInteger(age)||age<13||age>120)){$('profile-save-status').textContent='Věk musí být 13 až 120, nebo prázdný.';return}
 const payload={avatar:selectedProfileAvatar,age,city:$('profile-city').value.trim()||null,education:$('profile-education').value.trim()||null,occupation:$('profile-occupation').value.trim()||null};
 let tags;try{tags=normalizePrivateTags($('profile-private-tags').value)}catch(e){$('profile-save-status').textContent=e.message;return}
 const button=$('save-public-profile');button.disabled=true;$('profile-save-status').textContent='Ukládám…';
 try{
  const {data,error}=await db.from('player_profiles').update(payload).eq('user_id',user.id).select('user_id,nickname,avatar,avatar_url,age,city,education,occupation,created_at').single();
  if(error)throw error;profile=data;await savePrivateTags(tags);$('profile-avatar').innerHTML=avatarMarkup(profile.avatar_url,profile.avatar,'avatar-photo');$('profile-save-status').textContent='Profil a soukromé hashtagy uloženy.';
  await loadHistory();
  const editor=document.querySelector('.profile-editor');if(editor)editor.open=false;
  $('profile-home')?.scrollIntoView({behavior:'smooth',block:'start'});
 }catch(e){$('profile-save-status').textContent=friendlyError(e)}
 finally{button.disabled=false}
}
async function openPublicProfile(nickname){
 let overlay=$('public-player-modal');
 if(!overlay){overlay=document.createElement('div');overlay.id='public-player-modal';overlay.className='public-player-modal hidden';overlay.innerHTML='<div class="public-player-card" role="dialog" aria-modal="true" aria-label="Veřejný profil"><button type="button" class="public-player-close" aria-label="Zavřít">×</button><div id="public-player-content"></div></div>';document.body.append(overlay);overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.classList.add('hidden')});overlay.querySelector('.public-player-close').onclick=()=>overlay.classList.add('hidden')}
 overlay.classList.remove('hidden');$('public-player-content').innerHTML='<p class="hint">Načítám veřejný profil…</p>';
 try{
  if(canUseFavorites())await loadFavoriteIds();
  const {data,error}=await db.rpc('pubkviz_public_profile_by_nickname',{p_nickname:nickname});if(error)throw error;
  if(!data){$('public-player-content').textContent='Profil nebyl nalezen.';return}
  const fields=[['Věk',data.age],['Město',data.city],['Vzdělání',data.education],['Povolání',data.occupation]].filter(x=>x[1]!==null&&x[1]!==undefined&&String(x[1]).trim()!=='');
  const games=data.games||[];
  const favoriteButton=canUseFavorites()&&data.user_id!==user.id?'<button type="button" class="favorite-toggle '+(favoritePlayerIds.has(data.user_id)?'is-favorite':'')+'" data-favorite-toggle="'+esc(data.user_id)+'" aria-pressed="'+String(favoritePlayerIds.has(data.user_id))+'">'+(favoritePlayerIds.has(data.user_id)?'★ V oblíbených':'☆ Přidat do oblíbených')+'</button>':'';
  const duelButton=canUseFavorites()&&data.user_id!==user.id?'<button type="button" class="public-duel-challenge" id="public-duel-challenge">⚔️ Vyzvat na duel</button>':'';
  $('public-player-content').innerHTML='<div class="public-player-head"><span class="public-player-avatar">'+avatarMarkup(data.avatar_url,data.avatar,'avatar-photo')+'</span><div class="public-player-identity"><div class="public-player-name-row"><h2>'+esc(data.nickname)+'</h2>'+favoriteButton+duelButton+'</div><small>Veřejný hráčský profil</small></div></div>'+(fields.length?'<div class="public-player-fields">'+fields.map(x=>'<span><small>'+x[0]+'</small><b>'+esc(x[1])+'</b></span>').join('')+'</div>':'<p class="hint">Hráč zatím nevyplnil žádné další údaje.</p>')+'<div class="profile-stats"><div><b>'+Number(data.games_played||0)+'</b><small>odehraných kvízů</small></div><div><b>'+Number(data.best_score||0).toLocaleString('cs-CZ')+'</b><small>nejvíce bodů v kvízu</small></div>'+[['day','den'],['week','týden'],['month','měsíc']].map(([key,label])=>'<div><b>'+(data[key+'_place']?Number(data[key+'_place'])+'. z '+Number(data[key+'_players']||0)+' hráčů':'—')+'</b><small>nejlepší umístění · '+label+'</small></div>').join('')+'</div><h3>Odehrané hry</h3><div class="public-games">'+(games.length?games.map(g=>'<div class="public-game-row"><span><b>'+new Date(g.completed_at).toLocaleDateString('cs-CZ')+' · '+(new Date(g.created_at||g.completed_at).getHours()<12?'Dopolední kvíz':'Odpolední kvíz')+'</b><small>'+g.correct_count+'/20 správně</small></span><strong>'+Number(g.total_points).toLocaleString('cs-CZ')+' b.</strong></div>').join(''):'<p class="hint">Zatím žádné dokončené hry.</p>')+'</div>';
  $('public-duel-challenge')?.addEventListener('click',async ev=>{
   const button=ev.currentTarget;
   if(!canUseFavorites()){showAuthNotice('Pro vyzvání k duelu se přihlas k ověřenému účtu.','info');openAuthModal('login');return}
   if(!window.confirm('Odeslat hráči '+data.nickname+' výzvu k duelu?'))return;
   if(button.disabled)return;
   button.disabled=true;button.textContent='Kontroluji výzvy…';
   try{
    if(await hasPendingOutgoingDuel(data.nickname)){button.disabled=false;button.textContent='⚔️ Vyzvat na duel';showAuthNotice('Tomuto hráči už máš odeslanou výzvu. Otevři Moje duely a spusť svůj pokus.','info');return}
    button.textContent='Odesílám výzvu…';
    const {data:duel,error:duelError}=await db.rpc('pubkviz_duel_create',{p_nickname:data.nickname,p_rematch_of:null});
    if(duelError)throw duelError;
    if(!duel?.session_token||!duel?.duel_id)throw new Error('Výzva byla vytvořena, ale server nepředal přístup ke hře. Otevři Duely a zkus svůj pokus spustit odtud.');
    overlay.classList.add('hidden');
    await launchDuelSession(duel.session_token,duel.duel_id);
    refreshDuels(true).catch(()=>{});
   }catch(err){
    button.disabled=false;button.textContent='⚔️ Vyzvat na duel';
    showAuthNotice(friendlyError(err),'error');
   }
  });
 }catch(e){$('public-player-content').textContent=friendlyError(e)}
}

async function searchHallPlayers(query){
 const box=$('player-search-results');if(!box)return;
 const q=String(query||'').trim();
 if(q.length<2){box.innerHTML='';return}
 box.innerHTML='<div class="player-search-message">Hledám hráče…</div>';
 try{
  const {data,error}=await db.rpc('pubkviz_search_players',{p_query:q});
  if(error)throw error;
  if(!Array.isArray(data)||!data.length){box.innerHTML='<div class="player-search-message">Žádný hráč s touto přezdívkou nebyl nalezen.</div>';return}
  box.innerHTML=data.map(p=>'<button type="button" class="player-search-result" data-player-search="'+esc(p.nickname)+'">'+avatarMarkup(p.avatar_url,p.avatar||'🍺','avatar-photo')+'<span>'+esc(p.nickname)+'</span></button>').join('');
  box.querySelectorAll('[data-player-search]').forEach(button=>button.addEventListener('click',()=>openPublicProfile(button.dataset.playerSearch)));
 }catch(e){box.innerHTML='<div class="player-search-message">Vyhledávání se nepodařilo: '+esc(friendlyError(e))+'</div>'}
}

let duelLaunchPromise=null;
async function launchDuelSession(sessionToken,duelId){
 if(duelLaunchPromise)return duelLaunchPromise;
 if(!sessionToken||!duelId){showAuthNotice('Server nepředal platnou herní relaci duelu. Obnov seznam duelů a zkus duel spustit znovu.','error');return}
 duelLaunchPromise=(async()=>{
  starting=true;activeDuelId=duelId;token=sessionToken;score=0;correct=0;locked=false;
  try{
   try{localStorage.setItem(TOKEN_KEY,token);localStorage.setItem('pubkviz_active_duel_v1',duelId);localStorage.setItem('pubkviz_duel_token_'+duelId,sessionToken)}catch(storageError){}
   ensureGame();
   const game=$('game');if(!game)throw new Error('Herní obrazovku se nepodařilo připravit.');
   $('home')?.classList.add('hidden');game.classList.remove('hidden');document.body.classList.add('quiz-active');
   say('Duel připraven. Hodně štěstí!');
   await showPreGameCountdown();
   await loadQuestion();
  }catch(e){
   stopClock();const message=friendlyError(e);
   const game=$('game');if(game){game.classList.remove('hidden');game.innerHTML='<h2>Duel se nepodařilo spustit</h2><p class="hint">'+esc(message)+'</p><button type="button" class="primary" id="duel-retry">Zkusit znovu</button><button type="button" class="secondary" id="duel-home">Zpět na duely</button>';$('duel-retry').onclick=()=>launchDuelSession(sessionToken,duelId);$('duel-home').onclick=()=>endToHome('Duel zůstal uložený. Můžeš ho spustit znovu ze seznamu duelů.')}
   say(message);
  }finally{starting=false;duelLaunchPromise=null}
 })();
 return duelLaunchPromise;
}
async function hasPendingOutgoingDuel(nickname){
 try{
  const {data,error}=await db.rpc('pubkviz_duel_list');
  if(error)throw error;
  const target=String(nickname||'').trim().toLocaleLowerCase('cs');
  return Array.isArray(data)&&data.some(d=>d.status==='pending'&&!d.incoming&&String(d.opponent_nickname||'').trim().toLocaleLowerCase('cs')===target);
 }catch(e){return false}
}
async function createDuel(rematchId=null){
 const input=$('duel-opponent'),status=$('duel-create-status'),button=$('duel-challenge');
 const nickname=String(input?.value||'').trim();
 if(nickname.length<2){status.textContent='Zadej přezdívku soupeře.';return}
 if(!user?.email||user.is_anonymous||!user.email_confirmed_at||!profile){status.textContent='Duel je dostupný po přihlášení k ověřenému účtu.';openAuthModal('login');return}
 button.disabled=true;status.textContent='Kontroluji čekající výzvy…';
 try{
  if(!rematchId&&await hasPendingOutgoingDuel(nickname)){status.textContent='Tomuto hráči už máš odeslanou výzvu. Otevři Moje duely a klikni na „Spustit svůj pokus“. ';return}
  status.textContent='Odesílám výzvu a připravuji společný kvíz…';
  const {data,error}=await db.rpc('pubkviz_duel_create',{p_nickname:nickname,p_rematch_of:rematchId});
  if(error)throw error;
  status.textContent='Výzva odeslána. Začíná tvůj pokus!';
  await refreshDuels();await launchDuelSession(data.session_token,data.duel_id);
 }catch(e){
  const duplicate=rematchId&&(e?.code==='23505'||/pubkviz_duels_one_active_rematch_per_duel|duplicate key/i.test(String(e?.message||'')));
  status.textContent=duplicate?'Odveta už byla odeslána. Druhá výzva se nevytvořila.':friendlyError(e);
  if(duplicate)await refreshDuels(true);
 }
 finally{button.disabled=false}
}
let activeDuelChatId=null;
function closeDuelChat(){
 activeDuelChatId=null;
 document.getElementById('duel-chat-overlay')?.remove();
}
async function loadDuelChat(duelId){
 const list=document.getElementById('duel-chat-messages');
 if(!list||activeDuelChatId!==duelId)return;
 list.innerHTML='<p class="duel-chat-empty">Načítám konverzaci…</p>';
 try{
  const {data,error}=await db.rpc('pubkviz_duel_comments_list',{p_duel_id:duelId});
  if(error)throw error;
  if(activeDuelChatId!==duelId)return;
  if(!Array.isArray(data)||!data.length){list.innerHTML='<p class="duel-chat-empty">Zatím tu nejsou žádné komentáře. Začni konverzaci.</p>';return}
  try{const latest=data.reduce((max,m)=>m.created_at&&Date.parse(m.created_at)>max?Date.parse(m.created_at):max,0);if(latest)localStorage.setItem('pubkviz_duel_comments_seen_'+duelId,new Date(latest).toISOString())}catch(e){}
  list.innerHTML=data.map(m=>{
   const mine=m.author_id===user?.id;
   const when=m.created_at?new Date(m.created_at).toLocaleString('cs-CZ',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}):'';
   return '<div class="duel-chat-message '+(mine?'mine':'')+'"><div class="duel-chat-meta">'+esc(mine?'Ty':m.nickname||'Hráč')+' · '+esc(when)+'</div><div class="duel-chat-bubble">'+esc(m.message)+'</div></div>';
  }).join('');
  list.scrollTop=list.scrollHeight;
 }catch(e){if(activeDuelChatId===duelId)list.innerHTML='<p class="duel-chat-empty">'+esc(friendlyError(e))+'</p>'}
}
function openDuelChat(duelId,opponentName){
 closeDuelChat();activeDuelChatId=duelId;
 const overlay=document.createElement('section');
 overlay.id='duel-chat-overlay';overlay.className='duel-chat-overlay';overlay.style.cssText='position:fixed!important;inset:0!important;z-index:2147483000!important;display:flex!important;align-items:flex-end!important;justify-content:center!important;padding:12px 10px calc(14px + env(safe-area-inset-bottom))!important;background:rgba(3,8,18,.82)!important;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);visibility:visible!important;opacity:1!important;';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Komentáře k duelu');
 overlay.innerHTML='<div class="duel-chat-window" style="position:relative!important;display:flex!important;flex-direction:column!important;width:min(100%,560px)!important;height:min(76dvh,680px)!important;min-height:360px!important;overflow:hidden!important;border:1px solid rgba(148,163,184,.4)!important;border-radius:22px!important;background:#17263a!important;box-shadow:0 24px 80px rgba(0,0,0,.6)!important;"><header class="duel-chat-header"><div><strong>💬 Komentáře k duelu</strong><small>Ty a '+esc(opponentName)+'</small></div><button type="button" class="duel-chat-close" aria-label="Zavřít chat" title="Zavřít">×</button></header><div class="duel-chat-messages" id="duel-chat-messages"></div><form class="duel-chat-form" style="display:flex!important;flex-direction:row!important;align-items:stretch!important;gap:8px!important;width:100%!important;box-sizing:border-box!important;padding:10px 62px 10px 10px!important;"><textarea maxlength="1000" rows="2" placeholder="Napiš komentář…" aria-label="Text komentáře" required style="display:block!important;flex:1 1 0%!important;width:1px!important;min-width:0!important;max-width:none!important;height:58px!important;min-height:58px!important;box-sizing:border-box!important;resize:none!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important;padding:10px!important;font-size:16px!important;"></textarea><button type="submit" class="primary" style="display:block!important;flex:0 0 104px!important;width:104px!important;min-width:104px!important;max-width:104px!important;height:58px!important;min-height:58px!important;box-sizing:border-box!important;margin:0!important;padding:8px!important;font-size:15px!important;">Odeslat</button></form></div>';
 document.body.append(overlay);
 overlay.querySelector('.duel-chat-close').addEventListener('click',closeDuelChat);
 overlay.addEventListener('click',e=>{if(e.target===overlay)closeDuelChat()});
 const form=overlay.querySelector('.duel-chat-form'),field=form.querySelector('textarea'),send=form.querySelector('button');
 form.addEventListener('submit',async e=>{
  e.preventDefault();const message=field.value.trim();if(!message||send.disabled)return;
  send.disabled=true;
  try{
   const {error}=await db.rpc('pubkviz_duel_comment_send',{p_duel_id:duelId,p_message:message});
   if(error)throw error;
   field.value='';await loadDuelChat(duelId);
  }catch(err){showAuthNotice(friendlyError(err),'error')}
  finally{send.disabled=false;field.focus()}
 });
 loadDuelChat(duelId);
}
async function refreshDuels(force=false){
 const box=$('duel-list');if(!box||!db||!user)return;
 if(duelDetailOpen&&!force)return;
 try{
  const {data,error}=await db.rpc('pubkviz_duel_list');if(error)throw error;
  if(!Array.isArray(data)||!data.length){box.innerHTML='<p class="hint">Zatím nemáš žádné duely. Zadej přezdívku soupeře a pošli první výzvu.</p>';return}
  const pairStats=new Map();
  data.filter(d=>d.status==='completed').forEach(d=>{const key=String(d.opponent_nickname||'').trim().toLocaleLowerCase('cs');const stat=pairStats.get(key)||{wins:0,losses:0,draws:0};if(Number(d.my_score)>Number(d.opponent_score))stat.wins++;else if(Number(d.my_score)<Number(d.opponent_score))stat.losses++;else stat.draws++;pairStats.set(key,stat)});
  box.innerHTML=data.map(d=>{
   const pending=d.status==='pending',done=d.status==='completed',accepted=d.status==='accepted';
    const cancelAt=Date.parse(d.created_at)+60*60*1000,cancelReady= pending&&!d.incoming&&Number.isFinite(cancelAt)&&Date.now()>=cancelAt;
   const pair=pairStats.get(String(d.opponent_nickname||'').trim().toLocaleLowerCase('cs'))||{wins:0,losses:0,draws:0};
   const opponentName=String(d.opponent_nickname||'Neznámý soupeř').trim()||'Neznámý soupeř';
    const myName=String(profile?.nickname||'Ty').trim()||'Ty';
    const headToHead=pair.wins+pair.losses+pair.draws>0?': '+pair.wins+':'+pair.losses+(pair.draws?' · '+pair.draws+' rem.':''):'';

   const state=pending?(d.incoming?'Čeká na tvoje přijetí':(d.my_done?'Odesláno · čeká na soupeře':'Odesláno · odehraj svůj pokus')):done?'Vyhodnoceno':accepted?(d.my_done?'Tvůj pokus hotový · čeká se na soupeře':'Čeká se na tebe'):'Odmítnuto';
   const result=done?(Number(d.my_score)>Number(d.opponent_score)?'Výhra':Number(d.my_score)<Number(d.opponent_score)?'Prohra':'Remíza'):'';
   return '<article class="duel-row"><div class="duel-row-top"><div><strong>⚔️ <button type="button" class="player-link" data-player="'+esc(myName)+'">'+esc(myName)+'</button> · <button type="button" class="player-link" data-player="'+esc(opponentName)+'">'+esc(opponentName)+'</button>'+headToHead+'</strong><small>'+state+'</small></div>'+(done?'<b class="duel-result '+(Number(d.my_score)>Number(d.opponent_score)?'is-win':Number(d.my_score)<Number(d.opponent_score)?'is-loss':'is-draw')+'">'+result+' · '+Number(d.my_score)+' : '+Number(d.opponent_score)+'</b>':'')+'</div><div class="duel-row-actions">'+(pending&&d.incoming?'<button type="button" class="primary" data-duel-accept="'+d.duel_id+'">Přijmout duel</button><button type="button" class="secondary" data-duel-decline="'+d.duel_id+'">Odmítnout</button>':'')+(cancelReady?'<button type="button" class="text-button duel-cancel" data-duel-cancel="'+d.duel_id+'">Zrušit výzvu</button>':(pending&&!d.incoming?'<small class="duel-cancel-wait">Zrušení dostupné po 1 hodině bez odpovědi soupeře.</small>':''))+(((pending&&!d.incoming&&!d.my_done)||(accepted&&!d.my_done))?'<button type="button" class="primary" data-duel-resume="'+d.duel_id+'">'+(pending?'Spustit svůj pokus':'Odehrát duel')+'</button>':'')+(done?'<button type="button" class="secondary" data-duel-detail="'+d.duel_id+'">Detail výsledku</button><button type="button" class="text-button" data-duel-chat="'+d.duel_id+'" data-opponent="'+esc(opponentName)+'">💬 Komentovat</button><button type="button" class="text-button" data-duel-rematch="'+d.duel_id+'" data-opponent="'+esc(d.opponent_nickname)+'">Odveta</button>':'')+'</div></article>';
  }).join('');
  box.querySelectorAll('[data-duel-accept]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{const {data,error}=await db.rpc('pubkviz_duel_accept',{p_duel_id:b.dataset.duelAccept});if(error)throw error;await refreshDuels();await launchDuelSession(data.session_token,data.duel_id)}catch(e){b.disabled=false;showAuthNotice(friendlyError(e),'error')}});
  box.querySelectorAll('[data-duel-decline]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{const {error}=await db.rpc('pubkviz_duel_decline',{p_duel_id:b.dataset.duelDecline});if(error)throw error;await refreshDuels()}catch(e){b.disabled=false;showAuthNotice(friendlyError(e),'error')}});
  box.querySelectorAll('[data-duel-cancel]').forEach(b=>b.onclick=async()=>{if(!window.confirm('Opravdu chceš zrušit odeslanou výzvu?'))return;b.disabled=true;try{const {error}=await db.rpc('pubkviz_duel_cancel',{p_duel_id:b.dataset.duelCancel});if(error)throw error;await refreshDuels(true);showAuthNotice('Odeslaná výzva byla zrušena.','success')}catch(e){b.disabled=false;showAuthNotice(friendlyError(e),'error')}});
  box.querySelectorAll('[data-duel-resume]').forEach(b=>b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{let saved=null;try{saved=localStorage.getItem('pubkviz_duel_token_'+b.dataset.duelResume)}catch{};if(!saved){const {data,error}=await db.rpc('pubkviz_duel_resume',{p_duel_id:b.dataset.duelResume});if(error)throw error;saved=data?.session_token}if(!saved)throw new Error('Nepodařilo se obnovit herní relaci duelu.');await launchDuelSession(saved,b.dataset.duelResume)}catch(e){showAuthNotice(friendlyError(e),'error')}finally{b.disabled=false}});
  box.querySelectorAll('[data-duel-detail]').forEach(b=>b.onclick=()=>showDuelDetail(b.dataset.duelDetail));
  box.querySelectorAll('[data-duel-chat]').forEach(b=>{
   const duelId=b.dataset.duelChat;
   b.onclick=()=>openDuelChat(duelId,b.dataset.opponent);
   (async()=>{
    try{
     const {data,error}=await db.rpc('pubkviz_duel_comments_list',{p_duel_id:duelId});
     if(error||!Array.isArray(data))return;
     let seen='';try{seen=localStorage.getItem('pubkviz_duel_comments_seen_'+duelId)||''}catch{}
     const unread=data.filter(m=>m.author_id!==user?.id&&m.created_at&&(!seen||Date.parse(m.created_at)>Date.parse(seen))).length;
     if(unread&&b.isConnected)b.textContent='💬 Komentovat ('+unread+')';
    }catch(e){}
   })();
  });
  box.querySelectorAll('.player-link[data-player]').forEach(b=>b.onclick=()=>openPublicProfile(b.dataset.player));
  box.querySelectorAll('[data-duel-rematch]').forEach(b=>b.onclick=()=>{const opponentInput=$('duel-opponent');if(opponentInput)opponentInput.value=b.dataset.opponent;createDuel(b.dataset.duelRematch)});
 }catch(e){box.innerHTML='<p class="hint">Duely se nepodařilo načíst: '+esc(friendlyError(e))+'</p>'}
}
async function showDuelDetail(id){
 const box=$('duel-list');duelDetailOpen=true;try{
  const [{data,error},{data:players, error:playersError}]=await Promise.all([db.rpc('pubkviz_duel_detail',{p_duel_id:id}),db.rpc('pubkviz_duel_players',{p_duel_id:id})]);if(error)throw error;if(playersError)throw playersError;
  const mine=data.mine.questions||[],opp=data.opponent.questions||[];
  const minePlayer=players?.mine||{nickname:profile?.nickname||'Ty',avatar:profile?.avatar||'🍺',avatar_url:profile?.avatar_url||null};
  const opponentPlayer=players?.opponent||{nickname:'Soupeř',avatar:'🍺',avatar_url:null};
  const resultMark=(ok)=>'<span class="duel-answer-result '+(ok?'is-correct':'is-wrong')+'">'+(ok?'✓ Správně':'✕ Špatně')+'</span>';
  const items=mine.map((q,i)=>{const o=opp[i]||{},ok=q.chosen_index!=null&&q.chosen_index===q.correct_index,otherOk=o.chosen_index!=null&&o.chosen_index===q.correct_index;const correctAnswer=Number.isInteger(q.correct_index)&&q.correct_index>=0&&q.correct_index<q.options.length?q.options[q.correct_index]:'Správnou odpověď se nepodařilo načíst';return '<div class="duel-detail-item"><b>'+q.position+'. '+esc(q.question)+'</b><div class="duel-player-answer"><span class="duel-player-name">'+avatarMarkup(minePlayer.avatar_url,minePlayer.avatar,'duel-player-avatar')+' <button type="button" class="player-link" data-player="'+esc(minePlayer.nickname)+'">'+esc(minePlayer.nickname)+'</button></span><span class="duel-answer-choice">'+(q.chosen_index==null?'Bez odpovědi':esc(q.options[q.chosen_index]))+'</span>'+resultMark(ok)+'</div><div class="duel-player-answer"><span class="duel-player-name">'+avatarMarkup(opponentPlayer.avatar_url,opponentPlayer.avatar,'duel-player-avatar')+' <button type="button" class="player-link" data-player="'+esc(opponentPlayer.nickname)+'">'+esc(opponentPlayer.nickname)+'</button></span><span class="duel-answer-choice">'+(o.chosen_index==null?'Bez odpovědi':esc(q.options[o.chosen_index]))+'</span>'+resultMark(otherOk)+'</div><div class="duel-correct-answer"><span>✓ Správná odpověď</span><strong>'+esc(correctAnswer)+'</strong></div></div>'}).join('');
  box.innerHTML='<article class="duel-detail"><button type="button" class="duel-detail-close" id="duel-detail-close" aria-label="Zavřít vyhodnocení">✕ <span>Zavřít</span></button><button type="button" class="text-button" id="duel-detail-back">← Zpět na duely</button><h3>Vyhodnocení duelu</h3><div class="duel-scoreline"><b><button type="button" class="player-link" data-player="'+esc(minePlayer.nickname)+'">'+esc(minePlayer.nickname)+'</button> '+data.mine.score+' b.</b><b><button type="button" class="player-link" data-player="'+esc(opponentPlayer.nickname)+'">'+esc(opponentPlayer.nickname)+'</button> '+data.opponent.score+' b.</b></div>'+items+'</article>';box.querySelectorAll('.player-link[data-player]').forEach(b=>b.onclick=()=>openPublicProfile(b.dataset.player));$('duel-detail-back').onclick=()=>{duelDetailOpen=false;refreshDuels(true)};$('duel-detail-close').onclick=()=>{duelDetailOpen=false;refreshDuels(true)};
 }catch(e){duelDetailOpen=false;showAuthNotice(friendlyError(e),'error')}
}
function updateDuelAccess(){
 const allowed=!!(user?.email&&!user?.is_anonymous&&user?.email_confirmed_at);
 document.body.classList.toggle('duel-locked',!allowed);
 const gate=$('duel-login-gate');if(gate)gate.setAttribute('aria-hidden',String(allowed));
 if(allowed)refreshDuels();
}
function openPlayMode(){$('mode-dialog')?.classList.remove('hidden')}
function closePlayMode(){$('mode-dialog')?.classList.add('hidden')}
function beginFlow(){
 playMode='fun';closePlayMode();
 if(profile){start();return}
 nicknameStep=true;
 $('competition-register-fields')?.classList.add('hidden');
 $('create-profile').innerHTML='Pokračovat ke kvízu <span>→</span>';
 openAuthModal('nickname');
 say('Zvol si přezdívku a můžeš rovnou hrát bez registrace.');
 setTimeout(()=>$('nickname')?.focus({preventScroll:true}),180);
}
function beginCompetition(){
 closePlayMode();playMode='competition';
 const confirmed=!!(user?.email&&!user?.is_anonymous&&user?.email_confirmed_at);
 if(confirmed&&profile){start();return}
 // Soutěžní režim nikdy nesmí rovnou nutit nového hráče do registrace.
 // Nejprve nabídni přihlášení; odtud může přejít na registraci.
 nicknameStep=false;
 $('competition-register-fields')?.classList.add('hidden');
 $('profile-create')?.classList.add('hidden');
 openAuthModal('login');
 say('🏆 Pro zařazení do žebříčku se přihlas, nebo si vytvoř nový účet.');
}
function pragueParts(date){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date);
 const out={};parts.forEach(p=>{if(p.type!=='literal')out[p.type]=Number(p.value)});return out;
}
function pragueLocalToUtc(y,m,d,hour){
 const guess=Date.UTC(y,m-1,d,hour,0,0);
 const parts=pragueParts(new Date(guess));
 const represented=Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second);
 return new Date(guess-(represented-guess));
}
function nextDailySlots(now){
 const p=pragueParts(now),todayMid=pragueLocalToUtc(p.year,p.month,p.day,0);
 const todayNoon=pragueLocalToUtc(p.year,p.month,p.day,12);
 const tomorrow=new Date(Date.UTC(p.year,p.month-1,p.day+1));
 const tomorrowMid=pragueLocalToUtc(tomorrow.getUTCFullYear(),tomorrow.getUTCMonth()+1,tomorrow.getUTCDate(),0);
 const tomorrowNoon=pragueLocalToUtc(tomorrow.getUTCFullYear(),tomorrow.getUTCMonth()+1,tomorrow.getUTCDate(),12);
 if(now>=todayNoon)return {currentStart:todayNoon,currentEnd:tomorrowMid,nextStart:tomorrowMid,nextEnd:tomorrowNoon,currentName:'Odpolední kvíz',nextName:'Dopolední kvíz'};
 return {currentStart:todayMid,currentEnd:todayNoon,nextStart:todayNoon,nextEnd:tomorrowMid,currentName:'Dopolední kvíz',nextName:'Odpolední kvíz'};
}
function nextBoardReset(period,now){
 const p=pragueParts(now);
 let y=p.year,m=p.month,d=p.day;
 if(period==='week'){
  const weekday=new Date(Date.UTC(y,m-1,d)).getUTCDay();
  const daysUntilMonday=(8-weekday)%7||7;
  const next=new Date(Date.UTC(y,m-1,d+daysUntilMonday));
  y=next.getUTCFullYear();m=next.getUTCMonth()+1;d=next.getUTCDate();
 }else if(period==='month'){
  if(m===12){y++;m=1}else m++;
  d=1;
 }else if(period==='year'){y++;m=1;d=1}
 else{d++}
 const next=new Date(Date.UTC(y,m-1,d));
 return pragueLocalToUtc(next.getUTCFullYear(),next.getUTCMonth()+1,next.getUTCDate(),0);
}
function updateBoardCountdown(){
 const active=document.querySelector('.hall-tab.active');
 const period=active?.dataset.board||'day';
 const labels={day:'Denní žebříček se obnoví za',week:'Týdenní žebříček se obnoví za',month:'Měsíční žebříček se obnoví za',year:'Roční žebříček se obnoví za'};
 const el=$('board-reset-countdown');
 if(el){el.innerHTML='<span>'+labels[period]+'</span><strong>'+formatCountdown(nextBoardReset(period,new Date())-Date.now())+'</strong>'}
}
function formatCountdown(ms){
 const total=Math.max(0,Math.floor(ms/1000)),days=Math.floor(total/86400),hours=Math.floor(total%86400/3600),minutes=Math.floor(total%3600/60),seconds=total%60;
 const pad=n=>String(n).padStart(2,'0');
 return (days?days+' d ':'')+pad(hours)+':'+pad(minutes)+':'+pad(seconds);
}
function updateQuizCountdowns(){
 const now=new Date(),slots=nextDailySlots(now);
 $('current-title').textContent=slots.currentName;
 $('next-title').textContent=slots.nextName;
 $('current-description').textContent='Všeobecný mix. 20 otázek, 7–12 sekund podle délky otázky.';
 $('next-description').textContent='Všeobecný mix. 20 otázek, 7–12 sekund podle délky otázky.';
 $('current-countdown').textContent=formatCountdown(slots.currentEnd-now);
 $('next-countdown').textContent=formatCountdown(slots.nextStart-now);
 $('next-lock')?.classList.remove('hidden');
 const specialStart=pragueLocalToUtc(2027,1,17,12),specialEnd=pragueLocalToUtc(2027,1,18,0);
 const specialLive=now>=specialStart&&now<specialEnd;
 $('special-lock')?.classList.toggle('hidden',specialLive);
 if(now<specialStart){
  $('special-count-label').textContent='Začne za';
  $('special-countdown').textContent=formatCountdown(specialStart-now);
  $('special-state').textContent='Brzy startuje';
 }else if(specialLive){
  $('special-count-label').textContent='Skončí za';
  $('special-countdown').textContent=formatCountdown(specialEnd-now);
  $('special-state').textContent='Právě probíhá';
 }else{
  $('special-count-label').textContent='Speciál skončil';
  $('special-countdown').textContent='00:00:00';
  $('special-state').textContent='Ukončeno';
 }
}

function setupNavigation(){
 $('top-auth-open')?.addEventListener('click',()=>{if(profile){document.querySelector('[data-view="profile"]')?.click()}else openAuthModal('login')});
 $('auth-modal-close')?.addEventListener('click',closeAuthModal);
 $('auth-modal')?.addEventListener('click',e=>{if(e.target===$('auth-modal'))closeAuthModal()});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAuthModal()});

 $('start-intro')?.addEventListener('click',openPlayMode);
 $('mode-close')?.addEventListener('click',closePlayMode);
 $('mode-dialog')?.addEventListener('click',e=>{if(e.target===$('mode-dialog'))closePlayMode()});
 $('play-fun')?.addEventListener('click',beginFlow);
 $('play-compete')?.addEventListener('click',beginCompetition);
 const nav=[...document.querySelectorAll('.nav-item')];
 nav.forEach(button=>button.addEventListener('click',()=>{
  nav.forEach(x=>x.classList.toggle('active',x===button));
  if(button.dataset.view==='profile'){
   nicknameStep=false;renderAccount();
   if(profile){document.body.classList.remove('hall-view');$('home')?.classList.add('hidden');$('hall')?.classList.add('hidden');document.querySelector('.stats')?.classList.add('hidden');$('profile-page')?.classList.remove('hidden');window.scrollTo({top:0,behavior:'smooth'});}
   else{openAuthModal('login');}
  }else if(button.dataset.view==='hall'){
   $('profile-page')?.classList.add('hidden');$('home')?.classList.add('hidden');document.querySelector('.stats')?.classList.add('hidden');$('hall')?.classList.remove('hidden');document.body.classList.add('hall-view');window.scrollTo({top:0,behavior:'smooth'});
  }else{
   document.body.classList.remove('hall-view');$('profile-page')?.classList.add('hidden');$('home')?.classList.remove('hidden');$('hall')?.classList.add('hidden');document.querySelector('.stats')?.classList.remove('hidden');$('home')?.scrollIntoView({behavior:'smooth',block:'start'});
  }
 }));
 $('current-play')?.addEventListener('click',e=>{e.stopPropagation();openPlayMode()});
 $('avatar-picker')?.addEventListener('click',e=>{const b=e.target.closest('button[data-avatar]');if(!b)return;selectedProfileAvatar=b.dataset.avatar;document.querySelectorAll('#avatar-picker button').forEach(x=>x.classList.toggle('selected',x===b));$('profile-avatar').innerHTML=avatarMarkup(profile?.avatar_url,selectedProfileAvatar,'avatar-photo')});
 $('save-public-profile')?.addEventListener('click',savePublicProfile);
 $('avatar-file')?.addEventListener('change',e=>{const file=e.target.files?.[0];if(file)uploadProfileAvatar(file)});
 $('remove-avatar-photo')?.addEventListener('click',removeProfileAvatar);
 $('private-tags-help')?.addEventListener('click',showPrivateTagsHelp);
 $('private-tag-search-button')?.addEventListener('click',async()=>{
  const raw=$('private-tag-search-input')?.value.trim().toLowerCase()||'';
  const status=$('private-tag-search-status');
  const period=document.querySelector('.hall-tab.active')?.dataset.board||'day';
  favoritesOnly=false;$('favorites-filter')?.classList.remove('active');
  if(raw.startsWith('#')){
   if(!/^#[a-z0-9][a-z0-9_-]{1,31}$/.test(raw)){status.textContent='Hashtag musí být ve tvaru #moneta (2–32 znaků za #, bez mezer a diakritiky).';return}
   activePrivateTag=raw.slice(1);status.textContent='Zobrazuji všechny hráče s hashtagem '+raw+'.';
   await board(period,boardSort);return;
  }
  activePrivateTag='';
  const q=raw;
  if(q.length<2){status.textContent='Zadej přezdívku hráče nebo hashtag ve tvaru #moneta.';return}
  status.textContent='Hledám hráče…';
  try{
   const {data,error}=await db.rpc('pubkviz_search_players',{p_query:q});
   if(error)throw error;
   if(!Array.isArray(data)||!data.length){status.textContent='Žádný hráč s touto přezdívkou nebyl nalezen.';return}
   status.innerHTML=data.map(p=>'<button type="button" class="player-search-result" data-player-search="'+esc(p.nickname)+'">'+avatarMarkup(p.avatar_url,p.avatar||'🍺','avatar-photo')+'<span>'+esc(p.nickname)+'</span></button>').join('');
   status.querySelectorAll('[data-player-search]').forEach(button=>button.addEventListener('click',()=>openPublicProfile(button.dataset.playerSearch)));
  }catch(e){status.textContent='Vyhledávání se nepodařilo: '+friendlyError(e)}
 });
 $('private-tag-search-input')?.addEventListener('keydown',e=>{if(e.key==='Enter')$('private-tag-search-button')?.click()});
 $('favorites-filter')?.addEventListener('click',async()=>{if(!canUseFavorites()){showAuthNotice('Filtr oblíbených je dostupný po přihlášení k registrovanému účtu s potvrzeným e-mailem.','info');return}favoritesOnly=!favoritesOnly;if(favoritesOnly){activePrivateTag='';$('private-tag-clear')?.classList.add('hidden');$('private-tag-search-status').textContent=''}try{if(favoritesOnly)await loadFavoriteIds();board(document.querySelector('.hall-tab.active')?.dataset.board||'day',boardSort)}catch(e){showAuthNotice(friendlyError(e))}});
 document.addEventListener('click',e=>{const b=e.target?.closest?.('[data-favorite-toggle]');if(b)toggleFavorite(b.dataset.favoriteToggle,b)});
 $('profile-friend-search-button')?.addEventListener('click',searchProfileFriends);
 $('profile-friend-search-input')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();searchProfileFriends()}});
 document.addEventListener('click',e=>{const b=e.target?.closest?.('#profile-friend-search-results [data-player-search], #profile-friends-list [data-player-search]');if(b)openPublicProfile(b.dataset.playerSearch)});
 updateQuizCountdowns();
 setInterval(updateQuizCountdowns,1000);
 updateBoardCountdown();setInterval(updateBoardCountdown,1000);
 document.querySelectorAll('.hall-tab').forEach(button=>button.addEventListener('click',()=>{
  document.querySelectorAll('.hall-tab').forEach(x=>x.classList.toggle('active',x===button));
  $('weekly-rule')?.classList.add('hidden');$('weekly-note')?.classList.add('hidden');
  board(button.dataset.board||'day');
 }));
 document.querySelectorAll('.board-sort-btn').forEach(button=>button.addEventListener('click',()=>{
  boardSort=button.dataset.sort||'points';
  const period=document.querySelector('.hall-tab.active')?.dataset.board||'day';
  board(period,boardSort);
 }));
}
function ensureGame(){
 if(!$('game')){const s=document.createElement('section');s.id='game';s.className='panel quiz hidden';document.querySelector('.shell').insertBefore(s,document.querySelector('.stats'))}
}
function endToHome(message){
 document.body.classList.remove('quiz-active','quiz-result-active');$('game')?.classList.remove('result-screen');
 stopClock();token=null;try{localStorage.removeItem(TOKEN_KEY)}catch{}
 $('game')?.classList.add('hidden');$('home')?.classList.remove('hidden');
 if(message)say(message);
}
function renderQuestion(q){
 if(!q||!Array.isArray(q.options)||q.options.length!==4||!q.question)throw new Error('Server vrátil neplatná data otázky.');
 locked=false;const position=Number(q.position)||1;
 const flagMatch=String(q.question).match(/^([\u{1F1E6}-\u{1F1FF}]{2})\s*/u);
 const flag=flagMatch?flagMatch[1]:'';
 const questionText=flag?String(q.question).slice(flagMatch[0].length):q.question;
 const questionLength=Array.from(String(q.question)).length;
 const timeLimit=Number(q.seconds)||(questionLength<=70?7:questionLength<=85?8:questionLength<=102?10:12);
 const flagMarkup=flag?'<div class="question-flag" role="img" aria-label="Vlajka ke kvízové otázce">'+flag+'</div>':'';
 const imageMarkup=q.image_url?'<figure class="question-image-wrap"><img class="question-image" src="'+esc(q.image_url)+'" alt="Fotografie památky k rozpoznání" loading="eager" referrerpolicy="no-referrer"><figcaption>Fotografie: <a href="'+esc(q.image_source_url||q.image_url)+'" target="_blank" rel="noopener noreferrer">zdroj a licence</a></figcaption></figure>':'';
 $('game').innerHTML='<div class="quiz-head"><span>OTÁZKA '+position+' / 20</span><span id="seconds">'+timeLimit.toFixed(1)+' s</span></div><div class="track"><div style="width:'+((position-1)*5)+'%"></div></div><div class="eyebrow">'+esc(q.category||'TOTÁLNÍ MIX')+'</div>'+flagMarkup+'<div class="question-card">'+imageMarkup+'<h2>'+esc(questionText)+'</h2><div class="answers">'+q.options.map((a,n)=>'<button type="button" class="answer" data-n="'+n+'"><b>'+String.fromCharCode(65+n)+'.</b> '+esc(a)+'</button>').join('')+'</div></div><p class="hint">Odpověz rychle. Čas běží!</p>';
 $('game').querySelectorAll('.answer').forEach(b=>b.addEventListener('click',()=>submitAnswer(Number(b.dataset.n))));
 const startQuestionClock=()=>{deadline=Date.now()+timeLimit*1000;stopClock();clock=setInterval(()=>{const ms=Math.max(0,deadline-Date.now());const timer=$('seconds');if(timer)timer.textContent=(ms/1000).toFixed(1)+' s';if(ms<=0){stopClock();submitAnswer(-1)}},50)};
 let questionClockStarted=false;
 const beginClock=()=>{if(questionClockStarted)return;questionClockStarted=true;startQuestionClock()};
 const questionImage=$('game').querySelector('.question-image');
 if(!questionImage){beginClock()}
 else{
  const imageFailed=()=>{questionImage.alt='Fotografii se nepodařilo načíst.';const caption=questionImage.closest('figure')?.querySelector('figcaption');if(caption)caption.textContent='Fotografii se nepodařilo načíst.';beginClock()};
  if(questionImage.complete){if(questionImage.naturalWidth>0)beginClock();else imageFailed()}
  else{
   questionImage.addEventListener('load',beginClock,{once:true});
   questionImage.addEventListener('error',imageFailed,{once:true});
   setTimeout(()=>{if(!questionClockStarted){imageFailed()}},2500);
  }
 }
}
async function loadQuestion(){
 if(!db||!token){endToHome('Herní relace není aktivní. Spusť nový kvíz.');return}
 try{const {data,error}=await db.rpc('pubkviz_question',{p_token:token});if(error)throw error;renderQuestion(data)}
 catch(e){$('game').innerHTML='<h2>Otázku se nepodařilo načíst</h2><p class="hint">'+esc(friendlyError(e))+'</p><button type="button" class="primary" id="retry">Zkusit znovu</button><button type="button" class="secondary" id="quit">Zpět na úvod</button>';$('retry').onclick=loadQuestion;$('quit').onclick=()=>endToHome('Můžeš spustit nový kvíz.')}
}
async function submitAnswer(choice){
 if(locked||!token)return;locked=true;stopClock();$('game').querySelectorAll('.answer').forEach(b=>b.disabled=true);
 try{
  const {data,error}=await db.rpc('pubkviz_answer',{p_token:token,p_choice:choice});if(error)throw error;
  score=Number(data.score||0);correct=Number(data.correct_answers||0);
  if(data.finished){try{localStorage.removeItem(TOKEN_KEY)}catch{};setTimeout(showResult,350);return}
  answerTimer=setTimeout(loadQuestion,250);
 }catch(e){locked=false;$('game').innerHTML='<h2>Odpověď se nepodařilo uložit</h2><p class="hint">'+esc(friendlyError(e))+'</p><button type="button" class="primary" id="retry">Zkusit znovu</button><button type="button" class="secondary" id="quit">Zpět na úvod</button>';$('retry').onclick=loadQuestion;$('quit').onclick=()=>endToHome('Relace byla opuštěna.')}
}
async function showResult(){
 stopClock();document.body.classList.remove('quiz-active');document.body.classList.add('quiz-result-active');$('home')?.classList.add('hidden');$('profile-page')?.classList.add('hidden');$('game')?.classList.add('result-screen');$('game').innerHTML='<div class="eyebrow">KONEC KVÍZU · TOTÁLNÍ MIX</div><h2>Tvůj výsledek</h2><div class="score">'+score.toLocaleString('cs-CZ')+' <span class="score-maximum">/ 3 000 bodů</span></div><p class="result-copy">Správně '+correct+' z 20 otázek.</p><div id="review-loading" class="hint">Načítám podrobné vyhodnocení…</div><div id="review"></div><button type="button" class="primary" id="back">Zavřít</button>';
 const backupNow=$('backup-now'),backupLater=$('backup-later');
 if(backupNow)backupNow.onclick=()=>{endToHome('Výsledek je uložen. V profilu můžeš propojit e-mail a zálohovat účet.');document.querySelector('[data-view="profile"]')?.click()};
 if(backupLater)backupLater.onclick=()=>{$('game').querySelector('.backup-prompt')?.classList.add('hidden')};
 $('back').onclick=()=>{endToHome('');$('profile-page')?.classList.add('hidden');$('home')?.classList.remove('hidden');$('hall')?.classList.remove('hidden');document.querySelector('.stats')?.classList.remove('hidden');document.querySelectorAll('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.view==='quizzes'));if(profile){loadHistory().catch(()=>{});}board().catch(()=>{});$('home')?.scrollIntoView({behavior:'smooth',block:'start'})};
 board().catch(()=>{});
 try{
  const {data,error}=await db.rpc('pubkviz_review',{p_token:token});if(error)throw error;
  const rows=Array.isArray(data.questions)?data.questions:[];
  $('guest-register')?.addEventListener('click',()=>openAuthModal('login'));
  let base=0,bonus=0,wrong=0,missed=0;
  rows.forEach(r=>{base+=Number(r.base_points||0);bonus+=Number(r.speed_bonus||0);if(r.chosen_index==null||Number(r.chosen_index)<0)missed++;else if(!r.correct)wrong++});
  $('review-loading').remove();
  const guestNotice=(!user?.email||user?.is_anonymous||!user?.email_confirmed_at)?'<div class="guest-leaderboard-notice"><strong>🏆 Chceš se dostat do žebříčku?</strong><p>Tento kvíz hraješ bez registrovaného účtu, proto se tvé body do žebříčku nezapočítají. Zaregistruj se a potvrď e-mail. V dalších kvízech už budeš soutěžit o místo v žebříčku.</p><button type="button" class="secondary" id="guest-register">Zaregistrovat se / přihlásit</button></div>':'';
  $('review').innerHTML='<div class="review-summary"><div><strong>'+rows.filter(r=>r.correct).length+'</strong><span>správně</span></div><div><strong>'+wrong+'</strong><span>špatně</span></div><div><strong>'+missed+'</strong><span>nestihl odpovědět</span></div></div><div class="points-breakdown"><p><span>Základní body</span><b>'+base+' b.</b></p><p><span>Časové bonusy</span><b>+'+bonus+' b.</b></p><p class="total"><span>Celkem</span><b>'+(base+bonus)+' b.</b></p></div>'+guestNotice+'<div class="difficulty-feedback" id="difficulty-feedback"><h3>Jak obtížný pro tebe byl tento kvíz?</h3><p>Tvůj názor nám pomůže lépe vyvážit další kvízy.</p><div class="difficulty-options"><button type="button" data-difficulty="easy">😊 Lehký</button><button type="button" data-difficulty="just_right">😐 Tak akorát</button><button type="button" data-difficulty="hard">🥵 Těžký</button></div><small id="difficulty-status" aria-live="polite"></small></div><section class="scoring-legend"><h3>Jak se počítají body?</h3><ul><li><b>100 bodů</b> za správnou odpověď</li><li><b>Časový bonus až 50 bodů navíc:</b> za každých 0,1 sekundy z prvních 5 sekund od zobrazení otázky získáš 1 bod. Odpovíš-li hned, máš 50 bonusových bodů; po 1 sekundě 40, po 2 sekundách 30, po 3 sekundách 20 a po 4 sekundách 10. Při vypršení času je bonus 0.</li><li><b>0 bodů</b> za špatnou odpověď nebo neodpovězení</li></ul><p>Maximum je <b>150 bodů za otázku</b>, tedy <b>3 000 bodů za celý kvíz</b>.</p></section><h3 class="review-title">Vyhodnocení všech otázek</h3>'+rows.map(r=>{const unanswered=r.chosen_index==null||Number(r.chosen_index)<0;const chosen=unanswered?'<em>Nestihl jsi odpovědět</em>':esc(r.options[Number(r.chosen_index)]);const right=esc(r.options[Number(r.correct_index)]);const state=r.correct?'good':unanswered?'missed':'bad';const label=r.correct?'✓ SPRÁVNĚ':unanswered?'⌛ NESTIHL JSI ODPOVĚDĚT':'✕ ŠPATNĚ';return '<article class="review-item '+state+'"><div class="review-item-head"><span>OTÁZKA '+r.position+' · '+esc(r.category||'MIX')+'</span><b>'+label+'</b></div><h4>'+esc(r.question)+'</h4><p class="review-line"><small>Tvoje odpověď:</small> '+chosen+'</p>'+(r.correct?'':'<p class="review-line correct-line"><small>Správná odpověď:</small> <strong>'+right+'</strong></p>')+'<p class="review-points">'+Number(r.points||0)+' b. · základ '+Number(r.base_points||0)+' + bonus '+Number(r.speed_bonus||0)+'</p>'+(r.explanation?'<p class="explanation">'+esc(r.explanation)+'</p>':'')+'</article>'}).join('')+'<section class="quiz-report" id="quiz-report"><h3>Našel jsi chybu či nejasnost? Napiš nám!</h3><p>Dej nám vědět, co je podle tebe špatně nebo nejasné. Pomůžeš nám kvízy zlepšovat.</p><form id="quiz-report-form"><label for="quiz-report-question">Čeho se zpráva týká? (nepovinné)</label><select id="quiz-report-question"><option value="">Celý kvíz / obecná poznámka</option>'+rows.map(r=>'<option value="'+Number(r.position)+'">Otázka '+Number(r.position)+': '+esc(String(r.question).slice(0,100))+'</option>').join('')+'</select><label for="quiz-report-message">Popiš chybu nebo nejasnost</label><textarea id="quiz-report-message" maxlength="1200" minlength="5" rows="3" required placeholder="Např. správná odpověď je podle mě jiná, otázka je nejasná…"></textarea><button type="submit" class="secondary" id="quiz-report-submit">Odeslat upozornění</button><small id="quiz-report-status" aria-live="polite"></small></form></section>';
  $('difficulty-feedback')?.querySelectorAll('button[data-difficulty]').forEach(button=>button.addEventListener('click',async()=>{
   const wrap=$('difficulty-feedback');if(button.disabled)return;
   wrap.querySelectorAll('button').forEach(x=>x.disabled=true);$('difficulty-status').textContent='Ukládám hodnocení…';
   try{const {error}=await db.rpc('pubkviz_rate_difficulty',{p_token:token,p_difficulty:button.dataset.difficulty});if(error)throw error;$('difficulty-status').textContent='Děkujeme! Hodnocení bylo uloženo.';wrap.querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===button));}
   catch(e){$('difficulty-status').textContent='Hodnocení se nepodařilo uložit: '+friendlyError(e);wrap.querySelectorAll('button').forEach(x=>x.disabled=false);}
  }));
  $('quiz-report-form')?.addEventListener('submit',async event=>{
   event.preventDefault();
   const form=$('quiz-report-form'),button=$('quiz-report-submit'),status=$('quiz-report-status'),message=$('quiz-report-message')?.value.trim(),rawPosition=$('quiz-report-question')?.value;
   if(!message||message.length<5){status.textContent='Napiš prosím alespoň 5 znaků.';return}
   if(button.disabled)return;
   button.disabled=true;status.textContent='Odesílám zprávu…';
   try{
    const {error}=await db.rpc('pubkviz_submit_feedback',{p_token:token,p_message:message,p_question_position:rawPosition?Number(rawPosition):null});
    if(error)throw error;
    form.innerHTML='<strong class="quiz-report-success">Děkujeme! Upozornění jsme přijali a podíváme se na něj.</strong>';
   }catch(e){status.textContent='Zprávu se nepodařilo odeslat: '+friendlyError(e);button.disabled=false}
  });
 }catch(e){$('review-loading').textContent='Podrobné vyhodnocení se nepodařilo načíst: '+friendlyError(e)}
}
async function showPreGameCountdown(){
 const game=$('game');
 document.body.classList.add('quiz-active');
 $('hall')?.classList.add('hidden');
 $('profile-home')?.classList.add('hidden');
 for(let n=5;n>=1;n--){
  game.innerHTML='<div class="prestart-countdown"><div class="eyebrow">TAK MÁŠ 7 VTEŘIN NA ODPOVĚĎ!</div><p>Připrav se!</p><strong>'+n+'</strong><span>První otázka už se blíží…</span></div>';
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
}
async function start(){
 if(starting)return;
 if(!db||!profile){say('Nejdřív si vytvoř hráčský profil.');return}
 starting=true;
 const play=$('play');if(play)play.disabled=true;
 say('Připravuji tvůj náhodný mix otázek…');
 try{
  const {data,error}=await db.rpc('pubkviz_start',{p_nickname:profile.nickname});if(error)throw error;
  if(!data?.session_token)throw new Error('Server nevytvořil herní relaci.');
  token=data.session_token;score=0;correct=0;try{localStorage.setItem(TOKEN_KEY,token)}catch{}
  ensureGame();$('home').classList.add('hidden');$('game').classList.remove('hidden');document.body.classList.add('quiz-active');
  await showPreGameCountdown();
  await loadQuestion();
 }catch(e){say(friendlyError(e));if(play)play.disabled=false;endToHome('Kvíz se nepodařilo spustit. Zkus to prosím znovu.')}
 finally{starting=false}
}
async function init(){
 // Načti veřejný žebříček nezávisle na obnově přihlášení; Safari může auth obnovu zdržet.
 let initStatusTimer=setTimeout(()=>{if($('status')?.textContent==='Připojení k hernímu serveru se ověřuje…')say('Server se načítá. Žebříček se mezitím načítá samostatně.');},10000);
 document.addEventListener('click',event=>{
  const target=event.target?.closest?.('#restore-account');
  if(target){event.preventDefault();restoreAccount();}
 });
 ensureGame();
 // Remove an accidental literal backslash+n text node left between duel sections.
 document.querySelectorAll('#duel-panel *').forEach(element=>element.childNodes.forEach(node=>{if(node.nodeType===Node.TEXT_NODE&&node.nodeValue.trim()===String.fromCharCode(92,110))node.remove()}));
 setupNavigation();

 // Bind essential actions immediately; do not wait for Supabase or leaderboard requests.
 $('create-profile')?.addEventListener('click',createProfile);
 $('play')?.addEventListener('click',openPlayMode);
  $('duel-challenge')?.addEventListener('click',()=>createDuel());
  $('duel-favorites')?.addEventListener('toggle',()=>{if($('duel-favorites').open)loadDuelFavorites()});
  document.addEventListener('click',event=>{
   const pick=event.target?.closest?.('[data-duel-favorite]');
   if(pick){const nickname=pick.dataset.nickname;const confirmBox=$('duel-favorite-confirm');if(confirmBox){confirmBox.dataset.nickname=nickname;confirmBox.classList.remove('hidden');$('duel-favorite-confirm-text').textContent='Opravdu chceš začít souboj s hráčem '+nickname+'?';$('duel-favorite-start').classList.add('hidden');$('duel-favorite-yes').focus()}return}
   if(event.target?.closest?.('#duel-favorite-yes')){$('duel-favorite-start')?.classList.remove('hidden');$('duel-favorite-yes').disabled=true;return}
   if(event.target?.closest?.('#duel-favorite-no')){const confirmBox=$('duel-favorite-confirm');confirmBox?.classList.add('hidden');$('duel-favorite-yes').disabled=false;$('duel-favorite-start')?.classList.add('hidden');return}
   if(event.target?.closest?.('#duel-favorite-start')){const confirmBox=$('duel-favorite-confirm');if(confirmBox?.dataset.nickname)sendFavoriteDuel(confirmBox.dataset.nickname,event.target.closest('#duel-favorite-start'))}
  });
  $('duel-opponent')?.addEventListener('keydown',e=>{if(e.key==='Enter')createDuel()});
  document.addEventListener('click',async event=>{const refreshButton=event.target?.closest?.('#duel-refresh');if(!refreshButton)return;event.preventDefault();event.stopPropagation();if(refreshButton.disabled)return;refreshButton.disabled=true;const original=refreshButton.textContent;refreshButton.textContent='Načítám…';try{if(!db)throw new Error('Databáze ještě není připravená. Obnov stránku a zkus to znovu.');if(!user)await ensureAuth();updateDuelAccess();await refreshDuels(true);}catch(error){showAuthNotice(friendlyError(error),'error')}finally{refreshButton.disabled=false;refreshButton.textContent=original;}});
  $('duel-login-button')?.addEventListener('click',()=>openAuthModal('login'));
 $('forgot-password')?.addEventListener('click',requestPasswordReset);
 $('show-registration')?.addEventListener('click',()=>{
  registrationOpen=true;$('restore-box')?.classList.add('hidden');playMode='competition';openAuthModal('register');
 });
 $('save-new-password')?.addEventListener('click',saveNewPassword);
 $('sign-out')?.addEventListener('click',signOutAccount);
 $('switch-account')?.addEventListener('click',showAccountSwitch);
 $('nickname')?.addEventListener('keydown',e=>{if(e.key==='Enter')createProfile()});
 let playerSearchTimer=null;
 $('player-search')?.addEventListener('input',e=>{clearTimeout(playerSearchTimer);const query=e.target.value;playerSearchTimer=setTimeout(()=>searchHallPlayers(query),250)});
 try{await ensureDb()}catch(e){clearTimeout(initStatusTimer);say(friendlyError(e));return}

 // Public leaderboard RPC does not depend on the profile/auth bootstrap.
 board().catch(()=>{});
 db.auth.onAuthStateChange((event,session)=>{
  if(session?.user){
   user=session.user;updateDuelAccess();
   if(event==='PASSWORD_RECOVERY'){
    $('restore-box')?.classList.remove('hidden');$('password-recovery')?.classList.remove('hidden');
    $('restore-status').textContent='Zadej nové heslo.';openAuthModal('login');
   }
   setTimeout(async()=>{try{
    if(event==='USER_UPDATED'&&user?.email){const refreshed=await db.auth.refreshSession();if(!refreshed.error)user=refreshed.data.session.user}
    await loadProfile();if(canUseFavorites()){await loadFavoriteIds();await loadProfileFriends()}else favoritePlayerIds=new Set();board();refreshDuels();refreshDuels();
   }catch(e){say(friendlyError(e))}},0);
  }
 });
 try{
  await ensureAuth();
  updateDuelAccess();
  if(user?.email){const refreshed=await db.auth.refreshSession();if(!refreshed.error)user=refreshed.data.session.user}
  await loadProfile();
  if(canUseFavorites())await loadFavoriteIds();
  await refreshDuels();
  updateDuelAccess();
  window.setInterval(()=>{if(document.visibilityState==='visible'&&!duelDetailOpen)refreshDuels()},20000);
  clearTimeout(initStatusTimer);
  say('Připojeno k hernímu serveru.');
 }catch(e){
  clearTimeout(initStatusTimer);
  const message=friendlyError(e);$('account-status').textContent=message;
  say('Připojení k účtu se nepodařilo: '+message);
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();