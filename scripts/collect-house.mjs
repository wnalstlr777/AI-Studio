import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { dayInKorea, readHouse, shiftDay, uniqueNotices, weekOf } from '../house/data.js';
import { collectApply, collectLh, collectMolit } from './house-api.mjs';

const publicFeed = 'https://wnalstlr777.github.io/AI-Studio/house/house.json';

export function mergeNotices(old, fresh, now) {
  const records = new Map(old.map(row => [row.id, row]));
  for (const row of fresh) {
    const { firstSeen, updatedAt, history = [], ...previous } = records.get(row.id) ?? {};
    const changed = firstSeen && JSON.stringify(previous) !== JSON.stringify(row);
    records.set(row.id, { ...row, firstSeen: firstSeen ?? now, updatedAt: !firstSeen || changed ? now : updatedAt,
      history: changed ? [...history, { at: now, previous }] : history });
  }
  return [...records.values()];
}

async function previousFeed(seed) {
  const fallback = readHouse(JSON.parse(await readFile(seed, 'utf8')));
  const response = await fetch(publicFeed, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (response.status === 404) return fallback;
  if (!response.ok) throw new Error('Previous HOUSE feed unavailable');
  return readHouse(await response.json());
}

export async function collectHouse(previous, collectors, now = new Date().toISOString()) {
  const output = { ...previous, sources: { ...previous.sources } };
  const status = await Promise.all(Object.entries(collectors).map(async ([name, collect]) => {
    try { return [name, await collect()]; }
    catch (error) {
      const message = /^(missing-key|invalid-key-encoding|network-error|http-\d{3}(?:-provider-\d{1,3})?|invalid-response|invalid-pagination|page-limit|lh-response-(?:common|header|response|unknown)-(?:\d{1,5}|Y|N|SUCCESS|ERROR|FAIL|missing)-(?:list|no-list)|(?:applyhome|lh|molit)-(?:response|pagination|fields))$/.test(error.message)
        ? error.message : 'collection-error';
      return [name, null, message];
    }
  }));
  for (const [name, result, error] of status) {
    if (result) {
      const { notices, ...counts } = result;
      output.sources[name] = { ...counts, status: 'ready', attemptedAt: now, lastSuccess: now };
      if (notices) output.notices = mergeNotices(output.notices, notices, now);
    } else {
      output.sources[name] = { ...output.sources[name], status: 'failed', attemptedAt: now, error };
    }
  }
  if (status.length) output.updatedAt = now;
  return output;
}

async function main(outputPath, mode) {
  const prior = mode === 'verify'
    ? readHouse(JSON.parse(await readFile(new URL('../house/house.json', import.meta.url), 'utf8')))
    : await previousFeed(outputPath);
  if (mode === 'retain') {
    await writeFile(outputPath, JSON.stringify(prior) + '\n');
    return;
  }
  const today = dayInKorea();
  const since = shiftDay(today, -35);
  // Use the last complete calendar month so day one can still verify actual transactions.
  const month = shiftDay(today.slice(0, 7) + '-01', -1).slice(0, 7).replace('-', '');
  const collectors = { applyhome: () => collectApply('applyhome', since),
    random: () => collectApply('random', since), lh: () => collectLh(since, today) };
  if (['verify', 'manual'].includes(mode) || dayInKorea(new Date(prior.sources.molit.attemptedAt ?? 0)) !== today) {
    collectors.molit = () => collectMolit(month);
  }
  const next = await collectHouse(prior, collectors);
  const week = weekOf(today);
  next.week = { ...week, count: uniqueNotices(next.notices).filter(row => !row.rental && !row.canceled &&
    row.start && row.start <= week.end && row.end >= week.start).length };
  await writeFile(outputPath, JSON.stringify(next) + '\n');
  for (const [name, entry] of Object.entries(next.sources)) {
    const summary = `HOUSE ${name}: ${entry.status}${entry.error ? ' (' + entry.error + ')' : ''}; source records: ${entry.records ?? 'unverified'}; Seoul records: ${entry.seoulRecords ?? 'unverified'}`;
    console.log(mode === 'verify' && process.env.GITHUB_ACTIONS
      ? `::${entry.status === 'failed' ? 'error' : 'notice'} title=HOUSE ${name}::${summary}`
      : summary);
  }
  const { applyhome, lh, molit } = next.sources;
  if (mode === 'verify' && (Object.values(next.sources).some(entry => entry.status !== 'ready') ||
      !applyhome.seoulRecords || !lh.records || !molit.seoulRecords)) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2], process.argv[3]).catch(() => {
    console.error('HOUSE could not prepare the public feed');
    process.exitCode = 1;
  });
}
