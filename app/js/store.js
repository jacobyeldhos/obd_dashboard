// Scans live in this browser only. Nothing is uploaded.

const open = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('obd-dashboard', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('scans', { keyPath: 'id' });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('scans', mode);
      const request = action(transaction.objectStore('scans'));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export const saveScan = (scan) => run('readwrite', (store) => store.put(scan));
export const deleteScan = (id) => run('readwrite', (store) => store.delete(id));
export const listScans = async () => (await run('readonly', (store) => store.getAll()))
  .sort((a, b) => b.createdAt - a.createdAt);

export const loadProfile = () => {
  try { return JSON.parse(localStorage.getItem('profile')) ?? {}; } catch { return {}; }
};
export const saveProfile = (profile) => localStorage.setItem('profile', JSON.stringify(profile));

export const loadSymptoms = () => {
  try { const saved = JSON.parse(localStorage.getItem('symptoms')); return Array.isArray(saved) ? saved : []; } catch { return []; }
};
export const saveSymptoms = (symptoms) => localStorage.setItem('symptoms', JSON.stringify(symptoms));

export const makeBackup = async () => JSON.stringify({ app: 'obd-dashboard', version: 1, profile: loadProfile(), scans: await listScans() });

export async function restoreBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not a backup file from this dashboard.'); }
  const valid = (scan) => typeof scan?.id === 'string' && Number.isFinite(scan.createdAt) && Array.isArray(scan.rows);
  if (data?.app !== 'obd-dashboard' || !Array.isArray(data.scans) || !data.scans.every(valid)) {
    throw new Error('This is not a backup file from this dashboard.');
  }
  for (const scan of data.scans) await saveScan(scan);
  if (!Object.keys(loadProfile()).length && data.profile) saveProfile(data.profile);
  return data.scans.length;
}
