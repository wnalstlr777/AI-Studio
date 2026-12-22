import {collectProfile,record,publicName} from './wow-profile.mjs';
import {mkdtemp,writeFile,readFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const p = await collectProfile(publicName);
const dir = await mkdtemp(tmpdir()+'/wow-');
const path = dir+'/profile.json';
await writeFile(path,JSON.stringify(record(null,p)),{mode:0o600});
const saved = JSON.parse(await readFile(path,'utf8'));
await unlink(path);
await rmdir(dir);
assert.ok(saved.days.length===1 && JSON.stringify(saved.days[0])===JSON.stringify(p));
assert.equal(record(saved,p).days.length,1);
const feed = await (await fetch('https://wnalstlr777.github.io/AI-Studio/games/wow-daily.json')).json();
const rows = feed.cooldown.rows;
const matches = rows.filter(r=>p.professions.some(s=>s.name===r.skill && s.rank>=r.rank));
console.log('::notice::Verified KST stored profile, duplicate day, class '+Boolean(p.job)+', level '+Boolean(p.level)+
  ', groups '+p.groups.length+', named specs '+p.groups.flatMap(g=>g.specs).filter(s=>s.name).length+
  ', talents '+p.groups.flatMap(g=>g.specs.flatMap(s=>s.talents)).filter(t=>t.name).length);
console.log('::notice::Equipment '+p.equipment.length+', with levels '+p.equipment.filter(i=>i.level).length+
  ', enchants '+p.equipment.filter(i=>i.enchants.length).length+', stats '+Object.keys(p.stats).length);
console.log('::notice::Professions with rank '+p.professions.filter(s=>s.rank!=null).length+
  ', recipe names '+p.professions.flatMap(s=>s.recipes??[]).length+', priced rows '+rows.filter(r=>r.daily!=null).length+
  ', skill matches '+matches.length);
