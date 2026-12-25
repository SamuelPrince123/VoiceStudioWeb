// Optional storage of the guided sample on this device.
function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("voice-studio-samples", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("samples");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function transact(mode, operation) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("samples", mode);
    const request = operation(tx.objectStore("samples"));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || request.error); };
  });
}
export const loadSample = () => transact("readonly", store => store.get("guided-v1"));
export const saveSample = blob => transact("readwrite", store => store.put(blob, "guided-v1"));
export const clearSample = () => transact("readwrite", store => store.delete("guided-v1"));
