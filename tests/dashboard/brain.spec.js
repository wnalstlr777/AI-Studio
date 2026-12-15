import { expect, test } from '@playwright/test';
import { defaults } from '../../brain/engine.js';
import { randomBytes } from 'node:crypto';

test('private opinions, settings, news, feedback, history and lock',async({page},info)=>{
  const token=randomBytes(32).toString('hex');
  const state={settings:structuredClone(defaults),states:{},history:{},connected:true,
    memories:{시장:4,판단:2},usage:{input:800,output:500,calls:2,daily:120,monthly:400},success:2,failures:0};
  for (const c of ['HOUSE','GAME']) {
    state.states[c]={status:'중요 정보 발견'};
    state.history[c]=[{analysis_id:c,important:true,recommendation:'정보 부족',summary:'공식 자료 확인',
      opinion:'현재 자료만으로는 판단을 보류합니다.',reasoning:['신규 자료'],risk_factors:['변동성'],
      missing_information:['추가 자료'],changes:'최초 분석',confidence_level:'낮음',model:'test',items:[],
      token_usage:{input:25,output:60},estimated_cost:0.001,analyzed_at:new Date().toISOString()}];
  }
  const posts=[];
  await page.route('https://brain.test/**',async route=>{
    const req=route.request();
    expect(req.headers().authorization).toBe('Bearer '+token);
    if (req.method()==='POST') posts.push(req.postDataJSON());
    await route.fulfill({json:state,headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.goto('/#brain');
  await page.evaluate(()=>{window.events=[];window.addEventListener('hina:news',e=>window.events.push(e.detail.id));});
  await page.locator('#brain-url').fill('https://brain.test');
  await page.locator('#brain-token').fill(token);
  await page.locator('#brain-connect').click();
  await expect(page.locator('#brain-stats')).toContainText('800');
  expect(await page.evaluate(()=>window.events)).toEqual(['brain-HOUSE','brain-GAME']);
  await page.locator('#brain-settings summary').click();
  await page.locator('#brain-profile [name=age]').fill('32');
  await page.locator('[name=owned]').fill('12360,14342');
  await page.locator('#brain-settings button').click();
  await expect(page.locator('#brain-status')).toContainText('저장 완료');
  expect(posts[0].profile.owned).toEqual([12360,14342]);
  for (const id of ['brain','house','game']) {
    const panel=page.locator('#'+id);
    await panel.evaluate(p=>{p.open=true;});
    if (id!=='brain') {
      await expect(panel.locator('[data-opinion]').first()).toBeVisible();
      await panel.getByText('분석 이력 · 최근 1건').click();
    }
    const target=id==='brain'?panel:panel.locator('.brain-note');
    expect(await target.evaluate(p=>p.scrollWidth<=p.clientWidth+1)).toBeTruthy();
    if (id!=='game') await target.screenshot({path:info.outputPath(id+'.png')});
  }
  await page.locator('#game .brain-note textarea').fill('평가');
  await page.locator('#game .brain-note').getByText('평가 저장').click();
  await expect(page.locator('#game .brain-note')).toContainText('다음 분석');
  await page.locator('#game .brain-note').getByText('AI 재분석').click();
  await expect.poll(()=>posts.length).toBe(3);
  await page.locator('#brain-lock').click();
  await expect(page.locator('[data-opinion]')).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain(token);
});
