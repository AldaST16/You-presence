const el = id => document.getElementById(id);
const connectLabel = el('connectLabel').textContent;
const messages = {
  cancelled: 'Conexión cancelada. Puedes volver a intentarlo.',
  authLoad: 'No se pudo abrir Discord. Revisa tu conexión e inténtalo de nuevo.',
  consent: 'Inicia sesión en Discord y confirma el permiso para compartir tu música.',
  authWindow: 'No se pudo abrir la ventana de Discord. Vuelve a intentarlo.',
  noReturn: 'La conexión quedó incompleta. Pulsa el botón para reintentarlo.',
  refused: 'No autorizaste la conexión. Tu música sigue sin compartirse.',
  client: 'Discord no acepta esta versión de YouMusic. Comprueba si hay una actualización.',
  authRequest: 'Discord no aceptó la solicitud de conexión.',
  authServer: 'Discord no está disponible en este momento. Inténtalo más tarde.',
  authResponse: 'Discord no pudo completar la autorización.',
  callback: 'No se pudo verificar la respuesta de Discord. Inténtalo de nuevo.',
  scope: 'Discord no concedió permiso para compartir tu música.',
  exchange: 'No se pudo completar la conexión con Discord. Vuelve a intentarlo.',
  expired: 'Tu sesión caducó. Vuelve a conectar con Discord.',
  denied: 'Discord no permitió compartir tu música. El envío se ha detenido.',
  network: 'No se pudo contactar con Discord.',
  limit: 'Discord ha limitado las actualizaciones. Espera unos segundos.',
  activity: 'Discord no aceptó la actualización de tu actividad.',
  revoke: 'Se borraron las credenciales locales. Revisa Discord → Ajustes → Aplicaciones autorizadas y retira el permiso allí.',
  cleanup: 'Se cerró la conexión. La actividad anterior podría seguir visible hasta que caduque.',
  storage: 'No se pudo recuperar la autorización de este perfil. Revisa Aplicaciones autorizadas en Discord y vuelve a conectar.',
  unknown: 'No se completó la operación. Vuelve a abrir la extensión.'
};
const options = {enabled:'enabled', progressPref:'progress', link:'link', artistPref:'artist'};
const clock = value => {
  const s = Math.max(0,Math.floor(value / 1000));
  const pad = t => String(t).padStart(2,'0');
  return (s >= 3600 ? Math.floor(s/3600) + ':' + pad(Math.floor(s/60)%60) : Math.floor(s/60)) + ':' + pad(s%60);
};
let busy = '', song, canCancel = false, revision = 0;

function connectionState(signing, waiting) {
  canCancel = !!signing;
  el('connect').disabled = !!waiting && !canCancel;
  el('connectLabel').textContent = canCancel ? 'Cancelar espera' : waiting ? 'Espera unos segundos…' : connectLabel;
}

function tick() {
  if (!song?.length) return;
  const pos = Math.max(0,Math.min(Date.now()-song.start,song.length));
  el('elapsed').textContent = clock(pos);
  el('total').textContent = clock(song.length);
  el('progress').value = pos / song.length;
}
function render(data) {
  const {linked, prefs, signing, visible, pendingRemoval, error, waiting} = data;
  const notice = signing || !error ? '' : (messages[error] || messages.unknown) +
    (linked && waiting ? ' Se reintentará automáticamente.' : '');
  el('alert').hidden = !notice;
  if (el('notice').textContent !== notice) el('notice').textContent = notice;
  el('retry').hidden = !linked || waiting || !notice;
  connectionState(signing,waiting);
  if (!prefs) {
    el('status').textContent = 'No se pudo comprobar la conexión';
    el('setup').hidden = false;
    el('controls').hidden = el('footer').hidden = true;
    return;
  }
  song = data.song;
  document.body.classList.toggle('live',visible);
  document.body.classList.toggle('playing',!!song);
  el('status').textContent = signing ? 'Esperando autorización' : !linked ? 'Sin conectar a Discord' :
    pendingRemoval ? 'Retirando actividad' : !prefs.enabled ? 'Envío en pausa' :
    visible ? 'Actividad enviada a Discord' : error ? 'Sin sincronizar' : song ? 'Actualizando actividad…' : 'Discord conectado';
  el('title').textContent = song?.title || 'YouTube Music';
  el('artist').textContent = song ? song.artist || 'Sin artista' : 'Esperando reproducción';
  el('title').title = el('title').textContent;
  el('artist').title = el('artist').textContent;
  el('origin').textContent = !song ? '' : song.web ? 'Pestaña web' : 'App web';
  el('time').hidden = !song?.length;
  tick();
  el('setup').hidden = linked;
  el('controls').hidden = el('footer').hidden = !linked;
  if (!linked) confirmDisconnect(false);
  for (const [id,key] of Object.entries(options)) el(id).checked = prefs[key];
}
async function send(op='view',extra={}) {
  // La ventana de autorización puede desaparecer sin resolver el mensaje
  // inicial. Permitir consultar el estado y descartar respuestas antiguas.
  if (op === 'view' && busy && busy !== 'connect') return;
  if (op !== 'view') { busy = op; revision++; }
  const request = revision;
  try {
    const data = await chrome.runtime.sendMessage({op,...extra});
    if (request !== revision) return;
    if (op === 'view' && busy === 'connect' && !data?.signing) {
      busy = '';
      revision++;
    }
    render(data || {error:'unknown'});
  } catch { if (request === revision) render({error:'unknown'}); }
  finally { if (op !== 'view' && request === revision) { busy = ''; revision++; } }
}
for (const [id,field] of Object.entries(options)) {
  el(id).onchange = () => send('set',{field,value:el(id).checked});
}
el('connect').onclick = () => {
  if (el('connect').disabled || (busy && busy !== 'connect')) return;
  el('connect').disabled = true;
  if (canCancel) return send('cancel');
  el('alert').hidden = true;
  el('status').textContent = 'Esperando autorización';
  el('connectLabel').textContent = 'Abriendo Discord…';
  return send('connect');
};
el('retry').onclick = () => send('retry');
function confirmDisconnect(show) {
  el('confirm').hidden = !show;
  el('disconnect').hidden = show;
}
el('disconnect').onclick = () => confirmDisconnect(true);
el('cancel').onclick = () => confirmDisconnect(false);
el('yes').onclick = () => { confirmDisconnect(false); send('disconnect'); };
send();
setInterval(() => { if (!document.hidden) tick(); }, 1000);
setInterval(() => { if (!document.hidden) send(); }, 2000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) send(); });
globalThis.addEventListener?.('focus', () => send());
