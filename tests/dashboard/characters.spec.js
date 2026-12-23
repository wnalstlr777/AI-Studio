import {wowAccount} from '../../brain/wow-account.js';
import {test,expect} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {fixture} from '../../brain/fixture.js';
import {service} from '../../brain/server.js';
import {characterStore} from '../../brain/characters.js';
import {priceCooldowns} from '../../scripts/refresh-wow-market.mjs';

test('roster, history, private alts, crafting and lock',async({page,baseURL},info)=>{
  const {db,studio}=fixture();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const token=randomBytes(32).toString('hex');
  const at=new Date().toISOString();
  const p={at,name:'잠만 요',level:60,job:'사제',stats:{health:1200,strength:80},average:null,
    equipment:[{item:2,slot:'HEAD',label:'머리',name:'모자',enchants:[]}],
    groups:[{active:true,specs:[{name:'수양',points:15,talents:[{name:'보호',rank:1}]}]}],
    professions:[{name:'Tailoring',tier:'Tailoring',rank:245,max:300,recipes:['Mooncloth']},{name:'Leatherworking',rank:250,max:300,recipes:[]}]};
  const days=[4,3,1,0].map(i=>({...p,level:60-i,at:new Date(Date.now()-i*86400000).toISOString()}));
  const rows=priceCooldowns(new Map([[14342,[{price:50000,quantity:2}]],[14256,[{price:5000,quantity:3}]]]),500);
  const market={schemaVersion:1,game:'wow-forever',region:'kr',faction:'horde',houseId:1,
    status:'ready',observedAt:at,picks:[],feeBps:500,cooldown:{model:1,feeBps:500,rows,history:[{houseId:1,observedAt:at,feeBps:500,rows}]}};
  const characters=characterStore(db.db,async name=>({...p,name}));
  const account=wowAccount(characters,{WOW_BLIZZARD_CLIENT_ID:'test',WOW_BLIZZARD_CLIENT_SECRET:'test',
    WOW_REDIRECT_URI:'https://private.example/oauth/battle-net/callback'});
  const srv=service(db,{studio,token,account,origin:baseURL,characters}).listen(0,'127.0.0.1');
  await once(srv,'listening');
  try {
    await page.route('**/games/wow-profile.json',route=>route.fulfill({json:{name:p.name,days}}));
    await page.route('**/games/wow-daily.json',route=>route.fulfill({json:market}));
    await page.goto('/');
    const box=page.locator('#roster');
    await expect(box).toBeHidden();
    await page.locator('a[href="#wow-characters"]').click();
    await expect(box).toContainText('숙련·제작법 충족');
    await box.getByText('습득 제작법 1개',{exact:true}).click();
    await expect(box.getByText('달빛 옷감',{exact:true})).toBeVisible();
    await expect(box.locator('.profession-cards')).toContainText('가죽세공');
    await expect(box.locator('.profession-cards')).toContainText('정제된 깊은바다 소금 제작 가능');
    await expect(box.locator('.profession-cards')).toContainText('정제기 필요');
    await expect(box.locator('.profession-cards')).toContainText('달빛 옷감 제작 가능');
    await expect(box).toContainText('레벨 +1');
    await box.getByText('성장 기록',{exact:true}).click();
    await expect(box.locator('canvas:not(.wow-emblem canvas)')).toBeVisible();
    const click=name=>box.getByRole('button',{name,exact:true}).click();
    for (const length of [7,90,30]) await click(length+'일');
    await box.getByLabel('성장 지표').selectOption('평균 아이템 레벨');
    await expect(box).toContainText('추정하지 않습니다');
    await box.getByLabel('성장 지표').selectOption('레벨');
    await box.getByRole('button',{name:'방금 제작'}).first().click();
    await expect(box).toContainText('다음 제작');
    await expect(box).toContainText('당시 원가');
    await box.locator('.recipe-grid').screenshot({path:info.outputPath('craft.png')});
    await box.getByRole('button',{name:'기록 취소'}).first().click();
    await expect(box.getByText(/다음 제작/)).toHaveCount(0);
    await expect(box.locator('.wow-board')).toBeVisible();
    await box.getByText('특성 구성',{exact:true}).click();
    await box.screenshot({path:info.outputPath('roster.png')});
    expect(await box.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBeTruthy();
    expect((await box.locator('button').allTextContents()).join('')).not.toMatch(/\p{Extended_Pictographic}/u);
    await page.locator('#roster a[href="#brain"]').click();
    await page.locator('#brain-url').fill('http://127.0.0.1:'+srv.address().port);
    await page.locator('#brain-token').fill(token);
    await page.locator('#brain-connect').click();
    await box.getByLabel('캐릭터 이름').fill('테스트');
    await click('Battle.net 연동');
    await expect(box.getByRole('link',{name:'공식 로그인'})).toHaveAttribute('href',/^https:\/\/private.example\/oauth\/battle-net\/start/);
    await box.locator('#roster-access').screenshot({path:info.outputPath('account.png')});
    expect(await box.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBeTruthy();
    await click('계정 연동 해제');
    await expect(box).toContainText('미연동');
    await box.getByLabel('캐릭터 이름').fill('테스트');
    await click('등록');
    await click('본캐 지정');
    await expect(box).toContainText('본캐 · 테스트');
    await click('캐릭터 갱신');
    await expect(page.locator('#roster-status')).toBeEmpty();
    await page.locator('#brain-lock').click();
    await expect(box).not.toContainText('테스트');
    await expect(box).toContainText('본캐 · 잠만 요');
    expect(errors).toEqual([]);
  } finally {srv.close();db.db.close();}
});

test('one item surface across keyboard, hover, touch and character changes',async({page},info)=>{
  const touch=info.project.name==='mobile';
  let images=0;
  const src='https://render.worldofwarcraft.com/forever-kr/icons/56/helm.jpg';
  await page.route(src,r=>{images++;return r.fulfill({status:404});});
  const names=['가','나','다','라','마','바','사'];
  await page.route('**/games/wow-profile.json',r=>r.fulfill({status:404}));
  await page.goto('/#wow-characters');
  await page.evaluate(async({names,src})=>{
    const {characterSession}=await import('/games/character-panel.js');
    const profiles=names.map(name=>({name,days:[{name,at:new Date().toISOString(),job:'사제',level:9,
      stats:{health:101},groups:[],professions:[],equipment:[{item:11,name:name+' 투구',slot:'HEAD',
        mediaUrl:src,enchants:[{text:'체력 +5'}]},{item:12,name:'고리',slot:'FINGER_2',enchants:[]}]}]}));
    characterSession(async()=>({worker:true,oauth:{state:'linked',verified:7,total:7},main:names[0],profiles,
      summaries:profiles.map(c=>c.days[0])}));
  },{names,src});
  const box=page.locator('#roster'),head=box.locator('[data-slot=HEAD] button'),tip=page.getByRole('tooltip');
  await head.scrollIntoViewIfNeeded();
  await expect.poll(()=>images).toBe(1);
  await expect(head.locator('canvas')).toHaveCount(0);
  await expect(box.locator('.wow-goal')).toHaveCount(0);
  if (touch) await head.tap();
  else await head.hover();
  await expect(tip).toContainText('체력 +5');
  expect(await tip.evaluate(t=>{const b=t.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight;})).toBeTruthy();
  if(touch) {
    await head.tap();
    await expect(tip).toHaveCount(0);
    await head.tap();
    await page.touchscreen.tap(2,2);
    await expect(tip).toHaveCount(0);
  } else {
    await page.mouse.move(0,0);
    await head.focus();
    await expect(tip).toBeVisible();
    await page.keyboard.press('Space');
    await page.keyboard.press('Escape');
    await expect(head).toBeFocused();
    await expect(tip).toHaveCount(0);
  }
  await head.click();
  await expect(tip).toBeVisible();
  await page.evaluate(()=>window.scrollBy(0,40));
  await expect(tip).toHaveCount(0);
  expect(images).toBe(1);
  await head.click();
  await expect(tip).toBeVisible();
  await page.setViewportSize({width:touch?390:1280,height:800});
  await expect(tip).toHaveCount(0);
  for (const [i,name] of names.entries()) {
    await box.locator('.account-roster button').nth(i).click();
    await expect(head).toContainText(name+' 투구');
    await expect(box.locator('.account-roster [aria-pressed=true]')).toHaveCount(1);
  }
  expect(images).toBe(1);
});

test('installed policy admits Blizzard media in the account view',async({page})=>{
  const {readFile}=await import('node:fs/promises');
  const policy=(await readFile('sw.js','utf8')).match(/'Content-Security-Policy': "([^"]+)"/)[1];
  const base='https://render.worldofwarcraft.com/forever-kr/icons/56/';
  const requests=[];
  await page.route('http://127.0.0.1:8791/',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,headers:{...response.headers(),'content-security-policy':policy}});
  });
  await page.route(base+'*',r=>{
    requests.push(r.request().url());
    return r.fulfill({path:'pwa/icon-192.png',contentType:'image/png'});
  });
  await page.goto('/#wow-characters');
  await page.evaluate(async base=>{
    const {characterSession}=await import('/games/character-panel.js');
    const p={name:'검수',job:'성기사',classId:2,level:60,stats:{health:100},at:new Date().toISOString(),
      groups:[],professions:[{id:165,name:'Leatherworking',rank:250,max:300},{name:'Cooking',secondary:true,rank:120},{name:'Fishing',secondary:true},{name:'First Aid',secondary:true}],
      equipment:[{slot:'HEAD',item:10749,name:'투구',mediaUrl:base+'133124.jpg',enchants:[]}]};
    characterSession(async()=>({worker:true,oauth:{state:'linked',verified:1,total:1},
      main:p.name,profiles:[{name:p.name,days:[p]}],summaries:[p]}));
  },base);
  for (const selector of ['.account-roster','[data-slot=HEAD]','.profession-cards']) {
    const frame=page.locator(selector+' .wow-emblem').first();
    await frame.scrollIntoViewIfNeeded();
    await expect(frame.locator('canvas')).toBeVisible();
  }
  for (const title of ['요리','낚시','응급치료']) {
    const cell=page.locator('.profession-cards button').filter({hasText:title});
    await cell.scrollIntoViewIfNeeded();
    await expect(cell.locator('canvas')).toBeVisible();
  }
  expect(requests).toEqual(expect.arrayContaining(['inv_misc_food_15','trade_fishing','spell_holy_sealofsacrifice','classicon_paladin','133124','trade_leatherworking'].map(k=>base+k+'.jpg')));
});
