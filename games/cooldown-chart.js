import { analyze, average, change, dayLabel, kstDay, percent, timeline } from './cooldown-trends.js';
import { cooldownWinners } from './market-data.js';

const colors = ['#226646','#b44d36','#395fab','#88518f','#92701a','#167981'];
const modes = ['시세 분석','수익 분석','하루 환산 수익','전체 비교'];
const state = {period:30, mode:0};
const tone = n => n > 0 ? 'wow-gain' : n < 0 ? 'wow-loss' : '';
const gold = n => n == null ? '—' : (n/10000).toLocaleString('ko-KR',{maximumFractionDigits:5}) + '골드';
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

export function chart(parent, lines, start, end, points, metric) {
  const unit = metric ? '수치' : '골드';
  const format = metric ? n => n == null ? '—' : n.toLocaleString('ko-KR') : gold;
  const data = lines.map(([label,read], i) => ({
    label, color:colors[i] ?? 'hsl(' + i*137.5%360 + ' 60% 34%)',
    values:Array.from({length:end-start+1}, (_,j) => read(start+j))
  }));
  const legend = el('div',null,'cd-legend');
  for (const line of data) {
    const label = el('span',line.label);
    label.style.color = line.color;
    legend.append(label);
  }
  parent.append(legend);
  if (!data.some(l => l.label !== '손익분기점' && l.values.some(Number.isFinite))) {
    parent.append(el('p','데이터 수집 중'));
    return;
  }
  const canvas = el('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label','일별 '+(metric || unit)+' 차트. 좌우 방향키로 날짜 선택');
  const info = el('output');
  parent.append(canvas,info);
  const ctx = canvas.getContext('2d');
  let cursor = end;
  const left = 58, right = 12, top = 18, bottom = 184;
  let min = Infinity, max = -Infinity;
  for (const line of data) for (const value of line.values) if (Number.isFinite(value)) {
    min = Math.min(min,value);
    max = Math.max(max,value);
  }
  const pad = (max-min)*0.08 || Math.max(1,Math.abs(max)*0.05);
  min -= pad;
  max += pad;
  function draw() {
    const w = canvas.clientWidth;
    if (!w) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = w*scale;
    canvas.height = 215*scale;
    ctx.scale(scale,scale);
    const x = i => left + (w-left-right)*(end === start ? 0.5 : i/(end-start));
    const y = v => top + (bottom-top)*(max-v)/(max-min);
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#526154';
    ctx.textAlign = 'right';
    for (let i=0;i<=4;i++) {
      const n = max-(max-min)*i/4;
      ctx.fillText(String(+(n/(metric ? 1 : 10000)).toPrecision(4)),left-7,y(n)+4,left-9);
      ctx.fillStyle = '#dbe3db';
      ctx.fillRect(left,y(n),w-left-right,1);
      ctx.fillStyle = '#526154';
    }
    ctx.fillText(unit,left-7,10);
    ctx.textAlign = 'left';
    ctx.fillText(dayLabel(start),left,204);
    ctx.textAlign = 'right';
    if (start !== end) ctx.fillText(dayLabel(end),w-right,204);
    for (const {color,values,label} of data) {
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(label.includes('평균') || label === '손익분기점' ? [5,4] : []);
      ctx.beginPath();
      values.forEach((v,i) => {
        if (v == null) return;
        if (values[i-1] == null) ctx.moveTo(x(i),y(v));
        else ctx.lineTo(x(i),y(v));
        if (i === cursor-start || (values[i-1] == null && values[i+1] == null)) {
          ctx.fillRect(x(i)-3,y(v)-3,6,6);
        }
      });
      ctx.stroke();
    }
    ctx.fillStyle = '#52615499';
    ctx.fillRect(x(cursor-start),top,1,bottom-top);
    const point = points?.get(cursor);
    const details = data.map(l => l.label + ' ' + format(l.values[cursor-start]));
    if (point) details.push('최저 ' + gold(point.low),'최고 ' + gold(point.high),
      '마지막 ' + gold(point.last),'등록 수량 ' + point.listed,'수수료 ' + gold(point.fee));
    info.textContent = dayLabel(cursor) + ' · ' + (data.some(l => l.label !== '손익분기점' &&
      l.values[cursor-start] != null) ? details.join(' · ') : '수집 기록 없음');
  }
  function select(day) {
    cursor = Math.max(start,Math.min(end,day));
    draw();
  }
  canvas.onpointerdown = canvas.onpointermove = event => {
    const rect = canvas.getBoundingClientRect();
    select(start+Math.round((event.clientX-rect.left-left)*(end-start)/(rect.width-left-right)));
  };
  canvas.onkeydown = event => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    select(cursor+(event.key === 'ArrowLeft' ? -1 : 1));
  };
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  return () => observer.disconnect();
}

const storageKey = 'wow-cooldown-characters-v1';
function comparison(parent,rows) {
  const ranked = [...rows].sort((a,b) => (b.daily ?? -Infinity)-(a.daily ?? -Infinity));
  const ranking = el('div',null,'cd-ranking');
  for (const r of ranked) {
    const rank = r.daily == null ? '—' : (1+ranked.filter(other => other.daily > r.daily).length)+'위';
    ranking.append(el('span',rank),el('span',r.name),el('strong',gold(r.daily),tone(r.daily)));
  }
  parent.append(ranking);
  const groups = [...new Set(rows.map(r => r.group))];
  const defaults = () => Object.fromEntries([...cooldownWinners(rows)].map(([g,r]) => [g,r.id]));
  let characters = [defaults()];
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved) && saved.length && saved.every(c => c && typeof c === 'object')) characters = saved;
  } catch {}
  const form = el('div',null,'cd-characters');
  parent.append(el('h4','캐릭터별 제작 계획'),el('p','각 캐릭터가 공유 쿨타임마다 한 가지를 제작합니다. 초기값은 양수인 최고 수익 제작입니다.'),form);
  function render() {
    form.replaceChildren();
    let total = 0, monthly = 0, incomplete = false;
    for (const [i,choices] of characters.entries()) {
      const box = el('fieldset');
      box.append(el('legend','캐릭터 '+(i+1)));
      let subtotal = 0;
      for (const group of groups) {
        const recipes = rows.filter(r => r.group === group);
        const label = el('label',recipes[0].skill);
        const select = el('select');
        select.add(new Option('제작 안 함','0'));
        for (const r of recipes) select.add(new Option(r.name,r.id));
        const selected = recipes.find(r => r.id === choices[group]);
        select.value = String(selected?.id ?? 0);
        select.onchange = () => {
          choices[group] = Number(select.value);
          save();
          form.querySelectorAll('fieldset')[i].querySelectorAll('select')[groups.indexOf(group)].focus();
        };
        label.append(select);
        box.append(label);
        if (selected) {
          if (selected.daily == null || selected.monthly == null) subtotal = null;
          else if (subtotal != null) {
            subtotal += selected.daily;
            monthly += selected.monthly;
          }
        }
      }
      if (subtotal == null) incomplete = true;
      else total += subtotal;
      box.append(el('strong','하루 '+gold(subtotal)));
      if (characters.length > 1) {
        const remove = el('button','캐릭터 삭제');
        remove.onclick = () => { characters.splice(i,1); save(); };
        box.append(remove);
      }
      form.append(box);
    }
    const add = el('button','캐릭터 추가');
    add.onclick = () => { characters.push(defaults()); save(); };
    form.append(add,el('p',incomplete ? '시세 부족 · 합산 보류' :
      '전체 하루 '+gold(total)+' · 30일 예상 '+gold(monthly),'cd-total'));
  }
  function save() {
    render();
    try { localStorage.setItem(storageKey,JSON.stringify(characters)); }
    catch { form.append(el('p','이 기기에서 설정을 저장할 수 없습니다.')); }
  }
  render();
}

let dispose;
export function renderTrends(market) {
  const parent = document.getElementById('wow-trends');
  const rows = market.cooldown.rows;
  const series = timeline(market);
  const end = kstDay(market.observedAt);
  function render() {
    dispose?.();
    parent.replaceChildren();
    const row = rows.find(r => r.id === state.id) ?? rows[0];
    if (!row) return parent.append(el('p','데이터 수집 중'));
    state.id = row.id;
    function tabs(label,key,options) {
      const group = el('div',null,'cd-tabs');
      group.setAttribute('role','group');
      group.setAttribute('aria-label',label);
      for (const [id,name] of options) {
        const button = el('button',name);
        button.type = 'button';
        button.setAttribute('aria-pressed',String(state[key] === id));
        button.onclick = () => {
          state[key] = id;
          render();
          parent.querySelector('[aria-label="'+label+'"] [aria-pressed=true]').focus({preventScroll:true});
        };
        group.append(button);
      }
      parent.append(group);
    }
    parent.append(el('h4','제작 수익 추세'),el('p','KST 일별 중앙값 · 경매장 최저 등록가 기준이며 실제 체결가가 아닙니다. 빈 구간은 수집 자료가 없습니다.','muted'));
    tabs('분석 모드','mode',modes.map((name,i) => [i,name]));
    if (state.mode !== 3) tabs('제작 아이템','id',rows.map(r => [r.id,r.name]));
    tabs('조회 기간','period',[7,14,30,90,0].map(n => [n,n ? n+'일' : '전체']));
    const points = series.get(row.id);
    const sources = state.mode === 3 ? [...series.values()] : [points];
    const start = state.period ? end-state.period+1 : Math.min(end,...sources.flatMap(s => [...s.keys()]));
    if (state.mode !== 3) {
      const observed = [...points].filter(([d,p])=>d>=start && d<=end && p.sale!=null).length;
      const pending = [7,30].filter(n=>average(points,end,'sale',n)==null);
      parent.append(el('p','선택 기간 시세 '+observed+'일 수집'+
        (state.mode===0 && pending.length ? ' · '+pending.join('일·')+'일 이동평균은 연속 관측 후 표시' : ''),'muted'));
    }
    const current = key => day => points.get(day)?.[key];
    const ma = (key,n) => day => average(points,day,key,n);
    const lines = [
      [['판매 시세',current('sale')],['제작 원가',current('cost')],['7일 평균',ma('sale',7)],['30일 평균',ma('sale',30)]],
      [['1회 순이익',current('profit')],['7일 평균',ma('profit',7)],['손익분기점',() => 0]],
      [['하루 순이익',current('daily')]],
      rows.map(r => [r.name,day => series.get(r.id).get(day)?.daily])
    ][state.mode];
    dispose = chart(parent,lines,start,end,state.mode === 3 ? null : points);
    if (state.mode === 3) return comparison(parent,rows);
    const stats = el('div',null,'cd-stats');
    function metric(label,text,value) {
      const cell = el('div',label);
      cell.append(el('strong',text,tone(value)));
      stats.append(cell);
    }
    metric('현재 시세',gold(row.sale));
    for (const days of [1,7,30]) {
      const diff = change(row.sale,points.get(end-days)?.sale);
      metric(days+'일 대비',percent(diff),diff);
    }
    const recent = [...points].filter(([day,p]) => day > end-30 && day <= end && p.low != null);
    metric('30일 최고',recent.length ? gold(Math.max(...recent.map(([,p]) => p.high))) : '—');
    metric('30일 최저',recent.length ? gold(Math.min(...recent.map(([,p]) => p.low))) : '—');
    metric('현재 원가',gold(row.cost));
    metric('예상 순이익',gold(row.profit),row.profit);
    metric('제작 수익률',percent(row.cost && row.profit != null ? row.profit/row.cost*100 : null),row.profit);
    metric('하루 환산',gold(row.daily),row.daily);
    metric('30일 예상',gold(row.monthly),row.monthly);
    metric('판매 수수료',gold(row.fee));
    const opinion = analyze(series,row,end);
    parent.append(stats,el('h4','히나 · '+opinion.status),el('p',opinion.comment));
    parent.append(el('p',opinion.forecast ?
      '향후 7일 추정 범위 · '+opinion.forecast.map(gold).join(' ~ ')+' (이동평균과 최근 변동 기반 가정, 실측 아님)' :
      '7일 추정 범위 · 연속 30일 시세 수집 중','muted'));
  }
  render();
}
