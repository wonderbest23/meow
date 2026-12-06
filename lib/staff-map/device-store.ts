import { normalizeWorkMap, workMapViolations } from "./scrub";
import type { WorkMap } from "./types";

/*
 * 일 지도는 이 기기에만 둔다(1단계 — 운영 DB 표 · 마이그레이션 없음). 저장 · 읽기 모두 마지막 문(workMapViolations)을 넘은 것만.
 * 2단계(한 번 보고 따라 하기)에서 서버 표로 옮길 때는 이 두 함수를 바꾸면 된다 — 화면은 그대로.
 */
export const WORK_MAP_STORAGE_KEY = "oneulstart.workmap.v1";
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function saveWorkMap(storage: Storage, map: unknown): WorkMap | null {
  // 받은 그대로 마지막 문을 넘어야 한다(모르는 칸이 붙어 있으면 버리지 않고 저장하지 않는다)
  if (workMapViolations(map).length) return null;
  const shaped = normalizeWorkMap(map);
  if (!shaped) return null;
  try { storage.setItem(WORK_MAP_STORAGE_KEY, JSON.stringify(shaped)); return shaped; } catch { return null; }
}
export function readWorkMap(storage: Storage): WorkMap | null {
  let raw: string | null = null;
  try { raw = storage.getItem(WORK_MAP_STORAGE_KEY); } catch { return null; }
  if (!raw) return null;
  let parsed: unknown = null;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  const shaped = normalizeWorkMap(parsed);
  if (!shaped || workMapViolations(shaped).length) { clearWorkMap(storage); return null; }
  return shaped;
}
export function clearWorkMap(storage: Storage): void {
  try { storage.removeItem(WORK_MAP_STORAGE_KEY); } catch { /* 지울 수 없으면 그대로 */ }
}
