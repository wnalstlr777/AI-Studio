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

// Open the real GAME panel in a clean browser, stop before Battle.net login.
// Never log one-time state, cookies, account names or the provider URL.
const check=await chromium.launch({executablePath:process.env.DASHBOARD_CHROMIUM_PATH});
try {
  const ctx=await check.newContext({serviceWorkers:'block'});
  const page=await ctx.newPage();
  let provider=false;
  await ctx.route('https://oauth.battle.net/**',route=>{
    provider=true;
    return route.fulfill({body:'OAuth redirect reached'});
  });
  await page.goto('https://wnalstlr777.github.io/AI-Studio/#wow-characters',{waitUntil:'domcontentloaded'});
  const open=page.getByRole('button',{name:'Battle.net 계정 연결',exact:true});
  await open.waitFor({timeout:12000});
  const [popup]=await Promise.all([page.waitForEvent('popup',{timeout:10000}),open.click()]);
  await popup.getByText('OAuth redirect reached').waitFor({timeout:15000});
  assert.ok(provider);
  const cookie=(await ctx.cookies()).find(c=>c.name==='__Host-hina-panel');
  assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite==='None');
  console.log('::notice::GAME dashboard, credentialed panel cookie and consent popup verified');
} finally {await check.close();}
