import {hash} from './facts.js';

const owner='wnalstlr777';
const sources=[
  ['openai/openai-node','Responses API 변경과 SDK 호환성 점검','낮음','Apache-2.0 · API 별도 과금'],
  ['huggingface/transformers','신규 모델의 로컬 추론 가능성 조사','높음','Apache-2.0 · 모델별 약관 확인'],
  ['openai/openai-agents-js','도구 승인·작업 추적 방식을 정책 테스트와 비교','중간','MIT · API 별도 과금'],
  ['mrdoob/three.js','Sea 반사 품질·프레임 회귀 검사에 반영','중간','MIT'],
  ['Unity-Technologies/ml-agents','Unity 에이전트 평가 시나리오 비교','높음','저장소 및 Unity 약관 확인'],
  ['EpicGamesExt/PixelStreamingInfrastructure','Unreal 원격 시연 지연·서버 비용 검토','높음','Unreal 약관 및 서버 요금 확인'],
  ['donmccurdy/glTF-Transform','3D 에셋 압축과 로딩 시간 비교','중간','라이선스 확인 필요'],
];
const api=repo=>'https://api.github.com/repos/'+repo;
export async function github(url,signal) {
  for (let attempt=0;attempt<2;attempt++) {
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),
      headers:{Accept:'application/vnd.github+json'}});
    if (response.ok) return response.json();
    if (attempt || response.status<500) throw Error('HTTP '+response.status);
    await new Promise(resolve=>setTimeout(resolve,1000));
    signal.throwIfAborted();
  }
}
export async function probe(url,signal) {
  const start=performance.now();
  const response=await fetch(url,{method:'HEAD',redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])});
  return {code:response.status,ms:Math.round(performance.now()-start)};
}
export async function sentinel({q,signal,read=github,check=probe,projects=['AI-Studio','Sea','hina-survival']}) {
  const findings=[],errors=[],links=[],failures=[],unavailable=[];
  for (const name of projects) {
    if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name)) continue;
    const repo=owner+'/'+name;
    const url=api(repo)+'/actions/runs?per_page=15&branch=main';
    links.push(url);
    try {
      const {workflow_runs:runs}=await read(url,signal);
      const seen=new Set();
      for (const r of runs) {
        if (r.status!=='completed'||seen.has(r.workflow_id)) continue;
        seen.add(r.workflow_id);
        if (!['failure','timed_out','action_required','startup_failure'].includes(r.conclusion)) continue;
        const key=repo+' · '+r.name;
        failures.push(key);
        findings.push(key+' · '+r.conclusion+' #'+r.id);
        links.push('https://github.com/'+repo+'/actions/runs/'+r.id);
        if (failures.length<=3 && Number.isSafeInteger(r.id)) {
          try {
            const {jobs}=await read(api(repo)+'/actions/runs/'+r.id+'/jobs',signal);
            for (const job of jobs.filter(j=>j.conclusion==='failure').slice(0,2)) {
              const step=job.steps?.find(s=>s.conclusion==='failure');
              errors.push(job.name+' · '+(step?.name??'실패 단계 미확인'));
            }
          } catch {errors.push(key+' · 세부 기록 미확인');}
        }
      }
    } catch(e) {unavailable.push(name+' 작업 조회 '+(/HTTP \d+/.exec(e.message)?.[0]??'실패'));}
    if (['AI-Studio','Sea','hina-survival'].includes(name)) {
      const page='https://'+owner+'.github.io/'+name+'/';
      links.push(page);
      try {
        const {code,ms}=await check(page,signal);
        const old=q.get('latency:'+name);
        q.set('latency:'+name,ms);
        findings.push(name+' HTTP '+code+' · '+ms+'ms'+(old!=null?' (직전 대비 '+(ms-old)+'ms)':''));
        if (code>=400) failures.push(name+' HTTP '+code);
      } catch {unavailable.push(name+' 접속 확인 실패');}
    }
  }
  const previous=q.get('incidents',[]);
  const resolved=previous.filter(x=>!failures.includes(x)&&!unavailable.some(s=>x.includes(s.split(' ')[0])));
  const recurring=failures.filter(x=>!previous.includes(x)&&q.get('seen:'+hash(x)));
  for (const x of failures) q.set('seen:'+hash(x),true);
  if (!signal.aborted) q.set('incidents',[...new Set([...failures,...previous.filter(x=>!resolved.includes(x))])]);
  const urgent=failures.length>0;
  return {priority:urgent?'P0':unavailable.length?'P1':resolved.length?'P2':'P3',sources:links,dataTimestamp:q.now(),
    topic:hash([failures,unavailable]),summary:urgent?'실패 감지 · '+failures.join(', '):unavailable.length?'감시 일부 미확인':resolved.length?'이전 장애 해소 확인':'감시 중인 프로젝트 이상 없음',
    findings:[...findings,...unavailable,...recurring.map(x=>'재발 · '+x),...resolved.map(x=>'해소 · '+x)],
    errors,failures,resolved,opinion:urgent?'배포 또는 테스트 신뢰성에 영향이 있습니다. 로그 확인 전 원인은 미확정입니다.':
      unavailable.length?'API 권한과 서비스 연결 상태를 확인하세요.':'새로운 실패가 없습니다.',
    recommendations:urgent?['실패한 단계와 직전 정상 실행을 비교하고 재현하세요.']:['다음 검사까지 관찰하세요.'],
    suggestedTasks:urgent?['diagnosis']:[]};
}

export async function scout({q,signal,read=github}) {
  const findings=[],links=[],errors=[],proposals=[];
  for (const [repo,impact,difficulty,terms] of sources) {
    const url=api(repo)+'/releases/latest';
    try {
      let r;
      try { r=await read(url,signal); }
      catch (e) {
        if (e.message!=='HTTP 404') throw e;
        const tags=await read(api(repo)+'/tags?per_page=1',signal);
        r={tag_name:tags[0]?.name,tagOnly:true,name:'태그 · 정식 릴리스 여부 미확인'};
      }
      if (!r.tag_name || (!r.tagOnly && !Number.isFinite(Date.parse(r.published_at)))) throw Error();
      if (q.get('release:'+repo)===r.tag_name) continue;
      q.set('release:'+repo,r.tag_name);
      links.push('https://github.com/'+repo+(r.tagOnly?'/tags':'/releases'));
      findings.push(repo+' '+String(r.tag_name).slice(0,80)+' · '+(r.published_at?.slice(0,10)??'날짜 미확인')+' · '+String(r.name??'').slice(0,100));
      proposals.push(impact+' · 난이도 '+difficulty+' · '+terms);
    } catch {errors.push(repo+' 릴리스 미확인');}
  }
  return {summary:'기술 릴리스 '+findings.length+'건 발견',priority:findings.length?'P2':'P3',
    status:errors.length===sources.length?'failed':findings.length?'completed':'unchanged',dataTimestamp:q.now(),
    findings,errors,sources:links,opinion:proposals[0]??'검증된 신규 도입 후보 없음',recommendations:proposals};
}
