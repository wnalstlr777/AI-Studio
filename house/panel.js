import {mark,badge} from '../games/priority.js';
import { appRoot } from '../ota/location.js';
import { decision, dayInKorea, readHouse, shiftDay, uniqueNotices, weekOf } from './data.js';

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

const get=key=>{
  try {return JSON.parse(localStorage.getItem('house:seoul:'+key)||'{}')||{};}
  catch {return {};}
};
const save=(key,value)=>{
  try {localStorage.setItem('house:seoul:'+key,JSON.stringify(value));}
  catch {status.textContent='기기 저장 실패 · 브라우저 저장 설정을 확인하세요.';return;}
  render();
};
const prefsBox=element('details','','menu-disclosure');
prefsBox.append(element('summary','내 지역과 자금 조건 · 이 기기에만 저장'));
const prefsForm=element('form','','signal-row');
for(const [key,title] of [['area','선호 지역'],['cash','가용 자금 (만원)'],['loan','가정 대출액 (만원)']]) {
  const label=element('label',title), field=element('input');
  field.name=key;
  const value=get('prefs')[key];
  if(key==='area') field.value=value||'';
  else {
    field.type='number';field.min=0;field.max=100000000;
    if(Number.isFinite(value)) field.value=value/10000;
  }
  label.append(field);prefsForm.append(label);
}
prefsForm.append(element('button','조건 저장'));
prefsForm.onsubmit=e=>{
  e.preventDefault();
  const data=new FormData(prefsForm);
  const amount=k=>data.get(k)===''?null:Number(data.get(k))*10000;
  save('prefs',{area:data.get('area').trim(),cash:amount('cash'),loan:amount('loan')});
};
prefsBox.append(prefsForm,element('small','최저 분양가에서 가정 대출액을 뺀 금액입니다. 세금·옵션 제외, 대출 승인 여부 별도 확인.'));
list.before(prefsBox);
const criteria=['무주택','가구·1인 가구','소득','자산','거주 지역'];
function planning(notice,today,summary,body,details) {
  const record=get(notice.id), prefs=get('prefs');
  const {closed,open,eligible,unmet,checks,soon,days,actionable,equity,match,affordable}=decision(notice,today,record,prefs);
  const changed=notice.history?.length && notice.updatedAt && dayInKorea(new Date(notice.updatedAt))>=shiftDay(today,-6);
  const urgent=soon&&days===0;
  const cue=element('div','','signal-row');
  if(record.applied && notice.winner===today && !notice.canceled) cue.append(badge('오늘 당첨자 발표','action',1));
  if(closed) cue.append(badge(notice.canceled?'취소':'접수 종료','neutral',4));
  else if(open) cue.append(badge((urgent?'오늘 마감':soon?'마감 임박':'접수 기간')+' · D-'+days,
    actionable?'action':'neutral',urgent?0:actionable?1:4));
  else cue.append(badge(notice.start?'접수 예정':'일정 확인 필요'));
  if(record.applied) cue.append(badge('신청 완료 · '+record.applied,'good',2));
  if(!closed&&!record.applied) cue.append(unmet?badge('미충족 · '+criteria.filter((_,i)=>checks[i]==='no').join(', ')):
    eligible?badge('자가 확인 5항목 충족','good'):badge('자격 확인 필요'));
  if(changed) cue.append(badge('공고 변경 · '+dayInKorea(new Date(notice.updatedAt)),'news',2));
  else if(notice.firstSeen && dayInKorea(new Date(notice.firstSeen))>=shiftDay(today,-6)) cue.append(badge('신규 수집','news',2));
  if(match) cue.append(badge('관심 지역','news'));
  mark(details,actionable?'action':closed||unmet?'neutral':record.applied?'good':'news',
    closed||unmet?4:urgent?0:actionable?1:changed||record.applied?2:3);
  summary.prepend(cue);
  if(equity!=null) summary.append(badge('최소 자기자본 추정 '+won(equity)+
    (affordable===false?' · 부족 '+won(equity-prefs.cash):affordable?' · 예산 내':''),affordable===false?'risk':'neutral'));
  const schedule=element('div','','signal-row');
  if(notice.start) schedule.append(badge('접수 '+notice.start,'neutral',4));
  if(notice.end) schedule.append(badge('마감 '+notice.end,soon?'action':'neutral'));
  if(notice.winner) schedule.append(badge('발표 '+notice.winner,record.applied&&notice.winner===today?'action':'neutral'));
  summary.append(schedule);
  if(notice.contract) summary.append(element('span','계약 '+notice.contract));
  if(open) body.append(element('small','날짜 기준 · 정확한 마감 시각과 자격은 공식 공고에서 확인하세요.'));
  const market=feed.sources.molit;
  const district=Object.keys(market.districtPrices||{}).find(d=>notice.area?.split(/\s+/).includes(d));
  const trades=market.districtPrices?.[district];
  const units=notice.units.filter(u=>u.area>0&&u.price>0);
  if(trades?.medianWonPerM2 && units.length) {
    const ref=trades.medianWonPerM2;
    body.append(element('p',district+' 매매 중앙값 '+won(ref)+'/㎡ · '+market.month+' · '+trades.count+'건'+(market.status==='failed'?' · 갱신 실패':'')));
    for(const u of units) {
      const price=Math.round(u.price/u.area);
      const line=element('div','','unit-compare');
      line.append(element('strong',u.area+'㎡ · 구 대비 '+(price>ref?'+':'')+((price/ref-1)*100).toFixed(1)+'%'));
      const meter=element('meter');meter.max=Math.max(ref,price);meter.value=price;
      meter.setAttribute('aria-label','분양 단가');line.append(element('span','분양 '+won(price)+'/㎡'),meter);
      const base=meter.cloneNode();base.value=ref;base.setAttribute('aria-label','구 실거래 단가');line.append(element('span','구 중앙값 '+won(ref)+'/㎡'),base);
      body.append(line);
    }
  }
  if(changed) {
    const old=notice.history.at(-1).previous;
    if(old) body.append(element('p','변경 전 · '+old.name+' · 접수 '+old.start+' ~ '+old.end+' · 발표 '+(old.winner||'미확인')));
  }
  const form=element('form','','signal-row');
  const fields=[...criteria,'교통·입지 선호'].map((name,i)=>{
    const label=element('label',name), select=element('select');
    select.append(new Option('확인 필요',''),new Option(i===5?'선호':'충족','yes'),new Option(i===5?'비선호':'미충족','no'));
    select.value=(i===5?record.access:checks[i])||'';
    label.append(select);form.append(label);return select;
  });
  const date=element('input'), label=element('label','내 신청일');
  date.type='date';date.min=notice.start||'';date.max=notice.end&&notice.end<today?notice.end:today;date.value=record.applied||'';
  label.append(date);form.append(label,element('button','내 확인 기록 저장'));
  form.onsubmit=e=>{
    e.preventDefault();
    save(notice.id,{version:notice.updatedAt||notice.end,applied:date.value,
      checks:fields.slice(0,5).map(n=>n.value),access:fields[5].value});
  };
  body.append(element('small','직접 확인한 조건만 선택하세요. 특별공급 등 추가 조건은 공고를 확인하세요. 실제 신청은 공식 사이트에서 진행합니다.'),form);
}

function card(notice, today) {
  const details = element('details', '', 'house-card menu-disclosure');
  const summary = element('summary');
  details.dataset.notice=notice.id;
  summary.append(element('strong',notice.name),element('span',(notice.area||'서울')+' · '+notice.kind,'muted'));
  const prices = notice.units.map(unit => unit.price).filter(value => value > 0);
  const min = prices.length ? Math.min(...prices) : null;
  const max = prices.length ? Math.max(...prices) : null;
  summary.append(element('span', '분양가 ' + (min !== max ? `${won(min)} ~ ${won(max)}` : won(min)), min === null ? 'muted' : 'house-price'));
  details.append(summary);
  const body = element('div', '', 'house-card-body');
  planning(notice,today,summary,body,details);
  for (const unit of notice.units) {
    body.append(element('p', `${unit.area == null ? unit.model : unit.area + '㎡'} · ${won(unit.price)} · 공급 ${unit.supply ?? '미확인'}${unit.supply == null ? '' : '세대'}`));
  }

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
  const week = weekOf(today, ['open','mine'].includes(view) ? 0 : Number(view));
  const rental = section.querySelector('[data-rental]').checked;
  const archived = section.querySelector('[data-archived]').checked;
  const notices = uniqueNotices(feed.notices);
  const opened=new Set([...list.querySelectorAll('details[open]')].map(n=>n.dataset.notice));
  const prefs=get('prefs');
  const info=new Map(notices.map(n=>[n,decision(n,today,get(n.id),prefs)]));
  const candidates = notices.filter(row => view==='mine'?!!get(row.id).applied:row.rental === rental && (view === 'open'
    ? row.start && row.start <= today && today <= row.end && !row.canceled
    : row.start && row.start <= week.end && row.end >= week.start));
  const rows = (view==='mine'?candidates:archived && view !== 'open' ? [...candidates, ...notices.filter(row =>
    row.rental === rental && ((!row.start && !row.end) || ((row.canceled || row.end < today) &&
      !candidates.includes(row))))] : candidates.filter(row => !row.canceled && row.end >= today))
    .sort((a, b) => info.get(a).rank-info.get(b).rank ||
      (info.get(a).soon ? info.get(a).days-info.get(b).days : 0) ||
      info.get(b).score-info.get(a).score || (a.end || '9999').localeCompare(b.end || '9999') || a.name.localeCompare(b.name, 'ko'));
  section.querySelector('[data-range]').textContent = view==='mine'?'내 신청 기록 · 임대 포함':view === 'open' ? '현재 접수 중' : `${week.start} ~ ${week.end}`;
  const collected = ['applyhome', 'random', 'lh'].some(key => feed.sources[key].lastSuccess);
  section.querySelector('[data-total]').textContent = collected ? candidates.filter(row => !row.canceled).length + '건' : '—';
  section.querySelector('[data-new]').textContent = collected ? candidates.filter(row => row.firstSeen &&
    dayInKorea(new Date(row.firstSeen)) >= week.start && dayInKorea(new Date(row.firstSeen)) <= week.end).length + '건' : '—';
  const closingSoon = candidates.filter(row => info.get(row).soon).length;
  const note=section.querySelector(':scope > summary .summary-note');
  const pending=notices.filter(n=>info.get(n).soon&&!n.rental);
  const due=pending.filter(n=>info.get(n).days===0);
  note.textContent='서울 아파트 청약';
  if(pending.length) note.append(' ',badge(due.length?'오늘 마감 '+due.length+'건':'마감 임박 '+pending.length+'건','action',due.length?0:1));
  const deadlineMetric = section.querySelector('[data-soon]');
  deadlineMetric.textContent = collected ? closingSoon + '건' : '—';
  deadlineMetric.parentElement.classList.toggle('has-deadline', collected && closingSoon > 0);
  list.replaceChildren(...rows.map(row => card(row, today)));
  for(const d of list.children) d.open=opened.has(d.dataset.notice);
  if (!rows.length) list.append(element('p', '표시할 공고가 없습니다.', 'muted'));
  section.querySelector('[data-sources]').replaceChildren(...Object.entries(labels).map(([key, label]) => {
    const entry = feed.sources[key];
    const stale = entry.lastSuccess && Date.now() - Date.parse(entry.lastSuccess) > (key === 'molit' ? 36 : 12) * 3600000;
    const state = entry.status === 'failed' ? '수집 실패' : entry.status === 'ready' ? '수집 응답 정상' : '연결 확인 전';
    return mark(element('li', `${label} · ${state}${stale ? ' · 갱신 지연' : ''} · 마지막 정상 ${formatTime(entry.lastSuccess)}`),entry.status==='failed'?'risk':stale?'action':'neutral',entry.status==='failed'?0:stale?1:4);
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
    if(response.headers.get('X-Hina-Offline')==='1'||Date.now()-Date.parse(feed.updatedAt)>12*3600000)
      status.textContent+=' · 갱신 지연 · 공식 공고 재확인';
    if (Object.values(feed.sources).some(entry => entry.status === 'failed')) {
      status.classList.add('house-warning');
      status.textContent += ' · 일부 수집 실패. 마지막 정상 데이터를 표시합니다.';
    }
  } catch {
    status.classList.add('house-warning');
    status.textContent = '배포 데이터를 불러오지 못했습니다.'+(feed?' 마지막 수집 '+formatTime(feed.updatedAt):'');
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
refresh();

let shownDay=dayInKorea();
setInterval(()=>{
  if(shownDay!==dayInKorea() && !section.querySelector('form:focus-within')) {
    shownDay=dayInKorea();render();
  }
},30000);
