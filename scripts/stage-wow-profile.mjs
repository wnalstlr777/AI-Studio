import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {publicName,collectProfile,record} from './wow-profile.mjs';

const file = join(process.argv[2],'games/wow-profile.json');
const source = 'https://wnalstlr777.github.io/AI-Studio/games/wow-profile.json';
let previous;
if (!process.env.WOW_BLIZZARD_CLIENT_ID && !process.env.GITHUB_ACTIONS) process.exit(0);
const response = await fetch(source,{redirect:'error',signal:AbortSignal.timeout(20000)});
if (response.ok) {
  previous = await response.json();
  if (previous?.name !== publicName || !Array.isArray(previous.days) ||
      !previous.days.every(d=>d.name===publicName && Number.isFinite(Date.parse(d.at)))) throw Error('Invalid prior profile');
} else if (response.status !== 404) throw Error('Prior public profile unavailable');
let result = previous;
try {
  if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' || !previous?.days.at(-1)?.faction ||
      Date.now()-Date.parse(previous.days.at(-1).at)>3*3600000) {
    result = record(previous,await collectProfile(publicName));
  }
} catch {
  if (!previous) throw Error('First public profile collection failed');
  console.log('::warning::Previous public profile retained');
}
await writeFile(file,JSON.stringify(result));
const stored = JSON.parse(await readFile(file,'utf8'));
const p = stored.days.at(-1);
console.log('::notice title=Forever profile::KST days '+stored.days.length+'; '+p.at+'; equipment '+p.equipment.length+
  '; stats '+Object.keys(p.stats).length+'; professions '+p.professions.length+'; groups '+p.groups.length);
