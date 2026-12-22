import {characterMarket,characterSession} from './games/character-panel.js';
const box=document.querySelector('#wow-characters');
const note=document.querySelector('#connection');
const [login,unlink]=document.forms;
const reason=new URL(location.href).searchParams.get('auth');
history.replaceState(null,'','/');
function lock() {
  box.open=false;
  box.hidden=true;
  characterSession(null);
  login.hidden=false;
  unlink.hidden=true;
  note.textContent=reason?'동의를 완료하지 못했습니다. 다시 로그인해 주세요.':'계정이 연결되지 않았거나 인증이 만료되었습니다.';
}
async function api(data) {
  const res=await fetch('/characters',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(35000)});
  if (res.status===401) lock();
  if (!res.ok) throw Error('unavailable');
  const result=await res.json();
  const {http,state,total,verified,at}=result.oauth;
  const labels={syncing:'캐릭터 확인 중',linked:'동기화 완료',partial:'일부 상세 정보 확인 대기',
    unverified:'한국 포에버 지원을 확인하지 못했습니다. 이름 등록을 이용하세요.',
    empty:'반환된 캐릭터가 없습니다.',expired:'인증이 만료되었습니다.'};
  note.textContent=(total?'계정 목록 '+total+'명':labels[state]??'계정 조회 실패')+(http?' · HTTP '+http:'')+
    (at?' · '+new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST':'');
  unlink.hidden=false;
  login.hidden=!!total;
  return result;
}
try {
  const result=await api({action:'list'});
  if (result.oauth.total) {
    box.hidden=false;
    let initial=result;
    characterSession(data=>{
      if (initial && data.action==='list') {initial=null;return result;}
      return api(data);
    });
    box.open=true;
    fetch('/games/wow-daily.json').then(r=>r.json()).then(m=>characterMarket(m,false)).catch(()=>{});
  }
} catch {
  if (login.hidden) note.textContent='서버 설정 또는 연결을 확인하세요.';
}
addEventListener('pageshow',event=>{if (event.persisted) location.reload();});
