export const farmItems = Object.freeze({
  3858: '미스릴 광석', 10620: '토륨 광석', 248815: 'Heavy Thorium Ore',
  13463: '꿈풀', 13467: '얼음송이', 13465: '은초롱이', 13466: '역병초',
  248821: 'Demonsage', 8838: '태양풀', 8845: '유령버섯',
});

const integer = value => Number.isSafeInteger(value) && value > 0;
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 120;
const limited = (value, check) => value === undefined ||
  (Array.isArray(value) && value.length <= 3 && value.every(check));
export const marketFeedLimit = 4 * 1024 * 1024;
const money = value => value === null || Number.isSafeInteger(value);
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const basisPoints = value => Number.isInteger(value) && value >= 0 && value <= 10000;
const unit = n => n === null || (integer(n) && n <= 1_000_000_000_000);
const positiveCost = n => n === null || integer(n);
const aggregate = n => n === null || (typeof n === 'number' && Number.isSafeInteger(n * 2));
function validDays(days) {
  const seen = new Set();
  return Array.isArray(days) && days.every(d => {
    if (!stamp(d?.observedAt) || !integer(d.houseId) || !integer(d.count) ||
        d.day !== Math.floor((Date.parse(d.observedAt)+32400000)/86400000)) return false;
    const key = d.houseId + ':' + d.day;
    if (seen.has(key)) return false;
    seen.add(key);
    return rowsValid(d.rows, r => integer(r?.id) && unit(r.low) && unit(r.high) && unit(r.last) &&
      [r.sale,r.cost,r.profit,r.daily,r.listed,r.fee].every(aggregate) &&
      (r.sale === null ? r.low === null && r.high === null && r.last === null :
        r.low > 0 && r.low <= r.sale && r.sale <= r.high &&
        (r.last === null || r.low <= r.last && r.last <= r.high)) &&
      (r.cost === null || r.cost > 0) && r.listed != null && r.listed >= 0 && (r.fee === null || r.fee >= 0));
  });
}
const cooldownRow = row => integer(row?.id) && label(row.group) && unit(row.sale) && positiveCost(row.cost) &&
  (row.fee == null || money(row.fee) && row.fee >= 0) &&
  Number.isSafeInteger(row.listed) && row.listed >= 0 && [row.cost, row.profit, row.daily].every(money) &&
  Array.isArray(row.materials) && row.materials.length <= 12 &&
  row.materials.every(material => integer(material?.id) && unit(material.unitPrice) && positiveCost(material.total));
const rowsValid = (rows, validate) => Array.isArray(rows) && rows.length <= 12 &&
  rows.every(validate) && new Set(rows.map(row => row.id)).size === rows.length;

export function cooldownWinners(rows) {
  const winners = new Map();
  for (const row of rows) {
    if (row.daily > 0 && (!winners.has(row.group) || row.daily > winners.get(row.group).daily)) {
      winners.set(row.group, row);
    }
  }
  return winners;
}

function validCooldown(value) {
  return integer(value?.model) && (value.days === undefined || validDays(value.days)) && basisPoints(value.feeBps) &&
    (value.delayed === undefined || value.delayed === true) &&
    rowsValid(value.rows, row => cooldownRow(row) && label(row.name) && label(row.skill) &&
      integer(row.rank) && integer(row.hours) && integer(row.quantity) && money(row.fee) && money(row.monthly) &&
      row.materials.every(material => integer(material.quantity) && label(material.name))) &&
    Array.isArray(value.history) && value.history.length <= 30 &&
    value.history.every((point, index) => stamp(point?.observedAt) && integer(point.houseId) && basisPoints(point.feeBps) &&
      (!index || point.observedAt > value.history[index - 1].observedAt) && rowsValid(point.rows, cooldownRow));
}

import { validDrops } from './profit.js';

function validEnchant(data, time) {
  const dict = value => value && typeof value === 'object' && !Array.isArray(value);
  return label(data?.build) && [data.cache,data.materials,data.names,data.books,data.groups,data.intermediates].every(dict) &&
    Object.values(data.materials).every(label) &&
    Object.values(data.groups).every(record=>validDrops(record,data.materials)) &&
    Object.values(data.books).every(b=>integer(b?.mean) && integer(b.listed) && Array.isArray(b.tiers) &&
      b.tiers.length && b.tiers.length <= 64 && b.tiers.every(t=>Array.isArray(t) && [2,3].includes(t.length) && t.every(integer))) &&
    Array.isArray(data.history) && data.history.length <= 30 && data.history.at(-1)?.at === time &&
    data.history.every(p=>stamp(p.at) && dict(p.prices) && Object.values(p.prices).every(integer)) &&
    Array.isArray(data.candidates) && [...data.candidates,...Object.values(data.intermediates)].every(r=>
      integer(r?.id) && label(r.name) && integer(r.quantity) && Array.isArray(r.inputs) && r.inputs.length &&
      r.inputs.every(t=>Array.isArray(t) && t.length === 2 && t.every(integer))) &&
    data.candidates.every(r=>r.kind === '소모품 제작' ||
      (['마력 추출','제작 후 추출'].includes(r.kind) && integer(r.group) && integer(r.level) &&
        Number.isInteger(r.required) && r.required >= 0 && [2,3,4].includes(r.quality)));
}

export function readMarket(value) {
  if (value?.schemaVersion !== 1 || (value.enchant !== undefined &&
      (value.status !== 'ready' || !validEnchant(value.enchant,value.observedAt))) || value.region !== 'kr' || value.faction !== 'horde' ||
      value.game !== 'wow-forever' || value.feeBps !== 500 ||
      !['unconnected', 'ready'].includes(value.status) || !Array.isArray(value.picks) ||
      value.picks.length > 10 ||
      (value.cooldown !== undefined && (value.status !== 'ready' || !validCooldown(value.cooldown))) ||
      (value.comparedHouses !== undefined && (!integer(value.comparedHouses) || !integer(value.listingCount))) ||
      (value.recipesChecked !== undefined && (!Number.isSafeInteger(value.recipesChecked) ||
        value.recipesChecked < 0 || (value.craft?.length ?? 0) > value.recipesChecked)) ||
      !limited(value.farm, item => integer(item?.id) && Object.hasOwn(farmItems, item.id) &&
        integer(item.buy) && Number.isSafeInteger(item.net) && item.net === Math.floor(item.buy * 0.95)) ||
      !limited(value.craft, item => label(item?.name) && integer(item.quantity) && integer(item.cost) &&
        integer(item.receipt) && integer(item.profit) && item.profit === item.receipt - item.cost &&
        (item.cooldown === undefined || typeof item.cooldown === 'boolean') &&
        (item.materials === undefined || (Array.isArray(item.materials) && item.materials.length <= 12 &&
          item.materials.every(material => integer(material?.id) && integer(material.quantity) && label(material.name)))))) throw new Error('Invalid market summary');
  if (value.status === 'unconnected') {
    if (value.picks.length || value.farm?.length || value.craft?.length || value.observedAt !== null || value.houseId !== null) throw new Error('Invalid empty summary');
  } else if (!integer(value.houseId) || !Number.isFinite(Date.parse(value.observedAt)) ||
      !value.picks.every(item => integer(item?.id) && typeof item.name === 'string' && item.name.length <= 120 &&
        integer(item.buy) && integer(item.reference) && integer(item.quantity) &&
        integer(item.estimatedProfit) && item.estimatedProfit === Math.floor(item.reference * 0.95) - item.buy)) {
    throw new Error('Invalid market result');
  }
  return value;
}
