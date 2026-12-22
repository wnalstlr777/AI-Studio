import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const origin='https://hina-api.wnalstlr777.workers.dev';
const browser=await chromium.launch({executablePath:process.env.DASHBOARD_CHROMIUM_PATH});
try {
  for (const width of [320,1440]) {
    const page=await browser.newPage({viewport:{width,height:850}});
    let status,valid=false;
    // Exercise the real browser form and cookie without visiting the provider.
    await page.route('**/login',async route=>{
      const res=await route.fetch({maxRedirects:0});
      status=res.status();
      if (status===303) {
        const url=new URL(res.headers().location);
        valid=url.origin==='https://oauth.battle.net' && url.searchParams.get('scope')==='wow.profile';
      }
      await route.fulfill({status:200,body:'checked'});
    });
    await page.goto(origin+'/');
    await page.getByText('Battle.net 공식 로그인').click({timeout:12000});
    await page.getByText('checked').waitFor({timeout:8000});
    assert.equal(status,303);
    assert.ok(valid);
    console.log('::notice::Browser form verified at '+width+'px, HTTP 303');
    await page.close();
  }
} finally {await browser.close();}
