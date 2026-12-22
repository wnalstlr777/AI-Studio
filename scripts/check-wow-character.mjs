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
  specializations: ['specializations','active_specialization','talents','talent_groups','specialization_groups','active_group','specialization','hero_talents','class_talents','talent_trees','specs'],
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
  const base = '/profile/wow/character/'+encodeURIComponent(slug);
  let summary;
  async function check(kind) {
    const path = kind === 'summary' ? base : base+'/'+kind;
    let response;
    try {
      response = await request(path,'profile','ko_KR');
      const body = await response.json();
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
      const keys = fields[kind].filter(key => Object.hasOwn(body,key));
      // Only expose schema labels, never identifiers, names, URLs or field values.
      const schema = Object.keys(body).filter(k => /^[a-z_]{2,40}$/.test(k) &&
        !/name|id|account|token|secret|guild|character_key|href|slug|email/.test(k));
      const detail = keys.map(k => describe(body,k)).join(', ');
      report(kind+' HTTP '+response.status+' '+detail);
      if (kind === 'specializations' || kind === 'summary') report(kind+' schema '+schema.join(', '));
      if (kind === 'summary') {
        const normalize = value => typeof value === 'string' ? value.normalize('NFC').replace(/[\s-]/gu,'') : '';
        const byName = [body.name,body.slug,body.character_name,
          normalize(body.first_name)+normalize(body.last_name),
          normalize(body.name)+normalize(body.surname),
          normalize(body.name)+normalize(body.last_name)].some(v => normalize(v) === normalize(slug));
        const self = URL.parse(body._links?.self?.href);
        const byLink = self?.origin === 'https://kr.api.blizzard.com' &&
          decodeURIComponent(self.pathname) === decodeURIComponent(base);
        report('Target match by name or slug: '+byName+'; canonical link: '+byLink);
        if (!byName && !byLink) return false;
        summary = body;
      }
      if (kind === 'specializations') {
        const nested = new Set();
        function inspect(obj,depth) {
          if (!obj || typeof obj !== 'object' || depth > 7) return;
          for (const [key,value] of Object.entries(obj)) {
            if (/^[a-z_]*(talent|specialization|loadout|tree|trait|rank|spell|point)[a-z_]*$/.test(key) &&
                !/name|id|account|token|secret/.test(key)) nested.add(describe(obj,key));
            inspect(Array.isArray(value) ? value[0] : value,depth+1);
          }
        }
        inspect(body,0);
        report('Specialization structure: '+[...nested].join(', '));
        return nested.size > 0 || keys.length > 0;
      }
      return keys.some(k => body[k] != null);
    } catch (err) {
      report(kind+' '+(response ? 'HTTP '+response.status+' invalid response' : 'HTTP '+failure(err)));
      return false;
    }
  }
  let ok = await check('summary');
  for (const kind of ['equipment','statistics','specializations','professions']) {
    if (!await check(kind)) ok = false;
  }
  if (summary?.talents?.href) await check('talents');
  return ok;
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
