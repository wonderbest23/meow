import { isEditorPreviewAccount } from "./editor-preview";

/*
 * 홈페이지 AI(글 채우기 · 시안 그림 · 사진)의 '계정마다 하루 한도' — 한 곳 판정.
 * 손님은 가격표 값(lib/payments/domain.ts) 그대로. 운영자 계정(lib/landing/editor-preview.ts isEditorPreviewAccount — 이메일이 정확히 맞는 계정)만
 * 운영자 값을 받는다: 운영에서 흐름을 끝까지 확인하다가 하루 3번에 막혀 옛 시안이 나왔다(2026-12-18 사장님 "운영진 계정인데..?").
 * 푸는 것은 계정 한도뿐이다 — 하루 전체 합계(모든 손님, 값이 드는 호출의 안전판)는 부르는 쪽이 그대로 건다. 운영자 값도 끝이 있는 숫자다.
 * 가격표 값이 0 이하(닫힘)면 운영자도 닫힌다. 모두에게 열기 스위치와는 무관하다(돈이 드는 한도는 운영자만).
 * 한도 풀기 스위치(HOMEPAGE_AI_LIMIT_OPEN) — 정확히 "1" 일 때만 로그인한 계정(userId 가 있는 계정)도 운영자 값을 받는다.
 * 예시 사업 10개의 홈페이지를 시험 계정으로 만들다 하루 3번에 막혔다(2026-12-24 사장님 "한도풀어 어차피 프로모션 api충분해").
 * 코드 기본은 꺼짐(값이 없으면 손님은 가격표 값) · 로그인하지 않은 손님은 켜져도 가격표 값 · 하루 전체 합계는 그대로 건다.
 * 손님을 받기 시작하면 wrangler.jsonc 에서 이 줄을 지우거나 "0" 으로 — 그러면 손님은 다시 가격표 값이다.
 * 규칙 시험: scripts/homepage-ai-operator-limit.test.ts
 */
/* 하루 전체 합계(시안 60 · 사진 150)보다 한참 작게 — 운영자 시험이 손님 몫을 다 쓰지 않게(독립 대조 2026-12-18) */
export const HOMEPAGE_AI_OPERATOR_DAILY_LIMIT = 20;

export const HOMEPAGE_AI_LIMIT_OPEN_ENV = "HOMEPAGE_AI_LIMIT_OPEN";

type Who = { email?: string | null; userId?: string | null } | null | undefined;

export function homepageAiAccountLimit(base: number, who: Who, env: Record<string, string | undefined> = process.env): number {
  if (base <= 0) return base;
  const open = env[HOMEPAGE_AI_LIMIT_OPEN_ENV]?.trim() === "1" && Boolean(who?.userId);
  return isEditorPreviewAccount(who?.email) || open ? Math.max(base, HOMEPAGE_AI_OPERATOR_DAILY_LIMIT) : base;
}
