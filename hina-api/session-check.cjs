// Drive real Worker code, cookies, redirects and dashboard JS together.
// Only the Battle.net origin is simulated. No production keys or logins.
const {Miniflare}=require('miniflare');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');

const site='https://wnalstlr777.github.io';
const origin='https://hina-api.wnalstlr777.workers.dev';
const callback=origin+'/oauth/battle-net/callback';
const names=['하나','둘','셋','넷','다섯','여섯','일곱'];
const mf=new Miniflare({workers:[{name:'hina-api',modules:true,scriptPath:__dirname+'/.wrangler/test/worker.js',
  compatibilityDate:'2026-06-01',compatibilityFlags:['nodejs_compat'],
  durableObjects:{PRIVATE:{className:'PrivateRoster',useSQLite:true}},
  bindings:{WOW_CLIENT_ID:'test',WOW_CLIENT_SECRET:'test',WOW_REDIRECT_URI:callback},
  outboundService:async req=>{
    const u=new URL(req.url),path=decodeURI(u.pathname);
    if (u.href==='https://oauth.battle.net/token') return Response.json({access_token:'test-only',expires_in:3600,scope:'wow.profile'});
    const _links={self:{href:u.href}};
    if (path==='/profile/user/wow') return Response.json({_links,wow_accounts:[{id:7,characters:names.map((name,i)=>({name,id:i+1,level:60}))}]});
    const parts=path.split('/'),id=names.indexOf(parts[4])+1;
    if (parts.length===5) return Response.json({_links,id,level:60,race:{name:'인간'},character_class:{name:'성기사'}});
    if (parts.at(-1)==='equipment') return Response.json({character:{id},equipped_items:[{slot:{type:'HEAD',name:'머리'},item:{id:10749},name:'검증 투구'}]});
    return Response.json({character:{id},health:1500});
  }}]});
async function test() {
  const browser=await chromium.launch({executablePath:process.env.DASHBOARD_CHROMIUM_PATH});
  try {
    for (const width of [320,1440]) {
      let approvals=0,blocked=false;
      const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
      const page=await ctx.newPage(); page.on('framenavigated',f=>console.log(new URL(f.url()).pathname));
      page.setDefaultTimeout(20000);
      await ctx.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),path=url.pathname;
        if (url.origin===site) {
          if (path==='/AI-Studio/') return route.fulfill({path:__dirname+'/../index.html'});
          const file=__dirname+'/..'+path.slice(10);
          if (path.startsWith('/AI-Studio/') && require('node:fs').existsSync(file) && require('node:fs').statSync(file).isFile())
            return route.fulfill({path:file});
          return route.fulfill({status:404,body:''});
        }
        if (url.origin==='https://oauth.battle.net') {
          approvals++;
          const next=new URL(callback);
          next.searchParams.set('state',url.searchParams.get('state'));
          next.searchParams.set('code','mock');
          return route.fulfill({contentType:'text/html',body:'<meta charset=utf-8><a href="'+next.href+'">승인</a>'});
        }
        if (url.origin!==origin) return route.abort();
        if (path==='/handoff.js') return route.fulfill({path:__dirname+'/ui/handoff.js'});
        if (path.endsWith('.css')) return route.fulfill({contentType:'text/css',body:''});
        const headers=await req.allHeaders();
        if ((path==='/connect' && req.method()==='GET') || path==='/complete') return route.fulfill({
          headers:{'Referrer-Policy':path==='/connect'?'same-origin':'no-referrer','Cross-Origin-Opener-Policy':path==='/complete'?'same-origin':'unsafe-none'},
          path:__dirname+'/ui/connect.html'});
        if (path==='/connect.js') return route.fulfill({path:__dirname+'/ui/connect.js'});
        if (blocked && path==='/dashboard') delete headers.cookie;
        const res=await mf.dispatchFetch(url.href,{method:req.method(),headers,body:req.postDataBuffer()??undefined,redirect:'manual'});
        const h=Object.fromEntries(res.headers);
        delete h['content-length'];
        console.log(req.method(),path,res.status);
        // Playwright only routes the first request of an HTTP redirect chain.
        // Commit the redirect as navigation to keep every test request local.
        if (res.status===303) {
          const target=new URL(h.location,url);
          assert.ok([origin,site,'https://oauth.battle.net'].includes(target.origin));
          delete h.location;
          delete h['content-security-policy'];
          return route.fulfill({headers:h,contentType:'text/html',body:'<script>location.replace('+JSON.stringify(target.href)+')</script>'});
        }
        await route.fulfill({status:res.status,headers:h,body:await res.text()});
      });
      await page.goto(site+'/AI-Studio/#wow-characters');
      const click=name=>page.getByRole('button',{name,exact:true}).click();
      await click('Battle.net 계정 연결');
      await page.getByText('승인',{exact:true}).click();
      await page.getByText(/상세 7\/7명/).waitFor();
      assert.equal(ctx.pages().length,1);
      assert.equal(await page.locator('.account-roster button').count(),7);
      await page.locator('.account-roster button').last().click();
      await page.getByText(/검증 투구/).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const panel=(await ctx.cookies()).find(c=>c.name==='__Host-hina-panel');
      assert.ok(panel?.httpOnly);
      await ctx.clearCookies({name:panel.name});
      await page.reload();
      await click('Battle.net 계정 연결');
      await page.getByText(/상세 7\/7명/).waitFor();
      assert.equal(approvals,1);
      await click('계정 연동 해제');
      await page.getByText('Battle.net 계정 연결').waitFor();
      console.log('PASS login and resume',width);
      blocked=true;
      await ctx.clearCookies();
      await page.reload();
      await click('Battle.net 계정 연결');
      const [relay]=await Promise.all([ctx.waitForEvent('page'),click('연결 창으로 조회')]);
      const [provider]=await Promise.all([ctx.waitForEvent('page'),relay.getByRole('button',{name:'Battle.net 공식 로그인'}).click({timeout:8000})]);
      await provider.getByText('승인',{exact:true}).click({timeout:8000});
      await page.getByText(/상세 [0-7]\/7명/).waitFor();
      assert.equal(await page.locator('.account-roster button').count(),7);
      if (!await page.getByText(/상세 7\/7명/).isVisible()) {
        await page.waitForTimeout(4100);
        await click('연동 상태 확인');
      }
      await page.getByText(/상세 7\/7명/).waitFor();
      await page.locator('.account-roster button').last().click();
      await page.getByText(/검증 투구/).waitFor();
      await click('계정 연동 해제');
      await page.getByText('Battle.net 계정 연결').waitFor();
      console.log('PASS blocked dashboard cookies and new login',width);
      await ctx.close();
    }
  } finally {await browser.close();}
}
test().catch(error=>{console.error(error.message.slice(0,250));process.exitCode=1;}).finally(()=>mf.dispose());
