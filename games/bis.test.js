import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluate} from './bis-analysis.js';
import {gear,protection,patterns} from './forever-bis.js';
import {gearPrices,deal} from './gear-market.js';

const profile=equipment=>({job:'성기사',level:60,faction:'HORDE',stats:{melee_hit:7},equipment});
const item=(slot,item)=>({slot,item,enchants:[]});
test('KR build has traceable phase, pre-raid and alternative items and paired slots are interchangeable',()=>{
  for (const c of Object.values(protection.slots)) {
    for (const id of [c.final,c.pre,...c.alternatives]) {
      assert.ok(gear[id].checked && gear[id].source && gear[id].stats);
    }
  }
  const all=Object.entries(protection.slots).map(([slot,c])=>item(slot,c.final));
  for (const type of ['TRINKET','FINGER']) {
    const [a,b]=all.filter(i=>i.slot.startsWith(type));
    [a.item,b.item]=[b.item,a.item];
  }
  const complete=evaluate(profile(all));
  assert.equal(complete.done,17);
  assert.equal(complete.routes.length,0);
  assert.equal(complete.urgent.length,0);
  assert.equal(evaluate({...profile(all),job:'전사'}),null);
  assert.equal(evaluate({...profile(all),faction:'ALLIANCE'}),null);
});
test('lost set effects and unconfirmed drop sources are excluded from automatic farming',()=>{
  const p=profile([item('HEAD',10749),item('CHEST',14624),item('WAIST',14620),item('FEET',14621)]);
  const analysis=evaluate(p);
  const waist=analysis.rows.find(r=>r.slot==='WAIST');
  assert.match(waist.options[0].sets.join(' '),/상실 3세트/);
  assert.ok(analysis.routes.every(g=>g.targets.every(t=>t.source.verified && t.gain>0)));
  assert.ok(!analysis.routes.some(g=>g.targets.some(t=>t.id===278315)));
  assert.ok(analysis.routes.some(g=>g.targets.some(t=>t.id===278240)));
  p.equipment.find(i=>i.slot==='WAIST').item=278240;
  assert.ok(!evaluate(p).routes.some(g=>g.targets.some(t=>t.id===278240)));
});
test('gear auction history uses KST, actual material tiers and exact day prices',()=>{
  const book=(price,count)=>({tiers:[[price,count]]});
  const id=22383;
  const feed={houseId:113,enchant:{intermediates:{},quotes:{},books:Object.fromEntries(
    patterns[id].inputs.map(([i,n])=>[i,book(100,n)]))}};
  let prices;
  for (const [d,value] of [[1,10000],[24,12000],[31,15000]]) {
    feed.observedAt=new Date(Date.UTC(2026,0,d)).toISOString();
    feed.enchant.quotes[id]=[value,1];
    prices=gearPrices(feed,prices);
  }
  assert.equal(gearPrices(feed,prices).days.length,3);
  const q=deal(id,prices,feed,100,Date.parse(feed.observedAt));
  assert.equal(q.cost,2000);
  assert.equal(q.week,25);
  assert.equal(q.month,50);
  assert.match(q.advice,/제작/);
  assert.equal(deal(id,prices,{...feed,houseId:99},10),null);
});
