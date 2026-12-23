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
    const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
    await page.route('https://hina-api.wnalstlr777.workers.dev/**',r=>r.abort());
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    const board=page.locator('#roster .wow-board');
    const first=board.locator('.wow-tile:not(.wow-goal)').first();
    await first.waitFor();
    await first.scrollIntoViewIfNeeded();
    await first.hover();
    await page.getByRole('tooltip').waitFor({timeout:5000});
    await page.keyboard.press('Escape');
    assert.ok(await board.evaluate(b=>b.scrollWidth<=b.clientWidth+1));
    await page.waitForTimeout(1200);
    console.log('::notice title=Published roster::'+width+'px · '+await board.locator('.wow-slot').count()+
      ' slots · '+await board.locator('.wow-emblem[data-src]').count()+' KR sources · '+
      await board.locator('.wow-emblem canvas').count()+' images decoded in viewport · hover OK');
    await page.close();
  }
} finally {await browser.close();}
