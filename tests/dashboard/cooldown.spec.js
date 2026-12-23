import { expect, test } from '@playwright/test';
import { priceCooldowns } from '../../scripts/refresh-wow-market.mjs';
import { cooldownRecipes } from '../../games/wow-cooldowns.js';
import { aggregateDays } from '../../games/cooldown-trends.js';

function fixture() {
  const history = [];
  const now = Date.now();
  for (let i=40;i>=0;i--) {
    if (i === 2) continue;
    const book = new Map();
    for (const [j,r] of cooldownRecipes.entries()) {
      book.set(r.id,[{price:100000+j*9000-i*1800+Math.round(5000*Math.sin(i)),quantity:8}]);
      for (const [id] of r.materials) book.set(id,[{price:26000+i*200,quantity:10}]);
    }
    history.push({observedAt:new Date(now-i*86400000).toISOString(),houseId:1,feeBps:500,rows:priceCooldowns(book,500)});
  }
  const {observedAt,rows} = history.at(-1);
  return {schemaVersion:1,game:'wow-forever',region:'kr',faction:'horde',houseId:1,
    status:'ready',observedAt,picks:[],feeBps:500,cooldown:{model:1,feeBps:500,rows,
      history:history.slice(-30),days:aggregateDays(history)}};
}

test('cooldown charts, gaps, comparison and shared character slots',async({page},info) => {
  const errors = [];
  page.on('pageerror',err => errors.push(err.message));
  await page.route('**/games/wow-daily.json',route => route.fulfill({json:fixture()}));
  await page.route('https://render.worldofwarcraft.com/**',route => route.abort());
  await page.goto('/');
  await page.locator('#game > summary').click();
  const panel = page.locator('#wow-trends');
  await expect(panel).toBeHidden();
  await page.locator('#wow-cooldowns > summary').click();
  const button = name => panel.getByRole('button',{name,exact:true});
  await expect(button('30일')).toHaveAttribute('aria-pressed','true');
  await button('달빛 옷감').click();
  await expect(panel).toContainText('히나 · 수익성 개선');
  const canvas = panel.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const x = box.x+58+(box.width-70)*27/29, y = box.y+90;
  if (info.project.name === 'mobile') await page.touchscreen.tap(x,y);
  else await page.mouse.move(x,y);
  await expect(panel.locator('output')).toContainText('수집 기록 없음');
  await canvas.press('ArrowRight');
  await expect(panel.locator('output')).toContainText('등록 수량');
  await panel.screenshot({path:info.outputPath('price.png')});
  for (const name of ['7일','14일','90일','전체']) await button(name).click();
  await button('수익 분석').click();
  await expect(panel).toContainText('손익분기점');
  await button('하루 환산 수익').click();
  await expect(panel).toContainText('하루 순이익');
  await button('전체 비교').click();
  await expect(panel.locator('select')).toHaveCount(3);
  const total = panel.locator('.cd-total');
  const before = await total.textContent();
  await button('캐릭터 추가').click();
  await expect(total).not.toHaveText(before);
  await panel.screenshot({path:info.outputPath('comparison.png')});
  for (const select of await panel.locator('fieldset').last().locator('select').all()) await select.selectOption('0');
  await expect(total).toHaveText(before);
  expect(await panel.evaluate(p => p.scrollWidth <= p.clientWidth)).toBeTruthy();
  expect(await panel.locator('button').allTextContents()).not.toEqual(expect.arrayContaining([expect.stringMatching(/\p{Extended_Pictographic}/u)]));
  await page.reload();
  await page.locator('#game > summary').click();
  await page.locator('#wow-cooldowns > summary').click();
  await button('전체 비교').click();
  await expect(panel.locator('fieldset')).toHaveCount(2);
  await expect(total).toHaveText(before);
  expect(errors).toEqual([]);
});

test('scheduled failure retains the most recent chart and time', async ({page}) => {
  const feed = fixture();
  let calls = 0;
  await page.clock.install();
  await page.route('**/games/wow-daily.json',route => route.fulfill(++calls === 1 ? {json:feed} : {status:503}));
  await page.goto('/#wow-cooldowns');
  const status = page.locator('#wow-cooldown-status');
  await expect(status).toContainText('KST');
  const first = await status.textContent();
  await page.clock.fastForward(3601000);
  await expect(status).toContainText('갱신 실패 · '+first);
  await expect(page.locator('#wow-trends canvas')).toBeVisible();
});

test('manual trades stay distinct from estimates and appear on chart',async({page},info)=>{
  await page.route('**/games/wow-daily.json',r=>r.fulfill({json:fixture()}));
  await page.goto('/#wow-cooldowns');
  const panel=page.locator('#wow-trends');
  await panel.getByRole('button',{name:'달빛 옷감',exact:true}).click();
  await expect(panel.locator('.signal').filter({hasText:'최근 등록가'})).toBeVisible();
  await expect(panel.locator('summary').filter({hasText:'내 거래 기록'})).toBeVisible();
  const record=async(kind,price)=>{
    await panel.getByText(/내 거래 기록/).click();
    const form=panel.locator('form');
    await form.locator('select').selectOption({index:kind});
    await form.getByLabel('금액 (골드)').fill(price);
    await form.getByText('거래 저장').click();
  };
  await record(0,'3');
  await record(2,'2');
  await expect(panel).toContainText('누적 실현 -1골드');
  await expect(panel.locator('output')).toContainText('매도');
  await expect(panel.locator('.cd-legend')).toContainText('내 활동');
  await panel.screenshot({path:info.outputPath('events.png')});
  await page.reload();
  await panel.getByRole('button',{name:'달빛 옷감',exact:true}).click();
  await expect(panel).toContainText('누적 실현 -1골드');
});
