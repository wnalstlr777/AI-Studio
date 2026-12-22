const site='https://wnalstlr777.github.io';
const message=document.querySelector('p');
if (location.pathname==='/complete') {
  message.textContent='연결했습니다. 히나의 내 캐릭터에서 확인하세요.';
  window.close();
} else if (opener) {
  addEventListener('message',event=>{
    if (event.origin!==site || event.source!==opener || !/^[a-f0-9-]{72}$/.test(event.data?.pair)) return;
    document.forms[0].elements.pair.value=event.data.pair;
    document.forms[0].submit();
  });
  opener.postMessage('hina-ready',site);
} else message.textContent='히나의 내 캐릭터에서 연결을 시작하세요.';
