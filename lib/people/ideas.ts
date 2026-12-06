/*
 * 사람 탭 · 직원 연결 아이디어 시안 — 목록은 이 파일 한 곳(2026-12-06 사장님: "아이디어로 여러 개 일단 추가해 놔. 내가 뺄 건 빼면 되니까").
 *   · 빼기: 아래 PEOPLE_IDEAS 에서 그 아이디어 한 덩어리({ id: … })를 지우면 카드와 첫 화면이 같이 사라진다. 다른 파일은 고치지 않는다.
 *   · 시안이다: 값은 모두 예시. 서버 저장 · 운영 DB · 실제 AI · 문자 · 메일 · 전화 없음(시험 scripts/people-ideas.test.ts 가 막는다).
 *   · 스위치 PEOPLE_IDEAS_ENABLED=1 이고 서버가 판정한 운영자 계정일 때만 보인다(peopleIdeasFor). 운영 설정에서 켜 둠(2026-12-06 · 사장님이 운영에서 직접 보려고) — 손님에게 대화를 열어도 손님에게는 안 보인다. 꺼져 있거나 운영자가 아니면 화면이 한 글자도 달라지지 않는다.
 *   · 화면 글은 모두 여기 둔다(화면 파일 app/plan/people/PeopleIdeas.tsx 에는 한국어를 적지 않는다).
 */
export const PEOPLE_IDEAS_ENV = "PEOPLE_IDEAS_ENABLED";
export const peopleIdeasEnabled = (env: Record<string, string | undefined> = process.env) => env[PEOPLE_IDEAS_ENV] === "1";
/** 보여도 되는가 — 스위치가 켜져 있고 서버가 판정한 운영자일 때만. 손님에게 대화를 열어도(TALK_OPEN_TO_ALL) 손님에게는 보이지 않는다 */
export const peopleIdeasFor = (operator: boolean, env: Record<string, string | undefined> = process.env) => peopleIdeasEnabled(env) && operator === true;

/** 꼬리표 — 사장님이 고를 때 보는 것: 바로 만들 수 있나 · 바깥 연결이 필요한가 · 법을 먼저 확인해야 하나 */
export const IDEA_TAGS = [
  { id: "now", short: "바로", label: "지금 바로 만들 수 있음" },
  { id: "connect", short: "연결 필요", label: "연결이 필요함" },
  { id: "law", short: "법 확인", label: "법 확인이 필요함" },
] as const;
export type IdeaTagId = (typeof IDEA_TAGS)[number]["id"];

/** 첫 화면을 이루는 조각 — 화면은 이 여섯 가지만 그린다 */
export type IdeaBlock =
  | { kind: "list"; title?: string; rows: { label: string; value?: string }[] }
  | { kind: "steps"; title?: string; steps: string[] }
  | { kind: "split"; left: { title: string; items: string[] }; right: { title: string; items: string[] }; /** 줄을 누르면 반대쪽으로 옮긴다 */ move?: boolean }
  | { kind: "picks"; title: string; options: string[]; on: number }
  | { kind: "toggles"; title?: string; rows: { label: string; on: boolean }[] }
  | { kind: "message"; title?: string; text: string };

export type PeopleIdea = {
  id: string;
  /** 카드 이름 */ name: string;
  /** 한 줄 설명 */ line: string;
  /** 어떤 때 쓰는지 */ when: string;
  tag: IdeaTagId;
  /** 꼬리표 옆에 붙는 것(무엇을 연결 · 확인해야 하는지) */ need?: string;
  /** [해 보기] 로 열리는 첫 화면 */ first: { note: string; blocks: IdeaBlock[]; action: string };
};

/** 화면 글(카드 밖) */
export const IDEAS_TEXT = {
  title: "직원 연결 아이디어",
  all: "전체",
  filter: "꼬리표로 고르기",
  whenLabel: "이럴 때",
  open: "해 보기",
  on: "켬",
  off: "끔",
  draft: "시안이에요. 아직 저장하거나 보내지 않아요.",
} as const;

export const PEOPLE_IDEAS: PeopleIdea[] = [
  {
    id: "tell", name: "말로 일 설명서", line: "직원이 자기 일을 말하면 AI가 설명서로 정리해요.", when: "일하는 법이 직원 머릿속에만 있을 때", tag: "connect", need: "문자",
    first: { note: "직원에게 링크 한 줄을 보내요. 직원은 가입 없이 말로 답해요.", action: "링크 만들기", blocks: [
      { kind: "picks", title: "누구에게", options: ["김하늘", "박서준", "새 직원"], on: 0 },
      { kind: "message", title: "보낼 문자", text: "하늘 님, 하시는 일을 5분만 말로 알려 주세요. 링크를 누르면 바로 시작해요." },
      { kind: "steps", title: "AI가 물어보는 것", steps: ["출근하면 맨 먼저 무엇을 하세요?", "가장 자주 받는 손님 질문은요?", "사장님께 꼭 물어보는 일은요?"] },
    ] },
  },
  {
    id: "watch", name: "한 번 보고 따라 하기", line: "화면에서 하는 일을 한 번 보여 주면 다음부터 AI가 해요.", when: "매일 같은 순서로 누르는 일이 있을 때", tag: "now",
    first: { note: "직원이 한 번 하는 동안 AI가 순서를 적어요. 다음부터는 승인만 하면 돼요.", action: "보여 주기 시작", blocks: [
      { kind: "picks", title: "배울 일", options: ["주문 엑셀 내려받기", "택배 송장 입력", "리뷰 답글"], on: 0 },
      { kind: "steps", title: "적어 둔 순서(예시)", steps: ["쇼핑몰 관리 화면 열기", "주문 관리 → 오늘 날짜 고르기", "엑셀 내려받기 누르기", "보관함에 저장"] },
      { kind: "list", rows: [{ label: "돈이 나가거나 손님에게 보내는 단계", value: "늘 승인받기" }] },
    ] },
  },
  {
    id: "cover", name: "빈자리 채우기", line: "직원이 쉬거나 그만두면 그 사람 일을 AI가 이어서 해요.", when: "휴가 · 병가 · 퇴사로 자리가 빌 때", tag: "now",
    first: { note: "김하늘 님 일 9가지 중 6가지를 대신할 수 있어요.", action: "쉬는 날 맡기기", blocks: [
      { kind: "picks", title: "언제", options: ["하루", "휴가 기간", "그만둔 뒤 계속"], on: 0 },
      { kind: "split", left: { title: "AI가 대신", items: ["문의 답장", "주문 정리", "재고 세기 알림", "예약 확인 문자"] }, right: { title: "사람이 해야", items: ["포장 · 배송", "매장 응대", "현금 정산"] } },
      { kind: "list", rows: [{ label: "사람이 해야 하는 일", value: "누가 할지 사장님께 물어봐요" }] },
    ] },
  },
  {
    id: "board", name: "오늘 맡기기 판", line: "오늘 할 일을 사람과 AI로 나눠 한눈에 봐요.", when: "아침마다 누가 무엇을 할지 정할 때", tag: "now",
    first: { note: "줄을 누르면 반대쪽으로 옮겨져요.", action: "이대로 시작", blocks: [
      { kind: "split", move: true, left: { title: "사람", items: ["진열 바꾸기", "거래처 전화", "택배 포장"] }, right: { title: "AI", items: ["어제 매출 정리", "문의 답장 초안", "세금계산서 확인", "재고 부족 알림"] } },
    ] },
  },
  {
    id: "approve", name: "확인 줄", line: "AI가 한 일을 누가 확인할지 금액과 종류로 정해요.", when: "사장님 혼자 다 확인하기 벅찰 때", tag: "now",
    first: { note: "정한 사람에게만 승인 요청이 가요. 나머지는 사장님께 와요.", action: "이렇게 정하기", blocks: [
      { kind: "list", title: "누가 확인하나", rows: [{ label: "5만 원 아래 환불", value: "김하늘" }, { label: "5만 원 넘는 환불", value: "사장님" }, { label: "손님 답장", value: "박서준" }, { label: "발주 · 결제", value: "사장님" }] },
      { kind: "picks", title: "확인이 늦으면", options: ["기다리기", "30분 뒤 사장님께"], on: 1 },
    ] },
  },
  {
    id: "shift", name: "근무표 빈 시간", line: "근무표를 넣으면 사람이 없는 시간에 AI가 응대해요.", when: "쉬는 시간 · 밤 · 휴무일 문의를 놓칠 때", tag: "now",
    first: { note: "빈 시간에는 AI가 답하고, 아침에 한 번에 알려 드려요.", action: "빈 시간 맡기기", blocks: [
      { kind: "list", title: "이번 주(예시)", rows: [{ label: "월 – 금 10시 – 19시", value: "김하늘" }, { label: "토 11시 – 17시", value: "박서준" }, { label: "평일 19시 뒤 · 일요일", value: "AI" }] },
      { kind: "toggles", title: "빈 시간에 AI가 할 일", rows: [{ label: "문의 답장", on: true }, { label: "예약 받기", on: true }, { label: "환불 처리", on: false }] },
    ] },
  },
  {
    id: "paper", name: "직원 서류 준비", line: "근로계약서 · 급여 · 4대 보험 서류를 준비해 둬요.", when: "직원을 새로 뽑거나 월급날이 다가올 때", tag: "law", need: "근로",
    first: { note: "AI는 서류를 준비해요. 서명과 4대 보험 신고 제출은 사장님이 직접 눌러요.", action: "서류 준비 시작", blocks: [
      { kind: "picks", title: "어떤 직원", options: ["정규직", "시간제", "단기"], on: 1 },
      { kind: "list", title: "준비할 서류", rows: [{ label: "근로계약서", value: "초안" }, { label: "급여 명세서", value: "매달" }, { label: "4대 보험 취득 신고", value: "제출은 직접" }, { label: "주휴수당 계산", value: "주마다" }] },
    ] },
  },
  {
    id: "firstweek", name: "첫 주 안내", line: "새 직원이 첫 주에 배울 것을 하루씩 알려 줘요.", when: "새 직원 교육에 사장님 시간이 많이 들 때", tag: "connect", need: "문자",
    first: { note: "아침마다 그날 배울 것을 보내고, 직원이 물으면 AI가 답해요.", action: "첫 주 안내 만들기", blocks: [
      { kind: "steps", title: "하루씩(예시)", steps: ["1일 · 문 열기와 계산대", "2일 · 주문 받기와 포장", "3일 · 자주 받는 질문", "4일 · 환불 · 교환", "5일 · 문 닫기와 정산"] },
      { kind: "list", rows: [{ label: "직원이 모르는 것", value: "사장님께 모아서 보여 드려요" }] },
    ] },
  },
  {
    id: "closing", name: "마감 확인", line: "직원이 마감 사진을 올리면 AI가 빠진 것을 찾아요.", when: "사장님이 없는 날 마감이 걱정될 때", tag: "now",
    first: { note: "빠진 것이 있을 때만 사장님께 알려요.", action: "마감 목록 정하기", blocks: [
      { kind: "toggles", title: "마감 때 볼 것", rows: [{ label: "계산대 정산 사진", on: true }, { label: "냉장고 온도", on: true }, { label: "가스 · 전기", on: true }, { label: "쓰레기 내놓기", on: false }] },
      { kind: "picks", title: "언제 알릴까요", options: ["빠졌을 때만", "매일 한 줄"], on: 0 },
    ] },
  },
  {
    id: "outside", name: "밖의 사람과 주고받기", line: "세무사 · 노무사 · 배달 기사와 오가는 일을 AI가 챙겨요.", when: "직원은 아니지만 일을 맡긴 사람이 있을 때", tag: "connect", need: "문자 · 메일",
    first: { note: "보낼 자료를 모아 두고, 보내기 전에 사장님께 보여 드려요.", action: "주고받을 일 정하기", blocks: [
      { kind: "list", title: "누구와 무엇을", rows: [{ label: "세무사", value: "매달 매출 · 영수증" }, { label: "노무사", value: "근무 시간 기록" }, { label: "배달 기사", value: "오늘 보낼 주소" }, { label: "주말 알바", value: "근무 날짜 확인" }] },
      { kind: "message", title: "보낼 글(예시)", text: "세무사님, 11월 매출과 영수증 42장을 보내 드려요. 빠진 것이 있으면 알려 주세요." },
    ] },
  },
  {
    id: "access", name: "볼 수 있는 것", line: "직원마다 매출 · 손님 대화 · 금고를 어디까지 볼지 정해요.", when: "직원에게 일을 맡기되 다 보여 주기는 어려울 때", tag: "law", need: "개인정보",
    first: { note: "끈 것은 직원 화면에 아예 보이지 않아요.", action: "이렇게 정하기", blocks: [
      { kind: "picks", title: "누구", options: ["김하늘", "박서준"], on: 0 },
      { kind: "toggles", rows: [{ label: "손님 대화", on: true }, { label: "주문 · 재고", on: true }, { label: "매출 숫자", on: false }, { label: "금고(로그인 정보)", on: false }, { label: "결제 · 환불", on: false }] },
    ] },
  },
  {
    id: "solo", name: "AI 직원 두기", line: "직원이 없어도 역할별 AI 직원을 둘 수 있어요.", when: "혼자 하는 가게라 연결할 직원이 없을 때", tag: "connect", need: "전화",
    first: { note: "맡길 역할을 고르면 그 일만 하는 AI 직원이 생겨요.", action: "AI 직원 두기", blocks: [
      { kind: "toggles", title: "맡길 역할", rows: [{ label: "전화 받기", on: true }, { label: "주문 정리", on: true }, { label: "재고 챙기기", on: false }, { label: "리뷰 답글", on: false }] },
      { kind: "list", rows: [{ label: "하루 끝에", value: "한 일을 한 줄씩 알려 드려요" }] },
    ] },
  },
];

/** 꼬리표로 고르기 — null 이면 전체 */
export const ideasByTag = (tag: IdeaTagId | null, ideas: PeopleIdea[] = PEOPLE_IDEAS) => (tag ? ideas.filter((idea) => idea.tag === tag) : ideas);
export const ideaTag = (id: IdeaTagId) => IDEA_TAGS.find((tag) => tag.id === id)!;
/** 카드 꼬리표 글 — "연결이 필요함 · 문자" */
export const ideaTagLine = (idea: PeopleIdea) => (idea.need ? `${ideaTag(idea.tag).label} · ${idea.need}` : ideaTag(idea.tag).label);
/** 맡기기 판 — 한 줄을 반대쪽으로 옮긴 새 판(없는 줄이면 그대로) */
export function moveSplitItem(sides: { left: string[]; right: string[] }, item: string) {
  if (sides.left.includes(item)) return { left: sides.left.filter((value) => value !== item), right: [...sides.right, item] };
  if (sides.right.includes(item)) return { left: [...sides.left, item], right: sides.right.filter((value) => value !== item) };
  return sides;
}
