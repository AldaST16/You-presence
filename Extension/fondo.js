import { seal, unseal, clearKey } from './privado.js';
import { authorize, renew, revoke, publish, remove } from './discord.js';
import { isSource, record, choose, build, changed, MAX_AGE } from './musica.js';

const PULSE = 'revisar-presencia', INTERVAL = 5100, KEEP = 600000;
const local = chrome.storage.local, session = chrome.storage.session;
const trusted = {accessLevel: 'TRUSTED_CONTEXTS'};
const defaults = {enabled:true, link:true, progress:true, artist:true};
let prefs, refresh, remote, access, state, signing, timer, alarmAt = 0;
const ready = (async () => {
  await Promise.all([local.setAccessLevel(trusted), session.setAccessLevel(trusted)]);
  const [disk, ram] = await Promise.all([local.get(['prefs','refresh','remote']), session.get(['access','state'])]);
  prefs = {...defaults, ...disk.prefs};
  access = ram.access;
  state = ram.state || {players:{}, last:null, error:'', due:0, limit:0, failures:0, blocked:false};
  try {
    refresh = await unseal('refresh',disk.refresh);
    remote = await unseal('remote',disk.remote);
  } catch {
    await forget();
    state.error = 'storage';
  }
  alarmAt = (await chrome.alarms.get(PULSE))?.scheduledTime || 0;
})();

// Las acciones de red y los cambios de credenciales se procesan en orden.
let tail = ready;
function enqueue(fn) {
  const result = tail.then(async () => { await ready; return fn(); });
  tail = result.catch(() => {});
  return result;
}
function resetError() {
  Object.assign(state, {error:'', code:0, due:0, failures:0, blocked:false, cleanupBlocked:false});
}
function fail(error) {
  const kind = error?.message;
  state.error = ['authLoad','consent','authWindow','noReturn','refused','client','authRequest',
    'authServer','authResponse','cancelled','exchange','scope','callback','denied','expired','activity','network','limit'].includes(kind)
    ? kind : 'unknown';
  state.code = Number(error?.status) || 0;
  if (kind === 'network' || kind === 'limit') {
    state.failures++;
    state.due = Date.now() + (error.retryMs || Math.min(120000, 5000 * 2 ** Math.min(5, state.failures - 1)));
    if (kind === 'limit') state.limit = state.due;
  } else state.blocked = true;
}
async function credentials(data) {
  await local.set({refresh:await seal('refresh',data.refresh)});
  refresh = data.refresh;
  access = {value:data.access, expires:data.expires};
  await session.set({access});
}
async function bearer() {
  if (!access || access.expires < Date.now() + 60000) await credentials(await renew(refresh));
  return access.value;
}
async function clearRemote() {
  remote = null;
  state.last = null;
  await local.remove('remote');
}
async function forget() {
  access = refresh = null;
  await Promise.all([session.remove('access'),local.remove('refresh'),clearRemote()]);
  await clearKey().catch(() => {});
}
function current() { return choose(state.players, Date.now()); }

async function sync() {
  let now = Date.now();
  const song = current();
  if (remote && now - remote.at >= 1200000) await clearRemote();
  if (!refresh || now < state.limit || now < state.due) return;
  if (state.blocked && (state.cleanupBlocked || !remote || (prefs.enabled && song))) return;
  if (!prefs.enabled || !song) {
    if (remote) {
      await remove(await bearer(), remote.token);
      await clearRemote();
    }
    if (!state.blocked) resetError();
    return;
  }
  const activity = build(song, prefs);
  if (remote && !changed(activity, state.last) && now - remote.at < KEEP) return;
  if (now < state.nextPost) return;
  const key = await bearer();
  if (current() !== song) return;
  let token;
  try {
    token = await publish(key, remote?.token, activity);
  } catch (e) {
    if (remote && e.status === 404) {
      await clearRemote();
      state.nextPost = Date.now() + INTERVAL;
      return;
    }
    throw e;
  }
  remote = {token, at:Date.now()};
  await local.set({remote:await seal('remote',remote)});
  state.nextPost = remote.at + INTERVAL;
  state.last = activity;
  resetError();
}

function view() {
  const song = current();
  const visible = !!(remote && song && prefs.enabled && !changed(build(song,prefs),state.last));
  return {prefs, linked:!!refresh, signing:!!signing, error:state.error, code:state.code,
    waiting:state.due > Date.now(), visible, pendingRemoval:!!remote && (!prefs.enabled || !song),
    song:song && {title:song.title, artist:song.artist, web:song.web, start:song.start,length:song.length}};
}

// Solo hay un temporizador mientras hay actividad o queda un reintento.
// La alarma permite limpiar una sesión si Chrome suspende el proceso.
async function schedule() {
  clearTimeout(timer);
  const now = Date.now(), song = current();
  let at = Infinity;
  for (const item of Object.values(state.players)) at = Math.min(at, item.seen + MAX_AGE);
  const cleanup = remote && (!prefs.enabled || !song) && !state.cleanupBlocked;
  if (refresh && (cleanup || (!state.blocked && prefs.enabled && song))) {
    let send = 0;
    if (prefs.enabled && song) {
      const needsUpdate = !remote || changed(build(song,prefs),state.last);
      send = needsUpdate ? (state.nextPost || now) : remote.at + KEEP;
    } else if (remote) send = now;
    at = Math.min(at, Math.max(state.due || 0, state.limit || 0, send));
  }
  if (!Number.isFinite(at)) {
    if (alarmAt) await chrome.alarms.clear(PULSE);
    alarmAt = 0;
    return;
  }
  if (at - now < 30000) timer = setTimeout(kick, Math.max(100, at - now));
  const wake = Math.max(at, now + 30000);
  if (!alarmAt || alarmAt < now || alarmAt > wake + 1000) {
    await chrome.alarms.create(PULSE,{when:wake});
    alarmAt = wake;
  }
}
async function update() {
  try { await sync(); }
  catch (e) {
    if (e.message === 'expired') await forget();
    fail(e);
    if (state.blocked && (!prefs.enabled || !current())) state.cleanupBlocked = true;
  }
  await schedule();
  await session.set({state});
}
function kick() { return enqueue(update).catch(() => {}); }

async function link() {
  await ready;
  if (signing || refresh || state.limit > Date.now() || state.due > Date.now()) return view();
  const controller = new AbortController();
  signing = {controller, done:finishLink(controller.signal)};
  return signing.done;
}

async function finishLink(signal) {
  try {
    // Solo tras otro clic del usuario, intenta aprovechar un permiso ya concedido
    // si se perdió el retorno de la ventana. Si falta consentimiento, pídelo.
    const interrupted = state.error === 'cancelled' || state.error === 'noReturn';
    let data;
    try {
      data = await authorize(interrupted, signal);
    } catch (error) {
      if (!interrupted || error.message !== 'consent') throw error;
      data = await authorize(false, signal);
    }
    await enqueue(async () => {
      if (signal.aborted) throw new Error('cancelled');
      await credentials(data);
      resetError();
      prefs.enabled = true;
      await local.set({prefs});
      await update();
    });
  } catch (e) {
    await enqueue(async () => { fail(e); await session.set({state}); });
  } finally { signing = null; }
  return view();
}

async function disconnect() {
  if (signing) return;
  prefs.enabled = false;
  await local.set({prefs});
  let warning = '';
  if (refresh) {
    if (remote) {
      try { await remove(await bearer(),remote.token); }
      catch { warning = 'cleanup'; }
    }
    try { await revoke(refresh); } catch { warning = 'revoke'; }
  }
  await forget();
  resetError();
  state.error = warning;
}

async function panel(data) {
  await ready;
  if (data.op === 'view') return view();
  if (data.op === 'connect') return link();
  if (data.op === 'cancel') {
    if (!signing) return view();
    signing.controller.abort();
    return signing.done;
  }
  return enqueue(async () => {
    if (data.op === 'disconnect') await disconnect();
    if (data.op === 'retry' && refresh) resetError();
    if (data.op === 'set' && Object.hasOwn(defaults,data.field) && typeof data.value === 'boolean') {
      prefs[data.field] = data.value;
      if (data.field === 'enabled' && refresh) resetError();
      await local.set({prefs});
    }
    await update();
    return view();
  });
}

chrome.runtime.onMessage.addListener((data,sender,reply) => {
  if (!data || sender.id !== chrome.runtime.id) return false;
  if (sender.url === chrome.runtime.getURL('panel.html')) {
    panel(data).then(reply,() => reply({error:'unknown'}));
    return true;
  }
  if (!isSource(sender) || typeof data.title !== 'string' || typeof data.artist !== 'string') return false;
  const received = Date.now();
  enqueue(async () => {
    record(state.players,sender,data,received);
    await update();
  }).then(() => reply(true), () => reply(false));
  return true;
});
chrome.tabs.onRemoved.addListener(tab => {
  enqueue(async () => {
    if (!state.players[tab]) return;
    delete state.players[tab];
    await update();
  }).catch(() => {});
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === PULSE) { alarmAt = 0; return kick(); }
});
chrome.runtime.onStartup.addListener(kick);
chrome.runtime.onInstalled.addListener(event => {
  if (event.reason === 'install') {
    chrome.tabs.create({url:chrome.runtime.getURL('panel.html')}).catch(() => {});
  }
  return kick();
});
