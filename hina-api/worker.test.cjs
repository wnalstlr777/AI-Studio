const {Miniflare}=require('miniflare');
const assert=require('node:assert/strict');
const test=require('node:test');
const origin='https://hina-api.wnalstlr777.workers.dev';
const redirect=origin+'/oauth/battle-net/callback';
const name='테스트';
const profile='/profile/wow/character/'+name;
const self=path=>({_links:{self:{href:'https://kr.api.blizzard.com'+encodeURI(path)+'?namespace=profile-forever-kr'}}});
test('private login, verified roster, KST history, replay and logout',async t=>{
  const mf=new Miniflare({workers:[{name:'hina-api',modules:true,scriptPath:__dirname+'/.wrangler/test/worker.js',compatibilityDate:'2026-06-01',
    compatibilityFlags:['nodejs_compat'],durableObjects:{PRIVATE:{className:'PrivateRoster',useSQLite:true}},
    bindings:{WOW_CLIENT_ID:'test',WOW_CLIENT_SECRET:'secret',WOW_REDIRECT_URI:redirect},
    outboundService:async req=>{
      const url=new URL(req.url);
      if (url.href==='https://oauth.battle.net/token') return Response.json({access_token:'test-bearer',expires_in:1800,scope:'wow.profile'});
      assert.equal(req.headers.get('authorization'),'Bearer test-bearer');
      assert.equal(url.searchParams.get('namespace'),'profile-forever-kr');
      const path=decodeURI(url.pathname);
      if (path==='/profile/user/wow') return Response.json({...self(path),id:55,wow_accounts:[{id:5,characters:[{name,id:12}]}]});
      if (path===profile) return Response.json({...self(path),id:12,level:60,race:{name:'인간'},character_class:{name:'성기사'}});
      return Response.json({character:{id:12},health:1500});
    }}]});
  t.after(()=>mf.dispose());
  const get=(path,key)=>mf.dispatchFetch(origin+path,{redirect:'manual',headers:{cookie:key||''}});
  const post=(path,cookie='',site=origin)=>mf.dispatchFetch(origin+path,{redirect:'manual',method:'POST',headers:{origin:site,cookie,'content-type':'application/json'},body:'{"action":"list"}'});
  const key=res=>res.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('/login','','https://other.example')).status,403);
  assert.equal((await post('/characters')).status,401);
  const begin=await post('/login');
  assert.equal(begin.status,303);
  const auth=new URL(begin.headers.get('location'));
  assert.equal(auth.origin,'https://oauth.battle.net');
  const cb='/oauth/battle-net/callback?code=test&state='+auth.searchParams.get('state');
  assert.equal((await get(cb)).status,400);
  assert.equal((await get(cb+'x',key(begin))).status,400);
  const completed=await get(cb,key(begin));
  assert.equal(completed.headers.get('location'),'/');
  assert.equal((await get(cb,key(begin))).status,400);
  const session=key(completed);
  assert.notEqual(session,key(begin));
  let result;
  for (let i=0;i<25;i++) {
    await new Promise(resolve=>setTimeout(resolve,100));
    result=await (await post('/characters',session)).json();
    if (result.oauth?.state!=='syncing') break;
  }
  assert.equal(result.oauth?.state,'linked',JSON.stringify(result.oauth));
  assert.equal(result.profiles[0].days[0].race,'인간');
  assert.doesNotMatch(JSON.stringify(result),/test-bearer|secret/);
  const site='https://wnalstlr777.github.io';
  const panel=(action,cookie='',source=site)=>mf.dispatchFetch(origin+'/dashboard',{method:'POST',redirect:'manual',
    headers:{origin:source,cookie,'content-type':'application/json'},body:JSON.stringify({action})});
  const created=await panel('begin');
  const {pair}=await created.json();
  const panelKey=key(created);
  assert.match(created.headers.get('set-cookie'),/HttpOnly.*Partitioned/);
  assert.equal((await panel('list',panelKey)).status,401);
  const link=()=>mf.dispatchFetch(origin+'/connect',{method:'POST',redirect:'manual',
    headers:{origin,cookie:session,'content-type':'application/x-www-form-urlencoded'},body:'pair='+pair});
  const resume=secret=>mf.dispatchFetch(origin+'/resume',{method:'POST',headers:{origin,cookie:secret,
    'content-type':'application/json'},body:JSON.stringify({pair})});
  assert.equal((await resume('')).status,401);
  assert.deepEqual(await (await resume(session)).json(),{linked:true});
  assert.equal((await resume(session)).status,409);
  assert.equal((await link()).status,400);
  assert.equal((await panel('list',panelKey,'https://other.example')).status,403);
  const response=await panel('list',panelKey);
  assert.equal(response.headers.get('access-control-allow-origin'),site);
  const connected=await response.json();
  assert.equal(connected.profiles[0].name,name);
  assert.equal(connected.summaries[0].name,name);
  assert.doesNotMatch(JSON.stringify(connected),/test-bearer|secret/);
  assert.equal((await panel('unlink',panelKey)).status,200);
  assert.equal((await panel('list',panelKey)).status,401);
  assert.equal((await post('/characters',session)).status,401);
});
