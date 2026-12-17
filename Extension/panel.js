import { CLIENT_ID } from './config.js';
import { redirect } from './discord.js';

const el = id => document.getElementById(id);
const messages = {
  cancelled: 'Chrome cerró la ventana sin recibir la redirección. Si ya autorizaste en Discord, pulsa Recuperar autorización.',
  authLoad: 'Chrome no pudo cargar la página de autorización de Discord. Revisa la conexión y los bloqueos del navegador.',
  consent: 'Discord necesita que vuelvas a iniciar sesión o que confirmes el permiso. Pulsa Conectar y compartir.',
  authWindow: 'Chrome no pudo completar la ventana de autorización. Vuelve a abrir el panel.',
  noReturn: 'La redirección de Discord llegó sin un código válido. Intenta conectar de nuevo.',
  refused: 'Discord devolvió un permiso denegado. No se guardó la autorización.',
  client: 'Discord no acepta este cliente. Revisa Cliente público y los permisos de la aplicación.',
  authRequest: 'Discord indicó que la solicitud OAuth2 no es válida. Revisa la configuración de la aplicación.',
  authServer: 'El servicio de autorización de Discord no está disponible en este momento.',
  authResponse: 'Discord devolvió un error de autorización. No se guardaron credenciales.',
  callback: 'No se pudo validar la respuesta de Discord. Intenta conectar de nuevo.',
  scope: 'Discord no concedió el permiso de presencia. Revisa la disponibilidad del Social SDK para tu aplicación.',
  exchange: 'Discord no aceptó el inicio de sesión. Revisa Cliente público, la URL de retorno y los permisos del Social SDK.',
  expired: 'La autorización caducó o fue revocada. Vuelve a conectar y revisa Cliente público si se repite.',
  denied: 'Discord denegó la publicación. Revisa si tu aplicación puede usar la presencia del Social SDK. El envío se ha detenido.',
  network: 'No se pudo contactar con Discord.',
  limit: 'Discord ha limitado las actualizaciones. Espera unos segundos.',
  activity: 'Discord rechazó la actividad. Esta conexión experimental puede no estar disponible para tu aplicación.',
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
let busy = false, song;
el('portal').href = 'https://discord.com/developers/applications/' + CLIENT_ID + '/oauth2';
el('redirect').textContent = redirect();
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(redirect());
    el('copy').textContent = 'Copiada';
    setTimeout(() => {el('copy').textContent = 'Copiar';},1800);
  } catch {
    const range = document.createRange();
    range.selectNodeContents(el('redirect'));
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    el('copy').textContent = 'Ctrl+C';
  }
};

function tick() {
  if (!song?.length) return;
  const pos = Math.max(0,Math.min(Date.now()-song.start,song.length));
  el('elapsed').textContent = clock(pos);
  el('total').textContent = clock(song.length);
  el('progress').value = pos / song.length;
}
function render(data) {
  const {linked, prefs, signing, visible, pendingRemoval, error, code, waiting} = data;
  el('alert').hidden = !error;
  el('notice').textContent = (messages[error] || '') + (code ? ' (HTTP ' + code + ')' : '') +
    (linked && waiting ? ' Se reintentará automáticamente.' : '');
  el('retry').hidden = !linked || waiting;
  if (!prefs) return;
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
  el('origin').textContent = !song ? 'Chrome' : song.web ? 'Pestaña web' : 'App de Chrome';
  el('time').hidden = !song?.length;
  tick();
  el('setup').hidden = linked;
  el('controls').hidden = !linked;
  el('connect').textContent = signing ? 'Esperando a Discord…' : 'Conectar y compartir en Discord';
  el('connect').disabled = el('recover').disabled = signing || waiting;
  for (const [id,key] of Object.entries(options)) el(id).checked = prefs[key];
}
async function send(op='view',extra={}) {
  if (busy && op === 'view') return;
  if (op !== 'view') busy = true;
  try {
    const data = await chrome.runtime.sendMessage({op,...extra});
    if (op !== 'view' || !busy) render(data || {error:'unknown'});
  } catch { render({error:'unknown'}); }
  finally { if (op !== 'view') busy = false; }
}
for (const [id,field] of Object.entries(options)) {
  el(id).onchange = () => send('set',{field,value:el(id).checked});
}
for (const op of ['connect','recover']) el(op).onclick = () => {
  el('connect').disabled = el('recover').disabled = true;
  el('connect').textContent = 'Esperando a Discord…';
  send(op);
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
