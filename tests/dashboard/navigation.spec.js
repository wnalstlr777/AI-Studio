import { expect, test } from '@playwright/test';

test('new visitors can find the key feature in GAME and use its disclosure', async ({ page }) => {
  await page.goto('/');
  const game = page.locator('#game');
  const cooldown = page.locator('#wow-cooldowns');
  await expect(game).not.toHaveAttribute('open', '');
  await expect(cooldown).not.toHaveAttribute('open', '');
  await page.getByRole('link', { name: 'GAME', exact: true }).click();
  await expect(game).toHaveAttribute('open', '');
  const summary = cooldown.locator(':scope > summary');
  await expect(summary.getByText('펼치기')).toBeVisible();
  const box = await summary.boundingBox();
  const routes = await page.locator('#wow-routes').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.y + box.height).toBeLessThan(routes.y);
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(summary.getByText('접기')).toBeVisible();
  await expect(page.locator('#wow-cooldown-status')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(cooldown).not.toHaveAttribute('open', '');
});

test('direct links reveal both disclosures and navigation fits the viewport', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: '스튜디오 메뉴' })
    .getByRole('link', { name: '쿨타임 제작 수익', exact: true }).click();
  await expect(page).toHaveURL(/#wow-cooldowns$/);
  await expect(page.locator('#wow-cooldowns')).toHaveAttribute('open', '');
  await page.reload();
  for (const selector of ['#game', '#wow-cooldowns']) {
    await expect(page.locator(selector)).toHaveAttribute('open', '');
  }
  const nav = page.getByRole('navigation', { name: '스튜디오 메뉴' });
  await expect(nav.getByRole('link', { name: '쿨타임 제작 수익' })).toHaveAttribute('aria-current', 'location');
  for (const link of await nav.getByRole('link').all()) {
    const fragment = await link.getAttribute('href');
    const box = await link.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator(fragment)).toHaveCount(1);
  }
  for (const [name, selector] of [['HOUSE', '#house'], ['업데이트', '#hina-ota']]) {
    await nav.getByRole('link', { name, exact: true }).click();
    await expect(page.locator(selector)).toHaveAttribute('open', '');
    await expect(page.locator(selector + ' > summary').getByText('접기')).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
});

test('dashboard cards open their destination and respect reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const card = page.getByRole('link', { name: '서울 청약 이번 주 접수 일정' });
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS('transition-duration', '0s');
  await card.click();
  await expect(page.locator('#house')).toHaveAttribute('open', '');
  await page.locator('.hero-card--game').click();
  await expect(page.locator('#game')).toHaveAttribute('open', '');
  await expect(page.locator('#wow-cooldowns')).toHaveAttribute('open', '');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
});

test('QA department and common rules expose the data judgment standard', async ({ page }) => {
  await page.goto('/');
  await page.locator('#departments').getByRole('button', {name: /QA\/최적화팀/}).click();
  await expect(page.locator('#department-duties')).toContainText('고유 ID·다국어 정규화');
  await expect(page.locator('#department-duties')).toContainText('부분 응답·누락·충돌');
  await expect(page.locator('#department-duties')).toContainText('기능 오류와 UX 개선 사항 분리');
  const item = page.locator('#agent-office .item').filter({hasText:'데이터 식별·판정 QA'});
  await expect(item).toBeVisible();
  await expect(item.getByRole('link')).toHaveAttribute('href', 'https://github.com/wnalstlr777/AI-Studio/blob/main/rules/data-judgment.md');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
});
