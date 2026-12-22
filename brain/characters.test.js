import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {characterStore} from './characters.js';
import {record,cleanName,collectProfile} from '../scripts/wow-profile.mjs';
import {economy,growth} from '../games/character-analysis.js';

const now = Date.now();
const p={name:'테스트',level:20,at:new Date(now).toISOString(),job:'전사',stats:{health:200},
  groups:[],equipment:[{slot:'HEAD',name:'투구',item:2,enchants:[]}],
  professions:[{name:'연금술',rank:275,recipes:['주괴','변환식: 금속']}]};
test('KST history replaces intraday samples, separates midnight, preserves changes',()=>{
  const old={...p,at:'2026-01-01T14:59:00Z',level:19,stats:{health:170},
    equipment:[{slot:'HEAD',name:'모자',item:1,enchants:[{key:1}]}]};
  const next={...p,at:'2026-01-01T15:00:00Z'};
  const saved=record(record(record(null,old),next),next);
  assert.equal(saved.days.length,2);
  assert.equal(saved.days[0].professions[0].recipes,undefined);
  assert.match(growth(next,old).join(' '),/모자 → 투구.*마법부여.*생명력 \+30/);
  assert.throws(()=>record(saved,old));
});
test('private store survives restart, refresh failure, main change and removal',async()=>{
  const db=new DatabaseSync(':memory:');
  const store=characterStore(db,async()=>p);
  await store.command({action:'register',name:p.name});
  await store.command({action:'main',name:p.name});
  await store.command({action:'craft',name:p.name,group:'shared'});
  const restored=characterStore(db,async()=>{throw Error();});
  await assert.rejects(restored.command({action:'refresh',name:p.name}));
  const state=await restored.command({action:'list'});
  assert.equal(state.main,p.name);
  const profile=state.profiles.find(r=>r.name===p.name);
  assert.ok(profile.failedAt && profile.crafts.shared && profile.days[0].level===20);
  assert.equal((await restored.command({action:'remove',name:p.name})).main,'잠만 요');
  db.close();
});
test('known recipes, minimum skill, stale prices and shared cooldown',()=>{
  const rows=['주괴','금속','미습득','상급'].map((name,id)=>({id,name,rank:id===3?300:275,
    daily:100+id,monthly:3000+30*id,skill:'연금술',group:'shared',hours:47}));
  const feed={observedAt:p.at,houseId:1,cooldown:{rows,history:[]}};
  const profile={...record(null,p),crafts:{shared:now}};
  const [analysis]=economy([profile],feed,now);
  assert.equal(analysis.daily,101);
  assert.equal(analysis.monthly,3030);
  assert.ok(analysis.rows.every(r=>r.waiting));
  assert.match(analysis.tasks.join(' '),/275 → 300/);
  assert.equal(economy([profile],feed,now+86400000*2)[0].daily,null);
});
test('invalid names and unrelated or incomplete Blizzard responses are rejected',async()=>{
  for (const name of ['','../../','a?b','//example.org']) assert.throws(()=>cleanName(name));
  await assert.rejects(collectProfile('잠만 요',async()=>Response.json({level:55})));
});
