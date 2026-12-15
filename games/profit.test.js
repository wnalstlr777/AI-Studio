import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, identify, bookFor } from './forever/collect.js';
import { analyze, quote, validDrops } from './profit.js';
import { readMarket } from './market-data.js';

const config = {fee:500,extra:0,enabled:true,verified:true,budget:Infinity,minimum:5000,target:20};
const book = (price,quantity=1)=>bookFor([{price,quantity}]);
const record = {verified:true,source:'test',outcomes:[
  {id:10940,min:1,max:3,mean:2,bps:7500},{id:10938,min:1,max:1,mean:1,bps:2500},
]};
const gear = {id:9998,name:'테스트',level:42,required_level:30,item_class:{id:4},quality:{type:'UNCOMMON'}};
const equipment = {id:9998,groupId:25,quantity:1,inputs:[[9998,1]]};
const data = {books:{9998:book(20000),10940:book(30000),10938:book(20000)},groups:{25:record},
  materials:{10940:'가루',10938:'정수'},intermediates:{}};

test('Forever group uses item level, not required level, and matches id and quality',()=>{
  assert.deepEqual(identify(9998,gear),{name:'테스트',level:42,required:30,quality:2,type:'방어구',group:25});
  assert.throws(()=>identify(9997,gear));
  assert.throws(()=>identify(9998,{...gear,level:undefined}));
  assert.equal(identify(9998,{...gear,quality:{type:'COMMON'}}),null);
  for (const type of ['RARE','EPIC']) assert.ok(identify(9998,{...gear,quality:{type},item_class:{id:2}}).group);
});

test('weighted expected value, fees, losses and incomplete probabilities',()=>{
  const r = quote(data,equipment,config);
  assert.deepEqual([r.gross,r.fee,r.profit,r.roi],[50000,2500,27500,137.5]);
  assert.equal(quote(data,equipment,{...config,fee:1000,extra:26000}).profit,-1000);
  assert.equal(quote({...data,groups:{}},equipment,config).profit,null);
  assert.equal(quote({...data,books:{9998:book(1)}},equipment,config).profit,null);
  for (const change of [{bps:1},{mean:4},{max:0},{id:100}]) {
    assert.equal(validDrops({...record,outcomes:[{...record.outcomes[0],...change},record.outcomes[1]]},data.materials),false);
  }
});

test('intermediate costs use exact quantities, indivisible stacks and available stock',()=>{
  const inputs = [[2996,3]];
  const intermediates = {2996:{quantity:1,inputs:[[2589,2]]}};
  const books = {...data.books,2996:book(500,3),2589:bookFor([{price:10,quantity:2},{price:100,quantity:4}])};
  const calc = ()=>quote({...data,books,intermediates},{...equipment,inputs},config);
  assert.equal(calc().cost,420);
  assert.equal(calc().parts[0].craft,true);
  books[2589]=bookFor([{price:100,quantity:20,buyout:2000}]);
  assert.equal(calc().cost,1500);
  delete books[2996];
  assert.equal(calc().cost,2000);
  books[2589]=book(1,5);
  assert.equal(calc().profit,null);
});

test('profit ranking, filters and budget account for shared limited supply',()=>{
  const candidates = [{id:1,quantity:1,inputs:[[3,1]],skill:'a'}, {id:2,quantity:1,inputs:[[3,2]],skill:'b'}];
  const books = {1:book(20000),2:book(35000),3:book(1000,2)};
  const run = opts=>analyze({enchant:{...data,candidates,books}},{...config,...opts});
  assert.deepEqual(run().list.map(r=>r.id),[1,2]);
  assert.deepEqual(run({sort:'profit'}).selected.map(r=>r.id),[2]);
  assert.equal(run().selected.length,1);
  assert.equal(run({minimum:50000}).selected.length,0);
  assert.equal(run({skill:'a',minProfit:20000}).list.length,0);
  assert.equal(run({budget:999}).cost,0);
  books[3]=bookFor([{price:1000,quantity:2},{price:3000,quantity:1}]);
  assert.equal(run().cost,5000);
  assert.equal(run({enabled:false}).selected.length,0);
});

test('Forever catalog, additional materials, cached metadata and history survive refresh',async()=>{
  const market = new Map([9998,20744,10940,3371,17034,912345].map(id=>[id,[{price:id,quantity:4}]]));
  const lookup = async id=>id===9998 ? gear : {id,name:'재료',item_class:{id:7},item_subclass:{id:id===912345?12:1}};
  let snapshot;
  for (let i=1;i<=4;i++) snapshot = await collect(market,snapshot,'2026-10-0'+i+'T00:00:00Z',lookup);
  assert.equal(snapshot.materials[912345],'재료');
  assert.equal(snapshot.candidates.filter(r=>r.id===9998).length,2);
  assert.equal(snapshot.candidates.find(r=>r.id===20744).inputs.length,3);
  assert.equal(snapshot.history.length,4);
  assert.equal(snapshot.pending,0);
  const feed = {schemaVersion:1,game:'wow-forever',region:'kr',faction:'horde',houseId:1,
    status:'ready',observedAt:snapshot.history.at(-1).at,picks:[],feeBps:500,enchant:snapshot};
  assert.ok(readMarket(feed));
  snapshot.books[10940].tiers[0][0]=-1;
  assert.throws(()=>readMarket(feed));
});

test('observations require Forever provenance, measured ranges and complete counts; never auto-verify',async()=>{
  const {observations} = await import('./forever/observations.js');
  const source = {game:'wow-forever',build:'1.60.1.71346',source:'fixture',de:{25:{n:4,mats:{
    10940:{seen:3,total:5,min:1,max:2},10938:{seen:1,total:1,min:1,max:1},
  }}}};
  const record = observations(source).groups[25];
  assert.equal(record.outcomes[0].mean,5/3);
  assert.equal(record.outcomes[0].bps,7500);
  assert.equal(record.verified,false);
  const market = {enchant:{...data,groups:{25:record},candidates:[{...equipment,group:25}]}};
  assert.equal(analyze(market,config).selected.length,0);
  assert.equal(analyze(market,{...config,verified:false}).selected.length,1);
  assert.throws(()=>observations({...source,game:'classic'}));
  source.de[25].n=3;
  assert.throws(()=>observations(source));
});
