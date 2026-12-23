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
    await expect(box.getByText('Mooncloth',{exact:true})).toBeVisible();
    await expect(box.locator('.profession-cards')).toContainText('가죽세공');
    await expect(box.locator('.profession-cards')).toContainText('정제된 깊은바다 소금 제작 가능');
    await expect(box.locator('.profession-cards')).toContainText('정제기 필요');
    await expect(box.locator('.profession-cards')).toContainText('달빛 옷감 제작 가능');
    await expect(box).toContainText('레벨 +1');
    await expect(box.locator('canvas')).toBeVisible();
    const click=name=>box.getByRole('button',{name,exact:true}).click();
    for (const length of [7,90,30]) await click(length+'일');
    await box.getByLabel('성장 지표').selectOption('평균 아이템 레벨');
    await expect(box).toContainText('추정하지 않습니다');
    await box.getByLabel('성장 지표').selectOption('레벨');
    await box.getByRole('button',{name:'방금 제작'}).first().click();
    await expect(box).toContainText('다음 제작');
    await box.getByText('장비와 능력치',{exact:true}).click();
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
