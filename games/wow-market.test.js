import { aggregateDays, analyze, average, dayLabel, kstDay, timeline } from './cooldown-trends.js';
import { readMarket } from './market-data.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { priceCooldowns, auctionRows, dailyMethods, rankListings, selectBusiestHouse } from '../scripts/refresh-wow-market.mjs';

test('selects the busiest Horde house using unique auction IDs, or fails on incomplete coverage', async () => {
  const index = { auctions: [{ id: 99, name: 'Alliance Auction House' },
    { id: 10, name: 'Horde Auction House' }, { id: 11, name: '호드 경매장' }] };
  const called = [];
  const result = await selectBusiestHouse(index, async id => {
    called.push(id);
    return { listings: [{ id: 1 }], commodities: id === 10 ? [{ id: 1 }, { id: 2 }] : [{ id: 2 }, { id: 3 }] };
  });
  assert.deepEqual(called, [10, 11]);
  assert.equal(result.houseId, 11);
  assert.equal(result.listingCount, 3);
  assert.equal(result.comparedHouses, 2);
  assert.deepEqual(auctionRows({ _links: {} }), []);
  assert.throws(() => auctionRows({ error: 'Unexpected response' }), /Unrecognized/);
  await assert.rejects(selectBusiestHouse(index, async () => ({ listings: [], commodities: null })), /Invalid auction/);
});

test('only thin low-price tiers with positive margin survive', () => {
  const item = (id, unit_price, quantity) => ({ item: { id }, quantity, unit_price });
  const rows = [item(1, 100, 2), item(2, 100, 22), item(3, 190, 2)];
  for (let n = 0; n < 8; n++) rows.push(item(1, 200, 6), item(2, 200, 6), item(3, 200, 6));
  assert.deepEqual(rankListings(rows), [{ id: 1, buy: 100, reference: 200, quantity: 2, estimatedProfit: 90 }]);
});

test('the daily briefing compares gathering, crafting and flipping separately', () => {
  const listing = (id, unit_price, quantity) => ({ item: { id }, quantity, unit_price });
  const rows = [listing(3858, 100, 1), listing(3858, 200, 10), listing(3858, 300, 10),
    listing(3860, 500, 10), listing(3860, 600, 10), listing(3860, 700, 10)];
  for (let index = 0; index < 8; index++) rows.push(listing(1, 600, 5));
  rows.push(listing(1, 100, 2));
  const result = dailyMethods(rows, [
    { name: 'Mithril Bar', output: 3860, quantity: 1, materials: [{ id: 3858, quantity: 2 }] },
    { name: 'Missing reagent', output: 3860, quantity: 2, materials: [{ id: 500, quantity: 2 }] },
  ]);
  assert.deepEqual(result.farm, [{ id: 3858, buy: 100, net: 95 }]);
  assert.deepEqual(result.craft, [{ name: 'Mithril Bar', quantity: 1, cost: 300, receipt: 475, profit: 175 }]);
  assert.equal(result.flips[0].estimatedProfit, 470);
});

test('a conversion is ranked by one craft profit and carries reagent and cooldown details', () => {
  const row = (id, unit_price) => ({ item: { id }, quantity: 5, unit_price });
  const priced = [row(7082, 100), row(7078, 400), row(7078, 450), row(7078, 500)];
  const result = dailyMethods(priced, [{
    name: '바람 → 불', output: 7078, quantity: 1, cooldown: true,
    materials: [{ id: 7082, quantity: 1, name: '바람의 정수' }],
  }]);
  assert.deepEqual(result.craft, [{
    name: '바람 → 불', quantity: 1, cost: 100, receipt: 380, profit: 280, cooldown: true,
    materials: [{ id: 7082, quantity: 1, name: '바람의 정수' }],
  }]);
});

test('cooldown calculations use integer copper, live tiers, negative profit and missing data', async () => {
  const market = new Map([
    [14342, [{price: 400, quantity: 4}]], [14256, [{price: 100, quantity: 1}, {price: 200, quantity: 1}]],
    [12360, [{price: 101, quantity: 1}]], [12359, [{price: 100, quantity: 1}]],
    [12363, [{price: 100, quantity: 1}]], [15409, [{price: 100, quantity: 1}]],
  ]);
  const rows = priceCooldowns(market, 500);
  assert.deepEqual(rows.map(row => [row.id, row.cost, row.fee, row.profit, row.daily, row.monthly]), [
    [14342, 300, 20, 80, 20, 606],
    [12360, 200, 6, -105, -53, -1608],
    [15409, null, 5, null, null, null],
    [251290, null, null, null, null, null],
  ]);
  assert.equal(rows[0].materials[0].unitPrice, 100);
});

test('shared transmute group has one winner and losses are excluded', async () => {
  const { cooldownWinners } = await import('./market-data.js');
  const a = { id: 12360, group: 'transmute-310', daily: 10 };
  const b = { id: 251290, group: 'transmute-310', daily: 11 };
  assert.deepEqual([...cooldownWinners([a, b, { group: 'salt', daily: -1 }, { group: 'cloth', daily: null }]).values()], [b]);
});

test('cooldown history keeps 30 observations and deduplicates timestamps', async () => {
  const { appendCooldownHistory } = await import('../scripts/refresh-wow-market.mjs');
  const observations = Array.from({ length: 33 }, (_, day) => ({
    observedAt: new Date(Date.UTC(2026, 9, day + 1)).toISOString(), rows: [],
  }));
  const newest = { ...observations.at(-1), houseId: 10 };
  const history = appendCooldownHistory(observations, newest);
  assert.equal(history.length, 30);
  assert.deepEqual(history.at(-1), newest);
  assert.equal(new Set(history.map(row => row.observedAt)).size, history.length);
});

test('KST rollovers, duplicate timestamps, separate houses, partial archive and missing prices', () => {
  const sample = (time,sale,houseId=1) => ({houseId,observedAt:'2026-01-01T'+time+':00Z',
    rows:[{id:1,sale,listed:3,cost:9,profit:null,daily:null}]});
  const last = sample('17:00',14);
  const days = aggregateDays([sample('14:59',5),sample('15:00',11),sample('16:00',null),last,last,sample('17:00',4,2)]);
  assert.equal(days.length,3);
  assert.equal(dayLabel(days[0].day),'2026-01-01');
  assert.equal(dayLabel(days[1].day),'2026-01-02');
  assert.equal(days[1].count,3);
  assert.deepEqual(days[1].rows[0],{id:1,low:11,high:14,last:14,sale:12.5,cost:9,listed:3,fee:null,profit:null,daily:null});
  assert.deepEqual(aggregateDays([last],days),days);
  assert.equal(timeline({houseId:1,cooldown:{days,rows:[{id:1}]}}).get(1).get(days[1].day).sale,12.5);
});

test('rising prices can mask declining profits, missing dates suppress averages and forecasts', () => {
  const points = new Map(), other = new Map();
  for (let i=1;i<=30;i++) {
    points.set(i,{sale:100+i,cost:30+2*i,profit:70-i,daily:70-i,listed:3});
    other.set(i,{daily:44});
  }
  const series = new Map([[1,points],[2,other]]);
  const row = {id:1,...points.get(30)};
  const result = analyze(series,row,30);
  assert.equal(result.status,'수익성 악화');
  assert.match(result.comment,/1위 → 2위/);
  assert.ok(result.forecast[0] <= result.forecast[1]);
  assert.equal(average(points,30,'sale',7),127);
  points.delete(27);
  assert.equal(average(points,30,'sale',7),null);
  assert.equal(analyze(series,row,30).forecast,null);
  assert.equal(analyze(series,{...row,profit:-1},30).status,'적자 구간');
});

test('legacy snapshots upgrade without extra days and invalid copper is rejected', () => {
  const observedAt = '2026-01-01T00:00:00Z';
  const rows = priceCooldowns(new Map([[14342,[{price:300,quantity:2}]],[14256,[{price:100,quantity:2}]]]),500);
  const history = [{observedAt,houseId:1,feeBps:500,rows:structuredClone(rows)}];
  const feed = {game:'wow-forever',region:'kr',faction:'horde',schemaVersion:1,observedAt,
    houseId:1,status:'ready',picks:[],feeBps:500,cooldown:{model:1,feeBps:500,rows,history}};
  assert.equal(timeline(readMarket(feed)).get(14342).get(kstDay(observedAt)).profit,85);
  feed.cooldown.days = aggregateDays(history);
  readMarket(feed);
  feed.cooldown.days[0].rows[0].high = -1;
  assert.throws(() => readMarket(feed));
  delete feed.cooldown.days;
  for (const invalid of [-1,1.2,0,1e13]) {
    rows[0].materials[0].unitPrice = invalid;
    assert.throws(() => readMarket(feed));
  }
});

test('first upgrade preserves even expired days, subsequent refreshes are idempotent', async () => {
  const { updateCooldownArchive } = await import('../scripts/refresh-wow-market.mjs');
  const history = Array.from({length:30},(_,i) => ({houseId:1,rows:[],
    observedAt:new Date(Date.UTC(2026,0,i+1)).toISOString()}));
  const next = {houseId:1,rows:[],observedAt:'2026-04-30T01:00:00.000Z'};
  const archive = updateCooldownArchive({history},next);
  assert.equal(archive.days.length,31);
  assert.deepEqual(archive.history,[next]);
  assert.deepEqual(updateCooldownArchive(archive,next),archive);
});

test('cache hits and fallback deployments persist daily data without fabricating a day',async()=>{
  const {retainedMarket,retryDaily}=await import('../scripts/refresh-wow-market.mjs');
  const observedAt='2026-12-22T02:00:00.000Z';
  const rows=priceCooldowns(new Map([[14342,[{price:300,quantity:1}]]]),500);
  const history=[{observedAt,houseId:113,feeBps:500,rows}];
  const old={game:'wow-forever',region:'kr',faction:'horde',schemaVersion:1,observedAt,
    houseId:113,status:'ready',picks:[],feeBps:500,cooldown:{model:1,feeBps:500,rows,history}};
  const first=retainedMarket(old);
  assert.equal(first.cooldown.days.length,1);
  assert.equal(first.cooldown.days[0].rows.find(r=>r.id===14342).sale,300);
  assert.deepEqual(retainedMarket(first),first);
  assert.deepEqual(retainedMarket({...old,cooldown:{...old.cooldown,history:[]}}).cooldown.days,first.cooldown.days);
  assert.equal(first.cooldown.days[0].count,1);
  const fallback=retainedMarket(first,true);
  assert.equal(fallback.cooldown.delayed,true);
  assert.deepEqual(fallback.cooldown.days,first.cooldown.days);
  assert.equal(retryDaily(first,new Date('2026-12-22T03:17Z')),false);
  assert.equal(retryDaily(first,new Date('2026-12-22T21:17Z')),false);
  assert.equal(retryDaily(first,new Date('2026-12-23T03:17Z')),true);
});

test('90 daily snapshots survive the raw window and support both moving averages',async()=>{
  const {updateCooldownArchive,retainedMarket}=await import('../scripts/refresh-wow-market.mjs');
  let archive;
  for (let day=1;day<=90;day++) {
    const observedAt=new Date(Date.UTC(2026,0,day)).toISOString();
    const rows=priceCooldowns(new Map([[14342,[{price:day,quantity:1}]]]),500);
    archive=updateCooldownArchive(archive,{houseId:113,observedAt,feeBps:500,rows});
  }
  const {rows,observedAt}=archive.history.at(-1);
  const saved=retainedMarket({game:'wow-forever',region:'kr',faction:'horde',schemaVersion:1,observedAt,
    houseId:113,status:'ready',picks:[],feeBps:500,cooldown:{model:1,feeBps:500,rows,...archive}});
  assert.equal(saved.cooldown.days.length,90);
  assert.equal(saved.cooldown.history.length,30);
  const points=timeline(saved).get(14342);
  assert.equal(average(points,kstDay(observedAt),'sale',7),87);
  assert.equal(average(points,kstDay(observedAt),'sale',30),75.5);
});
