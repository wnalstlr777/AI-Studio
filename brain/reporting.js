import {dayInKorea} from '../house/data.js';
import {compare,hash,paths} from './facts.js';

const money=n=>n==null?'확인 필요':n.toLocaleString('ko-KR')+'코퍼';
const unique=a=>[...new Set(a.filter(Boolean))];
export function review(category,facts,prior,threshold,profile={}) {
  const {rows,changes}=compare(category,facts,prior);
  const common={dataTimestamp:facts.at,sources:[paths[category]],changes:changes.slice(0,30)};
  if (category==='HOUSE') {
    const live=rows.filter(r=>!r.canceled&&!r.overdue);
    const urgent=live.filter(r=>r.deadline);
    const preferred=profile.areas?.split(/[,\s]+/).filter(Boolean)??[];
    const matches=live.filter(r=>preferred.some(a=>r.area?.includes(a)));
    const lead=urgent[0]??matches[0]??live[0];
    const findings=unique([...urgent,...matches,...live].map(r=>r.name+' · '+(r.end||'일정 미확인')+
      (r.winner?' · 발표 '+r.winner:''))).slice(0,8);
    const detail=[];
    if (lead) {
      const unit=lead.units.filter(u=>u.price>0).sort((a,b)=>a.price-b.price)[0];
      if (unit) {
        detail.push('최저 분양가 '+unit.price.toLocaleString('ko-KR')+'원');
        if (unit.districtDifferencePct!=null) detail.push('자치구 전월 ㎡당 중앙값 대비 '+unit.districtDifferencePct+'%');
        const amount=Number(profile.assets?.replaceAll(',',''));
        if (profile.assets?.trim() && Number.isSafeInteger(amount) && amount>=0)
          detail.push('분양가와 총자산의 단순 차이 '+(unit.price-amount).toLocaleString('ko-KR')+'원 · 필요 현금 별도 확인');
      }
      detail.push('공식 공고에서 신청 자격·납입 일정·대출·교통 확인');
      if (lead.url) common.sources.push(lead.url);
    }
    const local=facts.districtMarket;
    if (local?.month) {
      const districts=Object.keys(local.sales??{}).filter(k=>preferred.includes(k)||lead?.area?.includes(k));
      for (const district of districts.slice(0,4)) {
        for (const [key,title] of [['sales','매매'],['jeonse','전세']]) {
          const current=local[key]?.[district]?.medianWonPerM2;
          const previous=prior?.districtMarket?.[key]?.[district]?.medianWonPerM2;
          if (!current) continue;
          findings.push(local.month+' '+district+' '+title+' ㎡당 중앙값 '+current.toLocaleString('ko-KR')+'원'+
            (previous && previous!==current?' · 직전 관측 대비 '+((current/previous-1)*100).toFixed(1)+'%':''));
        }
      }
      if (local.rentStatus!=='ready') findings.push('전세 자료 미확인');
    }
    const missing=facts.unavailable??[];
    if (missing.length) findings.push('수집 지연 · '+missing.join(', '));
    return {...common,priority:urgent.length||missing.length?'P1':'P2',findings,
      topic:hash([urgent.map(r=>[r.id,r.end,r.deadline]),missing]),
      summary:'청약 '+live.length+'건 · 마감 임박 '+urgent.length+'건 · 관심 지역 '+matches.length+'건',
      opinion:lead?lead.name+' 공고의 '+(urgent.length?'접수 기한을 먼저 확인하세요.':'자금 부담과 신청 조건을 비교하세요.'):'신청 검토 가능한 공고가 없습니다.',
      recommendations:detail,suggestedTasks:changes.some(x=>x.event==='신규')&&lead?['preferences']:[]};
  }
  const movers=rows.filter(r=>Math.abs(r.previous?.pricePct)>=threshold)
    .sort((a,b)=>Math.abs(b.previous.pricePct)-Math.abs(a.previous.pricePct));
  const best=rows.filter(r=>r.profit>0).sort((a,b)=>(b.daily??0)-(a.daily??0)||b.profit-a.profit)[0];
  const findings=movers.slice(0,6).map(r=>r.name+' '+r.previous.pricePct+'% · 최저 '+money(r.price)+' · 등록 '+r.listed+'개');
  if (best) findings.push(best.name+' 1회 차익 '+money(best.profit)+' · 재료 '+money(best.cost)+
    (best.hours?' · '+best.hours+'시간 · 하루 '+money(best.daily):''));
  const lead=movers[0];
  return {...common,priority:lead?'P1':'P2',summary:'시세 변동 기준 초과 '+movers.length+'건 · '+(best?.name??'양의 제작 차익 미확인'),
    findings,topic:hash(movers.map(r=>[r.id,Math.sign(r.previous.pricePct)])),
    opinion:lead?lead.name+(lead.previous.pricePct>0?' 상승 · 보유분 판매 전 등록 물량을 확인하세요.':' 하락 · 공급 증가 여부를 확인한 뒤 매입을 검토하세요.'):
      best?best.name+'의 재료 확보와 쿨타임을 먼저 확인하세요.':'시세를 더 관찰하세요.',
    recommendations:['등록가 기준 · 체결량과 실제 판매가는 미확인'],
    related:rows.filter(r=>r.inputs?.some(([id])=>movers.some(m=>m.id===id)))
      .slice(0,6).map(r=>r.name+' · 제작비 '+money(r.cost)+' · 차익 '+money(r.profit)),
    suggestedTasks:lead?['materials']:[]};
}

export function notify(q,r,policy) {
  if (!['P0','P1'].includes(r.priority) || !policy.alerts || r.status==='unchanged') return;
  const topic=hash([r.agentId,r.priority,r.topic??r.summary]);
  const last=q.db.one('SELECT at FROM alerts WHERE topic=? ORDER BY rowid DESC LIMIT 1',topic);
  if (last && Date.parse(r.timestamp)-Date.parse(last.at)<policy.reminder*60000) return;
  if (q.get('mute:'+topic,0)>Date.parse(r.timestamp)) return;
  q.db.run('INSERT OR IGNORE INTO alerts VALUES(?,?,?,?)',r.taskId,topic,r.timestamp,JSON.stringify(r));
}
export function synthesize(reports,pending,next) {
  const ranked=reports.filter(r=>r && r.priority!=='P3').sort((a,b)=>a.priority.localeCompare(b.priority));
  const risks=unique(ranked.filter(r=>r.priority<='P1').map(r=>r.summary));
  const opportunities=unique(ranked.filter(r=>r.status!=='failed'&&['estate','market','scout'].includes(r.agentId)).map(r=>r.opinion));
  const lead=ranked[0];
  const other=ranked.find(r=>r.agentId!==lead?.agentId && r.priority!=='P3' && r.opinion);
  const decision=lead?.ai?.opinion||lead?.recommendations[0]||lead?.opinion;
  return {headline:lead?lead.summary:'검토할 새 보고 없음',risks,opportunities,pending,next,
    opinion:lead?(risks.length?'긴급 사항부터 확인하세요. ':'오늘은 다음 검토를 권합니다. ')+decision+
      (other?' 그다음 '+other.agentId.toUpperCase()+' · '+other.opinion:'')+(pending.length?' 승인 대기 업무는 근거 확인 후 결정하세요.':''):'추가 판단에 필요한 정보를 기다리고 있습니다.',
    results:Object.fromEntries(reports.filter(Boolean).map(r=>[r.agentId,{taskId:r.taskId,summary:r.summary}]))};
}
export function rollup(q,now,reports,pending,next) {
  const key=dayInKorea(now);
  const current=synthesize(reports,pending,next);
  const due=(now.getUTCHours()+9)%24>=9;
  if (due && reports.some(Boolean)) q.db.run('INSERT OR IGNORE INTO rollups VALUES(?,?)',key,
    JSON.stringify({...current,at:now.toISOString(),day:key}));
  return current;
}
