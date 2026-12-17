// El sitio no decide de qué documento procede un mensaje. Chrome lo identifica.
(() => {
  let sent=0,timer,queued,closed=false;
  const installed=matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
  function forward(data) {
    try {
      if(chrome.runtime?.id)chrome.runtime.sendMessage({...data,web:!installed.matches}).catch(()=>{});
    }catch{}
  }
  function send() {
    if(closed)return;
    sent=Date.now();
    try { forward(JSON.parse(queued)); } catch {}
  }
  document.addEventListener('mi-presencia-web-v2-ytm', event => {
    if(typeof event.detail!=='string' || event.detail.length>4096 || closed)return;
    queued=event.detail;
    clearTimeout(timer);
    const wait=120-(Date.now()-sent);
    if(wait<=0)send();else timer=setTimeout(send,wait);
  });
  window.addEventListener('pagehide',()=>{
    closed=true;
    clearTimeout(timer);
    forward({title:'',artist:'',id:'',cover:'',playing:false,closed:true});
  });
  window.addEventListener('pageshow',()=>{closed=false;});
})();
