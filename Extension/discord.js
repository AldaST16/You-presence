import { CLIENT_ID } from './config.js';

const API = 'https://discord.com/api';
const SESSIONS = '/v10/users/@me/headless-sessions';
const SCOPE = 'openid sdk.social_layer_presence';
export const redirect = () => chrome.identity.getRedirectURL('discord');

export class DiscordError extends Error {
  constructor(kind, status = 0, retryMs = 0) {
    super(kind);
    this.status = status;
    this.retryMs = retryMs;
  }
}

// No se incluyen cookies del navegador. Las respuestas de Discord no se envían
// al panel ni a la página y tampoco se imprimen en la consola.
async function request(path, body, access) {
  const headers = access ? {
    Authorization: 'Bearer ' + access,
    'Content-Type': 'application/json'
  } : { 'Content-Type': 'application/x-www-form-urlencoded' };
  let response;
  try {
    response = await fetch(API + path, {
      method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000), headers,
      body: access ? JSON.stringify(body) : new URLSearchParams({client_id: CLIENT_ID, ...body})
    });
  } catch { throw new DiscordError('network'); }
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  const status = response.status;
  if (status === 429) {
    const seconds = Number(response.headers.get('Retry-After') || data?.retry_after);
    throw new DiscordError('limit', status, Math.max(5000, Number.isFinite(seconds) ? seconds * 1000 : 15000));
  }
  if (status >= 500 || status === 408) throw new DiscordError('network', status);
  if (path.startsWith('/oauth2/')) {
    if (body.grant_type === 'refresh_token') throw new DiscordError('expired', status);
    throw new DiscordError('exchange', status);
  }
  if (status === 401) throw new DiscordError('expired', status);
  if (status === 403) throw new DiscordError('denied', status);
  throw new DiscordError('activity', status);
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
}
function randomKey() { return base64url(crypto.getRandomValues(new Uint8Array(32))); }

async function token(fields) {
  const res = await request('/oauth2/token', fields);
  if (!res?.access_token || typeof res.access_token !== 'string' ||
      res.token_type?.toLowerCase() !== 'bearer' || !(Number(res.expires_in) > 0))
    throw new DiscordError('exchange');
  if (typeof res.scope === 'string' && !res.scope.split(/\s+/).includes('sdk.social_layer_presence'))
    throw new DiscordError('scope');
  const refresh = res.refresh_token || fields.refresh_token;
  if (typeof refresh !== 'string' || !refresh) throw new DiscordError('exchange');
  return { access: res.access_token, refresh, expires: Date.now() + Number(res.expires_in) * 1000 };
}

// El navegador suele rechazar la promesa al cerrar la ventana. Si no lo
// hace, reconocer solo la pestaña de este intento mediante su estado OAuth.
async function waitForDiscord(url, state, signal) {
  let tabId, closeTimer, timeout, cancel;
  const stopped = new Promise((_, reject) => {
    cancel = () => reject(new DiscordError('cancelled'));
    timeout = setTimeout(() => reject(new DiscordError('noReturn')), 180000);
  });
  function identify(tab) {
    if (tabId !== undefined || !Number.isInteger(tab?.id)) return;
    for (const address of [tab.url, tab.pendingUrl]) {
      if (!address?.startsWith('https://discord.com/oauth2/authorize?')) continue;
      const params = new URL(address).searchParams;
      if (params.get('state') === state && params.get('client_id') === CLIENT_ID) tabId = tab.id;
    }
  }
  const updated = (_, change, tab) => { if (change.url || change.status) identify(tab); };
  const removed = id => {
    // El retorno válido también cierra la ventana. Darle prioridad.
    if (id === tabId) closeTimer = setTimeout(cancel, 800);
  };
  if (signal?.aborted) {
    clearTimeout(timeout);
    throw new DiscordError('cancelled');
  }
  try {
    signal?.addEventListener('abort', cancel, {once:true});
    chrome.tabs.onCreated.addListener(identify);
    chrome.tabs.onUpdated.addListener(updated);
    chrome.tabs.onRemoved.addListener(removed);
    // Una respuesta posterior al cierre o a la cancelación no se canjea.
    return await Promise.race([chrome.identity.launchWebAuthFlow({url, interactive:true}), stopped]);
  } finally {
    clearTimeout(timeout);
    clearTimeout(closeTimer);
    signal?.removeEventListener('abort', cancel);
    chrome.tabs.onCreated.removeListener(identify);
    chrome.tabs.onUpdated.removeListener(updated);
    chrome.tabs.onRemoved.removeListener(removed);
  }
}

export async function authorize(recover = false, signal) {
  const verifier = randomKey(), state = randomKey();
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const callback = redirect();
  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({
    client_id: CLIENT_ID, response_type: 'code', redirect_uri: callback,
    scope: SCOPE, state, prompt: recover ? 'none' : 'consent', code_challenge_method: 'S256', code_challenge: base64url(new Uint8Array(hash))
  });
  let result;
  try {
    result = await waitForDiscord(url.href, state, signal);
  } catch (error) {
    if (error instanceof DiscordError) throw error;
    // No registrar la URL ni datos del intercambio de autorización.
    const message = String(error?.message || '');
    if (/could not be loaded|failed to load|ERR_/i.test(message)) throw new DiscordError('authLoad');
    if (/not approve|closed|cancel|no aprob|cerró/i.test(message)) throw new DiscordError('cancelled');
    if (/interaction required|interacci[oó]n/i.test(message)) throw new DiscordError('consent');
    throw new DiscordError('authWindow');
  }
  if (signal?.aborted) throw new DiscordError('cancelled');
  if (!result) throw new DiscordError('noReturn');
  const target = new URL(result);
  const params = new URLSearchParams(target.search);
  target.search = '';
  if (target.href !== callback || params.getAll('state').length !== 1 || params.get('state') !== state ||
      params.getAll('iss').length > 1 || (params.has('iss') && params.get('iss') !== 'https://discord.com'))
    throw new DiscordError('callback');
  if (params.has('error')) {
    const errors = new Map([
      ['interaction_required','consent'],['consent_required','consent'],['login_required','consent'],
      ['access_denied',recover ? 'consent' : 'refused'],['invalid_scope','scope'],
      ['unauthorized_client','client'],['invalid_client','client'],['invalid_request','authRequest'],
      ['temporarily_unavailable','authServer'],['server_error','authServer']
    ]);
    throw new DiscordError(errors.get(params.get('error')) || 'authResponse');
  }
  if (params.getAll('code').length !== 1 || !params.get('code')) throw new DiscordError('noReturn');
  return token({grant_type: 'authorization_code', redirect_uri: callback,
    code: params.get('code'), code_verifier: verifier});
}

export const renew = refresh_token => token({grant_type: 'refresh_token', refresh_token});
export const revoke = refresh => request('/oauth2/token/revoke', {token: refresh, token_type_hint: 'refresh_token'});

// Ruta experimental. Si Discord deniega la operación se detiene el envío.
export async function publish(access, previous, activity) {
  const body = { activities: [activity] };
  if (previous) body.token = previous;
  const result = await request(SESSIONS, body, access);
  if (typeof result?.token !== 'string' || !result.token) throw new DiscordError('activity');
  return result.token;
}

export async function remove(access, session) {
  try { await request(SESSIONS + '/delete', {token:session}, access); }
  catch (error) { if (error.status !== 404) throw error; }
}
