const site='https://wnalstlr777.github.io';
const message=document.querySelector('p');
const login=document.forms[0];
if (location.pathname==='/complete') {
  message.textContent='동의를 마쳤습니다. 연결 창이 목록을 확인합니다.';
  window.close();
} else if (opener) {
  let started=false;
  addEventListener('message',event=>{
    if (started || event.origin!==site || event.source!==opener || !event.ports[0]) return;
    let attempts=0;
    let command=event.data?.command??{action:'list'};
    if (!['list','main','craft','sync','refresh','unlink'].includes(command.action)) return;
    started=true;
    const port=event.ports[0];
    let timer,finished=false,waiting=false,reading=false;
    const deadline=Date.now()+600000;
    function fail(text) {
      finished=true;
      clearTimeout(timer);
      message.textContent=text;
      port.postMessage({error:true});
    }
    port.onmessage=({data})=>{
      if (data==='received') window.close();
    };
    async function read() {
      if (reading || finished) return;
      clearTimeout(timer);
      if (Date.now()>=deadline || opener?.closed) return fail('연결 시간이 지났습니다. 히나에서 다시 시작하세요.');
      reading=true;
      try {
        const response=await fetch('/characters',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(command),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(35000)});
        if (response.status===401 && command.action==='list') {
          login.hidden=false;
          message.textContent=waiting?'공식 로그인을 마치면 목록을 자동으로 가져옵니다.':'아래에서 로그인하세요. 이 창은 열어 두세요.';
          port.postMessage({waiting:true});
          if (waiting) timer=setTimeout(read,3000);
          return;
        }
        const result=response.status===401?null:await response.json();
        if (!response.ok && response.status!==401) throw Error();
        if (result?.oauth?.state==='syncing') {
          if (++attempts<12) {
            waiting=false;
            login.hidden=true;
            message.textContent='계정 목록 확인 완료 · 상세 '+result.oauth.verified+'/'+result.oauth.total+'명';
            command={action:'list'};
            timer=setTimeout(read,2200);
            return;
          }
          result.oauth.state='paused';
        }
        finished=true;
        login.hidden=true;
        message.textContent='히나에 조회 결과를 전달하고 있습니다.';
        port.postMessage({result});
      } catch {fail('캐릭터 조회에 실패했습니다. 연결을 확인하세요.');}
      finally {reading=false;}
    }
    // Keep this first-party window and its verified MessagePort alive across
    // the provider redirect even when all cross-site cookies are blocked.
    login.onsubmit=()=>{
      waiting=true;
      message.textContent='공식 로그인을 마치면 목록을 자동으로 가져옵니다.';
      timer=setTimeout(read,2500);
    };
    addEventListener('focus',()=>{if (waiting) read();});
    read();
  });
  opener.postMessage('hina-ready',site);
} else message.textContent='히나의 내 캐릭터에서 연결을 시작하세요.';
