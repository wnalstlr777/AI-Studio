import {ledger} from './cooldown-chart.js';
import {activity,badge,watchControl,watched} from './priority.js';
import { analyze } from './profit.js';

const byId = id => document.getElementById('profit-'+id);
const controls = byId('controls');
const fields = [...controls.querySelectorAll('input,select')];
const labels = ['품목 · 상세','구매·제작비','판매 기대값','예상 순수익','수익률'];
const quality = {2:'고급',3:'희귀',4:'영웅'};
const percent = n => n == null ? '보류' : n.toFixed(1)+'%';
const time = at => new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST';
const tone = n => n == null ? 'muted' : n > 0 ? 'profit-up' : n < 0 ? 'profit-down':'';
function el(tag,text,style) {
  const node = document.createElement(tag);
  node.textContent = text ?? '';
  if (style) node.className = style;
  return node;
}
function settings() {
  const values = {};
  for (const f of fields) values[f.name] = f.type === 'checkbox' ? f.checked :
    f.type === 'number' ? (f.value ? f.valueAsNumber : null) : f.value;
  return values;
}
const key = 'wow-forever-kr-profit-v1';
try {
  const saved = JSON.parse(localStorage.getItem(key));
  for (const f of fields) if (saved?.[f.name] != null && !['confirmed','fresh','verified'].includes(f.name)) {
    f.value = saved[f.name];
  }
} catch { /* Storage is optional. */ }

function materialPrices(data, gold) {
  const container = byId('prices');
  container.replaceChildren();
  const changes = [];
  let events=[];
  try {events=activity();} catch {container.append(badge('기기 기록 확인 실패','risk',0));}
  for (const [id,name] of Object.entries(data.materials)) {
    const book = data.books[id];
    const price = book?.tiers[0][0];
    const previous = data.history.at(-2)?.prices[id];
    const delta = previous && price ? price-previous : null;
    if (delta) changes.push({name,delta,ratio:delta/previous});
    const line = el('details',null,'menu-disclosure');
    const title = el('summary',name+' #'+id);
    title.append(el('small',book ? '최저 '+gold(price)+' · 평균 '+gold(book.mean)+' · 등록 '+book.listed+'개' +
      (delta == null ? '' : ' · 직전 대비 '+(delta>0?'+':'')+gold(delta)) : '등록가 없음',tone(delta)));
    const log=events.filter(e=>e.id===Number(id));
    const controls=el('div',null,'signal-row');
    controls.append(watchControl(id));
    if(previous && Math.abs(delta/previous)>=.1) title.append(badge((watched(id)?'관심 · ':'')+(delta>0?'급등 ':'급락 ')+percent(100*delta/previous),delta>0?'action':'risk',watched(id)?1:3));
    line.append(title,controls);
    const history = el('ol');
    const values = data.history.map(p=>p.prices[id]).filter(Boolean);
    if (values.length > 1) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 300 80');
      const min = Math.min(...values), range = Math.max(...values)-min || 1;
      let segment = '';
      data.history.forEach(({prices},i)=>{
        if (!prices[id]) { segment = ''; return; }
        const point = (5+290*i/(data.history.length-1))+','+(74-68*(prices[id]-min)/range);
        if (segment) {
          const line = document.createElementNS(svg.namespaceURI,'polyline');
          line.setAttribute('points',segment+' '+point);
          line.setAttribute('stroke','#617786');
          line.setAttribute('stroke-width','2');
          svg.append(line);
        }
        if(i===data.history.length-1 || !segment) {
          const dot=document.createElementNS(svg.namespaceURI,'circle');
          const [x,y]=point.split(',');
          dot.setAttribute('cx',x);dot.setAttribute('cy',y);dot.setAttribute('r',i===data.history.length-1?'4':'2');
          dot.setAttribute('fill','#24533b');svg.append(dot);
        }
        segment = point;
      });
      const times=data.history.map(p=>Date.parse(p.at));
      for(const e of log) {
        const i=times.findIndex(t=>t>=e.at);
        if(i<0||e.at<times[0]) continue;
        const pos=i===0?0:i-1+(e.at-times[i-1])/(times[i]-times[i-1]);
        const x=5+290*pos/(times.length-1);
        const path=document.createElementNS(svg.namespaceURI,'path');
        path.setAttribute('d','M'+x+' 4v72');path.setAttribute('stroke','#155aaa');path.setAttribute('stroke-width','2');path.setAttribute('stroke-dasharray','4 3');
        svg.append(path);
        const marker=document.createElementNS(svg.namespaceURI,'circle');
        marker.setAttribute('cx',x);marker.setAttribute('cy','5');marker.setAttribute('r','4');marker.setAttribute('fill','#155aaa');
        svg.append(marker);
      }
      line.append(svg);
    }
    for (const p of data.history.slice().reverse()) history.append(el('li',time(p.at)+' · '+gold(p.prices[id])));
    line.dataset.material=id;
    const redraw=()=>{
      materialPrices(data,gold);
      container.querySelector('[data-material="'+id+'"]').open=true;
    };
    controls.addEventListener('click',redraw);
    ledger(line,{id:Number(id),name},log,redraw);
    line.append(history);
    container.append(line);
  }
  return changes.sort((a,b)=>Math.abs(b.ratio)-Math.abs(a.ratio))[0];
}

function showRows(data, list, gold) {
  const box = byId('list');
  const header = el('div',null,'profit-row profit-header');
  header.append(...labels.map(name=>el('strong',name)));
  box.replaceChildren(header);
  if (!list.length) box.append(el('p','조건에 맞는 품목이 없습니다.','muted'));
  let offset = 0;
  const more = el('button','다음 30개 보기','btn');
  more.type = 'button';
  function batch() {
    more.remove();
    for (const r of list.slice(offset,offset+30)) {
      const detail = el('details');
      const title = el('summary',null,'profit-row');
      const name = el('strong',r.name+' ▾');
      name.append(el('small',r.kind,'muted'));
      title.append(name);
      const values = [gold(r.cost),gold(r.gross),gold(r.profit),percent(r.roi)];
      values.forEach((value,i)=>{
        const cell = el('span',null,i>=2 ? tone(r.profit) : '');
        cell.append(el('span',labels[i+1],'profit-label'),el('strong',value,i===3 && r.roi>=20?'profit-high':''));
        title.append(cell);
      });
      detail.append(title,el('p','#'+r.id+' · '+r.skill+(r.rank?' '+r.rank:'')+' · '+r.quantity+'개'+
        (r.level?' · '+quality[r.quality]+' '+r.type+' · 아이템 레벨 '+r.level+' · 착용 요구 '+r.required+' · 추출 그룹 '+r.groupId:'')+
        (r.hours?' · '+r.hours+'시간':'')));
      if (r.groupId && !r.outcomes) detail.append(el('p','추출 확률·수량 미확인 · 분석 보류','muted'));
      else {
        if (r.groupId) detail.append(el('p',(r.verified?'검증 완료':'미검증')+' · '+data.groups[r.groupId].source));
        for (const o of r.outcomes) {
          const book = data.books[o.id];
          detail.append(el('p',(data.materials[o.id] ?? r.name)+' #'+o.id+
            (r.groupId?' · '+o.bps/100+'% · '+o.min+'~'+o.max+'개 (평균 '+o.mean+')':'')+
            ' · 단가 '+gold(book?.tiers[0][0])+' · 등록 '+(book?.listed ?? 0)+'개'));
        }
      }
      const parts = el('ul');
      for (const [id,n] of r.inputs) {
        const part = r.parts?.find(p=>p.id===id);
        parts.append(el('li',(data.names[id] ?? (id===r.id?r.name:'#'+id))+' ×'+n+
          (part?' · 구매 '+gold(part.price)+(part.made!=null?' / 직접 제작 '+gold(part.made):'')+
            (data.intermediates[id]?' → '+(part.craft?'직접 제작':'구매'):''):'')));
        if (part?.craft) for (const sub of part.ingredients) parts.append(el('li','↳ '+(data.names[sub.id] ?? sub.id)+' ×'+sub.count+' · '+gold(sub.price)));
      }
      detail.append(parts,el('p',r.cost===null?'매입 수량 또는 시세 부족':'판매 수수료 '+gold(r.fee),'muted'));
      box.append(detail);
    }
    offset+=30;
    if (offset<list.length) box.append(more);
  }
  more.onclick = batch;
  batch();
}

export function profitPanel(format, refresh) {
  const summary = byId('summary');
  const gold = n => n == null ? '보류':format(Math.floor(n));
  let market, offline, change, timer;
  function schedule() {
    clearTimeout(timer);
    const minutes = settings().interval;
    timer = setTimeout(refresh,(minutes>=5 && minutes<=1440?minutes:60)*60000);
  }
  function draw() {
    const data = market?.enchant;
    if (!data) {
      summary.textContent = '전문기술 시세 수집 대기 · 데이터 확인 전에는 추천하지 않습니다.';
      byId('prices').textContent = '한국 호드 경매장 데이터 대기 중';
      return;
    }
    if (fields.some(f=>!f.checkValidity())) {
      summary.textContent = '설정 범위를 확인해 주세요.';
      byId('list').replaceChildren();
      return;
    }
    const o = settings();
    const age = Date.now()-Date.parse(market.observedAt);
    const stale = offline || market.cooldown?.delayed || age > o.age*3600000 || age < 0;
    const result = analyze(market,{...o,enabled:o.confirmed && (!stale || !o.fresh),
      budget:o.budget==null?Infinity:Math.round(o.budget*10000),
      limit:o.limit==null?null:Math.round(o.limit*10000),minProfit:o.minProfit==null?null:Math.round(o.minProfit*100),
      minimum:Math.round(o.minimum*100),fee:Math.round(o.fee*100)});
    const {list,selected,cost,profit} = result;
    const positive = list.filter(r=>r.profit>0);
    const metrics = el('div',null,'profit-metrics');
    for (const [label,value] of [['수익 가능',positive.length+'개'],['최고 수익률',percent(positive.length?Math.max(...positive.map(r=>r.roi)):null)],
      ['추천 구매 합계',gold(cost)],['예상 총 순수익',gold(profit)]]) {
      const stat = el('div',label);
      stat.append(el('strong',value));
      metrics.append(stat);
    }
    summary.replaceChildren(metrics,el('small',time(market.observedAt)+' · 한국 호드 #'+market.houseId+
      ' · 수수료 '+o.fee+'%'+(o.confirmed?'':' 가정')+' · 아이템 조회 대기 '+data.pending+'개','muted'));
    if (stale) summary.append(el('p','갱신 지연 · 이전 시세입니다. 구매 전 재확인하세요.','profit-down'));
    if (change) summary.append(el('p',change.name+' 최저가가 직전보다 '+gold(Math.abs(change.delta))+(change.delta>0?' 올랐어요.':' 내렸어요.')));
    if (list.some(r=>r.groupId&&!r.outcomes)) summary.append(el('p','추출 확률·수량 미확인 품목은 보류합니다.','muted'));
    if (!o.confirmed) summary.append(el('p','히나 추천 대기 · 추천 조건에서 서버 수수료를 확인해 주세요.'));
    else if (!stale || !o.fresh) {
      summary.append(el('p','히나 추천 · '+selected.length+'개'+(selected.length?' · '+selected[0].skill+'의 '+selected[0].name+'부터 확인해 보세요.':'')));
      if (selected.length) {
        const plans = el('details',null,'menu-disclosure');
        plans.append(el('summary','예산 내 구매 후보 · 매물 차감 후'));
        for (const r of selected) plans.append(el('p',r.name+' · '+r.kind+' · '+gold(r.cost)+' → 순수익 '+gold(r.profit)+' · '+percent(r.roi)+(r.verified?'':' · 미검증')));
        summary.append(plans);
      }
    }
    showRows(data,list,gold);
  }
  controls.addEventListener('change',()=>{
    if (fields.every(f=>f.checkValidity())) {
      try { localStorage.setItem(key,JSON.stringify(settings())); } catch {}
    }
    draw();
    schedule();
  });
  return (next, delayed)=>{
    offline = delayed;
    if (next?.enchant && (!market || next.observedAt>=market.observedAt)) {
      if (market?.houseId!==next.houseId) controls.querySelector('[name=confirmed]').checked=false;
      market = next;
      change = materialPrices(market.enchant,gold);
    } else if (market) offline=true;
    const fee = controls.querySelector('[name=fee]');
    if (!fee.value) fee.value=(market?.cooldown?.feeBps ?? 500)/100;
    draw();
    schedule();
  };
}
