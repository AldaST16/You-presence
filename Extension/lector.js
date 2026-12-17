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
  const imageSelector = '.thumbnail-image-wrapper img, .image img, img#img, img';
  const sourceId = data => videoId(data?.videoId) || videoId(data?.video_id) ||
    videoId(data?.navigationEndpoint?.watchEndpoint?.videoId);
  const sameTrack = (a,b) => !!a && !(a.id && b.id && a.id!==b.id) &&
    normalize(a.title)===normalize(b.title) && normalize(a.artist)===normalize(b.artist);
  function thumbnail(list) {
    for (let i=(list?.length || 0)-1;i>=0;i--) {
      const src=square(list[i]?.url || list[i]?.src);
      if(src)return src;
    }
    return '';
  }
  // Conservar una sola referencia para reconocer la imagen que YouTube Music
  // aún muestra durante el cambio, incluso si entre pistas hay una pausa.
  let lastArtwork;
  function albumCover(bar, meta, player, info, track, firstRead) {
    const {id,title,artist,album}=track;
    const queue=document.querySelector('ytmusic-player-queue-item[selected], ytmusic-player-queue-item[play-button-state="playing"]');
    const row=queue?.data?.playlistPanelVideoRenderer || queue?.data;
    const barData=bar?.data?.playlistPanelVideoRenderer || bar?.data;
    const matches = s => !s || normalize(s)===normalize(title);
    const ready = (data,label) => matches(label) && (!sourceId(data) || sourceId(data)===id);
    const barReady=ready(barData,text(bar?.querySelector('.title')));
    const rowReady=ready(row,text(queue?.querySelector('.song-title, .title')));
    const same=sameTrack(lastArtwork,track);
    const sameAlbum=album && artist && normalize(album)===normalize(lastArtwork?.album) &&
      normalize(artist)===normalize(lastArtwork?.artist);
    // Las imágenes con ID de pista son preferibles a un <img> reciclado.
    // Dos pistas de un mismo disco pueden tener exactamente la misma URL.
    let details;
    try { details=player?.getPlayerResponse?.()?.videoDetails; } catch {}
    const sources=[barReady && barData,rowReady && row,
      matches(info?.title) && info,matches(details?.title) && details];
    for (const data of sources) {
      if (!id || sourceId(data)!==id) continue;
      const src=thumbnail(data.thumbnail?.thumbnails) ||
        thumbnail(data.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails);
      if (src && (src!==lastArtwork?.cover || same || sameAlbum)) return src;
    }
    // A veces el <img> cambia antes que el título. No adelantar la portada
    // de la siguiente canción mientras siga sonando la anterior.
    if (same) return lastArtwork.cover;
    function image(el) {
      const src=square(el?.src);
      if (src && src!==lastArtwork?.cover) return src;
      return square(el?.currentSrc) || src;
    }
    const fromBar=barReady && image(bar?.querySelector(imageSelector));
    const candidates=[
      fromBar,
      rowReady && image(queue?.querySelector('img')),
      matches(meta?.title) && thumbnail(meta?.artwork),
      barReady && thumbnail(barData?.thumbnail?.thumbnails),
      barReady && thumbnail(barData?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
      barReady && image(document.querySelector('ytmusic-player #song-image img, ytmusic-player #thumbnail img, ytmusic-player .thumbnail img'))
    ];
    const fresh=candidates.find(src=>src && src!==lastArtwork?.cover);
    if (fresh) return fresh;
    if (!firstRead && fromBar && sameAlbum) return fromBar;
    return '';
  }
  function currentTrack(firstRead) {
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
    const position = movie?.currentTime ?? player?.getCurrentTime?.() ?? 0;
    const duration = movie?.duration ?? player?.getDuration?.() ?? 0;
    const rate = movie?.playbackRate ?? 1;
    const album = (meta?.album || text(bar?.querySelector('.byline a[href*="/browse/MPRE"]'))).trim();
    const track={title:title.slice(0,400),artist:artist.slice(0,400),album:album.slice(0,400),
      id,ad:false,playing:true,position,duration,rate};
    track.cover=albumCover(bar,meta,player,info,track,firstRead);
    return track;
  }
  let last='', sent=0, firstTimer, retryTimer, observedBar, observedTitle, observedImage, previous;
  const observer = new MutationObserver(()=>schedule());
  function observe() {
    const bar=document.querySelector('ytmusic-player-bar');
    if (observedBar!==bar) {
      observedBar?.removeEventListener?.('load',schedule,true);
      observedBar=bar;
      // La barra puede sustituir el elemento img completo al cargar una pista.
      bar?.addEventListener?.('load',schedule,true);
    }
    const title=bar?.querySelector('.title');
    const img=bar?.querySelector(imageSelector);
    if(title===observedTitle && img===observedImage)return;
    observedTitle=title; observedImage=img; observer.disconnect();
    if(title)observer.observe(title,{subtree:true,childList:true,characterData:true});
    if(img)observer.observe(img,{attributes:true,attributeFilter:['src','srcset']});
  }
  function report(force=false, firstRead=false) {
    observe();
    const data=currentTrack(firstRead);
    // Si solo cambió el enlace, esperar la segunda lectura ya programada.
    // Publicar ahora podría bloquear el título correcto durante 5,1 s.
    if (firstRead && data.id && previous?.id && data.id!==previous.id &&
        data.title===previous.title && data.artist===previous.artist) return;
    // Dar a la barra hasta la segunda lectura para sustituir la portada.
    // Si no llega, compartir la pista sin reutilizar la imagen anterior.
    if (firstRead && data.playing && !data.cover && lastArtwork && !sameTrack(previous,data)) return;
    if (data.playing) previous=data;
    if (data.cover) lastArtwork=data;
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
