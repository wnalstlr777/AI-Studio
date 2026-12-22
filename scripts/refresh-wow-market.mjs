import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { aggregateDays, kstDay } from '../games/cooldown-trends.js';
import { collect } from '../games/forever/collect.js';
import { readMarket, farmItems, marketFeedLimit } from '../games/market-data.js';
import { cooldownRecipes, cooldownModel, defaultCooldownFeeBps } from '../games/wow-cooldowns.js';
import { conversionModel, conversions } from '../games/wow-conversions.js';

const hours = 60 * 60 * 1000;
const maximumCopper = 1_000_000_000_000;
const positive = value => Number.isSafeInteger(value) && value > 0;
import { client } from './battle-net.mjs';

export function auctionRows(document) {
  if (!document || typeof document !== 'object' || Array.isArray(document) ||
      (!('_links' in document) && !('auctions' in document))) {
    throw new Error('Unrecognized Blizzard auction response');
  }
  // Blizzard omits the auction array on some empty responses.
  return document.auctions ?? [];
}

export async function selectBusiestHouse(index, fetchHouse) {
  if (!Array.isArray(index?.auctions)) throw new Error('Unexpected Forever market index');
  const ids = [...new Set(index.auctions.filter(house => positive(house?.id) &&
    typeof house.name === 'string' && (/^horde\b/i.test(house.name) || house.name.includes('호드')))
    .map(house => house.id))].sort((a, b) => a - b);
  if (!ids.length) throw new Error('No Korean Horde auction houses returned');
  let busiest;
  for (const id of ids) {
    const { listings, commodities, observedAt } = await fetchHouse(id);
    if (!Array.isArray(listings) || !Array.isArray(commodities) ||
        !listings.every(row => positive(row?.id)) || !commodities.every(row => positive(row?.id))) {
      throw new Error('Invalid auction listings for Horde house ' + id);
    }
    const auctions = new Map(listings.map(row => [row.id, row]));
    for (const row of commodities) auctions.set(row.id, row);
    console.log(`Horde house ${id}: ${auctions.size} active listings`);
    if (!busiest || auctions.size > busiest.listingCount) {
      busiest = { houseId: id, listingCount: auctions.size, auctions: [...auctions.values()], observedAt };

    }
  }
  if (!busiest.listingCount) throw new Error('No active Korean Horde listings returned');
  busiest.comparedHouses = ids.length;
  return busiest;
}

function indexListings(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('No auction listings returned');
  const byItem = new Map();
  for (const row of rows) {
    const id = row?.item?.id;
    const quantity = row?.quantity;
    const price = row?.unit_price ?? (positive(row?.buyout) && positive(quantity) ? Math.ceil(row.buyout / quantity) : 0);
    // Commodity prices are per unit; round auction buyouts up per unit. Skip variants.
    if (!positive(id) || !positive(quantity) || quantity > 1_000_000 || !positive(price) ||
        price > maximumCopper || row.item.bonus_lists?.length) continue;
    const entries = byItem.get(id) ?? [];
    entries.push({ price, quantity, buyout:row.unit_price == null ? row.buyout : undefined });
    byItem.set(id, entries);
  }
  for (const listings of byItem.values()) listings.sort((a, b) => a.price - b.price);
  if (!byItem.size) throw new Error('Forever auction price fields could not be read');
  return byItem;
}

export function rankListings(rows) {
  return rankFlips(indexListings(rows));
}

function rankFlips(byItem) {
  const picks = [];
  for (const [id, listings] of byItem) {
    if (listings.length < 8) continue;
    const total = listings.reduce((sum, listing) => sum + listing.quantity, 0);
    if (total < 30) continue;
    let count = 0;
    const reference = listings.find(listing => (count += listing.quantity) >= total / 2).price;
    const buy = listings[0].price;
    const quantity = listings.filter(listing => listing.price === buy).reduce((n, listing) => n + listing.quantity, 0);
    const estimatedProfit = Math.floor(reference * 0.95) - buy;
    const belowReference = listings.filter(listing => listing.price < reference).reduce((n, listing) => n + listing.quantity, 0);
    if (estimatedProfit >= buy * 0.15 && quantity <= 20 && belowReference <= 20) {
      picks.push({ id, buy, reference, quantity, estimatedProfit });
    }
  }
  return picks.sort((a, b) => b.estimatedProfit - a.estimatedProfit).slice(0, 10);
}

function rankFarm(byItem) {
  return Object.keys(farmItems).map(Number).flatMap(id => {
    const listings = byItem.get(id);
    if (!listings || listings.length < 3) return [];
    const buy = listings[0].price;
    return [{ id, buy, net: Math.floor(buy * 0.95) }];
  }).sort((a, b) => b.net - a.net).slice(0, 3);
}

function buyCost(listings, quantity) {
  let paid = 0;
  for (const listing of listings ?? []) {
    const take = Math.min(quantity, listing.quantity);
    paid += take * listing.price;
    quantity -= take;
    if (!quantity) return paid;
  }
  return null;
}

function rankCraft(byItem, recipes) {
  return recipes.flatMap(recipe => {
    const output = byItem.get(recipe.output);
    if (!output || output.length < 3) return [];
    let cost = 0;
    for (const material of recipe.materials) {
      const paid = buyCost(byItem.get(material.id), material.quantity);
      if (paid === null) return [];
      cost += paid;
    }
    const receipt = Math.floor(output[0].price * recipe.quantity * 0.95);
    const profit = receipt - cost;
    return profit > 0 ? [{ name: recipe.name, quantity: recipe.quantity, cost, receipt, profit,
      ...(recipe.cooldown ? { cooldown: true } : {}),
      ...(recipe.materials.every(material => material.name) ? { materials: recipe.materials } : {}),
    }] : [];
  }).sort((a, b) => b.profit - a.profit).slice(0, 3);
}

export function priceCooldowns(market, feeBps, recipes = cooldownRecipes) {
  return recipes.map(recipe => {
    const listings = market.get(recipe.id) ?? [];
    const sale = listings[0]?.price ?? null;
    const listed = listings.reduce((sum, row) => sum + row.quantity, 0);
    const materials = recipe.materials.map(([id, quantity, name]) => {
      const available = market.get(id);
      const total = buyCost(available, quantity);
      return { id, name, quantity, unitPrice: available?.[0]?.price ?? null, total };
    });
    const cost = materials.some(row => row.total === null) ? null : materials.reduce((sum, row) => sum + row.total, 0);
    const gross = sale === null ? null : sale * recipe.quantity;
    const fee = gross === null ? null : Number((BigInt(gross) * BigInt(feeBps) + 9999n) / 10000n);
    const profit = cost === null || fee === null ? null : gross - fee - cost;
    const daily = profit === null ? null : Math.trunc(profit * 24 / recipe.hours);
    const monthly = profit === null ? null : Math.trunc(profit * 720 / recipe.hours);
    return { ...recipe, sale, listed, materials, cost, fee, profit, daily, monthly };
  }).sort((a, b) => (b.daily ?? -Infinity) - (a.daily ?? -Infinity) || a.id - b.id);
}

export function appendCooldownHistory(history, snapshot) {
  const cutoff = Date.parse(snapshot.observedAt) - 30 * 24 * hours;
  const entries = new Map((history ?? []).filter(row =>
    Date.parse(row.observedAt) > cutoff && Date.parse(row.observedAt) <= Date.parse(snapshot.observedAt))
    .map(row => [row.observedAt, row]));
  entries.set(snapshot.observedAt, snapshot);
  return [...entries.values()].sort((a, b) => a.observedAt.localeCompare(b.observedAt)).slice(-30);
}

// Cached, HOUSE-only and failed refreshes must migrate legacy data too.
export function retainedMarket(input, delayed = false) {
  const market = readMarket(input);
  const c = market.cooldown;
  if (!c) return market;
  // A legacy feed can contain a current quote without an accompanying raw row.
  // aggregateDays deduplicates by house and timestamp, including richer current fees.
  const current = {houseId:market.houseId, observedAt:market.observedAt, rows:c.rows};
  const days = aggregateDays([...c.history,current], c.days);
  const result = readMarket({...market, cooldown:{...c,days,...(delayed ? {delayed:true} : {})}});
  if (Buffer.byteLength(JSON.stringify(result)) >= marketFeedLimit) throw Error('Market snapshot too large');
  return result;
}

export function retryDaily(market, now = new Date()) {
  // Only use the noon/evening HOUSE runs if the morning collection was missed.
  const today = kstDay(now.toISOString());
  const noon = today * 86400000 + 3 * hours;
  return now.getTime() >= noon && (!market.cooldown || kstDay(market.observedAt) < today);
}

export function updateCooldownArchive(previous, snapshot) {
  const raw = previous?.history ?? [];
  // Aggregate before applying the 30-observation cap, including on the first upgrade.
  return {
    history: appendCooldownHistory(raw, snapshot),
    days: aggregateDays([...raw, snapshot], previous?.days),
  };
}

export function dailyMethods(rows, recipes) {
  const market = indexListings(rows);
  return { farm: rankFarm(market), craft: rankCraft(market, recipes), flips: rankFlips(market) };
}

// Check the current API wherever it exposes an unambiguous recipe. When the
// endpoint omits a recipe, use the documented Forever game-data snapshot.
async function getRecipes(request) {
  const recipes = [];
  for (const candidate of conversions) {
    if (!candidate.recipeId) {
      recipes.push(candidate);
      continue;
    }
    try {
      const recipe = await (await request('/data/wow/recipe/' + candidate.recipeId, 'static', 'ko_KR')).json();
      if (recipe.crafted_item?.id !== candidate.output || !recipe.reagents?.length) {
        recipes.push(candidate);
        continue;
      }
      const amount = recipe.crafted_quantity;
      const quantity = amount?.value ?? (amount?.minimum === amount?.maximum ? amount?.minimum : null);
      if (!positive(quantity) || quantity > 100 ||
          !recipe.reagents.every(row => positive(row.reagent?.id) && positive(row.quantity) && row.quantity <= 100) ||
          new Set(recipe.reagents.map(row => row.reagent.id)).size !== recipe.reagents.length) continue;
      recipes.push({ ...candidate, quantity, materials: recipe.reagents.map(row => {
        const id = row.reagent.id;
        const name = typeof row.reagent.name === 'string' ? row.reagent.name :
          candidate.materials.find(material => material.id === id)?.name ?? '아이템 #' + id;
        return { id, quantity: row.quantity, name: name.slice(0, 120) };
      }) });
    } catch {
      recipes.push(candidate);
    }
  }
  return recipes;
}

async function refresh(destination, previousFile) {
  const id = process.env.WOW_BLIZZARD_CLIENT_ID;
  const secret = process.env.WOW_BLIZZARD_CLIENT_SECRET;
  if (!id && !secret) {
    console.log('WoW Forever feed disabled until Blizzard API credentials are configured');
    return;
  }
  if (!id || !secret) throw new Error('Both Blizzard API credentials are required');
  // Keep a recent published snapshot on unrelated site builds to avoid rereading the market.
  const feeBps = Number(process.env.WOW_COOLDOWN_FEE_BPS || defaultCooldownFeeBps);
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10000) throw new Error('Invalid cooldown auction fee');
  const overrides = JSON.parse(process.env.WOW_COOLDOWN_HOURS || '{}');
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides) ||
      Object.entries(overrides).some(([id,h]) => !cooldownRecipes.some(r => String(r.id) === id) || !positive(h) || h > 8760))
    throw Error('Invalid cooldown hours by item ID');
  const configured = cooldownRecipes.map(r => ({...r, hours: overrides[r.id] ?? r.hours}));
  const interval = Number(process.env.WOW_REFRESH_HOURS || 20);
  if (!Number.isInteger(interval) || interval < 1 || interval > 168) throw Error('Invalid market refresh interval');
  const previous = previousFile ? readMarket(JSON.parse(await readFile(previousFile, 'utf8'))) : undefined;
  if (previous) {
    if ((process.env.GITHUB_EVENT_NAME !== 'schedule' || process.env.WOW_REFRESH_HOURS) && previous.status === 'ready' &&
        previous.enchant?.gearVersion===1 && previous.farm && previous.craft && previous.craftModel === conversionModel && previous.comparedHouses &&
        previous.cooldown?.model === cooldownModel && configured.every(r => previous.cooldown.rows.some(p => p.id === r.id && p.hours === r.hours)) &&
        previous.cooldown.feeBps === feeBps && !previous.cooldown.delayed &&
        Date.now() - Date.parse(previous.observedAt) < interval * hours) {
      await writeFile(destination, JSON.stringify(retainedMarket(previous)) + '\n');
      return;
    }
  }
  const request = await client(id,secret);
  const endpoint = '/data/wow/ruleset/1/auctions/';
  const index = await (await request(endpoint + 'index')).json();
  const { houseId, listingCount, comparedHouses, auctions, observedAt } =
    await selectBusiestHouse(index, async id => {
      const listings = await (await request(endpoint + id)).json();
      const response = await request(endpoint + id + '/commodities');
      const stamp = new Date(response.headers.get('last-modified') ?? Date.now());
      if (!Number.isFinite(stamp.getTime())) throw new Error('Invalid auction timestamp');
      const commodities = await response.json();
      return { listings: auctionRows(listings), commodities: auctionRows(commodities), observedAt: stamp.toISOString() };
    });
  const recipes = await getRecipes(request);
  const market = indexListings(auctions);
  const farm = rankFarm(market);
  const craft = rankCraft(market, recipes);
  const flips = rankFlips(market);
  const cooldownRows = priceCooldowns(market, feeBps, configured);
  await Promise.all(cooldownRows.map(async row => {
    const prior = previous?.cooldown?.rows.find(item => item.id === row.id)?.mediaIcon;
    if (prior) {
      row.mediaIcon = prior;
      return;
    }
    try {
      const media = await (await request('/data/wow/media/item/' + row.id, 'static')).json();
      const icon = media.assets?.find(asset => asset.key === 'icon')?.value;
      const name = typeof icon === 'string' && /\/([a-z0-9_]+)\.jpg$/i.exec(icon)?.[1];
      if (name) row.mediaIcon = name.toLowerCase();
    } catch {
      // Item media can lag the Forever auction API. The row still has its profession icon.
    }
  }));
  const archive = updateCooldownArchive(previous?.cooldown, { observedAt, houseId, feeBps,
    rows: cooldownRows.map(({ id, group, sale, listed, fee, hours, quantity, materials, cost, profit, daily }) =>
      ({ id, group, sale, listed, fee, hours, quantity, materials: materials.map(({ id, unitPrice, total }) => ({ id, unitPrice, total })), cost, profit, daily })),
  });
  const items = new Map();
  function lookup(id) {
    if (!items.has(id)) items.set(id,request('/data/wow/item/' + id, 'static', 'ko_KR').then(r=>r.json()));
    return items.get(id);
  }
  const picks = await Promise.all(flips.map(async item => {
    let name = '아이템 #' + item.id;
    try {
      const data = await lookup(item.id);
      if (typeof data.name === 'string' && data.name.trim()) name = data.name.slice(0, 120);
    } catch {
      // Forever's item endpoint can lag the auction feed.
    }
    return { ...item, name };
  }));
  if (previous?.houseId === houseId && previous.observedAt > observedAt) throw Error('Older market snapshot');
  const enchant = await collect(market, previous?.houseId === houseId ? previous.enchant : undefined,
    observedAt, async id => {
      if (!items.has(id)) await new Promise(resolve=>setTimeout(resolve,100));
      return lookup(id);
    });
  const result = readMarket({ enchant, schemaVersion: 1, game: 'wow-forever', region: 'kr', faction: 'horde',
    status: 'ready', feeBps: 500, houseId, listingCount, comparedHouses, observedAt, picks, farm, craft, craftModel: conversionModel, recipesChecked: recipes.length,
    cooldown: { model: cooldownModel, feeBps, rows: cooldownRows, ...archive } });
  if (Buffer.byteLength(JSON.stringify(result)) >= marketFeedLimit) throw Error('Market snapshot too large');
  await writeFile(destination, JSON.stringify(result) + '\n');
  const report = `KR Horde #${houseId}: ${listingCount} active listings, ${comparedHouses} houses compared; ${farm.length} farming, ${craft.length} crafting, ${picks.length} resale candidates; observed ${observedAt}`;
  console.log(process.env.GITHUB_ACTIONS ? '::notice::' + report : report);
  const counts = cooldownRows.map(row => `${row.id} ${row.profit === null ? 'price unavailable' : 'priced'}`).join(', ');
  console.log(process.env.GITHUB_ACTIONS ? '::notice title=Cooldown collection::' + counts : counts);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await refresh(process.argv[2], process.argv[3]);
  } catch (error) {
    const notice = String(error?.message ?? 'Unknown market collection error')
      .replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
    console.error(process.env.GITHUB_ACTIONS ? '::warning::WoW Forever: ' + notice : notice);
    process.exitCode = 1;
  }
}
