import {randomBytes} from 'node:crypto';
import {authorizedClient} from '../scripts/battle-net.mjs';
import {path,roster,loginUrl,exchangeCode} from '../scripts/wow-authorization.mjs';

const nonce=()=>randomBytes(32).toString('base64url');
const callback='/oauth/battle-net/callback';
const cookie='__Host-hina-wow';
const failure=state=>Object.assign(Error('account unavailable'),{state});

// One administrator per private BRAIN. No OAuth credentials in SQLite or Pages.
export function wowAccount(store,env=process.env,exchange=fetch,connect=authorizedClient) {
  const {WOW_BLIZZARD_CLIENT_ID:id,WOW_BLIZZARD_CLIENT_SECRET:secret,WOW_REDIRECT_URI:uri}=env;
  const target=URL.parse(uri);
  if (!id || !secret || target?.protocol!=='https:' || uri!==target.origin+callback) return null;
  let pending,session,epoch=0,info={state:'offline'};
  function reset(state) {
    epoch++;
    pending=session=null;
    info={state};
  }
  function status() {
    if (session && session.expires<=Date.now()) reset('expired');
    if (pending && pending.until<=Date.now()) reset('expired');
    return {...info};
  }
  async function sync(force=false) {
    status();
    const s=session;
    if (!s || s.busy || (!force && s.next>Date.now())) return;
    s.busy=true;
    s.next=Date.now()+3600000;
    let http;
    const active=()=>s===session && s.expires>Date.now();
    try {
      const response=await s.request(path,'profile','ko_KR');
      http=response.status;
      const entries=roster(await response.json());
      if (!active()) return;
      info={state:'syncing',http,total:entries.size,verified:0};
      for (const [name,uid] of entries) {
        if (!active()) return;
        try {
          await store.importCharacter(name,uid,s.request,active);
          if (active()) info.verified++;
        } catch { /* A private or missing character must not erase earlier snapshots. */ }
      }
      if (!active()) return;
      info.state=info.verified===entries.size?'linked':'partial';
      info.at=Date.now();
      s.next=Date.now()+(info.verified===entries.size?6:1)*3600000;
    } catch (e) {
      if (!active()) return;
      http??=Number(/^Blizzard HTTP (\d+) /.exec(e.message)?.[1])||undefined;
      if (http===401) reset('expired');
      else if (http===403 || http===404 || e.state) reset(e.state??'denied');
      else info={state:'retry'};
      info.http=http;
    } finally { s.busy=false; }
  }
  function command(action) {
    status();
    if (action==='unlink') reset('offline');
    if (action==='link') {
      reset('pending');
      pending={ticket:nonce(),until:Date.now()+120000};
      return target.origin+'/oauth/battle-net/start?ticket='+pending.ticket;
    }
    if (action==='sync') void sync(true);
  }
  async function handle(req,res) {
    const url=new URL(req.url,target.origin);
    const done=(code,text)=>{
      res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store',
        'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});
      res.end(text);
    };
    const fail=()=>done(400,'요청이 만료되었거나 유효하지 않습니다. 내 캐릭터에서 다시 시작하세요.');
    status();
    if (req.method!=='GET' || !pending) return fail();
    if (url.pathname==='/oauth/battle-net/start') {
      if (!pending.ticket || pending.ticket!==url.searchParams.get('ticket')) return fail();
      pending={state:nonce(),browser:nonce(),until:Date.now()+600000};
      res.setHeader('Set-Cookie',cookie+'='+pending.browser+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=600');
      const login=loginUrl(id,uri,pending.state);
      res.setHeader('Location',login.href);
      return done(303,'');
    }
    if (url.pathname!==callback || !pending.state || pending.state!==url.searchParams.get('state') ||
        !req.headers.cookie?.split(/; */).includes(cookie+'='+pending.browser)) return fail();
    pending=null;
    const version=epoch;
    res.setHeader('Set-Cookie',cookie+'=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    try {
      const code=url.searchParams.get('code');
      if (!code || url.searchParams.has('error')) throw failure('denied');
      const {access_token,expires_in}=await exchangeCode(id,secret,uri,code,exchange);
      if (version!==epoch) return fail();
      session={request:connect(access_token),expires:Date.now()+(expires_in-30)*1000,next:0};
      info={state:'syncing'};
      void sync();
      done(200,'동의가 완료되었습니다. 내 캐릭터로 돌아가 연동 상태를 확인하세요.');
    } catch {
      if (version===epoch) reset('denied');
      done(400,'계정 인증을 완료하지 못했습니다. 내 캐릭터에서 다시 시도하세요.');
    }
  }
  return {handle,command,status,sync};
}
