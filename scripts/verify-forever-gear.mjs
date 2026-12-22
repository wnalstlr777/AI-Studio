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
note('gear',gear.equipped_items.map(i=>[i.item.id,i.armor?.value,i.stats?.map(s=>s.type.type),i.spells?.length]));
note('set',gear.equipped_item_sets[1]);
note('weapon',gear.equipped_items.find(i=>i.slot.type==='MAIN_HAND')?.weapon??null);
for (const id of [278315,22383,12602,280941,23203]) {
  const i=await get('/data/wow/item/'+id);
  note('Item '+id,[i.status,i.name,Object.keys(i.preview_item??{}),i.preview_item?.stats?.map(s=>[s.type.type,s.value]),i.preview_item?.armor?.value]);
}
