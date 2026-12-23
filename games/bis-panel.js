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
const place=s=>places[s]??s;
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
  return [types[s.type],place(s.place),s.boss && (s.component?'재료 '+s.component+' · ':'')+s.boss,
    s.condition,s.observations && '관측률 '+s.observations.join('% / ')+'%'].filter(Boolean).join(' · ');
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
  if (first) briefing.append(text('보호 성기사 교체 후보 · '+slotNames[first.slot]+' → '+gear[first.best.id].name));
  const draw=async()=>{
    if (!active || !box.open || box.querySelector('.bis')) return;
    const data=await metadata(market?.observedAt);
    if (!active || !box.open) return;
    const result=evaluate(p,market,data.prices);
    if (!result) return;
    const {rows,urgent,routes,purchases}=result;
    const name=id=>data.items?.[id]?.name ?? gear[id]?.name ?? '#'+id;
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
      text(route?'우선 공략 · '+place(route.name)+' → '+route.targets[0].source.boss:'검증된 파밍 장소 없음'));
    if (p.stats.melee_hit!=null) summary.append(text('근접 적중 '+p.stats.melee_hit+'% · 가이드 기준 8%까지 '+
      Math.max(0,8-p.stats.melee_hit).toFixed(2)+'%p'));
    const missing=rows.find(r=>r.current && !r.current.enchants.length && r.enchant && r.done) ??
      rows.find(r=>r.current && !r.current.enchants.length && r.enchant);
    if (missing) summary.append(text('마법부여 확인 · '+slotNames[missing.slot]+' 목표용 '+missing.enchant));
    if (purchases.length) summary.append(text('구매 비교 1순위 · '+name(purchases[0].id)+' '+gold(purchases[0].price.sale)));
    summary.append(muted('레벨 60 보호 탱커 기준 · 현재 특성 자동 판정 아님. 점수는 스탯 비교용이며 실제 생존율·위협 증가율이 아닙니다.'));
    content.append(summary);
    const sources=fold('평가 기준과 출처 · '+build.verified);
    sources.append(text('한국 호드 포에버 · '+build.phase+' · Thunder의 Forever Leveling BiS v1.18.2 / 순위판 '+build.rankVersion),
      text('방어 숙련도·방어도·체력·회피·무기 막기·방패 막기와 적중·숙련·주문 피해·무기 DPS 등을 가중 합산합니다. 적중은 전체 장비 기준 8%까지 반영합니다.'),
      text('고정 세트 보너스는 점수에 포함합니다. 기존 특수 효과나 세트 보너스를 잃으면 추천 우선도를 절반으로 낮춥니다. 발동 효과와 마법부여는 점수에서 제외합니다.'),
      text('장소 순위는 개선 점수에 두 관측률 중 낮은 값을 곱해 합산합니다. 공격대는 인원 모집 부담을 고려해 절반으로 계산합니다. 난이도는 인원 기준 추정입니다.'),
      text('관측률은 포에버 자료에 수록된 Icy Veins / Wowhead 순서이며 공식 확률이 아닙니다. 출처가 불명확한 드롭은 순위에서 제외합니다. 입장 선행 조건·공격대 귀속·주화 수량은 확인 전까지 미표시합니다.'));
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
      for (const t of r.targets) card.append(text(t.source.boss+' → '+name(t.id)+' · '+points(t.gain)));
      grid.append(card);
    }
    content.append(grid,el('h4','부위별 성장 경로'),muted('아이템 이름을 펼치면 능력치, 세트 변화, 획득 조건을 확인할 수 있습니다.'));
    function item(id,title,option,current,baseline) {
      const entry=gear[id], meta=data.items?.[id];
      const titleText=current?.name ?? name(id);
      const stats=values(current?equippedStats(current):entry?.stats);
      const detail=fold(title+' · '+titleText);
      const baselineStats=equippedStats(baseline);
      const head=detail.firstChild;
      const badge=icon(current?.mediaUrl??meta?.icon,'BiS',current?.quality);
      mark(badge,'gem');
      head.prepend(badge);
      head.dataset.itemId=String(id);
      describe(head,[titleText,'#'+id,stats,special[id],option && acquisition(option.source)]);
      detail.append(muted('#'+id+' · '+(meta?.name?'Battle.net KR · ':'')+(entry?'포에버 자료 '+entry.checked:'전정실')),
        text(stats || '고정 능력치 정보 없음'));
      if (special[id]) detail.append(text(special[id]));
      if (option) {
        detail.append(text(acquisition(option.source)),text('현재 대비 '+points(option.gain)+' · '+(values(Object.fromEntries(Object.entries(option.delta).filter(([key])=>Number.isFinite(baselineStats?.[key]) && Number.isFinite(entry?.stats?.[key]))))||'고정 수치 비교 없음')));
        for (const note of [...option.sets,...option.effects]) detail.append(text(note));
        if (meta?.level) detail.append(muted('필요 레벨 '+meta.level));
        if (entry.trade) detail.append(text('착용 시 귀속 · 경매장 '+gold(option.price?.sale)));
      }
      return detail;
    }
    for (const r of rows) {
      const d=fold(slotNames[r.slot]+' · '+(r.done?'최종 달성':r.best?'교체 후보 '+points(r.best.gain):'비교 필요'));
      d.dataset.slot=r.slot;
      const current=r.current;
      d.append(text((current?.name??'장비 미확인')+' → '+(r.step?name(r.step.id)+' → ':'')+name(r.final)));
      if (current) d.append(item(current.item,'착용',null,current));
      d.append(muted('현재 마법부여 · '+(current?.enchants.map(e=>e.text||e.key).join(', ')||'표시 없음')+
        (r.enchant?' / 목표 · '+r.enchant:'')));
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
    const b=tile(title,['#'+id,...details],i?.mediaUrl,symbol,i?.quality);
    if (!i?.mediaUrl) pending.push([id,b,symbol,i?.quality]);
    return b;
  }
  for (const key of new Set([...Object.keys(slotNames),...equipped.keys()])) {
    const i=equipped.get(key),r=targets.get(key);
    const label=i?.label??(key==='RANGED'?'원거리':slotNames[key]??key);
    const cell=el('div',null,'wow-slot');
    cell.dataset.slot=key;
    const symbol=label.slice(0,1);
    if (i?.item) {
      const current=item(i.item,i.name??'#'+i.item,[label,i.quality,i.level!=null?'아이템 레벨 '+i.level:'',
        p.level===60?values(equippedStats(i)):i.armor!=null?'방어도 '+i.armor:'',...Object.entries(i.attributes??{}).filter(([,n])=>Number.isFinite(n)).map(([k,n])=>k+' '+n),
        i.enchants?.map(e=>e.text??e.key).join(' · ')||'마법부여 표시 없음',i.set?'세트 #'+i.set:'',
        gear[i.item]?.source && acquisition(gear[i.item].source)],i,symbol);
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
      const goal=item(r.final,target.name,[label+' · '+status,'보호 성기사 · '+build.phase+' · Forever Leveling BiS v1.18.2 · '+build.verified,
        acquisition(target.source),'현재 '+(i?.name??'미확인'),diff.length?'공통 능력치 차이 '+diff.join(' · '):'수치 비교 보류',
        ...(opt?.sets??[]),special[r.final],'대안 '+r.options.filter(o=>o.id!==r.final).map(o=>gear[o.id].name).join(' · ')],null,'BiS');
      goal.classList.add('wow-goal');
      goal.lastChild.textContent=status==='교체 후보'?'후보':status;
      cell.append(goal);
    }
    slots.append(cell);
  }
  if (pending.length) metadata(market?.observedAt).then(data=>{
    for (const [id,b,symbol,q] of pending) {
      const src=data?.items?.[id]?.icon;
      if (src&&b.isConnected) b.firstChild.replaceWith(icon(src,symbol,q));
    }
  });
  return board;
}
