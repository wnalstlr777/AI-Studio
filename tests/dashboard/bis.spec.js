import {test,expect} from '@playwright/test';
import {gearPrices} from '../../games/gear-market.js';
import {gear} from '../../games/forever-bis.js';
import {priceCooldowns} from '../../scripts/refresh-wow-market.mjs';

test('Forever protection, upgrade targets, trade chart and re-evaluation',async({page},info)=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const at=new Date().toISOString();
  const p={name:'잠만 요',job:'성기사',level:60,faction:'HORDE',at,groups:[],professions:[],
    stats:{defense:422,melee_hit:6.5},equipment:Object.entries({
      HEAD:10749,NECK:275736,SHOULDER:16729,CHEST:14624,WAIST:14620,LEGS:12935,FEET:14621,
      WRIST:226985,HANDS:18383,FINGER_1:11669,TRINKET_1:11810,TRINKET_2:272440,BACK:18734,
      MAIN_HAND:18048,OFF_HAND:12602,RANGED:23201
    }).map(([slot,item])=>({slot,item,name:gear[item].name,enchants:[]}))};
  const rows=priceCooldowns(new Map(),500);
  const market={game:'wow-forever',status:'ready',schemaVersion:1,region:'kr',faction:'horde',houseId:113,
    observedAt:at,feeBps:500,picks:[],cooldown:{model:1,feeBps:500,history:[],rows}};
  const prices=gearPrices({...market,enchant:{quotes:{22383:[125000,1]},books:{},intermediates:{}}});
  await page.route('**/games/wow-daily.json',r=>r.fulfill({json:market}));
  await page.route('**/games/wow-profile.json',r=>r.fulfill({json:{name:p.name,days:[p]}}));
  await page.route('**/games/wow-bis.json',r=>r.fulfill({json:{prices,items:{22383:{name:'현자의 검'}}}}));
  await page.goto('/#wow-characters');
  const box=page.locator('#roster');
  await expect(box.locator('.bis')).toHaveCount(0);
  await box.getByText('BiS 장비와 파밍 가이드',{exact:true}).click();
  const guide=box.locator('.bis');
  await expect(guide.locator('progress')).toHaveAttribute('value','0');
  await expect(guide).toContainText('하이잘 정상');
  await expect(guide).toContainText('1.50%p');
  await guide.getByText('경매장과 직접 제작 비교',{exact:true}).click();
  await guide.getByLabel('거래 장비').selectOption('22383');
  await expect(guide.locator('canvas:not(.wow-emblem canvas)')).toBeVisible();
  await expect(guide).toContainText('12.5골드');
  const head=guide.locator('details[data-slot=HEAD]');
  await head.locator(':scope > summary').click();
  await head.locator('summary[data-item-id="278315"]').filter({hasText:/^최종 BiS/}).click();
  await expect(head.locator('details[open]')).toHaveCount(1);
  await guide.locator('summary').filter({hasText:/^허리 ·/}).click();
  const target=guide.locator('summary[data-item-id="278240"]').first();
  await expect(target).toHaveAttribute('data-quality','EPIC');
  await expect(target).toContainText('뿌리매듭 허리띠');
  await expect(target).toContainText('영웅');
  await target.click();
  await page.keyboard.press('Escape');
  await expect(guide.locator('details[open] > details[open]').getByText(/상실 3세트/)).toBeVisible();
  expect(await guide.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBeTruthy();
  await guide.screenshot({path:info.outputPath('bis.png')});
  p.equipment.find(i=>i.slot==='WAIST').item=278240;
  await box.getByText('공개 기록 새로고침',{exact:true}).click();
  await expect(guide.locator('progress')).toHaveAttribute('value','1');
  await expect(guide.locator('.bis-grid')).not.toContainText('뿌리매듭 허리띠');
  expect(errors).toEqual([]);
});
