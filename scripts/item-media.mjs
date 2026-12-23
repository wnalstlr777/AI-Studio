// Public KR static assets only. Cache results, including short-lived misses,
// separately from expiring credentials and private character histories.
const cache=new Map();
const day=86400000;
export function itemMedia(id,request) {
  if (!Number.isSafeInteger(id)||id<=0) return Promise.resolve();
  const hit=cache.get(id);
  if (hit?.until>Date.now()) return hit.promise;
  const entry={until:Infinity};
  entry.promise=(async()=>{
    try {
      const body=await (await request('/data/wow/media/item/'+id,'static','ko_KR')).json();
      if (body.id!=null && body.id!==id) return;
      const icon=body.assets?.find(a=>a.key==='icon')?.value;
      if (/^https:\/\/render\.worldofwarcraft\.com\/[a-z0-9-]+\/icons\/\d+\/[a-z0-9_-]+\.jpg$/i.test(icon)) {
        entry.until=Date.now()+7*day;
        return icon;
      }
    } catch(e) {
      if (e.message?.startsWith('Blizzard HTTP 404 ')) entry.until=Date.now()+day;
    } finally {
      if (entry.until===Infinity) entry.until=Date.now()+60000;
    }
  })();
  if (cache.size>=1500) cache.delete(cache.keys().next().value);
  cache.set(id,entry);
  return entry.promise;
}
export async function attachMedia(rows,request,previous=[],key='item') {
  const old=new Map(previous.map(r=>[r[key],r]));
  const deadline=Date.now()+6000;
  const pending=[...rows];
  async function next() {
    while (pending.length) {
      const row=pending.shift(),id=row[key],prior=old.get(id);
      if (prior?.mediaUrl) {
        row.mediaUrl=prior.mediaUrl;
        row.mediaAt=prior.mediaAt;
        if (Date.now()-prior.mediaAt<7*day) continue;
      }
      if (Date.now()>=deadline) continue;
      let timer;
      const url=await Promise.race([itemMedia(id,request),new Promise(resolve=>{
        timer=setTimeout(resolve,deadline-Date.now());
      })]);
      clearTimeout(timer);
      if (url) {row.mediaUrl=url;row.mediaAt=Date.now();}
    }
  }
  await Promise.all(Array.from({length:3},next));
}
