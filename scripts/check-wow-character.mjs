import { readFile, appendFile } from 'node:fs/promises';
import { compileFunction } from 'node:vm';

// The collector has no exported OAuth client. Reuse its trusted local source
// verbatim, stopping before any auction work. Never compile remote data.
async function client() {
  const source = await readFile(new URL('./refresh-wow-market.mjs',import.meta.url),'utf8');
  function section(from,to) {
    const start = source.indexOf(from);
    const end = source.indexOf(to,start);
    if (start < 0 || end <= start || source.indexOf(from,start+1) >= 0) throw Error('Collector changed');
    return source.slice(start,end);
  }
  const get = section('async function get(url, options = {})','async function refresh(');
  const auth = section("  const tokenRequest = await get('https://oauth.battle.net/token'",'  const endpoint = ');
  const connect = compileFunction(get+'\nreturn (async () => {\n'+auth+'\nreturn request; })();',
    ['id','secret','apiHost']);
  return connect(process.env.WOW_BLIZZARD_CLIENT_ID,process.env.WOW_BLIZZARD_CLIENT_SECRET,
    'https://kr.api.blizzard.com');
}

const fields = {
  summary: ['level','gender','faction','race','character_class','active_spec','realm','average_item_level','equipped_item_level','equipment','statistics','specializations','talents','professions'],
  equipment: ['equipped_items','equipped_item_sets'],
  statistics: ['health','power','strength','agility','intellect','stamina','armor','spirit','speed','mastery','melee_crit','melee_haste','versatility'],
  specializations: ['specializations','active_specialization','talents','talent_groups'],
  talents: ['talents','talent_groups','specializations','active_talents'],
  professions: ['primaries','secondaries','professions']
};
const slug = '잠만-요';
const results = [];
function report(message) {
  results.push(message);
  console.log('::notice title=WoW profile::'+message);
}
function failure(error) {
  return /^Blizzard HTTP (\d{3}) at /.exec(error.message)?.[1] ?? 'transport or format error';
}
function describe(body,key) {
  const value = body[key];
  if (Array.isArray(value)) return key+'['+value.length+']';
  return key+'='+(value === null ? 'null' : typeof value);
}
async function run() {
  if (!process.env.WOW_BLIZZARD_CLIENT_ID || !process.env.WOW_BLIZZARD_CLIENT_SECRET) {
    report('Missing environment credentials');
    return false;
  }
  let request;
  try { request = await client(); }
  catch (err) { report('OAuth: '+failure(err)); return false; }
  report('OAuth succeeded. Namespace profile-forever-kr');
  async function check(path,kind) {
    const label = path.startsWith('/profile/wow/ruleset/1/') ? 'ruleset/1' : 'profile';
    let response;
    try {
      response = await request(path,'profile','ko_KR');
      const body = await response.json();
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
      const keys = fields[kind].filter(key => Object.hasOwn(body,key));
      const matches = kind !== 'summary' || [body.name,body.slug].some(v =>
        typeof v === 'string' && v.normalize('NFC').replaceAll(' ','-') === slug);
      const usable = matches && keys.some(k => body[k] != null);
      report(kind+' '+label+' HTTP '+response.status+
        (usable ? ' '+keys.map(k => describe(body,k)).join(', ') : ' unverified response'));
      return usable ? body : null;
    } catch (err) {
      report(kind+' '+label+' HTTP '+(response ? 'HTTP '+response.status+' invalid JSON' : failure(err)));
      return null;
    }
  }
  const id = encodeURIComponent(slug);
  const paths = ['/profile/wow/character/'+id,'/profile/wow/ruleset/1/character/'+id];
  let base = paths[0], summary;
  for (const path of paths) {
    summary = await check(path,'summary');
    if (summary) { base = path; break; }
  }
  // Prefer endpoint paths advertised by Blizzard. Never forward bearer tokens to linked hosts.
  for (const kind of ['equipment','statistics','specializations','talents','professions']) {
    const href = summary?.[kind]?.href;
    let path = base+'/'+kind;
    if (typeof href === 'string') {
      const url = URL.parse(href);
      if (url?.origin === 'https://kr.api.blizzard.com' && url.pathname.startsWith('/profile/wow/') &&
          url.pathname.endsWith('/'+kind)) path = url.pathname;
    }
    await check(path,kind);
  }
  return Boolean(summary);
}

try {
  if (!await run()) process.exitCode = 1;
} catch {
  report('Probe failed before completion');
  process.exitCode = 1;
}
if (process.env.GITHUB_STEP_SUMMARY) {
  await appendFile(process.env.GITHUB_STEP_SUMMARY,results.map(line => '- `'+line+'`\n').join(''));
}
