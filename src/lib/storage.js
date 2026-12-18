const DB_NAME = 'lazer_siva_pdf_db';
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('session')) db.createObjectStore('session', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('history')) db.createObjectStore('history', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCurrentSession(data) {
  try {
    const db = await openDb();
    const tx = db.transaction('session', 'readwrite');
    tx.objectStore('session').put({ id: 'current', ...data, updatedAt: Date.now() });
  } catch (e) {
    console.warn('Failed to save session:', e);
  }
}

export async function loadCurrentSession() {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction('session', 'readonly').objectStore('session').get('current');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearCurrentSession() {
  try {
    const db = await openDb();
    db.transaction('session', 'readwrite').objectStore('session').delete('current');
  } catch {}
}

export async function saveToHistory({ name, bytes, tags }) {
  try {
    const db = await openDb();
    const id = `${name}::${bytes.byteLength}`;
    const doneCount = tags.filter((t) => t.status !== 'pending').length;
    const item = { id, name, bytes, tags, tagCount: tags.length, doneCount, updatedAt: Date.now() };
    const tx = db.transaction('history', 'readwrite');
    const store = tx.objectStore('history');
    store.put(item);
    const allReq = store.getAll();
    allReq.onsuccess = () => {
      const list = (allReq.result || []).sort((a, b) => b.updatedAt - a.updatedAt);
      for (const old of list.slice(10)) store.delete(old.id);
    };
  } catch (e) {
    console.warn('Failed to save history:', e);
  }
}

export async function loadHistory() {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction('history', 'readonly').objectStore('history').getAll();
      req.onsuccess = () => resolve((req.result || []).sort((a, b) => b.updatedAt - a.updatedAt));
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function deleteHistoryItem(id) {
  try {
    const db = await openDb();
    db.transaction('history', 'readwrite').objectStore('history').delete(id);
  } catch {}
}
