import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import catalog from './catalog.json' with {type:'json'};
import { validDrops } from '../profit.js';

// Accept only an explicit, sanitized JSON export of SkillwrightDB.de.
// No SavedVariables Lua is executed and the observations are never marked verified automatically.
export function observations(input) {
  if (input?.game !== 'wow-forever' || input.build !== catalog.build ||
      !input.source?.trim() || !Object.keys(input.de ?? {}).length) throw Error('Missing Forever provenance');
  const groups = {};
  for (const [key,{n,mats}] of Object.entries(input.de)) {
    if (!catalog.groups.some(g=>String(g[0])===key) || !Number.isSafeInteger(n) || n<1) throw Error('Invalid group '+key);
    let samples = 0;
    const outcomes = Object.entries(mats).map(([id,{seen,total,min,max}])=>{
      if (!Number.isSafeInteger(seen) || seen<1 || !Number.isSafeInteger(total) ||
          total<min*(seen-1)+max || total>max*(seen-1)+min) throw Error('Invalid observations for '+id);
      samples+=seen;
      return {id:Number(id),min,max,mean:total/seen,bps:Math.round(seen*10000/n)};
    });
    // This model requires one material type per cast. Never normalize incomplete records.
    if (samples!==n) throw Error('Incomplete or overlapping outcomes in '+key);
    outcomes.sort((a,b)=>b.bps-a.bps);
    outcomes[0].bps += 10000-outcomes.reduce((sum,o)=>sum+o.bps,0);
    const record = {source:input.source,verified:false,samples:n,outcomes};
    if (!validDrops(record,mats)) throw Error('Invalid probabilities in '+key);
    groups[key] = record;
  }
  return {game:input.game,build:input.build,groups};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(observations(JSON.parse(readFileSync(process.argv[2],'utf8'))),null,2));
}
