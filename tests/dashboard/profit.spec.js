import { expect, test } from '@playwright/test';

test('profession panel, filters, recommendations and retained snapshot',async({page},info)=>{
  const errors = [];
  page.on('pageerror',err=>errors.push(err.message));
  const observedAt = new Date().toISOString();
  const book = price=>({mean:price,listed:2,tiers:[[price,2]]});
  const market = {schemaVersion:1,game:'wow-forever',region:'kr',faction:'horde',houseId:1,
    status:'ready',observedAt,picks:[],feeBps:500,enchant:{
      build:'test',pending:0,cache:{},names:{},intermediates:{},materials:{10940:'이상한 가루'},
      groups:{4:{verified:true,source:'fixture',outcomes:[{bps:10000,mean:1,min:1,max:1,id:10940}]}},
      books:{1:book(20000),2:book(60000),10940:book(50000)},
      history:[{at:'2020-01-01T00:00:00Z',prices:{10940:30000}},{at:observedAt,prices:{10940:50000}}],
      candidates:[1,2].map(id=>({id,name:'검증 장비 '+id,quality:2,type:'방어구',level:12,required:5,
        group:4,kind:'마력 추출',skill:'마법부여',quantity:1,inputs:[[id,1]]})),
    }};
  let calls=0;
  await page.route('**/games/wow-daily.json',route=>route.fulfill(++calls===1?{json:market}:{status:503}));
  await page.goto('/');
  await page.locator('#game > summary').click();
  await page.locator('#wow-profit > summary').click();
  const panel = page.locator('#wow-profit');
  await expect(panel).toContainText('137.5%');
  await expect(panel.locator('.profit-down').first()).toBeVisible();
  await panel.locator('[name=kind]').selectOption({label:'마력 추출'});
  await panel.getByText('필터 · 투자 한도').click();
  await panel.locator('[name=minRoi]').fill('20');
  await panel.locator('[name=minRoi]').blur();
  await expect(panel.locator('#profit-list details')).toHaveCount(1);
  await panel.getByText('히나 추천 조건 · 수수료 · 갱신').click();
  await panel.locator('[name=confirmed]').check();
  await expect(panel).toContainText('히나 추천 · 1개');
  await panel.locator('#profit-list summary').click();
  await expect(panel).toContainText('착용 요구 5');
  await panel.getByText('마법부여 재료 시세 · 최근 30회').click();
  await panel.locator('#profit-prices > details > summary').click();
  await expect(panel.locator('svg polyline')).toHaveCount(1);
  await panel.locator("#profit-prices").getByText("관심 등록").click();
  await expect(panel.locator("#profit-prices")).toContainText("관심 · 급등");
  expect(await panel.evaluate(p=>p.scrollWidth<=p.clientWidth+1)).toBe(true);
  await panel.screenshot({path:info.outputPath('profit.png')});
  await page.clock.install();
  await panel.locator('[name=interval]').fill('5');
  await panel.locator('[name=interval]').blur();
  await page.clock.fastForward(301000);
  await expect(panel).toContainText('갱신 지연');
  await expect(panel).toContainText('137.5%');
  await expect(panel).not.toContainText('히나 추천 · 1개');
  expect(calls).toBe(2);
  expect(errors).toEqual([]);
});
