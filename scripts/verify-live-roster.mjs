// Only the public GAME panel, with a clean browser and no login.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const url=new URL(process.argv[2]);
assert.equal(url.origin,'https://wnalstlr777.github.io');
url.searchParams.set('verify',process.env.GITHUB_RUN_ID??'local');
url.hash='wow-characters';
const browser=await chromium.launch({executablePath:process.env.DASHBOARD_CHROMIUM_PATH});
try {
  for (const width of [320,1440]) {
    const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'allow'});
    const blocked=[];
    page.on('console',m=>{if(m.text().includes('render.worldofwarcraft.com')&&m.text().includes('Content Security Policy')) blocked.push(m.type());});
    // Use only the published fixture in the private panel. Never open a real account.
    const profile=await (await page.request.get(new URL('games/wow-profile.json',url).href)).json();
    const p=profile.days.at(-1);
    assert.equal(p.name,'잠만 요');
    const headers={'Access-Control-Allow-Origin':url.origin,'Access-Control-Allow-Credentials':'true',
      'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
    await page.route('https://hina-api.wnalstlr777.workers.dev/**',r=>r.request().method()==='OPTIONS'?
      r.fulfill({status:204,headers}):r.fulfill({headers,json:{worker:true,main:p.name,
        summaries:[{name:p.name,job:p.job,level:p.level}],profiles:[profile],oauth:{state:'linked',verified:1,total:1}}}));
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:60000});
    url.searchParams.set('installed',String(width));
    const response=await page.goto(url.href,{waitUntil:'domcontentloaded'});
    if (!await page.locator('#wow-characters').evaluate(e=>e.open)) await page.locator('#wow-characters > summary').click();
    assert.ok(response.fromServiceWorker() && page.url().includes('/__hina_release/'));
    assert.ok(response.headers()['content-security-policy'].includes('https://render.worldofwarcraft.com'));
    await page.getByText(/상세 1\/1명/).waitFor();
    const board=page.locator('#roster .wow-board');
    const first=board.locator('.wow-tile:not(.wow-goal)').first();
    await first.waitFor();
    await first.scrollIntoViewIfNeeded();
    await first.locator('canvas').waitFor({timeout:12000});
    await page.locator('.account-roster canvas').first().waitFor({timeout:12000});
    if (await board.locator('.wow-goal').count()) await board.locator('.wow-goal canvas').first().waitFor();
    const skill=page.locator('.profession-cards .wow-emblem[data-src]').first();
    if (await skill.count()) {
      await skill.scrollIntoViewIfNeeded();
      await skill.locator('canvas').waitFor();
    }
    await first.scrollIntoViewIfNeeded();
    await first.hover();
    await page.getByRole('tooltip').waitFor({timeout:5000});
    await page.keyboard.press('Escape');
    assert.ok(await board.evaluate(b=>b.scrollWidth<=b.clientWidth+1));
    await page.waitForTimeout(1200);
    assert.equal(blocked.length,0);
    console.log('::notice title=Installed GAME::'+width+'px · service worker and fixture account · class and equipped icon OK');
    console.log('::notice title=Published roster::'+width+'px · '+await board.locator('.wow-slot').count()+
      ' slots · '+await board.locator('.wow-emblem[data-src]').count()+' KR sources · '+
      await board.locator('.wow-emblem canvas').count()+' images decoded in viewport · hover OK');
    await page.close();
  }
} catch(error) {
  const line=error.stack?.match(/verify-live-roster\.mjs:(\d+)/)?.[1];
  console.log('::error title=Installed GAME::'+error.name+' at line '+line);
  throw error;
} finally {await browser.close();}
