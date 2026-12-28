import { isSampleId } from "../plan-builder/sample-id";
import { STUDIO_PATH } from "../plan-builder/studio";
import type { TalkSendKey } from "./send-once";

/*
 * 대화 틀(아래 탭 다섯 화면 · ☰ 서랍) 안에서 옛 화면 주소로 가는 링크 → 대화에서 그 일을 시작한다.
 * 2026-12-07 사이트 점검 A-48 · 49: 서랍의 '사업계획서' · '홈페이지'가 옛 스튜디오 질문 화면(/plan/studio?…&tab=plan · homepage)으로 갔다 —
 *   서버 문(middleware studioRedirectHref)이 /plan/document · /plan/homepage · /plan/chat 을 작업실로 보낸다. 대화 탭과 다른 두 번째 대화 화면이다.
 * 규칙: 손님 화면의 링크는 옛 스튜디오(/plan/studio)로 가지 않는다 — 대화 틀 안에서는 이 표 하나가 옛 주소를 대화의 일로 바꾼다.
 *   계획서 · 홈페이지 = 대화에 그 일의 첫마디를 보낸다(이미 있는 계획서 카드 흐름 — 만들어 둔 것이 있으면 '만들어 둔 계획서' 카드, 없으면 만들기 확인 카드)
 *   옛 대화 · 작업실의 다른 칸 = 그 사업의 대화로만 간다(보낼 말 없음)
 * 완성 예시(sample_*)는 내 사업이 아니라 구경하는 문서라 바꾸지 않는다 — 그대로 예시가 열린다(scripts/rule-sample-links.test.ts 5).
 * 대화 카드의 [열기]는 링크가 아니라 시트(단추)라 이 표를 지나지 않는다. 대화 틀 밖 화면은 그대로다.
 * 규칙 시험: scripts/rule-no-studio-links.test.ts · scripts/rule-menu-send-on-talk.test.ts
 */
export const TALK_PATH = "/plan/talk";

/** 옛 주소 → 대화에서 할 일. 옛 주소가 아니면 null */
export type TalkLinkAction = { send: TalkSendKey | null; planId: string | null };

const PLAN_ID = /^[A-Za-z0-9_-]{1,120}$/;

export function talkLinkAction(href: string, origin = "https://oneulstart.com"): TalkLinkAction | null {
  let url: URL;
  try { url = new URL(href, origin); } catch { return null; }
  if (url.origin !== new URL(origin).origin) return null;
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const raw = url.searchParams.get("planId");
  if (isSampleId(raw)) return null;
  const planId = raw && PLAN_ID.test(raw) ? raw : null;
  const tab = url.searchParams.get("tab");
  switch (path) {
    case "/plan/document": return { send: "plan", planId };
    case "/plan/homepage": return { send: "homepage", planId };
    case "/plan/chat": return { send: null, planId };
    case STUDIO_PATH: return { send: tab === "plan" ? "plan" : tab === "homepage" ? "homepage" : null, planId };
    default: return null;
  }
}

/** 그 사업의 대화 주소 */
export const talkHref = (planId: string | null) => (planId ? `${TALK_PATH}?planId=${encodeURIComponent(planId)}` : TALK_PATH);

/**
 * 누른 뒤 어떻게 가나 — 이미 그 대화에 있으면 주소를 바꾸지 않고 지금 화면에서(stay), 아니면 그 사업의 대화로(go).
 * now: 지금 주소(경로 + 쿼리). 사업이 없는 링크는 지금 대화 그대로.
 */
export function talkLinkGo(now: string, action: TalkLinkAction, origin = "https://oneulstart.com"): { stay: true } | { stay: false; href: string } {
  const url = new URL(now, origin);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  if (path === TALK_PATH && (!action.planId || url.searchParams.get("planId") === action.planId)) return { stay: true };
  return { stay: false, href: talkHref(action.planId) };
}
