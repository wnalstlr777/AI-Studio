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
export function service(brain,{token,hook,origin=new URL(site).origin,interval=900000}) {
  if (!token || token.length<32 || token===hook) throw Error('별도 32자 이상 관리 토큰 필요');
  let next;
  function tick() {
    next=new Date(Date.now()+interval).toISOString();
    return brain.tick();
  }
  const server=createServer(async(req,res)=>{
    const reply=(status,data={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(data));};
    if (req.headers.origin && req.headers.origin!==origin) return reply(403);
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
    if (req.method==='OPTIONS') return reply(204);
    if (req.url==='/refresh' && req.method==='POST' && matches(req.headers.authorization,hook)) {
      brain.tick();
      return reply(202);
    }
    if (!matches(req.headers.authorization,token)) return reply(401);
    if (req.method==='GET' && req.url==='/state') return reply(200,{...brain.view(),next});
    if (req.method!=='POST' || req.headers['content-type']!=='application/json') return reply(400);
    try {
      let buf='';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        buf+=chunk;
        if (buf.length>24000) return reply(413);
      }
      const data=JSON.parse(buf);
      if (req.url==='/settings') {
        if (brain.pending.size) return reply(409);
        brain.configure(data);
        brain.tick();
      } else if (req.url==='/feedback') {
        brain.feedback(data.category,data.id,data.note);
      } else if (req.url==='/analyze') {
        if (brain.pending.has(data.category)) return reply(409);
        brain.queue(data.category,true);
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
  const brain=new Brain({file:HINA_DB,load,send:OPENAI_API_KEY?openAI(OPENAI_API_KEY):null});
  service(brain,{token:HINA_ADMIN_TOKEN,hook:HINA_HOOK_TOKEN,origin:HINA_ORIGIN})
    .listen(8787,process.env.HINA_BIND ?? '127.0.0.1');
}
