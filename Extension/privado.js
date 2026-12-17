// Evita guardar permisos legibles junto a las preferencias. La clave no se
// exporta ni se sincroniza. Alguien con control del perfil podría usarla.
const encoder = new TextEncoder();
let key;
function storeKey(action, value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('mi-presencia-web',1);
    open.onupgradeneeded = () => open.result.createObjectStore('claves');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('claves',action === 'get' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('claves');
      const result = action === 'put' ? store.put(value,'local') : store[action]('local');
      tx.oncomplete = () => { db.close(); resolve(result.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
async function getKey(create) {
  if (!key) key = await storeKey('get');
  if (!key && create) {
    const generated = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    await storeKey('put',generated);
    key = generated;
  }
  if (!key) throw new Error('storage');
  return key;
}
export async function seal(label, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(label)},
    await getKey(true),encoder.encode(JSON.stringify(value)));
  return {iv:Array.from(iv),data:Array.from(new Uint8Array(data))};
}
export async function unseal(label, stored) {
  if (!stored) return null;
  const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(stored.iv),
    additionalData:encoder.encode(label)},await getKey(false),new Uint8Array(stored.data));
  return JSON.parse(new TextDecoder().decode(data));
}
export async function clearKey() {
  key = null;
  await storeKey('delete');
}
