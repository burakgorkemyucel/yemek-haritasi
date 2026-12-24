// Kayıtlar yalnızca bu cihazda, IndexedDB içinde durur.
const db = new Promise((ok, no) => {
  const r = indexedDB.open('yemek-haritasi', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('places', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

async function run(mode, work) {
  const tx = (await db).transaction('places', mode);
  const req = work(tx.objectStore('places'));
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}

export const all = () => run('readonly', s => s.getAll());
export const put = (place) => run('readwrite', s => s.put(place));
export const putMany = (places) => run('readwrite', s => { places.forEach(p => s.put(p)); });
export const remove = (id) => run('readwrite', s => s.delete(id));
