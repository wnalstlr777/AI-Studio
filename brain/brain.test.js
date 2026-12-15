import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { Brain, defaults } from './engine.js';
import { service } from './server.js';
import { openAI } from './responses.js';

const time='2026-01-01T04:00:00Z';
const feeds={
  HOUSE:{version:1,updatedAt:time,sources:Object.fromEntries(['applyhome','random','lh','molit'].map(k=>[k,{status:'ready'}])),
    notices:[{id:'A',source:'applyhome',name:'테스트',start:'2026-01-01',end:'2026-01-05',units:[{price:300,area:50}]}]},
  GAME:{schemaVersion:1,game:'wow-forever',region:'kr',faction:'horde',houseId:113,feeBps:500,status:'ready',observedAt:time,picks:[],
    enchant:{build:'test',cache:{},materials:{},names:{},books:{},groups:{},intermediates:{},candidates:[],
      quotes:{100:[100,2]},history:[{at:time,prices:{}}]}},
};
const ok=()=>Response.json({status:'completed',usage:{input_tokens:100,output_tokens:50},
  output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({summary:'요약',opinion:'확인 필요',
    recommendation:'정보 부족',reasoning:['근거'],risk_factors:['위험'],missing_information:['자료'],
    confidence_level:'낮음',changes:'변경',important:true,items:[]})}]}]});
function setup(file=':memory:') {
  const ctx={now:new Date(time),data:structuredClone(feeds),requests:[]};
  ctx.brain=new Brain({file,load:async c=>ctx.data[c],clock:()=>ctx.now,wait:async()=>{},
    send:async req=>{ctx.requests.push(req);return ok();}});
  const s=structuredClone(defaults);
  s.limit=1;
  s.profile.income='private';
  s.profile.watch=[100];
  ctx.brain.configure(s);
  return ctx;
}
test('headless startup, private login, automatic update, duplicate webhook, SQLite restart',async t=>{
  const file=mkdtempSync(tmpdir()+'/hina-')+'/memory.sqlite';
  const {brain,requests,data}=setup(file);
  const token=randomBytes(32).toString('hex'),hook=randomBytes(32).toString('hex');
  const server=service(brain,{token,hook}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  await brain.tail;
  assert.equal(brain.view().success,2);
  assert.equal(requests.length,2);
  assert.equal(requests[0].store,false);
  assert.equal(requests[0].text.format.strict,true);
  assert.ok(!requests[1].input.includes('private'));
  const url='http://127.0.0.1:'+server.address().port;
  const call=(path,key,method='GET')=>fetch(url+path,{method,headers:{authorization:'Bearer '+key}});
  assert.equal((await call('/state',hook)).status,401);
  assert.equal((await call('/state',token)).status,200);
  const update=()=>call('/refresh',hook,'POST');
  await update();
  await brain.tail;
  assert.equal(requests.length,2);
  data.HOUSE.notices[0].units[0].price=400;
  await update();
  await brain.tail;
  assert.equal(requests.length,3);
  const state=brain.view();
  assert.equal(state.history.HOUSE[0].previous_analysis_id,state.history.HOUSE[1].analysis_id);
  assert.equal(JSON.parse(requests[2].input).rows[0].previous.prices[0],300);
  brain.db.close();
  const next=new Brain({file,clock:()=>new Date(time)});
  assert.equal(next.view().success,3);
  assert.equal(next.view().usage.input,300);
  assert.equal(next.settings().profile.income,'private');
  next.db.close();
});

test('Korean deadline, changed profile, feedback and manual triggers',async()=>{
  const {brain,requests,data}=setup();
  await brain.queue('HOUSE');
  data.HOUSE.updatedAt='2026-01-02T04:00:00Z';
  brain.clock=()=>new Date(data.HOUSE.updatedAt);
  await brain.queue('HOUSE');
  const last=brain.view().history.HOUSE[0];
  assert.equal(last.trigger_type,'deadline');
  brain.feedback('HOUSE',last.analysis_id,'신중하게');
  await brain.queue('HOUSE');
  assert.ok(requests.at(-1).input.includes('신중하게'));
  const s=brain.settings();
  s.profile.age='30';
  brain.configure(s);
  await brain.queue('HOUSE');
  await brain.queue('HOUSE',true);
  assert.equal(requests.length,5);
  s.enabled=false;
  brain.configure(s);
  await brain.tick();
  assert.equal(requests.length,5);
  assert.throws(()=>brain.configure({...s,limit:-1}));
});

test('price and listing changes use time matched same-house snapshots',async()=>{
  const ctx=setup();
  for (const days of [0,23,29,30]) {
    ctx.now=new Date(Date.parse(time)+days*86400000);
    const m=ctx.data.GAME;
    m.enchant.history[0].at=m.observedAt=ctx.now.toISOString();
    m.enchant.quotes[100]=[100+days,2+days];
    await ctx.brain.queue('GAME');
  }
  const row=JSON.parse(ctx.requests.at(-1).input).rows.find(r=>r.id===100);
  assert.equal(row['30d'].pricePct,30);
  assert.equal(row['7d'].pricePct,5.69);
  assert.equal(row['1d'].listedPct,3.23);
  ctx.data.GAME.houseId++;
  await ctx.brain.queue('GAME');
  assert.equal(JSON.parse(ctx.requests.at(-1).input).rows.find(r=>r.id===100)['30d'],null);
});

test('strict cap, transient retry, manual refresh, invalid output preserves opinion',async()=>{
  const {brain}=setup();
  brain.configure({...brain.settings(),limit:0});
  await brain.tick();
  assert.equal(brain.view().usage.calls,0);
  brain.configure({...brain.settings(),limit:1});
  let i=0;
  brain.send=async()=>++i===1?new Response(null,{status:429}):ok();
  await Promise.all([brain.queue('HOUSE'),brain.queue('HOUSE')]);
  assert.equal(brain.view().usage.calls,2);
  assert.equal(brain.view().usage.monthly,120);
  brain.send=async()=>Response.json({status:'completed',output:[],usage:{input_tokens:1,output_tokens:2}});
  await brain.queue('HOUSE',true);
  assert.equal(brain.view().success,1);
  assert.equal(brain.view().failures,1);
  assert.equal(brain.view().usage.monthly,124);
});

test('Responses API uses server authentication and no redirects',async t=>{
  const stub=randomBytes(32).toString('hex');
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(options.headers.Authorization,'Bearer '+stub);
    assert.equal(options.redirect,'error');
    assert.ok(!options.body.includes(stub));
    return ok();
  });
  const {brain}=setup();
  brain.send=openAI(stub);
  await brain.tick();
  assert.equal(brain.view().success,2);
});

test('polling alone registers opinions with no dashboard session or manual events',async t=>{
  const {brain,data,requests}=setup();
  const server=service(brain,{token:randomBytes(32).toString('hex'),interval:80}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  await brain.tail;
  data.GAME.enchant.quotes[100]=[125,8];
  for (let i=0;i<30 && requests.length<3;i++) await new Promise(r=>setTimeout(r,40));
  await brain.tail;
  assert.equal(brain.view().history.GAME.length,2);
  assert.equal(brain.view().history.HOUSE.length,1);
  assert.equal(brain.view().history.GAME[0].outcomes.find(r=>r.id===100).previous.pricePct,25);
});

test('unchanged failed input stops after bounded retries until manual reanalysis',async()=>{
  const {brain}=setup();
  brain.send=async()=>new Response(null,{status:503});
  await brain.queue('GAME');
  await brain.queue('GAME');
  assert.equal(brain.view().usage.calls,2);
  assert.equal(brain.view().usage.uncertain,2);
  brain.send=async()=>ok();
  await brain.queue('GAME',true);
  assert.equal(brain.view().success,1);
});
