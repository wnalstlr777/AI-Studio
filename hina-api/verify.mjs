import assert from 'node:assert/strict';
const origin='https://hina-api.wnalstlr777.workers.dev';
const post=path=>fetch(origin+path,{method:'POST',redirect:'manual',headers:{Origin:origin}});
for (let i=0;i<10;i++) {
  const res=await fetch(origin+'/health',{redirect:'manual'});
  if (res.ok && (await res.json().catch(()=>null))?.configured) break;
  if (i===9) throw Error('hina-api configuration unavailable');
  await new Promise(r=>setTimeout(r,3000));
}
assert.equal((await post('/characters')).status,401);
assert.equal((await fetch(origin+'/oauth/battle-net/callback')).status,400);
const start=await post('/login');
assert.equal(start.status,303);
const url=new URL(start.headers.get('location'));
assert.ok(url.origin==='https://oauth.battle.net' && url.pathname==='/authorize' &&
  url.searchParams.get('scope')==='wow.profile' && url.searchParams.get('response_type')==='code' &&
  url.searchParams.get('redirect_uri')===origin+'/oauth/battle-net/callback');
console.log('::notice::hina-api ready, private roster protected and Battle.net consent redirect verified');
const check=await fetch(origin+'/health/profile',{redirect:'manual',signal:AbortSignal.timeout(60000)});
if (check.ok) {
  const {valid,codes}=await check.json();
  const statuses=['summary','equipment','statistics','specializations','professions'].map(k=>k+' '+(Number(codes?.[k])||'n/a'));
  console.log('::notice title=Worker KR path::verified '+(valid===true)+' · '+statuses.join(', '));
} else console.log('::warning::Public KR check unavailable '+check.status);
