import {client} from './battle-net.mjs';
const request=await client();
const note=(key,value)=>console.log('::notice title='+key+'::'+JSON.stringify(value).replaceAll('%','%25'));
const get=async(path,kind='static')=>{
  try {return await (await request(path,kind,'ko_KR')).json();}
  catch (e) {return {status:e.message.match(/HTTP (\d+)/)?.[1]};}
};
const base='/profile/wow/character/'+encodeURIComponent('잠만-요');
const who=await get(base,'profile');
const gear=await get(base+'/equipment','profile');
const stats=await get(base+'/statistics','profile');
note('target',[who.character_class?.name,who.faction?.type,who.level,who.ruleset?.id]);
note('defense',Object.fromEntries(['defense','armor','dodge','parry','block','melee_hit','expertise','spell_power','attack_power'].map(k=>[k,stats[k]])));
note('gear',gear.equipped_items.map(i=>[i.item.id,i.stats?.map(s=>[s.type.type,s.value])]));
note('sets',gear.equipped_item_sets.map(s=>[s.item_set.id,s.effects.filter(e=>e.is_active).map(e=>e.required_count)]));
note('icons',gear.equipped_items.filter(i=>i.media?.id).length);
const auction=await (await fetch('https://wnalstlr777.github.io/AI-Studio/games/wow-daily.json')).json();
note('auction',[auction.houseId,auction.cooldown?.days?.length,[2243,12639,18511,22383,23203].filter(i=>auction.enchant?.quotes?.[i])]);
