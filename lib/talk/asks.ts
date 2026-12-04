/*
 * 다른 화면에서 대화로 넘길 때 입력창에 넣는 초안 — 주소에는 열쇠(?ask=)만 싣고 문장은 이 표에서 찾는다(남이 만든 링크로 손님 말을 지어 넣지 못하게).
 *   staff      사람 탭 빈 상태 [직원 연결] — 직원 연결 기능은 따로 설계 중이라 지금은 대화로 이어 주기만 한다
 *   plan · homepage · documents   보관함 [+] 만들기 시트의 우리 세 줄
 *   document · image · miniapp     같은 시트의 참고 앱 세 줄(실측 2-6 — 결과물 스위치 TALK_ARTIFACTS_ENABLED 를 켠 운영자에게만)
 * 꺼내는 곳: lib/talk/explore-start.ts takeTalkOpen(보내지 않고 초안으로 · 주소에서 지운다). 규칙 시험: scripts/five-tabs-measured.test.ts
 */
export const TALK_ASK_PARAM = "ask";

export const TALK_ASKS = {
  staff: "직원 업무를 이어받고 싶어",
  plan: "사업계획서 만들어 줘",
  homepage: "홈페이지 만들어 줘",
  documents: "필요한 서류 챙겨 줘",
  // 만들기 시트의 참고 앱 세 줄(결과물 스위치를 켠 운영자에게만 보인다 — lib/artifacts/sheet.ts)
  document: "문서 만들어 줘",
  image: "이미지 만들어 줘",
  miniapp: "미니앱 만들어 줘",
} as const;
export type TalkAskKey = keyof typeof TALK_ASKS;

export function talkAskHref(key: TalkAskKey): string {
  return `/plan/talk?${TALK_ASK_PARAM}=${key}`;
}

/** 표에 있는 열쇠만 문장으로 — 없는 열쇠 · 객체 기본 이름(toString 등)은 null */
export function talkAskSentence(key: string | null): string | null {
  return key !== null && Object.prototype.hasOwnProperty.call(TALK_ASKS, key) ? TALK_ASKS[key as TalkAskKey] : null;
}
