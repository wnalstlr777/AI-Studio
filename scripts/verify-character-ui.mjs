import {evaluate} from '../games/bis-analysis.js';
// Exercise the actual public profile and market together. Do not print responses.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {economy} from '../games/character-analysis.js';

const root=process.argv[2];
const json=async path=>JSON.parse(await readFile(join(root,'games',path),'utf8'));
const profile=await json('wow-profile.json');
const market=await json('wow-daily.json');
const [report]=economy([profile],market);
const bisFeed=await json('wow-bis.json');
const analysis=evaluate(report.p,market,bisFeed.prices);
if (analysis) {
  assert.equal(analysis.rows.length,17);
  const owned=new Set(report.p.equipment.map(i=>i.item));
  assert.ok(analysis.routes.every(r=>r.targets.every(t=>!owned.has(t.id) && t.source.verified)));
  console.log('::notice title=BiS KR::'+analysis.done+'/17, pre-raid '+analysis.pre+
    ', routes '+analysis.routes.length+', first '+analysis.routes[0]?.name+' / '+analysis.routes[0]?.targets[0]?.source.boss+
    ', priority '+analysis.urgent[0]?.slot+' -> '+analysis.urgent[0]?.best.id+
    ', purchase '+analysis.purchases[0]?.id+', icons '+Object.values(bisFeed.items).filter(i=>i.icon).length+
    ', crafted '+(bisFeed.prices.rows??[]).filter(r=>r.cost).length);
}
assert.ok(report.p.name==='잠만 요' && report.p.level && report.tasks.length);
assert.equal(report.rows.length,market.cooldown?.rows.length ?? 0);
const browser=await chromium.launch({executablePath:process.env.DASHBOARD_CHROMIUM_PATH});
try {
  for (const width of [1440,320]) {
    const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',()=>errors.push('page error'));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if (url.origin!=='http://localhost:8791' || !/^\/[a-z0-9_./-]*$/i.test(url.pathname)) return route.abort();
      const path=url.pathname==='/'?'index.html':url.pathname.slice(1);
      try {await route.fulfill({path:join(root,path)});}
      catch {await route.fulfill({status:404});}
    });
    await page.goto('http://localhost:8791/#wow-characters');
    const box=page.locator('#roster');
    await box.getByText('성장 기록',{exact:true}).click();
    await box.locator('canvas:not(.wow-emblem canvas)').waitFor({timeout:10000});
    if (report.rows.length) await box.getByText(report.rows[0].name+' · '+report.rows[0].status,{exact:true}).waitFor({timeout:10000});
    await box.locator('.wow-board').waitFor();
    await box.getByText('특성 구성',{exact:true}).click();
    assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    assert.ok((await box.innerText()).includes(report.p.job));
    if (analysis) {
      await box.getByText('BiS 장비와 파밍 가이드',{exact:true}).click();
      const guide=box.locator('.bis');
      await guide.locator('progress').waitFor({timeout:10000});
      assert.equal(await guide.locator('progress').getAttribute('value'),String(analysis.done));
      await guide.getByText('경매장과 직접 제작 비교',{exact:true}).click();
      if (analysis.rows.some(r=>r.options.some(o=>o.price))) {
        await guide.getByLabel('거래 장비').selectOption('22383');
      }
      const head=guide.locator('details[data-slot=HEAD]');
      await head.locator(':scope > summary').click();
      const id=analysis.rows.find(row=>row.slot==='HEAD').final;
      const goal=head.locator('summary[data-item-id="'+id+'"]').filter({hasText:'최종 BiS'});
      await goal.click();
      assert.ok(await goal.evaluate(e=>e.parentElement.open));
      assert.ok(await guide.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    }
    if (market.cooldown) {
      assert.ok(market.cooldown.days.some(d=>d.houseId===market.houseId && d.observedAt===market.observedAt));
      await page.locator('#wow-cooldowns > summary').click();
      const trends=page.locator('#wow-trends');
      const click=name=>trends.getByRole('button',{name,exact:true}).click();
      for (const r of market.cooldown.rows) {
        await click(r.name);
        assert.ok((await trends.innerText()).includes('히나 · '));
        assert.ok((await trends.innerText()).includes('선택 기간 시세'));
      }
      for (const choice of ['7일','14일','90일','30일','수익 분석','하루 환산 수익','전체 비교']) {
        await click(choice);
        assert.ok(await trends.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      }
    }
    assert.equal(errors.length,0);
    await page.close();
  }
  console.log('::notice::Public profile + market verified at 1440 and 320px, KST days '+profile.days.length+
    ', recipes compared '+report.rows.length+', eligible '+report.rows.filter(r=>r.ready).length);
} finally {await browser.close();}
