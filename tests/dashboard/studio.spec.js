import {test,expect} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {fixture} from '../../brain/fixture.js';
import {service} from '../../brain/server.js';

test('HINA office uses real private HTTP service and locks on disconnect',async({page,baseURL},info)=>{
  const {studio,db}=fixture();
  const token=randomBytes(32).toString('hex');
  const srv=service(db,{studio,token,origin:baseURL}).listen(0,'127.0.0.1');
  await once(srv,'listening');
  try {
    await page.clock.setFixedTime(db.clock());
    await page.goto('/');
    await expect(page.locator('#studio-team article')).toHaveCount(6);
    await expect(page.locator('#studio-team .stamp').first()).toHaveText('미연결');
    await expect(page.locator('#game')).not.toHaveAttribute('open','');
    await page.locator('#studio a[href="#brain"]').click();
    await page.locator('#brain-url').fill('http://127.0.0.1:'+srv.address().port);
    await page.locator('#brain-token').fill(token);
    await page.locator('#brain-connect').click();
    await expect(page.locator('#studio .critical')).toHaveCount(2);
    await expect(page.locator('#studio-team')).toContainText('청약 1건');
    await expect(page.locator('#studio-team')).toContainText('승인 대기');
    await page.locator('#studio').scrollIntoViewIfNeeded();
    const sizes=await page.locator('#studio-team article').evaluateAll(nodes=>nodes.map(n=>[n.clientWidth,n.scrollWidth]));
    expect(sizes.every(([w,s])=>w>=s-1&&w===sizes[0][0])).toBeTruthy();
    await page.locator('#studio').screenshot({path:info.outputPath('office.png')});
    await page.locator('[data-key=pending] > summary').click();
    await page.getByRole('button',{name:'거절',exact:true}).click();
    await expect(page.locator('[data-key=pending] > summary')).toContainText('0건');
    await page.locator('#brain-lock').click();
    await expect(page.locator('#studio .critical')).toHaveCount(0);
    await expect(page.locator('#studio-memory')).toBeEmpty();
    await expect(page.locator('#studio')).not.toContainText('배포 검사');
  } finally {srv.close();db.db.close();}
});
