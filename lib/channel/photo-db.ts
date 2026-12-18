/*
 * 내 채널 사진 원본 — 이 기기의 저장소(IndexedDB)에만 둔다. 서버에는 올리지 않는다.
 * 글 줄(lib/channel/posts.ts — localStorage)은 사진의 열쇠(id)만 갖는다: 사진은 커서 글 줄과 같이 둘 수 없다.
 * 저장소를 못 여는 기기(사생활 보호 창 등)에서는 이번 화면에만 남는다(memory) — 화면이 깨지지 않는다.
 */
const DB_NAME = "oneulstart-channel", STORE = "photos";
const memory = new Map<string, Blob>();

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}
function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return open().then((db) => new Promise<T | null>((resolve) => {
    if (!db) return resolve(null);
    try {
      const request = work(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => { resolve(request.result ?? null); db.close(); };
      request.onerror = () => { resolve(null); db.close(); };
    } catch { resolve(null); db.close(); }
  }));
}

export async function putPhoto(id: string, blob: Blob): Promise<void> {
  memory.set(id, blob);
  await run("readwrite", (store) => store.put(blob, id));
}
export async function getPhoto(id: string): Promise<Blob | null> {
  const kept = memory.get(id);
  if (kept) return kept;
  const blob = await run<Blob>("readonly", (store) => store.get(id) as IDBRequest<Blob>);
  if (blob instanceof Blob) { memory.set(id, blob); return blob; }
  return null;
}
export async function deletePhoto(id: string): Promise<void> {
  memory.delete(id);
  await run("readwrite", (store) => store.delete(id));
}
