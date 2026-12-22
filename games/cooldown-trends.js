// Calendar arithmetic uses KST midnight. Prices and returns stay in copper.
export const kstDay = at => Math.floor((Date.parse(at) + 9 * 3600000) / 86400000);
export const dayLabel = day => new Date(day * 86400000).toISOString().slice(0, 10);
const mean = values => values.reduce((a,b) => a+b, 0) / values.length;
function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length ? (sorted[mid] + sorted[(sorted.length-1) >> 1]) / 2 : null;
}

// Keep completed days even when the rolling raw history drops their first observations.
export function aggregateDays(history, saved = []) {
  const archive = new Map(saved.map(d => [d.houseId + ':' + d.day, d]));
  const batches = new Map();
  for (const point of history) {
    const key = point.houseId + ':' + kstDay(point.observedAt);
    if (!batches.has(key)) batches.set(key, new Map());
    batches.get(key).set(Date.parse(point.observedAt), point);
  }
  for (const [key, batch] of batches) {
    const samples = [...batch.keys()].sort((a,b) => a-b).map(t => batch.get(t));
    const last = samples.at(-1);
    const prior = archive.get(key);
    if (prior && (prior.count > samples.length || prior.observedAt > last.observedAt)) continue;
    const items = new Map();
    for (const sample of samples) for (const row of sample.rows) {
      if (!items.has(row.id)) items.set(row.id, []);
      items.get(row.id).push(row);
    }
    const rows = Array.from(items, ([id, entries]) => {
      const prices = entries.map(r => r.sale).filter(Number.isFinite);
      const result = {id, low: prices.length ? Math.min(...prices) : null,
        high: prices.length ? Math.max(...prices) : null, last: entries.at(-1).sale};
      for (const field of ['sale','cost','profit','daily','listed','fee']) {
        result[field] = median(entries.map(r => r[field]));
      }
      return result;
    });
    archive.set(key, {day:kstDay(last.observedAt), houseId:last.houseId,
      observedAt:last.observedAt, count:samples.length, rows});
  }
  return [...archive.values()].sort((a,b) => a.day-b.day);
}

export function timeline(market) {
  const data = market.cooldown;
  const days = data.days ?? aggregateDays(data.history);
  const series = new Map(data.rows.map(row => [row.id, new Map()]));
  for (const day of days) {
    if (day.houseId !== market.houseId) continue;
    for (const row of day.rows) series.get(row.id)?.set(day.day, row);
  }
  return series;
}

function windowValues(points, end, field, length) {
  return Array.from({length}, (_, i) => points.get(end-i)?.[field]).filter(Number.isFinite);
}
export function average(points, end, field, length) {
  const values = windowValues(points, end, field, length);
  return values.length === length ? mean(values) : null;
}

export const change = (value, base) => value != null && base > 0 ? (value/base-1)*100 : null;
export const percent = value => value == null ? '—' : (value > 0 ? '+' : '') + value.toFixed(1) + '%';

export function analyze(series, row, end) {
  const points = series.get(row.id);
  const week = points.get(end-7);
  const prices = windowValues(points,end,'sale',7);
  const short = average(points,end,'sale',7);
  const long = average(points,end,'sale',30);
  const volatility = short ? Math.sqrt(mean(prices.map(p => (p/short-1)**2))) * 100 : null;
  const rank = day => {
    const values = [...series.values()].map(s => s.get(day)?.daily);
    const own = points.get(day)?.daily;
    return values.every(Number.isFinite) ? 1 + values.filter(v => v > own).length : null;
  };
  const delta = row.profit != null && week?.profit != null ? row.profit-week.profit : null;
  const status = row.profit < 0 ? '적자 구간' : delta == null ? '데이터 부족' :
    delta > 0 ? '수익성 개선' : delta < 0 ? '수익성 악화' : '수익성 유지';
  const inventory = week && row.listed > week.listed && row.sale != null && week.sale != null && row.sale <= week.sale;
  const advice = row.profit == null ? '원가와 판매가 확인 후 판단하세요.' :
    row.profit <= 0 ? '신규 제작 보류를 권합니다.' :
    inventory || delta < 0 ? '제작량을 줄이고 재고를 먼저 확인하세요.' : '판매 속도를 확인하며 소량 제작을 고려하세요.';
  const notes = [
    week ? '7일 전 대비 판매가 ' + percent(change(row.sale,week.sale)) +
      ', 원가 ' + percent(change(row.cost,week.cost)) + (delta == null ? '' : ', 순이익 ' +
      (delta>0?'+':'') + (delta/10000).toLocaleString('ko-KR',{maximumFractionDigits:5}) + '골드') + '.' : '7일 전 비교 자료를 수집 중입니다.',
    long ? '7일 평균은 30일 평균 대비 ' + percent(change(short,long)) + '.' : '',
    volatility != null ? '7일 변동성 ' + volatility.toFixed(1) + '%.' : '',
    rank(end-7) && rank(end) ? '하루 수익 순위 ' + rank(end-7) + '위 → ' + rank(end) + '위.' : '',
    inventory ? '등록량 증가와 가격 정체·하락으로 재고 누적 위험이 있습니다.' : '', advice
  ];
  // A scenario band, never appended to observed series.
  const previous = average(points,end-7,'sale',7);
  let forecast = null;
  if (long && previous) {
    const center = (short + long)/2 + (short-previous)/2;
    const spread = Math.max(...prices.map(p => Math.abs(p-short)));
    forecast = [Math.max(0,center-spread), Math.max(0,center+spread)];
  }
  return {status, comment:notes.filter(Boolean).join(' '), forecast};
}
