import {readMarket} from '../games/market-data.js';
import {analyze, average, dayLabel, kstDay, timeline} from '../games/cooldown-trends.js';

export function auditDays(input) {
  const market = readMarket(input);
  const data = market.cooldown;
  if (!data) throw Error('No cooldown feed');
  const end = kstDay(market.observedAt);
  const series = timeline(market);
  const days = data.days?.filter(d => d.houseId === market.houseId);
  const stored = days ? days.length+' saved days' : 'legacy raw only';
  console.log('::notice title=KST archive::House '+market.houseId+'; '+data.history.length+' raw; '+stored+
    '; latest '+dayLabel(end)+'; delayed '+Boolean(data.delayed));
  for (const row of data.rows) {
    const points = series.get(row.id);
    const valid = key => [...points.values()].filter(p=>p[key]!=null).length;
    const dates = [...points.keys()].filter(d=>points.get(d).sale!=null);
    const coverage = [7,14,30,90].map(n=>dates.filter(d=>d>end-n && d<=end).length+'/'+n).join(' ');
    const moving = [7,30].map(n=>average(points,end,'sale',n)!=null?'ready':'pending');
    console.log('::notice title=Item '+row.id+'::'+(dates.length?dayLabel(Math.min(...dates)):'no prices')+
      '; sale/cost/net/daily '+['sale','cost','profit','daily'].map(valid).join('/')+
      '; windows '+coverage+'; MA7/30 '+moving.join('/')+'; '+analyze(series,row,end).status);
  }
  return days?.some(d=>d.day===end);
}
