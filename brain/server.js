import {wowAccount} from './wow-account.js';
import {characterStore} from './characters.js';
import { collectApply } from '../scripts/house-api.mjs';
import { dayInKorea,shiftDay } from '../house/data.js';
import { Studio } from './studio.js';
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Brain } from './engine.js';
import { paths } from './facts.js';
import { openAI } from './responses.js';

const site='https://wnalstlr777.github.io/AI-Studio/';
export async function load(c) {
  const response=await fetch(new URL(paths[c],site),{redirect:'error',cache:'no-cache',signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw Error('feed');
  const data=await response.text();
  if (Buffer.byteLength(data)>4194304) throw Error('size');
  return JSON.parse(data);
}
function matches(value,key) {
  if (!key || key.length<32) return false;
  const a=Buffer.from(value ?? ''),b=Buffer.from('Bearer '+key);
  return a.length===b.length && timingSafeEqual(a,b);
}
export function service(brain,{token,hook,origin=new URL(site).origin,studio,characters=characterStore(brain.db),account=wowAccount(characters),interval=900000}) {
  if (!token || token.length<32 || token===hook) throw Error('별도 32자 이상 관리 토큰 필요');
  let next;
  function tick() {
    account?.sync().catch(()=>{});
    characters.tick().catch(()=>{});
    next=new Date(Date.now()+interval).toISOString();
    return studio?studio.tick():brain.tick();
  }
  const server=createServer(async(req,res)=>{
    const reply=(status,data={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(data));};
    if (account && req.url.startsWith('/oauth/battle-net/')) {
      try { return await account.handle(req,res); } catch { return reply(400); }
    }
    if (req.headers.origin && req.headers.origin!==origin) return reply(403);
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
    if (req.method==='OPTIONS') return reply(204);
    if (req.url==='/refresh' && req.method==='POST' && matches(req.headers.authorization,hook)) {
      if (studio) studio.tick(true); else brain.tick();
      return reply(202);
    }
    if (!matches(req.headers.authorization,token)) return reply(401);
    if (req.method==='GET' && req.url==='/state') return reply(200,{...brain.view(),next,studio:studio?.view()});
    if (req.method!=='POST' || req.headers['content-type']!=='application/json') return reply(400);
    try {
      let buf='';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        buf+=chunk;
        if (buf.length>24000) return reply(413);
      }
      const data=JSON.parse(buf);
      if (req.url==='/characters') {
        const special=['link','unlink','sync'].includes(data.action);
        if (special && !account) return reply(409);
        const login=special ? account.command(data.action) : undefined;
        const roster=await characters.command(special?{action:'list'}:data);
        return reply(200,{...roster,oauth:account?.status(),login});
      }
      if (studio && req.url==='/studio') {
        if (data.action==='direct') studio.direct(data.instruction);
        else if (data.action==='decide') studio.decide(data);
        else if (data.action==='evaluate') studio.evaluate(data);
        else if (data.action==='refresh') {
          if (!studio.enabled(data.agent)) return reply(409);
          studio.enqueue(data.agent).then(()=>studio.tick());
        } else if (data.action==='policy') studio.configure(data.policy);
        else return reply(400);
      } else if (req.url==='/settings') {
        if (brain.pending.size) return reply(409);
        brain.configure(data);
        if (studio) studio.tick(true); else brain.tick();
      } else if (req.url==='/feedback') {
        brain.feedback(data.category,data.id,data.note);
      } else if (req.url==='/analyze') {
        if (brain.pending.has(data.category)) return reply(409);
        if (studio) {
          if (!['GAME','HOUSE'].includes(data.category)) return reply(400);
          studio.enqueue(data.category==='GAME'?'market':'estate',true).then(()=>studio.tick());
        } else brain.queue(data.category,true);
      } else return reply(404);
      reply(202);
    } catch {reply(400);}
  });
  server.once('listening',()=>{
    tick();
    const timer=setInterval(tick,interval);
    server.once('close',()=>clearInterval(timer));
  });
  return server;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  const {OPENAI_API_KEY,HINA_DB,HINA_ADMIN_TOKEN,HINA_HOOK_TOKEN,HINA_ORIGIN}=process.env;
  if (!HINA_DB) throw Error('HINA_DB 경로 필요');
  const brain=new Brain({file:HINA_DB,load:async c=>{
    const feed=await load(c);
    if (c!=='HOUSE'||!process.env.DATA_GO_KR_API_KEY) return feed;
    const regions=brain.settings().profile.areas.split(/[,\s]+/).filter(k=>k.length>=2&&!['서울','서울특별시'].includes(k)).slice(0,5);
    if (!regions.length) return feed;
    const key=JSON.stringify([feed.updatedAt,regions]);
    let extra=studio.q.get('regional');
    if (extra?.key!==key) {
      try {
        const since=shiftDay(dayInKorea(),-35);
        const timeout=AbortSignal.timeout(30000);
        const results=await Promise.all(['applyhome','random'].map(k=>collectApply(k,since,regions,timeout)));
        extra={key,notices:results.flatMap(r=>r.notices).filter(r=>!/^서울/.test(r.area))};
        studio.q.set('regional',extra);
      } catch {
        feed.sources.regional={status:'failed'};
        return feed;
      }
    }
    const ids=new Set(feed.notices.map(n=>n.id));
    feed.notices.push(...extra.notices.filter(n=>!ids.has(n.id)));
    return feed;
  },send:OPENAI_API_KEY?openAI(OPENAI_API_KEY):null});
  const projects=process.env.HINA_PROJECTS?.split(',').map(s=>s.trim()).filter(Boolean).slice(0,8);
  const studio=new Studio(brain,projects?.length?{projects}:{});
  service(brain,{studio,interval:60000,token:HINA_ADMIN_TOKEN,hook:HINA_HOOK_TOKEN,origin:HINA_ORIGIN})
    .listen(8787,process.env.HINA_BIND ?? '127.0.0.1');
}
