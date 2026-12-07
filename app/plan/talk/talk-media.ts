"use client";

/*
 * 보낸 사진 · 동영상의 작은 그림(긴 변 480 JPEG) — 이 기기 IndexedDB 에만 둔다(서버 · 대화 기록에는 이름 · 종류 · 크기만, lib/talk/attach.ts '저장').
 * 말풍선 그림 · 그림 보기 화면이 말 번호로 꺼낸다. 다른 기기에서는 없으니 '사진을 볼 수 없어요'(앱 문구) 칸으로 그린다. 오래된 것부터 200개 말까지.
 */
const DB = "oneul-talk-media", STORE = "thumbs", KEEP = 200;
let opening: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return opening;
}
const wait = <T,>(request: IDBRequest<T>) => new Promise<T | undefined>((resolve) => { request.onsuccess = () => resolve(request.result); request.onerror = () => resolve(undefined); });

/** 말 하나의 작은 그림들(칸 순서, 그림 없는 칸은 "") */
export async function saveThumbs(messageId: string, thumbs: string[]): Promise<void> {
  const db = await open();
  if (!db || !thumbs.some(Boolean)) return;
  const store = db.transaction(STORE, "readwrite").objectStore(STORE);
  store.put({ thumbs, at: Date.now() }, messageId);
  const keys = (await wait(store.getAllKeys())) ?? [];
  if (keys.length > KEEP) {
    const rows = await Promise.all(keys.map(async (key) => ({ key, at: ((await wait(db.transaction(STORE).objectStore(STORE).get(key))) as { at?: number } | undefined)?.at ?? 0 })));
    const old = rows.sort((a, b) => a.at - b.at).slice(0, keys.length - KEEP);
    const sweep = db.transaction(STORE, "readwrite").objectStore(STORE);
    for (const row of old) sweep.delete(row.key);
  }
}
export async function loadThumbs(messageId: string): Promise<string[]> {
  const db = await open();
  if (!db) return [];
  const row = (await wait(db.transaction(STORE).objectStore(STORE).get(messageId))) as { thumbs?: string[] } | undefined;
  return Array.isArray(row?.thumbs) ? row!.thumbs : [];
}
/** 되돌리기 · 지우기로 사라진 말 */
export async function dropThumbs(messageIds: string[]): Promise<void> {
  const db = await open();
  if (!db) return;
  const store = db.transaction(STORE, "readwrite").objectStore(STORE);
  for (const id of messageIds) store.delete(id);
}
