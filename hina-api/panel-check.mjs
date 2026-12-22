// Chromium integration check without live credentials. Serve both origins locally.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const site='https://wnalstlr777.github.io';
const worker='https://hina-api.wnalstlr777.workers.dev';
const browser=await chromium.launch({executablePath:process.env.DASHBOARD_CHROMIUM_PATH});
try {
  for (const width of [320,1440]) {
    const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    const page=await ctx.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    let connected=true,updated=false;
    const summaries=Array.from({length:7},(_,i)=>({name:'테스트 '+i,job:'성기사',level:60,race:'인간'}));
    await ctx.route('**/*',async r=>{
      const req=r.request(),url=new URL(req.url());
      const path=url.pathname;
      if (url.origin===site) {
        if (path==='/AI-Studio/') return r.fulfill({contentType:'text/html',body:`<meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="games/wow-panel.css"><details id="wow-characters" open><summary>내 캐릭터</summary><div id="roster"><div id="roster-access"></div><p id="roster-status"></p><div id="roster-view"></div></div></details><script type="module" src="games/character-panel.js"></script>`});
        if (path.endsWith('json')) return r.fulfill({json:{}});
        if (/^\/AI-Studio\/(games|ota)\/[a-z.-]+$/.test(path)) return r.fulfill({path:new URL('../'+path.slice(11),import.meta.url).pathname});
      }
      if (url.origin!==worker) return r.abort();
      if (path==='/connect' && req.method()==='GET') return r.fulfill({contentType:'text/html',body:await readFile(new URL('./ui/connect.html',import.meta.url),'utf8')});
      if (path==='/connect.js') return r.fulfill({path:new URL('./ui/connect.js',import.meta.url).pathname});
      if (path==='/connect') {
        connected=req.postData()==='pair='+'a'.repeat(72);
        return r.fulfill({body:'ok'});
      }
      if (path==='/resume') {
        connected=req.postDataJSON().pair==='a'.repeat(72);
        return r.fulfill({json:{linked:connected}});
      }
      if (path!=='/dashboard' && path!=='/characters') return r.fulfill({body:''});
      const headers={'Access-Control-Allow-Origin':site,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type'};
      if (req.method()==='OPTIONS') return r.fulfill({status:204,headers});
      const action=req.postDataJSON().action;
      if (action==='begin') return r.fulfill({headers,json:{pair:'a'.repeat(72)}});
      if (action==='probe') return r.fulfill({headers,status:401,json:{}});
      if (path==='/dashboard') return r.fulfill({status:401,headers,json:{}});
      if (action==='unlink') {connected=false;return r.fulfill({headers,json:{}});}
      if (!connected) return r.fulfill({status:401,headers,json:{}});
      if (action==='sync') updated=true;
      const profiles=updated?summaries.map(s=>({name:s.name,days:[{...s,at:new Date().toISOString(),faction:'HORDE',
        groups:[],professions:[],stats:{health:2300},equipment:[{item:10749,name:'검증 투구',slot:'HEAD',enchants:[]}]}]})):[];
      return r.fulfill({headers,json:{worker:true,main:summaries[0].name,profiles,summaries,
        oauth:{state:updated?'linked':'unavailable',errors:updated?[]:summaries.map(({name})=>({name,stage:'기본 정보',http:404})),http:200,total:7,verified:profiles.length}}});
    });
    page.setDefaultTimeout(6000);
    await page.goto(site+'/AI-Studio/');
    const click=name=>page.getByRole('button',{name,exact:true}).click();
    await click('Battle.net 계정 연결');
    await click('연결 창으로 조회');
    await page.getByText(/상세 0\/7명/).waitFor();
    await page.getByText(/브라우저의 연결 창/).waitFor();
    assert.equal(await page.locator('.account-roster button').count(),7);
    assert.equal(await page.locator('.account-roster button').filter({hasText:'HTTP 404'}).count(),7);
    await click('계정 동기화');
    await page.getByText(/상세 7\/7명/).waitFor();
    if (process.env.SCREEN_DIR) await page.screenshot({path:process.env.SCREEN_DIR+'/panel-'+width+'.png'});
    await page.locator('.account-roster button').last().click();
    await page.getByText(/검증 투구/).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click('계정 연동 해제');
    await page.getByText('Battle.net 계정 연결').waitFor();
    assert.ok(!(await page.locator('body').innerText()).includes('테스트'));
    assert.deepEqual(errors,[]);
    await ctx.close();
    console.log('PASS panel',width);
  }
} finally {await browser.close();}
