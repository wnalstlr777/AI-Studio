import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { dayInKorea } from '../house/data.js';
import { hash, housing, market, compare, paths } from './facts.js';
import { requestFor, rates, cost, parseOpinion } from './responses.js';

export const defaults = {enabled:true,HOUSE:true,GAME:true,limit:0,model:'gpt-4.1-mini',priority:'gpt-4.1-mini',
  criteria:'',profile:{age:'',region:'',homeless:'',household:'',assets:'',income:'',loans:'',company:'',
    account:'',areas:'',size:'',watch:[],owned:[]}};
const categories=Object.keys(paths);
const json=JSON.stringify;
const parse=r=>r && JSON.parse(r.data);
const day=86400000;

export function materialChange(current,previous) {
  if (current.feeBps!==previous.feeBps || current.rows.length!==previous.rows.length) return true;
  const old=new Map(previous.rows.map(row=>[row.id,row]));
  return current.rows.some(row=>{
    const before=old.get(row.id);
    if (!before) return true;
    return ['price','listed','profit','cost'].some(key=>{
      const x=before[key],y=row[key];
      if (x===y) return false;
      return x==null || y==null || Math.sign(x)!==Math.sign(y) ||
        Math.abs(y-x)>=Math.abs(x)*(key==='listed'?0.2:0.05);
    });
  });
}

export function validate(s) {
  const validIds=a=>Array.isArray(a) && a.length<=30 && a.every(i=>Number.isSafeInteger(i)&&i>0);
  const text=x=>typeof x==='string' && x.length<=500;
  if (!s || Object.keys(s).length!==Object.keys(defaults).length || !s.profile ||
      Object.keys(s.profile).length!==Object.keys(defaults.profile).length ||
      !['enabled',...categories].every(k=>typeof s[k]==='boolean') ||
      ![s.model,s.priority].every(k=>Object.hasOwn(rates,k)) ||
      !Number.isFinite(s.limit) || s.limit<0 || s.limit>10000 || !text(s.criteria) ||
      !Object.keys(defaults.profile).every(k=>Array.isArray(defaults.profile[k])?validIds(s.profile[k]):text(s.profile[k]))) {
    throw Error('설정값 확인 필요');
  }
}

export class Brain {
  constructor({file,load,send,clock=()=>new Date(),wait=ms=>new Promise(r=>setTimeout(r,ms))}) {
    Object.assign(this,{load,send,clock,wait});
    this.db=new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY, data TEXT);
      CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY, category TEXT, scope TEXT, at INTEGER, data TEXT);
      CREATE INDEX IF NOT EXISTS times ON snapshots(category,scope,at);
      CREATE TABLE IF NOT EXISTS opinions(id TEXT PRIMARY KEY, category TEXT, fingerprint TEXT, data TEXT);
      CREATE TABLE IF NOT EXISTS feedback(category TEXT, opinion TEXT, note TEXT, at TEXT);
      CREATE TABLE IF NOT EXISTS usage(day TEXT, model TEXT, input INTEGER, output INTEGER, amount INTEGER, state TEXT);
      CREATE TABLE IF NOT EXISTS attempted(category TEXT PRIMARY KEY, signature TEXT);
      CREATE TABLE IF NOT EXISTS events(category TEXT, at TEXT, status TEXT, detail TEXT);
    `);
    if (!this.all('PRAGMA table_info(usage)').some(c=>c.name==='category'))
      this.db.exec("ALTER TABLE usage ADD COLUMN category TEXT DEFAULT 'legacy'");
    this.states={};
    for (const c of categories) this.states[c]=this.one('SELECT * FROM events WHERE category=? ORDER BY rowid DESC LIMIT 1',c) ?? {status:'대기 중'};
    this.pending=new Map();
  }
  one(sql,...args) {return this.db.prepare(sql).get(...args);}
  all(sql,...args) {return this.db.prepare(sql).all(...args);}
  run(sql,...args) {return this.db.prepare(sql).run(...args);}
  settings() {return parse(this.one('SELECT data FROM config')) ?? structuredClone(defaults);}
  configure(s) {
    validate(s);
    this.run('INSERT OR REPLACE INTO config VALUES(1,?)',json(s));
  }
  feedback(category,id,note) {
    if (!categories.includes(category) || typeof note!=='string' || !note.trim() || note.length>500 ||
        !this.one('SELECT id FROM opinions WHERE id=? AND category=?',id,category)) throw Error('잘못된 평가');
    this.run('INSERT INTO feedback VALUES(?,?,?,?)',category,id,note,this.clock().toISOString());
  }
  state(c,status,detail='') {
    const at=this.clock().toISOString();
    this.states[c]={status,detail,at};
    this.run('INSERT INTO events VALUES(?,?,?,?)',c,at,status,detail);
  }
  totals() {
    const today=dayInKorea(this.clock());
    return this.one(`SELECT count(*) calls,coalesce(sum(input),0) input,coalesce(sum(output),0) output,
      coalesce(sum(CASE WHEN day=? THEN amount END),0) daily,
      coalesce(sum(CASE WHEN substr(day,1,7)=? THEN amount END),0) monthly,
      coalesce(sum(state='reserved'),0) uncertain FROM usage`,today,today.slice(0,7));
  }
  view() {
    const history=Object.fromEntries(categories.map(c=>[c,this.all('SELECT data FROM opinions WHERE category=? ORDER BY rowid DESC LIMIT 30',c).map(parse)]));
    const count=table=>this.one('SELECT count(*) n FROM '+table).n;
    const success=count('opinions');
    const outcomes=this.one("SELECT count(*) n FROM opinions WHERE json_array_length(data,'$.outcomes')>0").n;
    return {settings:this.settings(),states:this.states,history,usage:this.totals(),connected:!!this.send,
      success,failures:this.one("SELECT count(*) n FROM events WHERE status='분석 실패'").n,
      memories:{'시장·청약':count('snapshots'),판단:success,결과:outcomes,피드백:count('feedback'),프로필:count('config')}};
  }
  // Serialize reservations across categories. Coalesce overlapping poll and webhook requests.
  queue(c,manual=false) {
    if (!categories.includes(c)) throw Error('잘못된 분류');
    if (this.pending.has(c)) return this.pending.get(c);
    const task=Promise.resolve(this.tail).then(()=>this.analyze(c,manual))
      .catch(()=>this.state(c,'분석 실패','데이터 또는 응답 검증 실패 · 기존 의견 유지'))
      .finally(()=>this.pending.delete(c));
    this.pending.set(c,task);
    this.tail=task;
    return task;
  }
  tick() {return Promise.all(categories.map(c=>this.queue(c)));}
  async analyze(c,manual) {
    const s=this.settings();
    if (!manual && (!s.enabled || !s[c] || this.budget?.().disabled.includes(c==='HOUSE'?'estate':'market'))) return this.state(c,'대기 중','자동 분석 꺼짐');
    this.state(c,'데이터 수집 중');
    const raw=await this.load(c);
    const now=this.clock();
    const {watch,owned,...house}=s.profile;
    const profile=c==='HOUSE'?house:{watch,owned};
    const facts=c==='HOUSE'?housing(raw,now):market(raw,now,profile);
    const at=Date.parse(facts.at);
    if (!Number.isFinite(at) || at>+now+60000 || +now-at>36*3600000) throw Error('오래된 자료');
    const scope=facts.scope;
    const prior=this.one('SELECT * FROM snapshots WHERE category=? AND scope=? ORDER BY at DESC,rowid DESC LIMIT 1',c,scope);
    if (prior && prior.at>at) throw Error('이전 자료');
    const id=hash([c,facts]);
    this.run('INSERT OR IGNORE INTO snapshots VALUES(?,?,?,?,?)',id,c,scope,at,json(facts));
    this.observe?.(c,facts,parse(prior));
    const latest=this.one('SELECT * FROM opinions WHERE category=? ORDER BY rowid DESC LIMIT 1',c);
    const prev=parse(latest);
    const previousFacts=prev && parse(this.one('SELECT data FROM snapshots WHERE id=? AND scope=?',prev.source_snapshot_id,scope));
    const feedback=this.all('SELECT rowid,opinion,note FROM feedback WHERE category=? ORDER BY rowid DESC LIMIT 4',c);
    const signatureFor=({at,...content})=>hash([content,profile,s.criteria,feedback]);
    const timestamp=facts.at;
    const fingerprint=signatureFor(facts);
    if (!manual && latest?.fingerprint===fingerprint) return this.state(c,'분석 완료','변경 없음 · 기존 의견 유지');
    // Compare with the last paid analysis, so small changes can accumulate.
    if (c==='GAME' && this.budget && previousFacts && !manual &&
        latest?.fingerprint===signatureFor(previousFacts) &&
        !materialChange(facts,previousFacts)) return this.state(c,'분석 완료','소폭 변동 · 기존 의견 유지');
    if (!this.send) return this.state(c,'대기 중','서버 OpenAI 키 미설정');
    const signature=hash([id,fingerprint,s.model,s.priority]);
    if (!manual && this.one('SELECT signature FROM attempted WHERE category=?',c)?.signature===signature) {
      return this.state(c,'대기 중','직전 분석 실패 · 새 자료 또는 수동 재분석 대기');
    }
    const periods={};
    if (c==='GAME') for (const days of [1,7,30]) {
      const target=at-days*day;
      const past=parse(this.one('SELECT data FROM snapshots WHERE category=? AND scope=? AND at BETWEEN ? AND ? ORDER BY abs(at-?) LIMIT 1',
        c,scope,target-day/4,target+day/4,target));
      periods[days+'d']=past && new Map(past.rows.map(r=>[r.id,r]));
    }
    const {rows,changes,important}=compare(c,facts,previousFacts,periods);
    if (c==='HOUSE') {
      const assets=Number(profile.assets.replaceAll(',',''));
      for (const row of rows) row.units=row.units.map(unit=>({...unit,
        priceMinusTotalAssetsWon:unit.price>0 && profile.assets.trim() && Number.isSafeInteger(assets) &&
          assets>=0 && /^[0-9,]+$/.test(profile.assets.trim()) ? unit.price-assets : null}));
    }
    const previous=previousFacts && {opinion:prev.opinion,recommendation:prev.recommendation,items:prev.items};
    const context={category:c,scope,at:timestamp,today:dayInKorea(now),profile,criteria:s.criteria,feedback,previous,
      feeBps:facts.feeBps,otherCrafts:facts.otherCrafts,unavailable:facts.unavailable,changes:changes.slice(0,150),
      rows:[],total:rows.length};
    for (const row of rows) {
      if (Buffer.byteLength(json(context))+Buffer.byteLength(json(row))>75000) break;
      context.rows.push(row);
    }
    if (rows.length && !context.rows.length) throw Error('자료가 너무 큼');
    const model=important?s.priority:s.model;
    const req=requestFor(c,model,context);
    const trigger=manual?'manual':!prev?'initial':changes.some(r=>r.fields?.includes('deadline'))?'deadline':
      changes.some(r=>r.event==='신규')?'new':changes.length?'changed':'preferences';
    this.state(c,'분석 중');
    for (let attempt=0;attempt<2;attempt++) {
      if (json(this.settings())!==json(s)) return this.state(c,'대기 중','설정 변경');
      // One token per UTF-8 byte plus framing margin. Uncertain calls retain the reservation.
      const reserve=cost(model,Buffer.byteLength(json(req))+2048,req.max_output_tokens);
      const budget=this.budget?.();
      if (budget) {
        const calls=this.one('SELECT count(*) n FROM usage WHERE day=? AND category=?',dayInKorea(this.clock()),c).n;
        if (calls>=budget[c==='HOUSE'?'estateCalls':'marketCalls'] ||
            (budget.dailyUSD>0 && this.totals().daily+reserve>Math.floor(budget.dailyUSD*1e6)))
          return this.state(c,'대기 중','일일 예산 도달 · AI 분석 중지');
      }
      if (this.totals().monthly+reserve>Math.floor(s.limit*1e6)) return this.state(c,'대기 중','월 한도 부족 · 자동 분석 중지');
      this.run('INSERT OR REPLACE INTO attempted VALUES(?,?)',c,signature);
      const usage=this.run("INSERT INTO usage VALUES(?,?,0,0,?,'reserved',?)",dayInKorea(this.clock()),model,reserve,c).lastInsertRowid;
      let res;
      try {res=await this.send(req);} catch { /* Unknown charge. Keep reservation. */ }
      if (!res?.ok) {
        if (res && res.status<500) this.run("UPDATE usage SET amount=0,state='rejected' WHERE rowid=?",usage);
        if (!attempt && (!res || res.status===429 || res.status>=500)) {
          const retry=Number(res?.headers?.get('retry-after') || 2);
          if (retry<=30) {await this.wait(Math.max(2,retry)*1000);continue;}
        }
        return this.state(c,'분석 실패','OpenAI '+(res?.status ?? '연결 오류')+' · 기존 의견 유지');
      }
      const body=await res.json();
      const input=body.usage?.input_tokens,output=body.usage?.output_tokens;
      if (![input,output].every(n=>Number.isSafeInteger(n)&&n>=0)) throw Error('사용량 누락');
      const amount=cost(model,input,output);
      this.run("UPDATE usage SET input=?,output=?,amount=?,state='reported' WHERE rowid=?",input,output,amount,usage);
      const answer=parseOpinion(body,req,context.rows);
      for (const item of answer.items) {
        const row=context.rows.find(r=>String(r.id)===item.id);
        item.name=row.name;
        if (c==='HOUSE' && (row.canceled || row.overdue)) item.recommendation='보류';
        if (c==='GAME' && item.recommendation==='제작 추천' && !(row.profit>0)) {
          item.recommendation=row.profit==null?'정보 부족':'수익성 부족';
          item.reason='양의 순수익 확인 불가';
        }
      }
      const result={...answer,feedback_ids:feedback.map(f=>f.rowid),analysis_id:randomUUID(),category:c,trigger_type:trigger,source_snapshot_id:id,
        analyzed_at:this.clock().toISOString(),previous_analysis_id:prev?.analysis_id ?? null,
        model:body.model ?? model,token_usage:{input,output},estimated_cost:amount/1e6,
        source_references:[paths[c],...context.rows.map(r=>r.url).filter(Boolean)],
        outcomes:context.rows.filter(r=>r.previous).map(r=>({id:r.id,previous:r.previous,price:r.price,profit:r.profit,start:r.start,end:r.end}))};
      this.run('DELETE FROM attempted WHERE category=?',c);
      this.run('INSERT INTO opinions VALUES(?,?,?,?)',result.analysis_id,c,fingerprint,json(result));
      return this.state(c,answer.important?'중요 정보 발견':'분석 완료');
    }
  }
}
