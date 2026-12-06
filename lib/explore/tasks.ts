/*
 * 둘러보기(/plan/explore)의 일감 표 — 창업자 · 소상공인이 자율 채팅(/plan/talk)에 맡길 수 있는 일. 순수 데이터(화면 · 서버 · 시험이 같이 쓴다).
 *   status   ready = 지금 되는 일([시작]이 채팅으로 이어진다) · soon = 준비 중(눌리지 않는다)
 *   tools    그 일에 필요한 도구(EXPLORE_TOOLS). 지금 되는 일은 열린 도구만 쓴다
 *   say      [시작]을 누르면 채팅에 보내는 문장. 주소에는 일감 번호(task=<id>)만 싣고 문장은 이 표에서 찾는다 —
 *            주소에 아무 글이나 실을 수 있으면 남이 만든 링크로 손님 계정이 말을 보내게 된다
 *   recipeId 작업 설명서(lib/agent/recipes.ts)가 있는 일 — 표시(status)는 설명서가 열렸는지와 같아야 한다
 *   selfSubmit 기관 제출 · 결제 · 계약이 들어가는 일 — 설명(line)에 "…는 직접"을 밝힌다
 * 지어낸 숫자 금지: "몇 명이 요청했어요" · 별점 · 후기 · 인기 순위 같은 칸은 실제 집계가 생기기 전에는 넣지 않는다(시험이 칸 이름을 고정한다).
 * 일감을 '지금 되는 일'로 바꾸는 기준: 자율 채팅이 그 일을 실제로 끝까지 한다 — 도구(tools)가 모두 열려 있고, 서버 브라우저를 쓰면 열린 작업 설명서가 있다.
 * 규칙 시험: scripts/explore-tasks.test.ts
 */
import { referenceStart } from "./reference-board";
export type ExploreTool = "doc" | "browser" | "attachment" | "phone" | "booking";
export type ExploreCategoryId = "start" | "money" | "shop" | "paper" | "promo" | "buy";
export type ExploreStatus = "ready" | "soon";
export type ExploreTask = {
  id: string; category: ExploreCategoryId; title: string; line: string; say: string; status: ExploreStatus; tools: readonly ExploreTool[];
  featured?: boolean; recipeId?: string; selfSubmit?: boolean;
};

/** 도구 표 — open 은 자율 채팅에서 지금 쓸 수 있는가. 브라우저는 정해진 일(열린 작업 설명서)에서만 돈다 */
export const EXPLORE_TOOLS: Record<ExploreTool, { label: string; open: boolean }> = {
  doc: { label: "문서", open: true },
  browser: { label: "브라우저", open: true },
  attachment: { label: "첨부 읽기", open: false },
  phone: { label: "전화", open: false },
  booking: { label: "예약", open: false },
};

export const EXPLORE_CATEGORIES: ReadonlyArray<{ id: ExploreCategoryId; label: string; emoji: string }> = [
  { id: "start", label: "창업 준비", emoji: "🚀" },
  { id: "money", label: "돈 · 혜택", emoji: "💰" },
  { id: "shop", label: "가게 운영", emoji: "🏪" },
  { id: "paper", label: "서류 · 세금", emoji: "📄" },
  { id: "promo", label: "홍보", emoji: "📣" },
  { id: "buy", label: "장보기 · 주문", emoji: "🛒" },
];
/** 화면의 칩 — 추천(지금 되는 일 가운데 고른 것) · 전체 · 분류. 칩마다 앞에 이모지 하나(참고 앱 실측 구조 — 이모지는 우리 것) */
export const EXPLORE_CHIPS: ReadonlyArray<{ id: "featured" | "all" | ExploreCategoryId; label: string; emoji: string }> = [{ id: "featured", label: "추천", emoji: "👍" }, ...EXPLORE_CATEGORIES, { id: "all", label: "전체", emoji: "🗂️" }];

/** 목록 줄 왼쪽의 이모지(40 칸) — 일감마다 하나. 일감을 더하면 여기도 더한다(scripts/explore-tasks.test.ts 가 빠진 것을 잡는다) */
export const EXPLORE_TASK_EMOJI: Readonly<Record<string, string>> = {
  "idea-shape": "💡", "plan-write": "📝", "todo-order": "✅", "biz-registration": "🏛️", "office-compare": "🏢", "brand-search": "🔎", "mail-order": "📦", "food-permit": "🍳",
  "profit-check": "🧮", "price-setting": "🏷️", "startup-budget": "💵", "gov-support": "🎁", "policy-loan": "🏦", "pg-compare": "💳",
  "review-reply": "💬", "menu-board": "📋", "notice-text": "📢", "hiring-post": "🙋", "rival-price": "🔍", "visit-booking": "🔧", "phone-ask": "📞",
  "quote-draft": "🧾", "tax-papers": "🗂️", "contract-read": "📑", "tax-invoice": "📃", "vat-filing": "📊", "insurance": "🛡️",
  "insta-text": "📸", "shop-intro": "🗺️", "event-notice": "🎉", "local-listing": "📍", "insta-schedule": "⏰",
  "supplier-mail": "✉️", "order-list": "🛒", "quote-compare": "⚖️", "low-price": "💸", "reorder": "🔁",
};

const doc = ["doc"] as const, web = ["browser"] as const;

export const EXPLORE_TASKS: ReadonlyArray<ExploreTask> = [
  // 창업 준비
  { id: "idea-shape", category: "start", title: "사업 아이디어 정리", line: "대충 말해도 팔 것 · 손님 · 가격을 한 장으로 정리해요.", say: "아직 정한 사업이 없어요. 같이 정해 줘", status: "ready", tools: doc, featured: true },
  { id: "plan-write", category: "start", title: "사업계획서 쓰기", line: "대화로 정리한 내용으로 계획서를 써요. 결제는 직접.", say: "사업계획서 만들어 줘", status: "ready", tools: doc, featured: true, selfSubmit: true },
  { id: "todo-order", category: "start", title: "창업 할 일 순서 정리", line: "문 열기 전까지 할 일을 순서대로 보여 줘요.", say: "창업하려면 뭐부터 해야 하는지 할 일 목록 보여 줘", status: "ready", tools: doc },
  { id: "biz-registration", category: "start", title: "사업자등록 신청 준비", line: "신청서를 칸 순서대로 채워요. 인증과 제출은 직접.", say: "사업자등록 해 줘", status: "ready", tools: web, featured: true, recipeId: "biz-registration", selfSubmit: true },
  { id: "office-compare", category: "start", title: "소호오피스 비교", line: "사업자등록 주소로 쓸 수 있는 곳을 추려요. 계약과 결제는 직접.", say: "소호 오피스 찾아 줘", status: "ready", tools: doc, featured: true, recipeId: "office-search", selfSubmit: true },
  { id: "brand-search", category: "start", title: "상호 · 상표 겹침 찾기", line: "같은 이름의 상표가 이미 있는지 찾아 정리해요.", say: "내 상호와 같은 상표가 있는지 찾아 줘", status: "soon", tools: web, recipeId: "brand-search" },
  { id: "mail-order", category: "start", title: "통신판매업 신고 준비", line: "온라인 판매에 필요한 신고 내용을 채워요. 제출은 직접.", say: "통신판매업 신고 준비해 줘", status: "soon", tools: web, recipeId: "mail-order", selfSubmit: true },
  { id: "food-permit", category: "start", title: "음식점 영업신고 준비", line: "서류와 순서를 챙겨요. 위생교육과 신고는 직접.", say: "음식점 영업신고 준비해 줘", status: "soon", tools: web, recipeId: "food-permit", selfSubmit: true },

  // 돈 · 혜택
  { id: "profit-check", category: "money", title: "한 달 손익 계산", line: "가격과 손님 수를 말해 주면 남는 돈을 계산해요.", say: "한 달에 얼마 남는지 같이 계산해 줘", status: "ready", tools: doc, featured: true },
  { id: "price-setting", category: "money", title: "가격 정하기", line: "재료비와 시간을 말해 주면 받을 값을 같이 정해요.", say: "얼마를 받아야 할지 가격을 같이 정해 줘", status: "ready", tools: doc },
  { id: "startup-budget", category: "money", title: "시작 비용 정리", line: "문 여는 데 드는 돈을 항목별로 적어 봐요.", say: "가게 여는 데 드는 돈을 항목별로 정리해 줘", status: "ready", tools: doc },
  { id: "gov-support", category: "money", title: "받을 수 있는 지원금 찾기", line: "내 사업에 맞는 공고를 찾아 정리해요. 신청은 직접.", say: "내가 받을 수 있는 정부 지원금 찾아 줘", status: "soon", tools: web, recipeId: "gov-support", selfSubmit: true },
  { id: "policy-loan", category: "money", title: "정책자금 조건 비교", line: "소상공인 대출의 금리와 조건을 견줘요. 신청은 직접.", say: "소상공인 정책자금 조건 비교해 줘", status: "soon", tools: web, selfSubmit: true },
  { id: "pg-compare", category: "money", title: "카드 수수료 비교", line: "결제사와 단말기의 수수료를 찾아 견줘요.", say: "카드 결제 수수료를 비교해 줘", status: "soon", tools: web },

  // 가게 운영
  { id: "review-reply", category: "shop", title: "리뷰 답글 초안", line: "손님 리뷰를 붙여 넣으면 답글을 써요. 올리는 것은 직접.", say: "손님 리뷰에 달 답글을 써 줘. 리뷰를 붙여 넣을게요", status: "ready", tools: doc, featured: true },
  { id: "menu-board", category: "shop", title: "메뉴 · 가격표 정리", line: "파는 것과 값을 말해 주면 보기 좋은 표로 정리해요.", say: "메뉴와 가격표를 정리해 줘", status: "ready", tools: doc },
  { id: "notice-text", category: "shop", title: "손님 안내 문구", line: "휴무 · 예약 · 환불 안내를 가게 말투로 써요.", say: "손님에게 보낼 안내 문구를 써 줘", status: "ready", tools: doc },
  { id: "hiring-post", category: "shop", title: "구인 글 초안", line: "시간 · 시급 · 하는 일을 말해 주면 구인 글을 써요.", say: "아르바이트 구인 글을 써 줘", status: "ready", tools: doc },
  { id: "rival-price", category: "shop", title: "경쟁 가게 가격 조사", line: "근처 가게의 메뉴와 값을 찾아 표로 만들어요.", say: "근처 경쟁 가게의 가격을 조사해 줘", status: "soon", tools: web },
  { id: "visit-booking", category: "shop", title: "업체 방문 예약 잡기", line: "수리 · 설치 업체에 날짜를 잡아요. 결제는 직접.", say: "업체 방문 예약을 잡아 줘", status: "soon", tools: ["booking", "phone"], selfSubmit: true },
  { id: "phone-ask", category: "shop", title: "전화로 물어보기", line: "거래처나 관공서에 대신 전화해 답을 받아 와요.", say: "대신 전화해서 물어봐 줘", status: "soon", tools: ["phone"] },

  // 서류 · 세금
  { id: "quote-draft", category: "paper", title: "견적서 초안", line: "품목과 값을 말해 주면 견적서 글로 정리해요.", say: "견적서 초안을 써 줘", status: "ready", tools: doc },
  { id: "tax-papers", category: "paper", title: "세무사가 달라는 서류 챙기기", line: "받은 요청을 읽고 어디서 떼는지 순서대로 알려 줘요.", say: "세무사가 달라는 서류를 준비해 줘", status: "soon", tools: ["attachment", "browser"] },
  { id: "contract-read", category: "paper", title: "계약서 읽고 요약", line: "임대 · 거래 계약서를 올리면 꼭 볼 곳을 짚어 줘요.", say: "계약서를 읽고 요약해 줘", status: "soon", tools: ["attachment"] },
  { id: "tax-invoice", category: "paper", title: "세금계산서 발행 준비", line: "발행 내용을 채워요. 인증과 발행은 직접.", say: "세금계산서 발행 준비해 줘", status: "soon", tools: web, recipeId: "tax-invoice", selfSubmit: true },
  { id: "vat-filing", category: "paper", title: "부가세 신고 준비", line: "신고서에 넣을 내용을 챙겨요. 확인과 제출은 직접.", say: "부가세 신고 준비해 줘", status: "soon", tools: ["attachment", "browser"], recipeId: "tax-filing", selfSubmit: true },
  { id: "insurance", category: "paper", title: "직원 4대보험 신고 준비", line: "신고서 내용을 채워요. 인증과 제출은 직접.", say: "직원 4대보험 신고 준비해 줘", status: "soon", tools: web, recipeId: "insurance", selfSubmit: true },

  // 홍보
  { id: "insta-text", category: "promo", title: "인스타 글 초안", line: "오늘 올릴 글과 해시태그를 써요. 올리는 것은 직접.", say: "인스타에 올릴 글을 써 줘", status: "ready", tools: doc, featured: true },
  { id: "shop-intro", category: "promo", title: "가게 소개 글", line: "지도 · 플랫폼에 넣을 소개 글을 써요.", say: "가게 소개 글을 써 줘", status: "ready", tools: doc },
  { id: "event-notice", category: "promo", title: "행사 · 할인 공지 글", line: "기간과 혜택을 말해 주면 공지 글을 써요.", say: "할인 행사 공지 글을 써 줘", status: "ready", tools: doc },
  { id: "local-listing", category: "promo", title: "지도 · 동네 앱에 가게 등록", line: "가게 정보를 채워요. 로그인과 사업자 확인은 직접.", say: "지도와 동네 앱에 가게를 등록해 줘", status: "soon", tools: web, recipeId: "local-listing", selfSubmit: true },
  { id: "insta-schedule", category: "promo", title: "인스타 예약 올리기", line: "글과 그림을 정한 시간에 올려요. 올리기 전에 직접 확인해요.", say: "인스타 글을 예약해서 올려 줘", status: "soon", tools: web, recipeId: "instagram-post", selfSubmit: true },

  // 장보기 · 주문
  { id: "supplier-mail", category: "buy", title: "거래처 문의 글 초안", line: "물을 것을 말해 주면 견적 문의 글을 써요. 보내는 것은 직접.", say: "거래처에 보낼 견적 문의 글을 써 줘", status: "ready", tools: doc },
  { id: "order-list", category: "buy", title: "정기 주문 목록 정리", line: "자주 사는 재료를 말해 주면 주문 목록으로 정리해요.", say: "매주 사는 재료를 주문 목록으로 정리해 줘", status: "ready", tools: doc },
  { id: "quote-compare", category: "buy", title: "거래처 견적 비교", line: "받은 견적서를 올리면 값과 조건을 표로 견줘요.", say: "거래처 견적을 비교해 줘", status: "soon", tools: ["attachment"] },
  { id: "low-price", category: "buy", title: "재료 · 비품 싼 곳 찾기", line: "같은 물건의 값을 여러 곳에서 찾아요. 결제는 직접.", say: "재료와 비품을 싸게 파는 곳을 찾아 줘", status: "soon", tools: web, selfSubmit: true },
  { id: "reorder", category: "buy", title: "늘 사던 것 다시 주문 넣기", line: "장바구니까지 담아 둬요. 결제는 직접.", say: "지난번에 산 것을 다시 주문해 줘", status: "soon", tools: web, selfSubmit: true },
];

const startable = (task: Pick<ExploreTask, "status" | "say">) => task.status === "ready" && task.say.trim().length > 0;
/** 지금 되는 일이 먼저 — 표에 적힌 순서는 그대로 */
const readyFirst = (tasks: ExploreTask[]) => [...tasks.filter((task) => task.status === "ready"), ...tasks.filter((task) => task.status !== "ready")];

/** 칩 하나에 보일 일감 — 추천은 지금 되는 일 가운데 고른 것만 */
export function exploreTasksIn(chip: "featured" | "all" | ExploreCategoryId): ExploreTask[] {
  if (chip === "featured") return EXPLORE_TASKS.filter((task) => task.featured && startable(task));
  return readyFirst(EXPLORE_TASKS.filter((task) => chip === "all" || task.category === chip));
}

/** [시작]의 주소 — 지금 되는 일만. 준비 중이거나 보낼 문장이 없으면 null(화면은 눌리지 않는 '준비 중'을 그린다) */
export function exploreStartHref(task: Pick<ExploreTask, "id" | "status" | "say">): string | null {
  return startable(task) ? `/plan/talk?task=${encodeURIComponent(task.id)}` : null;
}

/**
 * 주소의 일감 번호 → 채팅에 보낼 문장 · 그 일의 이름(내 말풍선 위 작은 두 줄의 둘째 줄 — lib/talk/from.ts).
 * 표에 없는 번호 · 준비 중인 일은 null(주소를 직접 쳐도 시작되지 않는다)
 */
export function exploreStart(taskId: string | null | undefined): { say: string; title: string } | null {
  // 참고 앱 판(ref: 번호)은 그 표에서 찾는다(lib/explore/reference-board.ts — EXPLORE_REFERENCE_BOARD 켜졌을 때 화면이 쓰는 주소)
  if (taskId?.startsWith("ref:")) return referenceStart(taskId);
  const task = taskId ? EXPLORE_TASKS.find((item) => item.id === taskId) : undefined;
  return task && startable(task) ? { say: task.say, title: task.title } : null;
}
/** 주소의 일감 번호 → 채팅에 보낼 문장만(exploreStart 와 같은 판단) */
export const exploreSentence = (taskId: string | null | undefined): string | null => exploreStart(taskId)?.say ?? null;
