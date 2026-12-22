import {cleanName} from './wow-profile.mjs';
export const path='/profile/user/wow';

const failure=state=>Object.assign(Error('account unavailable'),{state});

export function roster(data) {
  const self=URL.parse(data?._links?.self?.href);
  if (self?.origin!=='https://kr.api.blizzard.com' || self.pathname!==path ||
      self.searchParams.get('namespace')!=='profile-forever-kr' ||
      !Array.isArray(data.wow_accounts)) throw failure('unverified');
  const byName=new Map();
  for (const account of data.wow_accounts) {
    if (!Array.isArray(account.characters)) throw failure('unverified');
    for (const c of account.characters) {
      const name=cleanName(c.name);
      if (!Number.isSafeInteger(c.id) || c.id<=0 || (byName.has(name) && byName.get(name)!==c.id))
        throw failure('unverified');
      byName.set(name,c.id);
    }
  }
  if (!byName.size) throw failure('empty');
  return byName;
}

export function loginUrl(client_id,redirect_uri,state) {
  const login=new URL('https://oauth.battle.net/authorize');
  login.search=new URLSearchParams({client_id,redirect_uri,response_type:'code',scope:'wow.profile',state});
  return login;
}
export async function exchangeCode(id,secret,redirect_uri,code,exchange=fetch) {
  const response=await exchange('https://oauth.battle.net/token',{method:'POST',redirect:'manual',
    signal:AbortSignal.timeout(20000),headers:{Authorization:'Basic '+btoa(id+':'+secret)},
    body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri})});
  if (!response.ok) throw failure('denied');
  const {access_token,expires_in,scope}=await response.json();
  if (typeof access_token!=='string' || !access_token || !Number.isFinite(expires_in) || expires_in<=30 ||
      (scope!=null && !String(scope).split(/\s+/).includes('wow.profile'))) throw failure('denied');
  return {access_token,expires_in};
}
