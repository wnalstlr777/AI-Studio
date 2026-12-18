import {randomUUID} from 'node:crypto';
import {dayInKorea} from '../house/data.js';
import {registry,TaskQueue,allowed} from './registry.js';
import {review,notify,rollup} from './reporting.js';
import {scout,sentinel} from './adapters.js';
import {hash} from './facts.js';

const defaults={alerts:true,threshold:20,reminder:360,dailyUSD:0,estateCalls:4,marketCalls:4,disabled:[]};
const minutes=60000;
const parse=row=>row && JSON.parse(row.report);

const ratio=(a,b)=>b?Math.round(a/b*100):null;
export class Studio {
  constructor(brain,adapters={}) {
    this.brain=brain;
    this.q=new TaskQueue(brain);
    this.adapters=adapters;
    this.pending=new Map();
    this.running=new Map();
    this.q.on('report',r=>notify(this.q,r,this.policy()));
    brain.budget=()=>this.policy();
    brain.observe=(category,facts,prior)=>{
      const agent=category==='HOUSE'?'estate':'market';
      const t=this.running.get(agent);
      if (!t) return;
      this.q.transition(t,'ANALYZING');
      t.facts=review(category,facts,prior,this.policy().threshold,brain.settings().profile);
      const profile=brain.settings().profile;
      t.key=hash([facts.scope,facts.rows,facts.districtMarket,facts.unavailable,facts.feeBps,category==='GAME'?[profile.owned,profile.watch]:[profile.areas,profile.size,profile.assets]]);
      if (this.q.get('key:'+agent)===t.key) {
        const last=this.q.latest(agent);
        if (last && last.status!=='failed') {
          t.facts={...last,dataTimestamp:facts.at,status:'unchanged',suggestedTasks:[]};
        }
      }
    };
  }
  policy(){return {...defaults,...this.q.get('policy',{})};}
  configure(s) {
    if (Object.keys(s).length!==Object.keys(defaults).length || !Object.keys(defaults).every(k=>Object.hasOwn(s,k)) ||
        typeof s.alerts!=='boolean'||!Array.isArray(s.disabled)||s.disabled.some(k=>!registry.has(k)) ||
        !Number.isFinite(s.dailyUSD)||s.dailyUSD<0||s.dailyUSD>10000 ||
        ![s.threshold,s.reminder,s.estateCalls,s.marketCalls].every(n=>Number.isInteger(n)&&n>=0&&n<=10080) ||
        !s.threshold || s.reminder<15) throw Error('잘못된 정책');
    const before=this.policy();
    this.q.set('policy',s);
    if (before.threshold!==s.threshold) this.q.set('key:market',null);
    for (const agent of before.disabled) if (!s.disabled.includes(agent)) this.q.set('next:'+agent,0);
  }
  enabled(agent) {
    const cfg=this.brain.settings(),c=registry.get(agent).category;
    return cfg.enabled && (!c||cfg[c]) && !this.policy().disabled.includes(agent);
  }
  pendingDecisions(){return this.brain.all("SELECT * FROM decisions WHERE status='waiting' ORDER BY at DESC");}
  decide({id,accept,note=''}) {
    if (typeof accept!=='boolean'||typeof note!=='string'||note.length>500) throw Error('입력 오류');
    const item=this.brain.one("SELECT * FROM decisions WHERE id=? AND status='waiting'",id);
    if (!item) throw Error('이미 처리된 업무');
    this.brain.run("UPDATE decisions SET status=?,note=?,at=? WHERE id=?",accept?'approved':'rejected',note,this.q.now(),id);
    this.q.set('decision:'+hash(item.subject),{accept,note});
    this.brain.run("UPDATE tasks SET state='IDLE' WHERE id=?",item.task);
    // Approval releases a local handoff only. No outbound write credentials exist in this process.
    this.q.finish(this.q.start('operator','decision'),{summary:accept?'승인 · 실행 담당자 전달 대기':'거절 · 초안 보관',
      findings:[item.subject,note],opinion:'외부 변경은 실행되지 않았습니다.',sources:[item.task]});
  }
  evaluate({id,type,note=''}) {
    const report=parse(this.brain.one('SELECT report FROM tasks WHERE id=? AND report IS NOT NULL',id));
    if (!report || !['mute','verified','solution','correct','incorrect'].includes(type)||typeof note!=='string'||note.length>500) throw Error('평가 확인');
    if (type==='mute') {
      const alert=this.brain.one('SELECT topic FROM alerts WHERE id=?',id);
      if (!alert) throw Error('알림 없음');
      this.q.set('mute:'+alert.topic,+this.brain.clock()+86400000);
    }
    if (type==='solution' && (!note.trim()||!report.failures?.length)) throw Error('해결 기록 확인');
    if (['correct','incorrect'].includes(type) && !report.ai) throw Error('예측 근거 없음');
    this.q.set('evaluation:'+id+':'+(type==='incorrect'?'correct':type),{type,note,agent:report.agentId,
      failures:report.failures??[],at:this.q.now()});
  }
  metrics() {
    const db=this.brain;
    const {total,ok}=db.one("SELECT count(*) total,sum(state!='ERROR') ok FROM tasks WHERE report IS NOT NULL");
    const records=db.all("SELECT value FROM studio WHERE key LIKE 'evaluation:%'").map(r=>JSON.parse(r.value));
    const n=k=>records.filter(r=>r.type===k).length;
    const feedback=db.one('SELECT count(*) n FROM feedback').n;
    const applied=db.one(`SELECT count(*) n FROM feedback f WHERE EXISTS
      (SELECT 1 FROM opinions o WHERE o.category=f.category AND json_extract(o.data,'$.analyzed_at')>f.at
       AND EXISTS (SELECT 1 FROM json_each(o.data,'$.feedback_ids') WHERE value=f.rowid))`).n;
    const resolved=db.one("SELECT sum(json_array_length(report,'$.resolved')) n FROM tasks WHERE agent='sentinel'").n??0;
    const verified=Object.fromEntries([...registry.keys()].map(k=>[k,records.filter(r=>r.type==='verified'&&r.agent===k).length]));
    return {total,ok:ok??0,success:ratio(ok,total),resolved,verified,feedback,applied,reflection:ratio(applied,feedback),
      correct:n('correct'),evaluated:n('correct')+n('incorrect'),accuracy:ratio(n('correct'),n('correct')+n('incorrect')),savedMinutes:null};
  }
  archive() {
    const m=this.metrics();
    return {summary:'검증 지식 '+Object.values(m.verified).reduce((a,b)=>a+b,0)+'건 · 해소 '+m.resolved+'건',
      findings:['반영된 평가 '+m.applied+' / '+m.feedback],sources:['SQLite · tasks, feedback, opinions'],
      opinion:'검증된 기록과 미검증 판단을 구분해 보관합니다.',priority:'P3'};
  }
  follow(t,r) {
    for (const kind of r.suggestedTasks ?? []) {
      const target={preferences:'archive',materials:'market',diagnosis:'archive'}[kind];
      if (!target || !this.enabled(target) || t.depth>=2) continue;
      const child=this.q.start(target,kind,t);
      const findings=[];
      if (kind==='preferences') {
        const {areas,size}=this.brain.settings().profile;
        findings.push('관심 지역 '+(areas||'미등록')+' · 희망 면적 '+(size||'미등록'));
      } else if (kind==='materials') findings.push(...r.related);
      else {
        const solutions=this.brain.all("SELECT value FROM studio WHERE key LIKE 'evaluation:%:solution' ORDER BY rowid DESC")
          .map(row=>JSON.parse(row.value)).filter(e=>e.failures.some(f=>r.failures.includes(f))).slice(0,3);
        findings.push(...solutions.map(e=>'이전 해결 기록 · '+e.note));
        if (this.enabled('operator')) this.draft(child,r,findings);
      }
      this.q.finish(child,{summary:findings.length?'추가 근거 확인':'추가 근거 부족',findings,
        priority:'P3',sources:[t.id],dataTimestamp:r.dataTimestamp});
      r.recommendations.push(...findings);
    }
  }
  draft(parent,r,findings) {
    const subject=r.failures.join(', ')+' · 실패 재현 및 회귀 검사 요청';
    if (this.q.get('decision:'+hash(subject)) || this.brain.one("SELECT id FROM decisions WHERE subject=? AND status='waiting'",subject)) return;
    const t=this.q.start('operator','draft',parent);
    this.brain.run('INSERT INTO decisions VALUES(?,?,?,?,?,?)',randomUUID(),t.id,subject,'waiting',this.q.now(),'');
    this.q.finish(t,{requiresApproval:true,summary:subject,findings:[...r.errors,...findings],sources:r.sources,
      opinion:'Codex 초안 · 실패 단계를 재현하고 원인을 격리한 뒤 최소 수정과 회귀 결과를 첨부하세요. 병합·배포는 별도 승인 대상입니다.'});
  }
  async execute(t,manual) {
    const {agent}=t,category=registry.get(agent).category;
    const q=this.q;
    this.running.set(agent,t);
    q.transition(t,['archive','operator'].includes(agent)?'EXECUTING':'COLLECTING');
    try {
      let result;
      if (category) {
        const prev=this.brain.one('SELECT id FROM opinions WHERE category=? ORDER BY rowid DESC LIMIT 1',category);
        await this.brain.queue(category,manual);
        const state=this.brain.states[category];
        if (!t.facts) throw Error('입력 미확인');
        result=t.facts;
        const opinion=this.brain.one('SELECT id,data FROM opinions WHERE category=? ORDER BY rowid DESC LIMIT 1',category);
        if (opinion && opinion.id!==prev?.id) {
          const ai=JSON.parse(opinion.data);
          result.ai={id:ai.analysis_id,opinion:ai.opinion,model:ai.model};
          result.status='completed';
          if (ai.important) result.priority='P1';
        } else if (result.status!=='unchanged') delete result.ai;
        if (state.status==='분석 실패') {
          result.errors=[state.detail];
          result.status='failed';
          result.priority='P1';
          result.summary='AI 분석 실패 · '+result.summary;
        }
        q.set('key:'+agent,t.key);
      } else if (agent==='archive') result=this.archive();
      else if (agent==='operator') result={summary:'일정·승인 대기열 확인',priority:'P3',
        findings:this.pendingDecisions().map(d=>d.subject),sources:['SQLite · decisions'],opinion:'승인 전 외부 작업 차단'};
      else {
        const signal=AbortSignal.timeout(45000);
        const collect=registry.get(agent).collect ?? (agent==='sentinel'?sentinel:agent==='scout'?scout:null);
        if (!collect) throw Error('수집기 미등록');
        result=await collect({...this.adapters,q,signal});
        signal.throwIfAborted();
      }
      if (agent==='sentinel' && result.failures?.length && q.latest(agent)?.topic===result.topic) result.suggestedTasks=[];
      if (result.requiresApproval && agent!=='operator') throw Error('승인 초안은 OPERATOR만 생성');
      q.transition(t,'REPORTING');
      if (result.status!=='unchanged') this.follow(t,result);
      return q.finish(t,result);
    } catch {
      return q.finish(t,{summary:agent.toUpperCase()+' 수집 실패 · 최신 자료 확인 필요',status:'failed',
        priority:'P1',errors:['시간 초과 또는 입력 오류'],sources:[category??agent],opinion:'기존 자료로 신규 판단을 보류합니다.',
        recommendations:['원본 응답과 마지막 정상 시각을 확인하세요.']});
    } finally {
      this.running.delete(agent);
      this.pending.delete(agent);
      q.set('next:'+agent,+this.brain.clock()+registry.get(agent).minutes*minutes);
    }
  }
  enqueue(agent,manual=false) {
    if (!registry.has(agent)||!allowed(2,'refresh')) throw Error('지원하지 않는 업무');
    if (this.pending.has(agent)) return this.pending.get(agent);
    const task=this.q.start(agent,manual?'manual':'refresh');
    const job=Promise.resolve().then(()=>this.execute(task,manual));
    this.pending.set(agent,job);
    return job;
  }
  reports(){return [...registry.keys()].filter(k=>this.enabled(k)).map(k=>this.q.latest(k)).filter(Boolean);}
  direct(instruction) {
    if (typeof instruction!=='string' || instruction.length>200) throw Error('지시 확인');
    const keywords={estate:/청약|아파트|전세|부동산|estate/i,market:/게임|경매|제작|시세|market/i,
      sentinel:/장애|오류|테스트|배포|검사|sentinel/i,scout:/기술|모델|엔진|라이브러리|scout/i,
      archive:/기억|기록|피드백|archive/i,operator:/일정|보고|승인|operator/i};
    const targets=Object.keys(keywords).filter(k=>keywords[k].test(instruction)&&this.enabled(k));
    if (!targets.length || /결제|병합|삭제|전송|발송|권한|배포해|배포 실행/.test(instruction)) throw Error('내부 조회 요청만 허용');
    this.q.set('priority',targets);
    return Promise.all(targets.map(k=>this.enqueue(k))).then(()=>this.tick());
  }
  async tick(force=false) {
    const now=+this.brain.clock();
    const due=[...registry.keys()].filter(k=>this.enabled(k)&&
      ((force && registry.get(k).category)||now>=this.q.get('next:'+k,0)));
    const priority=this.q.get('priority',[]);
    due.sort((a,b)=>Number(priority.includes(b))-Number(priority.includes(a)) || (this.q.latest(a)?.priority??'P2').localeCompare(this.q.latest(b)?.priority??'P2'));
    await Promise.allSettled(due.map(k=>this.enqueue(k)));
    if (this.brain.settings().enabled && !this.pending.size) {
      const next=this.agents().filter(a=>a.next).map(a=>a.next).sort()[0];
      const reports=this.reports().sort((a,b)=>Number(priority.includes(b.agentId))-Number(priority.includes(a.agentId)));
      this.q.set('current',rollup(this.q,this.brain.clock(),reports,this.pendingDecisions().map(d=>d.subject),next));
    }
  }
  agents(){
    return [...registry].map(([id,meta])=>{
      const last=this.q.latest(id);
      const waiting=id==='operator' && this.pendingDecisions().length;
      const task=this.brain.one('SELECT * FROM tasks WHERE agent=? AND report IS NULL ORDER BY rowid LIMIT 1',id);
      const next=this.q.get('next:'+id);
      return {id,...meta,last,task,state:task?.state??(!this.enabled(id)?'DISABLED':waiting?'WAITING':last?.status==='failed'?'ERROR':'IDLE'),
        next:this.enabled(id)&&next?new Date(next).toISOString():null};
    });
  }
  view() {
    const db=this.brain;
    return {agents:this.agents(),policy:this.policy(),metrics:this.metrics(),current:this.q.get('current'),
      reports:db.all('SELECT data FROM rollups ORDER BY day DESC LIMIT 7').map(r=>JSON.parse(r.data)),
      alerts:db.all('SELECT report,topic FROM alerts ORDER BY rowid DESC LIMIT 10')
        .filter(a=>this.q.get('mute:'+a.topic,0)<=+db.clock()).map(parse),
      timeline:db.all('SELECT * FROM tasks ORDER BY rowid DESC LIMIT 40').map(t=>({...t,report:parse(t)})),
      decisions:this.pendingDecisions().map(d=>({...d,draft:parse(db.one('SELECT report FROM tasks WHERE id=?',d.task))})),usage:db.all('SELECT category,count(*) calls,sum(input+output) tokens,sum(amount) amount FROM usage WHERE day=? GROUP BY category',dayInKorea(db.clock()))};
  }
}
