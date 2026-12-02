export const sources = ['applyhome', 'random', 'lh', 'molit'];

export function readHouse(value) {
  if (value?.version !== 1 || !Array.isArray(value.notices) || !value.sources ||
      !sources.every(key => ['pending', 'ready', 'failed'].includes(value.sources[key]?.status)) ||
      !value.notices.every(row => typeof row?.id === 'string' && typeof row.name === 'string' &&
        typeof row.start === 'string' && typeof row.end === 'string' && Array.isArray(row.units))) {
    throw new Error('Invalid HOUSE feed');
  }
  return value;
}

export function dayInKorea(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(date);
}

export function shiftDay(day, delta) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function weekOf(day, offset = 0) {
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  const start = shiftDay(day, -(weekday + 6) % 7 + offset * 7);
  return { start, end: shiftDay(start, 6) };
}

// Match cross-agency notices only when Seoul listings share both the name and
// application window. Prefer the ApplyHome record, which can have unit prices.
export function uniqueNotices(notices) {
  const applyNames = new Set(notices.filter(row => row.source !== 'lh' && row.start && row.end).map(noticeKey));
  return notices.filter(row => row.source !== 'lh' || !row.start || !row.end || !applyNames.has(noticeKey(row)));
}

function noticeKey(row) {
  return [row.name.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase(),
    row.rental, row.start, row.end].join(':');
}
