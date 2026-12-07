import { TALK_ASKS, type TalkAskKey } from "./asks";

/*
 * 다른 화면에서 대화로 넘어가며 손님 말을 '바로 보내는' 길 — 참고 앱 실측 12-8: 보관함 만들기 시트의 '미니앱'을 누르면 별도 화면 없이
 * 시트가 닫히고 대화 탭으로 가서 손님 말풍선이 저절로 보내진다(고정 문구). 그 문구는 우리 말(lib/talk/asks.ts TALK_ASKS.miniapp)로 쓴다.
 * 초안 길(?ask= — 보내지 않고 입력창에 넣는다)과 달리 주소에 아무것도 싣지 않는다: 이 기기의 세션 저장소에 열쇠 하나를 적고(누른 그 순간),
 * 대화 화면이 열 때 한 번 꺼내 지운다(app/plan/talk/use-talk-extras.ts). 그래서 남이 만든 링크로는 손님 말이 보내지지 않는다(말 한 번 = 비용).
 *   열쇠는 표(SEND_KEYS)에 있는 것만 · 적은 지 SEND_TTL_MS 안에만 — 오래된 것 · 모르는 것은 지우기만 한다
 * 실측에서 저절로 보내지는 것은 '미니앱' 줄이다. 문서 · 이미지 줄은 구현(대입: 같은 시트 미니앱 줄의 실측 동작 — 바로 보내기 · 주제 없으면 말풍선 3개).
 * 이미 대화 탭에 있을 때도 같은 일을 한다(2026-12-07 사이트 점검 A-46: ☰ '새 미니앱 만들기'가 대화 탭에서는 아무 말도 보내지 않았다 —
 *   대화 화면이 처음 그려질 때만 꺼냈다). 적는 그 순간 이 창에 알림(TALK_SEND_EVENT)을 보내고, 열려 있는 대화 화면은 그 알림에도 꺼낸다(use-talk-extras.ts).
 *   대화 탭에서 누른 메뉴는 주소를 바꾸지 않는다(talkSendClick — 지금 대화에서 바로 보낸다).
 * 규칙 시험: scripts/artifacts-archive.test.ts · scripts/rule-menu-send-on-talk.test.ts
 */
export const SEND_KEYS = ["miniapp", "document", "image"] as const satisfies readonly TalkAskKey[];
/** ☰ 서랍 '내 사업'의 계획서 · 홈페이지 줄(대화에서 그 일을 시작 — lib/talk/talk-links.ts) — 이미 있는 계획서 카드 흐름(make_plan · make_homepage)을 그대로 쓴다 */
export const MENU_SEND_KEYS = ["plan", "homepage"] as const satisfies readonly TalkAskKey[];
export type TalkSendKey = (typeof SEND_KEYS)[number] | (typeof MENU_SEND_KEYS)[number];
const ALL_SEND_KEYS: readonly TalkSendKey[] = [...SEND_KEYS, ...MENU_SEND_KEYS];
export const TALK_SEND_STORAGE = "oneul:talk-send";
export const SEND_TTL_MS = 60_000;
/** 적었다는 알림 — 이미 열린 대화 화면이 듣고 꺼낸다 */
export const TALK_SEND_EVENT = "oneul:talk-send";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** notify: 이미 열린 대화 화면에 알릴지 — 다른 사업의 대화로 옮겨 가며 적을 때만 false(지금 대화가 먼저 꺼내 가지 않게 · lib/talk/talk-links.ts) */
export function queueTalkSend(store: Store | null | undefined, key: TalkSendKey, now = Date.now(), notify = true): boolean {
  try { store?.setItem(TALK_SEND_STORAGE, JSON.stringify({ key, at: now })); } catch { return false; }
  // 이미 열린 대화 화면에 알린다(처음 그려질 때만 꺼내면 대화 탭에서 누른 메뉴가 아무 일도 안 한다)
  if (notify && store && typeof window !== "undefined" && typeof window.dispatchEvent === "function") window.dispatchEvent(new Event(TALK_SEND_EVENT));
  return Boolean(store);
}

/** 한 번만 — 꺼내면 지운다. 표에 있는 열쇠 · 시간 안이면 보낼 문장, 아니면 null */
export function takeTalkSend(store: Store | null | undefined, now = Date.now()): string | null {
  if (!store) return null;
  let raw: string | null = null;
  try { raw = store.getItem(TALK_SEND_STORAGE); store.removeItem(TALK_SEND_STORAGE); } catch { return null; }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { key?: unknown; at?: unknown };
    const key = ALL_SEND_KEYS.find((item) => item === value.key);
    const at = typeof value.at === "number" ? value.at : NaN;
    return key && now - at >= 0 && now - at <= SEND_TTL_MS ? TALK_ASKS[key] : null;
  } catch { return null; }
}
