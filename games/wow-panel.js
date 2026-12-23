import {badge} from './priority.js';
import {ko} from './wow-ko.js';
import {icon,describe} from './item-detail.js';
import { characterMarket } from './character-panel.js';
import { renderTrends } from './cooldown-chart.js';
import { profitPanel } from './profit-panel.js';
import { appRoot } from '../ota/location.js';
import { cooldownWinners, farmItems, readMarket } from './market-data.js';

const status = document.getElementById('wow-market-status');
const date = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short',
});

function gold(copper) {
  if (copper === null || copper === undefined) return '확인 불가';
  if (copper < 0) return '−' + gold(-copper);
  const units = [[10000, '골드'], [100, '실버'], [1, '코퍼']];
  return units.map(([factor, label]) => {
    const value = Math.floor(copper / factor);
    copper %= factor;
    return value ? value.toLocaleString('ko-KR') + ' ' + label : '';
  }).filter(Boolean).join(' ') || '0 코퍼';
}

function renderPicks(id, choices, empty) {
  const target = document.getElementById(id);
  if (!choices.length) {
    target.textContent = empty;
    return;
  }
  const list = document.createElement('ol');
  for (const [rank, [name, description]] of choices.slice(0, 3).entries()) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    const details = document.createElement('small');
    title.textContent = `${rank + 1}위 · ${name}`;
    for (const [index, part] of description.split(' · ').entries()) {
      if (index) details.append(' · ');
      const span = document.createElement('span');
      span.textContent = part;
      if (part.startsWith('현재 판매가')) span.style.color = 'var(--market-price, #FFD166)';
      if (part.startsWith('예상 차익')) span.style.color = part.includes('−') ? 'var(--market-loss, #FF7777)' : 'var(--market-gain, #65D98B)';
      details.append(span);
    }
    item.append(title, details);
    list.append(item);
  }
  target.replaceChildren(list);
}

const cooldownStatus = document.getElementById('wow-cooldown-status');

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function moneyTone(value) {
  return value === null ? 'muted' : value > 0 ? 'wow-gain' : value < 0 ? 'wow-loss' : 'wow-cost';
}

function showCooldowns(market, previous) {
  const data = market.cooldown;
  if (!data) {
    cooldownStatus.textContent = '쿨타임 제작 시세를 아직 수집하지 못했어요.';
    return;
  }
  renderTrends(market);
  const winners = cooldownWinners(data.rows);
  const best = data.rows.find(row => winners.get(row.group) === row);
  const note=document.querySelector('#wow-cooldowns > summary .summary-note');
  note.textContent='제작비 · 예상 순이익 · 하루 환산';
  if(previous || data.delayed) note.append(' ',badge('이전 시세 · 갱신 확인','action',1));
  else if(best) note.append(' ',badge(best.name+' · 하루 예상 '+gold(best.daily),'good'));
  cooldownStatus.textContent = (previous || data.delayed ? '갱신 지연 · 마지막 정상 시세 · ' : '') +
    `${date.format(new Date(market.observedAt))} KST · 한국 호드 #${market.houseId} · 수수료 ${data.feeBps / 100}%` +
    (best ? ` · 히나 추천 ${best.name}, 하루 약 ${gold(best.daily)}` : ' · 양의 하루 환산 수익을 확인한 제작이 없어요.');
  const result = document.getElementById('wow-cooldown-results');
  const labels = ['아이템', '현재 판매가', '제작비', '예상 순이익', '하루 환산'];
  result.replaceChildren(node('div', '', 'wow-cooldown-header'));
  result.firstChild.append(...labels.map(label => node('span', label)));
  for (const row of data.rows) {
    const item = node('details', '', 'wow-cooldown-item');
    const summary = node('summary', '', 'wow-cooldown-row');
    const title = node('span', '', 'wow-cooldown-name');
    title.append(icon(row.mediaUrl,row.name[0]));
    describe(summary,[row.name,'#'+row.id,'원가 '+gold(row.cost)+' · 수수료 '+gold(row.fee),
      ...row.materials.map(m=>ko(m.name)+' × '+m.quantity),'하루 예상 '+gold(row.daily)]);
    const name = node('span', row.name);
    if (winners.get(row.group) === row) name.append(node('small',
      row.group === 'transmute-310' ? '공유 쿨타임 추천' : '제작 추천', 'wow-gain'));
    title.append(name);
    summary.append(title);
    for (const [index, value, tone] of [[1, row.sale, 'wow-price'], [2, row.cost, 'wow-cost'],
      [3, row.profit, moneyTone(row.profit)], [4, row.daily, moneyTone(row.daily)]]) {
      const cell = node('span', '', 'wow-cooldown-value ' + (value === null ? 'muted' : tone));
      cell.append(node('span', labels[index], 'wow-cooldown-mobile-label'), node('strong', gold(value)));
      summary.append(cell);
    }
    const detail = node('div', '', 'wow-cooldown-detail');
    detail.append(node('p', `${row.skill} ${row.rank} · ${row.hours}시간 · 1회 ${row.quantity}개` +
      (row.group === 'transmute-310' ? ' · 연금술 공유 쿨타임' : '') +
      (row.id === 15409 ? ' · 소금 정제기 필요' : '')));
    detail.append(node('p', `제작비 ${gold(row.cost)} · 수수료 ${gold(row.fee)} · 30일 환산 ${gold(row.monthly)}`));
    detail.append(node('p', `등록 수량 ${row.listed.toLocaleString('ko-KR')}개 · 체결 거래량 미제공`, 'muted'));
    const ingredients = node('ul', '', 'wow-cooldown-ingredients');
    for (const material of row.materials) {
      ingredients.append(node('li', `${ko(material.name)} ×${material.quantity} · 최저 개당 ${gold(material.unitPrice)} · 필요 수량 매입 ${gold(material.total)}`));
    }
    detail.append(ingredients);
    const history = node('ul', '', 'wow-cooldown-history');
    const cutoff = Date.parse(market.observedAt) - 7 * 86400000;
    for (const point of data.history.filter(point => point.houseId === market.houseId &&
        Date.parse(point.observedAt) > cutoff).reverse()) {
      const past = point.rows.find(entry => entry.id === row.id);
      if (past) history.append(node('li',
        `${date.format(new Date(point.observedAt))} · 판매가 ${gold(past.sale)} · 순이익 ${gold(past.profit)}`));
    }
    const trend = node('details', '', 'menu-disclosure');
    trend.append(node('summary', '최근 7일 등록가·예상 순이익'),
      history.children.length ? history : node('p', '기록이 아직 없어요.', 'muted'));
    detail.append(trend);
    item.append(summary, detail);
    result.append(item);
  }
  result.append(node('p', '판매가는 최저 개당 등록가입니다. 재료비는 필요한 수량을 최저가부터 매입하는 기준이며, 실제 판매 수익·재등록 비용·전문기술 육성 비용과 차이가 있을 수 있습니다.', 'muted'));
}

const updateProfit = profitPanel(gold,showMarket);
let lastCooldownStatus, lastObservedAt;
let loading = false;
async function showMarket() {
  if (loading) return;
  loading = true;
  try {
    const response = await fetch(new URL('games/wow-daily.json', appRoot(import.meta.url)), {
      credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Market unavailable');
    const market = readMarket(await response.json());
    if (lastCooldownStatus && (!market.cooldown || market.observedAt < lastObservedAt)) {
      throw new Error('Incomplete or older market update');
    }
    characterMarket(market,response.headers.get('X-Hina-Offline') === '1');
    updateProfit(market,response.headers.get('X-Hina-Offline') === '1');
    if (market.status === 'unconnected') {
      if (cooldownStatus) cooldownStatus.textContent = '한국 호드 시세 미연결 · 쿨타임 수익 확인 불가';
      status.textContent = '한국 호드 시세 미연결 · 오늘의 추천을 계산할 수 없어요.';
      return;
    }
    const stale = Date.now() - Date.parse(market.observedAt) > 36 * 60 * 60 * 1000;
    const offline = response.headers.get('X-Hina-Offline') === '1';
    if (cooldownStatus) {
      showCooldowns(market, offline || stale);
      if (market.cooldown) {
        lastCooldownStatus = cooldownStatus.textContent;
        lastObservedAt = market.observedAt;
      }
    }
    const selection = market.comparedHouses
      ? ` · ${market.comparedHouses}곳 중 최다 · 매물 ${market.listingCount.toLocaleString('ko-KR')}건` : '';
    status.textContent = `한국 호드 #${market.houseId}${selection} · 관측 ${date.format(new Date(market.observedAt))} KST` +
      (offline || stale ? ' · 이전 시세 · 구매 전 게임에서 재확인' : '');
    renderPicks('wow-farm', (market.farm ?? []).map(item => [
      ko(farmItems[item.id]) + ' 모아 팔기', `개당 수령액 약 ${gold(item.net)} · 현재 최저 등록가 기준`,
    ]), '시세가 확인된 파밍 재료가 없습니다.');
    renderPicks('wow-craft', (market.craft ?? []).map(item => [
      item.name, `1회 ${item.quantity}개 · 현재 판매가 ${gold(item.sale ?? Math.ceil(item.receipt / 0.95))} · 재료비 ${gold(item.cost)} · 예상 차익 +${gold(item.profit)}` +
        (item.materials?.length ? ' · 재료 ' + item.materials.map(material => `${ko(material.name)} ×${material.quantity}`).join(', ') : '') +
        (item.cooldown ? ' · 변환 재사용 대기 확인' : ''),
    ]), market.recipesChecked
      ? '확인한 제작법에서 차익 후보가 없습니다.' : '현재 제작법을 검증할 수 없습니다.');
    renderPicks('wow-market-results', market.picks.map(item => [
      item.name + ' 사서 되팔기',
      `개당 매입 ${gold(item.buy)} · 현재 판매가 ${gold(item.reference)} · 예상 차익 +${gold(item.estimatedProfit)} · 최저가 ${item.quantity}개`,
    ]), '재판매 기준을 충족한 매물이 없습니다.');
  } catch {
    characterMarket(null,true);
    updateProfit(null,true);
    const note=document.querySelector('#wow-cooldowns > summary .summary-note');
    if(note) note.replaceChildren(badge('시세 갱신 실패','risk',0));
    status.textContent = '경매장 시세를 불러오지 못했어요.';
    if (cooldownStatus) cooldownStatus.textContent = lastCooldownStatus
      ? '갱신 실패 · ' + lastCooldownStatus : '쿨타임 제작 시세를 불러오지 못했어요.';
  } finally { loading=false; }
}
showMarket();
