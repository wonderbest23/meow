/*
 * 기기 대화 사본의 주인 — 이 기기(localStorage)에 남긴 대화는 그것을 적은 계정의 것이다.
 * 규칙: 이 기기에 남긴 계정의 것은, 그 계정이 아닌 사람에게 보이지도 그 사람의 서버 기록으로 올라가지도 않는다.
 *   (2026-12-23 미리보기에서 확인: 계정 A 의 사업 전 대화가 같은 브라우저의 계정 B 대화 화면에 보이고 B 의 서버 기록으로 올라갔다)
 *   주인   = 서버가 준 계정 구분값(/api/plan/state 의 accountKey 와 같은 값 — 자격 증명이 아니다). 사본 · 마지막 사업 칸에 함께 적는다(봉투).
 *   판정   = 사본의 주인이 '서버가 이번에 확인해 준 지금 계정'과 같을 때만 보인다(show). 다르면 버린다(drop).
 *            주인 모를 옛 사본(봉투 없이 남은 것)은 기기 계정 표식이 지금 계정일 때만 이어받는다 — 사업 저장본과 같은 원칙(lib/plan-builder/plan-store.ts).
 *            서버 확인이 없으면 멈춘다(hold) — 보이지도 올리지도 지우지도 않는다.
 * 순수 함수만 둔다(저장소 · 화면을 모른다) — 기기 쪽 lib/talk/storage.ts openTalkDevice · 경계에서 지우기 lib/plan-builder/plan-store.ts · 서버 app/api/talk/history/route.ts 가 같이 쓴다.
 * 규칙 시험: scripts/rule-device-talk-owner.test.ts
 */
/** 이 기기의 대화 열쇠 앞머리 — 사업 전(new) · 사업마다 · 마지막 사업(last) · 숨기기 전 보관본(:hidden-backup) */
export const TALK_DEVICE_PREFIX = "oneulstart.talk.";
/** 마지막으로 이야기한 사업 칸 */
export const TALK_LAST_KEY = `${TALK_DEVICE_PREFIX}last`;

export type TalkOwnerVerdict = "show" | "drop" | "hold";
/** owner: 사본에 적힌 주인(옛 사본은 null) · mark: 기기 계정 표식 · account: 서버가 이번에 확인해 준 지금 계정(확인이 없으면 null) */
export function talkOwnerVerdict({ owner, mark, account }: { owner: string | null; mark: string | null; account: string | null }): TalkOwnerVerdict {
  if (!account) return "hold";
  if (owner) return owner === account ? "show" : "drop";
  return mark === account ? "show" : "drop";
}

/** 봉투({ v, owner, … })로 적힌 값인가 — 아니면 null(옛 모양 · 읽지 못하는 값) */
function envelope(raw: string | null): Record<string, unknown> | null {
  if (!raw || raw[0] !== "{") return null;
  try { const value = JSON.parse(raw) as unknown; return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; } catch { return null; }
}
const ownerOf = (box: Record<string, unknown> | null) => (box && typeof box.owner === "string" && box.owner ? box.owner : null);

/** 대화 사본 한 칸 — 봉투면 주인과 말 목록, 옛 모양(말 목록 그대로)이면 주인 null. 읽지 못하면 빈 사본 */
export function openTalkCopy(raw: string | null): { owner: string | null; messages: unknown } {
  const box = envelope(raw);
  if (box) return { owner: ownerOf(box), messages: box.messages };
  try { return { owner: null, messages: raw ? JSON.parse(raw) : [] }; } catch { return { owner: null, messages: [] }; }
}
export const sealTalkCopy = (owner: string, messages: unknown[]) => JSON.stringify({ v: 1, owner, messages });

/** 마지막 사업 칸 — 봉투면 주인과 사업 번호, 옛 모양(번호 글자 그대로)이면 주인 null */
export function openTalkLast(raw: string | null): { owner: string | null; planId: string | null } {
  const box = envelope(raw);
  if (box) return { owner: ownerOf(box), planId: typeof box.planId === "string" && box.planId ? box.planId : null };
  return { owner: null, planId: raw || null };
}
export const sealTalkLast = (owner: string, planId: string) => JSON.stringify({ v: 1, owner, planId });

/** 계정 경계(계정 바뀜 · 표식 없는 기기의 첫 로그인)에서 남길 값인가 — 주인이 적혀 있고 그것이 지금 계정일 때만. 남의 것 · 주인 모를 옛 것은 지운다 */
export const talkValueStays = (raw: string | null, account: string | null) => Boolean(account) && ownerOf(envelope(raw)) === account;

/** 서버 — 올리기가 실어 온 주인이 지금 로그인한 계정과 다르면 받지 않는다(계정이 바뀐 줄 모르는 옛 화면). 주인을 안 실은 올리기는 그대로 받는다(계정은 늘 로그인에서 정한다) */
export const talkUploadRefused = (sent: unknown, account: string) => typeof sent === "string" && sent !== account;

/*
 * 화면의 주인을 싣는 약속 — 대화 화면이 화면에 있던 대화 내용을 서버로 싣거나 계정의 대화 기록을 지우는 요청은 그 화면의 주인(서버가 화면을 그릴 때 확인한 계정)을 함께 싣는다.
 *   화면   주인을 싣는 한 길 lib/talk/history-sync.ts talkWrite 가 이 머리줄에 싣는다(주소에는 싣지 않는다)
 *   서버   거절하는 한 곳 lib/talk/owner-refusal.ts talkOwnerRefusal — 지금 로그인한 계정과 다르면 409 와 이 코드로 답한다. 주인을 안 실은 요청은 그대로 받는다(옛 화면 코드 · 배포 중 옛 묶음)
 */
export const TALK_OWNER_HEADER = "x-talk-owner";
export const TALK_OWNER_CHANGED_CODE = "TALK_OWNER_CHANGED";
