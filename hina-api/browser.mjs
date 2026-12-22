import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.DASHBOARD_CHROMIUM_PATH});
try {
  for (const width of [320,1440]) {
    const page=await browser.newPage({viewport:{width,height:850}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    let linked=false;
    await page.route('**/characters',route=>route.fulfill(linked?{json:{worker:true,main:'테스트',
      oauth:{state:'linked',total:1,verified:1,http:200},
      profiles:[{name:'테스트',days:[{at:new Date().toISOString(),name:'테스트',job:'성기사',level:60,race:'인간',
        faction:'HORDE',groups:[],equipment:[],professions:[],stats:{health:200}}]}]}}:{status:401,json:{}}));
    await page.route('**/games/*.json',route=>route.fulfill({json:{}}));
    await page.goto('http://127.0.0.1:8796/');
    await page.getByText('Battle.net 공식 로그인').waitFor({timeout:5000});
    let source;
    await page.route('**/login',route=>{
      source=route.request().headers().origin;
      return route.fulfill({status:200,body:'test'});
    });
    await page.getByText('Battle.net 공식 로그인').click();
    assert.equal(source,'http://127.0.0.1:8796');
    linked=true;
    await page.goto('http://127.0.0.1:8796/');
    await page.getByText('본캐 · 테스트').waitFor({timeout:5000});
    await page.getByText('BiS 장비와 파밍 가이드').click();
    await page.locator('progress').waitFor({timeout:5000});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.doesNotMatch((await page.locator('button').allTextContents()).join(''),/\p{Extended_Pictographic}/u);
    await page.evaluate(()=>scrollTo(0,0));
    if (process.env.SCREEN_DIR) await page.screenshot({path:process.env.SCREEN_DIR+'/wow-'+width+'.png'});
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS',width);
  }
} finally {await browser.close();}
