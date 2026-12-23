import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {client} from './battle-net.mjs';
import {gear,protection} from '../games/forever-bis.js';
import {gearPrices} from '../games/gear-market.js';

const root=join(process.argv[2],'games');
const load=async path=>JSON.parse(await readFile(join(root,path),'utf8'));
const market=await load('wow-daily.json');
const profile=(await load('wow-profile.json')).days.at(-1);
const old=await fetch('https://wnalstlr777.github.io/AI-Studio/games/wow-bis.json',
  {redirect:'error',signal:AbortSignal.timeout(20000)});
if (!old.ok && old.status!==404) throw Error('Cannot safely preserve KR equipment prices');
const saved=old.ok ? await old.json() : {};
const prices=gearPrices(market,saved.prices);
const items={};
const ids=[...new Set([...Object.keys(gear).map(Number),...profile.equipment.map(i=>i.item)])];
const now=Date.now();
const due=ids.filter(id=>{
  const cached=saved.items?.[id];
  if (cached) items[id]=cached;
  return !cached || !cached.qualityChecked || now-cached.checked>7*86400000;
});
if (due.length && process.env.WOW_BLIZZARD_CLIENT_ID) {
  const request=await client().catch(()=>null);
  const read=async path=>{
    try {return await (await request(path,'static','ko_KR')).json();}
    catch(e) {return e.message.startsWith('Blizzard HTTP 404 ') ? null : undefined;}
  };
  async function resolve(id) {
    const item=await read('/data/wow/item/'+id);
    const media=items[id]?.icon ? null : await read('/data/wow/media/item/'+id);
    if (item===undefined || media===undefined) return;
    const icon=media?.assets?.find(a=>a.key==='icon')?.value;
    const entry={...items[id],checked:now,qualityChecked:true};
    if (item?.id===id && typeof item.name==='string') {
      entry.name=item.name.slice(0,100);
      entry.quality=item.quality?.type??item.preview_item?.quality?.type??entry.quality;
      entry.level=item.required_level;
      entry.armor=item.preview_item?.armor?.value;
      entry.stats=(item.preview_item?.stats??[]).map(s=>[s.type.name,s.value]);
    }
    if (/^https:\/\/render\.worldofwarcraft\.com\/forever-kr\/icons\/\d+\/[a-z0-9_]+\.jpg$/i.test(icon)) entry.icon=icon;
    items[id]=entry;
  }
  if (request) for (let i=0;i<due.length;i+=3) {
    await Promise.all(due.slice(i,i+3).map(resolve));
    await new Promise(r=>setTimeout(r,250));
  }
}
const output={version:protection.rankVersion,prices,items};
await writeFile(join(root,'wow-bis.json'),JSON.stringify(output));
console.log('::notice title=Forever KR gear::'+Object.values(items).filter(i=>i.name).length+
  ' KR names, '+Object.values(items).filter(i=>i.icon).length+' icons; priced '+(prices.rows?.filter(r=>r.sale).length??0)+
  ', craft costs '+(prices.rows?.filter(r=>r.cost).length??0)+', saved days '+(prices.days?.length??0));
