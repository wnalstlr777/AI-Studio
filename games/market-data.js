export const farmItems = Object.freeze({
  3858: '미스릴 광석', 10620: '토륨 광석', 248815: 'Heavy Thorium Ore',
  13463: '꿈풀', 13467: '얼음송이', 13465: '은초롱이', 13466: '역병초',
  248821: 'Demonsage', 8838: '태양풀', 8845: '유령버섯',
});

const integer = value => Number.isSafeInteger(value) && value > 0;
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 120;
const limited = (value, check) => value === undefined ||
  (Array.isArray(value) && value.length <= 3 && value.every(check));
export const marketFeedLimit = 128 * 1024;
const money = value => value === null || Number.isSafeInteger(value);
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const basisPoints = value => Number.isInteger(value) && value >= 0 && value <= 10000;
const cooldownRow = row => integer(row?.id) && label(row.group) && money(row.sale) &&
  Number.isSafeInteger(row.listed) && row.listed >= 0 && [row.cost, row.profit, row.daily].every(money) &&
  Array.isArray(row.materials) && row.materials.length <= 12 &&
  row.materials.every(material => integer(material?.id) && money(material.unitPrice) && money(material.total));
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
  return integer(value?.model) && basisPoints(value.feeBps) &&
    (value.delayed === undefined || value.delayed === true) &&
    rowsValid(value.rows, row => cooldownRow(row) && label(row.name) && label(row.skill) &&
      integer(row.rank) && integer(row.hours) && integer(row.quantity) && money(row.fee) && money(row.monthly) &&
      row.materials.every(material => integer(material.quantity) && label(material.name))) &&
    Array.isArray(value.history) && value.history.length <= 30 &&
    value.history.every((point, index) => stamp(point?.observedAt) && integer(point.houseId) && basisPoints(point.feeBps) &&
      (!index || point.observedAt > value.history[index - 1].observedAt) && rowsValid(point.rows, cooldownRow));
}

export function readMarket(value) {
  if (value?.schemaVersion !== 1 || value.region !== 'kr' || value.faction !== 'horde' ||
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
