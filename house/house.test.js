import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { readHouse, dayInKorea, weekOf } from './data.js';
import { applyNotice, applyPage, lhPage, lhSchedule, molitPage } from '../scripts/house-api.mjs';
import { collectHouse, mergeNotices } from '../scripts/collect-house.mjs';

const seed = readHouse(JSON.parse(readFileSync(new URL('./house.json', import.meta.url), 'utf8')));
const listing = { HOUSE_MANAGE_NO: '1', PBLANC_NO: '2', HOUSE_NM: '테스트 청약',
  HSSPLY_ADRES: '서울특별시 종로구', RCEPT_BGNDE: '2026-12-01', RCEPT_ENDDE: '2026-12-03' };

test('KST Monday begins at 15:00 UTC Sunday', () => {
  assert.deepEqual(weekOf(dayInKorea(new Date('2026-12-06T15:00:00Z'))),
    { start: '2026-12-07', end: '2026-12-13' });
});

test('ApplyHome only includes Seoul and rejects invalid dates and external notice links', () => {
  assert.equal(applyNotice({ ...listing, HSSPLY_ADRES: '인천광역시' }, 'applyhome'), null);
  assert.throws(() => applyNotice({ ...listing, RCEPT_BGNDE: '2026-11-31' }, 'applyhome'));
  assert.equal(applyNotice({ ...listing, PBLANC_URL: 'https://fake.example/' }, 'applyhome').url, null);
});

test('response-level errors do not pass as empty responses', () => {
  assert.throws(() => applyPage({ code: -4, message: 'unauthorized' }));
  assert.throws(() => lhPage([{ dsHeader: [{ SS_CODE: '30' }] }, { dsList: [] }]));
  assert.throws(() => molitPage('<resultCode>30</resultCode><totalCount>0</totalCount>'));
  assert.equal(applyPage({ totalCount: 10, matchCount: 1, data: [listing] }).total, 1);
  assert.equal(lhPage([{ dsHeader: [{ SS_CODE: '00' }] }, { dsList: [{ ALL_CNT: '1' }] }]).total, 1);
  assert.equal(lhPage([{ CMN: { CODE: 'SUCCESS', TOTAL_CNT: 1 } }, { dsList: [{}] }]).total, 1);
  assert.equal(lhPage([{ dsHeader: { SS_CODE: '0000' } }, { dsList: [{ ALL_CNT: '1' }] }]).total, 1);
  assert.equal(molitPage('<resultCode>000</resultCode><totalCount>1</totalCount><item><aptNm>Test</aptNm></item>').rows.length, 1);
});

test('retains previous successful data after errors and records only actual changes', async () => {
  const notice = applyNotice(listing, 'applyhome');
  const old = await collectHouse(seed, { applyhome: async () => ({ notices: [notice], records: 1, seoulRecords: 1 }) }, '2026-12-01T00:00:00Z');
  const failed = await collectHouse(old, { applyhome: async () => { throw new Error('secret URL'); } }, '2026-12-02T00:00:00Z');
  assert.deepEqual(failed.notices, old.notices);
  assert.equal(failed.sources.applyhome.lastSuccess, old.updatedAt);
  assert.equal(failed.sources.applyhome.error, 'collection-error');
  const changed = mergeNotices(old.notices, [notice, { ...notice, canceled: true }], 'later');
  assert.equal(changed.length, 1);
  assert.equal(changed[0].history.length, 1);
  assert.equal(changed[0].history[0].previous.canceled, false);
});

test('cross-agency duplicates require matching names and application windows', async () => {
  const { uniqueNotices } = await import('./data.js');
  const notice = applyNotice(listing, 'applyhome');
  const lh = { ...notice, id: 'lh:3', source: 'lh', name: '테스트청약' };
  const differentWindow = { ...lh, id: 'lh:4', end: '2026-12-04' };
  assert.deepEqual(uniqueNotices([lh, notice, differentWindow]), [notice, differentWindow]);
});

test('LH uses the actual resHeader flag and application schedule fields', () => {
  assert.equal(lhPage([{ dsList: [{ ALL_CNT: '1' }], resHeader: [{ SS_CODE: 'Y' }] }]).total, 1);
  assert.throws(() => lhPage([{ dsList: [], resHeader: [{ SS_CODE: 'N' }] }]), /header-N/);
  assert.deepEqual(lhSchedule([{ resHeader: [{ SS_CODE: 'Y' }], dsSplScdl: [
    { SBSC_ACP_ST_DT: '2026.12.02', SBSC_ACP_CLSG_DT: '2026.12.03' },
  ] }]), { start: '2026-12-02', end: '2026-12-03' });
});

import {decision} from './data.js';
test('deadline, manual criteria, missing capital, changed eligibility and closed notices',()=>{
  const row={start:'2026-05-01',end:'2026-05-08',updatedAt:'a',units:[{price:700000000}]};
  const prefs={cash:300000000,loan:350000000};
  const record={checks:Array(5).fill('yes'),version:'a'};
  assert.equal(decision(row,row.end).equity,null);
  assert.equal(decision(row,row.end).eligible,false);
  assert.equal(decision(row,row.end,record,prefs).affordable,false);
  assert.equal(decision(row,row.end,record).eligible,true);
  assert.equal(decision({...row,updatedAt:'b'},row.end,record).eligible,false);
  assert.equal(decision(row,row.end,{...record,applied:row.end}).actionable,false);
  assert.equal(decision(row,'2026-05-09').closed,true);
  assert.equal(decision(row,row.end).soon,true);
  assert.equal(decision(row,row.end,{...record,checks:['no']}).actionable,false);
});
