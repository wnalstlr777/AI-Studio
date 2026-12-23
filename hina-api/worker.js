import {DurableObject} from 'cloudflare:workers';
import {client,authorizedClient} from '../scripts/battle-net.mjs';
import {collectProfile,rosterSlug,record,publicName} from '../scripts/wow-profile.mjs';
import {exchangeCode,loginUrl,path,roster} from '../scripts/wow-authorization.mjs';

const origin='https://hina-api.wnalstlr777.workers.dev';
const callback='/oauth/battle-net/callback';
const dashboard='https://wnalstlr777.github.io';
const pages='https://wnalstlr777.github.io/AI-Studio';
const game=state=>pages+'/?wow='+state+'#wow-characters';
const go=location=>new Response(null,{status:303,headers:{...headers,Location:location}});
const cookie='__Host-hina';
const random=()=>crypto.randomUUID()+crypto.randomUUID();
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff','Cross-Origin-Opener-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; img-src 'self' https://render.worldofwarcraft.com; style-src 'self' 'unsafe-inline'"};
const json=(data,status=200)=>Response.json(data,{headers,status});
const redirect=(location,key='',ttl=0)=>new Response(null,{status:303,headers:{...headers,Location:location,
  'Set-Cookie':cookie+'='+key+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+ttl}});
const privateObject=(env,key)=>env.PRIVATE.get(env.PRIVATE.idFromName(key));
const codeOf=e=>Number(/^Blizzard HTTP (\d+) /.exec(e.message)?.[1])||undefined;
const hour=3600000;

// Session objects hold expiring grants. A separate storage object per verified
// character ID keeps KST history available after a fresh consent.
export class PrivateRoster extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.db=ctx.storage;
  }
  // Fixed public fixture only. Single-flight, cached across callers and isolates.
  async checkPublic() {
    const prior=await this.db.get('check');
    if (prior && Date.now()-prior.at<hour) return prior;
    if (!this.checking) this.checking=(async()=>{
      const check={at:Date.now(),codes:{},valid:false};
      try {
        const request=await client(this.env.WOW_CLIENT_ID,this.env.WOW_CLIENT_SECRET);
        await collectProfile(publicName,async (...args)=>{
          const key=args[0].split('/')[5]??'summary';
          try {
            const response=await request(...args);
            check.codes[key]=response.status;
            return response;
          } catch(e) {check.codes[key]=codeOf(e)??0;throw e;}
        });
        check.valid=true;
      } catch { /* Never expose Battle.net response bodies. */ }
      await this.db.put('check',check);
      return check;
    })().finally(()=>{this.checking=null;});
    return this.checking;
  }
  async start(state,pair='',inGame=false,relay=false) {
    const until=Date.now()+600000;
    await this.db.put('pending',{state,until,pair,inGame,relay});
    await this.db.setAlarm(until);
  }
  async consume(state) {
    return this.db.transaction(async txn=>{
      const p=await txn.get('pending');
      if (!p || p.until<Date.now() || state!==p.state) return false;
      await txn.delete('pending');
      return p;
    });
  }
  async close() {
    await this.db.deleteAlarm();
    await this.db.deleteAll();
  }
  async open(grant) {
    const until=Date.now()+(grant.expires_in-30)*1000;
    await this.db.put('grant',{token:grant.access_token,until});
    await this.db.setAlarm(until);
    await this.discover();
  }
  async grant() {
    const g=await this.db.get('grant');
    if (g && g.until>Date.now()) return g;
    await this.close();
  }
  discover(manual=false) {
    return this.discovering??=this.loadRoster(manual).finally(()=>{this.discovering=null;});
  }
  async loadRoster(manual) {
    const g=await this.grant();
    if (!g) return;
    let http;
    try {
      const response=await authorizedClient(g.token)(path,'profile','ko_KR');
      http=response.status;
      const data=await response.json();
      const members=roster(data);
      const entries=[];
      const summaries=[];
      for (const account of data.wow_accounts) {
        if (!Number.isSafeInteger(account.id) || account.id<=0) throw Error('account');
        const chars=new Map(account.characters.map(c=>[c.id,c]));
        for (const [name,id] of members) if (chars.has(id)) {
          const c=chars.get(id);
          entries.push([name,id,account.id,rosterSlug(c)]);
          summaries.push({name,classId:c.playable_class?.id,job:c.playable_class?.name,race:c.playable_race?.name,level:c.level});
        }
      }
      if (!await this.grant()) return;
      const previous=manual?[]:await this.db.get('missing')??[];
      const missing=previous.filter(key=>entries.some(entry=>JSON.stringify(entry)===key));
      const queue=entries.filter(entry=>!missing.includes(JSON.stringify(entry)));
      const errors=entries.filter(entry=>!queue.includes(entry)).map(([name])=>({name,stage:'기본 정보',http:404}));
      this.request=null;
      const now=Date.now();
      await this.db.put({entries,summaries,queue,missing,status:{http,listState:'ready',
        state:queue.length?'syncing':'unavailable',total:entries.length,verified:0,errors,started:now,at:now}});
      await this.db.setAlarm(Math.min(g.until,now+(queue.length?50:6*hour)));
    } catch(e) {
      http??=codeOf(e);
      await this.db.delete(['grant','entries','queue']);
      await this.db.put('status',{http,state:e.state??(http===401?'expired':'unverified')});
      await this.db.setAlarm(Date.now()+600000);
    }
  }
  // These methods are reachable only by internal Durable Object RPC.
  async save(snapshot) {
    const previous=await this.db.get('profile');
    // This object is keyed by the verified account and character IDs, so an
    // improved full-name mapping must not discard the same character's history.
    const next=record(previous?{...previous,name:snapshot.name}:null,snapshot);
    if (previous?.crafts) next.crafts=previous.crafts;
    await this.db.put('profile',next);
  }
  async read() { return this.db.get('profile'); }
  async craft(group,undo) {
    const p=await this.read();
    if (!p || !/^[a-z0-9-]{1,50}$/.test(group)) return;
    p.crafts??={};
    if (undo) delete p.crafts[group];
    else p.crafts[group]=Date.now();
    await this.db.put('profile',p);
  }
  character(id,owner) { return privateObject(this.env,'kr-forever-character:'+owner+':'+id); }
  async alarm() { await this.advance(true); }
  async advance(scheduled=false) {
    if (this.running) return;
    this.running=true;
    try {
      const g=await this.grant();
      if (!g) return;
      const queue=await this.db.get('queue');
      if (!queue?.length) {
        if (scheduled) {
          const next=((await this.db.get('status'))?.at??0)+6*hour;
          if (Date.now()>=next) await this.discover();
          else await this.db.setAlarm(Math.min(g.until,next));
        }
        return;
      }
      const status=await this.db.get('status');
      status.errors??=[];
      // Only alarms consume the queue. A watchdog cannot retry a stalled batch forever.
      if (Date.now()-(status.started??0)>Math.max(120000,status.total*95000)) {
        await this.db.put({queue:[],status:{...status,state:'paused',at:Date.now()}});
        await this.db.setAlarm(Math.min(g.until,Date.now()+6*hour));
        return;
      }
      await this.db.setAlarm(Math.min(g.until,Date.now()+90000));
      const entry=queue.shift();
      const [name,id,owner,slug]=entry;
      let stage='앱 인증';
      try {
        const request=this.request??=await client(this.env.WOW_CLIENT_ID,this.env.WOW_CLIENT_SECRET);
        stage='기본 정보';
        const p=await collectProfile(name,async (url,...args)=>{
          try {return await request(url,...args);}
          catch(e) {
            stage=({equipment:'장비',statistics:'능력치',professions:'전문기술',specializations:'특성'})[url.split('/').at(-1)]??'기본 정보';
            throw e;
          }
        },new Date(),id,slug,(await this.character(id,owner).read())?.days?.at(-1)?.equipment??[]);
        if (!await this.grant()) return;
        stage='성장 기록 저장';
        await this.character(id,owner).save(p);
        status.verified++;
      } catch(e) {
        if (stage==='기본 정보' && codeOf(e)===404) {
          const missing=await this.db.get('missing')??[];
          await this.db.put('missing',[...new Set([...missing,JSON.stringify(entry)])]);
        }
        status.errors.push({name,stage:({identity:'캐릭터 ID',profile:'프로필 일치',statistics:'능력치'})[e.message]??stage,http:codeOf(e)});
      }
      if (!await this.grant()) return;
      status.at=Date.now();
      if (!queue.length) status.state=status.verified===status.total?'linked':
        status.errors.every(e=>e.http===404)?'unavailable':
        status.errors.every(e=>e.http===501)?'unsupported':'partial';
      await this.db.put({queue,status});
      await this.db.setAlarm(Math.min(g.until,Date.now()+(queue.length?500:6*hour)));
    } finally { this.running=false; }
  }
  async pairTo(key) {
    const pending=await this.consume('pair');
    if (!pending) return false;
    await this.db.put('target',key);
    await this.db.setAlarm(Date.now()+86400000);
    return true;
  }
  async target() {return this.db.get('target');}
  async initLink(challenge) {
    await this.db.put('challenge',challenge);
    await this.db.setAlarm(Date.now()+86400000);
  }
  async challenge() {return this.db.get('challenge');}
  async command({action,name,group,undo}) {
    let status=await this.db.get('status');
    if (!status) return null;
    if (!await this.db.get('grant')) return {oauth:status,profiles:[]};
    if (!await this.grant()) return null;
    if (['sync','refresh'].includes(action) && status.state!=='syncing' && Date.now()-(status.at??0)>10000) {
      await this.discover(true);
      return this.command({action:'list'});
    }
    const entries=await this.db.get('entries')??[];
    const members=new Map(entries.map(([key,id,owner])=>[key,{id,owner}]));
    const id=members.get(name);
    if (action==='main' && id) await this.db.put('main',name);
    if (action==='craft' && id && typeof group==='string') await this.character(id.id,id.owner).craft(group,undo);
    const profiles=[];
    for (const [expected,uid,owner] of entries) {
      try {
        const p=await this.character(uid,owner).read();
        if (p?.name===expected) profiles.push(p);
      } catch {
        status.state='partial';
        status.errors??=[];
        status.errors.push({name:expected,stage:'저장 기록 읽기'});
      }
    }
    const main=await this.db.get('main');
    const summaries=await this.db.get('summaries')??entries.map(([name])=>({name}));
    return {oauth:status,profiles,summaries,main:members.has(main)?main:members.has(publicName)?publicName:profiles[0]?.name};
  }
}

function message(status,text) {
  return new Response(text,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
}

// The dashboard receives only a one-use pairing challenge. Both session
// identifiers are HttpOnly and the dashboard cookie is partitioned by top site.
async function panel(req,env) {
  if (req.headers.get('Origin')!==dashboard) return json({},403);
  const h={...headers,'Access-Control-Allow-Origin':dashboard,'Access-Control-Allow-Credentials':'true',
    'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST','Vary':'Origin'};
  if (req.method==='OPTIONS') return new Response(null,{status:204,headers:h});
  const out=(data,status=200)=>Response.json(data,{status,headers:h});
  if (req.method!=='POST' || req.headers.get('Content-Type')!=='application/json') return out({},403);
  const body=await req.text();
  if (body.length>1024) return out({},413);
  const data=JSON.parse(body);
  const setCookie=(key,age)=>h['Set-Cookie']='__Host-hina-panel='+key+'; Secure; HttpOnly; SameSite=None; Partitioned; Path=/; Max-Age='+age;
  if (data.action==='begin') {
    const k=random(),pair=random();
    await privateObject(env,'panel:'+k).initLink(pair);
    await privateObject(env,'pair:'+pair).start('pair');
    setCookie(k,86400);
    return out({pair});
  }
  const k=req.headers.get('Cookie')?.match(/(?:^|; *)__Host-hina-panel=([a-f0-9-]{72})(?:;|$)/)?.[1];
  const pair=k && await privateObject(env,'panel:'+k).challenge();
  if (!pair) return out({},401);
  if (data.action==='probe') return out({ready:data.pair===pair});
  const binding=privateObject(env,'pair:'+pair);
  const key=await binding.target();
  if (!key) return out({},401);
  const session=privateObject(env,'session:'+key);
  if (data.action==='unlink') {
    await session.close();
    await binding.close();
    await privateObject(env,'panel:'+k).close();
    setCookie('',0);
    return out({});
  }
  const result=await session.command(data);
  return result?out({...result,worker:true}):out({},401);
}

async function route(req,env) {
  const url=new URL(req.url);
  const p=url.pathname;
  const configured=!!(env.WOW_CLIENT_ID && env.WOW_CLIENT_SECRET && env.WOW_REDIRECT_URI===origin+callback);
  if (p==='/health') return Response.json({service:'hina-api',configured},{status:configured?200:503,
    headers:{...headers,'Access-Control-Allow-Origin':'https://wnalstlr777.github.io'}});
  if (req.method==='GET' && (p==='/connect' || p==='/complete' || p==='/' || p.endsWith('.css') || p.endsWith('.js'))) {
    if (p==='/') url.pathname='/index.html';
    if (p==='/connect' || p==='/complete') url.pathname='/connect.html';
    const asset=await env.ASSETS.fetch(url);
    const result=new Response(asset.body,asset);
    for (const [k,v] of Object.entries(headers)) result.headers.set(k,v);
    // A no-referrer document sends Origin: null on a form POST. Keep the
    // origin for our own forms only, never for cross-site authorization.
    if (p==='/connect') result.headers.set('Cross-Origin-Opener-Policy','unsafe-none');
    if (p==='/' || p==='/connect') result.headers.set('Referrer-Policy','same-origin');
    return result;
  }
  if (req.method==='GET' && ['/games/wow-daily.json','/games/wow-bis.json'].includes(p)) {
    const feed=await fetch(pages+p,{redirect:'manual'});
    return feed.ok?new Response(feed.body,{headers:{...headers,'Content-Type':'application/json'}}):json({},503);
  }
  if (!configured || url.origin!==origin) return message(503,'서버 설정을 확인해 주세요.');
  if (req.method==='GET' && p==='/health/profile')
    return json(await privateObject(env,'public-profile-check-v1').checkPublic());
  if (p==='/dashboard') {
    try { return await panel(req,env); }
    catch {
      return Response.json({error:'roster'},{status:503,headers:{...headers,
        'Access-Control-Allow-Origin':dashboard,'Access-Control-Allow-Credentials':'true'}});
    }
  }
  // A cross-site form POST cannot carry a SameSite=Lax login cookie.
  // Commit a first-party document before submitting to /connect. Never put
  // the one-use challenge in a URL, a browser log or a return parameter.
  if (p==='/handoff') {
    if (req.method!=='POST' || req.headers.get('Origin')!==dashboard) return message(403,'히나의 내 캐릭터에서 시작해 주세요.');
    const pair=(await req.formData()).get('pair');
    if (typeof pair!=='string' || !/^[a-f0-9-]{72}$/.test(pair)) return go(game('expired'));
    return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>히나 · 계정 확인</title><link rel="stylesheet" href="/account.css">
      <main><h1>Battle.net 계정 확인 중</h1>
      <p>기존 동의가 유효하면 히나의 내 캐릭터로 돌아갑니다.</p>
      <form action="/connect" method="post"><input type="hidden" name="pair" value="${pair}">
      <input type="hidden" name="mode" value="game"><button>계속하기</button></form>
      <a href="${game('cancelled')}">히나로 돌아가기</a></main><script src="/handoff.js"></script></html>`,
      {headers:{...headers,'Referrer-Policy':'same-origin','Content-Type':'text/html; charset=utf-8'}});
  }
  const key=req.headers.get('Cookie')?.match(/(?:^|; *)__Host-hina=([a-f0-9-]{72})(?:;|$)/)?.[1];
  const session=key && privateObject(env,'session:'+key);
  if (req.method==='GET' && p===callback) {
    const pending=session && await session.consume(url.searchParams.get('state'));
    if (!pending)
      return message(400,'로그인 요청이 만료됐거나 쿠키를 확인하지 못했습니다. 같은 브라우저에서 히나 첫 화면으로 돌아가 다시 로그인하세요.');
    const code=url.searchParams.get('code');
    if (!code || url.searchParams.has('error')) return redirect(pending.inGame?game('denied'):'/?auth=denied');
    try {
      const grant=await exchangeCode(env.WOW_CLIENT_ID,env.WOW_CLIENT_SECRET,env.WOW_REDIRECT_URI,code);
      const next=random();
      await privateObject(env,'session:'+next).open(grant);
      const paired=pending.pair && await privateObject(env,'pair:'+pending.pair).pairTo(next);
      const dest=pending.inGame?game(paired?'return':'expired'):(pending.pair || pending.relay)?'/complete':'/';
      return redirect(dest,next,Math.floor(grant.expires_in));
    } catch { return redirect(pending.inGame?game('exchange'):'/?auth=error'); }
  }
  if (req.method!=='POST' || req.headers.get('Origin')!==origin)
    return message(403,'로그인 요청 출처를 확인하지 못했습니다. 기본 브라우저에서 히나 첫 화면을 새로고침한 뒤 다시 시도하세요.');
  if (p==='/resume') {
    if (!session || !await session.grant()) return json({},401);
    const {pair}=await req.json();
    if (typeof pair!=='string' || !/^[a-f0-9-]{72}$/.test(pair)) return json({},400);
    if (!await privateObject(env,'pair:'+pair).pairTo(key)) return json({},409);
    return json({linked:true});
  }
  if (p==='/login' || p==='/connect') {
    let pair='',inGame=false;
    if (p==='/connect') {
      const form=await req.formData();
      pair=form.get('pair');
      inGame=form.get('mode')==='game';
      if (typeof pair!=='string' || !/^[a-f0-9-]{72}$/.test(pair)) return json({},400);
      if (session && await session.grant()) {
        if (!await privateObject(env,'pair:'+pair).pairTo(key)) return inGame?go(game('expired')):message(400,'연결 요청이 만료되었습니다.');
        return go(inGame?game('return'):'/complete');
      }
    }
    if (session) await session.close();
    const next=random(),state=random();
    await privateObject(env,'session:'+next).start(state,pair,inGame,p==='/login' && url.searchParams.get('relay')==='1');
    return redirect(loginUrl(env.WOW_CLIENT_ID,env.WOW_REDIRECT_URI,state).href,next,600);
  }
  if (p==='/unlink') {
    if (session) await session.close();
    return redirect('/');
  }
  if (p!=='/characters' || !session || req.headers.get('Content-Type')!=='application/json') return json({},401);
  if (+req.headers.get('Content-Length')>1024) return json({},413);
  const body=await req.text();
  if (body.length>1024) return json({},413);
  const command=JSON.parse(body);
  if (command.action==='unlink') {
    await session.close();
    return Response.json({},{headers:{...headers,'Set-Cookie':cookie+'=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'}});
  }
  const result=await session.command(command);
  return result?json({...result,worker:true}):json({},401);
}
export default {async fetch(req,env) {
  try {return await route(req,env);} catch {return message(503,'연결을 완료하지 못했습니다. 잠시 후 히나 첫 화면에서 다시 시도하세요.');}
}};
