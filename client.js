import {setup,validateAction,applyAction} from './rules.js';
const qa=new URLSearchParams(location.search).get('qa')==='1';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const L={stages:["Der erste Schuss","Am Goalie vorbei","Die Lücke","Banden-Zauber","Doppelte Deckung","Volle Wucht","Durch die Reihe","Die Mauer","Enger Winkel","Kein Platz","Playoff-Druck","Die letzte Mauer"],
 pull:"Spieler zurückziehen. Zielen. Loslassen.",move:"Ziehe am Spieler – die Punkte zeigen die Richtung.",ready:"Wähle Winkel und Kraft.",shoot:"Volle Wucht.",miss:"Knapp daneben. Die neue Lage ist deine Chance.",daily:"Tages-Challenge",campaign:"Kampagne",training:"Training",
 saved:"Dein Rekord bleibt auf diesem Gerät.",offline:"Training auf diesem Gerät",loading:"Das Eis wird vorbereitet …"};
const storage={get(k,d){try{return JSON.parse(localStorage.getItem((qa?'qa:':'')+k))??d}catch{return d}},set(k,v){try{localStorage.setItem((qa?'qa:':'')+k,JSON.stringify(v))}catch{}}};
let pid=storage.get("scb:player",null);if(!pid){pid=crypto.randomUUID().slice(0,12);storage.set("scb:player",pid);}
let prefs={music:true,sfx:true,motion:!matchMedia('(prefers-reduced-motion: reduce)').matches,haptic:true,...storage.get("scb:prefs",{})};
let best=storage.get("scb:best",0),mode="campaign",state=setup([pid]),screen="cover",paused=false,drag=null,playback=null,aimAngle=-Math.PI/2,keyPower=.75,last=0,elapsed=0,eventCursor=0,shake=0,goalTime=-10,introTimer=null;
let startRequest=null,roundRecord=0;
let socket=null,connected=false,spectator=false,awaitingStart=false,pendingActions=[],hasStarted=false,netRevision=-1;
const room=new URLSearchParams(location.search).get('room')||'scb-'+pid;
const debugEnabled=new URLSearchParams(location.search).has('debug');
const canvas=$("#ice"),ctx=canvas.getContext('2d',{alpha:false}),bg=document.createElement('canvas'),bc=bg.getContext('2d');
const particles=Array.from({length:90},()=>({life:0,x:0,y:0,vx:0,vy:0,size:1,color:'#fff'}));
const img={};let loaded=0;
const images=Object.entries({hero:"hero.webp",skater:"skater.png",defender:"defender.png",goalie:"goalie.png",logo:"scb-logo.svg"}).map(([k,path])=>new Promise(resolve=>{const i=new Image();img[k]=i;i.onload=()=>{loaded++;resolve()};i.onerror=resolve;i.src='./assets/'+path}));
const music=new Audio('./assets/music.mp3');music.loop=true;music.volume=.38;music.preload='auto';
let ac=null,master=null;const buffers={};let audioReady=false;
function unlockAudio(){
 if(!ac){try{ac=new(window.AudioContext||window.webkitAudioContext)();master=ac.createGain();master.gain.value=.8;const limiter=ac.createDynamicsCompressor();limiter.threshold.value=-5;limiter.knee.value=3;limiter.ratio.value=15;master.connect(limiter);limiter.connect(ac.destination);
 for(const n of ['shot','check','goal'])fetch('./assets/'+n+'.mp3').then(r=>r.arrayBuffer()).then(a=>ac.decodeAudioData(a)).then(b=>buffers[n]=b).catch(()=>{});
 }catch{}}
 ac?.resume().catch(()=>{});audioReady=true;if(prefs.music)music.play().catch(()=>{});setPrefs();
}
function sound(n,v=.8){if(!prefs.sfx||!ac||!buffers[n])return;const s=ac.createBufferSource(),g=ac.createGain();s.buffer=buffers[n];g.gain.value=v;s.connect(g);g.connect(master);s.start();}
function tone(freq=420,len=.07){if(!prefs.sfx||!ac)return;const o=ac.createOscillator(),g=ac.createGain();o.frequency.setValueAtTime(freq,ac.currentTime);o.frequency.exponentialRampToValueAtTime(freq*.65,ac.currentTime+len);g.gain.setValueAtTime(.04,ac.currentTime);g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+len);o.connect(g);g.connect(master);o.start();o.stop(ac.currentTime+len);}
function buzz(ms=18){if(prefs.haptic&&navigator.vibrate)navigator.vibrate(ms);}
function setPrefs(){document.documentElement.classList.toggle('reduced',!prefs.motion);$("#soundQuick").textContent=prefs.music||prefs.sfx?'TON AN':'TON AUS';if(!prefs.music)music.pause();else if(audioReady&&!document.hidden)music.play().catch(()=>{});storage.set('scb:prefs',prefs);}
function connect(){
 const proto=location.protocol==='https:'?'wss:':'ws:';
 try{socket=new WebSocket(proto+'//'+location.host+'/ws/'+encodeURIComponent(room));}catch{return;}
 socket.onopen=()=>{connected=true;socket.send(JSON.stringify({type:'join',playerId:pid}));};
 socket.onmessage=e=>{
  if(e.data==='__pong')return;
  let m;try{m=JSON.parse(e.data)}catch{return;}
  if(m.type==='state'&&m.view){
   spectator=!m.view.canPlay;
   if(!hasStarted){netRevision=m.view.revision;return;}
   if(awaitingStart==='reset'){awaitingStart='start';socket.send(JSON.stringify({type:'action',action:startRequest}));return;}
   if(awaitingStart==='start'){awaitingStart=false;state=m.view;netRevision=state.revision;pendingActions=[];closeModal();showScreen('game');syncHUD();if(!storage.get('scb:tutorial',false))how(true);else startCountdown();return;}
   netRevision=m.view.revision;
   if(spectator){state=m.view;syncHUD();}
  }
  if(m.type==='error'&&hasStarted){awaitingStart=false;$("#hint").textContent=m.error;}
 };
 socket.onclose=()=>{connected=false;if(screen==='game'&&mode==='campaign'){pause();$('#hint').textContent='Verbindung unterbrochen. Bitte nach dem Verbinden eine neue Runde starten.';}setTimeout(connect,4000);};
}
connect();
setInterval(()=>{if(socket?.readyState===1)socket.send('__ping');},25000);
function dispatch(action){
 if(mode==='campaign'&&!connected){$('#hint').textContent='Keine Verbindung. Bitte neu verbinden.';return false;}
 action={...action,revision:state.revision};
 const valid=validateAction(state,pid,action);if(!valid.ok)return false;
 state=applyAction(state,pid,action);
 if(mode==='campaign'&&connected&&socket?.readyState===1&&!spectator)socket.send(JSON.stringify({type:'action',action}));
 return true;
}
function showScreen(name){screen=name;for(const id of ['cover','menu','game'])$('#'+id).classList.toggle('hidden',id!==name);$('#'+name).classList.add('fade-in');$("#bestScore").textContent=best.toLocaleString('de-CH');$("#progress").textContent=storage.get("scb:progress",0)+" von 12 Challenges geschafft";if(name==='game')resize();}
function showModal(html){paused=true;drag=null;$("#modal").classList.remove('hidden');$("#panel").innerHTML=html;$("#panel button")?.focus();$("#power").style.width='0';}
function closeModal(){paused=false;$("#modal").classList.add('hidden');$("#panel").innerHTML='';last=performance.now();}
function menu(){closeModal();playback=null;drag=null;showScreen('menu');}
function how(start=false){
 if(!start){begin('training');return;}
 showModal('<p class="eyebrow">In zehn Sekunden auf dem Eis</p><h2>DEIN PERFEKTER<br>SCHUSS.</h2><div class="demo"><img src="./assets/skater.png" alt=""><div class="finger"></div></div><div class="lesson"><span class="lesson-num">1</span><p><b>Spieler berühren und zurückziehen.</b><br>Je weiter du ziehst, desto mehr Wucht.</p></div><div class="lesson"><span class="lesson-num">2</span><p><b>Zielen und loslassen.</b><br>Triff den schwarzen Puck. Er muss ins Tor.</p></div><div class="lesson"><span class="lesson-num">3</span><p><b>Nutze Checks und Banden.</b><br>Drei Versuche pro Challenge. Gegner bleiben nach einem Check verschoben.</p></div><button class="primary" id="howDone">'+(start?'VERSTANDEN. LOS GEHT’S.':'ALLES KLAR')+'</button><p class="fine">Am Computer: ziehen mit der Maus oder A/D zum Zielen, W/S für die Kraft, Leertaste für den Schuss.</p>');
 $("#howDone").onclick=()=>{storage.set('scb:tutorial',true);closeModal();if(start)startCountdown();};
}
function options(){
 const row=(key,text)=>'<div class="row"><span>'+text+'</span><button class="toggle '+(!prefs[key]?'off':'')+'" data-pref="'+key+'">'+(prefs[key]?'AN':'AUS')+'</button></div>';
 showModal('<p class="eyebrow">Dein Spielgefühl</p><h2>OPTIONEN</h2><div class="rows">'+row('music','Musik')+row('sfx','Soundeffekte')+row('motion','Animationen & Kamerawackeln')+row('haptic','Vibration')+'</div><button class="secondary" id="relearn">Anleitung erneut anzeigen</button><button class="primary" id="optsClose">ZURÜCK</button>');
 $$('[data-pref]').forEach(b=>b.onclick=()=>{const k=b.dataset.pref;prefs[k]=!prefs[k];b.textContent=prefs[k]?'AN':'AUS';b.classList.toggle('off',!prefs[k]);setPrefs();tone();});$("#optsClose").onclick=closeModal;$("#relearn").onclick=()=>how(false);
}
function pause(){
 if(screen!=='game')return;
 showModal('<p class="eyebrow">'+L[mode]+'</p><h2>KURZ DURCHATMEN.</h2><p>Dein Schuss wartet auf dich.</p><button class="primary" id="resume">WEITERSPIELEN</button><button class="secondary" id="pauseOptions">Optionen</button><button class="secondary" id="pauseRestart">Neu starten</button><button class="secondary" id="quit">Hauptmenü</button>');
 $("#resume").onclick=closeModal;$("#pauseRestart").onclick=()=>begin(mode);$("#quit").onclick=menu;$("#pauseOptions").onclick=options;
}
function begin(m){
 mode=m;roundRecord=best;unlockAudio();playback=null;drag=null;aimAngle=-Math.PI/2;hasStarted=true;
 const a={type:'start',mode:m,seed:0};
 if(m==='campaign'){
  if(!connected||socket?.readyState!==1){showModal('<h2>VERBINDUNG</h2><p>Die Online-Runde braucht eine Verbindung. Bitte kurz warten und erneut versuchen.</p><button id="reconnectStart" class="primary">ERNEUT VERSUCHEN</button><button id="connectionMenu" class="secondary">Hauptmenü</button>');$('#reconnectStart').onclick=()=>begin(m);$('#connectionMenu').onclick=menu;return;}
  startRequest=a;awaitingStart='reset';showModal('<h2>AUFS EIS.</h2><p>Deine Runde wird verbunden …</p>');socket.send(JSON.stringify({type:'reset'}));return;
 }
 state=applyAction(setup([pid]),pid,a);awaitingStart=false;closeModal();showScreen('game');syncHUD();how(true);
}
function startCountdown(){
 paused=true;let count=3;const el=$("#float");el.classList.remove('hidden','float-anim');el.innerHTML='<strong>3</strong><small>'+L.stages[state.level-1].toUpperCase()+'</small>';tone(320,.08);
 const tick=()=>{if(screen!=='game')return;count--;if(count>0){el.innerHTML='<strong>'+count+'</strong><small>'+L.stages[state.level-1].toUpperCase()+'</small>';tone(400+count*40,.08);setTimeout(tick,480);}else{paused=false;el.classList.add('hidden');toast('AUFS EIS','DEIN MOMENT',.8);tone(700,.12);}};
 setTimeout(tick,480);
}
function syncHUD(){
 $("#level").innerHTML=String(state.level).padStart(2,'0')+' <small>/ 12</small>';$("#score").textContent=state.score.toLocaleString('de-CH');$("#stageName").textContent=mode==='daily'?L.daily:L.stages[state.level-1];
 $("#attempts").innerHTML=[0,1,2].map(i=>'<span class="attempt '+(i>=state.shots?'used':'')+'"></span>').join('');
 $("#hint").textContent=spectator?'Dieses Spiel ist bereits geöffnet.':L.pull;
}
let toastUntil=0;
function toast(title,sub="",length=.8){const el=$("#float");el.innerHTML='<strong>'+title+'</strong><small>'+sub+'</small>';el.classList.remove('hidden');toastUntil=elapsed+length;$("#announcer").textContent=title+' '+sub;}
function burst(x,y,n=20,color='#f0faff'){
 if(!prefs.motion)return;let added=0;
 for(const p of particles)if(p.life<=0){const a=Math.random()*Math.PI*2,sp=40+Math.random()*180;p.x=x;p.y=y;p.vx=Math.cos(a)*sp;p.vy=Math.sin(a)*sp;p.life=.3+Math.random()*.4;p.max=p.life;p.size=1+Math.random()*3;p.color=color;if(++added>=n)break;}
}
function fire(angle,power){
 if(screen!=='game'||paused||playback||spectator||state.phase!=='aim'||awaitingStart)return;
 if(power<.1)return;
 const old=state.bodies.map(b=>({...b}));
 if(!dispatch({type:'shot',angle,power}))return;
 playback={trace:state.trace,t:0,old,frame:0,events:0};eventCursor=0;
 sound('shot',.85);buzz();$("#power").style.width='0';syncHUD();$("#hint").textContent=L.shoot;
}
function finishShot(){
 playback=null;
 if(mode==='campaign'&&state.score>best){best=state.score;storage.set('scb:best',best);}if(mode==='campaign'&&state.phase==='goal')storage.set('scb:progress',Math.max(storage.get('scb:progress',0),state.level));
 if(state.phase==='goal'){
  const win=mode==='daily'||state.level===12;const points=state.last.points;
  showModal('<p class="eyebrow">'+(win?'Stark gespielt.':'Challenge '+String(state.level).padStart(2,'0')+' geschafft')+'</p><h2>'+(state.last.bank?'ÜBER BANDE.<br>UNHALTBAR.':state.last.hits>=2?'KETTENREAKTION.<br>TOR!':'SAUBER<br>VERSENKT.')+'</h2><div class="result-score">+'+points.toLocaleString('de-CH')+'</div><p class="result-detail">'+state.last.hits+' Checks · '+state.shots+' Versuche übrig'+(state.last.bank?' · Bandenbonus':'')+'</p><div class="rows"><div class="row"><span>Gesamtpunkte</span><b>'+state.score.toLocaleString('de-CH')+'</b></div></div><button class="primary" id="next">'+(win?'NOCH EINE RUNDE':'NÄCHSTE CHALLENGE')+'</button><button class="secondary" id="replay">Schuss nochmals ansehen</button><button class="textbutton" id="resultMenu">Hauptmenü</button>');
  $("#next").onclick=()=>{closeModal();if(win)begin(mode);else{dispatch({type:'next'});syncHUD();startCountdown();}};
  $("#replay").onclick=()=>{closeModal();playback={trace:state.trace,t:0,old:state.bodies.map(b=>({...b})),frame:0,events:0,replay:true};eventCursor=0;};
  $("#resultMenu").onclick=menu;if(win&&mode==='campaign')scoreEntry();
 }else if(state.phase==='failed'){
  showModal('<p class="eyebrow">Das war knapp.</p><h2>NOCH EIN<br>VERSUCH?</h2><p>Ein anderer Winkel kann alles ändern.</p><div class="result-score">'+state.score.toLocaleString('de-CH')+'</div><p class="result-detail">PUNKTE · CHALLENGE '+state.level+'</p><button class="primary" id="again">'+(mode==='training'?'CHALLENGE WIEDERHOLEN':'NEU STARTEN')+'</button><button class="secondary" id="failedMenu">Hauptmenü</button>');
  $("#again").onclick=()=>{closeModal();if(mode==='training'){dispatch({type:'retry'});syncHUD();}else begin(mode);};$("#failedMenu").onclick=menu;if(mode==='campaign')scoreEntry();
 }else {$("#hint").textContent=L.miss;toast('WEITER GEHT’S',state.shots+' VERSUCHE',.9);}
}
function pointerPos(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*380/r.width,y:(e.clientY-r.top)*620/r.height};}
canvas.addEventListener('pointerdown',e=>{
 e.preventDefault();if(paused||playback||screen!=='game'||state.phase!=='aim'||spectator||drag)return;
 const p=pointerPos(e),h=state.bodies[0];if(Math.hypot(p.x-h.x,p.y-h.y)>65){$("#hint").textContent='Berühre deinen schwarz-gelben Spieler.';return;}
 canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,start:p,x:p.x,y:p.y,angle:aimAngle,power:0};unlockAudio();tone(300,.03);
},{passive:false});
canvas.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();const p=pointerPos(e);drag.x=p.x;drag.y=p.y;const dx=drag.start.x-p.x,dy=drag.start.y-p.y;drag.angle=Math.atan2(dy,dx);drag.power=Math.min(1,Math.hypot(dx,dy)/100);aimAngle=drag.angle;$("#power").style.width=(drag.power*100)+'%';$("#hint").textContent=drag.power<.1?'Zurückziehen, bis sich der Kraftbalken füllt.':Math.round(drag.power*100)+' % WUCHT · LOSLASSEN';},{passive:false});
canvas.addEventListener('pointerup',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();const d=drag;drag=null;try{canvas.releasePointerCapture(e.pointerId)}catch{}fire(d.angle,d.power);},{passive:false});
function cancel(){drag=null;$("#power").style.width='0';}
canvas.addEventListener('pointercancel',cancel);canvas.addEventListener('lostpointercapture',cancel);
document.addEventListener('contextmenu',e=>e.preventDefault());
document.addEventListener('touchmove',e=>{if(screen==='game')e.preventDefault();},{passive:false});
addEventListener('keydown',e=>{
 if(e.code==='Escape'){if(!$("#modal").classList.contains('hidden'))closeModal();else pause();return;}
 if(screen!=='game'||paused||playback)return;
 if(['KeyA','KeyD','KeyW','KeyS','Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();
 if(e.code==='KeyA'||e.code==='ArrowLeft')aimAngle-=.025;
 if(e.code==='KeyD'||e.code==='ArrowRight')aimAngle+=.025;
 if(e.code==='KeyW'||e.code==='ArrowUp')keyPower=Math.min(1,keyPower+.05);
 if(e.code==='KeyS'||e.code==='ArrowDown')keyPower=Math.max(.1,keyPower-.05);
 if(e.code==='Space'&&!e.repeat)fire(aimAngle,keyPower);
});
addEventListener('blur',()=>{cancel();if(screen==='game'&&!paused)pause();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){music.pause();if(screen==='game'&&!paused)pause();}else if(prefs.music&&audioReady)music.play().catch(()=>{});});
$("#enter").onclick=()=>{unlockAudio();showScreen('menu');};
$("#skipIntro").onclick=()=>{clearTimeout(introTimer);showScreen('menu');};
$("#play").onclick=()=>begin('campaign');$("#leaderboard").onclick=leaderboard;$("#training").onclick=()=>begin('training');
$("#how").onclick=()=>how(false);$("#settings").onclick=options;$("#pause").onclick=pause;
$("#soundQuick").onclick=()=>{const on=!(prefs.music||prefs.sfx);prefs.music=on;prefs.sfx=on;unlockAudio();};
function rounded(c,x,y,w,h,r){c.beginPath();c.roundRect(x,y,w,h,r);}
function drawStatic(){
 bc.setTransform(2,0,0,2,0,0);bc.clearRect(0,0,380,620);bc.fillStyle='#111923';bc.fillRect(0,0,380,620);
 // Stadium seating: dark architecture, restrained club colour.
 for(let y=6;y<615;y+=9)for(let x=3;x<378;x+=9){if(x>20&&x<360&&y>25&&y<595)continue;const v=(x*7+y*13)%19;bc.fillStyle=v<3?'#8d761d':v<5?'#782d30':v<12?'#38434d':'#202a35';bc.fillRect(x,y,5,4);}
 rounded(bc,17,42,346,549,45);bc.fillStyle='#03070a';bc.fill();rounded(bc,19,42,342,541,43);bc.fillStyle='#f7f7f1';bc.fill();bc.strokeStyle='#6a8799';bc.lineWidth=2;bc.stroke();
 rounded(bc,27,53,326,521,34);bc.fillStyle='#e3eff2';bc.fill();bc.save();bc.clip();
 const gr=bc.createLinearGradient(28,70,352,565);gr.addColorStop(0,'#f0f7f9');gr.addColorStop(.42,'#d5e4e9');gr.addColorStop(.7,'#edf5f5');gr.addColorStop(1,'#c9dce4');bc.fillStyle=gr;bc.fillRect(27,53,326,521);
 bc.globalAlpha=.14;bc.strokeStyle='#7291a2';bc.lineWidth=.5;
 for(let i=0;i<300;i++){const x=28+(i*137)%324,y=64+(i*179)%500;bc.beginPath();bc.moveTo(x,y);bc.quadraticCurveTo(x+12,y-4,x+15+(i%20),y-10-(i%10));bc.stroke();}
 bc.globalAlpha=.6;bc.fillStyle='#a91d35';bc.fillRect(28,313,324,4);bc.fillRect(28,95,324,2);bc.fillRect(28,535,324,2);bc.fillStyle='#267aa6';bc.fillRect(28,208,324,5);bc.fillRect(28,415,324,5);
 bc.strokeStyle='#a82038';bc.lineWidth=1.2;
 for(const y of [159,474])for(const x of [106,274]){bc.beginPath();bc.arc(x,y,40,0,Math.PI*2);bc.stroke();bc.beginPath();bc.arc(x,y,3,0,Math.PI*2);bc.fillStyle='#a82038';bc.fill();bc.fillRect(x-17,y-1,34,2);}
 bc.strokeStyle='#317ea1';bc.beginPath();bc.arc(190,315,47,0,Math.PI*2);bc.stroke();
 bc.fillStyle='#76bfd5';bc.beginPath();bc.arc(190,94,44,0,Math.PI);bc.fill();bc.strokeStyle='#bc2842';bc.stroke();
 bc.globalAlpha=.08;if(img.logo.complete)bc.drawImage(img.logo,147,267,86,96);
 bc.globalAlpha=.1;bc.fillStyle='white';for(const x of [77,280]){bc.beginPath();bc.moveTo(x,60);bc.lineTo(x+16,60);bc.lineTo(x+40,574);bc.lineTo(x+18,574);bc.fill();}
 bc.restore();bc.strokeStyle='#e9c817';bc.lineWidth=5;bc.beginPath();bc.moveTo(24,122);bc.lineTo(24,521);bc.stroke();bc.beginPath();bc.moveTo(356,122);bc.lineTo(356,521);bc.stroke();
 bc.save();bc.translate(16,384);bc.rotate(-Math.PI/2);bc.fillStyle='#101922';bc.font='900 8px Arial';bc.fillText('SC BERN  ·  ICE BREAKERS',0,0);bc.restore();
 bc.save();bc.translate(364,236);bc.rotate(Math.PI/2);bc.fillStyle='#101922';bc.font='900 8px Arial';bc.fillText('DEIN SCHUSS. DEIN MOMENT.',0,0);bc.restore();
 bc.fillStyle='#080d13';bc.fillRect(103,4,174,29);bc.fillStyle='#ffe512';bc.font='900 10px Arial';bc.textAlign='center';bc.fillText('SC BERN   /   ICE BREAKERS',190,23);bc.textAlign='left';
}
function resize(){
 const box=$(".arena-wrap"),r=box.getBoundingClientRect();if(!r.width||!r.height)return;
 const scale=Math.min(r.width/380,r.height/620);canvas.style.width=(380*scale)+'px';canvas.style.height=(620*scale)+'px';
 canvas.width=Math.round(380*scale*Math.min(2,devicePixelRatio));canvas.height=Math.round(620*scale*Math.min(2,devicePixelRatio));
 bg.width=760;bg.height=1240;drawStatic();
}
addEventListener('resize',resize);visualViewport?.addEventListener('resize',resize);
function drawNet(){
 const w=state.goalWidth,x=190-w/2;
 ctx.fillStyle='#60727e';ctx.fillRect(x,35,w,29);ctx.fillStyle='#bacbd0';ctx.fillRect(x+4,37,w-8,24);
 ctx.strokeStyle='#657b88';ctx.lineWidth=.6;
 for(let a=x+5;a<x+w;a+=6){ctx.beginPath();ctx.moveTo(a,37);ctx.lineTo(a,63);ctx.stroke();}
 for(let y=38;y<64;y+=6){ctx.beginPath();ctx.moveTo(x+4,y);ctx.lineTo(x+w-4,y);ctx.stroke();}
 ctx.strokeStyle='#c6273a';ctx.lineWidth=5;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x,65);ctx.lineTo(x,36);ctx.lineTo(x+w,36);ctx.lineTo(x+w,65);ctx.stroke();
 ctx.fillStyle=elapsed-goalTime<1.5?'#ff503e':'#6f2025';ctx.beginPath();ctx.arc(190,29,4,0,Math.PI*2);ctx.fill();
}
function entity(b,x,y,a,t){
 ctx.save();ctx.translate(x,y);
 ctx.fillStyle=b.t==='puck'?'#13253550':'#23384735';ctx.beginPath();ctx.ellipse(3,6,b.r*1.2,b.r*.65,0,0,Math.PI*2);ctx.fill();
 if(b.t==='puck'){
  ctx.fillStyle='#151b24';ctx.beginPath();ctx.ellipse(0,3,8.5,7,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#2a3542';ctx.beginPath();ctx.ellipse(0,0,8.5,7,0,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#819ba9';ctx.lineWidth=1;ctx.stroke();ctx.fillStyle='#ffe512';ctx.fillRect(-2,-2,4,3);
 }else{
  ctx.rotate(a+(b.t==='hero'?Math.PI:0));
  const sprite=img[b.t==='hero'?'skater':b.t],size=b.t==='goalie'?79:73;
  if(sprite.complete&&sprite.naturalWidth)ctx.drawImage(sprite,-size/2,-size/2,size,size);
  else{ctx.fillStyle=b.t==='hero'?'#171a22':'#f1f0e6';ctx.beginPath();ctx.arc(0,0,b.r,0,Math.PI*2);ctx.fill();}
 }
 ctx.restore();
 if(b.t==='hero'&&!playback){ctx.strokeStyle=drag?'#b9a000':'#a08b1590';ctx.lineWidth=1.7;ctx.setLineDash([4,5]);ctx.beginPath();ctx.arc(x,y,30+(prefs.motion?Math.sin(t*3):0),0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);}
}
function drawAim(){
 if(playback||state.phase!=='aim'||paused)return;
 const h=state.bodies[0],a=drag?drag.angle:aimAngle,p=drag?drag.power:keyPower;
 if(!drag&&performance.now()%2000>1400)return;
 if(drag&&p<.05)return;
 let dx=Math.cos(a),dy=Math.sin(a),x=h.x,y=h.y;
 ctx.fillStyle='#8d7c03';const len=drag?45+p*110:52;
 for(let i=12;i<len;i+=9){const px=x+dx*i,py=y+dy*i;if(px<28||px>352||py<63||py>572)break;ctx.globalAlpha=.9-i/len*.5;ctx.beginPath();ctx.arc(px,py,i<30?2.5:1.7,0,Math.PI*2);ctx.fill();}
 ctx.globalAlpha=1;
 if(drag){ctx.strokeStyle='#8c7c1266';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(h.x,h.y);ctx.lineTo(h.x-Math.cos(a)*Math.min(75,p*100),h.y-Math.sin(a)*Math.min(75,p*100));ctx.stroke();}
}
let sampleTime=0,sampleFrames=0,fps=60;
function frame(now){
 const dt=Math.min(.04,(now-last)/1000||.016);last=now;elapsed+=dt;sampleFrames++;sampleTime+=dt;if(sampleTime>.5){fps=Math.round(sampleFrames/sampleTime);sampleFrames=0;sampleTime=0;}
 if(screen==='game'){
  ctx.setTransform(canvas.width/380,0,0,canvas.height/620,0,0);ctx.fillStyle='#080c12';ctx.fillRect(0,0,380,620);ctx.save();
  if(prefs.motion&&shake>0){ctx.translate(Math.sin(now*.11)*shake,Math.cos(now*.13)*shake);shake*=.78;}
  ctx.drawImage(bg,0,0,380,620);drawNet();
  let positions=null;
  if(playback){
   if(!paused)playback.t+=dt;
   const tr=playback.trace,slow=playback.replay?.65:1,ft=playback.t*slow,idx=Math.min(tr.frames.length-1,Math.floor(ft*30)),next=Math.min(tr.frames.length-1,idx+1),fraction=ft*30-idx;
   positions=tr.frames[idx];
   while(!paused&&eventCursor<tr.events.length&&tr.events[eventCursor].t<=ft){
    const e=tr.events[eventCursor++];if(e.k==='check'){sound('check',.7);burst(e.x,e.y,22);shake=prefs.motion?3.8:0;buzz(12);if(e.n>1)toast(e.n+'× CHECK','KETTENREAKTION',.5);}
    if(e.k==='puck'){sound('shot',.5);burst(e.x,e.y,8);}
    if(e.k==='bank'){tone(690,.05);burst(e.x,e.y,10);}
    if(e.k==='goal'){sound('goal',1);goalTime=elapsed;buzz(55);burst(190,80,70,'#ffe512');toast('TOOOR!','SC BERN',1.2);shake=prefs.motion?5:0;}
   }
   for(let i=0;i<state.bodies.length;i++){
    const p=i*3,n=tr.frames[next];const x=positions[p]+(n[p]-positions[p])*Math.min(1,fraction),y=positions[p+1]+(n[p+1]-positions[p+1])*Math.min(1,fraction),a=positions[p+2]+(n[p+2]-positions[p+2])*Math.min(1,fraction);
    if(i===1&&idx>1){ctx.strokeStyle='#688b9d60';ctx.lineWidth=3;ctx.beginPath();for(let j=Math.max(0,idx-5);j<=idx;j++){const f=tr.frames[j];if(j===Math.max(0,idx-5))ctx.moveTo(f[3],f[4]);else ctx.lineTo(f[3],f[4]);}ctx.stroke();}
    entity(state.bodies[i],x,y,a,elapsed);
   }
   if(!paused&&ft>tr.frames.length/30+(tr.goal?1.1:.25)){finishShot();}
  }else{for(const b of state.bodies)entity(b,b.x,b.y,b.a,elapsed);drawAim();}
  for(const p of particles)if(p.life>0){if(!paused){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=.94;p.vy*=.94;}ctx.globalAlpha=Math.max(0,p.life/p.max);ctx.fillStyle=p.color;ctx.fillRect(p.x,p.y,p.size,p.size);}ctx.globalAlpha=1;ctx.restore();
 }
 if(toastUntil&&elapsed>toastUntil){$("#float").classList.add('hidden');toastUntil=0;}
 if(debugEnabled){$("#debug").classList.remove('hidden');$("#debug").textContent=fps+' fps · '+state.bodies.length+' bodies · '+(connected?'saved':'local')+' · r'+state.revision;}
 requestAnimationFrame(frame);
}
setPrefs();Promise.all(images).then(()=>{resize();});requestAnimationFrame(frame);
window.__SCB={get state(){return state},get screen(){return screen},get playing(){return !!playback},get fps(){return fps},begin,fire,closeModal,get connected(){return connected},get assetsReady(){return loaded},get netRevision(){return netRevision}};

function scoreEntry(){
 const form=document.createElement('form');form.className='online-score';const note=document.createElement('p');note.className='result-detail';note.textContent=state.score>roundRecord?'Neuer persönlicher Rekord: '+state.score.toLocaleString('de-CH')+' Punkte.':'Persönlicher Rekord: '+best.toLocaleString('de-CH')+' Punkte.';$('#panel .result-score')?.after(note);form.innerHTML='<label for="entryName">Dein Name in der öffentlichen Bestenliste (freiwillig)</label><div class="entryrow"><input id="entryName" maxlength="20" minlength="2" placeholder="Anzeigename" autocomplete="nickname"><button class="secondary" type="submit">Speichern</button></div><p id="entryStatus" role="status">Gespeichert werden Name, Punkte, erreichte Challenge und Datum.</p>';
 const target=$('#panel .primary');target.before(form);$('#entryName').value=storage.get('scb:name','');
 form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button'),label=$('#entryStatus'),name=$('#entryName').value.trim();if(name.length<2){label.textContent='Bitte mindestens zwei Zeichen eingeben.';return}button.disabled=true;label.textContent='Dein Ergebnis wird gespeichert …';try{const r=await fetch('/api/submit/'+encodeURIComponent(room)+(qa?'?qa=1':''),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:pid,name})});const data=await r.json();if(!r.ok||!data.ok)throw new Error(data.error||'Speichern fehlgeschlagen.');storage.set('scb:name',name);label.textContent=data.rank?'Gespeichert. Dein bester Eintrag: Rang '+data.rank+'.':'Dein bester Eintrag ist gespeichert.';button.textContent='Gespeichert';}catch(e){label.textContent=e.message+' Bitte erneut versuchen.';button.disabled=false;}};
}
async function leaderboard(){
 showModal('<p class="eyebrow">Ice Breakers · Kampagne 2026'+(qa?' · Testmodus':'')+'</p><h2>BESTENLISTE</h2><p class="board-info">Deine beste Kampagne zählt. Bei Gleichstand entscheiden die erreichte Challenge, danach das frühere Ergebnis.</p><div id="boardRows">Bestenliste wird geladen …</div><button class="primary" id="boardClose">ZURÜCK</button><button class="textbutton" id="boardRetry">Neu laden</button>');$('#boardClose').onclick=closeModal;$('#boardRetry').onclick=leaderboard;
 try{const r=await fetch('/api/leaderboard'+(qa?'?qa=1':''),{cache:'no-store'});if(!r.ok)throw new Error();const data=await r.json(),root=$('#boardRows');if(!root)return;root.replaceChildren();if(!data.records.length){root.textContent='Das Eis ist frei. Spiele die erste Kampagne und trage deinen Rekord ein.';return;}data.records.forEach((r,i)=>{const row=document.createElement('div'),name=document.createElement('span'),score=document.createElement('b'),date=document.createElement('small');row.className='board-row';name.textContent=(i+1)+'. '+r.name;score.textContent=r.score.toLocaleString('de-CH');date.textContent='Challenge '+r.floors+' · '+new Date(r.date).toLocaleDateString('de-CH');name.append(date);row.append(name,score);root.append(row)})}catch{if($('#boardRows'))$('#boardRows').textContent='Bestenliste nicht erreichbar. Bitte erneut laden.';}
}
