import {attachMedia} from './item-media.mjs';
import {client} from './battle-net.mjs';

export const publicName = '잠만 요';
export function cleanName(value) {
  if (typeof value !== 'string') throw Error('name');
  const name = value.normalize('NFC').trim().replace(/[ -]+/g,' ');
  if (!/^[가-힣a-zA-Z]+(?: [가-힣a-zA-Z]+)*$/.test(name) || name.length > 36) throw Error('name');
  return name.toLowerCase();
}
const number = n => Number.isFinite(n) ? n : null;
const label = s => typeof s === 'string' ? s.slice(0,160) : null;
const day = at => Math.floor((Date.parse(at)+32400000)/86400000);
const stats = ['health','power','strength','agility','intellect','stamina','armor','spirit','speed','mastery','melee_crit','melee_haste','versatility','defense','dodge','parry','block','melee_hit','expertise','spell_power','attack_power'];

// A roster link is usable only for KR Forever and a valid character path.
// Never forward its host or query; collectProfile still verifies the account ID.
function rosterLink(c) {
  const u=URL.parse(c.character?.href??c.key?.href);
  if (u?.origin!=='https://kr.api.blizzard.com' ||
      u.searchParams.get('namespace')!=='profile-forever-kr') return;
  const parts=u.pathname.split('/');
  if (parts.slice(0,4).join('/')!=='/profile/wow/character') return;
  if (parts.length!==5 && !(parts.length===6 && c.realm?.slug &&
      parts[4]===encodeURIComponent(c.realm.slug) && /^[a-z0-9가-힣-]+$/.test(c.realm.slug))) return;
  try {
    const name=cleanName(decodeURIComponent(parts.at(-1)));
    return {name,slug:parts.slice(4).map(x=>encodeURIComponent(decodeURIComponent(x))).join('/')};
  } catch { /* ignore malformed optional links */ }
}

// Forever's account API returns a forename and surname separately. Keep
// already-complete names, and recover a missing surname from a trusted link.
export function rosterName(c) {
  const name=cleanName(c.name);
  if (name.includes(' ')) return name;
  if (typeof c.surname==='string' && c.surname.trim()) return cleanName(name+' '+c.surname);
  const link=rosterLink(c);
  return link?.name.startsWith(name+' ')?link.name:name;
}

export function rosterSlug(c) {
  const link=rosterLink(c);
  if (link && link.name.replaceAll(' ','')===rosterName(c).replaceAll(' ',''))
    return link.slug;
}

export async function collectProfile(input, request, now = new Date(), expectedId, slug, priorEquipment) {
  const name = cleanName(input);
  request ??= await client();
  const base='/profile/wow/character/';
  const canonical=base+encodeURIComponent(name.replaceAll(' ','-'));
  let path=expectedId && slug ? base+slug : canonical;
  const read = async suffix => (await request(path+suffix,'profile','ko_KR')).json();
  const info = await read('').catch(e=>{
    if (path===canonical || !e.message.startsWith('Blizzard HTTP 404 ')) throw e;
    path=canonical;
    return read('');
  });
  const self = URL.parse(info._links?.self?.href);
  if ((expectedId!=null && info.id!==expectedId) || self?.origin !== 'https://kr.api.blizzard.com' ||
      ![path,canonical].some(p=>decodeURIComponent(self.pathname).toLowerCase()===decodeURIComponent(p).toLowerCase()) ||
      !Number.isInteger(info.level) || !info.character_class?.name) throw Error('profile');
  path=self.pathname;
  const [gear,attributes,specs,skills] = await Promise.all(
    ['/equipment','/statistics','/specializations','/professions'].map(read));
  for (const part of [gear,attributes,specs,skills]) {
    if (!part?.character || (info.id && part.character.id && part.character.id !== info.id)) throw Error('identity');
  }
  const equipment = (gear.equipped_items ?? []).map(i => ({
    quality:label(i.quality?.type),slot:i.slot.type, label:label(i.slot.name), item:i.item.id, name:label(i.name),
    armor:number(i.armor?.value),dps:number(i.weapon?.dps?.value),
    attributes:Object.fromEntries((i.stats??[]).map(s=>[s.type.type,number(s.value)])),
    set:gear.equipped_item_sets?.find(s=>s.items?.some(x=>x.item.id===i.item.id))?.item_set?.id,
    level:number(i.level?.value), enchants:(i.enchantments ?? []).map(e =>
      ({key:e.enchantment_id, text:label(e.display_string)}))
  }));
  if (priorEquipment) await attachMedia(equipment,request,priorEquipment);
  const values = Object.fromEntries(stats.map(k => [k,number(attributes[k]?.effective ?? attributes[k]?.value ?? attributes[k])])
    .filter(([,v]) => v != null));
  if (!Object.keys(values).length) throw Error('statistics');
  const groups = (specs.specialization_groups ?? []).map(g => ({
    active:g.is_active === true,
    specs:(g.specializations ?? []).map(s => ({
      name:label(s.specialization_name ?? s.specialization?.name), points:number(s.spent_points),
      talents:(s.talents ?? []).map(t => ({name:label(t.talent?.name ?? t.spell_tooltip?.spell?.name),rank:number(t.talent_rank)}))
    }))
  }));
  const professions = [...(skills.primaries ?? []),...(skills.secondaries ?? [])].flatMap(p =>
    (p.tiers?.length ? p.tiers : [{}]).map(t => ({
      id:number(p.profession.id),secondary:skills.secondaries?.includes(p),name:label(p.profession.name),tier:label(t.tier?.name),rank:number(t.skill_points),max:number(t.max_skill_points),
      recipes:Array.isArray(t.known_recipes) ? t.known_recipes.map(r=>label(r.name)).filter(Boolean) : null
    })));
  const average = number(info.equipped_item_level) ?? (equipment.length && equipment.every(i=>i.level>0)
    ? Math.round(equipment.reduce((n,i)=>n+i.level,0)*10/equipment.length)/10 : null);
  return {name,race:label(info.race?.name),faction:info.faction?.type,at:now.toISOString(),level:info.level,classId:number(info.character_class.id),job:label(info.character_class.name),
    average,equipment,stats:values,groups,professions};
}

// Only today's entry needs recipe lists and full talent details.
export function record(previous, snapshot) {
  const today = day(snapshot.at);
  if (previous && (previous.name !== snapshot.name || previous.days?.at(-1)?.at > snapshot.at)) throw Error('history');
  const days = (previous?.days ?? []).filter(d => day(d.at)<today && day(d.at)>=today-90)
    .map(({groups,professions,...d}) => ({...d,professions:professions.map(({recipes,...p})=>p)}));
  return {name:snapshot.name,days:[...days,snapshot]};
}
