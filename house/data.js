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

export function decision(row,today,record={},prefs={}) {
  const days=row.end?(Date.parse(row.end)-Date.parse(today))/864e5:null;
  const closed=row.canceled||days<0;
  const open=!!row.start&&row.start<=today&&days!=null&&!closed;
  const verified=record.version===(row.updatedAt||row.end);
  const checks=verified?record.checks||[]:[];
  const unmet=checks.includes('no');
  const eligible=checks.length===5&&checks.every(v=>v==='yes');
  const actionable=open&&!record.applied&&!unmet;
  const soon=actionable&&days<=3;
  const prices=row.units.map(u=>u.price).filter(n=>Number.isFinite(n)&&n>0);
  const price=prices.length?Math.min(...prices):null;
  const equity=price&&Number.isFinite(prefs.loan)?Math.max(0,price-prefs.loan):null;
  const match=!!(prefs.area&&row.area?.includes(prefs.area));
  const affordable=equity!=null&&Number.isFinite(prefs.cash)?prefs.cash>=equity:null;
  const rank=closed?6:record.applied?4:unmet?5:soon?0:actionable?1:2;
  const score=Number(match)+Number(eligible)*2+Number(affordable)+(verified&&record.access==='yes'?1:0);
  return {days,closed,open,checks,eligible,unmet,actionable,soon,price,equity,match,affordable,rank,score};
}
