/*
 * 사람 탭 · 직원 연결 아이디어 시안 — 목록은 이 파일 한 곳(2026-12-06 사장님: "아이디어로 여러 개 일단 추가해 놔. 내가 뺄 건 빼면 되니까").
 *   · 2026-12-08 사장님: "운영자계정으로 그냥 할 수 있을 법한 거 카테고리별로 다 만들어서 직접 추가해" — 작은 가게 직원 일을 갈래(IDEA_CATEGORIES) 열 가지로 나눠
 *     갈래마다 3장 이상, 모두 45장. 지금 엔진(브라우저로 사이트 일 · 대화 안 로그인 카드 · 보내기 · 결제 전 승인)으로 되는 것은 '바로',
 *     문자 · 메일 · 전화 · 예약 · 직원 초대처럼 아직 열리지 않은 길이 필요하면 '연결 필요', 법을 먼저 봐야 하면 '법 확인' — 무엇이 필요한지 need 에 적는다.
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

/** 갈래 — 작은 가게에서 직원이 하는 일. 칩 순서 = 이 표 순서. 갈래를 더하면 칩과 묶음이 같이 생긴다 */
export const IDEA_CATEGORIES = [
  { id: "guest", label: "손님 응대" },
  { id: "order", label: "주문 · 배송" },
  { id: "stock", label: "재고 · 발주" },
  { id: "money", label: "돈 · 정산" },
  { id: "promo", label: "홍보" },
  { id: "booking", label: "예약 · 일정" },
  { id: "staff", label: "직원 관리" },
  { id: "train", label: "교육 · 인수인계" },
  { id: "docs", label: "서류 · 세무" },
  { id: "partners", label: "바깥 사람" },
] as const;
export type IdeaCategoryId = (typeof IDEA_CATEGORIES)[number]["id"];
/** '전체' 로 볼 때 묶음마다 먼저 보이는 장 수 — 나머지는 [더 보기] */
export const IDEAS_PER_GROUP = 3;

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
  /** 갈래 */ category: IdeaCategoryId;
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
  category: "갈래로 고르기",
  filter: "꼬리표로 고르기",
  more: "더 보기",
  less: "접기",
  none: "이 꼬리표의 아이디어는 아직 없어요.",
  whenLabel: "이럴 때",
  open: "해 보기",
  on: "켬",
  off: "끔",
  draft: "시안이에요. 아직 저장하거나 보내지 않아요.",
} as const;

export const PEOPLE_IDEAS: PeopleIdea[] = [
  // ── 손님 응대 ──
  {
    id: "inquiry", category: "guest", name: "문의 답장 초안", line: "손님 문의에 가게 말투로 답장 초안을 써 둬요.", when: "문의가 몰려 답장이 늦어질 때", tag: "now",
    first: { note: "스마트스토어 · 카카오 채널 문의를 읽고 초안을 써요. 보내기 전에 늘 승인을 받아요.", action: "초안 만들기", blocks: [
      { kind: "list", title: "새 문의(예시)", rows: [{ label: "배송 언제 와요?", value: "3건" }, { label: "사이즈 교환 되나요?", value: "1건" }, { label: "영업시간 바뀌었나요?", value: "1건" }] },
      { kind: "message", title: "답장 초안", text: "안녕하세요, 어제 주문하신 상품은 오늘 출고돼 내일 도착할 예정이에요. 기다려 주셔서 고맙습니다." },
      { kind: "picks", title: "누가 승인", options: ["김하늘", "박서준", "사장님"], on: 0 },
    ] },
  },
  {
    id: "review", category: "guest", name: "리뷰 답글 맡기기", line: "새 리뷰마다 답글 초안을 쓰고 확인 뒤에 올려요.", when: "리뷰 답글이 며칠씩 밀릴 때", tag: "now",
    first: { note: "별점이 낮은 리뷰는 사장님께 먼저 보여 드려요.", action: "답글 맡기기", blocks: [
      { kind: "toggles", title: "어디 리뷰", rows: [{ label: "네이버 플레이스", on: true }, { label: "배달의민족", on: true }, { label: "스마트스토어", on: false }] },
      { kind: "list", title: "누가 확인하나", rows: [{ label: "별 4 – 5개", value: "김하늘" }, { label: "별 1 – 3개", value: "사장님" }] },
    ] },
  },
  {
    id: "angry", category: "guest", name: "화난 문의 넘기기", line: "화가 난 문의는 AI가 답하지 않고 사람에게 넘겨요.", when: "불만 손님에게 엉뚱한 답이 갈까 걱정될 때", tag: "now",
    first: { note: "이런 말이 보이면 AI는 답을 멈추고 담당자에게 알려요.", action: "기준 정하기", blocks: [
      { kind: "toggles", title: "이런 말이 보이면", rows: [{ label: "환불해 주세요", on: true }, { label: "다시는 안 와요", on: true }, { label: "신고할게요", on: true }, { label: "늦었어요", on: false }] },
      { kind: "picks", title: "누구에게", options: ["김하늘", "박서준", "사장님"], on: 2 },
    ] },
  },
  {
    id: "solo", category: "guest", name: "AI 직원 두기", line: "직원이 없어도 역할별 AI 직원을 둘 수 있어요.", when: "혼자 하는 가게라 연결할 직원이 없을 때", tag: "connect", need: "전화",
    first: { note: "맡길 역할을 고르면 그 일만 하는 AI 직원이 생겨요.", action: "AI 직원 두기", blocks: [
      { kind: "toggles", title: "맡길 역할", rows: [{ label: "전화 받기", on: true }, { label: "주문 정리", on: true }, { label: "재고 챙기기", on: false }, { label: "리뷰 답글", on: false }] },
      { kind: "list", rows: [{ label: "하루 끝에", value: "한 일을 한 줄씩 알려 드려요" }] },
    ] },
  },
  // ── 주문 · 배송 ──
  {
    id: "orders", category: "order", name: "아침 주문 정리", line: "여러 쇼핑몰의 새 주문을 한 표로 모아요.", when: "주문을 몰마다 따로 확인할 때", tag: "now",
    first: { note: "로그인은 대화 안 로그인 카드에서 한 번 해요. 그다음부터 매일 아침 모아요.", action: "매일 정리하기", blocks: [
      { kind: "list", title: "오늘 아침(예시)", rows: [{ label: "스마트스토어", value: "14건" }, { label: "11번가", value: "6건" }, { label: "우리 쇼핑몰", value: "3건" }] },
      { kind: "picks", title: "언제", options: ["8시", "9시", "10시"], on: 1 },
    ] },
  },
  {
    id: "invoice", category: "order", name: "송장 번호 넣기", line: "택배 송장 번호를 쇼핑몰 주문에 하나씩 넣어요.", when: "포장은 끝났는데 송장 입력이 밀릴 때", tag: "now",
    first: { note: "택배사 엑셀을 올리면 주문과 맞춰 넣어요. 맞지 않는 줄만 직원에게 물어요.", action: "송장 넣기", blocks: [
      { kind: "list", title: "맞춰 본 결과(예시)", rows: [{ label: "주문과 맞음", value: "23건" }, { label: "주소가 다름", value: "1건 · 확인 필요" }] },
      { kind: "steps", title: "넣는 순서", steps: ["택배사 엑셀 올리기", "주문 번호로 맞추기", "발송 처리 전에 승인받기"] },
    ] },
  },
  {
    id: "where", category: "order", name: "배송 문의 답하기", line: "'언제 와요?' 문의에 배송 조회를 해서 답을 써요.", when: "배송 문의가 하루 종일 이어질 때", tag: "now",
    first: { note: "택배사 조회 결과를 붙여 답장 초안을 써요. 보내기 전에 승인받아요.", action: "조회해서 답하기", blocks: [
      { kind: "list", title: "조회 결과(예시)", rows: [{ label: "주문 1042", value: "배송 중 · 내일 도착" }, { label: "주문 1047", value: "집하 전" }] },
      { kind: "message", title: "답장 초안", text: "주문하신 상품은 지금 배송 중이고 내일 도착할 예정이에요." },
    ] },
  },
  {
    id: "returns", category: "order", name: "교환 · 반품 정리", line: "교환 · 반품 요청을 모아 사유별로 정리해요.", when: "반품이 쌓여 무엇부터 할지 모를 때", tag: "now",
    first: { note: "환불은 확인 줄에서 정한 사람이 승인해야 진행돼요.", action: "요청 모으기", blocks: [
      { kind: "list", title: "이번 주(예시)", rows: [{ label: "사이즈 교환", value: "2건" }, { label: "단순 변심 반품", value: "3건" }, { label: "불량", value: "1건 · 사진 있음" }] },
      { kind: "picks", title: "회수 접수", options: ["승인 뒤 AI가", "직원이 직접"], on: 0 },
    ] },
  },
  // ── 재고 · 발주 ──
  {
    id: "count", category: "stock", name: "재고 세기", line: "직원이 재고를 말하거나 찍어 올리면 표로 만들어요.", when: "재고를 종이에 적다 자주 틀릴 때", tag: "now",
    first: { note: "모자라는 것만 골라 알려요.", action: "세는 날 정하기", blocks: [
      { kind: "list", title: "이번 주(예시)", rows: [{ label: "원두 1kg", value: "4봉 · 부족" }, { label: "우유 1L", value: "18개" }, { label: "종이컵", value: "3상자" }] },
      { kind: "picks", title: "세는 날", options: ["매일 마감", "월 · 목", "주 1회"], on: 1 },
    ] },
  },
  {
    id: "reorder", category: "stock", name: "발주 장바구니", line: "늘 사던 거래처 사이트에 장바구니까지 담아요.", when: "발주를 깜빡해 재료가 떨어질 때", tag: "now",
    first: { note: "담는 데까지 AI가 해요. 결제는 직접 눌러 주세요.", action: "장바구니 담기", blocks: [
      { kind: "list", title: "담을 것(예시)", rows: [{ label: "원두 1kg", value: "5봉" }, { label: "종이컵", value: "2상자" }, { label: "우유 1L", value: "24개" }] },
      { kind: "picks", title: "언제 담을까요", options: ["재고 부족 때", "매주 월요일"], on: 0 },
    ] },
  },
  {
    id: "soldout", category: "stock", name: "품절 표시", line: "재료가 떨어지면 배달 앱 · 스토어에 품절을 걸어요.", when: "다 떨어진 메뉴 주문이 계속 들어올 때", tag: "now",
    first: { note: "직원이 '딸기 떨어졌어요' 한 줄만 남기면 돼요. 걸기 전에 승인받아요.", action: "걸 곳 정하기", blocks: [
      { kind: "toggles", title: "품절 걸 곳", rows: [{ label: "배달의민족", on: true }, { label: "쿠팡이츠", on: true }, { label: "스마트스토어", on: false }] },
      { kind: "list", rows: [{ label: "재료가 다시 들어오면", value: "품절을 풀지 물어봐요" }] },
    ] },
  },
  {
    id: "expiry", category: "stock", name: "유통기한 챙기기", line: "들어온 날을 적어 두고 기한이 가까운 것을 알려요.", when: "기한 지난 재료를 버리는 일이 잦을 때", tag: "now",
    first: { note: "입고 사진에서 날짜를 읽어 적어요. 읽기 어려운 것만 직원에게 물어요.", action: "알림 받기", blocks: [
      { kind: "list", title: "이번 주 기한(예시)", rows: [{ label: "생크림 1L", value: "12월 10일" }, { label: "치즈 슬라이스", value: "12월 12일" }] },
      { kind: "picks", title: "언제 알릴까요", options: ["3일 전", "하루 전"], on: 0 },
    ] },
  },
  // ── 돈 · 정산 ──
  {
    id: "sales", category: "money", name: "하루 매출 정리", line: "카드 · 배달 앱 · 스토어 매출을 하루 한 줄로 모아요.", when: "매출을 여기저기서 따로 볼 때", tag: "now",
    first: { note: "관리 화면에서 숫자만 읽어 와요. 아무것도 바꾸지 않아요.", action: "매일 정리하기", blocks: [
      { kind: "list", title: "어제(예시)", rows: [{ label: "카드", value: "41만 2천 원" }, { label: "배달의민족", value: "18만 6천 원" }, { label: "스마트스토어", value: "9만 원" }] },
      { kind: "picks", title: "알릴 시간", options: ["밤 11시", "아침 8시"], on: 1 },
    ] },
  },
  {
    id: "receipts", category: "money", name: "영수증 모으기", line: "직원이 영수증을 찍어 올리면 날짜 · 금액 표로 모아요.", when: "영수증이 지갑 · 서랍에 흩어질 때", tag: "now",
    first: { note: "사진만 올리면 돼요. 글씨가 흐린 것만 다시 물어요.", action: "모으기 시작", blocks: [
      { kind: "list", title: "12월(예시)", rows: [{ label: "식자재 마트", value: "8만 4천 원" }, { label: "철물점", value: "1만 2천 원" }, { label: "퀵 배송", value: "1만 5천 원" }] },
      { kind: "toggles", title: "같이 할 일", rows: [{ label: "매달 세무사 자료에 넣기", on: true }, { label: "직원별로 나눠 보기", on: false }] },
    ] },
  },
  {
    id: "approve", category: "money", name: "확인 줄", line: "AI가 한 일을 누가 확인할지 금액과 종류로 정해요.", when: "사장님 혼자 다 확인하기 벅찰 때", tag: "now",
    first: { note: "정한 사람에게만 승인 요청이 가요. 나머지는 사장님께 와요.", action: "이렇게 정하기", blocks: [
      { kind: "list", title: "누가 확인하나", rows: [{ label: "5만 원 아래 환불", value: "김하늘" }, { label: "5만 원 넘는 환불", value: "사장님" }, { label: "손님 답장", value: "박서준" }, { label: "발주 · 결제", value: "사장님" }] },
      { kind: "picks", title: "확인이 늦으면", options: ["기다리기", "30분 뒤 사장님께"], on: 1 },
    ] },
  },
  {
    id: "dues", category: "money", name: "받을 돈 챙기기", line: "외상 · 납품 대금처럼 받을 돈을 모아 날짜를 챙겨요.", when: "받을 돈을 자꾸 잊어버릴 때", tag: "connect", need: "문자",
    first: { note: "기한이 지나면 보낼 글을 써 두고, 사장님이 승인하면 보내요.", action: "목록 만들기", blocks: [
      { kind: "list", title: "받을 돈(예시)", rows: [{ label: "한빛카페 납품", value: "32만 원 · 3일 지남" }, { label: "단체 주문", value: "15만 원 · 12월 15일" }] },
      { kind: "message", title: "보낼 글(예시)", text: "안녕하세요, 11월 납품 대금 32만 원 확인 부탁드려요. 이미 보내셨다면 알려 주세요." },
    ] },
  },
  // ── 홍보 ──
  {
    id: "insta", category: "promo", name: "오늘 인스타 글", line: "직원이 찍은 사진으로 글과 해시태그를 써 둬요.", when: "올릴 틈이 없어 계정이 멈춰 있을 때", tag: "now",
    first: { note: "올리기 전에 사장님이나 정한 직원이 확인해요.", action: "글 써 보기", blocks: [
      { kind: "picks", title: "누가 사진을", options: ["김하늘", "박서준"], on: 0 },
      { kind: "message", title: "글 초안(예시)", text: "오늘 들어온 딸기로 생크림 케이크를 만들었어요. 오후 3시부터 나와요. #딸기케이크 #동네빵집" },
    ] },
  },
  {
    id: "event", category: "promo", name: "행사 공지 맞추기", line: "할인 행사를 여러 곳에 같은 내용으로 걸어요.", when: "행사마다 공지를 곳곳에 고칠 때", tag: "now",
    first: { note: "한 번 말하면 곳마다 맞는 길이로 고쳐 써요. 걸기 전에 보여 드려요.", action: "공지 맞추기", blocks: [
      { kind: "list", title: "행사(예시)", rows: [{ label: "기간", value: "12월 20일 – 25일" }, { label: "혜택", value: "케이크 10% 할인" }] },
      { kind: "toggles", title: "걸 곳", rows: [{ label: "스마트스토어", on: true }, { label: "네이버 플레이스", on: true }, { label: "인스타", on: true }, { label: "당근 비즈프로필", on: false }] },
    ] },
  },
  {
    id: "mapinfo", category: "promo", name: "가게 정보 고치기", line: "영업시간 · 휴무가 바뀌면 지도 정보를 한 번에 고쳐요.", when: "지도에 옛 영업시간이 남아 있을 때", tag: "now",
    first: { note: "로그인과 사업자 확인은 직접 해 주세요. 고치기 전에 바뀐 값을 보여 드려요.", action: "바뀐 것 고치기", blocks: [
      { kind: "list", title: "바뀔 값(예시)", rows: [{ label: "영업시간", value: "11시 – 20시" }, { label: "휴무", value: "매주 월요일" }] },
      { kind: "toggles", title: "고칠 곳", rows: [{ label: "네이버 지도", on: true }, { label: "카카오맵", on: true }] },
    ] },
  },
  {
    id: "regulars", category: "promo", name: "단골 소식 보내기", line: "새 메뉴 · 행사 소식을 단골 손님에게 보내요.", when: "단골에게 소식을 알릴 길이 없을 때", tag: "law", need: "광고 수신 동의",
    first: { note: "광고 문자는 받겠다고 한 손님에게만 보낼 수 있어요. 받을 사람과 글을 먼저 보여 드려요.", action: "보낼 글 쓰기", blocks: [
      { kind: "list", title: "받을 사람(예시)", rows: [{ label: "수신 동의한 단골", value: "86명" }, { label: "동의하지 않은 손님", value: "보내지 않음" }] },
      { kind: "message", title: "보낼 글(예시)", text: "(광고) 동네빵집이에요. 12월 20일부터 케이크를 10% 할인해요. 무료 수신 거부: 답장으로 '거부'" },
    ] },
  },
  // ── 예약 · 일정 ──
  {
    id: "bookings", category: "booking", name: "오늘 예약 나누기", line: "오늘 예약을 모아 담당 직원별로 나눠 보여 줘요.", when: "예약이 여러 곳에서 들어올 때", tag: "now",
    first: { note: "네이버 예약과 전화 메모를 한 줄로 모아요.", action: "오늘 예약 보기", blocks: [
      { kind: "list", title: "오늘(예시)", rows: [{ label: "11:00 커트", value: "김하늘" }, { label: "13:30 펌", value: "박서준" }, { label: "16:00 염색", value: "김하늘" }] },
      { kind: "picks", title: "보는 때", options: ["아침 9시", "예약 1시간 전"], on: 0 },
    ] },
  },
  {
    id: "remind", category: "booking", name: "예약 전날 알림", line: "예약 전날 손님에게 확인 문자를 보내요.", when: "노쇼로 자리가 비는 날이 잦을 때", tag: "connect", need: "문자",
    first: { note: "문자 연결 뒤에 열려요. 보낼 글은 미리 정해 둬요.", action: "알림 글 정하기", blocks: [
      { kind: "message", title: "보낼 글(예시)", text: "내일 오후 1시 30분 예약 확인드려요. 못 오시면 이 문자에 답해 주세요." },
      { kind: "picks", title: "언제 보낼까요", options: ["전날 저녁 6시", "당일 아침 9시"], on: 0 },
    ] },
  },
  {
    id: "dayoff", category: "booking", name: "쉬는 날 한 번에", line: "가게 쉬는 날을 정하면 예약 · 지도 · 공지를 같이 바꿔요.", when: "임시 휴무를 곳곳에 알려야 할 때", tag: "now",
    first: { note: "바꾸기 전에 고칠 곳을 모두 보여 드려요.", action: "쉬는 날 정하기", blocks: [
      { kind: "list", title: "쉬는 날(예시)", rows: [{ label: "12월 31일 – 1월 1일", value: "연말 휴무" }] },
      { kind: "toggles", title: "같이 바꿀 곳", rows: [{ label: "예약 받기 막기", on: true }, { label: "지도 영업시간", on: true }, { label: "인스타 공지", on: true }, { label: "직원 근무표", on: false }] },
    ] },
  },
  {
    id: "shift", category: "booking", name: "근무표 빈 시간", line: "근무표를 넣으면 사람이 없는 시간에 AI가 응대해요.", when: "쉬는 시간 · 밤 · 휴무일 문의를 놓칠 때", tag: "now",
    first: { note: "빈 시간에는 AI가 답하고, 아침에 한 번에 알려 드려요.", action: "빈 시간 맡기기", blocks: [
      { kind: "list", title: "이번 주(예시)", rows: [{ label: "월 – 금 10시 – 19시", value: "김하늘" }, { label: "토 11시 – 17시", value: "박서준" }, { label: "평일 19시 뒤 · 일요일", value: "AI" }] },
      { kind: "toggles", title: "빈 시간에 AI가 할 일", rows: [{ label: "문의 답장", on: true }, { label: "예약 받기", on: true }, { label: "환불 처리", on: false }] },
    ] },
  },
  // ── 직원 관리 ──
  {
    id: "cover", category: "staff", name: "빈자리 채우기", line: "직원이 쉬거나 그만두면 그 사람 일을 AI가 이어서 해요.", when: "휴가 · 병가 · 퇴사로 자리가 빌 때", tag: "now",
    first: { note: "김하늘 님 일 9가지 중 6가지를 대신할 수 있어요.", action: "쉬는 날 맡기기", blocks: [
      { kind: "picks", title: "언제", options: ["하루", "휴가 기간", "그만둔 뒤 계속"], on: 0 },
      { kind: "split", left: { title: "AI가 대신", items: ["문의 답장", "주문 정리", "재고 세기 알림", "예약 확인 문자"] }, right: { title: "사람이 해야", items: ["포장 · 배송", "매장 응대", "현금 정산"] } },
      { kind: "list", rows: [{ label: "사람이 해야 하는 일", value: "누가 할지 사장님께 물어봐요" }] },
    ] },
  },
  {
    id: "board", category: "staff", name: "오늘 맡기기 판", line: "오늘 할 일을 사람과 AI로 나눠 한눈에 봐요.", when: "아침마다 누가 무엇을 할지 정할 때", tag: "now",
    first: { note: "줄을 누르면 반대쪽으로 옮겨져요.", action: "이대로 시작", blocks: [
      { kind: "split", move: true, left: { title: "사람", items: ["진열 바꾸기", "거래처 전화", "택배 포장"] }, right: { title: "AI", items: ["어제 매출 정리", "문의 답장 초안", "세금계산서 확인", "재고 부족 알림"] } },
      { kind: "list", rows: [{ label: "AI가 한 일", value: "저녁에 한 번에 보여 드려요" }] },
    ] },
  },
  {
    id: "closing", category: "staff", name: "마감 확인", line: "직원이 마감 사진을 올리면 AI가 빠진 것을 찾아요.", when: "사장님이 없는 날 마감이 걱정될 때", tag: "now",
    first: { note: "빠진 것이 있을 때만 사장님께 알려요.", action: "마감 목록 정하기", blocks: [
      { kind: "toggles", title: "마감 때 볼 것", rows: [{ label: "계산대 정산 사진", on: true }, { label: "냉장고 온도", on: true }, { label: "가스 · 전기", on: true }, { label: "쓰레기 내놓기", on: false }] },
      { kind: "picks", title: "언제 알릴까요", options: ["빠졌을 때만", "매일 한 줄"], on: 0 },
    ] },
  },
  {
    id: "access", category: "staff", name: "볼 수 있는 것", line: "직원마다 매출 · 손님 대화 · 금고를 어디까지 볼지 정해요.", when: "직원에게 일을 맡기되 다 보여 주기는 어려울 때", tag: "law", need: "개인정보",
    first: { note: "끈 것은 직원 화면에 아예 보이지 않아요.", action: "이렇게 정하기", blocks: [
      { kind: "picks", title: "누구", options: ["김하늘", "박서준"], on: 0 },
      { kind: "toggles", rows: [{ label: "손님 대화", on: true }, { label: "주문 · 재고", on: true }, { label: "매출 숫자", on: false }, { label: "금고(로그인 정보)", on: false }, { label: "결제 · 환불", on: false }] },
    ] },
  },
  {
    id: "hiring", category: "staff", name: "구인 글 올리기", line: "시간 · 시급 · 하는 일을 말하면 구인 글을 써서 올려요.", when: "알바를 급하게 구해야 할 때", tag: "now",
    first: { note: "올리기 전에 글과 시급을 보여 드려요. 시급이 최저임금보다 낮으면 먼저 알려 드려요.", action: "구인 글 쓰기", blocks: [
      { kind: "list", title: "구인 내용(예시)", rows: [{ label: "요일 · 시간", value: "토 · 일 11시 – 17시" }, { label: "시급", value: "11,000원" }, { label: "하는 일", value: "계산 · 포장" }] },
      { kind: "toggles", title: "올릴 곳", rows: [{ label: "알바몬", on: true }, { label: "알바천국", on: true }, { label: "당근 알바", on: false }] },
    ] },
  },
  {
    id: "applicants", category: "staff", name: "지원자 정리", line: "지원서를 모아 되는 요일 · 경력으로 표를 만들어요.", when: "지원자가 많아 견주기 어려울 때", tag: "law", need: "개인정보",
    first: { note: "채용이 끝나면 지원자 정보를 지우도록 날짜를 걸어 둬요.", action: "지원서 모으기", blocks: [
      { kind: "list", title: "지원자(예시)", rows: [{ label: "지원자 A", value: "주말 가능 · 카페 1년" }, { label: "지원자 B", value: "평일 저녁 · 처음" }] },
      { kind: "picks", title: "면접 시간 제안", options: ["화 15시", "수 15시", "목 15시"], on: 1 },
    ] },
  },
  // ── 교육 · 인수인계 ──
  {
    id: "tell", category: "train", name: "말로 일 설명서", line: "직원이 자기 일을 말하면 AI가 설명서로 정리해요.", when: "일하는 법이 직원 머릿속에만 있을 때", tag: "connect", need: "문자",
    first: { note: "직원에게 링크 한 줄을 보내요. 직원은 가입 없이 말로 답해요.", action: "링크 만들기", blocks: [
      { kind: "picks", title: "누구에게", options: ["김하늘", "박서준", "새 직원"], on: 0 },
      { kind: "message", title: "보낼 문자", text: "하늘 님, 하시는 일을 5분만 말로 알려 주세요. 링크를 누르면 바로 시작해요." },
      { kind: "steps", title: "AI가 물어보는 것", steps: ["출근하면 맨 먼저 무엇을 하세요?", "가장 자주 받는 손님 질문은요?", "사장님께 꼭 물어보는 일은요?"] },
    ] },
  },
  {
    id: "watch", category: "train", name: "한 번 보고 따라 하기", line: "화면에서 하는 일을 한 번 보여 주면 다음부터 AI가 해요.", when: "매일 같은 순서로 누르는 일이 있을 때", tag: "now",
    first: { note: "직원이 한 번 하는 동안 AI가 순서를 적어요. 다음부터는 승인만 하면 돼요.", action: "보여 주기 시작", blocks: [
      { kind: "picks", title: "배울 일", options: ["주문 엑셀 내려받기", "택배 송장 입력", "리뷰 답글"], on: 0 },
      { kind: "steps", title: "적어 둔 순서(예시)", steps: ["쇼핑몰 관리 화면 열기", "주문 관리 → 오늘 날짜 고르기", "엑셀 내려받기 누르기", "보관함에 저장"] },
      { kind: "list", rows: [{ label: "돈이 나가거나 손님에게 보내는 단계", value: "늘 승인받기" }] },
    ] },
  },
  {
    id: "firstweek", category: "train", name: "첫 주 안내", line: "새 직원이 첫 주에 배울 것을 하루씩 알려 줘요.", when: "새 직원 교육에 사장님 시간이 많이 들 때", tag: "connect", need: "문자",
    first: { note: "아침마다 그날 배울 것을 보내고, 직원이 물으면 AI가 답해요.", action: "첫 주 안내 만들기", blocks: [
      { kind: "steps", title: "하루씩(예시)", steps: ["1일 · 문 열기와 계산대", "2일 · 주문 받기와 포장", "3일 · 자주 받는 질문", "4일 · 환불 · 교환", "5일 · 문 닫기와 정산"] },
      { kind: "list", rows: [{ label: "직원이 모르는 것", value: "사장님께 모아서 보여 드려요" }] },
    ] },
  },
  {
    id: "handover", category: "train", name: "교대 메모", line: "앞 근무자가 남긴 일을 다음 근무자에게 이어 줘요.", when: "교대 때 전할 말이 자주 빠질 때", tag: "connect", need: "직원 초대",
    first: { note: "직원이 말로 남기면 AI가 정리해서 다음 사람이 출근할 때 보여 줘요.", action: "교대 메모 켜기", blocks: [
      { kind: "list", title: "오전 → 오후(예시)", rows: [{ label: "원두 주문", value: "넣어 둠" }, { label: "단체 주문 3시 픽업", value: "포장 끝" }, { label: "에어컨 소리", value: "수리 연락 필요" }] },
      { kind: "picks", title: "누구에게", options: ["박서준", "오후 근무자 모두"], on: 0 },
    ] },
  },
  {
    id: "askme", category: "train", name: "직원 질문 답하기", line: "'이건 어떻게 해요?' 하고 물으면 가게 설명서로 답해요.", when: "같은 질문에 사장님이 계속 답할 때", tag: "connect", need: "직원 초대",
    first: { note: "설명서에 없는 질문은 사장님께 모아서 보여 드려요.", action: "설명서 연결", blocks: [
      { kind: "list", title: "자주 받은 질문(예시)", rows: [{ label: "포인트 적립은 어떻게 해요?", value: "설명서 3쪽" }, { label: "카드 취소는요?", value: "설명서 5쪽" }] },
      { kind: "toggles", title: "AI가 답할 것", rows: [{ label: "설명서에 있는 것", on: true }, { label: "돈 · 환불 질문", on: false }] },
    ] },
  },
  {
    id: "hygiene", category: "train", name: "위생 점검표", line: "날마다 볼 위생 · 안전 항목을 점검표로 만들어 챙겨요.", when: "위생 점검을 앞두고 걱정될 때", tag: "law", need: "위생 기준",
    first: { note: "업종에 맞는 항목은 법과 관청 안내를 먼저 확인한 뒤에 넣어요.", action: "점검표 만들기", blocks: [
      { kind: "toggles", title: "매일 볼 것(예시)", rows: [{ label: "손 씻기 · 장갑", on: true }, { label: "조리 도구 소독", on: true }, { label: "소비기한 표시", on: true }, { label: "소화기 자리", on: false }] },
      { kind: "picks", title: "누가 체크", options: ["김하늘", "박서준", "돌아가며"], on: 2 },
    ] },
  },
  // ── 서류 · 세무 ──
  {
    id: "paper", category: "docs", name: "직원 서류 준비", line: "근로계약서 · 급여 · 4대 보험 서류를 준비해 둬요.", when: "직원을 새로 뽑거나 월급날이 다가올 때", tag: "law", need: "근로",
    first: { note: "AI는 서류를 준비해요. 서명과 4대 보험 신고 제출은 사장님이 직접 눌러요.", action: "서류 준비 시작", blocks: [
      { kind: "picks", title: "어떤 직원", options: ["정규직", "시간제", "단기"], on: 1 },
      { kind: "list", title: "준비할 서류", rows: [{ label: "근로계약서", value: "초안" }, { label: "급여 명세서", value: "매달" }, { label: "4대 보험 취득 신고", value: "제출은 직접" }, { label: "주휴수당 계산", value: "주마다" }] },
    ] },
  },
  {
    id: "vatprep", category: "docs", name: "부가세 자료 모으기", line: "홈택스의 카드 · 현금영수증 매입 내역을 미리 모아 둬요.", when: "신고 때마다 자료를 급하게 찾을 때", tag: "now",
    first: { note: "홈택스 로그인은 대화 안 로그인 카드에서 직접 해요. 신고서는 쓰지 않고 내역만 모아요.", action: "내역 모으기", blocks: [
      { kind: "list", title: "7 – 12월(예시)", rows: [{ label: "카드 매입", value: "214건" }, { label: "현금영수증 매입", value: "37건" }, { label: "받은 세금계산서", value: "12건" }] },
      { kind: "picks", title: "모으는 때", options: ["매달 초", "신고 한 달 전"], on: 0 },
    ] },
  },
  {
    id: "taxbill", category: "docs", name: "세금계산서 준비", line: "거래처별로 발행할 내용을 채워 두고 빠진 것을 찾아요.", when: "월말에 세금계산서가 몰릴 때", tag: "connect", need: "간편인증",
    first: { note: "홈택스 발행 화면까지 채워 둬요. 정부 사이트라 발행은 사장님이 직접 눌러요.", action: "발행 내용 채우기", blocks: [
      { kind: "list", title: "이번 달(예시)", rows: [{ label: "한빛카페", value: "32만 원" }, { label: "동네식당", value: "18만 원 · 메일 주소 없음" }] },
      { kind: "steps", title: "순서", steps: ["거래처 · 금액 확인", "홈택스 발행 화면 채우기", "사장님이 홈택스에서 발행"] },
    ] },
  },
  {
    id: "deadlines", category: "docs", name: "신고 기한 달력", line: "원천세 · 부가세 · 4대 보험료 기한을 미리 알려 줘요.", when: "기한을 놓쳐 가산세가 걱정될 때", tag: "now",
    first: { note: "기한 일주일 전과 하루 전에 알려요. 업종 · 직원 수에 따라 다를 수 있어 처음에 한 번 확인해요.", action: "달력 만들기", blocks: [
      { kind: "list", title: "다가오는 기한(예시)", rows: [{ label: "원천세 신고 · 납부", value: "매달 10일" }, { label: "4대 보험료 납부", value: "매달 10일" }, { label: "부가세 확정 신고", value: "1월 25일" }] },
      { kind: "picks", title: "언제 알릴까요", options: ["일주일 전", "하루 전", "둘 다"], on: 2 },
    ] },
  },
  {
    id: "contract", category: "docs", name: "계약서 읽기", line: "임대 · 거래 계약서를 올리면 꼭 볼 곳을 짚어 줘요.", when: "계약서에 서명하기 전에", tag: "law", need: "계약",
    first: { note: "AI는 읽고 짚기만 해요. 판단이 어려운 곳은 전문가에게 물어보시라고 표시해요.", action: "계약서 올리기", blocks: [
      { kind: "picks", title: "어떤 계약", options: ["가게 임대", "거래처"], on: 0 },
      { kind: "list", title: "짚은 곳(예시)", rows: [{ label: "계약 기간", value: "2년 · 자동 연장" }, { label: "원상복구", value: "시설 전부 · 확인 필요" }, { label: "중도 해지", value: "3개월 전 알림" }] },
    ] },
  },
  // ── 바깥 사람 ──
  {
    id: "outside", category: "partners", name: "밖의 사람과 주고받기", line: "세무사 · 노무사 · 배달 기사와 오가는 일을 AI가 챙겨요.", when: "직원은 아니지만 일을 맡긴 사람이 있을 때", tag: "connect", need: "문자 · 메일",
    first: { note: "보낼 자료를 모아 두고, 보내기 전에 사장님께 보여 드려요.", action: "주고받을 일 정하기", blocks: [
      { kind: "list", title: "누구와 무엇을", rows: [{ label: "세무사", value: "매달 매출 · 영수증" }, { label: "노무사", value: "근무 시간 기록" }, { label: "배달 기사", value: "오늘 보낼 주소" }, { label: "주말 알바", value: "근무 날짜 확인" }] },
      { kind: "message", title: "보낼 글(예시)", text: "세무사님, 11월 매출과 영수증 42장을 보내 드려요. 빠진 것이 있으면 알려 주세요." },
    ] },
  },
  {
    id: "quotes", category: "partners", name: "견적 받아 견주기", line: "거래처 견적서를 올리면 값과 조건을 표로 견줘요.", when: "거래처를 바꿀지 고민될 때", tag: "now",
    first: { note: "단가만이 아니라 배송비 · 최소 주문까지 같이 봐요.", action: "견적 올리기", blocks: [
      { kind: "list", title: "원두 1kg(예시)", rows: [{ label: "가 상사", value: "2만 3천 원 · 배송비 없음" }, { label: "나 로스터리", value: "2만 1천 원 · 배송비 3천 원" }] },
      { kind: "picks", title: "무엇을 먼저", options: ["싼 값", "빠른 배송", "최소 주문"], on: 0 },
    ] },
  },
  {
    id: "supplier", category: "partners", name: "거래처 문의 글", line: "물을 것을 말하면 거래처에 보낼 문의 메일을 써요.", when: "견적 · 납품 날짜를 물어야 할 때", tag: "connect", need: "메일",
    first: { note: "메일을 연결하기 전에는 글만 써 둬요. 연결 뒤에는 승인하면 보내요.", action: "문의 글 쓰기", blocks: [
      { kind: "picks", title: "무엇을", options: ["견적", "납품 날짜", "샘플"], on: 0 },
      { kind: "message", title: "보낼 글(예시)", text: "안녕하세요, 원두 1kg을 매달 20봉씩 받으려고 해요. 단가와 배송 날짜를 알려 주실 수 있을까요?" },
    ] },
  },
  {
    id: "repair", category: "partners", name: "수리 기사 부르기", line: "고장이 나면 가까운 업체를 찾아 방문 날짜를 잡아요.", when: "냉장고 · 에어컨이 갑자기 멈췄을 때", tag: "connect", need: "전화 · 예약",
    first: { note: "전화와 예약 연결은 아직 열리지 않았어요. 지금은 업체와 연락처만 찾아 모아요.", action: "업체 찾기", blocks: [
      { kind: "list", title: "찾은 업체(예시)", rows: [{ label: "동네 냉동 수리", value: "2km · 리뷰 4.6" }, { label: "제조사 서비스센터", value: "방문 접수" }] },
      { kind: "picks", title: "언제 오면 좋을까요", options: ["오늘", "내일 오전", "가게 쉬는 날"], on: 1 },
    ] },
  },
];

/** 꼬리표로 고르기 — null 이면 전체 */
export const ideasByTag = (tag: IdeaTagId | null, ideas: PeopleIdea[] = PEOPLE_IDEAS) => (tag ? ideas.filter((idea) => idea.tag === tag) : ideas);
/** 갈래 + 꼬리표로 고르기 — 둘 다 null 이면 전체. 머리 숫자는 이 결과의 길이 */
export type IdeaFilter = { category: IdeaCategoryId | null; tag: IdeaTagId | null };
export const ideasBy = (filter: IdeaFilter, ideas: PeopleIdea[] = PEOPLE_IDEAS) => ideasByTag(filter.tag, ideas).filter((idea) => !filter.category || idea.category === filter.category);
/** 갈래별 묶음(표 순서) — 빈 묶음은 뺀다 */
export const ideaGroups = (filter: IdeaFilter, ideas: PeopleIdea[] = PEOPLE_IDEAS) =>
  IDEA_CATEGORIES.map((category) => ({ category, ideas: ideasBy(filter, ideas).filter((idea) => idea.category === category.id) })).filter((group) => group.ideas.length > 0);
/** 묶음에서 보이는 카드 — 펼쳤으면 모두, 아니면 앞의 IDEAS_PER_GROUP 장 */
export const groupShown = (ideas: PeopleIdea[], open: boolean) => (open ? ideas : ideas.slice(0, IDEAS_PER_GROUP));
export const ideaTag = (id: IdeaTagId) => IDEA_TAGS.find((tag) => tag.id === id)!;
/** 카드 꼬리표 글 — "연결이 필요함 · 문자" */
export const ideaTagLine = (idea: PeopleIdea) => (idea.need ? `${ideaTag(idea.tag).label} · ${idea.need}` : ideaTag(idea.tag).label);
/** 맡기기 판 — 한 줄을 반대쪽으로 옮긴 새 판(없는 줄이면 그대로) */
export function moveSplitItem(sides: { left: string[]; right: string[] }, item: string) {
  if (sides.left.includes(item)) return { left: sides.left.filter((value) => value !== item), right: [...sides.right, item] };
  if (sides.right.includes(item)) return { left: [...sides.left, item], right: sides.right.filter((value) => value !== item) };
  return sides;
}
