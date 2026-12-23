import {ko,grade,grades,itemName,equipmentKo} from './wow-ko.js';
import {describe,icon,mark,tile} from './item-detail.js';
import {gear,protection as build,patterns,special} from './forever-bis.js';
import {evaluate,equippedStats,labels,slotNames} from './bis-analysis.js';
import {gold,growth} from './character-analysis.js';
import {chart} from './cooldown-chart.js';
import {percent,kstDay,dayLabel} from './cooldown-trends.js';
import {appRoot} from '../ota/location.js';

const types={raid:'공격대',dungeon:'일반 던전',vendor:'상인 · 교환',quest:'퀘스트',upgrade:'세트 업그레이드',
  rep:'평판',craft:'전문기술 제작',world:'월드 드롭',currency:'주화 교환'};
const places={'Hyjal Summit':'하이잘 정상 · 20인','The Barrow Deeps':'지하 심굴 · 10인',
  'Stratholme - Undead':'스트라솔름 · 언데드','Stratholme - Living':'스트라솔름 · 수도원',
  'Upper Blackrock Spire':'검은바위 첨탑 상층','Lower Blackrock Spire':'검은바위 첨탑 하층',
  'Dire Maul East':'혈투의 전장 동부','Dire Maul North':'혈투의 전장 북부','Dire Maul West':'혈투의 전장 서부',
  Scholomance:'스칼로맨스',Maraudon:'마라우돈'};
const place=s=>places[s]??ko(s);
const el=(tag,text,cls)=>{
  const n=document.createElement(tag);
  if (text!=null) n.textContent=text;
  if (cls) n.className=cls;
  return n;
};
const text=s=>el('p',s);
const muted=s=>el('p',s,'muted');
const signed=v=>(v>0?'+':'')+v;
const points=v=>v==null?'계산 보류':signed(v)+'점';
const values=stats=>Object.entries(stats??{}).filter(([,v])=>v).map(([k,v])=>
  (labels[k]??k)+' '+signed(v)).join(' · ');
function fold(title) {
  const d=el('details',null,'menu-disclosure');
  d.append(el('summary',title));
  return d;
}
function acquisition(s) {
  if (!s.verified) return types[s.type]+' · 세부 획득처 검증 대기';
  return [types[s.type],place(s.place),s.boss && (s.component?'재료 '+ko(s.component)+' · ':'')+ko(s.boss),
    ko(s.condition),s.observations && '관측률 '+s.observations.join('% / ')+'%'].filter(Boolean).join(' · ');
}

let load, lastMarket;
function metadata(at){
  if (lastMarket!==at) { load=null; lastMarket=at; }
  load??=fetch(new URL('games/wow-bis.json',appRoot(import.meta.url)),{credentials:'omit',cache:'no-cache',
    signal:AbortSignal.timeout(12000)}).then(r=>r.ok?r.json():Promise.reject()).catch(()=>({}));
  return load;
}
export function bisPanel(box,profile,market,briefing) {
  let dispose;
  let active=true;
  const p=profile.days.at(-1);
  const first=evaluate(p)?.urgent[0];
  if (first) briefing.append(text('보호 성기사 교체 후보 · '+slotNames[first.slot]+' → '+itemName(first.best.id)));
  const draw=async()=>{
    if (!active || !box.open || box.querySelector('.bis')) return;
    const data=await metadata(market?.observedAt);
    if (!active || !box.open) return;
    const result=evaluate(p,market,data.prices);
    if (!result) return;
    const {rows,urgent,routes,purchases}=result;
    const name=id=>itemName(id,data.items?.[id]?.name);
    const content=el('div',null,'bis');
    const best=urgent[0],route=routes[0];
    const progress=el('div',null,'bis-progress');
    const meter=el('progress');
    meter.max=rows.length;
    meter.value=result.done;
    meter.setAttribute('aria-label','1페이즈 BiS 달성률');
    progress.append(el('strong',build.phase+' · '+result.done+'/'+rows.length+' 부위 ('+
      Math.round(result.done/rows.length*100)+'%)'),meter,el('span','공격대 이전 목표 '+result.pre+'/'+rows.length));
    content.append(progress);
    const summary=el('section',null,'bis-note');
    summary.append(el('h4','히나의 보호 성기사 파밍 제안'),
      text(best?'먼저 비교 · '+slotNames[best.slot]+' → '+name(best.best.id)+' ('+points(best.best.gain)+')':'확인된 양수 개선 후보가 없습니다.'),
      text(route?'우선 공략 · '+place(route.name)+' → '+ko(route.targets[0].source.boss):'검증된 파밍 장소 없음'));
    if (p.stats.melee_hit!=null) summary.append(text('근접 적중 '+p.stats.melee_hit+'% · 가이드 기준 8%까지 '+
      Math.max(0,8-p.stats.melee_hit).toFixed(2)+'%p'));
    const missing=rows.find(r=>r.current && !r.current.enchants.length && r.enchant && r.done) ??
      rows.find(r=>r.current && !r.current.enchants.length && r.enchant);
    if (missing) summary.append(text('마법부여 확인 · '+slotNames[missing.slot]+' 목표용 '+ko(missing.enchant)));
    if (purchases.length) summary.append(text('구매 비교 1순위 · '+name(purchases[0].id)+' '+gold(purchases[0].price.sale)));
    summary.append(muted('레벨 60 보호 탱커 기준 · 현재 특성 자동 판정 아님. 점수는 스탯 비교용이며 실제 생존율·위협 증가율이 아닙니다.'));
    content.append(summary);
    const sources=fold('평가 기준과 출처 · '+build.verified);
    sources.append(text('한국 호드 포에버 · '+build.phase+' · 썬더의 포에버 장비 가이드 1.18.2 / 순위판 '+build.rankVersion),
      text('방어 숙련도·방어도·체력·회피·무기 막기·방패 막기와 적중·숙련·주문 피해·무기 초당 피해 등을 가중 합산합니다. 적중은 전체 장비 기준 8%까지 반영합니다.'),
      text('고정 세트 보너스는 점수에 포함합니다. 기존 특수 효과나 세트 보너스를 잃으면 추천 우선도를 절반으로 낮춥니다. 발동 효과와 마법부여는 점수에서 제외합니다.'),
      text('장소 순위는 개선 점수에 두 관측률 중 낮은 값을 곱해 합산합니다. 공격대는 인원 모집 부담을 고려해 절반으로 계산합니다. 난이도는 인원 기준 추정입니다.'),
      text('관측률은 포에버 자료에 수록된 아이시 베인즈 / 와우헤드 순서이며 공식 확률이 아닙니다. 출처가 불명확한 드롭은 순위에서 제외합니다. 입장 선행 조건·공격대 귀속·주화 수량은 확인 전까지 미표시합니다.'));
    for (const [title,url] of [['BiS·아이템 자료',build.source],['한국 1차 공격대',build.raids],['제작 재료',build.recipes]]) {
      const link=el('a',title,'btn');link.href=url;link.target='_blank';link.rel='noopener noreferrer';sources.append(link);
    }
    content.append(sources);
    const weekly=fold('최근 7일 장비 변화');
    const days=profile.days.filter(d=>kstDay(d.at)>kstDay(p.at)-7);
    if (days.length<2) weekly.append(muted('비교할 관측일이 부족합니다.'));
    for (let i=days.length-1;i>0;i--) {
      const prev=evaluate(days[i-1]), next=evaluate(days[i]);
      weekly.append(el('strong',dayLabel(kstDay(days[i-1].at))+' → '+dayLabel(kstDay(days[i].at))+
        (prev&&next?' · BiS '+prev.done+' → '+next.done+'부위':'')),text(growth(days[i],days[i-1]).join(' · ')));
    }
    content.append(weekly,el('h4','파밍 장소 순위'));
    const grid=el('div',null,'bis-grid');
    for (const [i,r] of routes.entries()) {
      const card=el('article');
      card.append(el('strong',(i+1)+' · '+place(r.name)),muted(r.targets.length+'개 · '+(r.type==='raid'?'공격대 · 모집 부담 높음':'던전 · 모집 부담 보통')));
      for (const t of r.targets) {
        const label=name(t.id);
        const target=tile(label,['획득처 · '+acquisition(t.source),'능력치 · '+values(gear[t.id].stats),
          '교체 효과 · 비교 점수 '+points(t.gain),...t.sets],data.items?.[t.id]?.icon,'장',data.items?.[t.id]?.quality??equipmentKo[t.id]?.[1]);
        target.lastChild.prepend(el('small',ko(t.source.boss)));
        target.lastChild.append(el('small','비교 점수 '+points(t.gain)));
        card.append(target);
      }
      grid.append(card);
    }
    content.append(grid,el('h4','부위별 성장 경로'),muted('아이템 이름을 펼치면 능력치, 세트 변화, 획득 조건을 확인할 수 있습니다.'));
    function item(id,title,option,current,baseline) {
      const entry=gear[id], meta=data.items?.[id];
      const titleText=current?itemName(id,current.name):name(id);
      const stats=values(current?equippedStats(current):entry?.stats);
      const quality=current?.quality??meta?.quality??equipmentKo[id]?.[1];
      const detail=fold('');
      detail.classList.add('bis-piece');
      const baselineStats=equippedStats(baseline);
      const head=detail.firstChild;
      const badge=icon(current?.mediaUrl??meta?.icon,'BiS',quality);
      mark(badge,'gem');
      grade(head,quality);
      const identity=el('span',null,'bis-identity');
      identity.append(el('small',title),el('strong',titleText));
      head.append(badge,identity);
      if (grades[quality]) head.append(el('span',grades[quality],'bis-rank'));
      head.dataset.itemId=String(id);
      const source=option && acquisition(option.source);
      const change=option && values(Object.fromEntries(Object.entries(option.delta).filter(([key])=>
        Number.isFinite(baselineStats?.[key]) && Number.isFinite(entry?.stats?.[key]))));
      describe(head,[titleText,title,stats && '능력치 · '+stats,special[id],change && '교체 효과 · '+change,
        source && '획득처 · '+source,'출처 · 포에버 장비 가이드 · '+build.verified+' · #'+id]);
      const row=(label,value,cls='')=>{
        const field=el('div',null,'bis-field '+cls);
        field.append(el('b',label),el('span',value));
        detail.append(field);
      };
      row('능력치',stats||'고정 능력치 미제공');
      if (special[id]) row('특수 효과',special[id],'bis-effect');
      if (option) {
        row('교체 효과',change||'공통 수치 비교 보류','bis-effect');
        row('비교 점수',points(option.gain));
        for (const note of [...option.sets,...option.effects]) row('조합 변화',note);
        row('획득처',source,'bis-source');
        if (meta?.level) row('필요 레벨',meta.level);
        if (entry.trade) row('착용 시 귀속','경매장 '+gold(option.price?.sale));
      }
      detail.append(el('small','#'+id+' · '+(meta?.name?'배틀넷 한국 · ':'')+(entry?'포에버 자료 '+entry.checked:'전정실'),'bis-ref'));
      return detail;
    }
    for (const r of rows) {
      const d=fold(slotNames[r.slot]+' · '+(r.done?'최종 달성':r.best?'교체 후보 '+points(r.best.gain):'비교 필요'));
      const goalName=el('strong',name(r.final),'bis-slot-name');
      grade(goalName,data.items?.[r.final]?.quality??equipmentKo[r.final]?.[1]);
      d.firstChild.append(goalName);
      d.dataset.slot=r.slot;
      const current=r.current;
      d.append(text((current?itemName(current.item,current.name):'장비 미확인')+' → '+(r.step?name(r.step.id)+' → ':'')+name(r.final)));
      if (current) d.append(item(current.item,'착용',null,current));
      d.append(muted('현재 마법부여 · '+(current?.enchants.map(e=>ko(e.text)||e.key).join(', ')||'표시 없음')+
        (r.enchant?' / 목표 · '+ko(r.enchant):'')));
      for (const o of r.options) {
        const title=[o.id===r.pre?'공격대 이전':'',o.id===r.final?'최종 BiS':'',
          o===r.best?'추천':'',o.owned?'착용 중':''].filter(Boolean).join(' · ') || '대체';
        d.append(item(o.id,title,o,undefined,current));
      }
      content.append(d);
    }
    const shop=fold('경매장과 직접 제작 비교');
    const choices=rows.flatMap(r=>r.options).filter(o=>o.price);
    if (choices.length) {
      const select=el('select');
      select.setAttribute('aria-label','거래 장비');
      for (const o of choices) select.add(new Option(name(o.id),o.id));
      const plot=el('div');
      const renderPrice=()=>{
        dispose?.();
        plot.replaceChildren();
        const o=choices[select.selectedIndex], q=o.price;
        plot.append(text('등록가 '+gold(q.sale)+' · 제작 원가 '+gold(q.cost)),
          text('7일 대비 '+percent(q.week)+' · 30일 대비 '+percent(q.month)),
          text(o.owned?'착용 중':o.available?q.advice:'구매 보류'));
        if (q.efficiency!=null) plot.append(text('골드당 '+Number(q.efficiency.toPrecision(3))+'점'));
        if (patterns[o.id]) plot.append(muted(patterns[o.id].skill+' · 재료 직접 매입 기준, 수수료·의뢰비 제외'));
        plot.append(muted(dayLabel(q.end)+' 기준 · 최근 90일 중앙값 · 자료 없는 날짜는 공백'));
        dispose=chart(plot,[['등록가',d=>q.points.get(d)?.sale],['재료비',d=>q.points.get(d)?.cost]],q.end-89,q.end,null);
      };
      select.onchange=renderPrice;
      shop.append(select,plot);
      renderPrice();
    } else shop.append(muted('같은 경매장 시세 수집 대기'));
    content.insertBefore(shop,weekly);
    box.replaceChildren(box.firstChild,content);
  };
  box.addEventListener('toggle',draw);
  if (box.open) draw();
  return ()=>{active=false;dispose?.();};
}

// Slot pairing is shared with the full guide, including interchangeable rings.
export function equipmentBoard(p,market,stats) {
  const board=el('div',null,'wow-board');
  const slots=el('div',null,'wow-slots');
  board.append(slots,stats);
  const result=evaluate(p,market);
  const targets=new Map(result?.rows.map(r=>[r.slot,r]));
  const equipped=new Map(p.equipment.map(i=>[i.slot,i]));
  const pending=[];
  function item(id,title,details,i,symbol) {
    const quality=i?.quality??equipmentKo[id]?.[1];
    const b=tile(title,[...details,'아이템 번호 '+id],i?.mediaUrl,symbol,quality);
    if (!i?.mediaUrl) pending.push([id,b,symbol,i?.quality]);
    return b;
  }
  for (const key of new Set([...Object.keys(slotNames),...equipped.keys()])) {
    const i=equipped.get(key),r=targets.get(key);
    const label=key==='RANGED'?(i?.label??'원거리'):slotNames[key]??ko(i?.label??key);
    const cell=el('div',null,'wow-slot');
    cell.dataset.slot=key;
    const symbol=label.slice(0,1);
    if (i?.item) {
      const current=item(i.item,itemName(i.item,i.name),[label,i.level!=null?'아이템 레벨 '+i.level:'',
        i.armor!=null?'방어도 '+i.armor:'',i.dps!=null?'초당 피해 '+Number(i.dps.toFixed(2)):'',
        ...Object.entries(i.attributes??{}).filter(([,n])=>Number.isFinite(n)).map(([k,n])=>ko(k)+' '+n),
        '마법부여 · '+(i.enchants?.map(e=>ko(e.text)??e.key).join(' · ')||'표시 없음'),i.set?'세트 #'+i.set:'',
        gear[i.item]?.source && '획득처 · '+acquisition(gear[i.item].source)],i,symbol);
      mark(current.firstChild,({HEAD:'helm',MAIN_HAND:'sword',OFF_HAND:'shield',FINGER_1:'ring',FINGER_2:'ring',TRINKET_1:'gem',TRINKET_2:'gem',RANGED:'bow'})[key]);
      current.lastChild.prepend(el('small',label+(i.level!=null?' · '+i.level:'')+(r?.done?' · 일치':'')));
      cell.append(current);
    } else cell.append(el('span',label+' · '+(i?.empty===true?'빈 슬롯':'미제공'),'wow-empty'));
    if (r) {
      const target=gear[r.final],opt=r.options.find(o=>o.id===r.final);
      const old=equippedStats(i);
      const diff=Object.entries(target.stats??{}).filter(([k,v])=>Number.isFinite(v)&&Number.isFinite(old?.[k]))
        .map(([k,v])=>(labels[k]??k)+' '+signed(Number((v-old[k]).toFixed(2))));
      const status=r.done?'일치':r.best?.id===r.final?'교체 후보':'목표';
      const goal=item(r.final,itemName(r.final),[label+' · '+status,'능력치 · '+values(target.stats),'출처 · 보호 성기사 · '+build.phase+' · 포에버 장비 가이드 1.18.2 · '+build.verified,
        '획득처 · '+acquisition(target.source),'현재 장비 · '+(i?itemName(i.item,i.name):'미확인'),diff.length?'교체 효과 · '+diff.join(' · '):'수치 비교 보류',
        ...(opt?.sets??[]),special[r.final],'대안 · '+r.options.filter(o=>o.id!==r.final).map(o=>itemName(o.id)).join(' · ')],null,'BiS');
      goal.classList.add('wow-goal');
      if(r.done || r.best?.id===r.final) goal.dataset.tone=r.done?'good':'action';
      goal.lastChild.textContent=status==='교체 후보'?'후보':status;
      cell.append(goal);
    }
    slots.append(cell);
  }
  if (pending.length) metadata(market?.observedAt).then(data=>{
    for (const [id,b,symbol,q] of pending) {
      const src=data?.items?.[id]?.icon;
      if (!b.isConnected) continue;
      const quality=q??data.items?.[id]?.quality??equipmentKo[id]?.[1];
      grade(b,quality);
      if (src) b.firstChild.replaceWith(icon(src,symbol,quality));
    }
  });
  return board;
}
