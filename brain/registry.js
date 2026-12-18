import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';

export const registry = new Map([
  ['estate',{label:'부동산',category:'HOUSE',minutes:15}],
  ['market',{label:'게임 경제',category:'GAME',minutes:15}],
  ['sentinel',{label:'프로젝트 감시',minutes:15}],
  ['scout',{label:'기술 탐색',minutes:1440}],
  ['archive',{label:'기억 관리',minutes:60}],
  ['operator',{label:'자동화',minutes:15}],
]);
export const states=['IDLE','COLLECTING','ANALYZING','REPORTING','EXECUTING','WAITING','ERROR','DISABLED'];
export const actions={observe:0,report:1,refresh:2,research:2,draft:2,request:2};
export function allowed(level,action,{approved=false,preauthorized=[]}={}) {
  if (!Number.isInteger(level)||level<0||level>4) return false;
  if (Object.hasOwn(actions,action)) return level>=actions[action];
  return ['issue','deploy','merge','send','delete','payment','permissions'].includes(action) &&
    ((level>=3 && approved) || (level===4 && preauthorized.includes(action)));
}
export function envelope(task,time,fields) {
  const report={status:'completed',priority:'P2',summary:'',findings:[],opinion:'',recommendations:[],
    confidence:null,sources:[],dataTimestamp:null,requiresApproval:false,suggestedTasks:[],errors:[],
    ...fields,agentId:task.agent,taskId:task.id,timestamp:time};
  if (!/^P[0-3]$/.test(report.priority) || !report.summary || !['completed','failed','unchanged'].includes(report.status) ||
    !['findings','recommendations','sources','suggestedTasks','errors'].every(k=>Array.isArray(report[k])) ||
    report.confidence!==null) throw Error('잘못된 보고');
  return report;
}

export class TaskQueue extends EventEmitter {
  constructor(db) {
    super();
    this.db=db;
    db.db.exec(`
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,agent TEXT,kind TEXT,parent TEXT,depth INTEGER,
        created TEXT,updated TEXT,state TEXT,report TEXT,attempts INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS tasks_agent ON tasks(agent,updated);
      CREATE TABLE IF NOT EXISTS studio(key TEXT PRIMARY KEY,value TEXT);
      CREATE TABLE IF NOT EXISTS decisions(id TEXT PRIMARY KEY,task TEXT,subject TEXT,status TEXT,at TEXT,note TEXT);
      CREATE TABLE IF NOT EXISTS alerts(id TEXT PRIMARY KEY,topic TEXT,at TEXT,report TEXT);
      CREATE TABLE IF NOT EXISTS rollups(day TEXT PRIMARY KEY,data TEXT);
    `);
    for (const t of db.all('SELECT * FROM tasks WHERE report IS NULL')) {
      this.finish(t,{summary:'재시작으로 작업 중단',status:'failed',priority:'P3',errors:['중단 · 다음 주기에 재확인']});
    }
  }
  now(){return this.db.clock().toISOString();}
  get(k,fallback=null) {
    const row=this.db.one('SELECT value FROM studio WHERE key=?',k);
    return row?JSON.parse(row.value):fallback;
  }
  set(k,v){this.db.run('INSERT OR REPLACE INTO studio VALUES(?,?)',k,JSON.stringify(v));}
  start(agent,kind,parent) {
    if (!registry.has(agent) || (parent && parent.depth>=2)) throw Error('등록 또는 깊이 확인');
    const t={agent,id:randomUUID(),kind,depth:parent?parent.depth+1:0};
    this.db.run('INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?,NULL,0)',t.id,agent,kind,parent?.id??null,t.depth,this.now(),this.now(),'WAITING');
    return t;
  }
  transition(t,state) {
    if (!states.includes(state)) throw Error('상태 확인');
    this.db.run('UPDATE tasks SET state=?,updated=? WHERE id=? AND report IS NULL',state,this.now(),t.id);
  }
  finish(t,fields) {
    const r=envelope(t,this.now(),fields);
    const state=r.status==='failed'?'ERROR':r.requiresApproval?'WAITING':'IDLE';
    if (this.db.run('UPDATE tasks SET state=?,updated=?,report=? WHERE id=? AND report IS NULL',
      state,r.timestamp,JSON.stringify(r),t.id).changes) this.emit('report',r);
    return r;
  }
  latest(agent) {
    const row=this.db.one('SELECT report FROM tasks WHERE agent=? AND report IS NOT NULL ORDER BY rowid DESC LIMIT 1',agent);
    return row && JSON.parse(row.report);
  }
}
