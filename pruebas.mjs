// Se ejecuta con node --test pruebas.mjs. Todas las llamadas de red son simuladas.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {CLIENT_ID} from './Extension/config.js';
import {build, choose, record, changed} from './Extension/musica.js';
import {authorize} from './Extension/discord.js';

const read = file => readFileSync(new URL('./Extension/' + file,import.meta.url),'utf8');
const manifest = JSON.parse(read('manifest.json'));
const extensionId = createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)
  .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
const callback = 'https://' + extensionId + '.chromiumapp.org/discord';
const getURL = name => 'chrome-extension://' + extensionId + '/' + name;
const panel = {id:extensionId,url:getURL('panel.html')};
const tab = id => ({id:extensionId,url:'https://music.youtube.com/watch?v=12345678901',frameId:0,
  tab:{id,incognito:false},documentId:String(id).padStart(32,'0')});
const track = {title:'Evil',artist:'Interpol',album:'Antics',id:'12345678901',web:true,
  position:85,duration:215,rate:1,playing:true,cover:'https://lh3.googleusercontent.com/example=w512-h512-c-l90-rj'};
const pause = {title:'',artist:'',playing:false};
const prefs = {artist:true,progress:true,link:true};
let now = 1797500000000;
Date.now = () => now;
const advance = seconds => {now += seconds*1000;};
const event = () => ({addListener(fn) {this.fire=fn;}});
function tabEvent() {
  const listeners=new Set();
  return {addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn),
    count:()=>listeners.size,fire:(...args)=>Promise.all([...listeners].map(fn=>fn(...args)))};
}
function area() {
  let data = {};
  return {
    async setAccessLevel({accessLevel}) { this.trusted = accessLevel === 'TRUSTED_CONTEXTS'; },
    async get(fields) { return structuredClone(Object.fromEntries(fields.map(k=>[k,data[k]]))); },
    async set(fields) { if (!this.trusted) throw Error('almacenamiento abierto'); Object.assign(data,structuredClone(fields)); },
    async remove(field) { delete data[field]; },
    all:() => structuredClone(data),
    clear() { data={}; }
  };
}
// Una base aislada emula el almacenamiento de una CryptoKey de Web Crypto.
let storedKey;
globalThis.indexedDB = {open() {
  const request = {result:{close(){},transaction() {
    const tx = {objectStore:()=>({
      get:()=>({result:storedKey}),
      put:k=>{storedKey=structuredClone(k);return {result:'local'};},
      delete:()=>{storedKey=undefined;return {};}
    })};
    queueMicrotask(()=>tx.oncomplete());
    return tx;
  }}};
  queueMicrotask(()=>request.onsuccess());
  return request;
}};
let flow = 'ok', auth, alarm;
const prompts = [];
const disk = area(), ram = area();
globalThis.chrome = {
  runtime:{id:extensionId,getURL,onMessage:event(),onStartup:event(),onInstalled:event()},
  storage:{local:disk,session:ram},
  identity:{getRedirectURL:path=>'https://'+extensionId+'.chromiumapp.org/'+path,
    async launchWebAuthFlow({url,interactive}) {
      auth = new URL(url);
      assert.equal(interactive,true);
      prompts.push(auth.searchParams.get('prompt'));
      const state = auth.searchParams.get('state');
      if (flow==='cancel') throw Error('The user did not approve access.');
      if (flow==='refused') return callback+'?state='+state+'&error=access_denied';
      if (flow==='retry' && prompts.at(-1)==='none') return callback+'?state='+state+'&error=login_required';
      if (flow==='load') throw Error('The authorization page could not be loaded.');
      if (flow==='scope') return callback+'?state='+state+'&error=invalid_scope';
      if (flow==='consent') return callback+'?state='+state+'&error=consent_required';
      if (flow==='issuer') return callback+'?state='+state+'&code=x&iss=https%3A%2F%2Fexample.org';
      if (flow==='bad') return callback+'?state=incorrecto&code=x';
      if (flow==='origin') return 'https://example.com/discord?state='+state+'&code=x';
      if (flow==='duplicate') return callback+'?state='+state+'&state=ab&code=x';
      return callback+'?code=autoriza&state='+state;
    }},
  tabs:{onRemoved:tabEvent(),onCreated:tabEvent(),onUpdated:tabEvent()},
  alarms:{onAlarm:event(),async get(){return alarm;},async clear(){alarm=null;},
    async create(name,{when}) { alarm={name,scheduledTime:when}; }}
};
let calls=[], replies=[], sessionNumber=0;
const posts=()=>calls.filter(c=>c.url.endsWith('headless-sessions'));
const removals=()=>calls.filter(c=>c.url.endsWith('/delete'));
const lastPost=()=>posts().at(-1).body;
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
globalThis.fetch = async (url,options) => {
  const body = typeof options.body==='string' ? JSON.parse(options.body) : Object.fromEntries(options.body);
  calls.push({url,options,body});
  if (replies.length) return replies.shift()();
  if (url.endsWith('/oauth2/token')) return json({access_token:'temporal',refresh_token:'renovable',
    token_type:'Bearer',scope:'openid sdk.social_layer_presence',expires_in:7200});
  if (url.endsWith('/headless-sessions')) return json({token:'sesion-'+(++sessionNumber),activities:body.activities});
  if (url.endsWith('/delete') || url.endsWith('/revoke')) return new Response(null,{status:204});
  throw Error('Red no permitida');
};
const submit = (data,sender) => new Promise(resolve => {
  if (!chrome.runtime.onMessage.fire(data,sender,resolve)) resolve('ignored');
});
const command=(op='view',more={})=>submit({op,...more},panel);
const send=(data,id=1)=>submit(data,tab(id));
const change=(field,value)=>command('set',{field,value});
const wake=()=>{ alarm=null; return chrome.alarms.onAlarm.fire({name:'revisar-presencia'}); };
const settle=()=>new Promise(resolve=>setImmediate(resolve));
await import('./Extension/fondo.js');

test('el paquete contiene la configuración y los recursos de la extensión',()=>{
  const files = new Set(readdirSync(new URL('./Extension/', import.meta.url)));
  for (const file of [
    'config.js', 'discord.js', 'musica.js', 'privado.js', 'panel.css', 'panel.js',
    manifest.background.service_worker, manifest.action.default_popup,
    ...manifest.content_scripts.flatMap(script => script.js),
    ...Object.values(manifest.icons), manifest.action.default_icon
  ]) assert.ok(files.has(file), 'Falta Extension/' + file);
  assert.match(read('config.js'), /^\s*export const CLIENT_ID = '[1-9][0-9]{16,19}';\s*$/);
});

test('YouMusic conserva su identidad OAuth2 y el nombre de la actividad de Discord',()=>{
  assert.equal(manifest.name,'YouMusic');
  assert.equal(manifest.action.default_title,manifest.name);
  assert.ok(read('panel.html').includes('<title>YouMusic</title>'));
  assert.equal(read('panel.html').match(/<h1>(.*?)<\/h1>/)[1].replace(/<[^>]*>/g,''),'YouMusic');
  assert.equal(callback,'https://gblmdjbiiohbhmemakeflgjgnobhcgkb.chromiumapp.org/discord');
  assert.equal(build(track,prefs).name,'YouTube Music');
});

test('MV3 con permisos acotados y sin servicio local ni ejecutables',()=>{
  assert.equal(manifest.manifest_version,3);
  assert.equal(manifest.incognito,'not_allowed');
  assert.deepEqual(manifest.permissions.sort(),['alarms','identity','storage']);
  assert.deepEqual(manifest.host_permissions,['https://discord.com/*']);
  assert.ok(manifest.content_scripts.every(s=>s.matches.join()==='https://music.youtube.com/*'));
  assert.match(CLIENT_ID,/^[1-9][0-9]{16,19}$/);
  assert.equal(extensionId,'gblmdjbiiohbhmemakeflgjgnobhcgkb');
  const files = readdirSync(new URL('./Extension/',import.meta.url));
  for (const file of files) {
    assert.match(file,/\.(js|json|css|html|png)$/);
    if (!file.endsWith('png')) assert.doesNotMatch(read(file),/127\.0\.0\.1|localhost|47821|client_secret|nativeMessaging|MiPresencia\.exe/i);
  }
  const ids=[...read('panel.html').matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const [,id] of read('panel.js').matchAll(/el\('([^']+)'\)/g)) assert.ok(ids.includes(id),id);
});
test('lector en pestaña y app, portada cuadrada, pausa y anuncio',()=>{
  for (const installed of [false,true]) {
    let sent;
    const listeners={}, video={paused:false,ended:false,duration:215,currentTime:85,playbackRate:1};
    let ad=false;
    const player={classList:{contains:()=>ad},getVideoData:()=>({video_id:track.id}),querySelector:()=>video};
    const bar={hasAttribute:()=>false,querySelector:key=>key.includes('img') ?
      {src:'https://lh3.googleusercontent.com/example=w60-h60'} : null};
    const ctx={URL,location:{href:'https://music.youtube.com/'},navigator:{mediaSession:{metadata:{
      title:track.title,artist:track.artist,album:track.album,artwork:[{src:'https://i.ytimg.com/vi/12345678901/default.jpg'}]}}},
      chrome:{runtime:{id:extensionId,sendMessage:async data=>{sent=data;}}},matchMedia:()=>({matches:installed}),
      MutationObserver:class{observe(){}disconnect(){}},CustomEvent:class{constructor(type,{detail}){Object.assign(this,{type,detail});}},
      window:{addEventListener:(k,f)=>{listeners[k]=f;}},document:{
        querySelector:s=>s==='ytmusic-player-bar'?bar:s.includes('#movie_player')?player:null,
        addEventListener:(k,f)=>{listeners[k]=f;},dispatchEvent:event=>listeners[event.type](event)},
      setTimeout:f=>{f();},clearTimeout:()=>{},setInterval:()=>{}};
    runInNewContext(read('enlace.js'),ctx);
    runInNewContext(read('lector.js'),ctx);
    assert.equal(sent.web,!installed);
    assert.equal(sent.cover,track.cover);
    assert.equal(sent.title,track.title);
    assert.equal(sent.id,track.id);
    ad=true; listeners.playing({type:'playing'}); assert.equal(sent.ad,true); assert.equal(sent.title,'');
    video.paused=true; ad=false; listeners.pause({type:'pause'}); assert.equal(sent.title,'');
    listeners.pagehide(); assert.ok(sent.closed);
  }
});
test('el lector evita publicar el título anterior si el enlace cambia primero',()=>{
  const timers=new Map(), events={}, sent=[];
  const info={video_id:track.id,title:track.title};
  const title={textContent:track.title}, artist={textContent:track.artist};
  const bar={hasAttribute:()=>false,querySelector:s=>s==='.title'?title:s==='.byline a'?artist:null};
  const player={classList:{contains:()=>false},getVideoData:()=>info,querySelector:()=>({paused:false})};
  const metadata={title:track.title,artist:track.artist,album:track.album};
  runInNewContext(read('lector.js'),{
    navigator:{mediaSession:{metadata}},window:{addEventListener(){}},
    MutationObserver:class{observe(){}disconnect(){}},CustomEvent:class{constructor(_,opts){this.detail=opts.detail;}},
    document:{querySelector:s=>s==='ytmusic-player-bar'?bar:s.includes('#movie_player')?player:null,
      addEventListener:(k,f)=>{events[k]=f;},dispatchEvent:e=>sent.push(JSON.parse(e.detail))},
    setTimeout:(f,ms)=>{timers.set(ms,f);return ms;},clearTimeout:ms=>timers.delete(ms),setInterval(){}
  });
  timers.get(75)();
  assert.equal(sent[0].title,track.title);
  info.video_id='99999999999';
  events.playing();
  timers.get(75)();
  assert.equal(sent.length,1);
  // El reproductor y la barra se actualizan antes que Media Session.
  info.title=title.textContent='Dos';
  artist.textContent='Otro artista';
  events.playing();
  timers.get(75)();
  assert.equal(sent[1].title,'Dos');
  assert.equal(sent[1].artist,'Otro artista');
  assert.equal(sent[1].id,info.video_id);
  assert.equal(sent[1].album,'');
  timers.get(520)();
  assert.equal(sent.length,2);
  // Dos versiones con idéntico título y artista se distinguen en la segunda lectura.
  info.video_id='88888888888';
  events.playing();
  timers.get(75)();
  assert.equal(sent.length,2);
  timers.get(520)();
  assert.equal(sent[2].id,info.video_id);
});
function coverPlayer() {
  const events={}, timers=new Map(), sent=[];
  const metadata={title:track.title,artist:track.artist,album:track.album};
  const info={video_id:track.id,title:metadata.title};
  const video={paused:false,currentTime:0,duration:215};
  const details={videoId:track.id,thumbnail:{thumbnails:[{url:track.cover}]}};
  const player={classList:{contains:()=>false},getVideoData:()=>info,getPlayerResponse:()=>({videoDetails:details}),
    querySelector:()=>video};
  const bar={img:{src:track.cover},hasAttribute:()=>false,addEventListener:(k,f)=>{events[k]=f;},
    querySelector:key=>key==='.title'?{textContent:metadata.title}:key.includes('img')?bar.img:null};
  const queue={data:{videoId:track.id},querySelector:s=>s==='img'?{src:track.cover}:null};
  runInNewContext(read('lector.js'),{
    URL,location:{href:'https://music.youtube.com/'},navigator:{mediaSession:{metadata}},
    window:{addEventListener(){}},MutationObserver:class{observe(){}disconnect(){}},
    CustomEvent:class{constructor(_,opts){this.detail=opts.detail;}},
    document:{querySelector:s=>s==='ytmusic-player-bar'?bar:s.includes('#movie_player')?player:
      s.startsWith('ytmusic-player-queue-item')?queue:null,
      addEventListener:(k,f)=>{events[k]=f;},dispatchEvent:e=>sent.push(JSON.parse(e.detail))},
    setTimeout:(f,ms)=>{timers.set(ms,f);return ms;},clearTimeout:ms=>timers.delete(ms),setInterval(){}
  });
  timers.get(75)();
  assert.equal(sent[0].cover,track.cover);
  function sample(event='playing'){events[event]({type:event});timers.get(75)();}
  function change(id='99999999999',album='Otro disco'){
    info.video_id=id;
    info.title=metadata.title='Pista '+id;
    metadata.album=album;
    sample();
  }
  return {info,metadata,bar,queue,video,details,sent,sample,change,settle:()=>timers.get(520)()};
}
const newArt='https://lh3.googleusercontent.com/nueva=w512-h512-c-l90-rj';
test('si se retrasa la portada, el cambio de título no publica la imagen anterior',()=>{
  const p=coverPlayer();
  p.change();
  assert.equal(p.sent.length,1);
  p.bar.img={src:newArt,currentSrc:track.cover};
  p.sample('load');
  p.settle();
  assert.equal(p.sent.length,2);
  const a=build(p.sent[1],prefs);
  assert.equal(a.details,'Pista 99999999999');
  assert.equal(a.assets.large_image,newArt);
  assert.equal(a.assets.large_url,'https://music.youtube.com/watch?v=99999999999');
});
test('si cambia la imagen antes que el título, no se adelanta la portada siguiente',()=>{
  const p=coverPlayer();
  p.bar.img.src=newArt;
  p.sample('load');
  p.settle();
  assert.equal(p.sent.length,1);
  p.change();
  assert.equal(p.sent[1].cover,newArt);
});
test('la cola de la nueva pista tiene prioridad sobre miniaturas desactualizadas',()=>{
  const p=coverPlayer();
  p.bar.data={videoId:track.id,thumbnail:{thumbnails:[{url:track.cover}]}};
  p.queue.data={videoId:'99999999999',thumbnail:{thumbnails:[{url:newArt}]}};
  p.change();
  assert.equal(p.sent[1].cover,newArt);
  p.sample();
  assert.equal(p.sent.length,2);
});
test('pausa y saltos sin portada no arrastran la imagen, incluso si luego llega por srcset',()=>{
  const p=coverPlayer();
  p.video.paused=true;p.sample('pause');
  p.video.paused=false;
  p.metadata.artwork=[{src:track.cover}];
  p.change();p.settle();
  assert.equal(p.sent.at(-1).cover,'');
  assert.ok(!build(p.sent.at(-1),prefs).assets);
  p.change('88888888888');p.settle();
  assert.equal(p.sent.at(-1).cover,'');
  p.bar.img.currentSrc=newArt;
  p.sample('load');
  assert.equal(p.sent.at(-1).cover,newArt);
  assert.equal(p.sent.at(-1).id,'88888888888');
});
test('dos pistas del mismo disco sí pueden compartir portada',()=>{
  const p=coverPlayer();
  p.change('99999999999',track.album);
  p.settle();
  assert.equal(p.sent.length,2);
  assert.equal(p.sent[1].id,'99999999999');
  assert.equal(p.sent[1].cover,track.cover);
});
test('una miniatura antigua en los datos del reproductor no tapa la nueva de la barra',()=>{
  const p=coverPlayer();
  p.info.thumbnail=p.details.thumbnail;
  p.bar.img.src=newArt;
  p.change();
  assert.equal(p.sent[1].cover,newArt);
});
test('filtros de origen y separación del panel',async()=>{
  for (const wrong of [{url:'https://music.youtube.com.example.org/'},{frameId:1},{id:'otro'},{tab:{id:1,incognito:true}}])
    assert.equal(await submit(track,{...tab(1),...wrong}),'ignored');
  assert.equal(await submit({op:'connect'},tab(1)),'ignored');
  await send({...track,op:'connect'});
  assert.equal((await command()).linked,false);
  assert.equal(calls.length,0);
});
test('PKCE rechaza retornos alterados y cancelación sin intercambiar el código',async()=>{
  for (flow of ['cancel','bad','origin','duplicate','issuer'])
    await assert.rejects(authorize(),/cancelled|callback/);
  assert.equal(calls.length,0);
  flow='ok';
});
test('la conexión muestra errores sin solicitar más permisos ni publicar',async()=>{
  for(const [type,kind] of [['load','authLoad'],['scope','scope'],['consent','consent']]){
    flow=type;
    const result=await command('connect');
    assert.equal(result.error,kind);
    assert.equal(result.linked,false);
    assert.equal(auth.searchParams.get('prompt'),'consent');
    assert.equal(auth.searchParams.get('scope'),'openid sdk.social_layer_presence');
    assert.equal(calls.length,0);
  }
  flow='ok';
});
test('el panel ofrece una sola acción y permite reintentar sin instrucciones de desarrollo',async()=>{
  const html=read('panel.html');
  assert.doesNotMatch(html + read('panel.js'),/OAuth2|Cliente público|Redirect|Social SDK|Recuperar autorización|clipboard|discord.com\/developers/i);
  assert.equal(html.split('<section id="setup"')[1].split('</section>')[0].match(/<button\b/g).length,1);
  const elements=Object.fromEntries([...html.matchAll(/ id="([^"]+)"/g)].map(([,id])=>[id,{}]));
  const label='Conectar y compartir en Discord';
  assert.ok(html.includes('id="connectLabel">'+label+'<'));
  elements.connectLabel.textContent=label;
  const requests=[];
  let reply={prefs,linked:false,waiting:false,error:'',song:{...track,start:now,length:215000}};
  const document={getElementById:id=>elements[id],body:{classList:{toggle(){}}},addEventListener(){}};
  const runtime={async sendMessage({op}){requests.push(op);return reply;}};
  runInNewContext(read('panel.js'),{document,chrome:{runtime},setInterval(){}});
  await settle();
  assert.deepEqual(requests,['view']);
  assert.equal(elements.setup.hidden,false);
  assert.ok(elements.controls.hidden && elements.footer.hidden && elements.alert.hidden);
  assert.equal(elements.title.textContent,track.title);
  reply={...reply,error:'cancelled'};
  const attempt=elements.connect.onclick();
  assert.ok(elements.connect.disabled);
  elements.connect.onclick();
  await attempt;
  assert.deepEqual(requests,['view','connect']);
  assert.ok(!elements.alert.hidden && elements.retry.hidden && !elements.connect.disabled);
  assert.equal(elements.connectLabel.textContent,label);
  reply={...reply,error:'',linked:true,visible:true};
  await elements.connect.onclick();
  assert.deepEqual(requests,['view','connect','connect']);
  assert.ok(elements.setup.hidden && elements.alert.hidden && !elements.controls.hidden && !elements.footer.hidden);
});
test('autorización, estado, S256, enlace, artista y progreso en milisegundos',async()=>{
  const view=await command('connect');
  assert.ok(view.visible);
  assert.equal(auth.origin,'https://discord.com');
  const q=auth.searchParams;
  assert.equal(q.get('client_id'),CLIENT_ID);
  assert.equal(q.get('prompt'),'consent');
  assert.equal(q.get('scope'),'openid sdk.social_layer_presence');
  assert.equal(q.get('redirect_uri'),callback);
  assert.equal(q.get('code_challenge_method'),'S256');
  assert.equal(q.get('code_challenge'),createHash('sha256').update(calls[0].body.code_verifier).digest('base64url'));
  assert.equal(calls[0].body.redirect_uri,callback);
  assert.equal(calls[0].body.code,'autoriza');
  const a=lastPost().activities[0];
  assert.deepEqual(a.timestamps,{start:now-85000,end:now+130000});
  assert.equal(a.state,track.artist);
  assert.equal(a.details,track.title);
  assert.equal(a.type,2);
  assert.equal(a.application_id,CLIENT_ID);
  assert.equal(a.platform,'desktop');
  assert.equal(a.status_display_type,1);
  assert.equal(a.assets.large_text,track.album);
  assert.equal(a.assets.large_image,track.cover);
  assert.equal(a.details_url,'https://music.youtube.com/watch?v=12345678901');
  assert.doesNotMatch(JSON.stringify(view),/temporal|renovable|sesion-1/);
  assert.doesNotMatch(JSON.stringify(disk.all()),/Evil|Interpol|temporal|renovable|sesion-1/);
  assert.ok(ram.trusted && disk.trusted);
});
test('permisos cifrados, clave no exportable y comprobación de integridad',async()=>{
  const {unseal}=await import('./Extension/privado.js?reload');
  assert.equal(storedKey.extractable,false);
  assert.equal(await unseal('refresh',disk.all().refresh),'renovable');
  const altered=disk.all().remote;
  altered.data[0]^=1;
  await assert.rejects(unseal('remote',altered));
  await assert.rejects(unseal('remote',disk.all().refresh));
});
test('cambios rápidos se agrupan y latidos normales no repiten la canción',async()=>{
  advance(1); await send({...track,title:'Otra'});
  advance(1); await send({...track,title:'Última'});
  assert.equal(posts().length,1);
  advance(4); await wake();
  assert.equal(posts().length,2);
  assert.equal(lastPost().activities[0].details,'Última');
  assert.equal(lastPost().token,'sesion-1');
  advance(12); await send({...track,title:'Última',position:101});
  assert.equal(posts().length,2);
  advance(1); await send({...track,title:'Última',position:140});
  assert.equal(posts().length,3);
});
test('cambio de pestaña, retorno a la anterior y retirada ante anuncio',async()=>{
  advance(8); await send({...track,web:false,title:'App'},2);
  advance(6); await send({...track,title:'Última',position:154});
  assert.equal((await command()).song.title,'App');
  await send(pause,2);
  assert.equal(lastPost().activities[0].details,'Última');
  await send({...track,ad:true});
  assert.equal(removals().length,1);
  assert.equal((await command()).song,null);
  assert.ok(!disk.all().remote);
});
test('pausa de envío persistente, opciones de presentación y cierre de pestaña',async()=>{
  await change('enabled',false);
  const n=posts().length;
  advance(8); await send(track);
  assert.equal(n,posts().length);
  await change('progress',false); await change('link',false); await change('artist',false);
  assert.equal(disk.all().prefs.enabled,false);
  await change('enabled',true);
  const a=lastPost().activities[0];
  assert.equal(a.status_display_type,2);
  assert.ok(!a.timestamps && !a.details_url && !a.assets.large_url);
  chrome.tabs.onRemoved.fire(1); await settle();
  assert.equal((await command()).song,null);
  assert.equal(removals().length,2);
});
test('cierre abrupto al perder la señal y mantenimiento de una pista larga',async()=>{
  advance(6); await send({...track,duration:3600,position:0});
  const n=posts().length;
  for(let i=1;i<=50;i++){ advance(12); await send({...track,duration:3600,position:12*i}); }
  assert.equal(posts().length,n+1);
  advance(46); await wake();
  assert.equal((await command()).song,null);
  assert.ok(!disk.all().remote);
  assert.ok(!alarm);
});
test('429 respeta Retry-After, fallo temporal se recupera, 403 detiene el envío',async()=>{
  replies.push(()=>json({retry_after:20},429));
  await send(track);
  const n=posts().length;
  advance(8); await send(track);
  assert.equal(posts().length,n);
  advance(13); await send(track);
  assert.equal(posts().length,n+1);
  advance(6);
  replies.push(()=>json({},503));
  await send({...track,title:'Cambio'});
  assert.equal((await command()).error,'network');
  advance(7); await wake();
  assert.equal(lastPost().activities[0].details,'Cambio');
  advance(8);
  replies.push(()=>json({},403));
  await send(track);
  assert.equal((await command()).error,'denied');
  const m=posts().length;
  advance(12); await send(track);
  assert.equal(posts().length,m);
  await command('retry');
  assert.ok((await command()).visible);
  await send(pause);
});
test('al reiniciar Chrome renueva con el permiso guardado sin abrir otra ventana',async()=>{
  ram.clear();
  await import('./Extension/fondo.js?restart');
  await chrome.runtime.onStartup.fire();
  await send(track);
  assert.equal(calls.at(-2).body.grant_type,'refresh_token');
  assert.ok((await command()).visible);
});
test('desconectar elimina la actividad, revoca y borra las credenciales',async()=>{
  await command('disconnect');
  assert.ok(calls.at(-2).url.endsWith('/delete'));
  assert.ok(calls.at(-1).url.endsWith('/revoke'));
  assert.equal((await command()).linked,false);
  assert.ok(!ram.all().access && !disk.all().refresh && !disk.all().remote);
  assert.equal(storedKey,undefined);
  const n=calls.length; advance(12); await send(track); assert.equal(n,calls.length);
  for (const c of calls) {
    assert.equal(c.options.credentials,'omit'); assert.equal(c.options.redirect,'error');
    assert.ok(c.url.startsWith('https://discord.com/api/'));
    if (c.url.includes('/users/')) assert.equal(c.options.headers.Authorization,'Bearer temporal');
  }
});
test('se filtran URL arbitrarias, documentos antiguos y duraciones inválidas',()=>{
  const players={};
  record(players,tab(1),{...track,cover:'https://lh3.googleusercontent.com.example.org/pic',id:'../mal',duration:Infinity},now);
  record(players,{...tab(1),documentId:'0'.repeat(32)},pause,now);
  const a=build(choose(players,now),prefs);
  assert.ok(!a.timestamps && !a.details_url && !a.assets);
  assert.ok(!changed(a,a));
  assert.equal(choose(players,now+46000),null);
});

test('tras cerrar la ventana solo un nuevo clic intenta recuperar el permiso',async()=>{
  prompts.length=0;
  flow='cancel';
  assert.equal((await command('connect')).error,'cancelled');
  await command();
  await wake();
  assert.deepEqual(prompts,['consent']);
  flow='ok';
  assert.ok((await command('connect')).linked);
  assert.deepEqual(prompts,['consent','none']);
  await command('disconnect');
});

test('un rechazo se respeta y el reintento pide permiso si Discord lo necesita',async()=>{
  prompts.length=0;
  flow='refused';
  assert.equal((await command('connect')).error,'refused');
  assert.deepEqual(prompts,['consent']);
  flow='cancel';
  assert.equal((await command('connect')).error,'cancelled');
  flow='retry';
  assert.ok((await command('connect')).linked);
  assert.deepEqual(prompts,['consent','consent','none','consent']);
  await command('disconnect');
  flow='ok';
});

test('el cierre de la pestaña correcta libera el botón aunque el navegador no responda',async t=>{
  const start=chrome.identity.launchWebAuthFlow, tabs=chrome.tabs, count=calls.length;
  const before=tabs.onRemoved.count();
  t.after(()=>{chrome.identity.launchWebAuthFlow=start;});
  const opened=Promise.withResolvers(), pending=Promise.withResolvers();
  chrome.identity.launchWebAuthFlow=({url})=>{opened.resolve(url);return pending.promise;};
  const attempt=command('connect');
  const url=await opened.promise;
  const unrelated=new URL(url);
  unrelated.searchParams.set('state','otro');
  await tabs.onCreated.fire({id:40,url:unrelated.href});
  await tabs.onRemoved.fire(40);
  await new Promise(resolve=>setTimeout(resolve,850));
  assert.ok((await command()).signing);
  await tabs.onCreated.fire({id:41});
  await tabs.onUpdated.fire(41,{url},{id:41,url});
  await tabs.onRemoved.fire(41);
  assert.ok((await command()).signing);
  const result=await attempt;
  assert.equal(result.signing,false);
  assert.equal(result.error,'cancelled');
  assert.equal(tabs.onRemoved.count(),before);
  assert.equal(tabs.onUpdated.count()+tabs.onCreated.count(),0);
  pending.resolve(callback+'?code=tarde&state='+new URL(url).searchParams.get('state'));
  await settle();
  assert.equal(calls.length,count);
  assert.equal((await command()).linked,false);
});

test('un retorno válido que coincide con el cierre sigue conectando',async t=>{
  const start=chrome.identity.launchWebAuthFlow;
  t.after(()=>{chrome.identity.launchWebAuthFlow=start;});
  chrome.identity.launchWebAuthFlow=async({url})=>{
    await chrome.tabs.onCreated.fire({id:42,pendingUrl:url});
    await chrome.tabs.onRemoved.fire(42);
    return callback+'?code=correcto&state='+new URL(url).searchParams.get('state');
  };
  assert.ok((await command('connect')).linked);
  await command('disconnect');
});

test('el intento caduca si el navegador no informa del cierre ni devuelve un resultado',async t=>{
  const start=chrome.identity.launchWebAuthFlow;
  t.after(()=>{chrome.identity.launchWebAuthFlow=start;});
  t.mock.timers.enable({apis:['setTimeout']});
  const opened=Promise.withResolvers();
  chrome.identity.launchWebAuthFlow=()=>{opened.resolve();return new Promise(()=>{});};
  const attempt=command('connect');
  await opened.promise;
  t.mock.timers.tick(180000);
  const view=await attempt;
  assert.equal(view.error,'noReturn');
  assert.equal(view.signing,false);
  assert.equal(view.linked,false);
});

test('el panel permite cancelar y reintentar sin respuesta ni eventos de ventana',async t=>{
  const start=chrome.identity.launchWebAuthFlow, count=calls.length;
  t.after(()=>{chrome.identity.launchWebAuthFlow=start;});
  const opened=Promise.withResolvers(), pending=Promise.withResolvers();
  chrome.identity.launchWebAuthFlow=({url})=>{opened.resolve(url);return pending.promise;};
  const elements=Object.fromEntries([...read('panel.html').matchAll(/ id="([^"]+)"/g)].map(([,id])=>[id,{}]));
  const label=elements.connectLabel.textContent='Conectar y compartir en Discord';
  const document={getElementById:id=>elements[id],body:{classList:{toggle(){}}},addEventListener(){}};
  const events={};
  runInNewContext(read('panel.js'),{document,chrome:{runtime:{sendMessage:data=>submit(data,panel)}},
    setInterval(){},addEventListener:(k,fn)=>{events[k]=fn;}});
  await settle();
  const attempt=elements.connect.onclick();
  const url=await opened.promise;
  await events.focus();
  assert.equal(elements.connectLabel.textContent,'Cancelar espera');
  assert.equal(elements.connect.disabled,false);
  await elements.connect.onclick();
  await attempt;
  assert.equal(elements.connectLabel.textContent,label);
  assert.equal(elements.connect.disabled,false);
  assert.equal((await command()).signing,false);
  pending.resolve(callback+'?code=tarde&state='+new URL(url).searchParams.get('state'));
  await settle();
  assert.equal(calls.length,count);
  chrome.identity.launchWebAuthFlow=start;
  await elements.connect.onclick();
  assert.ok(elements.setup.hidden);
  assert.ok((await command()).linked);
  await command('disconnect');
});
