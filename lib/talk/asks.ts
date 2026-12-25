import { TALK_EXAMPLES } from "./intro";

/*
 * 다른 화면에서 대화로 넘길 때 입력창에 넣는 초안 — 주소에는 열쇠(?ask=)만 싣고 문장은 이 표에서 찾는다(남이 만든 링크로 손님 말을 지어 넣지 못하게).
 *   staff      사람 탭 빈 상태 [직원 연결] — 직원 연결 기능은 따로 설계 중이라 지금은 대화로 이어 주기만 한다
 *   plan · homepage · documents   보관함 [+] 만들기 시트의 우리 세 줄
 *   document · image · miniapp     같은 시트의 참고 앱 세 줄(실측 2-6 — 결과물 스위치 TALK_ARTIFACTS_ENABLED 를 켠 운영자에게만)
 *   person     사람 프로필 [AI에게 부탁하기] — 주소에는 사람 번호(&person=)만 싣고, 이름은 이 기기의 사람 목록에서 찾아 초안 말머리로(personAskSentence)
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
  // 프로필 예약 칸 '추천' 묶음의 + (lib/talk/profile-view.ts PROFILE_RECOMMENDED)
  schedFunding: "매주 월요일 오전 9시에 새 창업 지원사업 공고를 찾아 정리해 줘",
  schedSales: "매주 월요일 오전 8시에 지난주 매출과 지출을 정리해 줘",
  schedCreate: "예약 작업을 새로 하나 만들고 싶어요.",
  schedWeekend: "매주 금요일 오후 6시에 주말에 해 볼 홍보 아이디어 세 가지를 정리해 줘",
  // 로그인 앞 화면의 예시 질문(lib/talk/intro.ts TALK_EXAMPLES) — 누르면 로그인 뒤 그 질문이 입력창에 담긴다
  exPermit: TALK_EXAMPLES[0],
  exTax: TALK_EXAMPLES[1],
  exOffice: TALK_EXAMPLES[2],
} as const;
export type TalkAskKey = keyof typeof TALK_ASKS;
/** 예시 질문의 열쇠 — TALK_EXAMPLES 와 같은 순서 */
export const TALK_EXAMPLE_ASKS = ["exPermit", "exTax", "exOffice"] as const satisfies readonly TalkAskKey[];
export const TALK_PERSON_ASK = "person";
export const TALK_PERSON_PARAM = "person";

/** 사람 프로필에서 대화로 — 번호만(이름은 주소에 싣지 않는다) */
export function personAskHref(id: string): string {
  return `/plan/talk?${TALK_ASK_PARAM}=${TALK_PERSON_ASK}&${TALK_PERSON_PARAM}=${encodeURIComponent(id)}`;
}
/** 초안 말머리 — 뒤에 이어 쓰도록 빈칸으로 끝난다 */
export const personAskSentence = (name: string) => `${name}님 관련해서 부탁할게 `;

export function talkAskHref(key: TalkAskKey): string {
  return `/plan/talk?${TALK_ASK_PARAM}=${key}`;
}

/** 표에 있는 열쇠만 문장으로 — 없는 열쇠 · 객체 기본 이름(toString 등)은 null */
export function talkAskSentence(key: string | null): string | null {
  return key !== null && Object.prototype.hasOwnProperty.call(TALK_ASKS, key) ? TALK_ASKS[key as TalkAskKey] : null;
}
