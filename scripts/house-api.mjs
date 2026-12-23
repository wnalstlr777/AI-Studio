const applyRoot = 'https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/';
const lhUrl = 'https://apis.data.go.kr/B552555/lhLeaseNoticeInfo1/lhLeaseNoticeInfo1';
const lhDetailUrl = 'https://apis.data.go.kr/B552555/lhLeaseNoticeDtlInfo1/getLeaseNoticeDtlInfo1';
const molitUrl = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade';
const seoul = /^(?:서울특별시|서울)(?:\s|$)/;
const districts = ['11110','11140','11170','11200','11215','11230','11260','11290','11305','11320',
  '11350','11380','11410','11440','11470','11500','11530','11545','11560','11590','11620','11650',
  '11680','11710','11740'];

function credential(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error('missing-key');
  try { return decodeURIComponent(value); }
  catch { throw new Error('invalid-key-encoding'); }
}

async function request(endpoint, key, parameters, format, signal) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({ ...parameters, serviceKey: key });
  let response;
  try {
    response = await fetch(url, { redirect: 'error', signal: signal ? AbortSignal.any([signal,AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) });
  } catch { throw new Error('network-error'); }
  if (!response.ok) {
    let providerCode;
    try {
      const body = await response.text();
      const code = /<(?:returnReasonCode|resultCode)>\s*(\d{1,3})\s*<\//.exec(body)?.[1];
      if (code) providerCode = '-provider-' + code;
    } catch { /* Retain the HTTP status when the provider does not give a code. */ }
    throw new Error('http-' + response.status + (providerCode ?? ''));
  }
  try { return await (format === 'xml' ? response.text() : response.json()); }
  catch { throw new Error('invalid-response'); }
}

async function pages(load, size) {
  const result = [];
  for (let page = 1; page <= 100; page++) {
    const { rows, total } = await load(page);
    if (!Array.isArray(rows) || !Number.isSafeInteger(total) || total < 0 ||
        rows.length > size || result.length + rows.length > total ||
        (!rows.length && result.length < total)) throw new Error('invalid-pagination');
    result.push(...rows);
    if (result.length === total) return result;
  }
  throw new Error('page-limit');
}

export function applyPage(body) {
  if (!Array.isArray(body?.data) || !Number.isSafeInteger(body.totalCount) ||
      (body.currentCount != null && body.currentCount !== body.data.length)) {
    throw new Error('applyhome-response');
  }
  return { rows: body.data, total: body.matchCount ?? body.totalCount };
}

const date = value => {
  const text = String(value ?? '').trim().replaceAll('.', '-');
  const iso = /^\d{8}$/.test(text) ? text.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : text;
  const parsed = new Date(iso + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && Number.isFinite(+parsed) &&
    parsed.toISOString().startsWith(iso) ? iso : '';
};
const str = value => String(value ?? '').trim();
const number = value => {
  const text = str(value).replaceAll(',', '');
  return /^\d+(?:\.\d+)?$/.test(text) && Number.isFinite(Number(text)) ? Number(text) : null;
};
function officialLink(value, domain) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
        (url.hostname === domain || url.hostname.endsWith('.' + domain))) {
      url.protocol = 'https:';
      for (const key of [...url.searchParams.keys()]) {
        if (/key|token|secret|credential/i.test(key)) url.searchParams.delete(key);
      }
      return url.href;
    }
  } catch { /* An unavailable notice link stays unknown. */ }
  return null;
}

export function applyNotice(row, source, regions=[]) {
  const area = str(row.HSSPLY_ADRES);
  if (!seoul.test(area) && str(row.SUBSCRPT_AREA_CODE_NM) !== '서울' &&
      !regions.some(name=>name.length>=2 && area.split(/\s+/).includes(name))) return null;
  const number = str(row.HOUSE_MANAGE_NO);
  const announcement = str(row.PBLANC_NO);
  const name = str(row.HOUSE_NM);
  const start = date(row.RCEPT_BGNDE || row.SUBSCRPT_RCEPT_BGNDE);
  const end = date(row.RCEPT_ENDDE || row.SUBSCRPT_RCEPT_ENDDE);
  if (!number || !announcement || !name || !start || !end || start > end) throw new Error('applyhome-fields');
  return { id: 'applyhome:' + number + ':' + announcement, source, name, area, start, end,
    kind: source === 'random' ? str(row.HOUSE_SECD_NM) || '무순위·잔여세대' : '아파트 분양',
    rental: false, canceled: /취소/.test(str(row.PBLANC_STTUS_NM)) || /^(?:\[|\()?\s*공고\s*취소/.test(name),
    published: date(row.RCRIT_PBLANC_DE), winner: date(row.PRZWNER_PRESNATN_DE),
    ...(date(row.CNTRCT_CNCLS_BGNDE)?{contract:[date(row.CNTRCT_CNCLS_BGNDE),date(row.CNTRCT_CNCLS_ENDDE)].filter(Boolean).join(" ~ ")}:{}),
    moveIn: /^\d{6}$/.test(str(row.MVN_PREARNGE_YM)) ? str(row.MVN_PREARNGE_YM) : null,
    url: officialLink(row.PBLANC_URL, 'applyhome.co.kr'), units: [] };
}

export async function collectApply(source, since, regions=[], signal) {
  const key = credential('DATA_GO_KR_API_KEY');
  const random = source === 'random';
  const detail = random ? 'getRemndrLttotPblancDetail' : 'getAPTLttotPblancDetail';
  const model = random ? 'getRemndrLttotPblancMdl' : 'getAPTLttotPblancMdl';
  const query = (endpoint, parameters) => pages(async page => applyPage(await request(
    applyRoot + endpoint, key, { ...parameters, page, perPage: 100 }, 'json', signal)), 100);
  const raw = await query(detail, { 'cond[RCRIT_PBLANC_DE::GTE]': since });
  const notices = raw.filter(row=>!regions.length || !seoul.test(str(row.HSSPLY_ADRES))).map(row => applyNotice(row, source, regions)).filter(Boolean);
  for (const notice of notices) {
    const [, number, announcement] = notice.id.split(':');
    const rows = await query(model, { 'cond[HOUSE_MANAGE_NO::EQ]': number, 'cond[PBLANC_NO::EQ]': announcement });
    notice.units = [...new Map(rows.map(row => {
      const model = str(row.MODEL_NO || row.HOUSE_TY);
      if (!model) throw new Error('applyhome-fields');
      return [model, { id: notice.id + ':' + model, model: str(row.HOUSE_TY) || model,
        area: numberValue(row), price: numberPrice(row), supply: numberSupply(row) }];
    })).values()];
  }
  return { notices, records: raw.length, seoulRecords: notices.length };
}

const numberValue = row => number(row.EXCLUSE_AR ?? row.SUPLY_AR) ?? number(/^\d+(?:\.\d+)?/.exec(str(row.HOUSE_TY))?.[0]);
const numberPrice = row => {
  const price = number(row.SUPLY_AMOUNT);
  return price > 0 ? price * 10000 : null;
};
const numberSupply = row => number(row.SUPLY_HSHLDCO ?? row.SUPLY_HSHLD_CO);

export function lhPage(body) {
  const sections = Array.isArray(body) ? body : [body];
  const common = sections.find(part => part?.CMN)?.CMN;
  const headerSection = sections.find(part => part?.resHeader || part?.dsHeader);
  const headerField = headerSection?.resHeader ?? headerSection?.dsHeader;
  const header = Array.isArray(headerField) ? headerField[0] : headerField;
  const rows = sections.find(part => Array.isArray(part?.dsList))?.dsList;
  const code = str(common?.CODE ?? header?.SS_CODE ?? header?.CODE ?? header?.resultCode);
  if (!['Y', 'SUCCESS', '0', '00', '000', '0000'].includes(code) || !Array.isArray(rows)) {
    const response = body?.response;
    const shape = common ? 'common' : header ? 'header' : response ? 'response' : 'unknown';
    const status = code || str(response?.header?.resultCode);
    const safeStatus = /^(?:\d{1,5}|Y|N|SUCCESS|ERROR|FAIL)$/.test(status) ? status : 'missing';
    throw new Error(`lh-response-${shape}-${safeStatus}-${rows ? 'list' : 'no-list'}`);
  }
  const total = number(common?.TOTAL_CNT ?? rows[0]?.ALL_CNT ?? header?.ALL_CNT ?? header?.TOTAL_CNT);
  if (rows.length && total === null) throw new Error('lh-pagination');
  return { rows, total: total ?? 0 };
}

export async function collectLh(since, today) {
  const key = credential('LH_API_KEY');
  const rows = await pages(async page => lhPage(await request(lhUrl, key,
    { PG_SZ: 50, PAGE: page, PAN_ST_DT: since.replaceAll('-', ''), PAN_ED_DT: today.replaceAll('-', '') }, 'json')), 50);
  const notices = [];
  let detailsUnavailable = 0;
  for (const row of rows) {
    const region = str(row.CNP_CD_NM || row.CNP_NM);
    if (!seoul.test(region)) continue;
    const kind = str(row.UPP_AIS_TP_NM || row.AIS_TP_CD_NM);
    const rental = /임대|전세|행복주택/.test(kind);
    if (!rental && !/분양/.test(kind)) continue;
    const id = str(row.PAN_ID);
    const name = str(row.PAN_NM);
    if (!id || !name) throw new Error('lh-fields');
    let schedule = { start: '', end: '' };
    try {
      const fields = ['PAN_ID', 'SPL_INF_TP_CD', 'CCR_CNNT_SYS_DS_CD', 'AIS_TP_CD', 'UPP_AIS_TP_CD'];
      const params = Object.fromEntries(fields.map(field => [field, str(row[field])]));
      if (Object.values(params).every(Boolean)) schedule = lhSchedule(await request(lhDetailUrl, key, params, 'json'));
    } catch { /* The independently verified listing remains available. */ }
    if (!schedule.start) detailsUnavailable++;
    notices.push({ id: 'lh:' + id, source: 'lh', name, kind, rental, area: region,
      ...schedule, published: date(row.PAN_DT || row.PAN_NT_ST_DT), winner: '', moveIn: null,
      canceled: /취소/.test(str(row.PAN_SS) + ' ' + name), units: [],
      url: officialLink(row.DTL_URL || row.PAN_DTL_URL, 'lh.or.kr') });
  }
  return { notices, records: rows.length, seoulRecords: notices.length, detailsUnavailable };
}

export function lhSchedule(body) {
  const sections = Array.isArray(body) ? body : [body];
  const responseHeader = sections.find(section => section?.resHeader)?.resHeader;
  const header = Array.isArray(responseHeader) ? responseHeader[0] : responseHeader;
  if (header?.SS_CODE !== 'Y') return { start: '', end: '' };
  const dates = sections.flatMap(section => Array.isArray(section?.dsSplScdl) ? section.dsSplScdl : [])
    .map(row => ({ start: date(row.SBSC_ACP_ST_DT), end: date(row.SBSC_ACP_CLSG_DT) }))
    .filter(row => row.start && row.end && row.start <= row.end);
  if (!dates.length) return { start: '', end: '' };
  return { start: dates.map(row => row.start).sort()[0], end: dates.map(row => row.end).sort().at(-1) };
}

const xmlValue = (xml, tag) => new RegExp('<' + tag + '>\\s*([^<]*?)\\s*</' + tag + '>').exec(xml)?.[1];
export function molitPage(xml) {
  if (!['0', '00', '000'].includes(xmlValue(xml, 'resultCode'))) throw new Error('molit-response');
  const total = number(xmlValue(xml, 'totalCount'));
  if (total === null) throw new Error('molit-pagination');
  const rows = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(match => match[1]);
  return { rows, total };
}

export function jeonseMedian(rows) {
  const prices=[];
  for (const row of rows) {
    const rent=number(xmlValue(row,'monthlyRent'));
    const deposit=number(xmlValue(row,'deposit'));
    const area=number(xmlValue(row,'excluUseAr'));
    if (rent===0 && deposit>0 && area>0 && !str(xmlValue(row,'cdealDay')).replace('-','')) prices.push(deposit*10000/area);
  }
  if (prices.length<5) return null;
  prices.sort((a,b)=>a-b);
  const mid=Math.floor(prices.length/2);
  return {count:prices.length,medianWonPerM2:Math.round((prices[mid]+prices[prices.length-1-mid])/2)};
}

export async function collectMolit(month) {
  const key = credential('MOLIT_RTMS_API_KEY');
  let records = 0;
  let validTrades = 0;
  const districtPrices = {};
  const names = '종로 중 용산 성동 광진 동대문 중랑 성북 강북 도봉 노원 은평 서대문 마포 양천 강서 구로 금천 영등포 동작 관악 서초 강남 송파 강동'.split(' ');
  for (const district of districts) {
    const rows = await pages(async page => molitPage(await request(molitUrl, key,
      { LAWD_CD: district, DEAL_YMD: month, pageNo: page, numOfRows: 1000 }, 'xml')), 1000);
    records += rows.length;
    const valid = rows.filter(row => {
      const canceled = str(xmlValue(row, 'cdealDay'));
      return (!canceled || canceled === '-') && xmlValue(row, 'aptNm') &&
        number(xmlValue(row, 'excluUseAr')) > 0 && number(xmlValue(row, 'dealAmount')) > 0 &&
        number(xmlValue(row, 'dealYear')) > 0 && number(xmlValue(row, 'dealMonth')) > 0 &&
        number(xmlValue(row, 'dealDay')) > 0;
    });
    validTrades += valid.length;
    const prices = valid.map(row=>number(xmlValue(row,'dealAmount'))*10000/number(xmlValue(row,'excluUseAr'))).sort((a,b)=>a-b);
    if (prices.length >= 5) {
      const mid = Math.floor(prices.length/2);
      districtPrices[names[districts.indexOf(district)]+'구'] = {count:prices.length,
        medianWonPerM2:Math.round((prices[mid]+prices[prices.length-1-mid])/2)};
    }
  }
  const jeonse={};
  let rentStatus='unconfigured';
  if (process.env.MOLIT_RENT_API_KEY) {
    try {
      const rentKey=credential('MOLIT_RENT_API_KEY');
      const url='https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent';
      for (const [i,district] of districts.entries()) {
        const rows=await pages(async page=>molitPage(await request(url,rentKey,
          {LAWD_CD:district,DEAL_YMD:month,pageNo:page,numOfRows:1000},'xml')),1000);
        const median=jeonseMedian(rows);
        if (median) jeonse[names[i]+'구']=median;
      }
      rentStatus='ready';
    } catch {rentStatus='failed';}
  }
  return { records, seoulRecords: validTrades, month, districtPrices, rentStatus,
    jeonse:rentStatus==='ready'?jeonse:{} };
}
