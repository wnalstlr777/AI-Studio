import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {characterStore} from './characters.js';
import {record,cleanName,collectProfile} from '../scripts/wow-profile.mjs';
import {economy,growth,professionName,professionCraftBadges} from '../games/character-analysis.js';

const now = Date.now();
const p={name:'테스트',level:20,at:new Date(now).toISOString(),job:'전사',stats:{health:200},
  groups:[],equipment:[{slot:'HEAD',name:'투구',item:2,enchants:[]}],
  professions:[{name:'연금술',rank:275,recipes:['주괴','변환식: 금속']}]};
test('KST history replaces intraday samples, separates midnight, preserves changes',()=>{
  const old={...p,at:'2026-01-01T14:59:00Z',level:19,stats:{health:170},
    equipment:[{slot:'HEAD',name:'모자',item:1,enchants:[{key:1}]}]};
  const next={...p,at:'2026-01-01T15:00:00Z'};
  const saved=record(record(record(null,old),next),next);
  assert.equal(saved.days.length,2);
  assert.equal(saved.days[0].professions[0].recipes,undefined);
  assert.match(growth(next,old).join(' '),/모자 → 투구.*마법부여.*생명력 \+30/);
  assert.throws(()=>record(saved,old));
});
test('private store survives restart, refresh failure, main change and removal',async()=>{
  const db=new DatabaseSync(':memory:');
  const store=characterStore(db,async()=>p);
  await store.command({action:'register',name:p.name});
  await store.command({action:'main',name:p.name});
  await store.command({action:'craft',name:p.name,group:'shared'});
  const restored=characterStore(db,async()=>{throw Error();});
  await assert.rejects(restored.command({action:'refresh',name:p.name}));
  const state=await restored.command({action:'list'});
  assert.equal(state.main,p.name);
  const profile=state.profiles.find(r=>r.name===p.name);
  assert.ok(profile.failedAt && profile.crafts.shared && profile.days[0].level===20);
  assert.equal((await restored.command({action:'remove',name:p.name})).main,'잠만 요');
  db.close();
});
test('known recipes, minimum skill, stale prices and shared cooldown',()=>{
  const rows=['주괴','금속','미습득','상급'].map((name,id)=>({id,name,rank:id===3?300:275,
    daily:100+id,monthly:3000+30*id,skill:'연금술',group:'shared',hours:47}));
  const feed={observedAt:p.at,houseId:1,cooldown:{rows,history:[]}};
  const profile={...record(null,p),crafts:{shared:now}};
  const [analysis]=economy([profile],feed,now);
  assert.equal(analysis.daily,101);
  assert.equal(analysis.monthly,3030);
  assert.ok(analysis.rows.every(r=>r.waiting));
  assert.match(analysis.tasks.join(' '),/275 → 300/);
  assert.equal(economy([profile],feed,now+86400000*2)[0].daily,null);
});
test('invalid names and unrelated or incomplete Blizzard responses are rejected',async()=>{
  for (const name of ['','../../','a?b','//example.org']) assert.throws(()=>cleanName(name));
  await assert.rejects(collectProfile('잠만 요',async()=>Response.json({level:55})));
});

import {wowAccount} from './wow-account.js';
const config={WOW_BLIZZARD_CLIENT_ID:'test',WOW_BLIZZARD_CLIENT_SECRET:'not-a-real-key',
  WOW_REDIRECT_URI:'https://private.example/oauth/battle-net/callback'};
const self='https://kr.api.blizzard.com/profile/user/wow?namespace=profile-forever-kr';
const sample={_links:{self:{href:self}},wow_accounts:[{characters:[{name:'테스트',id:12}]}]};
const token=async(url,opts)=>{
  assert.equal(url,'https://oauth.battle.net/token');
  assert.equal(opts.body.get('grant_type'),'authorization_code');
  assert.equal(opts.body.get('redirect_uri'),config.WOW_REDIRECT_URI);
  return Response.json({access_token:'private-test-token',refresh_token:'never-store',expires_in:7200,scope:'wow.profile'});
};
async function visit(a,url,cookie) {
  const res={headers:{},setHeader(k,v){this.headers[k]=v;},writeHead(code){this.code=code;},end(t){this.text=t;}};
  const u=new URL(url);
  await a.handle({url:u.pathname+u.search,headers:{cookie},method:'GET'},res);
  return res;
}
async function consent(a) {
  const start=a.command('link');
  const res=await visit(a,start);
  assert.equal(res.code,303);
  assert.equal((await visit(a,start)).code,400);
  const redirect=new URL(res.headers.Location);
  assert.equal(redirect.origin,'https://oauth.battle.net');
  assert.equal(redirect.searchParams.get('scope'),'wow.profile');
  const cookie=res.headers['Set-Cookie'].split(';')[0];
  const url=config.WOW_REDIRECT_URI+'?code=mock&state='+redirect.searchParams.get('state');
  assert.equal((await visit(a,url)).code,400);
  assert.equal((await visit(a,url+'x',cookie)).code,400);
  assert.equal((await visit(a,url,cookie)).code,200);
  assert.equal((await visit(a,url,cookie)).code,400);
  await new Promise(resolve=>setImmediate(resolve));
}
test('authorization code is browser-bound, automatic discovery uses private storage and disconnect invalidates pending writes',async()=>{
  const db=new DatabaseSync(':memory:');
  let wait,release;
  const store=characterStore(db,async(name,request,date,uid)=>{
    assert.ok(uid);
    if (wait) await wait;
    return {...p,name,race:'인간'};
  });
  const data=structuredClone(sample);
  const a=wowAccount(store,config,token,t=>async(path,kind,locale)=>{
    assert.equal(t,'private-test-token');
    assert.deepEqual([path,kind,locale],['/profile/user/wow','profile','ko_KR']);
    return Response.json(data);
  });
  await consent(a);
  assert.equal(a.status().state,'linked');
  data.wow_accounts.push({characters:[{id:13,name:'부캐'}]});
  await a.sync(true);
  assert.equal(a.status().verified,2);
  const list=()=>store.command({action:'list'});
  assert.equal((await list()).profiles.length,2);
  assert.doesNotMatch(JSON.stringify([a.status(),await list()]),/private-test-token|never-store/);
  wait=new Promise(resolve=>{release=resolve;});
  data.wow_accounts[0].characters.unshift({name:'추가',id:14});
  const run=a.sync(true);
  await new Promise(resolve=>setImmediate(resolve));
  a.command('unlink');
  release();
  await run;
  assert.equal(a.status().state,'offline');
  assert.equal((await list()).profiles.length,2);
  db.close();
});
test('wrong namespace, empty, denied and expired accounts cannot register characters',async()=>{
  for (const [response,state] of [[{...sample,_links:{self:{href:self.replace('forever','classic')}}},'unverified'],
    [{...sample,wow_accounts:[]},'empty'],[401,'expired'],[403,'denied'],[404,'denied']]) {
    let count=0;
    const a=wowAccount({importCharacter(){count++;}},config,token,()=>async()=>{
      if (typeof response==='number') throw Error('Blizzard HTTP '+response+' at /profile/user/wow');
      return Response.json(response);
    });
    await consent(a);
    assert.equal(a.status().state,state);
    assert.equal(count,0);
  }
  assert.equal(wowAccount({},{}),null);
  assert.equal(wowAccount({},{...config,WOW_REDIRECT_URI:'http://bad.example/oauth/battle-net/callback'}),null);
  await assert.rejects(collectProfile('테스트',async()=>Response.json({id:9,level:60,character_class:{name:'사제'},
    _links:{self:{href:'https://kr.api.blizzard.com/profile/wow/character/테스트'}}}),new Date(),12),/profile/);
});

test('Forever roster resolves separate surnames and trusted full-name links without losing character identity',async()=>{
  const {roster}=await import('../scripts/wow-authorization.mjs');
  const {rosterName,rosterSlug}=await import('../scripts/wow-profile.mjs');
  const href='https://kr.api.blizzard.com/profile/wow/character/'+encodeURIComponent('테스트-계정')+'?namespace=profile-forever-kr';
  const entry={name:'테스트',surname:'계정',id:12,character:{href}};
  assert.equal(rosterName(entry),'테스트 계정');
  assert.equal(rosterName({...entry,name:'테스트 계정'}),'테스트 계정');
  assert.equal(rosterName({...entry,surname:undefined}),'테스트 계정');
  assert.equal(rosterName({...entry,surname:undefined,character:{href:href.replace('forever','classic')}}),'테스트');
  assert.equal(rosterSlug(entry),encodeURIComponent('테스트-계정'));
  assert.equal(rosterSlug({...entry,character:{href:href.replace('kr.api.blizzard.com','example.com')}}),undefined);
  assert.equal(rosterSlug({...entry,surname:'다른이름'}),undefined);
  const data=structuredClone(sample);
  data.wow_accounts[0].characters=[entry,{name:'테스트',surname:'다른이름',id:13}];
  assert.deepEqual([...roster(data)],[['테스트 계정',12],['테스트 다른이름',13]]);
  const requests=[];
  await assert.rejects(collectProfile(rosterName(entry),async path=>{
    requests.push(decodeURIComponent(path));
    return Response.json({id:99,level:60,character_class:{name:'사제'},_links:{self:{href}}});
  },new Date(),entry.id,rosterSlug(entry)),/profile/);
  assert.deepEqual(requests,['/profile/wow/character/테스트-계정']);
});

test('cooldown recipes use learned names and salt device evidence without assuming tool ownership',()=>{
  const rows=[
    {id:12360,name:'아케이나이트 주괴',skill:'연금술',rank:275,group:'transmute-310',hours:47,daily:100,monthly:3000},
    {id:15409,name:'정제된 깊은바다 소금',skill:'가죽세공',rank:250,group:'salt-shaker-791',hours:71,daily:200,monthly:6000},
    {id:14342,name:'달빛 옷감',skill:'재봉술',rank:230,group:'mooncloth',hours:95,daily:300,monthly:9000}
  ];
  const snapshot={...p,professions:[
    {name:'연금술',rank:275,recipes:['변환: 아케이나이트']},
    {name:'가죽세공',rank:250,recipes:[]},
    {name:'재봉술',rank:230,recipes:null}
  ]};
  const feed={observedAt:p.at,houseId:1,cooldown:{rows,history:[]}};
  const profile=record(null,snapshot);
  const before=economy([profile],feed,now)[0];
  assert.equal(before.rows.find(r=>r.id===12360).ready,true);
  assert.equal(before.rows.find(r=>r.id===15409).ready,false);
  assert.match(before.rows.find(r=>r.id===15409).status,/정제기 확인/);
  assert.match(before.rows.find(r=>r.id===14342).status,/제작법 미제공/);
  const after=economy([{...profile,crafts:{'salt-shaker-791':now-1000}}],feed,now)[0];
  assert.equal(after.rows.find(r=>r.id===15409).ready,true);
  assert.equal(after.rows.find(r=>r.id===15409).waiting,true);
  assert.equal(after.daily,300);
  assert.equal(economy([{...profile,days:[{...snapshot,professions:[{name:'가죽세공',rank:249,recipes:[]}]}],crafts:{'salt-shaker-791':now-1000}}],feed,now)[0].rows.find(r=>r.id===15409).ready,false);
});
test('English profession names and recipes match Korean cooldown rows and display properly qualified badges',()=>{
  const rows=[
    {id:14342,name:'달빛 옷감',skill:'재봉술',rank:230,group:'mooncloth',hours:95,daily:300,monthly:9000},
    {id:15409,name:'정제된 깊은바다 소금',skill:'가죽세공',rank:250,group:'salt-shaker-791',hours:71,daily:200,monthly:6000},
    {id:12360,name:'아케이나이트 주괴',skill:'연금술',rank:275,group:'transmute-310',hours:47,daily:100,monthly:3000}
  ];
  const snapshot={...p,professions:[
    {name:'Tailoring',rank:230,recipes:['Mooncloth']},
    {name:'Leatherworking',rank:250,recipes:[]},
    {name:'Alchemy',rank:275,recipes:['Transmute: Arcanite']},
    {name:'First Aid',rank:75,recipes:[]}
  ]};
  const feed={observedAt:p.at,houseId:1,cooldown:{rows,history:[]}};
  const data=economy([record(null,snapshot)],feed,now)[0];
  assert.equal(professionName('Leatherworking'),'가죽세공');
  assert.equal(professionName('First Aid'),'응급치료');
  assert.equal(data.rows.find(r=>r.id===14342).ready,true);
  assert.equal(data.rows.find(r=>r.id===12360).ready,true);
  assert.equal(data.rows.find(r=>r.id===15409).rankNow,250);
  assert.equal(data.rows.find(r=>r.id===15409).ready,false);
  const badges=professionCraftBadges(snapshot.professions[1],data.rows);
  assert.equal(badges[0].label,'정제된 깊은바다 소금 제작 가능');
  assert.match(badges[0].detail,/정제기 필요/);
  assert.equal(professionCraftBadges({...snapshot.professions[1],rank:249},data.rows).length,0);
  assert.equal(professionCraftBadges(snapshot.professions[3],data.rows).length,0);
});
