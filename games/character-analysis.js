import {itemName,ko} from './wow-ko.js';
import {kstDay,change,percent,timeline} from './cooldown-trends.js';
import {cooldownWinners} from './market-data.js';

export const statNames = {defense:'방어 숙련도',dodge:'회피 %',parry:'무기 막기 %',block:'방패 막기 %',melee_hit:'근접 적중 %',expertise:'숙련',spell_power:'주문력',attack_power:'전투력',health:'생명력',power:'자원',strength:'힘',agility:'민첩',intellect:'지능',
  stamina:'체력',armor:'방어도',spirit:'정신력',speed:'속도',mastery:'특화',melee_crit:'근접 치명타',
  melee_haste:'근접 가속',versatility:'유연성'};
export const gold = n => n == null ? '미확인' : (n/10000).toLocaleString('ko-KR',{maximumFractionDigits:4})+'골드';
const professionLabels = new Map(Object.entries({
  alchemy:'연금술', blacksmithing:'대장기술', enchanting:'마법부여', engineering:'기계공학',
  herbalism:'약초채집', leatherworking:'가죽세공', mining:'채광', skinning:'무두질',
  tailoring:'재봉술', cooking:'요리', fishing:'낚시', 'first aid':'응급치료',
  '가죽세공술':'가죽세공', '재봉':'재봉술', '연금':'연금술'
}));
export const professionName = name => typeof name==='string' ?
  professionLabels.get(name.trim().toLowerCase()) ?? name.trim() : '미확인';
export const skillKey = p => professionName(p.name)+' · '+(p.tier ? professionName(p.tier) : '숙련');
export const skillTitle = p => !p.tier || professionName(p.tier)===professionName(p.name) ? professionName(p.name) : skillKey(p);
const delta = (a,b) => Number.isFinite(a) && Number.isFinite(b) ? a-b : null;
const sign = n => (n>0?'+':'')+Number(n.toFixed(2));
const enchantKey = item => item.enchants.map(e=>e.key ?? e.text).sort().join('|');

export function growth(now,old) {
  if (!old) return ['비교할 이전 기록이 없습니다.'];
  const edits = [];
  for (const [key,label] of [['level','레벨'],['average','평균 아이템 레벨']]) {
    const d = delta(now[key],old[key]);
    if (d) edits.push(label+' '+sign(d));
  }
  for (const p of now.professions) {
    const d = delta(p.rank,old.professions.find(x=>skillKey(p)===skillKey(x))?.rank);
    if (d) edits.push(professionName(p.name)+' '+sign(d));
  }
  const slots = new Set([...now.equipment,...old.equipment].map(i=>i.slot));
  for (const slot of slots) {
    const a = now.equipment.find(i=>i.slot===slot), b = old.equipment.find(i=>i.slot===slot);
    const name = ko(a?.label ?? b?.label ?? slot);
    if (a?.item!==b?.item) edits.push(name+' · '+(b?itemName(b.item,b.name):'장비 미확인')+' → '+(a?itemName(a.item,a.name):'장비 미확인'));
    if (a && b && enchantKey(a)!==enchantKey(b)) {
      const text = i => i.enchants.map(e=>e.text || e.key).join(', ') || '표시 없음';
      edits.push(name+' 마법부여 · '+text(b)+' → '+text(a));
    }
  }
  const changes = Object.entries(now.stats).flatMap(([key,value])=>{
    const d = delta(value,old.stats[key]);
    return d ? [statNames[key]+' '+sign(d)] : [];
  });
  if (changes.length) edits.push('동일 기간 능력치 변화 · '+changes.join(', ')+' (장비만의 효과는 확인 불가)');
  return edits.length ? edits : ['비교 가능한 항목에서 변화가 없습니다.'];
}

// Exact names only; Forever uses shorter names for some transformation spells.
const recipeAliases = {
  14342:['Mooncloth'],
  15409:['Refined Deeprock Salt'],
  12360:['아케이나이트','아케이나이트 주괴 변환','Arcanite','Arcanite Bar'],
  251290:['군단석','군단석 주괴 변환']
};
const normalizedRecipe = name => name.normalize('NFC').trim().replace(/\s+/g,' ');
function matchesRecipe(name,row) {
  const text=normalizedRecipe(name).toLowerCase().replace(/\s*:\s*/g,': ');
  return [row.name,...(recipeAliases[row.id]??[])].some(alias=>{
    const target=normalizedRecipe(alias).toLowerCase();
    return text===target || text.endsWith(': '+target);
  });
}
export function learnedRecipes(skill) {
  return Array.isArray(skill.recipes)?[...new Set(skill.recipes.filter(n=>typeof n==='string' && n.trim()).map(normalizedRecipe))]:null;
}

// Badges show the skill and learned-recipe conditions, not real-time readiness.
export function professionCraftBadges(skill,rows) {
  return rows.filter(r=>professionName(skill.name)===professionName(r.skill) &&
    Number.isFinite(skill.rank) && skill.rank>=r.rank && skill.rank===r.rankNow).flatMap(r=>{
    const salt=r.id===15409 && r.group==='salt-shaker-791';
    if (!r.ready && !salt) return [];
    return [{label:r.name+' 제작 가능',
      detail:salt?(r.ready?'수동 제작 기록 확인':'가죽세공 250 충족 · 정제기 필요'):
        '숙련·습득 제작법 충족',
      cooldown:r.waiting?'기록상 대기 중':'실제 쿨타임 게임 확인'}];
  });
}

export function economy(profiles,market,now=Date.now()) {
  const series = market?.cooldown && timeline(market);
  const fresh = series && !market.cooldown.delayed && Math.abs(now-Date.parse(market.observedAt))<36*3600000;
  const end = series && kstDay(market.observedAt);
  return profiles.map(profile=>{
    const p = profile.days.at(-1);
    const rows = (market?.cooldown?.rows ?? []).map(r=>{
      const skills = p.professions.filter(s=>professionName(s.name)===professionName(r.skill));
      const known = skills.find(s=>learnedRecipes(s)?.some(name=>matchesRecipe(name,r)));
      const skill = known ?? (skills.length===1 ? skills[0] : null);
      const rank = skill?.rank;
      const start = profile.crafts?.[r.group];
      const recorded = Number.isFinite(start) && start>0 && start<=now;
      // Refined salt is a device use, not necessarily a learned profession recipe.
      const salt = r.id===15409 && r.group==='salt-shaker-791';
      const ready = Boolean(rank>=r.rank && (known || (salt && recorded)));
      const status = !skills.length ? '전문기술 미확인' : rank==null ? '숙련도 미확인' :
        rank<r.rank ? '추가 육성 +'+(r.rank-rank) : salt && recorded ? '숙련 충족 · 제작 기록 확인' :
        known ? '숙련·제작법 충족' : salt ? '숙련 충족 · 정제기 확인' :
        skills.some(s=>learnedRecipes(s)===null) ? '숙련 충족 · 제작법 미제공' : '숙련 충족 · 습득 목록에 없음';
      const until = start ? start+r.hours*3600000 : null;
      const past = series.get(r.id)?.get(end-7);
      return {...r,rankNow:rank,ready,status,until,waiting:until>now,
        priceChange:change(r.sale,past?.sale),profitChange:delta(r.profit,past?.profit)};
    }).sort((a,b)=>(b.daily ?? -Infinity)-(a.daily ?? -Infinity));
    const usable = fresh && !profile.failedAt && Math.abs(now-Date.parse(p.at))<36*3600000;
    const winners = [...cooldownWinners(rows.filter(r=>r.ready)).values()];
    const sum = key => usable && winners.length ? winners.reduce((n,r)=>n+r[key],0) : null;
    const tasks = [];
    if (!usable) tasks.push('캐릭터와 경매장 최신 기록을 확인하세요. 수익 합산을 보류합니다.');
    else {
      for (const r of winners) if (!r.waiting) tasks.push(r.name+' 제작 검토 · 하루 '+gold(r.daily)+
        (r.until ? ' · 기록상 대기 종료' : ' · 게임에서 남은 시간 확인'));
      const train = rows.find(r=>r.rankNow!=null && r.rankNow<r.rank && r.daily>0);
      if (train) tasks.push(train.skill+' '+train.rankNow+' → '+train.rank+' 목표 · '+train.name+' 제작법 확인');
      const best = rows.find(r=>r.daily>0);
      if (best) tasks.push('전체 최고 하루 수익 후보 · '+best.name+' '+gold(best.daily)+' · '+best.status);
      for (const r of rows) if (Math.abs(r.priceChange)>=20) tasks.push(r.name+' 7일 전 대비 '+percent(r.priceChange)+' · 시세 급변 주의');
    }
    const old = profile.days.at(-2);
    const lost = p.equipment.filter(i=>!i.enchants.length && old?.equipment.some(j=>j.slot===i.slot && j.enchants.length));
    const lowest = p.equipment.filter(i=>i.level>0).sort((a,b)=>a.level-b.level)[0];
    if (lost.length) tasks.push('마법부여 우선 확인 · 이전에 표시된 '+lost.map(i=>i.label).join(', '));
    else tasks.push('마법부여 누락 판정 근거 부족 · 표시 없는 부위는 게임에서 확인하세요.');
    if (lowest) tasks.push('낮은 장비 레벨부터 비교 · '+itemName(lowest.item,lowest.name)+' ('+lowest.level+')');
    else tasks.push('장비 레벨 미제공 · 교체 우선순위 판단 보류');
    return {profile,p,rows,tasks,daily:sum('daily'),monthly:sum('monthly'),changes:growth(p,old)};
  });
}
