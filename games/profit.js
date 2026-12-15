const positive = n => Number.isSafeInteger(n) && n > 0;
export function validDrops(record, materials) {
  const rows = record?.outcomes;
  return typeof record?.source === 'string' && !!record.source.trim() &&
    typeof record.verified === 'boolean' && Array.isArray(rows) && rows.length > 0 &&
    rows.every(({id,bps,min,max,mean}) => positive(id) && Object.hasOwn(materials,id) &&
      positive(bps) && positive(min) && positive(max) && min <= mean && mean <= max && Number.isFinite(mean)) &&
    rows.reduce((n,r)=>n+r.bps,0) === 10000;
}

// Each trial uses its own inventory cursor. Only selected plans commit it.
function buy(book, id, need, used) {
  let offset = used.get(id) ?? 0;
  let cost = 0;
  for (const [price, available, stack] of book?.tiers ?? []) {
    if (offset >= available) { offset -= available; continue; }
    const units = stack ? available : Math.min(need,available-offset);
    cost += stack ?? units*price;
    used.set(id,(used.get(id) ?? 0)+units);
    need -= units;
    if (need <= 0) return cost;
    offset = 0;
  }
  return null;
}

function payment(data, inputs, inventory, allowCraft = true) {
  let used = new Map(inventory);
  let cost = 0;
  const parts = [];
  for (const [id, count] of inputs) {
    const direct = new Map(used);
    const price = buy(data.books[id],id,count,direct);
    const recipe = allowCraft && data.intermediates[id];
    const batches = recipe && Math.ceil(count/recipe.quantity);
    const made = recipe ? payment(data,recipe.inputs.map(([i,q])=>[i,q*batches]),used,false) : null;
    const craft = made && (price === null || made.cost < price);
    if (!craft && price === null) return null;
    used = craft ? made.used : direct;
    cost += craft ? made.cost : price;
    parts.push({id,count,price,made:made?.cost,craft:!!craft,ingredients:made?.parts});
  }
  return {used,cost,parts};
}

export function quote(data, row, config, inventory = new Map()) {
  const paid = payment(data,row.inputs,inventory);
  const cost = paid?.cost ?? null;
  const record = row.groupId && data.groups[row.groupId];
  const outcomes = row.groupId ? (validDrops(record,data.materials) ? record.outcomes : null)
    : [{id:row.id,bps:10000,min:1,max:1,mean:1}];
  const verified = !row.groupId || (record?.verified === true && !!outcomes);
  const priced = outcomes?.every(o=>data.books[o.id]);
  const gross = priced ? outcomes.reduce((sum,o)=>sum +
    data.books[o.id].tiers[0][0]*o.bps*o.mean*row.quantity,0)/10000 : null;
  const fee = gross === null ? null : Math.ceil(gross*config.fee/10000);
  const profit = cost && gross !== null ? Math.floor(gross-fee-config.extra-cost) : null;
  const roi = profit === null ? null : profit*100/cost;
  return {...row,...paid,cost,gross,fee,profit,roi,verified,outcomes};
}

export function analyze(market, options) {
  const data = market.enchant;
  const rows = data.candidates.map(r=>({...r,groupId:r.group}));
  for (const r of market.cooldown?.rows ?? []) rows.push({
    ...r, kind:'쿨타임 제작', shared:r.group, inputs:r.materials.map(m=>[m.id,m.quantity]),
  });
  const eligible = r => (options.minProfit == null || r.profit !== null && r.profit >= options.minProfit) &&
    (options.minRoi == null || r.roi !== null && r.roi >= options.minRoi) &&
    (options.limit == null || r.cost !== null && r.cost <= options.limit);
  const list = rows.filter(r=>['kind','skill','quality','type'].every(k=>!options[k] || options[k] == r[k]) &&
    (!options.low || r.level >= options.low) && (!options.high || r.level <= options.high))
    .map(r=>quote(data,r,options)).filter(eligible);
  const key = options.sort === 'profit' ? 'profit':'roi';
  list.sort((a,b)=>(b[key] ?? -Infinity)-(a[key] ?? -Infinity) || a.id-b.id);
  const selected = [];
  const shared = new Set();
  let inventory = new Map(), cost = 0, profit = 0;
  if (options.enabled) for (const r of list) {
    if (r.profit <= 0 || (options.verified && !r.verified) || shared.has(r.shared)) continue;
    const plan = quote(data,r,options,inventory);
    if (!eligible(plan) || !(plan.profit > 0) || plan.roi < options.target ||
        plan.profit < options.minimum || cost+plan.cost > options.budget) continue;
    if (r.shared) shared.add(r.shared);
    inventory = plan.used;
    selected.push(plan);
    cost += plan.cost;
    profit += plan.profit;
  }
  return {list, selected, cost, profit};
}
