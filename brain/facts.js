import { createHash } from 'node:crypto';
import { readHouse, uniqueNotices, dayInKorea, shiftDay } from '../house/data.js';
import { readMarket } from '../games/market-data.js';
import { analyze, timeline, kstDay } from '../games/cooldown-trends.js';
import { quote } from '../games/profit.js';
import { conversions } from '../games/wow-conversions.js';
import raid from '../games/forever/raid.json' with {type:'json'};

export const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
export const paths = {HOUSE:'house/house.json', GAME:'games/wow-daily.json'};
export const stages = {
  HOUSE:['적극 검토','검토 추천','조건부 검토','보류','비추천','정보 부족'],
  GAME:['매수 검토','제작 추천','보유 유지','판매 검토','관망','수익성 부족','정보 부족'],
};
const pct = (a,b) => a!=null && b>0 ? Math.round((a-b)*10000/b)/100 : null;
const order = (a,b)=>String(a.id).localeCompare(String(b.id));

export function housing(raw, now) {
  const {sources, notices, updatedAt} = readHouse(raw);
  if (!['applyhome','random','lh'].some(k=>sources[k].status==='ready')) throw Error('청약 수집 미완료');
  const today = dayInKorea(now);
  const molit = sources.molit;
  const rows = uniqueNotices(notices).filter(n=>!n.end || n.end>=shiftDay(today,-1))
    .map(({history,firstSeen,updatedAt,...n})=>{
      const district = n.area?.split(/\s+/).find(name=>Object.hasOwn(molit.districtPrices ?? {},name));
      const benchmark = district && molit.status==='ready' ? molit.districtPrices[district] : null;
      return {...n, overdue:!!n.end && n.end<today, deadline:!n.canceled && n.end>=today && n.end<=shiftDay(today,3) ? n.end===today?'오늘':'3일 이내':null,
        benchmark:benchmark && {district,month:molit.month,...benchmark},
        units:n.units.map(u=>({...u,districtDifferencePct:u.area>0 && u.price>0 ?
          pct(u.price/u.area,benchmark?.medianWonPerM2):null}))};
    }).sort(order);
  return {at:updatedAt, scope:'서울', rows,
    districtMarket:molit.status==='ready'?{month:molit.month,sales:molit.districtPrices,jeonse:molit.jeonse,rentStatus:molit.rentStatus}:null, unavailable:Object.keys(sources).filter(k=>sources[k].status!=='ready')};
}

export function market(raw, now, profile) {
  const m = readMarket(raw);
  if (m.status!=='ready' || m.cooldown?.delayed || now-Date.parse(m.observedAt)>36*3600000 ||
      Date.parse(m.observedAt)>+now+60000) throw Error('경매장 최신 시세 대기');
  const d = m.enchant;
  const fee = m.cooldown?.feeBps ?? m.feeBps;
  const rows = new Map();
  function item(id,name) {
    if (!rows.has(id)) {
      const book = d?.books[id];
      const [price,listed] = d?.quotes?.[id] ?? [book?.tiers[0][0] ?? null,book?.listed ?? null];
      rows.set(id,{id,name:name ?? d?.names[id] ?? '#'+id,price,listed});
    }
    const r = rows.get(id);
    if (name) r.name=name;
    return r;
  }
  for (const [id,name] of Object.entries(d?.materials ?? {})) item(+id,name);
  const trends = m.cooldown && timeline(m);
  for (const r of m.cooldown?.rows ?? []) {
    Object.assign(item(r.id,r.name),{price:r.sale,listed:r.listed,cost:r.cost,profit:r.profit,
      fee:r.fee,hours:r.hours,daily:r.daily,monthly:r.monthly,shared:r.group,
      marketTrend:analyze(trends,r,kstDay(m.observedAt)),
      roi:r.cost && r.profit!=null ? Math.round(r.profit*10000/r.cost)/100:null,
      inputs:r.materials.map(i=>[i.id,i.quantity])});
    for (const i of r.materials) item(i.id,i.name);
  }
  for (const r of conversions) {
    if (!rows.has(r.output)) item(r.output,r.name);
    for (const i of r.materials) item(i.id,i.name);
  }
  if (d) for (const r of [...raid,...d.candidates.filter(r=>r.kind==='소모품 제작')]) {
    const q = quote(d,r,{fee,extra:0});
    Object.assign(item(r.id,r.name),{inputs:r.inputs,quantity:r.quantity,cost:q.cost,
      profit:q.profit,fee:q.fee,roi:q.roi==null?null:Math.round(q.roi*100)/100});
    for (const [id] of r.inputs) item(id);
  }
  for (const r of m.craft ?? []) for (const i of r.materials ?? []) item(i.id,i.name);
  for (const id of [...profile.watch,...profile.owned]) item(id).tracked=true;
  return {at:m.observedAt,scope:'KR Horde '+m.houseId,feeBps:fee,rows:[...rows.values()].sort(order),
    otherCrafts:m.craft ?? []};
}

export function compare(category, facts, prior, periods={}) {
  const before = new Map(prior?.rows.map(r=>[r.id,r]));
  const changes = [];
  const rows = facts.rows.map(row=>{
    const old = before.get(row.id);
    before.delete(row.id);
    if (!old || hash(old)!==hash(row)) changes.push({id:row.id,event:!old?'신규':'변경',
      fields:old?Object.keys(row).filter(k=>JSON.stringify(old[k])!==JSON.stringify(row[k])):[]});
    if (category==='HOUSE') return {...row,previous:old && hash(old)!==hash(row)?
      {start:old.start,end:old.end,prices:old.units.map(u=>u.price)}:undefined};
    const delta = x=>x ? {pricePct:pct(row.price,x.price),listedPct:pct(row.listed,x.listed),
      profitChange:row.profit!=null && x.profit!=null ? row.profit-x.profit:null}:null;
    return {...row,previous:delta(old),...Object.fromEntries(Object.entries(periods).map(([key,map])=>[key,delta(map?.get(row.id))]))};
  });
  for (const id of before.keys()) changes.push({id,event:'목록 제외'});
  const important = rows.some(r=>r.deadline || r.roi>=20 && r.profit>=5000 || Math.abs(r.previous?.pricePct)>=20);
  rows.sort((a,b)=>Number(!!b.tracked)-Number(!!a.tracked) || Number(!!b.deadline)-Number(!!a.deadline) ||
    (b.profit ?? -Infinity)-(a.profit ?? -Infinity));
  return {rows,changes,important};
}
