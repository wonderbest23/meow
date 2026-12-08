/*
 * 우리 모양 표(lib/look/own-look.json) — 읽기 도구. 참고 앱 실측 표(lib/measured/index.mjs)의 짝.
 *
 * 2026-12-08 사장님: "카피캣 소리 듣고 싶지 않다. 과감한 재디자인은 하지 말고 배열을 조금씩 바꾸자."
 * 참고 앱과 일부러 다르게 그리는 항목만 이 표에 둔다. 그 항목을 보던 시험은 실측 값(mv) 대신 own("…") 으로 읽는다.
 * 표에 없는 id 를 읽으면 던진다(시험이 바로 빨간 불). 규칙 시험: scripts/own-look.test.ts
 */
import { readFileSync } from "node:fs";

const TABLE_URL = new URL("./own-look.json", import.meta.url);

export const OWN_LOOK = JSON.parse(readFileSync(TABLE_URL, "utf8"));
export const OWN_ITEMS = OWN_LOOK.items;
const BY_ID = new Map(OWN_ITEMS.map((item) => [item.id, item]));

/** 줄 하나(없으면 던진다) */
export function ownItem(id) {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`우리 모양 표에 없는 id: ${id}`);
  return found;
}

/** 우리 값 */
export function own(id) {
  return ownItem(id).value;
}
