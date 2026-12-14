import { moves, padDirection, readControls } from './freestyle.js';
import { FreeRide, loadResort, resorts, liftName } from './resort.js';
import { liftKind } from './lifts.js';
import { mountAtlas, drawRadar, colors } from './atlas.js';
import { makeCourse, Run, trails } from './course.js';
import { trailMap } from './map.js';
import { MountainAudio } from './audio.js';
import { View } from './view.js';
import { record, playback } from './ghost.js';
import { Crew, roomCode, cleanCode, cleanName, inviteLink } from './net.js';
import { partyLevel } from './venues.js';
import { Race, raceId, finishOptions, slot, raceTime, ordinal, resumable, COUNTDOWN, ME } from './race.js';

const $ = id => document.getElementById(id);
const audio = new MountainAudio();
const panel = $('panel');
const keys = new Set(), pads={Trick:'',Grab:''};
const touch = [...document.querySelectorAll('#touch button')];
const timeText = t => {
  const cs=Math.round(t*100);
  return Math.floor(cs/6000)+':'+((cs%6000)/100).toFixed(2).padStart(5,'0');
};
const km = c => (c.length/1000).toFixed(2)+' km';
const fmt = score => score.toLocaleString('en-US');
const recordKey = (i,b)=>i+'-'+(b?'board':'ski');
let prefs={};
try { prefs=JSON.parse(localStorage.getItem('haute-trace')) || {}; } catch {}
function save() {
  try { localStorage.setItem('haute-trace',JSON.stringify(prefs)); } catch {}
}

let index=prefs.index??0, board=!!prefs.board, course;
let run, view, mode=0, state='home', previous=0, countdown=0, noticeUntil=0, back;
let samples, best;
let resortId=prefs.resort||'tignes';
const paused=()=>state==='paused';
const active=()=>state==='countdown'||state==='riding';
function choose(i,b) {
  index=prefs.index=i;
  board=prefs.board=b;
  document.body.classList.toggle('board',board);
  $('skis').setAttribute('aria-pressed',!b);
  $('board').setAttribute('aria-pressed',b);
  const resort=resorts[resortId];
  $('resort').textContent=resort.name;
  $('route').textContent=resort.first+'  ·  Mountain map';
  $('trail').setAttribute('aria-label','Mountain map, '+resort.name+', choose resort or start point');
  save();
}
choose(index,board);
$('skis').onclick=()=>choose(index,false);
$('board').onclick=()=>choose(index,true);

function tool(id,icon,label) {
  $(id).querySelector('use').setAttribute('href','#'+icon);
  $(id).setAttribute('aria-label',label);
  $(id).title=label;
}
function mute(value) {
  prefs.mute=value;
  audio.mute(value);
  tool('volume',value?'muted':'sound',value?'Enable sound':'Mute sound');
  save();
}
mute(!!prefs.mute);
$('volume').onclick=()=>mute(!prefs.mute);
if(!document.fullscreenEnabled) $('full').hidden=true;
$('full').onclick=async()=>{
  if(document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
};
document.addEventListener('fullscreenchange',()=>tool('full',document.fullscreenElement?'shrink':'expand',document.fullscreenElement?'Exit full screen':'Full screen'));
window.addEventListener('pointerdown',()=>audio.unlock());
document.addEventListener('click',e=>{ if(e.target.closest('button')) audio.play('click'); },true);
function modal(title,html,close,wide=false) {
  back=close;
  $('content').innerHTML='<h2 id="modal-title">'+title+'</h2>'+html;
  panel.classList.toggle('wide',wide);
  if(!panel.open) panel.showModal();
  panel.scrollTop=0;
  // Open on the main action so Enter does the obvious thing.
  ($('content').querySelector('.action')||$('content').querySelector('input'))?.focus({preventScroll:true});
}
function dismiss() { panel.close(); }
$('dismiss').onclick=()=>back();
panel.oncancel=e=>{e.preventDefault();back();};
panel.onclick=e=>{if(e.target===panel) back();};
const action = (id,name,key) => '<button class="slant action" id="'+id+'"'+(key?' data-hotkey="'+key+'"':'')+'>'+name+'</button>';
const row = (label,value)=>'<div class="record">'+label+'<b>'+value+'</b></div>';

function selectTrail(i=index) {
  const preview=makeCourse(i);
  const list=trails.map((t,j)=> (j%2?'':'<h3>'+t.resort+'</h3>')+
    '<button data-id="'+j+'" class="trail-row '+(i===j?'selected':'')+'" aria-pressed="'+(i===j)+'" style="--color:'+t.color+'"><span><b>'+t.name+'</b><small>'+t.level+'</small></span><span>'+km(t)+'</span></button>').join('');
  modal('Arcade races','<p>Fictional gate courses · <button id="records">View records</button></p><div class="trail-layout"><div class="trail-list">'+list+'</div><div class="map">'+trailMap(preview)+'</div></div>'+
    '<div class="legend"><b>'+preview.name+'</b><span>'+preview.gates.length+' gates</span><span>'+preview.ramps.length+' jumps</span></div>'+action('pick','Start race'),dismiss,true);
  for(const button of panel.querySelectorAll('[data-id]')) button.onclick=()=>{
    selectTrail(+button.dataset.id);
    panel.querySelector('.selected').focus({preventScroll:true});
  };
  $('pick').onclick=()=>{choose(i,board);start(preview);};
  $('records').onclick=()=>records(i);
}
$('trail').onclick=()=>mountainMap();
function mapCredits(id){
  const official=id==='tignes'?'https://www.tignes.net/ski/domaine-skiable/plan-des-pistes':
    'https://www.lesarcs.com/fr/guide-pratique-les-arcs/domaines-et-remontees-mecaniques';
  return `<div class="credits"><a href="${official}" target="_blank" rel="noopener">Official resort map ↗</a> · Routes from <a href="https://www.openskidata.org/" target="_blank" rel="noopener">OpenSkiData</a> /
    <a href="https://openskimap.org/" target="_blank" rel="noopener">OpenSkiMap.org</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL),
    <a href="https://skimap.org/" target="_blank" rel="noopener">Skimap.org</a>, <a href="https://whosonfirst.org/" target="_blank" rel="noopener">Who’s On First</a>, © <a href="https://mapterhorn.com/" target="_blank" rel="noopener">Mapterhorn</a> ·
    Terrain © <a href="https://www.data.gouv.fr/datasets/rge-alti-r" target="_blank" rel="noopener">IGN RGE ALTI®</a> ·
    Buildings and lakes © <a href="https://www.data.gouv.fr/datasets/bd-topo-r" target="_blank" rel="noopener">IGN BD TOPO®</a> ·
    Download <a href="./data/tignes.json" download>Tignes</a> / <a href="./data/les-arcs.json" download>Les Arcs</a> data.
    For gameplay only. Routes and elevation are approximate.</div>`;
}

async function mountainMap(id=resortId){
  const riding=paused(), leave=riding?resume:dismiss;
  const tabs=Object.entries(resorts).map(([key,{name}])=>
    '<button data-resort="'+key+'" aria-pressed="'+(key===id)+'">'+name+'</button>').join('');
  modal('Mountain map','<div class="switcher">'+tabs+'</div><div id="atlas">Loading terrain…</div>'+mapCredits(id),leave,true);
  const target=$('atlas');
  for(const button of panel.querySelectorAll('[data-resort]'))button.onclick=()=>{
    if(!riding){resortId=prefs.resort=button.dataset.resort;choose(index,board);}
    mountainMap(button.dataset.resort);
  };
  let world;
  try {world=await loadResort(id);}
  catch{target.textContent='Map download failed. Select a resort to retry.';return;}
  if(!target.isConnected||!panel.open)return;
  const live=riding && run.course===world;
  mountAtlas(target,world,live?run:null,feature=>start(world,feature),leave);
}

async function startFree(){
  const button=$('start');
  button.disabled=true;
  const label=button.lastChild;
  label.textContent='Loading…';
  let world;
  try{world=await loadResort(resortId);}
  catch{
    if(!panel.open)modal('Map unavailable','<p>Check your connection and try again.</p>',dismiss);
    return;
  }
  finally{button.disabled=false;label.textContent='Free ride';}
  if(state==='home'&&!panel.open)start(world);
}

function rideLift(){
  if(!run?.free||state!=='riding'||(!run.station&&!run.ride)||run.air||run.crash)return;
  clearKeys();run.boardLift();view.reset();hud();
}

let radarTime=-1;
// The hint bar shows the few keys that matter right now.
const k=(...keys)=>keys.map(x=>'<kbd>'+x+'</kbd>').join('');
let hintHtml='';
function hints(standing,available){
  const html=run.crash?k('R')+' Back to the piste':
    available?k('E')+' Ride the lift'+k('←','→')+' Carve':
    standing?k('↑')+' Push off'+k('←','→')+' Turn'+k('M')+' Map':
    !run.piste?k('←','→')+' Carve'+k('Space')+' Jump'+k('R')+' Back to piste':
    k('←','→')+' Carve'+k('↓')+' Brake'+k('Space')+' Jump'+k('Esc')+' Menu';
  if(html!==hintHtml){hintHtml=html;$('hints').innerHTML=html;}
  $('hints').style.opacity=run.time<45||standing||available||!run.piste?1:.7;
}

// First rides: short tips, one at a time, each shown once (Show the tips again resets them).
const touchUI=()=>matchMedia('(max-width:860px),(pointer:coarse)').matches;
const tips=[
  {id:'push',when:()=>!run.speed&&!run.ride&&run.time>1.5,keys:'Press ↑ to push off. Hold it to keep going over flat ground.',touch:'Tap Push to get going. Hold it over flat ground.'},
  {id:'carve',when:()=>run.speed>8&&run.time>4,keys:'← → to turn. Gentle turns carve and keep your speed, hard ones skid and slow you down.',touch:'Hold ‹ › to turn. Gentle turns carve, hard ones skid and slow you down.'},
  {id:'brake',when:()=>run.speed>24,keys:'Going fast? Hold ↓ to brake.',touch:'Going fast? Hold Brake.'},
  {id:'lift',when:()=>!!run.station&&!run.ride,keys:'You are at a lift. Press E to ride it to the top.',touch:'You are at a lift. Tap Ride to go up.'},
  {id:'powder',when:()=>!run.piste&&run.speed>4&&run.time>6,keys:'Off piste the powder is deep and slow. R takes you back to the nearest piste.',touch:'Off piste the powder is deep and slow. Steer back to a marked piste.'},
  {id:'jump',when:()=>run.time>35&&run.piste,keys:'Hold Space to charge a jump, then Z or X with an arrow for a trick.',touch:'Hold Jump to charge, then drag Trick or Grab for a trick.'},
  {id:'map',when:()=>run.time>60,keys:'M opens the mountain map. Pick any lift or piste to go there.',touch:'Tap the map to go to any lift or piste.'},
  {id:'friends',when:()=>run.time>90&&crew.status==='offline',keys:'Press F to ride with friends, then J to race them.',touch:'Pause, then Ride with friends to invite people.'},
  {id:'venue',when:()=>venueNear(),text:()=>{const v=venueNear();return v.name+' is a real '+(v.kind==='party'?'après-ski bar':'mountain restaurant')+' in '+course.name+'.';}},
];
let tipUntil=0,tipNext=0,venueCheck=0,venueSeen=null;
function venueNear(){
  if(run.time>=venueCheck){
    venueCheck=run.time+1;
    venueSeen=course.venues?.find(v=>Math.hypot((v.terrace??v).x-run.x,(v.terrace??v).z-run.z)<70)||null;
  }
  return venueSeen;
}
function coach(){
  const box=$('coach'), now=clock();
  if(now<tipUntil)return;
  box.hidden=true;
  if(now<tipNext||state!=='riding'||race?.joined)return;
  const seen=prefs.tips||=[];
  const tip=tips.find(t=>!seen.includes(t.id)&&t.when());
  if(!tip)return;
  seen.push(tip.id);save();
  $('coach-text').textContent=tip.text?tip.text():touchUI()?tip.touch:tip.keys;
  box.hidden=false;
  tipUntil=now+7;tipNext=now+13;
}
$('coach').onclick=()=>{tipUntil=0;$('coach').hidden=true;};

// A new personal top speed is announced once you slow down from it.
let towersPassed=0, fastest=0;
function topSpeed(){
  const kmh=run.speed*3.6, best=Math.max(prefs.topSpeed||60,fastest);
  if(!run.ride&&kmh>best+1)fastest=kmh;
  else if(fastest&&kmh<fastest-12){
    prefs.topSpeed=Math.round(fastest);save();fastest=0;
    signal('trick','Top speed '+prefs.topSpeed+' km/h','Your fastest yet');
  }
}

function freeHud(){
  const {piste,station,ride,altitude}=run;
  const lift=ride?.lift||station;
  const standing=!run.speed&&!ride&&!run.crash&&!run.air&&!run.charge;
  const available=!!lift&&!run.air&&!run.crash;
  const name=ride?liftName(course,ride.lift):piste?piste.name||'On piste':'Off piste';
  $('location').textContent=name;
  $('where').style.borderColor=ride?'#ffbf30':colors[piste?.level]||'#f5f5f5';
  $('elevation').textContent=Math.round(altitude)+' m';
  if(ride){
    // What you are riding, from the real lift data, and how long to the top.
    const kind=liftKind(ride.lift);
    $('area').textContent=kind.code+(kind.seats&&!kind.cabin?' · '+kind.seats+' seats':'')+' · '+Math.ceil((1-ride.t)*ride.seconds)+' s to the top';
    const passed=ride.lift.towers?.filter(t=>t<ride.t).length||0;
    if(passed>towersPassed&&!ride.lift.underground)audio.play('tower');
    towersPassed=passed;
  }else{
    $('area').textContent=course.name;
    towersPassed=0;
  }
  topSpeed();
  $('progress').hidden=!ride;
  if(ride)$('distance').style.width=ride.t*100+'%';
  $('board-lift').hidden=!available;
  if(available)$('board-label').textContent=ride?'Skip to top':'Ride '+liftName(course,lift);
  $('push').hidden=!standing;
  $('combo').textContent=run.score?fmt(run.score)+' PTS':'';
  hints(standing,available);
  coach();
  touch[3].textContent=standing?'Push':'Tuck';
  document.body.classList.toggle('on-lift',!!ride);
  if(run.time>=radarTime){
    const marks=view.others.map(o=>({x:o.state.x,z:o.state.z,color:o.color}));
    if(race && !race.dismissed && race.resort===course.id && (race.joined||race.open(clock())))marks.push({x:race.fx,z:race.fz,color:0xffffff,finish:true});
    drawRadar($('radar'),course,run,marks);
    radarTime=run.time+.09;
  }
}
$('board-lift').onclick=rideLift;

// Ride with friends: a shared room code puts everyone on the same mountain.
const crew=new Crew({onChange:crewHud,onNotice:text=>notice(text,'Ride with friends'),onRace,
  onPeer:inviteRider,onPeerLeave:removeRider,onLeave:leaveRace});
const clock=()=>performance.now()/1000;
const myName=()=>cleanName(prefs.name)||'Rider';
function notice(text,sub){
  if(state==='riding'&&run)signal('click',text,sub);
  crewHud();
}

// Friend races: one rider calls a race to a lift base below them, everyone who
// joins lines up at the start and the countdown runs on every device.
let race=null, lastCount=0;
function inviteRider(id){
  const now=clock();
  if(race?.slot===0 && race.open(now))crew.sendRace(race.invite(id,now),id);
}
function removeRider(id){
  if(race?.remove(id))showResults(true);
}
// Messages are keyed by the sender's stable user ID; names are display text.
function onRace(m,from){
  const now=clock();
  if(typeof from!=='string'||!from)return;
  if(m.t==='start'){
    if(!Race.valid(m)||race?.id===m.id)return;
    if(race?.joined && race.finished===null && !race.open(now))return;
    race=new Race(m,now);
    race.add(from,m.by);
    notice(race.by+' called a race to '+race.name,'Press J to join · starts in '+Math.ceil(race.countdown(now))+' s');
    return;
  }
  if(!race||m.id!==race.id)return;
  if(m.t==='join'){race.add(from,m.name);showResults(true);}
  else if(m.t==='leave')removeRider(from);
  else if(m.t==='result' && race.result(from,+m.time,m.name)){
    notice(race.riders.get(from).name+' finished '+ordinal(race.place(from)),raceTime(+m.time));
    showResults(true);
  }
}
// Any jump that isn't skiing (map start, Go to, restart, resort change, menu)
// ends your run in a race that has started or is counting down.
function withdraw(){
  if(!race?.withdraw())return;
  crew.sendRace?.({t:'leave',id:race.id});
  lastCount=0;
  // After the move: start() clears the callout as it builds the new scene.
  setTimeout(()=>notice('You left the race','Moving ends your run'),0);
}
function callRace(option){
  withdraw();
  callRaceFrom({...option,resort:course.id,x:run.x,z:run.z,yaw:Math.atan2(option.fx-run.x,run.z-option.fz)});
}
async function joinRace(){
  const pending=race;
  if(!pending?.open(clock())||pending.joined)return;
  let world;
  try{world=await loadResort(pending.resort);}catch{return;}
  if(race!==pending||!race.open(clock())||race.joined)return;
  if(!resumable(state,run,course,world,view?.scene))start(world);
  race.add(ME,myName());
  race.joined=true;lastCount=0;
  $('callout').textContent=$('sub').textContent='';noticeUntil=0;
  const p=slot(race);
  run.place(p.x,p.z,p.yaw);
  view.reset();
  crew.sendRace?.({t:'join',id:race.id,name:myName()});
  if(panel.open)resume();
}
function leaveRace(){
  if(!race)return;
  if(race.joined&&race.finished===null)crew.sendRace?.({t:'leave',id:race.id});
  race=null;
  lastCount=0;
  resultsOpen=false;
}
function raceMenu(){
  const options=finishOptions(course,run.x,run.z,run.altitude);
  const list=options.map((o,i)=>'<button class="trail-row" data-finish="'+i+'" data-hotkey="'+(i+1)+'"><span><b></b><small>'+
    Math.round(o.drop)+' m drop</small></span><span>'+(o.distance/1000).toFixed(1)+' km</span></button>').join('');
  modal('Race friends','<p>Pick a lift base below you as the finish. Everyone in your room gets '+COUNTDOWN+' seconds to join, then you all start together from here. Any line counts.</p>'+
    (options.length?'<div class="trail-list">'+list+'</div>':'<p class="caption">No lift base below you within 3.5 km. Ride a lift up first.</p>')+
    (crew.status==='offline'?'<p class="caption">You are not in a room, so this is a race against the clock. Open Ride with friends to invite people.</p>':''),pauseMenu);
  panel.querySelectorAll('[data-finish]').forEach(b=>{
    const o=options[+b.dataset.finish];
    b.querySelector('b').textContent=o.name;
    b.onclick=()=>callRace(o);
  });
}
let resultsOpen=false;
function showResults(refresh=false){
  if(refresh && !(resultsOpen && $('race-results')))return;
  if(!race)return;
  if(!refresh){clearKeys();state='paused';audio.update({active:false});}
  resultsOpen=true;
  const close=()=>{resultsOpen=false;resume();};
  const rematch=race.finished!==null||race.done()||race.withdrawn;
  modal('Race to '+race.name.replace(/[<&>]/g,''),'<div id="race-results"></div>'+
    (rematch?action('rematch','Rematch','R'):action('race-close','Keep riding'))+
    '<div class="actions">'+(rematch?'<button id="race-new" class="secondary" data-hotkey="N">New race</button>':'')+
    '<button id="race-leave" class="secondary">'+(rematch?'Keep riding':'Leave race')+'</button></div>',close);
  const box=$('race-results');
  race.standings().forEach((r,i)=>{
    const row=document.createElement('div'), pos=document.createElement('b'), who=document.createElement('span'), t=document.createElement('span');
    row.className='standing'+(r.id===ME?' me':'');
    pos.textContent=r.time===null?'–':String(i+1);
    who.textContent=r.name;
    t.textContent=r.time===null?'racing…':raceTime(r.time);
    if(r.time!==null && i)t.append(Object.assign(document.createElement('small'),{textContent:'  +'+(r.time-race.standings()[0].time).toFixed(2)}));
    row.append(pos,who,t);
    box.append(row);
  });
  if(rematch)$('rematch').onclick=()=>{
    const old=race;
    resultsOpen=false;
    race=null;
    callRaceFrom(old);
  };
  else $('race-close').onclick=close;
  if(rematch)$('race-new').onclick=()=>{resultsOpen=false;race.dismiss();raceMenu();};
  $('race-leave').onclick=()=>{if(rematch)race.dismiss();else leaveRace();close();};
}
function callRaceFrom(old){
  const now=clock();
  race=new Race({id:raceId(),by:myName(),resort:old.resort,x:old.x,z:old.z,yaw:old.yaw,lift:old.lift,
    name:old.name,fx:old.fx,fz:old.fz,startsIn:COUNTDOWN},now);
  for(const id of crew.riders.keys())inviteRider(id);
  joinRace();
}
let raceLabel='';
function raceHud(){
  const chip=$('race-chip'), now=clock();
  let text='', call=false;
  if(race && run?.free && !race.dismissed){
    const holding=race.joined&&race.open(now);
    if(!race.joined && race.open(now)){text='🏁 '+race.by+': race to '+race.name+' · '+Math.ceil(race.countdown(now))+' s · J to join';call=true;}
    else if(holding)text='🏁 Starts in '+Math.ceil(race.countdown(now))+' s';
    else if(race.joined && race.finished===null)text='🏁 '+raceTime(race.elapsed(now))+' · '+Math.round(race.left(run.x,run.z))+' m to '+race.name;
    else if(race.finished!==null && now-race.startAt-race.finished<45)text='🏁 '+ordinal(race.place(ME))+' · '+raceTime(race.finished);
    else if(!race.joined && race.elapsed(now)>600)race=null;
  }
  if(text!==raceLabel){raceLabel=text;$('race-text').textContent=text;}
  chip.hidden=!text;
  chip.classList.toggle('call',call);
}
$('race-chip').onclick=()=>{
  if(race && !race.joined && race.open(clock()))joinRace();
  else if(race){ if(active())pauseMenu(); showResults(); }
};
function raceFrame(){
  if(!race?.joined)return false;
  const now=clock();
  if(race.open(now)){
    const n=Math.ceil(race.countdown(now));
    if(n!==lastCount && n<=5)signal('count',String(n),'Race to '+race.name);
    lastCount=n;
    run.speed=0;
    return true;
  }
  if(lastCount){lastCount=0;signal('start','Go!','Race to '+race.name);}
  const time=race.cross(run,now);
  if(time!==null){
    race.result(ME,time);
    crew.sendRace?.({t:'result',id:race.id,name:myName(),time});
    audio.play('finish');
    signal('trick','Finish · '+raceTime(time),ordinal(race.place(ME))+' · Race to '+race.name);
    setTimeout(()=>{ if(race?.finished===time && state==='riding')showResults(); },2200);
  }
  return false;
}
function crewHud(){
  const chip=$('crew-chip'), live=crew.status!=='offline';
  chip.hidden=!live;
  chip.classList.toggle('alone',!crew.size);
  $('crew-text').textContent=crew.status==='connecting'?'Connecting…':
    crew.size?(crew.size+1)+' riding · '+crew.code:'Room '+crew.code+' · waiting';
  const list=$('crew-list');
  if(list)fillCrew(list);
}
function fillCrew(list){
  list.replaceChildren();
  for(const f of crew.list()){
    const row=document.createElement('div'), dot=document.createElement('i'), text=document.createElement('span');
    row.className='mate';
    dot.style.background='#'+crew.color(f.id).toString(16).padStart(6,'0');
    const where=f.resort?resorts[f.resort]?.name||f.resort:'In the menu';
    text.append(f.name);
    const small=document.createElement('small');
    small.textContent=where+(f.state?.l>=0?' · on a lift':'');
    text.append(small);
    row.append(dot,text);
    if(f.resort&&f.state){
      const go=document.createElement('button');
      go.textContent='Go to';
      go.onclick=()=>goTo(f.id);
      row.append(go);
    }
    list.append(row);
  }
  if(!list.children.length){
    const empty=document.createElement('p');
    empty.className='caption';
    empty.textContent=crew.status==='online'?'Nobody else is here yet. Send them the invite link.':'';
    list.append(empty);
  }
}
function friends(){
  const leave=paused()?pauseMenu:dismiss, live=crew.status!=='offline';
  modal('Ride with friends','<p>Everyone with the same room code rides the same mountain and sees each other live. Free ride only.</p>'+
    '<label class="field">Your name<input id="crew-name" maxlength="16" autocomplete="nickname" enterkeyhint="next"></label>'+
    '<label class="field">Room code<input id="crew-code" maxlength="12" autocapitalize="characters" spellcheck="false" enterkeyhint="go"></label>'+
    '<div id="crew-status" class="caption"></div><div id="crew-list"></div>'+
    action('crew-join',live?'Switch room':'Join room')+
    '<div class="actions"><button id="crew-copy" class="secondary" data-hotkey="C">Copy invite link</button>'+
    (live?'<button id="crew-leave" class="secondary" data-hotkey="L">Leave room</button>':'<button id="crew-new" class="secondary" data-hotkey="N">New code</button>')+'</div>',leave);
  const name=$('crew-name'), code=$('crew-code'), status=$('crew-status');
  name.value=prefs.name||'';
  code.value=crew.code||prefs.room||roomCode();
  fillCrew($('crew-list'));
  const say=text=>{status.textContent=text;};
  async function join(){
    const n=cleanName(name.value), c=cleanCode(code.value);
    if(!n){say('Add your name so friends know who you are.');name.focus();return;}
    if(!c){say('Enter a room code.');code.focus();return;}
    prefs.name=n;prefs.room=c;save();
    say('Joining room '+c+'…');
    let joined;
    try{joined=await crew.join(c,n);}
    catch{ if(status.isConnected)say('Could not connect. Check your connection and try again.'); return; }
    // A Leave or another join while this one loaded cancels it quietly.
    if(!joined||crew.code!==c||crew.status!=='online'||!status.isConnected)return;
    friends();
    $('crew-status').textContent='In room '+c+'. Start a free ride to see each other.';
  }
  $('crew-join').onclick=join;
  code.onkeydown=e=>{if(e.key==='Enter')join();};
  name.onkeydown=e=>{if(e.key==='Enter')code.focus();};
  $('crew-copy').onclick=async()=>{
    const c=cleanCode(code.value)||roomCode(), link=inviteLink(c);
    code.value=c;
    try{
      if(navigator.share&&matchMedia('(pointer:coarse)').matches)await navigator.share({title:'Haute Trace',text:'Ride with me in Haute Trace',url:link});
      else{await navigator.clipboard.writeText(link);say('Invite link copied.');}
    }catch{say(link);}
  };
  if(live)$('crew-leave').onclick=()=>{crew.leave();if($('crew-name'))friends();};
  else $('crew-new').onclick=()=>{code.value=roomCode();};
}
async function goTo(id){
  const f=crew.list().find(r=>r.id===id);
  if(!f?.resort||!f.state)return;
  let world;
  try{world=await loadResort(f.resort);}catch{return;}
  withdraw();
  if(!resumable(state,run,course,world,view?.scene))start(world);
  const {x,z,heading}=f.state;
  // Arrive a few metres behind them, facing the same way.
  run.place(x-Math.sin(heading)*6,z+Math.cos(heading)*6,heading);
  view.reset();
  if(panel.open)resume();
}
$('friends').onclick=friends;
$('crew-chip').onclick=()=>{if(active())pauseMenu();friends();};
{
  const invited=cleanCode(new URLSearchParams(location.search).get('ride'));
  if(invited){prefs.room=invited;save();history.replaceState(null,'',location.pathname);friends();}
}
$('mini').onclick=map;
$('push').onclick=()=>{if(state==='riding')run.speed=6;};


function help(){
  const controls=[['Carve','← →','A D'],['Push or tuck','↑','W'],['Brake','↓','S'],['Charge, release to jump','Space'],['Trick + arrows','Z'],['Grab + arrows','X'],['Board lift or skip ride','E'],['Camera or map','C','M'],['Back to the piste or pause','R','Esc'],['Ride with friends or race them','F','J'],['This guide','H']];
  const guide=controls.map(([name,...buttons])=>'<div class="control">'+name+'<span>'+buttons.map(s=>'<kbd>'+s+'</kbd>').join('')+'</span></div>').join('');
  const table=Object.values(moves).map(([arrow,trick,deck,skis])=>
    '<tr><td>'+arrow+'</td><td>'+trick+'</td><td>'+(board?deck:skis)+'</td></tr>').join('');
  const leave=paused()?pauseMenu:dismiss;
  modal('How to play',`<div class="play-guide">
    <div><p>Push off and steer across the slopes. Hold W over flat ground. Yellow dots on your map mark lift bases. Get within 45 m to board.</p>
    ${guide}<p>Press C for a helmet view. Keep pressing to cycle through close, wide and chase views.</p></div>
    <div><h3>In the air</h3>
    <p>Hold Space to build height. Pick a move while charging or in the air. Release Space to launch. Charge fully for diagonal tricks.</p>
    <table><thead><tr><th>Arrows</th><th>Z · Trick</th><th>X · Grab</th></tr></thead><tbody>${table}</tbody></table>
    <p>Combine moves by pressing Z + ←, then X + ↑ for a left 360 with a nose grab. Land upright to score.</p>
    <p><b>Touch</b> · Hold Jump and drag Trick or Grab in any direction. Release Jump to take off.</p>
    <h3>With friends</h3>
    <p>Press F, or With friends on the main menu, and send the invite link. Everyone with the same room code rides the same mountain. Press J to race: pick a lift below you as the finish, and everyone gets 15 seconds to join.</p>
    <h3>On the mountain</h3>
    <p>Restaurants and après-ski bars are the real ones, where they really are. In menus, the letter on a button is its shortcut, and the arrow keys move between buttons.</p></div>
    </div>`+action('okay','Got it')+'<div class="actions"><button id="tips-again" class="secondary">Show the tips again</button></div>',leave,true);
  $('okay').onclick=leave;
  $('tips-again').onclick=()=>{prefs.tips=[];save();$('tips-again').textContent='Tips will show on your next ride';};
}

$('help').onclick=help;
$('arcade').onclick=()=>selectTrail();
function records(selected){
  modal('Records','<p>Your highest score and fastest time on this device.</p>'+
    trails.map((t,i)=>'<h3>'+t.resort+' · '+t.name+'</h3>'+[false,true].map(b=>{
      const r=prefs[recordKey(i,b)];
      return row(b?'Snowboarder':'Skier',r?fmt(r.score)+' pts  ·  '+timeText(r.time):'—');
    }).join('')).join('')+action('done','Back'),()=>selectTrail(selected));
  $('done').onclick=back;
}

function clearKeys(){
  keys.clear();
  pads.Trick=pads.Grab='';
  touch.forEach(button=>button.classList.remove('pressed'));
}
function home(){
  withdraw();
  dismiss(); clearKeys(); state='home';
  audio.update({active:false});
  document.body.classList.remove('playing','free','on-lift');
  $('home').hidden=false; $('race').hidden=true;
  view?.dispose();
}
function start(selected,feature) {
  withdraw();
  course=selected;
  dismiss(); clearKeys();
  if(!view) {
    try { view=new View($('game'),$('sky')); }
    catch {
      modal('Graphics unavailable','<p>Enable WebGL 2 and hardware acceleration in your browser, then reload to ride.</p>',dismiss);
      return;
    }
  }
  if(!view.scene || run.course!==course || run.board!==board) view.load(course,board);
  else view.reset();
  run=course.free?new FreeRide(course,board,signal,feature):new Run(course,board,signal);
  samples=[];
  best=!run.free && prefs[recordKey(index,board)]?.samples;
  if(run.free){
    radarTime=-1;
    resortId=prefs.resort=course.id;
    choose(index,board);
  }else record(samples,run);
  $('home').hidden=true; $('race').hidden=false;
  document.body.classList.add('playing');
  document.body.classList.toggle('free',!!run.free);
  document.body.classList.remove('on-lift');
  $('progress').hidden=false;
  $('callout').textContent=$('sub').textContent='';
  touch[3].textContent='Tuck';
  document.activeElement?.blur();
  state=run.free?'riding':'countdown'; countdown=run.free?0:3; previous=performance.now(); noticeUntil=0;
  if(!run.free)signal('count','3',course.resort+'  /  '+course.name);
  hud();
  view.draw(run,0,mode);
}
$('start').onclick=startFree;
function resume(){
  dismiss(); clearKeys(); document.activeElement?.blur();
  state=countdown>0?'countdown':'riding'; previous=performance.now();
}
function pauseMenu(){
  if(!active()&&!paused())return;
  clearKeys(); state='paused'; audio.update({active:false});
  modal('Paused','<p>'+(run.free?course.name+' · Free ride':course.resort+' · '+course.name)+' · '+(board?'Snowboarder':'Skier')+'</p>'+
    action('resume','Resume','Esc')+'<div class="actions">'+(run.free?'<button id="crew-open" class="secondary" data-hotkey="F">'+(crew.status==='offline'?'Ride with friends':'Friends ('+crew.size+')')+'</button>'+
      (race&&!race.joined&&race.open(clock())?'<button id="race-join" class="secondary" data-hotkey="J">Join race</button>':
       race&&!race.dismissed&&(race.joined||race.withdrawn)?'<button id="race-view" class="secondary" data-hotkey="J">'+(race.finished===null&&!race.withdrawn?'Race standings':'Race results')+'</button>':
       '<button id="race-call" class="secondary" data-hotkey="J">Race friends</button>'):'')+'<button id="restart" class="secondary" data-hotkey="R">Restart</button><button id="run-map" class="secondary" data-hotkey="M">Open map</button><button id="controls" class="secondary" data-hotkey="H">How to play</button><button id="quit" class="secondary" data-hotkey="Q">Main menu</button></div>'+
    (best?'<button id="toggle-ghost" class="record" data-hotkey="G">Personal best ghost <b>'+(prefs.hideGhost?'Off':'On')+'</b></button>':''),resume);
  if(best) $('toggle-ghost').onclick=()=>{
    prefs.hideGhost=!prefs.hideGhost;
    $('toggle-ghost').lastChild.textContent=prefs.hideGhost?'Off':'On';
    save();
  };
  $('resume').onclick=resume; $('restart').onclick=()=>start(course,run.start); $('quit').onclick=home;
  $('run-map').onclick=map; $('controls').onclick=help;
  if(run.free){
    $('crew-open').onclick=friends;
    if($('race-join'))$('race-join').onclick=joinRace;
    if($('race-view'))$('race-view').onclick=()=>showResults();
    if($('race-call'))$('race-call').onclick=raceMenu;
  }
}
function map(){
  if(!paused()) pauseMenu();
  if(run.free)return mountainMap();
  modal(course.name,'<div class="map">'+trailMap(course,run)+'</div><div class="legend"><span>'+Math.round(course.length-run.s)+' m left</span><span>'+run.hits+'/'+course.gates.length+' gates</span></div>'+action('resume','Resume'),pauseMenu);
  $('resume').onclick=resume;
}
$('stop').onclick=pauseMenu;
function finish() {
  state='finished'; clearKeys(); audio.update({active:false});
  const key=recordKey(index,board), old=prefs[key];
  const high=!old||run.score>old.score, fast=!old||run.time<old.time;
  prefs[key]={score:Math.max(run.score,old?.score||0),time:Math.min(run.time,old?.time||Infinity),
    samples:fast ? samples : best};
  save();
  modal('Finish','<div class="caption">'+course.resort+'  /  '+course.name+'</div><p class="total">'+fmt(run.score)+' pts</p>'+
    (high||fast?'<p class="caption">'+(high?'New high score':'New fastest time')+'</p>':'')+
    row('Time',timeText(run.time))+row('Gates',run.hits+' / '+course.gates.length)+row('Speed bonus','+'+fmt(run.bonus))+
    row('Top speed',Math.round(run.topSpeed*3.6)+' km/h')+row('Falls',run.falls)+
    action('again','Ride again')+'<div class="actions"><button class="secondary" id="quit">Main menu</button><button class="secondary" id="other">Change trail</button></div>',home);
  $('again').onclick=()=>start(course); $('quit').onclick=home; $('other').onclick=()=>{home();selectTrail();};
}
// Phones buzz on impacts. Android only; other browsers have no vibrate().
const buzz={land:18,trick:[20,40,30],crash:[70,40,90]};
function signal(name,text='',sub=''){
  audio.play(name);
  if(buzz[name]&&touchUI()&&!run?.ride)navigator.vibrate?.(buzz[name]);
  if(name==='finish') return finish();
  if(!text)return;
  $('messages').classList.toggle('notice',name!=='count'&&name!=='start');
  $('callout').textContent=text;
  $('sub').textContent=sub;
  noticeUntil=run.time+(name==='trick'?1.65:.96);
}
function changeCamera(){
  if(run?.ride?.lift.underground)return;
  mode=(mode+1)%4;
  if(state==='riding')signal('click',['Chase','Helmet','Close','Wide'][mode]);
}
$('view').onclick=changeCamera;
function hud(){
  $('view').hidden=!!run.ride?.lift.underground;
  if(run.time>noticeUntil) { $('callout').textContent=''; $('sub').textContent=''; }
  $('charge').style.width=run.charge*100+'%';
  const preparing=run.air>0||run.charge>0;
  $('aerial').hidden=!preparing;
  if(preparing){
    $('move').textContent=run.moveName||(run.air?'Airborne':'Release to jump');
    $('hang').textContent=run.air?run.airTime.toFixed(1)+' s':Math.round(run.charge*100)+'%';
  }
  $('hints').hidden=preparing;
  $('speedometer').style.setProperty('--velocity',Math.min(100,run.speed*3)+'%');
  $('speedometer').dataset.pace=run.speed>=100/3.6?'fast':run.speed>=80/3.6?'quick':'';
  $('clock').textContent=timeText(run.time);
  $('speed').textContent=Math.round(run.speed*3.6);
  if(run.free)return freeHud();
  $('gates').textContent=run.hits+'/'+course.gates.length;
  $('score').textContent=fmt(run.score);
  $('distance').style.width=run.s*100/course.length+'%';
  $('combo').textContent=run.streak<2?'':Math.min(5,run.streak)+'× STREAK';
  $('hints').style.opacity=run.time>7?0:1;
}

const keyNames={ArrowLeft:'Left',ArrowRight:'Right',ArrowUp:'Up',ArrowDown:'Down',
  KeyA:'A',KeyD:'D',KeyW:'W',KeyS:'S',Space:'Space',KeyX:'Grab',KeyG:'Grab',
  KeyZ:'Trick',KeyT:'Trick',KeyQ:'Back',KeyE:'Front'};
function press(key){
  if(race?.joined && race.open(clock()))return;
  if(run.free && key==='Front' && !run.air)return rideLift();
  if(run.free && !run.speed && !run.ride && !run.crash && !run.air &&
     (key==='W'||key==='Up'&&!keys.has('Trick')&&!keys.has('Grab')))run.speed=4;
  keys.add(key);
  if(key==='Space' && state==='riding' && !run.air && !run.crash && !run.ride && (run.free||run.speed>=5)){
    run.previousJump=true; run.charge=Math.max(run.charge,.01);
  }
  run.arm(readControls(keys,pads));
}

// Menus: a letter clicks the button that shows it (data-hotkey), and the
// arrows move between buttons. Typing in a field is left alone.
function menuKey(e){
  if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||$('atlas')||e.repeat)return false;
  const shown=[...panel.querySelectorAll('button,input,a[href]')].filter(b=>!b.disabled&&b.offsetParent!==null);
  const hot=shown.find(b=>b.dataset.hotkey && b.dataset.hotkey!=='Esc' && b.dataset.hotkey.toUpperCase()===e.key.toUpperCase());
  if(hot){hot.click();return true;}
  const step={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1}[e.key];
  if(!step)return false;
  const i=shown.indexOf(document.activeElement);
  shown[i<0?0:(i+step+shown.length)%shown.length]?.focus();
  return true;
}
window.addEventListener('keydown',e=>{
  if(panel.open && e.code==='KeyM' && $('atlas') && !e.repeat && e.target.tagName!=='SELECT'){back();return;}
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  if(panel.open){ if(menuKey(e))e.preventDefault(); return; }
  audio.unlock();
  if(state==='home'){
    const focused=document.activeElement!==document.body;
    if(e.code==='Enter'&&!focused) startFree();
    else if(e.code==='ArrowLeft'||e.code==='ArrowRight') choose(index,e.code==='ArrowRight');
    else if(e.code==='KeyM')mountainMap();
    else if(e.code==='KeyH')help();
    else if(e.code==='KeyF')friends();
    else if(e.code==='KeyA')$('arcade').click();
    return;
  }
  if(!active())return;
  if(keyNames[e.code]){
    e.preventDefault();
    if(!e.repeat)press(keyNames[e.code]);
  }
  if(e.repeat)return;
  if(e.code==='Escape'||e.code==='KeyP'){
    e.preventDefault();
    pauseMenu();
  }
  if(e.code==='KeyC')changeCamera();
  if(e.code==='KeyF'&&run.free){pauseMenu();friends();}
  if(e.code==='KeyH'){pauseMenu();help();}
  // J joins an open call, otherwise opens Race friends.
  if(e.code==='KeyJ'&&run.free){
    if(race&&!race.joined&&race.open(clock()))joinRace();
    else if(!race?.joined||race.finished!==null){pauseMenu();raceMenu();}
  }
  if(e.code==='KeyM')map();
  if(e.code==='KeyR'&&state==='riding'){run.recover();view.reset();}
});
window.addEventListener('keyup',e=>keys.delete(keyNames[e.code]));
for(const button of touch){
  const key=button.dataset.key, pad=key==='Trick'||key==='Grab';
  let origin;
  button.onpointerdown=e=>{
    e.preventDefault();button.setPointerCapture(e.pointerId);
    if(pad)origin=[e.clientX,e.clientY];
    else press(key);
    button.classList.add('pressed');
  };
  if(pad)button.onpointermove=e=>{
    if(!origin)return;
    pads[key]=padDirection(e.clientX-origin[0],e.clientY-origin[1]);
    button.textContent=moves[pads[key]]?.[0]||key;
    run.arm(readControls(keys,pads));
  };
  button.onlostpointercapture=()=>{
    keys.delete(key);
    if(pad){
      if(origin && !pads[key])run.arm(key==='Grab'?{grabDir:'right'}:{trickDir:'left'});
      origin=null;pads[key]='';button.textContent=key;
    }
    button.classList.remove('pressed');
  };
}
window.addEventListener('blur',()=>{if(active())pauseMenu();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&active())pauseMenu();});

const snow=$('flurry').getContext('2d');
const flakes=Array.from({length:95},()=>[Math.random(),Math.random(),Math.random()*1.7+.35]);
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
function resize(){
  snow.canvas.width=innerWidth; snow.canvas.height=innerHeight;
  view?.resize();
  if(view?.scene&&!active())view.draw(run,0,mode);
}
window.addEventListener('resize',resize);
resize();
function flurry(t){
  if(reduceMotion.matches)return;
  snow.clearRect(0,0,innerWidth,innerHeight);
  snow.fillStyle='#fffcf2aa';
  snow.beginPath();
  for(let [x,y,r] of flakes){
    const px=(x*innerWidth+t*.018*r+Math.sin(y*12+t*.0009)*6)%innerWidth;
    const py=(y*innerHeight+t*.028*r)%innerHeight;
    snow.moveTo(px+r,py);
    snow.arc(px,py,r,0,Math.PI*2);
  }
  snow.fill();
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt=Math.max(0,Math.min(.1,(now-previous)/1000));
  previous=now;
  if(crew.room)crew.publish(run&&(active()||paused())?run:null,course?.id);
  if(state==='home'){if(!panel.open)flurry(now);return;}
  if(!active())return;
  const input=readControls(keys,pads);
  if(countdown>0){
    const n=Math.ceil(countdown);
    countdown-=dt;
    if(countdown<=0){ state='riding';signal('start','Go!'); }
    else if(n!==Math.ceil(countdown))signal('count',Math.ceil(countdown),course.resort+'  /  '+course.name);
  } else {
    const holding=run.free&&raceFrame();
    const steps=holding?0:Math.ceil(dt*90);
    for(let i=0;i<steps;i++)run.step(dt/steps,input);
    audio.update({active:active(),speed:run.speed,board,brake:run.brake,air:run.air,turn:run.turn,ride:!!run.ride,powder:run.powder,
      party:run.free?partyLevel(course,run.x,run.z):0});
    if(!run.free)record(samples,run);
    hud();
  }
  view.others=run.free&&crew.room?crew.visible(course.id):[];
  view.race=run.free&&!race?.dismissed?race:null;
  raceHud();
  const ghost=best && !prefs.hideGhost && playback(best,run.time,course);
  view.draw(run,dt,mode,ghost);
}
requestAnimationFrame(frame);
