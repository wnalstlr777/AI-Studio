const site='https://wnalstlr777.github.io';
const message=document.querySelector('p');
if (location.pathname==='/complete') {
  message.textContent='동의를 마쳤습니다. 히나에서 목록이 보이지 않으면 계정 연결을 다시 눌러 주세요.';
  window.close();
} else if (opener) {
  let started=false;
  addEventListener('message',async event=>{
    if (started || event.origin!==site || event.source!==opener) return;
    const {pair,command}=event.data??{};
    if (!/^[a-f0-9-]{72}$/.test(pair) && !command) return;
    started=true;
    const port=event.ports[0];
    function login() {
      document.forms[0].elements.pair.value=pair;
      document.forms[0].submit();
    }
    if (!port) return login();
    const send=async (path,data)=>{
      const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(data),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(35000)});
      if (res.status===401) return null;
      if (!res.ok) throw Error('unavailable');
      return res.json();
    };
    try {
      // Reuse a first-party session even if the dashboard cookie is blocked.
      if (pair) {
        const linked=await send('/resume',{pair});
        if (!linked) {
          port.postMessage({login:true});
          return login();
        }
        port.postMessage({linked:true});
      }
      port.onmessage=async ({data})=>{
        if (data==='received') return window.close();
        if (data!=='list') return;
        try {port.postMessage({result:await send('/characters',{action:'list'})});}
        catch {port.postMessage({error:true});}
      };
      message.textContent='히나로 캐릭터 목록을 불러오는 중입니다.';
      if (command) port.postMessage({result:await send('/characters',command)});
    } catch {
      message.textContent='목록을 가져오지 못했습니다. 내 캐릭터에서 다시 시도하세요.';
      port.postMessage({error:true});
    }
  });
  opener.postMessage('hina-ready',site);
} else message.textContent='히나의 내 캐릭터에서 연결을 시작하세요.';
