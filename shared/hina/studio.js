const descriptions={
  estate:['부동산','#326439','청약 기한과 자금 부담 비교','#house'],
  market:['게임 경제','#885004','경매장 시세와 제작 수익 비교','#game'],
  sentinel:['프로젝트 감시','#305997','서비스 응답과 배포 실패 점검','#sea-qa'],
  scout:['기술 탐색','#a14216','기술 릴리스와 도입 효과 조사'],
  archive:['기억 관리','#70418d','과거 판단과 해결 기록 검토','#hina-mind'],
  operator:['자동화','#116960','일정과 승인 대기 업무 관리'],
};
const labels={IDLE:'대기',COLLECTING:'수집 중',ANALYZING:'분석 중',REPORTING:'보고 중',
  EXECUTING:'실행 중',WAITING:'응답 대기',ERROR:'오류',DISABLED:'비활성'};
const $=name=>document.getElementById('studio-'+name);
const time=at=>at?new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'}):'기록 없음';
function node(tag,text,style) {
  const n=document.createElement(tag);
  n.textContent=text??'';
  if (style) n.className=style;
  return n;
}
function details(title,key) {
  const d=node('details');
  d.dataset.key=key;
  d.append(node('summary',title));
  return d;
}
function action(text,submit,data) {
  const button=node('button',text,'btn');
  button.onclick=async()=>{
    button.disabled=true;
    try {await submit(typeof data==='function'?data():data);}
    catch {$('status').textContent='요청 실패 · 입력과 연결 상태를 확인하세요.';}
    finally {button.disabled=false;}
  };
  return button;
}
function describe(r) {
  const box=node('div');
  box.append(node('small',r.taskId+' · '+r.priority+' · '+time(r.timestamp)));
  for (const fact of r.findings) box.append(node('p','관측 · '+fact));
  if (r.opinion) box.append(node('p','규칙 판단 · '+r.opinion));
  if (r.ai) box.append(node('p','AI 의견 · '+r.ai.opinion+' ('+r.ai.model+')'));
  for (const item of r.recommendations) box.append(node('p','검토 · '+item));
  for (const issue of r.errors) box.append(node('p','오류 · '+issue));
  box.append(node('small','자료 기준 '+time(r.dataTimestamp)+' · '+r.sources.join(' / ')));
  return box;
}
function renderTeam(data,submit) {
  $('team').replaceChildren();
  const cards={...descriptions};
  for (const agent of data?.agents??[]) if (!cards[agent.id]) cards[agent.id]=[agent.label,'#405667',agent.label];
  for (const [id,[title,color,role,href]] of Object.entries(cards)) {
    const a=data?.agents.find(v=>v.id===id);
    const card=node('article');
    card.style.setProperty('--accent',color);
    const header=node('div');
    header.append(node('strong',id.toUpperCase()),node('span',id==='operator'&&a?.state==='WAITING'?'승인 대기':labels[a?.state]??'미연결','stamp'));
    card.append(header,node('small',title),node('p',a?.task?'진행 · '+a.task.kind:a?.last?.summary??role));
    if (a) {
      card.append(node('small','최근 '+time(a.last?.timestamp)),node('small','예정 '+(a.next?time(a.next):'미정')));
      if (a.last) {
        const detail=details('판단 근거와 자료',id);
        detail.append(describe(a.last));
        card.append(detail);
      }
    }
    const controls=node('div');
    if (href) {
      const link=node('a','상세 보기','btn');
      link.href=href;
      controls.append(link);
    }
    if (a && !a.task && a.state!=='DISABLED') controls.append(action('다시 확인',submit,{action:'refresh',agent:id}));
    card.append(controls);
    $('team').append(card);
  }
}
function policy(data,submit) {
  const box=details('일정 · 비용 · 알림 설정','policy');
  const form=node('form'),p=data.policy;
  const fields=node('div',null,'brain-grid');
  for (const [name,label] of Object.entries({threshold:'시세 경보 (%)',reminder:'재알림 간격 (분)',dailyUSD:'일일 USD (0은 월 한도만 적용)',
    estateCalls:'ESTATE 하루 호출 한도',marketCalls:'MARKET 하루 호출 한도'})) {
    const input=node('input');
    Object.assign(input,{name,type:'number',value:p[name],min:name==='threshold'?1:name==='reminder'?15:0,
      step:name==='dailyUSD'?'0.01':'1',required:true});
    const item=node('label',label);
    item.append(input);
    fields.append(item);
  }
  for (const name of ['alerts',...data.agents.map(a=>a.id)]) {
    const item=node('label',name==='alerts'?'긴급 알림':name.toUpperCase());
    const input=node('input');
    Object.assign(input,{name,type:'checkbox',checked:name==='alerts'?p.alerts:!p.disabled.includes(name)});
    item.prepend(input);
    fields.append(item);
  }
  const save=node('button','운영 설정 저장','btn');
  form.append(fields,save);
  form.onsubmit=async e=>{
    e.preventDefault();
    const next={...p,disabled:[]};
    for (const f of fields.querySelectorAll('input')) {
      if (f.type==='number') next[f.name]=f.valueAsNumber;
      else if (f.name==='alerts') next.alerts=f.checked;
      else if (!f.checked) next.disabled.push(f.name);
    }
    try {await submit({action:'policy',policy:next});}
    catch {$('status').textContent='운영 설정 저장 실패';}
  };
  box.append(form);
  for (const a of data.agents) {
    const usage=data.usage.find(u=>u.category===a.category);
    box.append(node('p',a.id.toUpperCase()+' · 오늘 '+(usage?.calls??0)+'회 · '+(usage?.tokens??0)+' 토큰 · $'+((usage?.amount??0)/1e6).toFixed(6)));
  }
  return box;
}
function memory(m) {
  const box=details('조직 기억 · 업무 및 평가 지표','metrics');
  const grid=node('div',null,'studio-measures');
  for (const [name,value,a,b] of [['업무 성공률',m.success,m.ok,m.total],['평가 반영률',m.reflection,m.applied,m.feedback],
    ['사용자 평가 예측 정확도',m.accuracy,m.correct,m.evaluated]]) {
    const item=node('div');
    const ring=node('span',value==null?'—':value+'%','studio-ring');
    ring.style.setProperty('--progress',(value??0)+'%');
    item.append(ring,node('span',name+' · '+a+'/'+b));
    grid.append(item);
  }
  box.append(grid,node('p','확인된 장애 해소 '+m.resolved+'건 · 절약 시간은 기준 작업 시간이 없어 미산출'),
    node('small','오류 없이 끝난 업무 / 종료 업무 · 후속 의견에 포함한 평가 / 전체 평가 · 맞음 / 사용자가 채점한 예측'),
    node('p','사용자가 검증한 지식 · '+Object.entries(m.verified).map(([k,v])=>k.toUpperCase()+' '+v).join(' · ')));
  return box;
}
function renderOperations(data,submit) {
  const timeline=details('업무 타임라인 · 최근 '+data.timeline.length+'건','timeline');
  for (const t of data.timeline) {
    const line=details(time(t.created)+' · '+t.agent.toUpperCase()+' · '+(t.report?.summary??labels[t.state]),t.id);
    line.append(node('small',t.kind+' · '+t.id+(t.parent?' · 상위 '+t.parent:'')));
    if (t.report) {
      line.append(describe(t.report));
      const evaluate=type=>({action:'evaluate',id:t.id,type});
      line.append(action('지식 검증 완료',submit,evaluate('verified')));
      if (t.report.ai) line.append(action('예측 맞음',submit,evaluate('correct')),action('예측 틀림',submit,evaluate('incorrect')));
      if (t.report.failures?.length) {
        const note=node('textarea');
        note.placeholder='검증한 해결 방법';
        note.maxLength=500;
        line.append(note,action('해결 기록 저장',submit,()=>({...evaluate('solution'),note:note.value})));
      }
    }
    timeline.append(line);
  }
  const pending=details('승인 대기 '+data.decisions.length+'건','pending');
  pending.append(node('p','승인은 내부 인계용입니다. 병합·배포·외부 전송은 별도로 진행합니다.'));
  for (const d of data.decisions) {
    const note=node('textarea');
    note.placeholder='결정 사유';
    note.maxLength=500;
    const decision=accept=>({action:'decide',id:d.id,accept,note:note.value});
    pending.append(node('strong',d.subject),describe(d.draft),note,action('인계 승인',submit,()=>decision(true)),
      action('거절',submit,()=>decision(false)));
  }
  const direct=details('히나에게 우선 점검 요청','direct');
  const request=node('textarea');
  request.placeholder='예: 청약 일정과 경매장 시세 점검';
  request.maxLength=200;
  direct.append(node('p','관련 부서가 내부 자료를 다시 확인하고 이후 동급 보고에서 우선합니다.'),
    request,action('점검 요청',submit,()=>({action:'direct',instruction:request.value})));
  $('operations').replaceChildren(direct,pending,timeline,policy(data,submit));
  $('memory').replaceChildren(memory(data.metrics));
}
const seen=new Set();
export function renderStudio(data,submit) {
  const opened=[...document.querySelectorAll('#studio details[open],#studio-memory details[open]')].map(d=>d.dataset.key);
  const brief=$('brief');
  brief.replaceChildren();
  renderTeam(data,submit);
  if (!data) {
    $('status').textContent='개인 서버 연결 대기 · 기존 상세 화면 이용 가능';
    $('avatar').src=new URL('./assets/secretary.png',import.meta.url);
    $('operations').replaceChildren();
    $('memory').replaceChildren();
    return;
  }
  const working=data.agents.filter(a=>a.task).length;
  const errors=data.agents.filter(a=>a.state==='ERROR').length;
  $('status').textContent='실행 중 '+working+' · 오류 '+errors+' · 승인 대기 '+data.decisions.length+' · KST';
  const current=data.current;
  const critical=data.alerts.filter(r=>Date.now()-Date.parse(r.timestamp)<86400000)
    .sort((a,b)=>a.priority.localeCompare(b.priority));
  const file=errors||critical.some(r=>r.priority==='P0')?'hina-alert.gif':working?'hina-news.gif':'hina-idle.gif';
  const src=new URL('./assets/'+file,import.meta.url).href;
  if ($('avatar').src!==src) $('avatar').src=src;
  if (current) {
    const card=node('div',null,'brief');
    card.append(node('strong',current.headline),node('p',current.opinion));
    brief.append(card);
  }
  for (const r of critical.slice(0,3)) {
    const alert=details(r.priority+' · '+r.summary,'alert-'+r.taskId);
    alert.className='critical';
    alert.append(describe(r),action('하루 동안 알림 끄기',submit,{action:'evaluate',id:r.taskId,type:'mute'}));
    brief.append(alert);
    if (data.policy.alerts && !seen.has(r.taskId)) {
      seen.add(r.taskId);
      window.dispatchEvent(new CustomEvent('hina:news',{detail:{id:'studio-'+r.taskId}}));
    }
  }
  const daily=details('오전 9시 통합 보고 · 최근 '+data.reports.length+'일','daily');
  if (!data.reports.length) daily.append(node('p','첫 보고 대기 중'));
  for (const r of data.reports) {
    const item=details(r.day+' · '+r.headline,'day'+r.day);
    item.append(node('p',r.opinion));
    for (const [label,entries] of [['위험',r.risks],['기회',r.opportunities],['승인 대기',r.pending]]) {
      if (entries.length) item.append(node('p',label+' · '+entries.join(' / ')));
    }
    for (const [id,x] of Object.entries(r.results)) item.append(node('p',id.toUpperCase()+' · '+x.summary));
    item.append(node('small','다음 일정 '+time(r.next)));
    daily.append(item);
  }
  brief.append(daily);
  if (!$('operations').querySelector('form:focus-within,textarea:focus')) renderOperations(data,submit);
  for (const d of document.querySelectorAll('#studio details,#studio-memory details')) d.open=opened.includes(d.dataset.key);
}
renderStudio(null);
