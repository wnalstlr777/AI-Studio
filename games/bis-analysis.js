import {gear,protection,bonuses,special} from './forever-bis.js';
import {deal} from './gear-market.js';

// Forever Leveling BiS v1.18.2 level-60 Protection weights (rank snapshot 17).
// A difference in weighted stats is not a percentage of DPS or survival.
const weights={Expertise:31.65,Hit:20.47,Parry:18.56,Dodge:17.79,Crit:11.31,Block:3.92,
  Defense:2.88,Sta:2.8,DPS:2.78,Agi:1.74,SpellDmg:1,BlockValue:0.71,Str:0.51,
  AP:0.22,Armor:0.11,Int:0.06,MP5:0.06,Healing:0.03};
export const labels={Armor:'방어도',Defense:'방어 숙련도',Sta:'체력',Dodge:'회피%',Parry:'무기 막기%',
  Block:'방패 막기%',BlockValue:'방패 피해 방어량',Hit:'적중%',Expertise:'숙련%',Str:'힘',Agi:'민첩',
  Int:'지능',Spi:'정신력',DPS:'무기 초당 피해',AP:'전투력',SpellDmg:'주문 피해',Healing:'치유',
  Crit:'치명타%',MP5:'5초당 마나',Speed:'무기 속도'};
export const slotNames={HEAD:'머리',NECK:'목',SHOULDER:'어깨',BACK:'등',CHEST:'가슴',WRIST:'손목',HANDS:'손',
  WAIST:'허리',LEGS:'다리',FEET:'발',FINGER_1:'반지 1',FINGER_2:'반지 2',TRINKET_1:'장신구 1',
  TRINKET_2:'장신구 2',MAIN_HAND:'주 장비',OFF_HAND:'보조 장비',RANGED:'성서'};
const paired=['FINGER','TRINKET'];
function assign(equipped,key,build) {
  const targets=Object.fromEntries(Object.entries(build.slots).map(([slot,s])=>[slot,s[key]]));
  for (const type of paired) {
    const a=type+'_1',b=type+'_2';
    if (equipped[a]?.item===targets[b] || equipped[b]?.item===targets[a]) [targets[a],targets[b]]=[targets[b],targets[a]];
  }
  return targets;
}
const round=n=>Math.round(n*100)/100;
export function equippedStats(i) {
  if (!i) return null;
  const stats={...gear[i.item]?.stats};
  const raw=i.attributes ?? {};
  for (const [key,field] of Object.entries({STAMINA:'Sta',STRENGTH:'Str',AGILITY:'Agi',
    INTELLECT:'Int',DEFENSE_SKILL_RATING:'Defense',SPIRIT:'Spi'})) {
    if (Number.isFinite(raw[key])) stats[field]=raw[key];
  }
  if (i.armor!=null || raw.EXTRA_ARMOR) stats.Armor=(i.armor??0)+(raw.EXTRA_ARMOR??0);
  if (i.dps!=null) stats.DPS=round(i.dps);
  // Only the confirmed KR level-60 conversions.
  for (const [key,divisor,field] of [['HIT_RATING',10,'Hit'],['DODGE_RATING',12,'Dodge'],['PARRY_RATING',15,'Parry']]) {
    if (raw[key]!=null) stats[field]=raw[key]/divisor;
  }
  return gear[i.item] || Object.keys(stats).length ? stats : null;
}
function compare(current,id,counts,hit) {
  const old=equippedStats(current);
  const candidate=gear[id];
  const delta={};
  const sets=[];
  const add=(stats,sign)=>{
    for (const [key,value] of Object.entries(stats??{})) delta[key]=round((delta[key]??0)+sign*value);
  };
  if (old) {add(old,-1);add(candidate.stats,1);}
  const from=current?.set ?? gear[current?.item]?.set;
  if (from!==candidate.set) {
    for (const [set,n,sign] of [[from,counts[from],-1],[candidate.set,(counts[candidate.set]??0)+1,1]]) {
      if (!set) continue;
      const bonus=bonuses[set]?.[n];
      if (bonus) {
        sets.push((sign<0?'상실 ':'획득 ')+n+'세트 · '+bonus[0]);
        if (old) add(bonus[1],sign);
      } else if (!bonuses[set]) sets.push('세트 효과 미확인');
    }
  }
  const score=Object.entries(delta).reduce((sum,[key,value])=>{
    const amount=key==='Hit' && hit!=null ? Math.min(8,hit+value)-Math.min(8,hit) : value;
    return sum+amount*(weights[key]??0);
  },0);
  const effects=[];
  if (special[current?.item]) effects.push('상실 · '+special[current.item]);
  if (special[id]) effects.push('획득 · '+special[id]);
  return {id,delta,sets,effects,gain:old?round(score):null,source:candidate.source};
}

export function supportsProtection(profile,build=protection) {
  if (!profile || profile.job!==build.job || profile.faction!==build.faction || profile.level!==60 ||
      (profile.classId!=null && profile.classId!==2)) return false;
  const active=profile.groups?.find(g=>g.active)?.specs.filter(s=>s.points>0)??[];
  if (!active.length) return true; // Legacy snapshots: guide explicitly labelled as a reference.
  const best=active.filter(s=>s.points===Math.max(...active.map(t=>t.points)));
  return best.length===1 && ['보호','protection'].includes(best[0].name?.trim().toLowerCase());
}

export function evaluate(profile,market,prices,build=protection) {
  if (!supportsProtection(profile,build)) return null;
  const equipped=Object.fromEntries(profile.equipment.map(i=>[i.slot,i]));
  const owned=new Set(profile.equipment.map(i=>i.item));
  const counts={};
  for (const i of profile.equipment) {
    const set=i.set ?? gear[i.item]?.set;
    if (set) counts[set]=(counts[set]??0)+1;
  }
  const pre=assign(equipped,'pre',build), final=assign(equipped,'final',build);
  const rows=[];
  const places=new Map();
  for (const [slot,config] of Object.entries(build.slots)) {
    const current=equipped[slot];
    const done=current?.item===final[slot];
    const ids=[...new Set([final[slot],pre[slot],...config.alternatives])];
    const options=ids.map(id=>{
      const item=compare(current,id,counts,profile.stats.melee_hit);
      const price=deal(id,prices,market,item.gain);
      const available=!done && !owned.has(id) && item.source.verified && item.gain>0;
      // Scheduling heuristic only: a raid needs more coordination than a dungeon.
      // Static points deliberately do not price procs or lost set effects.
      const burden=(item.source.type==='raid'?2:1)*(item.sets.some(s=>s.startsWith('상실')) || special[current?.item]?2:1);
      const priority=available?item.gain/burden:0;
      return {...item,slot,price,available,priority,owned:owned.has(id)};
    });
    for (const opt of options) {
      const {source:s}=opt;
      if (!opt.available || !['dungeon','raid'].includes(s.type) || !s.boss || !s.place) continue;
      if (!places.has(s.place)) places.set(s.place,{name:s.place,type:s.type,targets:[],priority:0});
      const group=places.get(s.place);
      group.targets.push(opt);
      // Use the lower of two observed rates to order runs, never as an official guarantee.
      const factor=s.observations ? Math.min(...s.observations)/100 : null;
      if (factor!=null) group.priority+=opt.priority*factor;
    }
    const upgrades=options.filter(o=>o.available).sort((a,b)=>b.priority-a.priority);
    rows.push({slot,current,pre:pre[slot],final:final[slot],enchant:config.enchant,
      options,done,best:upgrades[0],step:upgrades.find(o=>o.id!==final[slot] && o.source.type!=='raid')});
  }
  const routes=[...places.values()].sort((a,b)=>b.priority-a.priority);
  for (const route of routes) route.targets.sort((a,b)=>b.priority-a.priority);
  const urgent=rows.filter(r=>r.best).sort((a,b)=>b.best.priority-a.best.priority);
  const purchases=rows.flatMap(r=>r.options).filter(o=>o.available && o.price?.advice==='구매 후보')
    .sort((a,b)=>b.price.efficiency-a.price.efficiency);
  return {rows,routes,urgent,purchases,done:rows.filter(r=>r.done).length,
    pre:rows.filter(r=>r.current?.item===r.pre).length};
}
