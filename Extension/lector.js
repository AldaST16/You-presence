// Lee únicamente el reproductor de YouTube Music. No toca la reproducción.
(() => {
  'use strict';
  const text = el => (el?.textContent ?? '').trim();
  const videoId = value => /^[\w-]{11}$/.test(value || '') ? value : '';
  const normalize = s => (s || '').normalize().trim().toLowerCase();
  const square = value => {
    if (!value || typeof value !== 'string') return '';
    try {
      const u = new URL(value, location.href);
      if (u.protocol !== 'https:' || u.username || u.password || u.port ||
          !/^(?:(?:lh|yt)[0-9]+\.googleusercontent\.com|yt[0-9]+\.ggpht\.com)$/i.test(u.hostname)) return '';
      u.search = ''; u.hash = '';
      if (u.hostname.endsWith('.googleusercontent.com'))
        u.pathname = u.pathname.replace(/=(?:w\d+|s\d+|h\d+)(?:-[a-zA-Z0-9_]+)*$/, '=w512-h512-c-l90-rj');
      return u.href.length<=512 ? u.href : '';
    } catch {return '';}
  };
  function albumCover(bar, meta, player, info, title) {
    // El arte de Media Session puede ser la miniatura rectangular del vídeo.
    // La barra y la cola seleccionada sí incluyen la portada del disco.
    const barTitle = text(bar?.querySelector('.title'));
    const barReady = !barTitle || normalize(barTitle)===normalize(title);
    const elements = barReady ? [
      bar?.querySelector('.thumbnail-image-wrapper img, .image img, img#img, img'),
      document.querySelector('ytmusic-player #song-image img, ytmusic-player #thumbnail img, ytmusic-player .thumbnail img'),
      document.querySelector('ytmusic-player-queue-item[selected] img, ytmusic-player-queue-item[play-button-state="playing"] img')
    ] : [];
    for (const image of elements) {
      const src = square(image?.src) || square(image?.currentSrc);
      if (src) return src;
    }
    let response;
    try { response = player?.getPlayerResponse?.(); } catch {}
    for (const list of [
      barReady && bar?.data?.thumbnail?.thumbnails,
      barReady && bar?.data?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
      info?.thumbnail?.thumbnails,
      response?.videoDetails?.thumbnail?.thumbnails,
      meta?.artwork
    ]) {
      if (!list?.length) continue;
      for (let i=list.length-1;i>=0;i--) {
        const src=square(list[i]?.url || list[i]?.src);
        if(src)return src;
      }
    }
    return '';
  }
  function currentTrack() {
    const bar = document.querySelector('ytmusic-player-bar');
    const player = document.querySelector('ytmusic-player #movie_player, #movie_player');
    const movie = player?.querySelector('video') ?? document.querySelector('ytmusic-player video');
    let meta = navigator.mediaSession?.metadata;
    const barTitle = text(bar?.querySelector('.title'));
    const playing = movie ? !movie.paused && !movie.ended : navigator.mediaSession?.playbackState === 'playing';
    const ad = !!player?.classList.contains('ad-showing') || !!bar?.hasAttribute('ad-playing');
    if (!playing || !(meta?.title || barTitle) || ad) return {title:'',artist:'',cover:'',id:'',ad};
    let info, url;
    try {
      info = player?.getVideoData?.();
      url = player?.getVideoUrl?.();
    } catch { /* El reproductor puede estar cargando. */ }
    let id = videoId(info?.video_id) || videoId(info?.videoId);
    for (const candidate of [url,bar?.querySelector('a[href*="watch?v="]')?.href]) {
      if (!id && candidate) {
        try { id = videoId(new URL(candidate, location.href).searchParams.get('v')); } catch {}
      }
    }
    if (!id) id=videoId(meta?.artwork?.[0]?.src?.match(/\/vi(?:_webp)?\/([\w-]{11})\//)?.[1]);
    // Media Session puede conservar la pista anterior cuando la barra y el
    // reproductor ya muestran la nueva. No mezclar sus datos.
    if (barTitle && normalize(info?.title)===normalize(barTitle) &&
        normalize(meta?.title)!==normalize(barTitle)) meta=null;
    const title = (meta?.title || barTitle).trim();
    const artist = (meta?.artist || text(bar?.querySelector('.byline a')) || info?.author || '').trim();
    if (info?.title && normalize(info.title)!==normalize(title) && normalize(barTitle)!==normalize(title)) id='';
    const cover = albumCover(bar,meta,player,info,title);
    const position = movie?.currentTime ?? player?.getCurrentTime?.() ?? 0;
    const duration = movie?.duration ?? player?.getDuration?.() ?? 0;
    const rate = movie?.playbackRate ?? 1;
    const album = (meta?.album || text(bar?.querySelector('.byline a[href*="/browse/MPRE"]'))).trim();
    return {title:title.slice(0,400),artist:artist.slice(0,400),album:album.slice(0,400),
      cover,id,ad:false,playing:true,position,duration,rate};
  }
  let last='', sent=0, firstTimer, retryTimer, observedTitle, observedImage, previous;
  const observer = new MutationObserver(()=>schedule());
  function observe() {
    const bar=document.querySelector('ytmusic-player-bar');
    const title=bar?.querySelector('.title');
    const img=bar?.querySelector('.thumbnail-image-wrapper img, .image img, img#img, img');
    if(title===observedTitle && img===observedImage)return;
    observedTitle=title; observedImage=img; observer.disconnect();
    if(title)observer.observe(title,{subtree:true,childList:true,characterData:true});
    if(img)observer.observe(img,{attributes:true,attributeFilter:['src','srcset']});
  }
  function report(force=false, firstRead=false) {
    observe();
    const data=currentTrack();
    // Si solo cambió el enlace, esperar la segunda lectura ya programada.
    // Publicar ahora podría bloquear el título correcto durante 5,1 s.
    if (firstRead && data.id && previous?.id && data.id!==previous.id &&
        data.title===previous.title && data.artist===previous.artist) return;
    if (data.playing) previous=data;
    // La posición avanza por sí sola. Solo se vuelve a enviar al saltar,
    // al cambiar el estado o para confirmar que la página sigue abierta.
    const signature=JSON.stringify({...data,position:0});
    if(!force && signature===last && (!data.playing && !data.ad || Date.now()-sent<11000))return;
    last=signature;sent=Date.now();
    document.dispatchEvent(new CustomEvent('mi-presencia-web-v2-ytm',{detail:JSON.stringify(data)}));
  }
  let seek=false;
  function schedule(event) {
    if(event?.type==='seeked' || event?.type==='pageshow')seek=true;
    clearTimeout(firstTimer);
    clearTimeout(retryTimer);
    firstTimer=setTimeout(()=>{report(seek,true);seek=false;},75);
    retryTimer=setTimeout(report,520);
  }
  for (const event of ['playing','pause','ended','seeked','ratechange','durationchange','loadedmetadata','yt-navigate-finish','emptied'])
    document.addEventListener(event,schedule,true);
  window.addEventListener('pageshow',schedule);
  setInterval(report,12000);
  schedule();
})();
