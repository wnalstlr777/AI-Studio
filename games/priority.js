// Semantic state and urgency are independent. Never use display text for eligibility.
export function mark(node,tone,priority=3) {
  node.dataset.tone=tone;
  node.dataset.priority=priority;
  return node;
}
export function badge(text,tone='neutral',priority=3) {
  const span=mark(document.createElement('span'),tone,priority);
  span.className='signal';
  span.textContent=text;
  return span;
}
export function money(n) {
  return !Number.isFinite(n)||!n?'neutral':n>0?'good':'risk';
}
export function updateStatus(node) {
  const s=node.textContent;
  const error=/오류|실패|못했|없습니다.*재시도|만료|중단/.test(s);
  const action=/지연|이전 시세|재확인|다시 로그인|권한 필요/.test(s);
  mark(node,error?'risk':action?'action':/완료|연결됨|정상/.test(s)?'good':'neutral',error?0:action?1:4);
}
if(typeof document!=='undefined') {
  const monitor=new MutationObserver(entries=>{
    for(const node of new Set(entries.map(e=>e.target.parentElement?.closest('[role=status]')||
      e.target.closest?.('[role=status]')))) if(node) updateStatus(node);
  });
  for(const node of document.querySelectorAll('[role=status]:not(.secretary)')) {
    updateStatus(node);
    monitor.observe(node,{childList:true,characterData:true,subtree:true});
  }
}

const key='hina:forever:kr:horde:activity:1';
export function activity() {
  const rows=JSON.parse(localStorage.getItem(key)||'[]');
  if(!Array.isArray(rows)||rows.some(e=>!Number.isSafeInteger(e?.at)||e.at<0||e.at>8640000000000000||!['제작','매수','매도'].includes(e.kind))) throw Error('invalid activity');
  return rows;
}
export function editActivity(change) {
  try {
    const rows=activity();
    if(change(rows)===false) return false;
    localStorage.setItem(key,JSON.stringify(rows));
  } catch {
    alert('이 기기에 활동 기록을 저장하지 못했습니다. 기존 기록을 확인해 주세요.');
    return false;
  }
  window.dispatchEvent(new Event('hina-activity'));
  return true;
}
export function logCraft(row,at,undo,observedAt) {
  editActivity(rows=>{
    const i=rows.findIndex(e=>e.kind==='제작' && e.group===row.group && e.at===at);
    if(undo) {
      if(i>=0) rows.splice(i,1);
    } else if(i<0) rows.push({kind:'제작',at,group:row.group,id:row.id,name:row.name,
      cost:row.cost,profit:row.profit,observedAt,until:at+row.hours*3600000});
  });
}
export const stamp=at=>new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'})+' KST';
export function eventLine(ctx,x,top,bottom,recent) {
  ctx.save();
  ctx.fillStyle=ctx.strokeStyle=getComputedStyle(ctx.canvas).getPropertyValue('--signal-news').trim()||'#165baf';
  ctx.globalAlpha=recent?1:.72;
  ctx.lineWidth=2;
  ctx.setLineDash([4,4]);
  ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();
  ctx.translate(x,top);ctx.rotate(Math.PI/4);ctx.fillRect(-5,-5,10,10);
  ctx.restore();
}

const watchKey=id=>'hina:forever:kr:horde:watch:'+id;
export function watched(id) {
  try {return localStorage.getItem(watchKey(id))==='yes';} catch {return false;}
}
export function watchControl(id) {
  const button=document.createElement('button');
  button.type='button';
  const refresh=()=>{
    button.setAttribute('aria-pressed',String(watched(id)));
    button.textContent=watched(id)?'관심 해제':'관심 등록';
  };
  button.onclick=()=>{
    try {localStorage.setItem(watchKey(id),watched(id)?'no':'yes');}
    catch {return alert('이 기기에 관심 품목을 저장하지 못했습니다.');}
    refresh();
    window.dispatchEvent(new Event('hina-watch'));
  };
  refresh();
  return button;
}
