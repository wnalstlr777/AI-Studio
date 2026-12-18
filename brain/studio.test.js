import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from './engine.js';
import { TaskQueue, registry, allowed } from './registry.js';
const memory=()=>new Brain({file:':memory:'});
test('registry, stable IDs, single delivery and restart recovery',()=>{
  const db=memory(),queue=new TaskQueue(db);
  assert.equal(registry.size,6);
  const task=queue.start('market','refresh');
  let sent=0;
  queue.on('report',()=>sent++);
  queue.finish(task,{summary:'검사'});
  queue.finish(task,{summary:'중복'});
  assert.equal(sent,1);
  const child=queue.start('operator','draft',task);
  const grand=queue.start('archive','research',child);
  assert.throws(()=>queue.start('market','research',grand));
  assert.equal(new TaskQueue(db).latest('operator').status,'failed');
  assert.equal(queue.latest('market').taskId,task.id);
});
test('default authority cannot execute external actions or elevate',()=>{
  for (const k of ['payment','issue','send','merge','deploy','delete','permissions','elevate']) {
    assert.equal(allowed(2,k,{approved:true}),false);
    assert.equal(allowed(4,k),false);
  }
  assert.equal(allowed(4,'issue',{preauthorized:['issue']}),true);
  assert.equal(allowed(3,'merge',{approved:true}),true);
});
import {review,notify,rollup} from './reporting.js';
test('market shock triggers targeted follow-up and KST daily digest, immediate alert dedup',()=>{
  const db=memory(),q=new TaskQueue(db);
  const facts={at:q.now(),rows:[{id:1,name:'원소',price:150,listed:2},{id:2,name:'물약',inputs:[[1,1]],cost:150,profit:20}]};
  const r=review('GAME',facts,{rows:[{id:1,price:100}]},20);
  assert.equal(r.priority,'P1');
  assert.match(r.related[0],/물약/);
  for(let i=0;i<2;i++) notify(q,q.finish(q.start('market','refresh'),r),{alerts:true,reminder:60});
  assert.equal(db.one('SELECT count(*) n FROM alerts').n,1);
  for (const h of ['2026-05-01T23:59Z','2026-05-02T00:00Z','2026-05-02T00:01Z'])
    rollup(q,new Date(h),[q.latest('market')],[],null);
  assert.equal(db.one('SELECT count(*) n FROM rollups').n,1);
  assert.equal(db.one('SELECT day FROM rollups').day,'2026-05-02');
});
import {fixture} from './fixture.js';
test('specialists run without a browser, approval cannot trigger external writes',async()=>{
  const {studio,db}=fixture();
  await studio.tick();
  const view=studio.view();
  assert.equal(view.agents.length,6);
  assert.equal(view.decisions.length,1);
  assert.equal(view.reports.length,1);
  assert.equal(view.alerts.length,2);
  assert.match(view.current.headline,/실패/);
  assert.equal(view.timeline.filter(t=>t.parent).length,3);
  assert.equal(view.agents.find(a=>a.id==='scout').last.findings.length,7);
  const {id}=view.decisions[0];
  studio.decide({id,accept:true});
  assert.throws(()=>studio.decide({id,accept:false}));
  assert.equal(studio.pendingDecisions().length,0);
  assert.throws(()=>studio.configure({...studio.policy(),level:4}));
  assert.equal(db.totals().calls,0);
});
test('concurrent updates coalesce, agent errors stay isolated and no false recoveries',async()=>{
  const {studio,feeds,adapters}=fixture();
  await Promise.all([studio.tick(true),studio.tick(true)]);
  assert.equal(studio.view().timeline.filter(t=>t.agent==='sentinel').length,1);
  feeds.GAME=null;
  adapters.read=async()=>{throw Error('offline');};
  await studio.tick(true);
  await studio.enqueue('sentinel');
  assert.equal(studio.q.latest('market').status,'failed');
  assert.equal(studio.q.latest('estate').status,'unchanged');
  assert.equal(studio.metrics().resolved,0);
  assert.equal(studio.view().reports.length,1);
});
test('archive reuses a verified resolution after recurrence and respects rejection',async()=>{
  const {studio,adapters}=fixture();
  await studio.tick();
  const report=studio.q.latest('sentinel');
  studio.evaluate({id:report.taskId,type:'solution',note:'이전 실패 단계 재현'});
  studio.decide({id:studio.pendingDecisions()[0].id,accept:false,note:'중복'});
  const read=adapters.read;
  adapters.read=async()=>({workflow_runs:[]});
  await studio.enqueue('sentinel');
  assert.equal(studio.metrics().resolved,1);
  adapters.read=read;
  await studio.enqueue('sentinel');
  assert.match(studio.q.latest('sentinel').recommendations.join(' '),/이전 실패 단계/);
  assert.equal(studio.pendingDecisions().length,0);
});
import {materialChange} from './engine.js';
import {jeonseMedian,applyNotice} from '../scripts/house-api.mjs';
test('small fluctuations skip LLM, sign reversal counts, budgets bound paid attempts',async()=>{
  const row=price=>({rows:[{id:1,price}]});
  assert.equal(materialChange(row(102),row(100)),false);
  assert.equal(materialChange(row(106),row(100)),true);
  assert.equal(materialChange(row(-1),row(1)),true);
  const {studio,db}=fixture();
  db.configure({...db.settings(),limit:2});
  db.send=async()=>new Response(null,{status:401});
  studio.configure({...studio.policy(),dailyUSD:0.001,marketCalls:0});
  await studio.tick();
  assert.equal(db.totals().calls,0);
  studio.configure({...studio.policy(),dailyUSD:1,estateCalls:1});
  await studio.enqueue('estate',true);
  await studio.enqueue('estate',true);
  assert.equal(db.totals().calls,1);
  assert.equal(studio.view().usage[0].category,'HOUSE');
});
test('regional notices stay opt-in, median excludes monthly rent and canceled trades',()=>{
  const n={HSSPLY_ADRES:'경기도 수원시',HOUSE_MANAGE_NO:1,PBLANC_NO:1,HOUSE_NM:'테스트',RCEPT_BGNDE:'2026-01-01',RCEPT_ENDDE:'2026-01-02'};
  assert.equal(applyNotice(n,'applyhome'),null);
  assert.ok(applyNotice(n,'applyhome',['수원시']));
  const row='<monthlyRent>0</monthlyRent><deposit>30,000</deposit><excluUseAr>60</excluUseAr>';
  const rows=Array(5).fill(row);
  assert.deepEqual(jeonseMedian([...rows,row.replace('>0<','>1<'),row+'<cdealDay>2025</cdealDay>']),{count:5,medianWonPerM2:5000000});
});
test('alert feedback suppresses repeated interruptions, activity is not training accuracy',async()=>{
  const {studio,now}=fixture();
  await studio.tick();
  const r=studio.q.latest('sentinel');
  studio.evaluate({id:r.taskId,type:'mute'});
  now.setTime(+now+7*3600000);
  await studio.tick();
  assert.equal(studio.view().alerts.filter(a=>a.agentId==='sentinel').length,0);
  assert.equal(studio.metrics().accuracy,null);
  assert.throws(()=>studio.evaluate({id:r.taskId,type:'correct'}));
});
test('CEO routes internal checks, never authorizes privileged actions by natural language',async()=>{
  const {studio}=fixture();
  await studio.tick();
  await studio.direct('청약과 경매장 확인');
  assert.deepEqual(studio.q.get('priority'),['estate','market']);
  assert.throws(()=>studio.direct('배포 실행'));
  assert.throws(()=>studio.direct('권한 변경'));
});
