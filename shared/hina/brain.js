import { characterSession } from '../../games/character-panel.js';
import {renderStudio} from './studio.js';
const $=id=>document.getElementById('brain-'+id);
const panels=[...document.querySelectorAll('[data-brain]')];
const labels={age:'나이',region:'거주 지역',homeless:'무주택 여부',household:'가구 구성',assets:'보유 자산 (원)',
  income:'월 소득 (원)',loans:'대출 현황',company:'회사 대출 지원 조건',account:'청약통장 가입 기간·납입 현황',
  areas:'관심 지역',size:'희망 면적 (㎡)',watch:'관심 아이템 ID (쉼표 구분)',owned:'보유 아이템 ID (쉼표 구분)'};
const options={enabled:'자동 분석',HOUSE:'청약 자동 분석',GAME:'GAME 자동 분석',limit:'월 한도 (USD)',
  model:'기본 모델',priority:'중요 정보 모델',criteria:'공통 판단 기준'};
const date=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST':'기록 없음';
function el(tag,text,style) {
  const e=document.createElement(tag);
  e.textContent=text ?? '';
  if (style) e.className=style;
  return e;
}
function button(label,fn) {
  const b=el('button',label,'btn');
  b.type='button';
  b.onclick=async()=>{
    b.disabled=true;
    try {await fn();} catch(e) {report(e);}
    finally {b.disabled=false;}
  };
  return b;
}
let session,timer;
function report(e) {
  $('status').textContent=e.message==='busy'?'분석 진행 중 · 잠시 후 다시 시도하세요.':'연결 또는 입력값을 확인하세요.';
}
async function api(path,data) {
  const current=session;
  const res=await fetch(current.url+path,{method:data?'POST':'GET',cache:'no-store',credentials:'omit',
    signal:AbortSignal.timeout(path==='/characters'?95000:12000),redirect:'error',
    headers:{Authorization:'Bearer '+current.token,...(data?{'Content-Type':'application/json'}:{})},
    body:data?JSON.stringify(data):undefined});
  if (!res.ok) throw Error(res.status===409?'busy':'server');
  const result=await res.json();
  if (session!==current) throw Error('session');
  return result;
}

function renderSettings(s) {
  for (const [target,names,values] of [['options',options,s],['profile',labels,s.profile]]) {
    $(target).replaceChildren();
    for (const [name,title] of Object.entries(names)) {
      const label=el('label',title);
      const value=values[name];
      const select=['model','priority'].includes(name);
      const field=el(select?'select':'input');
      field.name=name;
      if (select) for (const model of ['gpt-4.1-mini','gpt-4.1']) field.add(new Option(model,model));
      if (typeof value==='boolean') {
        field.type='checkbox';
        field.checked=value;
        label.prepend(field);
      } else {
        if (name==='limit') Object.assign(field,{type:'number',min:'0',max:'10000',step:'0.01',required:true});
        else if (!select) {field.autocomplete='off';field.maxLength=500;}
        field.value=String(value);
        label.append(field);
      }
      $(target).append(label);
    }
  }
}
function renderStats(data) {
  const {usage,memories}=data;
  const money=n=>'$'+(n/1e6).toFixed(6);
  const counts={'누적 분석 성공':data.success,'분석 실패':data.failures,...memories};
  const grid=el('div','','brain-grid');
  const max=Math.max(1,...Object.values(counts));
  for (const [name,count] of Object.entries(counts)) {
    const tile=el('div',name+' '+count+'건','brain-meter');
    const bar=el('meter');
    Object.assign(bar,{max,value:count});
    bar.setAttribute('aria-label',name);
    tile.append(bar);
    grid.append(tile);
  }
  const last=Object.values(data.history).flat().map(a=>a.analyzed_at).sort().at(-1);
  $('stats').replaceChildren(grid,el('p','마지막 분석 '+date(last)+' · 다음 데이터 확인 '+date(data.next)),
    el('p','누적 호출 '+usage.calls+'회 · 입력 '+usage.input+' / 출력 '+usage.output+' 토큰'),
    el('p','예상 비용 · 오늘 '+money(usage.daily)+' · 이번 달 '+money(usage.monthly)+' / $'+data.settings.limit+
      (usage.uncertain?' · 사용량 미확인 '+usage.uncertain+'건 예약액 포함':'')));
}
function opinion(a) {
  const block=el('div');
  block.dataset.opinion='';
  block.append(el('strong',a.recommendation+' · '+a.summary),el('p',a.opinion),
    el('small',date(a.analyzed_at)+' · AI 판단 · 신뢰도 '+a.confidence_level));
  for (const [name,value] of [['근거',a.reasoning],['위험 요소',a.risk_factors],['확인 필요',a.missing_information],['이전 대비',[a.changes]]]) {
    if (value.length) block.append(el('p',name+' · '+value.join(' / ')));
  }
  for (const r of a.items) block.append(el('p',(r.name ?? '')+' #'+r.id+' · '+r.recommendation+' · '+r.reason));
  if (a.source_references?.length) block.append(el('p','자료 · '+a.source_references[0],'muted'));
  block.append(el('small',a.model+' · '+(a.token_usage.input+a.token_usage.output)+' 토큰 · $'+a.estimated_cost.toFixed(6)));
  return block;
}
function renderPanel(panel,data) {
  const c=panel.dataset.brain,state=data.states[c],history=data.history[c],last=history[0];
  panel.querySelector('small').textContent=state.status+(state.detail?' · '+state.detail:'');
  const result=panel.querySelector('[data-result]');
  if (result.dataset.current===(last?.analysis_id ?? 'none')) return;
  result.dataset.current=last?.analysis_id ?? 'none';
  result.replaceChildren(last?opinion(last):el('p','등록된 AI 의견이 없습니다.'));
  if (last?.important && !data.studio) window.dispatchEvent(new CustomEvent('hina:news',{detail:{id:'brain-'+last.analysis_id}}));
  const message=el('p','','muted');
  result.append(button('AI 재분석',async()=>{
    try {
      await api('/analyze',{category:c});
      message.textContent='재분석 요청 완료';
      await refresh();
    } catch {message.textContent='서버 연결 또는 진행 중인 분석을 확인하세요.';}
  }),message);
  if (!last) return;
  const past=el('details');
  past.append(el('summary','분석 이력 · 최근 '+history.length+'건'));
  for (const a of history) {
    const entry=el('details');
    entry.append(el('summary',date(a.analyzed_at)+' · '+a.recommendation),opinion(a));
    past.append(entry);
  }
  const feedback=el('textarea');
  feedback.maxLength=500;
  feedback.placeholder='평가 또는 다음 판단에 반영할 수정 요청';
  feedback.setAttribute('aria-label',feedback.placeholder);
  result.append(past,feedback,button('평가 저장',async()=>{
    await api('/feedback',{category:c,id:last.analysis_id,note:feedback.value});
    feedback.value='';
    message.textContent='다음 분석에 반영합니다.';
  }));
}
async function refresh(initial=false) {
  clearTimeout(timer);
  const active=session;
  let delay=60000;
  try {
    const data=await api('/state');
    if (initial) {
      renderSettings(data.settings);
      characterSession(command=>api('/characters',command));
    }
    $('private').hidden=false;
    $('lock').hidden=false;
    $('status').textContent=data.connected?'개인 서버 연결됨':'서버 연결됨 · OpenAI 키 미설정';
    renderStats(data);
    renderStudio(data.studio,async command=>{
      await api('/studio',command);
      await refresh();
    });
    if (data.studio) delay=data.studio.agents.some(a=>a.task)?3000:30000;
    for (const p of panels) renderPanel(p,data);
    if (Object.values(data.states).some(s=>['분석 중','데이터 수집 중'].includes(s.status))) delay=3000;
  } catch(e) {
    if (active!==session) return;
    renderStudio(null);
    if (initial) lock();
    report(e);
    for (const p of panels) p.querySelector('small').textContent='연결 실패 · 최신 상태 확인 필요';
  } finally {
    if (active===session && session) timer=setTimeout(refresh,delay);
  }
}
function lock() {
  renderStudio(null);
  characterSession(null);
  session=null;
  clearTimeout(timer);
  $('token').value='';
  $('private').hidden=$('lock').hidden=true;
  $('status').textContent='대기 중';
  for (const k of ['options','profile','stats']) $(k).replaceChildren();
  for (const p of panels) {
    p.querySelector('small').textContent='대기 중';
    const box=p.querySelector('[data-result]');
    delete box.dataset.current;
    const link=el('a','AI BRAIN 연결 및 설정');
    link.href='#brain';
    box.replaceChildren(link);
  }
}
$('lock').onclick=lock;
window.addEventListener('pagehide',lock);
$('connect').onclick=async()=>{
  try {
    const url=new URL($('url').value);
    const token=$('token').value.trim();
    if ((url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))) ||
        url.username || url.password || url.pathname!=='/' || token.length<32 || token.startsWith('sk-')) throw Error();
    lock();
    session={url:url.origin,token};
    await refresh(true);
  } catch { $('status').textContent='HTTPS 개인 서버 주소와 관리 토큰을 확인하세요.'; }
};
$('settings').onsubmit=async event=>{
  event.preventDefault();
  const s={profile:{}};
  for (const f of $('settings').elements) if (f.name) {
    const target=Object.hasOwn(labels,f.name)?s.profile:s;
    target[f.name]=f.type==='checkbox'?f.checked:f.type==='number'?f.valueAsNumber:
      ['watch','owned'].includes(f.name)?f.value.split(/[,\s]+/).filter(Boolean).map(Number):f.value.trim();
  }
  try {
    await api('/settings',s);
    await refresh();
    $('status').textContent='설정 저장 완료';
  } catch(e) {report(e);}
};
