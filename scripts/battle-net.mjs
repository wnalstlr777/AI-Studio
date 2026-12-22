const apiHost = 'https://kr.api.blizzard.com';
async function get(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30000), redirect:'manual' });
  if (!response.ok) throw new Error(`Blizzard HTTP ${response.status} at ${new URL(url).pathname}`);
  return response;
}

export async function client(id = process.env.WOW_BLIZZARD_CLIENT_ID, secret = process.env.WOW_BLIZZARD_CLIENT_SECRET) {
  if (!id || !secret) throw Error('Both Blizzard API credentials are required');
  const tokenRequest = await get('https://oauth.battle.net/token', {
    method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials',
  });
  const { access_token: token } = await tokenRequest.json();
  if (typeof token !== 'string' || !token) throw new Error('Blizzard token response is invalid');
  return authorizedClient(token);
}

export function authorizedClient(token) {
  function request(path, kind = 'dynamic', locale = 'en_US') {
    const url = new URL(path, apiHost);
    if (url.origin !== apiHost) throw Error('Invalid API host');
    url.searchParams.set('namespace', kind + '-forever-kr');
    url.searchParams.set('locale', locale);
    return get(url, { headers: { Authorization: 'Bearer ' + token } });
  }
  return request;
}
