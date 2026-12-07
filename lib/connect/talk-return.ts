import { TALK_HOME } from "../talk/entry";
import { TALK_SEARCH } from "../talk/search";

/*
 * 대화 카드에서 연 화면 → 그 대화로 돌아오기(2026-12-07 운영 iOS: 대화의 연결 카드 [연결하기] → 연결 상세 → 로그인 화면 [닫기] → 상세 ← 가
 *   대화가 아니라 '앱 · 서비스 연결' 목록 → '내 설정'으로 갔다).
 * 규칙: 대화 카드가 여는 화면 주소에는 늘 돌아올 표시(from=talk + 그 대화의 사업 번호)가 붙고, 그 화면은 표시가 있으면 뒤로 · 닫기 · 일이 끝남 모두 그 대화로 간다.
 *   표시가 없으면(설정에서 들어옴) 예전 그대로다.
 * 돌아갈 주소는 주소창의 글을 그대로 쓰지 않고 여기서 다시 짓는다(사업 번호 모양만 받는다 — 남이 만든 링크로 다른 곳에 보내지 못하게).
 * asked 는 카드가 보인 서비스 이름(예 '네이버 메일') — 상세 화면의 '할 수 있는 일' 줄이 부탁한 일과 어긋나지 않게 쓴다. 비밀 · 부탁 내용(then)은 주소에 싣지 않는다.
 * 규칙 시험: scripts/rule-card-screen-returns-to-talk.test.ts
 */
export const TALK_RETURN_PARAM = "from";
export const TALK_RETURN_VALUE = "talk";
export const TALK_ASKED_PARAM = "asked";
export const TALK_RETURN_LABEL = "대화로 돌아가기";
const PLAN_ID = /^[A-Za-z0-9_-]{1,80}$/;
const ASKED_MAX = 30;

export type TalkReturn = { href: string; label: string; asked: string | null };

/** 그 대화의 주소 — 사업이 있으면 그 사업 대화, 없으면 사업 전 대화(마지막 사업 대화로 새지 않게 — lib/talk/search.ts talkJumpHref 와 같은 길) */
export function talkThreadHref(planId?: string | null): string {
  const params = new URLSearchParams(planId && PLAN_ID.test(planId) ? { planId } : { [TALK_SEARCH.threadParam]: TALK_SEARCH.threadNew });
  return `${TALK_HOME}?${params.toString()}`;
}

const cleanAsked = (value: string | null | undefined): string | null => {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]+/g, " ").replace(/\s+/g, " ").trim().slice(0, ASKED_MAX) : "";
  return text || null;
};

/** 대화 카드가 여는 주소에 돌아올 표시를 붙인다. 이미 있는 planId 는 그대로 둔다 */
export function withTalkReturn(href: string, input: { planId?: string | null; asked?: string | null }): string {
  const at = href.indexOf("?");
  const path = at < 0 ? href : href.slice(0, at);
  const params = new URLSearchParams(at < 0 ? "" : href.slice(at + 1));
  params.set(TALK_RETURN_PARAM, TALK_RETURN_VALUE);
  if (input.planId && PLAN_ID.test(input.planId) && !params.has("planId")) params.set("planId", input.planId);
  const asked = cleanAsked(input.asked);
  if (asked) params.set(TALK_ASKED_PARAM, asked);
  return `${path}?${params.toString()}`;
}

/** 화면 주소 → 돌아갈 대화(표시가 없으면 null — 설정에서 들어온 길) */
export function talkReturnOf(params: { get(name: string): string | null } | null | undefined): TalkReturn | null {
  if (!params || params.get(TALK_RETURN_PARAM) !== TALK_RETURN_VALUE) return null;
  return { href: talkThreadHref(params.get("planId")), label: TALK_RETURN_LABEL, asked: cleanAsked(params.get(TALK_ASKED_PARAM)) };
}

/** 서버 화면의 searchParams(객체) → get 모양 */
export const paramsOf = (search: Record<string, string | string[] | undefined>) => ({ get: (name: string) => { const value = search[name]; return typeof value === "string" ? value : Array.isArray(value) ? value[0] ?? null : null; } });
