import {client} from './battle-net.mjs';
const request=await client();
const note=(key,value)=>console.log('::notice title='+key+'::'+JSON.stringify(value).replaceAll('%','%25'));
const get=async(path,kind='static')=>{
  try {return await (await request(path,kind,'ko_KR')).json();}
  catch {return {};}
};
const base='/profile/wow/character/'+encodeURIComponent('잠만-요');
const who=await get(base,'profile');
const gear=await get(base+'/equipment','profile');
const stats=await get(base+'/statistics','profile');
note('target',[who.character_class?.name,who.faction?.type,who.level,who.ruleset?.id]);
note('slots',gear.equipped_items?.map(i=>[i.slot.type,i.item.id]));
note('stats',[Object.keys(stats),gear.equipped_items?.find(i=>i.stats)?.stats?.slice(0,3)]);
note('sets',gear.equipped_item_sets?.map(s=>[Object.keys(s),s.item_set?.name,s.effects?.[0]]));
const item=await get('/data/wow/item/278315');
note('item',[item.name,Object.keys(item),Object.keys(item.preview_item??{}),item.preview_item?.stats?.slice(0,2),item.preview_item?.armor]);
const raids=await get(base+'/encounters/raids','profile');
note('raids',[Object.keys(raids),raids.expansions?.flatMap(e=>e.instances?.map(i=>i.instance?.name))]);
const index=await get('/data/wow/journal-instance/index');
note('instances',index.instances?.slice(-16).map(i=>[i.id,i.name])??Object.keys(index));
const media=await get('/data/wow/media/item/278315');
note('media',media.assets?.[0]?.value??null);
const recipe=await get('/data/wow/recipe/27832');
note('craft',[recipe.name,recipe.crafted_item?.id,recipe.reagents?.map(r=>[r.reagent.id,r.quantity])]);
