import { appRoot } from '../ota/location.js';
import { dayInKorea, readHouse, shiftDay, uniqueNotices, weekOf } from './data.js';

const section = document.querySelector('.house-panel');
const list = section.querySelector('[data-notices]');
const status = section.querySelector('[data-status]');
const dateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul' });
const labels = { applyhome: '청약홈 분양', random: '청약홈 무순위', lh: 'LH', molit: '국토교통부 실거래가' };
const formatTime = value => value && Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : '미확인';
const won = value => value == null ? '미확인' : new Intl.NumberFormat('ko-KR').format(value) + '원';

let feed;
let loading = false;
let view = '0';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function card(notice, today) {
  const details = element('details', '', 'house-card menu-disclosure');
  const summary = element('summary');
  const date = notice.start ? `${notice.start} ~ ${notice.end}` : '접수 일정 미확인';
  const days = notice.end ? (Date.parse(notice.end) - Date.parse(today)) / 864e5 : null;
  const deadline = notice.canceled ? '취소' : days === null ? '일정 확인 필요' :
    days < 0 ? '접수 종료' : days === 0 ? '오늘 마감' : 'D-' + days;
  const urgency = notice.canceled ? 'house-canceled' :
    days !== null && days >= 0 && days <= 3 ? 'house-soon' : '';
  summary.append(element('strong', notice.name), element('span', `${notice.area || '서울'} · ${notice.kind}`, 'muted'),
    element('span', date, 'muted'), element('span', deadline, urgency ? 'house-label ' + urgency : 'muted'));
  if (notice.firstSeen && dayInKorea(new Date(notice.firstSeen)) >= shiftDay(today, -6)) {
    summary.append(element('span', '신규 수집', 'house-new'));
  }
  const prices = notice.units.map(unit => unit.price).filter(value => value > 0);
  const min = prices.length ? Math.min(...prices) : null;
  const max = prices.length ? Math.max(...prices) : null;
  summary.append(element('span', '분양가 ' + (min !== max ? `${won(min)} ~ ${won(max)}` : won(min)), min === null ? 'muted' : 'house-price'));
  details.append(summary);
  const body = element('div', '', 'house-card-body');
  for (const unit of notice.units) {
    body.append(element('p', `${unit.area == null ? unit.model : unit.area + '㎡'} · ${won(unit.price)} · 공급 ${unit.supply ?? '미확인'}${unit.supply == null ? '' : '세대'}`));
  }
  if (notice.winner) body.append(element('p', '당첨자 발표 ' + notice.winner));
  if (notice.moveIn) body.append(element('p', '입주 예정 ' + notice.moveIn.slice(0, 4) + '.' + notice.moveIn.slice(4)));
  const fallback = notice.source === 'lh' ? 'https://apply.lh.or.kr/' : 'https://www.applyhome.co.kr/';
  const link = element('a', notice.url ? '공식 모집공고' : '공식 공고 사이트', 'link');
  link.href = typeof notice.url === 'string' && /^https:\/\/(?:[\w-]+\.)*(?:lh\.or\.kr|applyhome\.co\.kr)\//.test(notice.url)
    ? notice.url : fallback;
  body.append(link);
  details.append(body);
  return details;
}

function render() {
  if (!feed) return;
  const today = dayInKorea();
  const week = weekOf(today, view === 'open' ? 0 : Number(view));
  const rental = section.querySelector('[data-rental]').checked;
  const archived = section.querySelector('[data-archived]').checked;
  const notices = uniqueNotices(feed.notices);
  const candidates = notices.filter(row => row.rental === rental && (view === 'open'
    ? row.start && row.start <= today && today <= row.end && !row.canceled
    : row.start && row.start <= week.end && row.end >= week.start));
  const rows = (archived && view !== 'open' ? [...candidates, ...notices.filter(row =>
    row.rental === rental && ((!row.start && !row.end) || ((row.canceled || row.end < today) &&
      !candidates.includes(row))))] : candidates.filter(row => !row.canceled && row.end >= today))
    .sort((a, b) => (a.end || '9999').localeCompare(b.end || '9999') || a.name.localeCompare(b.name, 'ko'));
  section.querySelector('[data-range]').textContent = view === 'open' ? '현재 접수 중' : `${week.start} ~ ${week.end}`;
  const collected = ['applyhome', 'random', 'lh'].some(key => feed.sources[key].lastSuccess);
  section.querySelector('[data-total]').textContent = collected ? candidates.filter(row => !row.canceled).length + '건' : '—';
  section.querySelector('[data-new]').textContent = collected ? candidates.filter(row => row.firstSeen &&
    dayInKorea(new Date(row.firstSeen)) >= week.start && dayInKorea(new Date(row.firstSeen)) <= week.end).length + '건' : '—';
  const closingSoon = candidates.filter(row => !row.canceled && row.end >= today && row.end <= shiftDay(today, 3)).length;
  const deadlineMetric = section.querySelector('[data-soon]');
  deadlineMetric.textContent = collected ? closingSoon + '건' : '—';
  deadlineMetric.parentElement.classList.toggle('has-deadline', collected && closingSoon > 0);
  list.replaceChildren(...rows.map(row => card(row, today)));
  if (!rows.length) list.append(element('p', '표시할 공고가 없습니다.', 'muted'));
  section.querySelector('[data-sources]').replaceChildren(...Object.entries(labels).map(([key, label]) => {
    const entry = feed.sources[key];
    const stale = entry.lastSuccess && Date.now() - Date.parse(entry.lastSuccess) > (key === 'molit' ? 36 : 12) * 3600000;
    const state = entry.status === 'failed' ? '수집 실패' : entry.status === 'ready' ? '수집 응답 정상' : '연결 확인 전';
    return element('li', `${label} · ${state}${stale ? ' · 갱신 지연' : ''} · 마지막 정상 ${formatTime(entry.lastSuccess)}`);
  }));
}

async function refresh() {
  if (loading) return;
  loading = true;
  status.classList.remove('house-warning');
  status.textContent = '배포된 청약 데이터를 불러오는 중입니다.';
  try {
    const response = await fetch(new URL('house/house.json', appRoot(import.meta.url)), { cache: 'no-cache' });
    if (!response.ok) throw new Error('HOUSE feed unavailable');
    feed = readHouse(await response.json());
    render();
    status.textContent = '마지막 수집 시도 ' + formatTime(feed.updatedAt);
    if (Object.values(feed.sources).some(entry => entry.status === 'failed')) {
      status.classList.add('house-warning');
      status.textContent += ' · 일부 수집 실패. 마지막 정상 데이터를 표시합니다.';
    }
  } catch {
    status.classList.add('house-warning');
    status.textContent = '배포 데이터를 불러오지 못했습니다.';
  } finally {
    loading = false;
  }
}

section.addEventListener('toggle', () => { if (section.open && !feed) refresh(); });
section.querySelector('[data-refresh]').addEventListener('click', refresh);
section.querySelector('[data-views]').addEventListener('click', event => {
  const button = event.target.closest('button[data-view]');
  if (!button) return;
  view = button.dataset.view;
  for (const control of section.querySelectorAll('[data-view]')) {
    control.setAttribute('aria-pressed', String(control === button));
  }
  render();
});
section.querySelectorAll('input').forEach(input => input.addEventListener('change', render));
if (section.open) refresh();
