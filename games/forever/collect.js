import {tradeIds,patterns} from '../forever-bis.js';
import raid from './raid.json' with {type:'json'};
import catalog from './catalog.json' with {type:'json'};
import drops from './drops.json' with {type:'json'};
import { cooldownRecipes } from '../wow-cooldowns.js';

export const reagents = {
  10940:'이상한 가루', 11083:'영혼 가루', 11137:'환상 가루', 11176:'꿈가루', 16204:'환영 가루',
  10938:'하급 마법의 정수', 10939:'상급 마법의 정수', 10998:'하급 별의 정수', 11082:'상급 별의 정수',
  11134:'하급 신비의 정수', 11135:'상급 신비의 정수', 11174:'하급 황천의 정수', 11175:'상급 황천의 정수',
  16202:'하급 영원의 정수', 16203:'상급 영원의 정수', 10978:'작은 희미하게 빛나는 결정',
  11084:'큰 희미하게 빛나는 결정', 11138:'작은 빛나는 결정', 11139:'큰 빛나는 결정',
  11177:'작은 찬란하게 빛나는 결정', 11178:'큰 찬란하게 빛나는 결정',
  14343:'눈부신 작은 결정', 14344:'눈부신 큰 결정', 20725:'연결의 수정', 247786:'Mote of Magic',
};
const positive = n => Number.isSafeInteger(n) && n > 0;
const oils = catalog.recipes.filter(r => r.skill === 333 && / Oil$/.test(r.name));
const classes = {UNCOMMON:2, RARE:3, EPIC:4};

export function identify(id, item) {
  if (id !== item.id || typeof item.name !== 'string' || !item.name.trim()) throw Error('Invalid Forever item');
  const name = item.name.slice(0,120);
  const cls = item.item_class?.id;
  const sub = item.item_subclass?.id;
  if (!Number.isInteger(cls)) throw Error('Missing item class');
  if (cls === 7 && sub === 12) return {name, reagent:true};
  if (cls === 0) return {name, consumable:true};
  const quality = classes[item.quality?.type];
  if (![2,4].includes(cls) || !quality) return null;
  const level = item.level;
  const required = item.required_level;
  if (!positive(level) || !Number.isSafeInteger(required) || required < 0) throw Error('Missing item levels');
  const group = catalog.groups.find(([,c,s,q,lo,hi]) =>
    c === cls && (s === -1 || s === sub) && q === quality && level >= lo && level <= hi);
  return group ? {name, quality, level, required, type:cls === 2 ? '무기':'방어구', group:group[0]} : null;
}

// Bound incremental static lookups. A failed lookup stays pending for the next snapshot.
async function metadata(ids, previous, lookup) {
  const cache = {};
  let budget = 240;
  let malformed = 0;
  let missing = 0;
  let suspended = false;
  for (const id of ids) {
    if (Object.hasOwn(previous,id)) cache[id] = previous[id];
    else if (budget > 0) {
      budget--;
      try {
        cache[id] = identify(id, await lookup(id));
      } catch (error) {
        if (/HTTP 404/.test(error.message)) missing++;
        else if (/^(Missing|Invalid Forever)/.test(error.message)) malformed++;
        else {
          suspended = true;
          console.warn('Forever item lookup suspended at', id);
          budget = 0;
        }
      }
    }
  }
  if (missing || malformed || suspended) console.warn(
    '::warning::Forever item metadata: missing '+missing+', incomplete '+malformed+', suspended '+suspended);
  return cache;
}

export function bookFor(rows) {
  const listed = rows.reduce((n,r) => n+r.quantity,0);
  const mean = Math.round(rows.reduce((n,r) => n+(r.buyout ?? r.price*r.quantity),0)/listed);
  const tiers = [];
  for (const {price, quantity, buyout} of rows) {
    const last = tiers.at(-1);
    if (!buyout && last && !last[2] && last[0] === price) last[1] += quantity;
    else if (tiers.length < 64) tiers.push(buyout ? [price,quantity,buyout] : [price,quantity]);
    else break;
  }
  return {listed,mean,tiers};
}

export async function collect(market, previous, observedAt, lookup) {
  if (drops.game !== 'wow-forever' || drops.build !== catalog.build) throw Error('Wrong drop table');
  if (previous?.build !== catalog.build) previous = undefined;
  const ids = new Set([...oils.map(r=>r.id), ...Object.keys(reagents).map(Number),
    ...Object.keys(previous?.materials ?? {}).map(Number)]);
  // Interleave currently listed IDs with recipe outputs so both paths progress on a cold cache.
  const listed = [...market.keys()].sort((a,b)=>market.get(a)[0].price-market.get(b)[0].price);
  const outputs = [...new Set(catalog.recipes.map(r=>r.id))].sort((a,b)=>Number(market.has(b))-Number(market.has(a)));
  for (let i=0; i<Math.max(outputs.length,listed.length); i++) {
    if (i<outputs.length) ids.add(outputs[i]);
    if (i<listed.length) ids.add(listed[i]);
  }
  const cache = await metadata(ids, previous?.cache ?? {}, lookup);
  const materials = {...reagents};
  const candidates = [];
  for (const [key, item] of Object.entries(cache)) {
    const id = Number(key);
    if (item?.reagent) materials[id] = item.name;
    if (item?.group && market.has(id)) candidates.push({id, ...item, kind:'마력 추출', skill:'마법부여',
      quantity:1, inputs:[[id,1]]});
  }
  const intermediates = {};
  const names = {...catalog.names,...materials};
  for (const r of catalog.recipes) {
    const item = cache[r.id];
    if (/^Bolt of /.test(r.name)) intermediates[r.id] = r;
    if (item?.group && r.skill === 197) {
      candidates.push({...r,...item,kind:'제작 후 추출',skill:'재봉술'});
    } else if (r.skill === 333 && market.has(r.id) && (item?.consumable || oils.includes(r))) {
      candidates.push({...r,name:item?.name ?? r.name,kind:'소모품 제작',skill:'마법부여'});
    }
  }
  const needed = new Set([...Object.keys(materials).map(Number),...tradeIds]);
  for (const recipe of Object.values(patterns)) for (const [id] of recipe.inputs) needed.add(id);
  for (const r of [...candidates,...Object.values(intermediates)]) {
    needed.add(r.id);
    for (const [id] of r.inputs) needed.add(id);
  }
  for (const r of cooldownRecipes) {
    needed.add(r.id);
    for (const [id,,name] of r.materials) { needed.add(id); names[id] = name; }
  }
  for (const recipe of raid) {
    needed.add(recipe.id);
    for (const [id] of recipe.inputs) needed.add(id);
  }
  // All IDs are public listing summaries. Personal watchlists stay on the private server.
  const quotes = {};
  for (const [id,rows] of market) quotes[id] = [rows[0].price,rows.reduce((n,r)=>n+r.quantity,0)];
  const books = {};
  for (const id of needed) if (market.has(id)) books[id] = bookFor(market.get(id));
  const prices = {};
  for (const id of Object.keys(materials)) if (books[id]) prices[id] = books[id].tiers[0][0];
  const history = (previous?.history ?? []).filter(p=>p.at < observedAt).slice(-29);
  history.push({at:observedAt,prices});
  return {build:catalog.build, gearVersion:1, cache, pending:ids.size-Object.keys(cache).length, materials,
    names, books, quotes, history, candidates, intermediates, groups:drops.groups};
}
