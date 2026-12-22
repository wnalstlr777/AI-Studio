import {tradeIds,patterns,gear} from './forever-bis.js';
import {aggregateDays,kstDay,change} from './cooldown-trends.js';
import {quote} from './profit.js';

export function gearPrices(market,previous={}) {
  const data=market.enchant;
  if (!data || market.cooldown?.delayed) return previous;
  const {observedAt,houseId}=market;
  const rows=tradeIds.map(id=>{
    const sale=gear[id].trade ? data.quotes?.[id]?.[0] ?? data.books[id]?.tiers[0][0] ?? null : null;
    const cost=patterns[id] ? quote(data,{id,quantity:1,...patterns[id]},{fee:0,extra:0}).cost : null;
    return {id,sale,cost};
  });
  const snapshot={houseId,observedAt,rows};
  const day=kstDay(observedAt);
  const history=(previous.history ?? []).filter(p=>kstDay(p.observedAt)===day &&
    !(p.houseId===houseId && p.observedAt===observedAt));
  history.push(snapshot);
  const days=aggregateDays(history,previous.days).filter(d=>d.day>day-91);
  return {history,days,observedAt,houseId,rows};
}

export function deal(id,prices,market,gain,now=Date.now()) {
  const row=prices?.rows?.find(r=>r.id===id);
  if (!row || !market || prices.houseId!==market.houseId) return null;
  const points=new Map();
  for (const d of prices.days) {
    if (d.houseId!==market.houseId) continue;
    const item=d.rows.find(r=>r.id===id);
    if (item) points.set(d.day,item);
  }
  const end=kstDay(prices.observedAt);
  const stale=market.cooldown?.delayed || market.observedAt!==prices.observedAt ||
    Math.abs(now-Date.parse(prices.observedAt))>36*3600000;
  const {sale,cost}=row;
  const cheaper=cost!=null && sale!=null && cost<sale;
  const efficiency=gain>0 && sale>0 && !stale ? gain*10000/sale : null;
  let advice='비교 보류';
  if (stale) advice='갱신 지연 · 구매 판단 보류';
  else if (gain>0 && cheaper) advice='제작 재료비가 더 낮음 · 제작 의뢰비 확인';
  else if (efficiency && (!patterns[id] || cost!=null)) advice='구매 후보';
  return {points,end,sale,cost,efficiency,advice,stale,
    week:change(sale,points.get(end-7)?.sale),month:change(sale,points.get(end-30)?.sale)};
}
