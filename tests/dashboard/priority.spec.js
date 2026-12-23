import {test,expect} from '@playwright/test';
import {dayInKorea,shiftDay} from '../../house/data.js';

test('HOUSE prioritizes deadlines, keeps eligibility unknown, persists local user actions',async({page},info)=>{
  const now=new Date().toISOString(), today=dayInKorea();
  const notice={id:'test1',name:'서울 한강',source:'applyhome',area:'서울 마포구',kind:'분양',
    rental:false,start:shiftDay(today,-1),end:today,winner:shiftDay(today,5),firstSeen:now,updatedAt:now,
    units:[{area:84,price:700000000}]};
  const sources=Object.fromEntries(['applyhome','random','lh','molit'].map(k=>[k,{status:'ready',lastSuccess:now}]));
  sources.molit={...sources.molit,month:today.slice(0,7),districtPrices:{마포구:{medianWonPerM2:9000000,count:30}}};
  const feed={version:1,updatedAt:now,sources,notices:[{...notice,id:'test2',name:'서울 동쪽',end:shiftDay(today,2)},notice]};
  await page.route('**/house/house.json',r=>r.fulfill({json:feed}));
  await page.goto('/#house');
  const card=page.locator('[data-notice=test1]');
  await expect(card).toHaveAttribute('data-priority','0');
  await expect(card.locator('summary')).toContainText('자격 확인 필요');
  await expect(card.locator('summary')).toContainText('오늘 마감');
  await card.locator('summary').click();
  await expect(card).toContainText('구 대비');
  expect(await card.evaluate(c=>c.scrollWidth<=c.clientWidth+1)).toBe(true);
  await card.screenshot({path:info.outputPath('house.png')});
  await card.getByLabel('내 신청일').fill(today);
  await card.getByText('내 확인 기록 저장').click();
  await page.reload();
  await expect(card.locator('summary')).toContainText('신청 완료');
  await expect(card).toHaveAttribute('data-priority','2');
  await expect(page.locator('[data-notice]').first()).toHaveAttribute('data-notice','test2');
  await page.locator('button[data-view=mine]').click();
  await expect(page.locator('[data-notice]')).toHaveCount(1);
});
