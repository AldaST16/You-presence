import { CLIENT_ID } from './config.js';

export const MAX_AGE = 45000;
const clean = s => typeof s === 'string' ?
  s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0,128).replace(/[\ud800-\udbff]$/,'') : '';
const time = n => Number.isFinite(n) && n >= 0 && n <= 604800 ? n : 0;
function artwork(value) {
  if (typeof value !== 'string' || value.length > 512) return '';
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.port || u.username || u.password ||
        !/^(?:(?:lh|yt)[0-9]+\.googleusercontent\.com|yt[0-9]+\.ggpht\.com)$/.test(u.hostname)) return '';
    u.hash = ''; u.search = '';
    return u.href.length <= 512 ? u.href : '';
  } catch { return ''; }
}

export function isSource(sender) {
  return sender.id === chrome.runtime.id && sender.frameId === 0 &&
    sender.url?.startsWith('https://music.youtube.com/') && !sender.tab?.incognito &&
    Number.isInteger(sender.tab?.id) && sender.tab.id >= 0 &&
    /^[a-f0-9-]{32,36}$/i.test(sender.documentId || '');
}

export function record(players, sender, data, now) {
  const tab = sender.tab.id;
  const prior = players[tab];
  const title = clean(data.title);
  if (!title || data.closed || data.ad || data.playing !== true) {
    if (prior?.doc === sender.documentId) delete players[tab];
    return;
  }
  const id = typeof data.id === 'string' && /^[\w-]{11}$/.test(data.id) ? data.id : '';
  const artist = clean(data.artist);
  const same = prior?.doc === sender.documentId && prior.title === title &&
    prior.artist === artist && !(id && prior.id && id !== prior.id) && now - prior.seen < MAX_AGE;
  const rate = Number.isFinite(data.rate) && data.rate > 0 && data.rate <= 16 ? data.rate : 1;
  const duration = time(data.duration), position = time(data.position);
  const start = Math.round(now - position * 1000 / rate);
  players[tab] = {doc: sender.documentId, seen: now, since: same ? prior.since : now,
    title, artist, album: clean(data.album), id, cover: artwork(data.cover), web: data.web === true,
    start, length: duration > position && rate >= 0.1 ? Math.round(duration * 1000 / rate) : 0};
}

export function choose(players, now) {
  let current = null;
  for (const [tab, song] of Object.entries(players)) {
    if (now - song.seen >= MAX_AGE || now < song.seen) delete players[tab];
    else if (!current || song.since > current.since) current = song;
  }
  return current;
}

export function build(song, prefs) {
  const activity = { name: 'YouTube Music', type: 2, platform: 'desktop',
    application_id: CLIENT_ID, details: song.title, status_display_type: song.artist && prefs.artist ? 1 : 2 };
  if (song.artist) activity.state = song.artist;
  if (prefs.link && song.id) activity.details_url = 'https://music.youtube.com/watch?v=' + song.id;
  if (song.cover) {
    activity.assets = {large_image: song.cover, large_text: song.album || song.title};
    if (activity.details_url) activity.assets.large_url = activity.details_url;
  }
  if (prefs.progress && song.length > 0)
    activity.timestamps = {start: song.start, end: song.start + song.length};
  return activity;
}

export function changed(a, b) {
  if (!a || !b) return a !== b;
  const { timestamps: x, ...first } = a;
  const { timestamps: y, ...second } = b;
  return JSON.stringify(first) !== JSON.stringify(second) || !!x !== !!y ||
    (x && y && (Math.abs(x.start - y.start) > 1800 || Math.abs(x.end - y.end) > 1800));
}
