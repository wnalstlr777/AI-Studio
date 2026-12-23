import {mark,badge,money,logCraft,activity,stamp} from './priority.js';
import {ko} from './wow-ko.js';
import {icon,tile,describe,dismiss} from './item-detail.js';
import {supportsProtection} from './bis-analysis.js';
import {bisPanel,equipmentBoard} from './bis-panel.js';
import {appRoot} from '../ota/location.js';
import {chart} from './cooldown-chart.js';
import {dayLabel,kstDay,percent} from './cooldown-trends.js';
import {economy,gold,growth,professionName,skillKey,statNames,learnedRecipes,skillTitle,professionCraftBadges} from './character-analysis.js';

const root = document.querySelector('#wow-characters');
const access = document.querySelector('#roster-access');
const status = document.querySelector('#roster-status');
const view = document.querySelector('#roster-view');
const first = '잠만 요';
const date = at => new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'})+' 한국 시간';
let feed,market,api,account,selected=first,dispose,period=30,metric='레벨',busy=false;
let disposeBis,brainApi,pollTimer,linkWindow;
const cloudHost='https://hina-api.wnalstlr777.workers.dev';
let checking=false,starting=false,alternate=false;
const returnCode=new URLSearchParams(location.search).get('wow');
let returning=returnCode==='return';
const reasons={denied:'Battle.net에서 동의를 완료하지 못했습니다.',expired:'연결 요청이 만료됐습니다. 다시 연결하세요.',
  exchange:'Battle.net 인증 응답을 확인하지 못했습니다.',cancelled:'연결을 취소했습니다.'};
const integrated=location.origin==='https://wnalstlr777.github.io' && !root.dataset.private;
async function dashboard(data) {
  const res=await fetch(cloudHost+'/dashboard',{method:'POST',credentials:'include',cache:'no-store',
    redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(40000)});
  if (res.status===401) return null;
  if (!res.ok) throw Error('HTTP '+res.status);
  return res.json();
}
let checks=0;
function poll() {
  clearTimeout(pollTimer);
  if (account?.oauth?.state!=='syncing') checks=0;
  if (api!==viaPopup && account?.worker && account.oauth?.state==='syncing') {
    if (++checks>12) {
      account.oauth.state='paused';
      controls();
      return;
    }
    pollTimer=setTimeout(()=>{
      if (root.open && !document.hidden && !busy) command({action:'list'});
      else if (root.open) poll();
    },3500);
  }
}
function forget() {
  clearTimeout(pollTimer);
  account=null;
  api=brainApi;
  selected=first;
  busy=false;
  disposeBis?.();
  view.replaceChildren();
  controls();
  render();
}
async function checkCloud(interactive=false) {
  if (!integrated || api===dashboard || api===viaPopup) return;
  if (checking) return;
  checking=true;
  const previous=api;
  try {
    const result=await dashboard({action:'list'});
    if (previous!==api || !root.open) return;
    if (result) {
      returning=false;
      api=dashboard;
      busy=false;
      account=result;
      selected=result.main??first;
      status.textContent='';
      controls();
      render();
      poll();
    } else if (returning) {
      returning=false;
      offerAlternate('히나에 연결 세션이 전달되지 않았습니다.');

    } else if (interactive) status.textContent='연동 세션 없음 · Battle.net 계정 연결에서 기존 동의를 확인하거나 로그인하세요.';
  } catch (e) {
    if (returning || interactive) offerAlternate('계정 목록 요청에 실패했습니다. '+(/^HTTP /.test(e.message)?e.message:'네트워크 연결 확인'));
    returning=false;
  } finally { checking=false; }
}
function offerAlternate(reason) {
  alternate=true;
  controls();
  status.textContent=reason+' 아래의 ‘연결 창으로 조회’를 이용하세요.';
}
async function navigateCloud() {
  if (starting) return;
  starting=true;
  status.textContent='브라우저 연결 확인 중…';
  try {
    const {pair}=await dashboard({action:'begin'});
    const probe=await dashboard({action:'probe',pair});
    if (!probe?.ready) return offerAlternate('이 브라우저에서 사이트 간 세션 쿠키를 사용할 수 없습니다.');
    status.textContent='같은 탭에서 Battle.net 동의를 확인합니다.';
    const form=el('form');
    form.method='post';
    form.action=cloudHost+'/handoff';
    const field=el('input');
    field.type='hidden';field.name='pair';field.value=pair;
    form.append(field);
    document.body.append(form);
    form.submit();
  } catch(e) {
    offerAlternate('연결 준비 실패 · '+(/^HTTP /.test(e.message)?e.message:'서버 응답 확인 필요'));
  } finally {starting=false;}
}
function viaPopup(command) {
  return new Promise((resolve,reject)=>{
    const popup=window.open(cloudHost+'/connect','_blank','popup,width=540,height=720');
    if (!popup) return reject(Error('blocked'));
    linkWindow=popup;
    const {port1,port2}=new MessageChannel();
    let done=false;
    let timer=setTimeout(()=>finish(null,'timeout'),45000);
    const monitor=setInterval(()=>{if (popup.closed) finish(null,'closed');},750);
    function finish(value,error) {
      if (done) return;
      done=true;
      clearTimeout(timer);
      clearInterval(monitor);
      removeEventListener('message',ready);
      if (linkWindow===popup) linkWindow=null;
      if (!error) port1.postMessage('received');
      port1.close();
      if (error) reject(Error(error));
      else resolve(value);
    }
    function ready(event) {
      if (event.origin!==cloudHost || event.source!==popup || event.data!=='hina-ready') return;
      removeEventListener('message',ready);
      popup.postMessage({command},cloudHost,[port2]);
    }
    port1.onmessage=({data})=>{
      if (data.waiting) {
        status.textContent='연결 창에서 Battle.net 공식 로그인을 완료하세요. 목록을 자동으로 가져옵니다.';
        clearTimeout(timer);
        timer=setTimeout(()=>finish(null,'timeout'),600000);
      } else if (data.error) finish(null,'connection');
      else if ('result' in data) finish(data.result);
    };
    addEventListener('message',ready);
  });
}
async function beginCloud() {
  if (linkWindow && !linkWindow.closed) return linkWindow.focus();
  status.textContent='기존 동의와 캐릭터 목록 확인 중';
  const before=api;
  try {
    const result=await viaPopup({action:'list'});
    if (before!==api || !root.open) return;
    if (!result?.oauth) throw Error('expired');
    api=viaPopup;
    busy=false;
    account=result;
    selected=result.main??first;
    status.textContent='';
    controls();
    render();
  } catch (e) {
    status.textContent=({blocked:'브라우저에서 히나 로그인 팝업을 허용하세요.',
      closed:'목록을 받기 전에 창이 닫혔습니다.',timeout:'연결 창 응답 시간이 지났습니다.'})[e.message]??
      '캐릭터 목록을 확인하지 못했습니다. 연결 창의 오류를 확인하세요.';
  }
}
let crafts = {};
try {crafts=JSON.parse(localStorage.getItem('forever-crafts') || '{}') ?? {};} catch {}
function el(tag,text,cls) {
  const node=document.createElement(tag);
  if (text!=null) node.textContent=text;
  if (cls) node.className=cls;
  return node;
}
function button(text,fn,pressed) {
  const b=el('button',text,'btn');
  b.type='button';
  b.onclick=fn;
  if (pressed!=null) b.setAttribute('aria-pressed',pressed);
  return b;
}
function section(title,open=false) {
  const box=el('details',null,'menu-disclosure');
  box.open=open;
  box.append(el('summary',title));
  view.append(box);
  return box;
}
function list(box,lines) {
  const ul=el('ul');
  for (const text of lines) ul.append(el('li',text));
  box.append(ul);
}
function bar(...children) {
  const node=el('div',null,'roster-bar');
  node.append(...children);
  return node;
}
// Blizzard KR Forever static media. Never interpolate user-supplied names.
const classIcons={1:'warrior',2:'paladin',3:'hunter',4:'rogue',5:'priest',7:'shaman',8:'mage',9:'warlock',11:'druid'};
const skillIcons={197:'trade_tailoring',165:'trade_leatherworking',171:'trade_alchemy',164:'trade_blacksmithing',
  182:'trade_herbalism',202:'trade_engineering',333:'trade_engraving',186:'trade_mining',393:'inv_misc_pelt_wolf_01',185:'inv_misc_food_15',356:'trade_fishing',129:'spell_holy_sealofsacrifice'};
const original=file=>file?'https://render.worldofwarcraft.com/forever-kr/icons/56/'+file+'.jpg':null;
function chip(item,p,main,state) {
  const name=item.name;
  const job=ko(p?.job??item.job??'직업 미확인');
  const line=button('',()=>{
    if (!p) return;
    if (name===selected) return;
    selected=name;metric='레벨';render();
    const next=[...root.querySelectorAll('.account-roster button')].find(b=>b.dataset.name===name);
    next?.focus({preventScroll:true});
  },name===selected);
  line.dataset.name=name;
  const label=el('strong',(name===main?'본캐 · ':'')+name);
  label.append(el('small',job+' · '+(item.level??p?.level??'—')));
  const id=p?.classId??item.classId;
  const classKey=classIcons[id]?id:({'전사':1,'성기사':2,'사냥꾼':3,'도적':4,'사제':5,'주술사':7,'마법사':8,'흑마법사':9,'드루이드':11})[job];
  const file=classIcons[classKey];
  line.append(icon(original(file && 'classicon_'+file),job.slice(0,1)),label);

  if (state) label.append(el('small',state));
  const specs=p?.groups.find(g=>g.active)?.specs.filter(s=>s.points>0).map(s=>ko(s.name)+' '+s.points);
  describe(line,[name,job,ko(item.race??p?.race),...(specs??[]),state,p && date(p.at)]);
  return line;
}

function controls() {
  dismiss();
  access.replaceChildren();
  const refresh=button(account?.configured?'캐릭터 갱신':'공개 기록 새로고침',()=>reload(true));
  if (account?.worker) {
    const o=account.oauth;
    const actions=bar(button('연동 상태 확인',()=>command({action:'list'})),
      button('계정 동기화',()=>command({action:'sync'})));
    if (integrated) actions.append(button('계정 연동 해제',()=>command({action:'unlink'})));
    const labels={syncing:'상세 수집 중',linked:'동기화 완료',partial:'상세 조회 일부 실패',
      unavailable:'상세 미제공',unsupported:'상세 조회 미지원',paused:'자동 확인 종료 · 연동 상태 확인을 누르세요.',
      unverified:'계정 목록 확인 실패',empty:'목록 없음',expired:'인증 만료'};
    const detail=o.state==='partial' && o.errors?.length===o.total && o.errors.every(e=>e.http===404)?'unavailable':o.state;
    access.append(el('strong','Battle.net · 계정 목록 '+(o.total?o.total+'명':'확인 실패')+
      (o.http && o.http!==200?' · HTTP '+o.http:'')),el('p','상세 '+(o.verified??0)+'/'+(o.total??0)+'명 · '+(labels[detail]??'확인 불가')),actions);
    if (api===viaPopup) access.append(el('p','브라우저의 연결 창을 통해 조회합니다. 최신 목록은 연동 상태 확인을 누르세요.','muted'));
    if (o.at) access.append(el('p','마지막 수집 '+date(o.at),'muted'));
    const grid=el('div',null,'account-roster');
    for (const item of account.summaries??[]) {
      const snapshot=account.profiles.find(p=>p.name===item.name)?.days?.at(-1);
      const error=o.errors?.find(e=>e.name===item.name);
      const limited=error?.http===404 && error.stage==='기본 정보' && Number.isInteger(item.level) && item.level<10;
      const state=error?(limited?'10레벨 미만 · 상세 미제공':error.stage+' 확인 실패'+(error.http?' · HTTP '+error.http:''))+
        (snapshot?' · 이전 기록 보기 '+date(snapshot.at):''):snapshot?'장비 보기':o.state==='syncing'?'수집 대기':'상세 없음';
      const line=chip(item,snapshot,account.main,error||!snapshot?state:'');
      grid.append(line);
    }
    access.append(grid);
    if (o.errors?.length) access.append(el('p','이전 기록은 유지됩니다. 계정 동기화로 다시 확인하세요.','muted'));
    if (!root.dataset.private) access.append(el('p','연동 해제 시 자동 수집을 중단하고 기존 성장 기록은 보존합니다.','muted'));
    return;
  }
  if (integrated) access.append(bar(button('Battle.net 계정 연결',navigateCloud),
    button('연동 상태 확인',()=>checkCloud(true)),...(alternate?[button('연결 창으로 조회',beginCloud)]:[])));
  if (!api) {
    const link=el('a','AI BRAIN 연결','btn');
    link.href='#brain';
    access.append(bar(refresh,link),el('p','공개 전정실 기록은 자동 갱신됩니다. 계정 연결 또는 AI BRAIN의 이름 등록을 이용하세요.','muted'));
  } else if (account?.configured) {
    const input=el('input');
    input.placeholder='캐릭터 이름';
    input.required=true;
    input.maxLength=36;
    input.autocomplete='off';
    input.setAttribute('aria-label','캐릭터 이름');
    const form=el('form',null,'roster-bar');
    form.append(input,el('button','등록','btn'),refresh);
    form.onsubmit=e=>{e.preventDefault();command({action:'register',name:input.value});};
    access.append(form);
    const o=account.oauth;
    if (!o) {
      access.append(el('p','계정 연동은 개인 서버의 Battle.net 콜백 설정이 필요합니다. 이름 등록은 계속 사용할 수 있습니다.','muted'));
      return;
    }
    const labels={offline:'미연동',pending:'공식 로그인 후 연동 상태를 확인하세요.',syncing:'목록과 캐릭터 확인 중',
      linked:'동기화 완료',partial:'일부 캐릭터 확인 대기',expired:'인증 만료 · 다시 연동하세요.',
      denied:'동의 또는 접근 권한 확인 필요',retry:'수집 지연 · 재시도 대기',
      unverified:'한국 포에버 목록 검증 불가 · 이름 등록 유지',empty:'반환된 캐릭터 없음 · 이름 등록 유지'};
    const actions=bar();
    const connected=['linked','partial','retry','syncing'].includes(o.state);
    access.append(el('p','Battle.net · '+labels[o.state]+(o.http?' · HTTP '+o.http:'')+
      (o.total?' · 확인 '+o.verified+'/'+o.total+'명':'')+(o.at?' · '+date(o.at):''),'muted'),actions);
    if (account.login && o.state==='pending') {
      const url=new URL(account.login);
      if (url.protocol==='https:' && url.pathname==='/oauth/battle-net/start') {
        const login=el('a','공식 로그인','btn');
        login.href=url.href;
        login.target='_blank';
        login.rel='noopener noreferrer';
        actions.append(login);
      }
    } else if (!connected) actions.append(button('Battle.net 연동',()=>command({action:'link'})));
    if (connected && o.state!=='syncing') actions.append(button('계정 동기화',()=>command({action:'sync'})));
    actions.append(button('연동 상태 확인',()=>command({action:'list'})));
    if (connected || o.state==='pending') actions.append(button('계정 연동 해제',()=>command({action:'unlink'})));
    access.append(el('p','공식 로그인에서 wow.profile에 동의하면 한국 포에버 캐릭터를 개인 서버에 등록합니다. 연동 해제 후에도 저장한 기록은 유지됩니다.','muted'));
  } else access.append(refresh,el('p','개인 서버의 Battle.net 연결 상태를 확인하세요.','muted'));
}

async function command(data) {
  if (!api || busy) return;
  if (account?.oauth?.state==='paused') checks=0;
  const active=api;
  busy=true;
  if (!account?.worker) status.textContent='개인 서버 확인 중';
  try {
    const result=await active(data);
    if (api!==active) return;
    if ((active===dashboard || active===viaPopup) && (!result || data.action==='unlink')) {
      forget();
      status.textContent=result?'계정 연동을 해제했습니다.':'연동이 만료되었습니다. 다시 로그인하세요.';
      return;
    }
    account=result;
    poll();
    if (data.action==='register') selected=result.profiles.find(p=>p.days &&
      p.name===data.name.trim().toLowerCase().replace(/[ -]+/g,' '))?.name ?? selected;
    if (data.action==='remove') selected=result.main;
    if (data.action==='list' && !view.children.length) selected=result.main;
    status.textContent='';
    controls();
    render();
    return result;
  } catch {
    if (api===active && account?.worker && account.oauth?.state==='syncing') {
      account.oauth.state='paused';
      controls();
    }
    if (api===active) status.textContent=active===viaPopup?'캐릭터 조회 실패 · 브라우저의 팝업 허용과 로그인 상태를 확인하세요.':
      '요청 실패 · 캐릭터 이름, 중복 등록 또는 서버 상태를 확인하세요. 기존 기록은 유지됩니다.';
  } finally { if (api===active) busy=false; }
}

async function reload(manual=false) {
  if (!root.open) return;
  if (!api && integrated) await checkCloud();
  else if (api && api!==viaPopup) await command(manual && account?.configured ? {action:'refresh',name:selected} : {action:'list'});
  if (root.dataset.private) return;
  try {
    const res=await fetch(new URL('games/wow-profile.json',appRoot(import.meta.url)),
      {credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
    if (!res.ok) throw Error();
    const next=await res.json();
    if (next.name!==first || !next.days?.length || !next.days.every(d=>d.name===first)) throw Error();
    if (!feed || next.days.at(-1).at>=feed.days.at(-1).at) feed=next;
    if (!api && !integrated) status.textContent='';
  } catch {
    if (!api) status.textContent=feed?'공개 기록 갱신 지연 · 이전 자료 유지':'공개 전정실 기록 수집 대기';
  }
  render();
}

export function characterSession(next) {
  brainApi=next;
  api=next;
  clearTimeout(pollTimer);
  account=null;
  selected=first;
  busy=false;
  metric='레벨';
  status.textContent='';
  disposeBis?.();
  view.replaceChildren();
  controls();
  dispose?.();
  if (root.open) reload();
}
export function characterMarket(next,offline) {
  if (next) market=next;
  if (offline && market?.cooldown) market={...market,cooldown:{...market.cooldown,delayed:true}};
  if (root.open) render();
}

function growthChart(profile) {
  const box=section('성장 기록');
  const days=new Map(profile.days.map(d=>[kstDay(d.at),d]));
  const current=profile.days.at(-1);
  const end=kstDay(current.at);
  const options=new Map([['레벨',d=>d.level],['평균 아이템 레벨',d=>d.average]]);
  for (const key of Object.keys(current.stats)) options.set(statNames[key],d=>d.stats[key]);
  for (const skill of current.professions) options.set(skillKey(skill),d=>
    d.professions.find(s=>skillKey(s)===skillKey(skill))?.rank);
  if (!options.has(metric)) metric='레벨';
  const select=el('select');
  select.setAttribute('aria-label','성장 지표');
  for (const label of options.keys()) select.add(new Option(label,label));
  select.value=metric;
  const plot=el('div');
  const tabs=bar(...[7,30,90].map(n=>button(n+'일',()=>{period=n;draw();},period===n)));
  function draw() {
    dispose?.();
    plot.replaceChildren();
    for (const b of tabs.children) b.setAttribute('aria-pressed',b.textContent===period+'일');
    const value=options.get(metric);
    dispose=chart(plot,[[metric,day=>days.has(day)?value(days.get(day)):null]],end-period+1,end,null,metric);
    if (current.average==null && metric==='평균 아이템 레벨') plot.append(el('p','장비 레벨 미제공 · 추정하지 않습니다.'));
    const changes=el('details');
    changes.append(el('summary','기간 내 변경 내역'));
    for (let i=profile.days.length-1;i>0;i--) {
      const d=profile.days[i], prev=profile.days[i-1];
      if (kstDay(d.at)<=end-period) break;
      changes.append(el('strong',dayLabel(kstDay(prev.at))+' → '+dayLabel(kstDay(d.at))));
      list(changes,growth(d,prev));
    }
    if (changes.childElementCount===1) changes.append(el('p','비교할 이전 기록이 없습니다.'));
    plot.append(changes);
  }
  select.onchange=()=>{metric=select.value;draw();};
  box.append(bar(select,tabs),plot);
  draw();
}

async function recordCraft(row,undo) {
  const {group}=row, name=selected, observed=market?.observedAt;
  const previous=row.until-row.hours*3600000;
  if (account) {
    const result=await command({action:'craft',name,group,undo});
    const saved=result?.profiles?.find(p=>p.name===name);
    if (!saved || (undo ? saved.crafts?.[group]!=null : !saved.crafts?.[group])) return;
    logCraft(row,undo?previous:saved.crafts[group],undo,observed);
  } else {
    const next={...crafts};
    if (undo) delete next[group]; else next[group]=Date.now();
    try {localStorage.setItem('forever-crafts',JSON.stringify(next));}
    catch {status.textContent='이 기기에 저장할 수 없습니다.';return;}
    crafts=next;
    logCraft(row,undo?previous:next[group],undo,observed);
  }
  render();
}

function render() {
  root.querySelector(':scope > summary .summary-note .signal')?.remove();
  dismiss();
  dispose?.();
  const opened=new Map([...view.querySelectorAll(':scope > details')].map(d=>[d.firstChild.textContent,d.open]));
  disposeBis?.();
  view.replaceChildren();
  const profiles=new Map();
  if (feed && !account?.worker) profiles.set(first,{...feed,crafts});
  for (const p of account?.profiles ?? []) {
    const existing=profiles.get(p.name);
    if (existing) {
      const days=new Map();
      for (const d of [...existing.days,...(p.days ?? [])].sort((a,b)=>a.at.localeCompare(b.at))) days.set(kstDay(d.at),d);
      profiles.set(p.name,{...p,days:[...days.values()],crafts:p.crafts ?? crafts});
    } else if (p.days) profiles.set(p.name,p);
  }
  if (!profiles.size) return;
  if (!profiles.has(selected)) selected=profiles.has(account?.main)?account.main:profiles.keys().next().value;
  const main=account?.main ?? first;
  const data=economy([...profiles.values()],market);
  const current=data.find(d=>d.p.name===selected);
  const {p,profile,rows,tasks,changes}=current;
  if (!account?.summaries?.length) {
    const chips=el('div',null,'account-roster');
    chips.append(...data.map(({p})=>chip(p,p,main)));
    view.append(chips);
  }
  for (const b of root.querySelectorAll('.account-roster button')) b.setAttribute('aria-pressed',b.dataset.name===selected);
  if (account) {
    const actions=bar();
    if (selected!==main) actions.append(button('본캐 지정',()=>command({action:'main',name:selected})));
    if (!account.worker && selected!==first) actions.append(button('등록 삭제',()=>{
      if (confirm('개인 서버에 저장된 이 캐릭터의 성장 이력과 제작 기록을 삭제할까요?')) command({action:'remove',name:selected});
    }));
    view.append(actions);
  }
  view.append(el('p',(profile.failedAt?'갱신 지연 · ':'')+'마지막 갱신 '+date(p.at)+' · '+(account?.worker?'비공개 계정':p.name===first?'공개 전정실':'개인 서버'),'muted'));
  const active=p.groups.find(g=>g.active)?.specs.filter(s=>s.points>0).map(s=>ko(s.name)+' '+s.points).join(' · ');

  view.append(el('h3',[p.name,active,ko(p.job),p.level+'레벨',ko(p.race),p.average!=null?'장비 평균 '+p.average:''].filter(Boolean).join(' · ')));
  const stats=el('div',null,'wow-stats');
  const prior=profile.days.at(-2);
  const order=['armor','stamina','health','defense','melee_hit','dodge','parry','block'];
  for (const k of new Set([...order,...Object.keys(p.stats)])) {
    const n=p.stats[k],old=prior?.stats?.[k];
    if (!Number.isFinite(n)) continue;
    const label=statNames[k]??k;
    const b=button(label,()=>{});
    b.append(el('strong',Number(n.toFixed(2))));
    stats.append(describe(b,[label+' '+Number(n.toFixed(2)),'전정실 · '+date(p.at),Number.isFinite(old)?
      date(prior.at)+' 대비 '+Number((n-old).toFixed(2)):'이전 수치 미제공']));
  }
  if (!stats.childElementCount) stats.append(el('span','능력치 미제공'));
  view.append(el('h4','장비와 능력치'),equipmentBoard(p,market,stats));
  if (supportsProtection(p) && !active) view.append(el('small','활성 특성 미확인 · 보호 성기사 기준 참고용 목표'));
  const plan=el('div',null,'wow-plan');
  view.append(plan);
  plan.append(el('h4','전문기술과 제작 수익'));
  const skillCards=el('div',null,'profession-cards');
  const recipes=el('details');
  const count=p.professions.reduce((n,s)=>n+(learnedRecipes(s)?.length??0),0);
  recipes.append(el('summary',p.professions.some(s=>learnedRecipes(s)!==null)?'습득 제작법 '+count+'개':'습득 제작법 미제공'));
  const search=el('input');
  search.type='search';search.placeholder='제작법 검색';search.setAttribute('aria-label',search.placeholder);
  search.oninput=()=>{for(const li of recipes.querySelectorAll('li')) li.hidden=!li.textContent.toLowerCase().includes(search.value.trim().toLowerCase());};
  if(count>10) recipes.append(search);
  for (const s of p.professions) {
    const names=learnedRecipes(s),title=skillTitle(s),rank=(s.rank??'—')+' / '+(s.max??'—');



    const badges=professionCraftBadges(s,rows);
    const key=skillIcons[s.id]?s.id:({'재봉술':197,'가죽세공':165,'연금술':171,'대장기술':164,'약초채집':182,'기계공학':202,'마법부여':333,'채광':186,'무두질':393,'요리':185,'낚시':356,'응급치료':129})[professionName(s.name)];
    const heading=el('strong',null,'recipe-heading');
    heading.append(icon(original(skillIcons[key]),title[0]),title+' · '+rank);
    recipes.append(heading);
    if (names?.length) list(recipes,names.map(ko));
    else recipes.append(el('p',names===null?'목록 미제공':'반환된 제작법 없음','muted'));
    const skill=tile(title+' · '+rank,[names?'습득 제작법 '+names.length+'개':'제작법 미제공',
      ...rows.filter(r=>professionName(r.skill)===professionName(s.name)).map(r=>r.name+' · 요구 '+r.rank+' · '+r.status),
      ...badges.map(b=>b.detail+' · '+b.cooldown)],original(skillIcons[key]),title[0]);

    for(const badge of badges) skill.lastChild.append(el('small',badge.label+' · '+badge.detail,'profession-craft-badge'));
    skillCards.append(skill);
  }
  plan.append(skillCards.childElementCount?skillCards:el('span','전문기술 미제공'));
  const covered=data.filter(d=>d.daily!=null);
  const total=key=>covered.length?gold(covered.reduce((n,d)=>n+d[key],0)):'산정 보류';
  plan.append(el('p',p.name+' 예상 · 하루 '+gold(current.daily)+' · 30일 '+gold(current.monthly)));
  const grid=el('div',null,'recipe-grid');
  plan.append(grid);
  if (!rows.length) plan.append(el('p','경매장 시세 수집 대기'));
  let history=[];
  try {history=activity();} catch {plan.append(badge('기기 기록 확인 실패','risk',0));}
  for (const r of rows) {
    const item=el('article');
    const event=history.find(e=>e.kind==='제작' && e.id===r.id && e.at===r.until-r.hours*3600000);
    const stale=profile.failedAt||market?.cooldown?.delayed||Math.abs(Date.now()-Date.parse(p.at))>36*3600000;
    const available=r.ready && !r.waiting && (!stale || Boolean(r.until));
    if(available) mark(item,'action',1);
    else if(event && r.waiting) mark(item,'news',2);
    if(r.waiting) item.dataset.until=r.until;
    const control=tile(r.name,['#'+r.id,r.skill+' '+(r.rankNow??'—')+' / '+r.rank,r.status,
      ...(r.materials??[]).map(m=>ko(m.name)+' × '+m.quantity+' · '+gold(m.total)),
      '등록가 '+gold(r.sale)+' × '+(r.quantity??1)+' · 원가 '+gold(r.cost)+' · 수수료 '+gold(r.fee),
      '순이익 '+gold(r.profit)+' ÷ '+r.hours+'시간 × 24',
      '7일 시세 '+percent(r.priceChange)+' · 순이익 변화 '+gold(r.profitChange),
      r.until?'최근 기록 '+date(r.until-r.hours*3600000):'수동 기록 없음'],r.mediaUrl,r.name[0]);
    control.lastChild.textContent='';
    control.lastChild.append(el('strong',r.name+' · '+r.status),el('small','순이익 '+gold(r.profit)+' · 하루 '+gold(r.daily)));
    const undo=Boolean(r.until && r.waiting);
    const state=available?(r.until?'기록상 제작 가능':'제작 조건 충족 · 시간 확인'):
      r.waiting?(r.group==='transmute-310'?'공유 쿨타임 대기':'제작 대기'):stale?'최근 정보 확인 필요':r.rankNow<r.rank && r.rankNow!=null?'숙련 부족':'조건 확인 필요';
    item.append(control,badge(state,available?'action':'neutral',available?1:3));
    if(stale && available) item.append(badge('최근 정보 확인 필요','neutral',4));
    if(event) item.append(badge('직접 기록 · '+stamp(event.at),'news',2),
      badge('당시 원가 '+gold(event.cost)+' · 예상 '+gold(event.profit),money(event.profit)));
    item.append(bar(el('span',r.until?(undo?'다음 제작 ':'기록상 대기 종료 ')+date(r.until):r.hours+'시간 · 수동 기록 없음'),
      button(undo?'기록 취소':'방금 제작',()=>recordCraft(r,undo))));
    grid.append(item);
  }
  const readyCount=grid.querySelectorAll('article[data-priority="1"]').length;
  const note=root.querySelector(':scope > summary .summary-note');
  if(note) {
    note.textContent='BiS 파밍 · 성장 기록 · 제작 수익';
    if(readyCount) note.append(' ',badge('제작 검토 '+readyCount+'종','action',1));
  }
  const rosterCount=account?.summaries?.length||data.length;
  plan.append(el('p','계정 예상 · '+covered.length+'/'+rosterCount+'명 · 하루 '+total('daily')+' · 30일 '+total('monthly'),'cd-total'),
    el('small',(market?.observedAt?'시세 '+date(market.observedAt)+' · ':'')+'확인된 흑자 제작만 공유 쿨타임별 1건 합산 · 도구, 재료, 실제 남은 시간은 게임에서 확인'));
  const briefing=section('히나의 오늘 할 일 · '+tasks.length+'건');
  list(briefing,tasks);
  list(briefing,changes);
  const bis=section('BiS 장비와 파밍 가이드');
  if (supportsProtection(p)) {
    bis.append(el('p','한국 호드 · 보호 성기사 자료 확인 중','muted'));
    disposeBis=bisPanel(bis,profile,market,briefing);
  } else bis.append(el('p','현재 검증 범위는 한국 호드 60레벨 보호 성기사입니다.','muted'));
  view.append(recipes,el('small','최근 성장 · '+changes[0]));
  growthChart(profile);
  const spec=section('특성 구성');
  for (const [index,g] of p.groups.entries()) {
    spec.append(el('strong','구성 '+(index+1)+(g.active?' · 활성':'')));
    for (const s of g.specs) {
      spec.append(tile(ko(s.name)+' · '+(s.points??'—')+'점',s.talents.map(t=>ko(t.name)+' '+(t.rank??'')),null,s.name?.[0]??'특'));
      list(spec,s.talents.map(t=>ko(t.name)+' '+(t.rank??'')));
    }
  }
  for (const d of view.querySelectorAll(':scope > details')) d.open=opened.get(d.firstChild.textContent)??d.open;
}
if (integrated) {
  access.before(status);
  status.setAttribute('aria-live','polite');
  if (returnCode) {
    const clean=new URL(location.href);
    clean.searchParams.delete('wow');
    history.replaceState(history.state,'',clean);
    status.textContent=returning?'계정 확인 완료 · 캐릭터 목록을 읽고 있습니다.':reasons[returnCode]??'';
  }
}
controls();
root.addEventListener('toggle',()=>reload());
if (root.open) reload();
setInterval(()=>{if (!document.hidden && root.open && !access.contains(document.activeElement)) reload();},15*60000);

setInterval(()=>{
  if(root.open && !document.hidden && [...view.querySelectorAll('[data-until]')].some(n=>+n.dataset.until<=Date.now())) render();
},30000);
