import {auditDays} from './audit-wow-days.mjs';
import {collectProfile,record,publicName} from './wow-profile.mjs';
import {mkdtemp,writeFile,readFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {characterStore} from '../brain/characters.js';
import {economy} from '../games/character-analysis.js';
import {client} from './battle-net.mjs';

const request = await client();
// App-only control. Never consume or publish an account response here.
const control = await request('/profile/user/wow','profile','ko_KR').then(async response=>{
  await response.body?.cancel();
  return response.status;
},error=>/^Blizzard HTTP (\d{3}) /.exec(error.message)?.[1] ?? 'unavailable');
console.log('::notice title=Account control::profile-forever-kr · client_credentials · HTTP '+control);
const codes = [];
let summary;
const p = await collectProfile(publicName,async (...args)=>{
  const response = await request(...args);
  const key = args[0].split('/').at(-1);
  if (args[0].split('/').length===5) summary=await response.clone().json();
  codes.push((['equipment','statistics','specializations','professions'].includes(key)?key:'summary')+' '+response.status);
  return response;
});
console.log('::notice::OAuth OK · '+codes.join(', '));
// Only the public fixture is used here. Never log raw profile or query strings.
const canonical=new URL(summary._links.self.href);
const slug=summary.realm?.slug;
const namespace=canonical.searchParams.get('namespace');
const slugOK=typeof slug==='string' && /^[a-z0-9가-힣-]{1,64}$/.test(slug);
let realmStatus='absent';
if (slugOK) {
  const alternate='/profile/wow/character/'+encodeURIComponent(slug)+'/'+canonical.pathname.split('/').at(-1);
  realmStatus=await request(alternate,'profile','ko_KR').then(async r=>
    (await r.json()).id===summary.id?'200 matched':'identity mismatch',
    e=>/^Blizzard HTTP (\d+) /.exec(e.message)?.[1]??'unavailable');
}
console.log('::notice title=KR path::namespace '+(namespace==='profile-forever-kr'?namespace:'not in self')+
  ', segments '+canonical.pathname.split('/').filter(Boolean).length+', realm slug '+(slugOK?slug:'none')+
  ', realm route '+realmStatus+', equipment link '+Boolean(summary.equipment?.href));
const dir = await mkdtemp(tmpdir()+'/wow-');
const path = dir+'/profile.json';
await writeFile(path,JSON.stringify(record(null,p)),{mode:0o600});
const saved = JSON.parse(await readFile(path,'utf8'));
await unlink(path);
const database=dir+'/test.sqlite';
const db=new DatabaseSync(database);
const store=characterStore(db,async()=>p);
await store.command({action:'register',name:publicName});
await store.command({action:'refresh',name:publicName});
db.close();
const reopened=new DatabaseSync(database);
const {profiles}=await characterStore(reopened).command({action:'list'});
reopened.close();
await unlink(database);
await rmdir(dir);
assert.ok(profiles.length===1 && profiles[0].days.length===1 &&
  JSON.stringify(profiles[0].days[0])===JSON.stringify(p));
assert.ok(saved.days.length===1 && JSON.stringify(saved.days[0])===JSON.stringify(p));
assert.equal(record(saved,p).days.length,1);
const feed = await (await fetch('https://wnalstlr777.github.io/AI-Studio/games/wow-daily.json')).json();
auditDays(feed);
const rows = feed.cooldown.rows;
const [analysis]=economy(profiles,feed);
assert.ok(analysis.rows.length===rows.length && analysis.tasks.length && analysis.changes.length);
console.log('::notice::Private SQLite register, refresh, reopen and KST deduplication passed; tasks '+analysis.tasks.length+
  '; eligible '+analysis.rows.filter(r=>r.ready).length);
const matches = rows.filter(r=>p.professions.some(s=>s.name===r.skill && s.rank>=r.rank));
console.log('::notice::Verified KST stored profile, duplicate day, class '+Boolean(p.job)+', level '+Boolean(p.level)+
  ', groups '+p.groups.length+', named specs '+p.groups.flatMap(g=>g.specs).filter(s=>s.name).length+
  ', talents '+p.groups.flatMap(g=>g.specs.flatMap(s=>s.talents)).filter(t=>t.name).length);
console.log('::notice::Equipment '+p.equipment.length+', with levels '+p.equipment.filter(i=>i.level).length+
  ', enchants '+p.equipment.filter(i=>i.enchants.length).length+', stats '+Object.keys(p.stats).length);
console.log('::notice::Professions with rank '+p.professions.filter(s=>s.rank!=null).length+
  ', recipe names '+p.professions.flatMap(s=>s.recipes??[]).length+', priced rows '+rows.filter(r=>r.daily!=null).length+
  ', skill matches '+matches.length);
