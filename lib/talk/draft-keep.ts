import { TALK_LIMITS } from "./config";

/*
 * 입력칸에 쓰던 글을 이 탭에 잠깐 맡긴다 — 띠의 링크([동의하기] 등)로 다른 화면에 다녀와도 쓰던 글이 그대로 있게
 * (2026-12-22 다른 모델 대조: 동의하고 돌아오면 띠는 사라지는데 '전송 안 됨' 말풍선만 남고 입력칸이 비어, 손님이 무엇을 해야 할지 알 수 없었다).
 * 순수 모듈(대화 화면 · 시험이 같이 쓴다).
 *   맡기는 때    손님이 띠의 링크를 누를 때(app/plan/talk/Talk.tsx). 글은 주소에 싣지 않는다 — 이 탭의 세션 저장소에만(lib/talk/home-start.ts 와 같은 원칙)
 *   돌려주는 때  같은 대화가 다시 열릴 때 한 번 — 꺼내면 지운다(새로 고침 · 뒤로 가기마다 옛 글이 다시 들어가지 않는다). 다른 대화 · 오래된 글 · 망가진 값은 버린다
 *   보내지 않는다 — 입력칸에만 돌려준다(보내기는 손님이 누른다)
 *   지우는 때    로그아웃 · 계정이 바뀔 때 — 열쇠가 쓰다 만 대화 입력 묶음(coach-input:) 안이라 그 묶음을 지우는 자리(lib/plan-builder/plan-store.ts)가 같이 지운다. 지우는 쪽은 이 열쇠를 따로 알지 않는다(scripts/plan-account-switch.test.ts · scripts/plan-cache-owner.test.ts)
 * 규칙 시험: scripts/rule-press-feel.test.ts 12 · 화면 scripts/ui-rules.d/press-feel-spacing.mjs ③
 */
type KeyStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

/**
 * 맡겨 두는 곳 · 시간
 *   곳   쓰다 만 대화 입력 묶음(coach-input:)의 한 칸. 기기 대화 사본(oneulstart.talk.*)과 앞머리를 나누지 않는다 — 그쪽은 저장소 모듈만 읽고 쓰는 자리다
 *   시간 동의 글을 읽고 돌아올 만큼(첫 화면 입력의 보관과 같은 30분 · lib/plan-builder/landing-idea.ts)
 */
export const TALK_DRAFT_KEEP = { key: "coach-input:talk-keep", ms: 30 * 60_000 } as const;

const forget = (storage: KeyStorage) => { try { storage.removeItem(TALK_DRAFT_KEEP.key); } catch { /* 저장소가 막혀 있다 */ } };

/** 입력칸의 글을 맡긴다 — planId: 지금 대화의 사업(사업 전 대화는 null). 빈 글이면 맡기지 않고 앞서 맡긴 것도 지운다. 맡겼으면 true */
export function keepTalkDraft(storage: KeyStorage | null | undefined, planId: string | null, text: string, now: number): boolean {
  if (!storage) return false;
  if (!text.trim()) { forget(storage); return false; }
  try { storage.setItem(TALK_DRAFT_KEEP.key, JSON.stringify({ plan: planId, text: text.slice(0, TALK_LIMITS.message), at: now })); return true; } catch { return false; }
}

/** 대화가 열릴 때 — 맡겨 둔 글(없으면 null)을 꺼내고 지운다. 같은 대화(planId)에 · 맡긴 지 TALK_DRAFT_KEEP.ms 안일 때만 돌려준다 */
export function takeTalkDraft(storage: KeyStorage | null | undefined, planId: string | null, now: number): string | null {
  if (!storage) return null;
  let raw: string | null = null;
  try { raw = storage.getItem(TALK_DRAFT_KEEP.key); } catch { return null; }
  if (raw === null) return null;
  forget(storage);
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const { plan, text, at } = value as { plan?: unknown; text?: unknown; at?: unknown };
    if (!(plan === null || typeof plan === "string") || plan !== planId) return null;
    if (typeof text !== "string" || !text.trim()) return null;
    if (typeof at !== "number" || !Number.isFinite(at) || now < at || now - at > TALK_DRAFT_KEEP.ms) return null;
    return text.slice(0, TALK_LIMITS.message);
  } catch { return null; }
}
