/*
 * 사람 탭 · 직원 연결 아이디어 — 목록은 이 파일 한 곳(2026-12-06 사장님: "아이디어로 여러 개 일단 추가해 놔. 내가 뺄 건 빼면 되니까").
 *   · 2026-12-08 사장님: "운영자계정으로 그냥 할 수 있을 법한 거 카테고리별로 다 만들어서 직접 추가해" — 작은 가게 직원 일을 갈래(IDEA_CATEGORIES) 열 가지로 나눠
 *     갈래마다 3장 이상, 모두 45장. 지금 엔진(문서 · 첨부 읽기 · 브라우저로 사이트 일 · 대화 안 로그인 카드 · 보내기 · 결제 전 승인)으로 되는 것은 '바로',
 *     문자 · 메일 · 전화 · 예약 · 직원 초대처럼 아직 열리지 않은 길이 필요하면 '연결 필요'(needs — IDEA_NEEDS 표), 법을 먼저 봐야 하면 '법 확인'(need · checks).
 *   · 2026-12-08 사장님: "눌러서 보이는 화면들도 제대로 만들어. 운영에 바로 도입할 수 있게" — 첫 화면의 큰 단추가 실제로 일을 시작한다:
 *     대화(/plan/talk?idea=<번호>&pick=<고른 값의 순번>)로 넘어가 say + 고른 값 줄을 손님 말로 보낸다(lib/people/idea-start.ts). 문장은 이 표에서만 만든다 —
 *     주소에는 번호 · 순번만(남이 만든 링크로 손님 계정이 아무 말이나 보내지 못하게). 연결 필요는 '지금 되는 데까지'만, 법 확인은 '확인할 것 정리'로 시작한다.
 *   · 빼기: 아래 PEOPLE_IDEAS 에서 그 아이디어 한 덩어리({ id: … })를 지우면 카드 · 첫 화면 · 대화 문장이 같이 사라진다. 다른 파일은 고치지 않는다.
 *   · 첫 화면의 보기 값(가게 이름 · 건수 · 금액 · 사람)은 내 가게 자료가 아니라 보기다 — 그런 조각은 sample 로 표시하고 화면이 '예시' 꼬리를 단다. 대화에는 보내지 않는다.
 *     대화로 가는 것은 고르는 조각(picks · toggles · 옮기는 판)의 값뿐 — 그래서 고르는 조각에는 보기 사람 이름을 넣지 않는다(시험이 본다).
 *   · 스위치 PEOPLE_IDEAS_ENABLED=1 이면 로그인한 모든 계정에게 보인다(peopleIdeasFor — 2026-12-08 출시 전 방침: 운영자 전용 기능은 로그인한 계정 모두에게).
 *     꺼져 있으면 화면이 한 글자도 달라지지 않는다. 화면 파일은 서버 · AI · 발송을 직접 부르지 않는다(일은 대화로만 넘긴다 — 시험 scripts/people-ideas.test.ts).
 *   · 화면 글은 모두 여기 둔다(화면 파일 app/plan/people/PeopleIdeas.tsx 에는 한국어를 적지 않는다).
 */
export const PEOPLE_IDEAS_ENV = "PEOPLE_IDEAS_ENABLED";
export const peopleIdeasEnabled = (env: Record<string, string | undefined> = process.env) => env[PEOPLE_IDEAS_ENV] === "1";
/** 보여도 되는가 — 스위치가 켜져 있고 로그인해 문을 지난 계정이면(운영자든 아니든). signedIn 은 문(talkPageGate)이 통과시켰다는 값 */
export const peopleIdeasFor = (signedIn: boolean, env: Record<string, string | undefined> = process.env) => peopleIdeasEnabled(env) && signedIn === true;

/** 꼬리표 — 고를 때 보는 것: 바로 맡길 수 있나 · 바깥 연결이 필요한가 · 법을 먼저 확인해야 하나 */
export const IDEA_TAGS = [
  { id: "now", short: "바로", label: "지금 바로 맡길 수 있음" },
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
/** [더 보기] 로 숨길 가장 적은 장 수 — 이보다 적게 숨게 되면(1 · 2장) 처음부터 모두 보인다('더 보기 1' 은 어색하다 · 2026-12-08) */
export const IDEAS_MIN_HIDDEN = 3;

/**
 * 연결 필요 카드가 기다리는 길 — open: 지금 대화에서 되는가(홈택스 간편인증은 대화 안 카드에서 한다).
 * 닫힌 길이 하나라도 있으면 대화 문장 끝에 '아직 안 되는 것 — 지금 되는 데까지만' 줄이 붙는다(전화 · 문자 발송을 약속하지 않는다).
 * 길이 열리면 여기 open 하나만 true 로 바꾼다.
 */
export const IDEA_NEEDS = {
  sms: { label: "문자", what: "문자 보내기", open: false },
  mail: { label: "메일", what: "메일 보내기", open: false },
  phone: { label: "전화", what: "전화 걸고 받기", open: false },
  booking: { label: "예약", what: "예약 잡기", open: false },
  invite: { label: "직원 초대", what: "직원 초대", open: false },
  cert: { label: "간편인증", what: "홈택스 간편인증", open: true },
} as const;
export type IdeaNeedId = keyof typeof IDEA_NEEDS;

/** 첫 화면 아래 둘째 단추 — 이 앱에 이미 있는 화면으로 간다(주소는 lib/people/idea-start.ts 가 만든다). learn 은 업무 가르치기가 켜져 있을 때만 */
export const IDEA_GO = {
  instagram: { label: "인스타그램 연결", app: "instagram" },
  naver: { label: "네이버 연결", app: "naver" },
  learn: { label: "업무 가르치기 열기" },
} as const;
export type IdeaGoId = keyof typeof IDEA_GO;

/** 첫 화면을 이루는 조각 — 화면은 이 여섯 가지만 그린다. sample = 내 가게 자료가 아닌 보기('예시' 꼬리) · say = 대화 문장에서 이 값의 이름(없으면 title) */
export type IdeaBlock =
  | { kind: "list"; title?: string; sample?: true; rows: { label: string; value?: string }[] }
  | { kind: "steps"; title?: string; sample?: true; steps: string[] }
  | { kind: "split"; left: { title: string; items: string[] }; right: { title: string; items: string[] }; /** 줄을 누르면 반대쪽으로 옮긴다 — 옮기는 판만 대화로 간다 */ move?: boolean; say?: { left: string; right: string } }
  | { kind: "picks"; title: string; options: string[]; on: number; say?: string }
  | { kind: "toggles"; title?: string; rows: { label: string; on: boolean }[]; say?: string }
  | { kind: "message"; title?: string; sample?: true; text: string };

export type PeopleIdea = {
  id: string;
  /** 갈래 */ category: IdeaCategoryId;
  /** 카드 이름 */ name: string;
  /** 한 줄 설명 */ line: string;
  /** 어떤 때 쓰는지 */ when: string;
  tag: IdeaTagId;
  /** 법 확인 — 무엇을 확인해야 하는지(꼬리표 옆) */ need?: string;
  /** 법 확인 — 먼저 확인할 것(단정하지 않는 '확인할 것' — 조문을 지어내지 않는다) */ checks?: string[];
  /** 연결 필요 — 기다리는 길(IDEA_NEEDS) */ needs?: IdeaNeedId[];
  /** 둘째 단추(IDEA_GO) */ go?: IdeaGoId;
  /** 대화에 보내는 첫 말 — 그 일에 맞게(고른 값 줄은 뒤에 붙는다) */ say: string;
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
  close: "닫기",
  on: "켬",
  off: "끔",
  sample: "예시",
  needsTitle: "필요한 연결",
  needClosed: "준비 중이에요",
  needOpen: "대화 안 카드에서 해요",
  needNote: "준비 중인 것은 빼고, 지금 되는 데까지 대화에서 시작해요.",
  checksTitle: "먼저 확인할 것",
  lawAction: "확인할 것 정리하기",
  // 대화 문장에 붙는 줄
  sayNone: "아직 안 정함",
  sayClosed: "아직 안 되는 것",
  sayClosedTail: "지금 되는 데까지만 해 줘",
  sayChecks: "확인할 것",
  sayLawEnd: "이 일을 하기 전에 확인할 것을 정리해 줘.",
} as const;

const TONE = ["친근하게", "정중하게", "짧고 담백하게"];

export const PEOPLE_IDEAS: PeopleIdea[] = [
  // ── 손님 응대 ──
  {
    id: "inquiry", category: "guest", name: "문의 답장 초안", line: "손님 문의에 가게 말투로 답장 초안을 써 둬요.", when: "문의가 몰려 답장이 늦어질 때", tag: "now",
    say: "손님 문의에 답장 초안을 써 줘. 내가 쓰는 곳(스마트스토어 · 카카오 채널 등)의 새 문의를 읽고 가게 말투로 쓰고, 보내기 전에는 꼭 나한테 보여 줘.",
    first: { note: "새 문의를 읽고 초안을 써요. 보내기 전에 늘 승인을 받아요.", action: "초안 맡기기", blocks: [
      { kind: "list", title: "새 문의", sample: true, rows: [{ label: "배송 언제 와요?", value: "3건" }, { label: "사이즈 교환 되나요?", value: "1건" }, { label: "영업시간 바뀌었나요?", value: "1건" }] },
      { kind: "message", title: "답장 초안", sample: true, text: "안녕하세요, 어제 주문하신 상품은 오늘 출고돼 내일 도착할 예정이에요. 기다려 주셔서 고맙습니다." },
      { kind: "picks", title: "말투", options: TONE, on: 0 },
    ] },
  },
  {
    id: "review", category: "guest", name: "리뷰 답글 맡기기", line: "새 리뷰마다 답글 초안을 쓰고 확인 뒤에 올려요.", when: "리뷰 답글이 며칠씩 밀릴 때", tag: "now",
    say: "새 리뷰에 답글을 맡길게. 리뷰를 읽고 가게 말투로 답글 초안을 쓰고, 올리기 전에는 꼭 나한테 보여 줘.",
    first: { note: "올리기 전에 늘 보여 드려요. 별점이 낮은 리뷰는 고른 대로 해요.", action: "답글 맡기기", blocks: [
      { kind: "toggles", title: "어디 리뷰", say: "답글 달 곳", rows: [{ label: "네이버 플레이스", on: true }, { label: "배달의민족", on: true }, { label: "스마트스토어", on: false }] },
      { kind: "picks", title: "말투", options: TONE, on: 0 },
      { kind: "picks", title: "별 1 – 3개 리뷰", say: "별 1–3개 리뷰", options: ["나에게 먼저 알리기", "초안까지 쓰기"], on: 0 },
    ] },
  },
  {
    id: "angry", category: "guest", name: "화난 문의 넘기기", line: "화가 난 문의는 AI가 답하지 않고 사장님께 넘겨요.", when: "불만 손님에게 엉뚱한 답이 갈까 걱정될 때", tag: "now",
    say: "손님 문의에 답장 초안을 쓸 때, 화가 난 문의는 AI가 답하지 말고 나한테 먼저 알려 줘.",
    first: { note: "이런 말이 보이면 AI는 초안을 멈추고 사장님께 먼저 알려요.", action: "기준 정하기", blocks: [
      { kind: "toggles", title: "이런 말이 보이면", say: "멈출 말", rows: [{ label: "환불해 주세요", on: true }, { label: "다시는 안 와요", on: true }, { label: "신고할게요", on: true }, { label: "늦었어요", on: false }] },
      { kind: "picks", title: "그동안 손님에게", options: ["답하지 않기", "확인 중 안내만"], on: 0 },
    ] },
  },
  {
    id: "solo", category: "guest", name: "AI 직원 두기", line: "직원이 없어도 역할별로 AI에게 일을 나눠 맡겨요.", when: "혼자 하는 가게라 연결할 직원이 없을 때", tag: "connect", needs: ["phone"],
    say: "혼자 하는 가게라 직원 대신 AI에게 일을 나눠 맡기고 싶어. 고른 역할마다 지금 맡길 수 있는 일부터 정리해서 시작해 줘.",
    first: { note: "맡길 역할을 고르면 그 일부터 대화에서 시작해요.", action: "역할 맡기기", blocks: [
      { kind: "toggles", title: "맡길 역할", rows: [{ label: "전화 받기", on: false }, { label: "주문 정리", on: true }, { label: "재고 챙기기", on: true }, { label: "리뷰 답글", on: false }] },
      { kind: "list", rows: [{ label: "하루 끝에", value: "한 일을 한 줄씩 알려 드려요" }] },
    ] },
  },
  // ── 주문 · 배송 ──
  {
    id: "orders", category: "order", name: "아침 주문 정리", line: "여러 쇼핑몰의 새 주문을 한 표로 모아요.", when: "주문을 몰마다 따로 확인할 때", tag: "now",
    say: "여러 쇼핑몰에 들어온 새 주문을 매일 한 표로 모아 줘. 처음에는 내가 어떤 쇼핑몰을 쓰는지 물어봐 줘.",
    first: { note: "로그인은 대화 안 로그인 카드에서 한 번 해요. 그다음부터 매일 그 시간에 모아요.", action: "매일 정리하기", blocks: [
      { kind: "list", title: "오늘 아침", sample: true, rows: [{ label: "스마트스토어", value: "14건" }, { label: "11번가", value: "6건" }, { label: "우리 쇼핑몰", value: "3건" }] },
      { kind: "picks", title: "언제", say: "매일 모을 시간", options: ["아침 8시", "아침 9시", "아침 10시"], on: 1 },
    ] },
  },
  {
    id: "invoice", category: "order", name: "송장 번호 넣기", line: "택배 송장 번호를 쇼핑몰 주문에 하나씩 넣어요.", when: "포장은 끝났는데 송장 입력이 밀릴 때", tag: "now",
    say: "택배 송장 번호를 쇼핑몰 주문에 넣어 줘. 택배사 엑셀을 올릴 테니 주문 번호로 맞추고, 이름이나 주소가 다른 줄은 넣지 말고 나한테 물어봐 줘. 발송 처리 전에는 승인받아 줘.",
    first: { note: "택배사 엑셀을 올리면 주문과 맞춰 넣어요. 맞지 않는 줄은 사장님께 물어요.", action: "송장 넣기", blocks: [
      { kind: "list", title: "맞춰 본 결과", sample: true, rows: [{ label: "주문과 맞음", value: "23건" }, { label: "주소가 다름", value: "1건 · 확인 필요" }] },
      { kind: "steps", title: "넣는 순서", steps: ["택배사 엑셀 올리기", "주문 번호로 맞추기", "발송 처리 전에 승인받기"] },
    ] },
  },
  {
    id: "where", category: "order", name: "배송 문의 답하기", line: "'언제 와요?' 문의에 배송 조회를 해서 답을 써요.", when: "배송 문의가 하루 종일 이어질 때", tag: "now",
    say: "'언제 와요?' 같은 배송 문의에 택배 조회를 해서 답장 초안을 써 줘. 보내기 전에는 나한테 보여 줘.",
    first: { note: "택배사 조회 결과를 붙여 답장 초안을 써요. 보내기 전에 승인받아요.", action: "조회해서 답하기", blocks: [
      { kind: "list", title: "조회 결과", sample: true, rows: [{ label: "주문 1042", value: "배송 중 · 내일 도착" }, { label: "주문 1047", value: "집하 전" }] },
      { kind: "message", title: "답장 초안", sample: true, text: "주문하신 상품은 지금 배송 중이고 내일 도착할 예정이에요." },
    ] },
  },
  {
    id: "returns", category: "order", name: "교환 · 반품 정리", line: "교환 · 반품 요청을 모아 사유별로 정리해요.", when: "반품이 쌓여 무엇부터 할지 모를 때", tag: "now",
    say: "교환 · 반품 요청을 모아서 사유별로 정리해 줘. 환불은 내가 승인하기 전에는 진행하지 마.",
    first: { note: "환불은 사장님이 승인해야 진행돼요.", action: "요청 모으기", blocks: [
      { kind: "list", title: "이번 주", sample: true, rows: [{ label: "사이즈 교환", value: "2건" }, { label: "단순 변심 반품", value: "3건" }, { label: "불량", value: "1건 · 사진 있음" }] },
      { kind: "picks", title: "회수 접수", options: ["AI가 대신", "내가 직접"], on: 0 },
    ] },
  },
  // ── 재고 · 발주 ──
  {
    id: "count", category: "stock", name: "재고 세기", line: "재고를 말하거나 사진으로 올리면 표로 만들어요.", when: "재고를 종이에 적다 자주 틀릴 때", tag: "now",
    say: "가게 재고를 표로 관리해 줘. 내가 재고를 말하거나 사진으로 올리면 표에 적고, 모자라는 것만 따로 알려 줘.",
    first: { note: "모자라는 것만 골라 알려 드려요.", action: "재고 맡기기", blocks: [
      { kind: "list", title: "이번 주", sample: true, rows: [{ label: "원두 1kg", value: "4봉 · 부족" }, { label: "우유 1L", value: "18개" }, { label: "종이컵", value: "3상자" }] },
      { kind: "picks", title: "세는 날", options: ["매일 마감", "월 · 목", "주 1회"], on: 1 },
    ] },
  },
  {
    id: "reorder", category: "stock", name: "발주 장바구니", line: "늘 사던 거래처 사이트에 장바구니까지 담아요.", when: "발주를 깜빡해 재료가 떨어질 때", tag: "now",
    say: "늘 사던 거래처 사이트에서 발주할 것을 장바구니까지 담아 줘. 결제는 내가 직접 할게. 처음에는 어느 사이트에서 무엇을 사는지 물어봐 줘.",
    first: { note: "담는 데까지 AI가 해요. 결제는 직접 눌러 주세요.", action: "장바구니 담기", blocks: [
      { kind: "list", title: "담을 것", sample: true, rows: [{ label: "원두 1kg", value: "5봉" }, { label: "종이컵", value: "2상자" }, { label: "우유 1L", value: "24개" }] },
      { kind: "picks", title: "언제 담을까요", say: "담는 때", options: ["재고가 모자랄 때", "매주 월요일"], on: 0 },
    ] },
  },
  {
    id: "soldout", category: "stock", name: "품절 표시", line: "재료가 떨어지면 배달 앱 · 스토어에 품절을 걸어요.", when: "다 떨어진 메뉴 주문이 계속 들어올 때", tag: "now",
    say: "재료가 떨어진 메뉴에 품절을 걸어 줘. 내가 떨어진 재료를 말하면 그 재료가 들어간 메뉴를 찾아서, 걸기 전에 나한테 확인받아 줘.",
    first: { note: "대화에 '딸기 떨어졌어' 한 줄만 쓰면 돼요. 걸기 전에 승인받아요.", action: "품절 맡기기", blocks: [
      { kind: "toggles", title: "품절 걸 곳", rows: [{ label: "배달의민족", on: true }, { label: "쿠팡이츠", on: true }, { label: "스마트스토어", on: false }] },
      { kind: "list", rows: [{ label: "재료가 다시 들어오면", value: "품절을 풀지 물어봐요" }] },
    ] },
  },
  {
    id: "expiry", category: "stock", name: "유통기한 챙기기", line: "들어온 날을 적어 두고 기한이 가까운 것을 알려요.", when: "기한 지난 재료를 버리는 일이 잦을 때", tag: "now",
    say: "재료 유통기한을 챙겨 줘. 내가 입고 사진이나 목록을 올리면 기한을 표로 적어 두고, 기한이 다가오면 알려 줘.",
    first: { note: "입고 사진에서 날짜를 읽어 적어요. 읽기 어려운 것만 사장님께 물어요.", action: "기한 맡기기", blocks: [
      { kind: "list", title: "이번 주 기한", sample: true, rows: [{ label: "생크림 1L", value: "12월 10일" }, { label: "치즈 슬라이스", value: "12월 12일" }] },
      { kind: "picks", title: "언제 알릴까요", say: "알릴 때", options: ["3일 전", "하루 전"], on: 0 },
    ] },
  },
  // ── 돈 · 정산 ──
  {
    id: "sales", category: "money", name: "하루 매출 정리", line: "카드 · 배달 앱 · 스토어 매출을 하루 한 줄로 모아요.", when: "매출을 여기저기서 따로 볼 때", tag: "now",
    say: "카드 · 배달 앱 · 스마트스토어 매출을 하루 한 줄로 모아 줘. 관리 화면에서 숫자만 읽고 아무것도 바꾸지 마.",
    first: { note: "관리 화면에서 숫자만 읽어 와요. 아무것도 바꾸지 않아요.", action: "매일 정리하기", blocks: [
      { kind: "list", title: "어제", sample: true, rows: [{ label: "카드", value: "41만 2천 원" }, { label: "배달의민족", value: "18만 6천 원" }, { label: "스마트스토어", value: "9만 원" }] },
      { kind: "picks", title: "알릴 시간", options: ["밤 11시", "아침 8시"], on: 1 },
    ] },
  },
  {
    id: "receipts", category: "money", name: "영수증 모으기", line: "영수증 사진을 올리면 날짜 · 금액 표로 모아요.", when: "영수증이 지갑 · 서랍에 흩어질 때", tag: "now",
    say: "영수증을 날짜 · 쓴 곳 · 금액 표로 모아 줘. 사진을 올릴 테니 글씨가 흐린 것만 다시 물어봐 줘.",
    first: { note: "사진만 올리면 돼요. 글씨가 흐린 것만 다시 물어요.", action: "모으기 시작", blocks: [
      { kind: "list", title: "12월", sample: true, rows: [{ label: "식자재 마트", value: "8만 4천 원" }, { label: "철물점", value: "1만 2천 원" }, { label: "퀵 배송", value: "1만 5천 원" }] },
      { kind: "toggles", title: "같이 할 일", rows: [{ label: "매달 세무사 자료로 묶기", on: true }, { label: "쓴 곳별로 나눠 보기", on: false }] },
    ] },
  },
  {
    id: "approve", category: "money", name: "확인 줄", line: "AI가 한 일을 누가 확인할지 금액과 종류로 정해요.", when: "사장님 혼자 다 확인하기 벅찰 때", tag: "connect", needs: ["invite"],
    say: "AI가 한 일을 누가 확인할지 기준표를 만들어 줘. 환불 · 손님 답장 · 발주처럼 일의 종류와 금액으로 나누고 싶어.",
    first: { note: "지금은 사장님이 모두 확인해요. 직원 초대가 열리면 이 표대로 나눠요.", action: "기준표 만들기", blocks: [
      { kind: "list", title: "누가 확인하나", sample: true, rows: [{ label: "작은 금액 환불", value: "김하늘" }, { label: "큰 금액 환불", value: "사장님" }, { label: "손님 답장", value: "박서준" }, { label: "발주 · 결제", value: "사장님" }] },
      { kind: "picks", title: "작은 금액의 기준", say: "작은 금액 기준", options: ["3만 원까지", "5만 원까지", "10만 원까지"], on: 1 },
    ] },
  },
  {
    id: "dues", category: "money", name: "받을 돈 챙기기", line: "외상 · 납품 대금처럼 받을 돈을 모아 날짜를 챙겨요.", when: "받을 돈을 자꾸 잊어버릴 때", tag: "connect", needs: ["sms"],
    say: "외상 · 납품 대금처럼 받을 돈을 목록으로 정리하고 기한을 챙겨 줘. 받을 곳마다 보낼 확인 글도 써 줘.",
    first: { note: "받을 돈 목록과 보낼 글을 만들어 둬요. 기한이 되면 알려 드려요.", action: "목록 만들기", blocks: [
      { kind: "list", title: "받을 돈", sample: true, rows: [{ label: "한빛카페 납품", value: "32만 원 · 3일 지남" }, { label: "단체 주문", value: "15만 원 · 12월 15일" }] },
      { kind: "message", title: "보낼 글", sample: true, text: "안녕하세요, 11월 납품 대금 32만 원 확인 부탁드려요. 이미 보내셨다면 알려 주세요." },
      { kind: "picks", title: "언제 알릴까요", say: "알릴 때", options: ["기한 하루 전", "기한이 지난 날"], on: 0 },
    ] },
  },
  // ── 홍보 ──
  {
    id: "insta", category: "promo", name: "오늘 인스타 글", line: "가게 사진으로 글과 해시태그를 써 두고 올려요.", when: "올릴 틈이 없어 계정이 멈춰 있을 때", tag: "now", go: "instagram",
    say: "내가 올리는 가게 사진으로 인스타 글과 해시태그를 써 줘. 올리기 전에는 꼭 나한테 보여 줘.",
    first: { note: "사진을 올리면 글을 써요. 올리기 전에 늘 보여 드려요.", action: "글 맡기기", blocks: [
      { kind: "message", title: "글 초안", sample: true, text: "오늘 들어온 딸기로 생크림 케이크를 만들었어요. 오후 3시부터 나와요. #딸기케이크 #동네빵집" },
      { kind: "picks", title: "말투", options: TONE, on: 0 },
      { kind: "picks", title: "해시태그", options: ["3개", "5개", "넣지 않기"], on: 0 },
    ] },
  },
  {
    id: "event", category: "promo", name: "행사 공지 맞추기", line: "할인 행사를 여러 곳에 같은 내용으로 걸어요.", when: "행사마다 공지를 곳곳에 고칠 때", tag: "now",
    say: "할인 행사 공지를 여러 곳에 같은 내용으로 걸어 줘. 곳마다 맞는 길이로 고쳐 쓰고, 걸기 전에 보여 줘. 행사 기간과 혜택은 처음에 물어봐 줘.",
    first: { note: "한 번 말하면 곳마다 맞는 길이로 고쳐 써요. 걸기 전에 보여 드려요.", action: "공지 맞추기", blocks: [
      { kind: "list", title: "행사", sample: true, rows: [{ label: "기간", value: "12월 20일 – 25일" }, { label: "혜택", value: "케이크 10% 할인" }] },
      { kind: "toggles", title: "걸 곳", rows: [{ label: "스마트스토어", on: true }, { label: "네이버 플레이스", on: true }, { label: "인스타", on: true }, { label: "당근 비즈프로필", on: false }] },
    ] },
  },
  {
    id: "mapinfo", category: "promo", name: "가게 정보 고치기", line: "영업시간 · 휴무가 바뀌면 지도 정보를 한 번에 고쳐요.", when: "지도에 옛 영업시간이 남아 있을 때", tag: "now", go: "naver",
    say: "영업시간이나 휴무가 바뀌었어. 지도에 올라간 가게 정보를 한 번에 고쳐 줘. 바뀐 값은 처음에 물어보고, 고치기 전에 보여 줘.",
    first: { note: "로그인과 사업자 확인은 직접 해 주세요. 고치기 전에 바뀐 값을 보여 드려요.", action: "바뀐 것 고치기", blocks: [
      { kind: "list", title: "바뀔 값", sample: true, rows: [{ label: "영업시간", value: "11시 – 20시" }, { label: "휴무", value: "매주 월요일" }] },
      { kind: "toggles", title: "고칠 곳", rows: [{ label: "네이버 지도", on: true }, { label: "카카오맵", on: true }] },
    ] },
  },
  {
    id: "regulars", category: "promo", name: "단골 소식 보내기", line: "새 메뉴 · 행사 소식을 단골 손님에게 보내요.", when: "단골에게 소식을 알릴 길이 없을 때", tag: "law", need: "광고 수신 동의",
    checks: ["받는 데 동의한 손님인지(동의 기록)", "글 앞의 '(광고)' 표시와 가게 이름", "무료로 수신을 거부하는 방법", "밤늦은 시간에 보내도 되는지"],
    say: "새 메뉴 · 행사 소식을 단골 손님에게 광고 문자로 보내고 싶어.",
    first: { note: "광고 문자는 받는 데 동의한 손님에게만 보내야 해요. 먼저 확인할 것을 정리해요.", action: "보낼 글 쓰기", blocks: [
      { kind: "list", title: "받을 사람", sample: true, rows: [{ label: "수신 동의한 단골", value: "86명" }, { label: "동의하지 않은 손님", value: "보내지 않음" }] },
      { kind: "message", title: "보낼 글", sample: true, text: "(광고) 동네빵집이에요. 12월 20일부터 케이크를 10% 할인해요. 무료 수신 거부: 답장으로 '거부'" },
    ] },
  },
  // ── 예약 · 일정 ──
  {
    id: "bookings", category: "booking", name: "오늘 예약 나누기", line: "오늘 예약을 모아 담당 직원별로 나눠 보여 줘요.", when: "예약이 여러 곳에서 들어올 때", tag: "now",
    say: "오늘 예약을 한곳에 모아서 담당 직원별로 나눠 보여 줘. 네이버 예약을 읽고, 전화로 받은 예약은 내가 적어 줄게.",
    first: { note: "네이버 예약과 전화 예약 메모를 한 줄로 모아요.", action: "오늘 예약 보기", blocks: [
      { kind: "list", title: "오늘", sample: true, rows: [{ label: "11:00 커트", value: "김하늘" }, { label: "13:30 펌", value: "박서준" }, { label: "16:00 염색", value: "김하늘" }] },
      { kind: "picks", title: "보는 때", say: "알릴 때", options: ["아침 9시", "예약 1시간 전"], on: 0 },
    ] },
  },
  {
    id: "remind", category: "booking", name: "예약 전날 알림", line: "예약 전날 손님에게 보낼 확인 글을 정해 둬요.", when: "노쇼로 자리가 비는 날이 잦을 때", tag: "connect", needs: ["sms"],
    say: "예약 전날 손님에게 보낼 확인 문자 글을 정해 줘. 내일 예약 손님 목록도 같이 정리해 줘.",
    first: { note: "지금은 보낼 글과 받을 손님 목록을 정해 둬요.", action: "알림 글 정하기", blocks: [
      { kind: "message", title: "보낼 글", sample: true, text: "내일 오후 1시 30분 예약 확인드려요. 못 오시면 이 문자에 답해 주세요." },
      { kind: "picks", title: "언제 보낼까요", say: "보낼 때", options: ["전날 저녁 6시", "당일 아침 9시"], on: 0 },
    ] },
  },
  {
    id: "dayoff", category: "booking", name: "쉬는 날 한 번에", line: "가게 쉬는 날을 정하면 예약 · 지도 · 공지를 같이 바꿔요.", when: "임시 휴무를 곳곳에 알려야 할 때", tag: "now",
    say: "가게 쉬는 날을 정했어. 예약 · 지도 · 공지를 같이 바꿔 줘. 쉬는 날짜는 처음에 물어보고, 바꾸기 전에 고칠 곳을 모두 보여 줘.",
    first: { note: "바꾸기 전에 고칠 곳을 모두 보여 드려요.", action: "쉬는 날 정하기", blocks: [
      { kind: "list", title: "쉬는 날", sample: true, rows: [{ label: "12월 31일 – 1월 1일", value: "연말 휴무" }] },
      { kind: "toggles", title: "같이 바꿀 곳", rows: [{ label: "예약 받기 막기", on: true }, { label: "지도 영업시간", on: true }, { label: "인스타 공지", on: true }, { label: "직원 근무표", on: false }] },
    ] },
  },
  {
    id: "shift", category: "booking", name: "근무표 빈 시간", line: "근무표를 넣으면 사람이 없는 시간의 문의를 AI가 챙겨요.", when: "쉬는 시간 · 밤 · 휴무일 문의를 놓칠 때", tag: "now",
    say: "근무표에서 사람이 없는 시간에 들어온 문의를 챙겨 줘. 답장은 초안까지만 써 두고, 아침에 한 번에 보여 줘. 근무표는 내가 올릴게.",
    first: { note: "빈 시간에 온 문의는 초안을 써 두고, 아침에 한 번에 보여 드려요.", action: "빈 시간 맡기기", blocks: [
      { kind: "list", title: "이번 주 근무표", sample: true, rows: [{ label: "월 – 금 10시 – 19시", value: "김하늘" }, { label: "토 11시 – 17시", value: "박서준" }, { label: "평일 19시 뒤 · 일요일", value: "AI" }] },
      { kind: "toggles", title: "빈 시간에 AI가 할 일", say: "빈 시간에 할 일", rows: [{ label: "문의 답장 초안", on: true }, { label: "예약 문의 정리", on: true }, { label: "환불 요청 모으기", on: false }] },
    ] },
  },
  // ── 직원 관리 ──
  {
    id: "cover", category: "staff", name: "빈자리 채우기", line: "직원이 쉬거나 그만두면 그 사람 일을 AI가 이어서 해요.", when: "휴가 · 병가 · 퇴사로 자리가 빌 때", tag: "now",
    say: "직원이 쉬는 동안 그 사람이 하던 일을 이어받고 싶어. AI에게 맡길 일은 하나씩 시작해 주고, 사람이 할 일은 누가 할지 정리해 줘.",
    first: { note: "줄을 누르면 AI · 사람 쪽이 바뀌어요.", action: "빈자리 맡기기", blocks: [
      { kind: "picks", title: "언제", say: "기간", options: ["하루", "휴가 기간", "그만둔 뒤 계속"], on: 0 },
      { kind: "split", move: true, say: { left: "AI에게 맡길 일", right: "사람이 할 일" }, left: { title: "AI가 대신", items: ["문의 답장", "주문 정리", "재고 부족 알림", "예약 정리"] }, right: { title: "사람이 해야", items: ["포장 · 배송", "매장 응대", "현금 정산"] } },
      { kind: "list", rows: [{ label: "사람이 해야 하는 일", value: "누가 할지 사장님께 물어봐요" }] },
    ] },
  },
  {
    id: "board", category: "staff", name: "오늘 맡기기 판", line: "오늘 할 일을 사람과 AI로 나눠 한눈에 봐요.", when: "아침마다 누가 무엇을 할지 정할 때", tag: "now",
    say: "오늘 할 일을 나와 AI로 나눴어. AI 쪽 일을 시작하고, 저녁에 한 일을 한 번에 보여 줘.",
    first: { note: "줄을 누르면 반대쪽으로 옮겨져요.", action: "이대로 시작", blocks: [
      { kind: "split", move: true, say: { left: "사람이 할 일", right: "AI에게 맡길 일" }, left: { title: "사람", items: ["진열 바꾸기", "거래처 전화", "택배 포장"] }, right: { title: "AI", items: ["어제 매출 정리", "문의 답장 초안", "세금계산서 확인", "재고 부족 알림"] } },
      { kind: "list", rows: [{ label: "AI가 한 일", value: "저녁에 한 번에 보여 드려요" }] },
    ] },
  },
  {
    id: "closing", category: "staff", name: "마감 확인", line: "마감 사진을 올리면 AI가 빠진 것을 찾아요.", when: "가게에 없는 날 마감이 걱정될 때", tag: "now",
    say: "가게 마감 사진을 올리면 빠진 것이 없는지 봐 줘. 볼 것을 점검표로 정해 두고, 빠진 것만 알려 줘.",
    first: { note: "직원이 보낸 마감 사진을 대화에 그대로 올리면 돼요.", action: "점검표 맡기기", blocks: [
      { kind: "toggles", title: "마감 때 볼 것", say: "볼 것", rows: [{ label: "계산대 정산 사진", on: true }, { label: "냉장고 온도", on: true }, { label: "가스 · 전기", on: true }, { label: "쓰레기 내놓기", on: false }] },
      { kind: "list", rows: [{ label: "빠진 것이 있으면", value: "무엇이 빠졌는지 한 줄로 알려 드려요" }] },
    ] },
  },
  {
    id: "access", category: "staff", name: "볼 수 있는 것", line: "직원마다 매출 · 손님 대화 · 금고를 어디까지 볼지 정해요.", when: "직원에게 일을 맡기되 다 보여 주기는 어려울 때", tag: "law", need: "개인정보",
    checks: ["직원이 볼 손님 정보가 꼭 필요한 만큼인지", "누가 무엇을 봤는지 기록이 남는지", "그만둔 직원의 권한을 언제 거두는지"],
    say: "직원에게 가게 정보를 어디까지 보여 줄지 기준을 정하고 싶어.",
    first: { note: "직원 초대가 열리면 이 기준대로 보여요. 지금은 먼저 확인할 것을 정리해요.", action: "기준 정하기", blocks: [
      { kind: "picks", title: "어떤 직원", options: ["정직원", "아르바이트", "가족"], on: 1 },
      { kind: "toggles", title: "보여 줄 것", rows: [{ label: "손님 대화", on: true }, { label: "주문 · 재고", on: true }, { label: "매출 숫자", on: false }, { label: "금고(로그인 정보)", on: false }, { label: "결제 · 환불", on: false }] },
    ] },
  },
  {
    id: "hiring", category: "staff", name: "구인 글 올리기", line: "시간 · 시급 · 하는 일을 말하면 구인 글을 써서 올려요.", when: "알바를 급하게 구해야 할 때", tag: "now",
    say: "아르바이트 구인 글을 써서 올려 줘. 요일 · 시간 · 시급 · 하는 일은 처음에 물어보고, 올리기 전에 글과 시급을 보여 줘. 시급이 올해 최저임금보다 낮으면 먼저 알려 줘.",
    first: { note: "올리기 전에 글과 시급을 보여 드려요. 시급이 최저임금보다 낮으면 먼저 알려 드려요.", action: "구인 글 쓰기", blocks: [
      { kind: "list", title: "구인 내용", sample: true, rows: [{ label: "요일 · 시간", value: "토 · 일 11시 – 17시" }, { label: "시급", value: "11,000원" }, { label: "하는 일", value: "계산 · 포장" }] },
      { kind: "toggles", title: "올릴 곳", rows: [{ label: "알바몬", on: true }, { label: "알바천국", on: true }, { label: "당근 알바", on: false }] },
    ] },
  },
  {
    id: "applicants", category: "staff", name: "지원자 정리", line: "지원서를 모아 되는 요일 · 경력으로 표를 만들어요.", when: "지원자가 많아 견주기 어려울 때", tag: "law", need: "개인정보",
    checks: ["지원서에서 받는 정보가 꼭 필요한 것만인지", "채용이 끝난 뒤 지원서를 언제 지울지", "지원자에게 어디에 쓰는지 알렸는지"],
    say: "들어온 아르바이트 지원서를 되는 요일 · 경력으로 표를 만들고 싶어.",
    first: { note: "채용이 끝나면 지원자 정보를 지우도록 날짜를 걸어 둬요.", action: "지원서 모으기", blocks: [
      { kind: "list", title: "지원자", sample: true, rows: [{ label: "지원자 A", value: "주말 가능 · 카페 1년" }, { label: "지원자 B", value: "평일 저녁 · 처음" }] },
      { kind: "picks", title: "지원서 보관", options: ["채용 끝나면 지우기", "한 달 뒤 지우기"], on: 0 },
    ] },
  },
  // ── 교육 · 인수인계 ──
  {
    id: "tell", category: "train", name: "말로 일 설명서", line: "직원이 자기 일을 말하면 AI가 설명서로 정리해요.", when: "일하는 법이 직원 머릿속에만 있을 때", tag: "connect", needs: ["sms"],
    say: "직원이 하는 일을 설명서로 남기고 싶어. 직원에게 물어볼 질문을 만들어 주고, 답을 받아 오면 설명서로 정리해 줘. 직원 답은 내가 받아서 올릴게.",
    first: { note: "지금은 물어볼 질문을 만들고, 받아 온 답을 설명서로 정리해요.", action: "질문 만들기", blocks: [
      { kind: "picks", title: "누구의 일", options: ["오래 일한 직원", "아르바이트", "가족"], on: 0 },
      { kind: "message", title: "보낼 글", sample: true, text: "하늘 님, 하시는 일을 5분만 말로 알려 주세요. 아래 질문에 답해 주시면 돼요." },
      { kind: "steps", title: "AI가 물어보는 것", steps: ["출근하면 맨 먼저 무엇을 하세요?", "가장 자주 받는 손님 질문은요?", "사장님께 꼭 물어보는 일은요?"] },
    ] },
  },
  {
    id: "watch", category: "train", name: "한 번 보고 따라 하기", line: "화면에서 하는 일을 한 번 보여 주면 다음부터 AI가 해요.", when: "매일 같은 순서로 누르는 일이 있을 때", tag: "now", go: "learn",
    say: "매일 같은 순서로 하는 일을 AI에게 넘기고 싶어. 어떤 순서로 하는지 하나씩 물어보고, 순서를 정리한 뒤 다음부터 대신해 줘. 돈이 나가거나 손님에게 보내는 단계는 늘 승인받아 줘.",
    first: { note: "순서를 적어 두면 다음부터는 승인만 하면 돼요.", action: "순서 알려 주기", blocks: [
      { kind: "picks", title: "배울 일", options: ["주문 엑셀 내려받기", "택배 송장 입력", "리뷰 답글"], on: 0 },
      { kind: "steps", title: "적어 둔 순서", sample: true, steps: ["쇼핑몰 관리 화면 열기", "주문 관리 → 오늘 날짜 고르기", "엑셀 내려받기 누르기", "모음함에 저장"] },
      { kind: "list", rows: [{ label: "돈이 나가거나 손님에게 보내는 단계", value: "늘 승인받기" }] },
    ] },
  },
  {
    id: "firstweek", category: "train", name: "첫 주 안내", line: "새 직원이 첫 주에 배울 것을 하루씩 나눠 둬요.", when: "새 직원 교육에 사장님 시간이 많이 들 때", tag: "connect", needs: ["sms"],
    say: "새 직원이 첫 주에 배울 것을 하루씩 나눈 안내를 만들어 줘. 자주 묻는 질문과 답도 같이 정리해 줘.",
    first: { note: "지금은 하루씩 배울 것과 자주 묻는 질문을 정리해요.", action: "안내 만들기", blocks: [
      { kind: "picks", title: "어떤 일", options: ["홀 · 계산", "주방", "포장 · 배송"], on: 0 },
      { kind: "steps", title: "하루씩", sample: true, steps: ["1일 · 문 열기와 계산대", "2일 · 주문 받기와 포장", "3일 · 자주 받는 질문", "4일 · 환불 · 교환", "5일 · 문 닫기와 정산"] },
      { kind: "list", rows: [{ label: "직원이 모르는 것", value: "사장님께 모아서 보여 드려요" }] },
    ] },
  },
  {
    id: "handover", category: "train", name: "교대 메모", line: "앞 근무자가 남긴 일을 다음 근무자에게 이어 줘요.", when: "교대 때 전할 말이 자주 빠질 때", tag: "connect", needs: ["invite"],
    say: "교대할 때 전할 말이 자꾸 빠져. 앞 근무자가 채워 남길 교대 메모 틀을 만들어 줘.",
    first: { note: "지금은 교대 메모 틀을 만들어요. 직원 초대가 열리면 직원이 직접 남겨요.", action: "메모 틀 만들기", blocks: [
      { kind: "list", title: "오전 → 오후", sample: true, rows: [{ label: "원두 주문", value: "넣어 둠" }, { label: "단체 주문 3시 픽업", value: "포장 끝" }, { label: "에어컨 소리", value: "수리 연락 필요" }] },
      { kind: "picks", title: "누구에게", say: "받을 사람", options: ["다음 근무자", "모든 직원"], on: 0 },
    ] },
  },
  {
    id: "askme", category: "train", name: "직원 질문 답하기", line: "'이건 어떻게 해요?' 하고 물으면 가게 설명서로 답해요.", when: "같은 질문에 사장님이 계속 답할 때", tag: "connect", needs: ["invite"],
    say: "직원들이 자주 묻는 '이건 어떻게 해요?'에 답할 가게 설명서를 만들어 줘. 자주 받는 질문부터 물어봐 줘.",
    first: { note: "지금은 설명서를 만들어요. 직원 초대가 열리면 직원이 직접 물어요.", action: "설명서 만들기", blocks: [
      { kind: "list", title: "자주 받은 질문", sample: true, rows: [{ label: "포인트 적립은 어떻게 해요?", value: "설명서 3쪽" }, { label: "카드 취소는요?", value: "설명서 5쪽" }] },
      { kind: "toggles", title: "AI가 답할 것", rows: [{ label: "설명서에 있는 것", on: true }, { label: "돈 · 환불 질문", on: false }] },
    ] },
  },
  {
    id: "hygiene", category: "train", name: "위생 점검표", line: "날마다 볼 위생 · 안전 항목을 점검표로 만들어 챙겨요.", when: "위생 점검을 앞두고 걱정될 때", tag: "law", need: "위생 기준",
    checks: ["우리 업종에 맞는 위생 기준(관할 구청 안내)", "소비기한 · 원산지 표시 방법", "직원 건강진단 같은 서류가 필요한지"],
    say: "우리 가게에 맞는 위생 · 안전 점검표를 만들고 싶어.",
    first: { note: "업종에 맞는 항목은 관청 안내를 먼저 확인해야 해요.", action: "점검표 만들기", blocks: [
      { kind: "toggles", title: "매일 볼 것", rows: [{ label: "손 씻기 · 장갑", on: true }, { label: "조리 도구 소독", on: true }, { label: "소비기한 표시", on: true }, { label: "소화기 자리", on: false }] },
      { kind: "picks", title: "누가 체크", options: ["내가", "직원이", "돌아가며"], on: 2 },
    ] },
  },
  // ── 서류 · 세무 ──
  {
    id: "paper", category: "docs", name: "직원 서류 준비", line: "근로계약서 · 급여 · 4대 보험 서류를 준비해 둬요.", when: "직원을 새로 뽑거나 월급날이 다가올 때", tag: "law", need: "근로 기준",
    checks: ["근로계약서에 꼭 들어갈 항목", "주휴수당 · 4대 보험 대상인지(일하는 시간 기준)", "올해 최저임금"],
    say: "직원을 새로 뽑아서 근로계약서 · 급여 · 4대 보험 서류를 준비하려고 해.",
    first: { note: "AI는 서류를 준비해요. 서명과 4대 보험 신고 제출은 사장님이 직접 눌러요.", action: "서류 준비 시작", blocks: [
      { kind: "picks", title: "어떤 직원", options: ["정규직", "시간제", "단기"], on: 1 },
      { kind: "list", title: "준비할 서류", rows: [{ label: "근로계약서", value: "초안" }, { label: "급여 명세서", value: "매달" }, { label: "4대 보험 취득 신고", value: "제출은 직접" }, { label: "주휴수당 계산", value: "주마다" }] },
    ] },
  },
  {
    id: "vatprep", category: "docs", name: "부가세 자료 모으기", line: "홈택스의 카드 · 현금영수증 매입 내역을 미리 모아 둬요.", when: "신고 때마다 자료를 급하게 찾을 때", tag: "now",
    say: "홈택스에서 카드 · 현금영수증 매입 내역을 모아 줘. 신고서는 쓰지 말고 내역만 정리해 줘. 로그인은 대화 안 카드에서 내가 할게.",
    first: { note: "홈택스 로그인은 대화 안 로그인 카드에서 직접 해요. 신고서는 쓰지 않고 내역만 모아요.", action: "내역 모으기", blocks: [
      { kind: "list", title: "7 – 12월", sample: true, rows: [{ label: "카드 매입", value: "214건" }, { label: "현금영수증 매입", value: "37건" }, { label: "받은 세금계산서", value: "12건" }] },
      { kind: "picks", title: "모으는 때", options: ["매달 초", "신고 한 달 전"], on: 0 },
    ] },
  },
  {
    id: "taxbill", category: "docs", name: "세금계산서 준비", line: "거래처별로 발행할 내용을 채워 두고 빠진 것을 찾아요.", when: "월말에 세금계산서가 몰릴 때", tag: "connect", needs: ["cert"],
    say: "이번 달 세금계산서를 거래처별로 준비해 줘. 홈택스 발행 화면까지 채워 두면 발행은 내가 직접 누를게. 거래처와 금액은 처음에 물어봐 줘.",
    first: { note: "홈택스 발행 화면까지 채워 둬요. 정부 사이트라 발행은 사장님이 직접 눌러요.", action: "발행 내용 채우기", blocks: [
      { kind: "list", title: "이번 달", sample: true, rows: [{ label: "한빛카페", value: "32만 원" }, { label: "동네식당", value: "18만 원 · 메일 주소 없음" }] },
      { kind: "steps", title: "순서", steps: ["거래처 · 금액 확인", "홈택스 발행 화면 채우기", "사장님이 홈택스에서 발행"] },
    ] },
  },
  {
    id: "deadlines", category: "docs", name: "신고 기한 달력", line: "원천세 · 부가세 · 4대 보험료 기한을 미리 알려 줘요.", when: "기한을 놓쳐 가산세가 걱정될 때", tag: "now",
    say: "원천세 · 부가세 · 4대 보험료처럼 내 가게에 해당하는 신고 · 납부 기한을 달력으로 정리하고, 기한 전에 알려 줘. 업종과 직원 수는 처음에 물어봐 줘.",
    first: { note: "업종 · 직원 수에 따라 기한이 다를 수 있어 처음에 한 번 확인해요.", action: "달력 만들기", blocks: [
      { kind: "list", title: "다가오는 기한", sample: true, rows: [{ label: "원천세 신고 · 납부", value: "매달 10일" }, { label: "4대 보험료 납부", value: "매달 10일" }, { label: "부가세 확정 신고", value: "1월 25일" }] },
      { kind: "picks", title: "언제 알릴까요", say: "알릴 때", options: ["일주일 전", "하루 전", "일주일 · 하루 전"], on: 2 },
    ] },
  },
  {
    id: "contract", category: "docs", name: "계약서 읽기", line: "임대 · 거래 계약서를 올리면 꼭 볼 곳을 짚어 줘요.", when: "계약서에 서명하기 전에", tag: "law", need: "계약 조건",
    checks: ["계약 기간과 자동 연장", "원상복구 범위", "중도 해지 조건과 위약금", "판단이 어려운 곳은 전문가에게 물을지"],
    say: "계약서에 서명하기 전에 꼭 볼 곳을 짚어 줘. 계약서는 대화에 올릴게.",
    first: { note: "AI는 읽고 짚기만 해요. 판단이 어려운 곳은 전문가에게 물어보시라고 표시해요.", action: "계약서 올리기", blocks: [
      { kind: "picks", title: "어떤 계약", say: "계약 종류", options: ["가게 임대", "거래처"], on: 0 },
      { kind: "list", title: "짚은 곳", sample: true, rows: [{ label: "계약 기간", value: "2년 · 자동 연장" }, { label: "원상복구", value: "시설 전부 · 확인 필요" }, { label: "중도 해지", value: "3개월 전 알림" }] },
    ] },
  },
  // ── 바깥 사람 ──
  {
    id: "outside", category: "partners", name: "밖의 사람과 주고받기", line: "세무사 · 노무사 · 청소 업체와 오가는 일을 AI가 챙겨요.", when: "직원은 아니지만 일을 맡긴 사람이 있을 때", tag: "connect", needs: ["sms", "mail"],
    say: "세무사 · 노무사처럼 밖에서 일을 맡긴 사람과 주고받을 자료를 챙겨 줘. 사람마다 보낼 것을 목록으로 만들고, 보낼 글도 써 줘.",
    first: { note: "지금은 보낼 자료를 모으고 글을 써 둬요.", action: "주고받을 일 정하기", blocks: [
      { kind: "toggles", title: "누구와", say: "주고받는 사람", rows: [{ label: "세무사", on: true }, { label: "노무사", on: false }, { label: "인테리어 업체", on: false }, { label: "청소 업체", on: true }] },
      { kind: "message", title: "보낼 글", sample: true, text: "세무사님, 11월 매출과 영수증 42장을 보내 드려요. 빠진 것이 있으면 알려 주세요." },
    ] },
  },
  {
    id: "quotes", category: "partners", name: "견적 받아 견주기", line: "거래처 견적서를 올리면 값과 조건을 표로 견줘요.", when: "거래처를 바꿀지 고민될 때", tag: "now",
    say: "거래처 견적서를 올릴 테니 단가만이 아니라 배송비 · 최소 주문까지 표로 견줘 줘.",
    first: { note: "단가만이 아니라 배송비 · 최소 주문까지 같이 봐요.", action: "견적 견주기", blocks: [
      { kind: "list", title: "원두 1kg", sample: true, rows: [{ label: "가 상사", value: "2만 3천 원 · 배송비 없음" }, { label: "나 로스터리", value: "2만 1천 원 · 배송비 3천 원" }] },
      { kind: "picks", title: "무엇을 먼저", say: "먼저 볼 것", options: ["싼 값", "빠른 배송", "최소 주문"], on: 0 },
    ] },
  },
  {
    id: "supplier", category: "partners", name: "거래처 문의 글", line: "물을 것을 말하면 거래처에 보낼 문의 메일을 써요.", when: "견적 · 납품 날짜를 물어야 할 때", tag: "connect", needs: ["mail"],
    say: "거래처에 보낼 문의 메일을 써 줘. 받을 곳과 자세한 내용은 처음에 물어봐 줘.",
    first: { note: "지금은 글까지 써 둬요. 보내기는 메일이 열리면 승인 뒤 해요.", action: "문의 글 쓰기", blocks: [
      { kind: "picks", title: "무엇을", say: "물을 것", options: ["견적", "납품 날짜", "샘플"], on: 0 },
      { kind: "message", title: "보낼 글", sample: true, text: "안녕하세요, 원두 1kg을 매달 20봉씩 받으려고 해요. 단가와 배송 날짜를 알려 주실 수 있을까요?" },
    ] },
  },
  {
    id: "repair", category: "partners", name: "수리 기사 부르기", line: "고장이 나면 가까운 수리 업체와 연락처를 찾아 견줘요.", when: "냉장고 · 에어컨이 갑자기 멈췄을 때", tag: "connect", needs: ["phone", "booking"],
    say: "가게 설비가 고장 났어. 가까운 수리 업체와 연락처를 찾아서 견줘 줘. 무엇이 고장 났는지는 처음에 물어봐 줘.",
    first: { note: "지금은 가까운 업체와 연락처를 찾아 모아요.", action: "업체 찾기", blocks: [
      { kind: "list", title: "찾은 업체", sample: true, rows: [{ label: "동네 냉동 수리", value: "2km · 리뷰 4.6" }, { label: "제조사 서비스센터", value: "방문 접수" }] },
      { kind: "picks", title: "언제 오면 좋을까요", say: "와 줬으면 하는 때", options: ["오늘", "내일 오전", "가게 쉬는 날"], on: 1 },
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
/** 접힌 묶음이 [더 보기] 를 다는가 — 숨는 장이 IDEAS_MIN_HIDDEN 보다 적으면 처음부터 모두 보인다 */
export const groupFolds = (ideas: PeopleIdea[]) => ideas.length - IDEAS_PER_GROUP >= IDEAS_MIN_HIDDEN;
/** 묶음에서 보이는 카드 — 펼쳤거나 접을 만큼 많지 않으면 모두, 아니면 앞의 IDEAS_PER_GROUP 장 */
export const groupShown = (ideas: PeopleIdea[], open: boolean) => (open || !groupFolds(ideas) ? ideas : ideas.slice(0, IDEAS_PER_GROUP));
export const ideaTag = (id: IdeaTagId) => IDEA_TAGS.find((tag) => tag.id === id)!;
/** 카드 꼬리표 옆 — 연결 필요는 기다리는 길 이름(IDEA_NEEDS), 법 확인은 need */
export const ideaNeedText = (idea: Pick<PeopleIdea, "need" | "needs">) => (idea.needs?.length ? idea.needs.map((id) => IDEA_NEEDS[id].label).join(" · ") : idea.need ?? "");
/** 카드 꼬리표 글 — "연결이 필요함 · 문자" */
export const ideaTagLine = (idea: Pick<PeopleIdea, "tag" | "need" | "needs">) => { const need = ideaNeedText(idea); return need ? `${ideaTag(idea.tag).label} · ${need}` : ideaTag(idea.tag).label; };
/** 아직 닫힌 길(문자 · 전화 …) — 있으면 대화 문장이 '지금 되는 데까지'로 끝난다 */
export const ideaClosedNeeds = (idea: Pick<PeopleIdea, "needs">) => (idea.needs ?? []).filter((id) => !IDEA_NEEDS[id].open);
/** 큰 단추 글 — 법 확인은 모두 '확인할 것 정리하기' */
export const ideaActionLabel = (idea: Pick<PeopleIdea, "tag" | "first">) => (idea.tag === "law" ? IDEAS_TEXT.lawAction : idea.first.action);
/** 맡기기 판 — 한 줄을 반대쪽으로 옮긴 새 판(없는 줄이면 그대로) */
export function moveSplitItem(sides: { left: string[]; right: string[] }, item: string) {
  if (sides.left.includes(item)) return { left: sides.left.filter((value) => value !== item), right: [...sides.right, item] };
  if (sides.right.includes(item)) return { left: [...sides.left, item], right: sides.right.filter((value) => value !== item) };
  return sides;
}
