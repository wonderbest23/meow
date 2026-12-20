/*
 * 찾아보기(/plan/explore)의 일감 표 — 작은 가게 · 1인 사업을 하는 사람이 대화(/plan/talk)에 맡길 수 있는 일. 순수 데이터(화면 · 서버 · 시험이 같이 쓴다).
 * 배열(2026-12-08 사장님 "사업용으로 싹 다 새로 배치해") — 사업하는 사람의 길 순서대로 칩을 놓는다:
 *   아이디어 · 시장 → 등록 · 준비 → 돈 · 지원 → 상품 · 가격 → 판매 채널 → 홍보 → 손님 응대 → 운영 · 주문 → 직원 → 서류 · 세금 → 키우기 · 정리
 *   칩 줄은 '추천'이 맨 앞, '전체'가 맨 뒤. 단계마다 일감이 3개 이상(빈 단계 없음 — 시험이 본다).
 * 칸
 *   status   ready = 지금 되는 일([이 일 맡기기]가 대화로 이어진다) · soon = 준비 중(눌리지 않는다)
 *   tools    그 일에 필요한 도구(EXPLORE_TOOLS). 지금 되는 일은 열린 도구만 쓴다
 *   say      맡기면 대화에 보내는 문장. 주소에는 일감 번호(task=<id>)만 싣고 문장은 이 표에서 찾는다 —
 *            주소에 아무 글이나 실을 수 있으면 남이 만든 링크로 손님 계정이 말을 보내게 된다
 *   recipeId 작업 설명서(lib/agent/recipes.ts)가 있는 일 — 표시(status)는 설명서가 열렸는지와 같아야 한다
 *            (대화 AI 는 설명서가 '준비 중'인 일을 "준비하고 있어요"라고 답한다 — lib/agent/service-brief.ts. 그래서 그 일은 여기서도 준비 중)
 *   selfSubmit 기관 제출 · 결제 · 계약 · 서명이 들어가는 일 — 설명(line)에 "…는 직접"을 밝힌다
 * 지어낸 숫자 금지: "몇 명이 요청했어요" · 별점 · 후기 · 인기 순위 같은 칸은 실제 집계가 생기기 전에는 넣지 않는다(시험이 칸 이름을 고정한다).
 * '지금 되는 일' 기준(2026-12-08 바꿈 — 범용 엔진): 대화가 그 일을 열린 도구로 끝까지 한다.
 *   문서(글 · 표 · 계산) · 첨부 읽기(대화 + 단추로 사진 · 파일 — TALK_EXTRAS_OPEN 이 운영 설정에서 켜짐) · 브라우저(정해진 설명서 없이 어느 사이트든 —
 *   로그인이 필요하면 대화 안 로그인 카드, 제출 · 결제 · 보내기 직전에는 승인 카드에서 멈춘다). 그래서 브라우저 일은 설명서가 없어도 '지금 되는 일'이 될 수 있다.
 *   전화 · 예약 도구는 아직 닫혀 있다(전화 회선 계약이 먼저) — 그 도구가 필요한 일은 준비 중.
 * 규칙 시험: scripts/explore-tasks.test.ts
 */
import { referenceStart } from "./reference-board";
export type ExploreTool = "doc" | "browser" | "attachment" | "phone" | "booking";
export type ExploreCategoryId = "idea" | "setup" | "money" | "product" | "sell" | "promo" | "customer" | "ops" | "staff" | "paper" | "grow";
export type ExploreStatus = "ready" | "soon";
export type ExploreTask = {
  id: string; category: ExploreCategoryId; title: string; line: string; say: string; status: ExploreStatus; tools: readonly ExploreTool[];
  featured?: boolean; recipeId?: string; selfSubmit?: boolean;
};

/** 도구 표 — open 은 대화에서 지금 쓸 수 있는가. 브라우저는 범용(설명서 없이 어느 사이트든 · 로그인 카드 · 승인 카드) · 첨부 읽기는 대화의 + 단추(lib/talk/attach.ts) */
export const EXPLORE_TOOLS: Record<ExploreTool, { label: string; open: boolean }> = {
  doc: { label: "문서", open: true },
  // 이름은 가게 사장님이 아는 말(2026-12-20 마지막 다듬기 — '브라우저'는 기술 말). 앱의 다른 곳(대신 하는 일 알림)과 같은 말
  browser: { label: "대신 하기", open: true },
  attachment: { label: "첨부 읽기", open: true },
  phone: { label: "전화", open: false },
  booking: { label: "예약", open: false },
};

/** 사업하는 사람의 길 순서 — 칩 · '전체'의 묶음이 이 순서다 */
export const EXPLORE_CATEGORIES: ReadonlyArray<{ id: ExploreCategoryId; label: string; emoji: string }> = [
  { id: "idea", label: "아이디어 · 시장", emoji: "💡" },
  { id: "setup", label: "등록 · 준비", emoji: "🏛️" },
  { id: "money", label: "돈 · 지원", emoji: "💰" },
  { id: "product", label: "상품 · 가격", emoji: "🏷️" },
  { id: "sell", label: "판매 채널", emoji: "🛍️" },
  { id: "promo", label: "홍보", emoji: "📣" },
  { id: "customer", label: "손님 응대", emoji: "💬" },
  { id: "ops", label: "운영 · 주문", emoji: "📦" },
  { id: "staff", label: "직원", emoji: "🙋" },
  { id: "paper", label: "서류 · 세금", emoji: "📄" },
  { id: "grow", label: "키우기 · 정리", emoji: "🌱" },
];
/** 화면의 칩 — 추천(지금 되는 일 가운데 고른 것) · 단계 · 전체. 칩마다 앞에 이모지 하나(참고 앱 실측 구조 — 이모지는 우리 것) */
export const EXPLORE_CHIPS: ReadonlyArray<{ id: "featured" | "all" | ExploreCategoryId; label: string; emoji: string }> = [{ id: "featured", label: "추천", emoji: "👍" }, ...EXPLORE_CATEGORIES, { id: "all", label: "전체", emoji: "🗂️" }];

/** 화면 맨 위 보기 전환 — 맡길 일(일감 목록) · 사업 구경('이런 사업은 어때요'). 사업 구경은 주소 #showcase 로도 바로 열린다 */
export const EXPLORE_VIEWS = [{ id: "tasks", label: "맡길 일" }, { id: "showcase", label: "사업 구경" }] as const;
/** 세 번째 보기 '창업 정보'(정부 창업 지원사업 공고 — lib/startup-info) — 서버가 켜짐(STARTUP_INFO_ENABLED + 열쇠)이라고 할 때만 탭 줄에 들어간다. 주소 #startup */
export const EXPLORE_STARTUP_VIEW = { id: "startup", label: "창업 정보" } as const;
export type ExploreView = (typeof EXPLORE_VIEWS)[number]["id"] | typeof EXPLORE_STARTUP_VIEW.id;
const EXPLORE_VIEWS_WITH_STARTUP = [...EXPLORE_VIEWS, EXPLORE_STARTUP_VIEW] as const;
/** 탭 줄에 올릴 보기 — 창업 정보가 꺼져 있으면 예전 표(둘) 그대로 */
export const exploreViews = (startupInfo: boolean): ReadonlyArray<{ id: ExploreView; label: string }> => (startupInfo ? EXPLORE_VIEWS_WITH_STARTUP : EXPLORE_VIEWS);
export const EXPLORE_VIEW_HASH = "#showcase";
export const EXPLORE_STARTUP_HASH = "#startup";
/** 사업 구경 안의 '내 참여 · 저장' 칸으로 바로 — 예시 참여 결과 시트의 [내 참여 보기]가 이 주소 */
export const EXPLORE_MINE_HASH = "#showcase/mine";
/** 주소 끝(#…) → 보기. #showcase 로 시작하면 사업 구경(#showcase/mine 포함) · 창업 정보가 켜져 있을 때만 #startup 이 창업 정보(꺼져 있으면 예전처럼 맡길 일) */
export const exploreViewOf = (hash: string, startupInfo = false): ExploreView => (/^#showcase(?:$|[/#])/.test(hash) ? "showcase" : startupInfo && /^#startup(?:$|[/#])/.test(hash) ? "startup" : "tasks");
/** 앱 안 이동이 #showcase 를 겹쳐 붙인 주소(#showcase#showcase — 2026-12-08 눌러 보기에서 잼)를 한 번만 남긴다. 그 밖의 주소는 그대로 */
export function exploreCleanHash(hash: string, startupInfo = false): string {
  const view = exploreViewOf(hash, startupInfo);
  if (view === "startup") return EXPLORE_STARTUP_HASH;
  if (view !== "showcase") return hash;
  return hash.startsWith(EXPLORE_MINE_HASH) ? EXPLORE_MINE_HASH : EXPLORE_VIEW_HASH;
}
/** 보기를 골랐을 때 주소 끝 — 맡길 일은 해시 없음 */
export const exploreViewHash = (view: ExploreView): string => (view === "showcase" ? EXPLORE_VIEW_HASH : view === "startup" ? EXPLORE_STARTUP_HASH : "");
export const EXPLORE_VIEW_LABEL = "찾아보기 보기";
export const EXPLORE_CHIPS_LABEL = "사업 단계";
export const EXPLORE_EMPTY = "이 단계에는 아직 일감이 없어요.";

/** 목록 줄 왼쪽의 이모지(40 칸) — 일감마다 하나. 일감을 더하면 여기도 더한다(scripts/explore-tasks.test.ts 가 빠진 것을 잡는다) */
export const EXPLORE_TASK_EMOJI: Readonly<Record<string, string>> = {
  "idea-shape": "💡", "plan-write": "📝", "market-check": "🗺️", "similar-cases": "🔭", "rival-price": "🔍",
  "todo-order": "✅", "biz-registration": "🏛️", "office-compare": "🏢", "permit-check": "📋", "brand-search": "🔎", "mail-order": "📦", "food-permit": "🍳",
  "startup-budget": "💵", "profit-check": "🧮", "break-even": "🎯", "funding-story": "🤝", "gov-support": "🎁", "policy-loan": "🏦",
  "price-setting": "🏷️", "cost-sheet": "🔢", "menu-board": "🍽️", "product-desc": "🛍️",
  "homepage-make": "🌐", "channel-compare": "🛒", "pg-compare": "💳", "store-join": "🏬",
  "insta-text": "📸", "shop-intro": "📍", "event-notice": "🎉", "blog-post": "✏️", "flyer-text": "📰", "local-listing": "🏪", "insta-schedule": "⏰",
  "review-reply": "💬", "notice-text": "📢", "faq-answer": "❓", "complaint-reply": "🙏", "regular-message": "💌",
  "supplier-mail": "✉️", "order-list": "🥬", "stock-sheet": "🗃️", "quote-compare": "⚖️", "low-price": "💸", "reorder": "🔁", "visit-booking": "🔧", "phone-ask": "📞",
  "hiring-post": "🙋", "work-schedule": "🗓️", "labor-contract": "✍️", "wage-calc": "🪙", "insurance": "🛡️",
  "quote-draft": "📄", "receipt-sort": "🧾", "tax-calendar": "📅", "tax-papers": "🗂️", "contract-read": "📑", "tax-invoice": "📃", "vat-filing": "📊",
  "month-review": "📈", "new-item": "✨", "export-check": "✈️", "close-steps": "🚪",
};

/* 일감 그림 — public/icons/explore/<id>.png (본 화면 · 시트). 이모지 표는 참고 판(운영자)이 쓴다. 규칙 시험: scripts/rule-tabs-new-look.test.ts T7 */
export function exploreIconUrl(id: string): string { return `/icons/explore/${id}.png`; }
/* 칩 그림 — public/icons/explore-chips/<칩 id>.png (같은 선 그림에 색을 입힌 것). 규칙 시험 T8 */
export function exploreChipIconUrl(id: string): string { return `/icons/explore-chips/${id}.png`; }

const doc = ["doc"] as const, web = ["browser"] as const, attach = ["attachment"] as const;

export const EXPLORE_TASKS: ReadonlyArray<ExploreTask> = [
  // 아이디어 · 시장 — 무엇을 누구에게 팔지, 될 만한지
  { id: "idea-shape", category: "idea", title: "사업 아이디어 정리", line: "대충 말해도 팔 것 · 손님 · 가격을 한 장으로 정리해요.", say: "아직 정한 사업이 없어요. 같이 정해 줘", status: "ready", tools: doc, featured: true },
  { id: "plan-write", category: "idea", title: "사업계획서 쓰기", line: "대화로 정리한 내용으로 계획서를 써요. 결제는 직접.", say: "사업계획서 만들어 줘", status: "ready", tools: doc, featured: true, selfSubmit: true },
  { id: "market-check", category: "idea", title: "상권 · 수요 살펴보기", line: "하려는 동네의 비슷한 가게와 오가는 사람을 찾아봐요.", say: "내가 하려는 동네 상권을 살펴봐 줘", status: "ready", tools: web },
  { id: "similar-cases", category: "idea", title: "비슷한 사업 사례 찾기", line: "다른 곳에서 해 본 비슷한 사업을 찾아 정리해요.", say: "내 아이디어와 비슷한 사업 사례를 찾아 줘", status: "ready", tools: web },
  { id: "rival-price", category: "idea", title: "경쟁 가게 가격 조사", line: "근처 가게의 메뉴와 값을 찾아 표로 만들어요.", say: "근처 경쟁 가게의 가격을 조사해 줘", status: "ready", tools: web },

  // 등록 · 준비 — 문 열기 전에 해야 하는 신고 · 자리
  { id: "todo-order", category: "setup", title: "창업 할 일 순서 정리", line: "문 열기 전까지 할 일을 순서대로 보여 줘요.", say: "창업하려면 뭐부터 해야 하는지 할 일 목록 보여 줘", status: "ready", tools: doc },
  { id: "biz-registration", category: "setup", title: "사업자등록 신청 준비", line: "신청서를 칸 순서대로 채워요. 인증과 제출은 직접.", say: "사업자등록 해 줘", status: "ready", tools: web, featured: true, recipeId: "biz-registration", selfSubmit: true },
  { id: "office-compare", category: "setup", title: "소호오피스 비교", line: "사업자등록 주소로 쓸 수 있는 곳을 추려요. 계약과 결제는 직접.", say: "소호 오피스 찾아 줘", status: "ready", tools: doc, featured: true, recipeId: "office-search", selfSubmit: true },
  { id: "permit-check", category: "setup", title: "내 업종 허가 · 신고 찾기", line: "하려는 일에 필요한 허가와 신고를 찾아 정리해요.", say: "내 업종에 필요한 허가나 신고가 뭔지 찾아 줘", status: "ready", tools: web },
  { id: "brand-search", category: "setup", title: "상호 · 상표 겹침 찾기", line: "같은 이름의 상표가 이미 있는지 찾아 정리해요.", say: "내 상호와 같은 상표가 있는지 찾아 줘", status: "soon", tools: web, recipeId: "brand-search" },
  { id: "mail-order", category: "setup", title: "통신판매업 신고 준비", line: "온라인 판매에 필요한 신고 내용을 채워요. 제출은 직접.", say: "통신판매업 신고 준비해 줘", status: "soon", tools: web, recipeId: "mail-order", selfSubmit: true },
  { id: "food-permit", category: "setup", title: "음식점 영업신고 준비", line: "서류와 순서를 챙겨요. 위생교육과 신고는 직접.", say: "음식점 영업신고 준비해 줘", status: "soon", tools: web, recipeId: "food-permit", selfSubmit: true },

  // 돈 · 지원 — 얼마 들고 얼마 남는지, 모자란 돈은 어디서
  { id: "startup-budget", category: "money", title: "시작 비용 정리", line: "문 여는 데 드는 돈을 항목별로 적어 봐요.", say: "가게 여는 데 드는 돈을 항목별로 정리해 줘", status: "ready", tools: doc },
  { id: "profit-check", category: "money", title: "한 달 손익 계산", line: "가격과 손님 수를 말해 주면 남는 돈을 계산해요.", say: "한 달에 얼마 남는지 같이 계산해 줘", status: "ready", tools: doc, featured: true },
  { id: "break-even", category: "money", title: "본전 계산", line: "고정비와 한 개당 남는 돈으로 언제 본전인지 셈해요.", say: "한 달에 몇 개를 팔아야 본전인지 계산해 줘", status: "ready", tools: doc },
  { id: "funding-story", category: "money", title: "펀딩 소개 글 쓰기", line: "후원 · 선주문 모집 페이지에 넣을 소개 글을 써요.", say: "펀딩 모집 페이지에 넣을 사업 소개 글을 써 줘", status: "ready", tools: doc },
  { id: "gov-support", category: "money", title: "받을 수 있는 지원금 찾기", line: "내 사업에 맞는 공고를 찾아 정리해요. 신청은 직접.", say: "내가 받을 수 있는 정부 지원금 찾아 줘", status: "soon", tools: web, recipeId: "gov-support", selfSubmit: true },
  { id: "policy-loan", category: "money", title: "정책자금 조건 비교", line: "소상공인 대출의 금리와 조건을 견줘요. 신청은 직접.", say: "소상공인 정책자금 조건 비교해 줘", status: "soon", tools: web, recipeId: "gov-support", selfSubmit: true },

  // 상품 · 가격 — 무엇을 얼마에
  { id: "price-setting", category: "product", title: "가격 정하기", line: "재료비와 시간을 말해 주면 받을 값을 같이 정해요.", say: "얼마를 받아야 할지 가격을 같이 정해 줘", status: "ready", tools: doc },
  { id: "cost-sheet", category: "product", title: "원가표 만들기", line: "재료 하나하나의 값을 모아 한 개 원가를 셈해요.", say: "메뉴 하나 원가를 계산하는 표를 만들어 줘", status: "ready", tools: doc },
  { id: "menu-board", category: "product", title: "메뉴 · 가격표 정리", line: "파는 것과 값을 말해 주면 보기 좋은 표로 정리해요.", say: "메뉴와 가격표를 정리해 줘", status: "ready", tools: doc },
  { id: "product-desc", category: "product", title: "상품 설명 글 쓰기", line: "파는 물건의 좋은 점과 쓰는 법을 상세 글로 써요.", say: "내 상품 상세 설명 글을 써 줘", status: "ready", tools: doc },

  // 판매 채널 — 어디서 팔고 어떻게 돈을 받을지
  { id: "homepage-make", category: "sell", title: "홈페이지 초안 만들기", line: "사업 내용으로 홈페이지 초안을 열어요. 공개와 결제는 직접.", say: "내 사업 홈페이지 만들어 줘", status: "ready", tools: doc, featured: true, selfSubmit: true },
  { id: "channel-compare", category: "sell", title: "온라인 판매처 비교", line: "판매처마다 수수료와 입점 조건을 찾아 견줘요.", say: "온라인으로 팔 곳들의 수수료와 입점 조건을 비교해 줘", status: "ready", tools: web },
  { id: "pg-compare", category: "sell", title: "카드 수수료 비교", line: "결제사와 단말기의 수수료를 찾아 견줘요.", say: "카드 결제 수수료를 비교해 줘", status: "ready", tools: web },
  { id: "store-join", category: "sell", title: "온라인 스토어 입점 신청", line: "입점 신청서 내용을 채워요. 로그인과 인증은 직접.", say: "온라인 스토어 입점 신청 준비해 줘", status: "soon", tools: web, recipeId: "smartstore-join", selfSubmit: true },

  // 홍보 — 알리기
  { id: "insta-text", category: "promo", title: "인스타 글 초안", line: "오늘 올릴 글과 해시태그를 써요. 올리는 것은 직접.", say: "인스타에 올릴 글을 써 줘", status: "ready", tools: doc, featured: true },
  { id: "shop-intro", category: "promo", title: "가게 소개 글", line: "지도 · 플랫폼에 넣을 소개 글을 써요.", say: "가게 소개 글을 써 줘", status: "ready", tools: doc },
  { id: "event-notice", category: "promo", title: "행사 · 할인 공지 글", line: "기간과 혜택을 말해 주면 공지 글을 써요.", say: "할인 행사 공지 글을 써 줘", status: "ready", tools: doc },
  { id: "blog-post", category: "promo", title: "블로그 홍보 글", line: "가게 이야기를 검색에 잘 걸리는 글로 써요.", say: "우리 가게 블로그 홍보 글을 써 줘", status: "ready", tools: doc },
  { id: "flyer-text", category: "promo", title: "전단지 · 현수막 문구", line: "짧고 눈에 띄는 홍보 문구를 몇 가지 써요.", say: "전단지와 현수막에 넣을 문구를 써 줘", status: "ready", tools: doc },
  { id: "local-listing", category: "promo", title: "지도 · 동네 앱에 가게 등록", line: "가게 정보를 채워요. 로그인과 사업자 확인은 직접.", say: "지도와 동네 앱에 가게를 등록해 줘", status: "soon", tools: web, recipeId: "local-listing", selfSubmit: true },
  { id: "insta-schedule", category: "promo", title: "인스타 예약 올리기", line: "글과 그림을 정한 시간에 올려요. 올리기 전에 직접 확인해요.", say: "인스타 글을 예약해서 올려 줘", status: "soon", tools: web, recipeId: "instagram-post", selfSubmit: true },

  // 손님 응대 — 리뷰 · 문의 · 단골
  { id: "review-reply", category: "customer", title: "리뷰 답글 초안", line: "손님 리뷰를 붙여 넣으면 답글을 써요. 올리는 것은 직접.", say: "손님 리뷰에 달 답글을 써 줘. 리뷰를 붙여 넣을게요", status: "ready", tools: doc, featured: true },
  { id: "notice-text", category: "customer", title: "손님 안내 문구", line: "휴무 · 예약 · 환불 안내를 가게 말투로 써요.", say: "손님에게 보낼 안내 문구를 써 줘", status: "ready", tools: doc },
  { id: "faq-answer", category: "customer", title: "자주 묻는 질문 답 정리", line: "손님이 자주 묻는 것과 답을 한 장으로 묶어요.", say: "손님이 자주 묻는 질문과 답을 정리해 줘", status: "ready", tools: doc },
  { id: "complaint-reply", category: "customer", title: "불만 손님 답장", line: "화난 손님 글을 붙여 넣으면 차분한 답을 써요.", say: "불만을 남긴 손님에게 보낼 답장을 써 줘. 글을 붙여 넣을게요", status: "ready", tools: doc },
  { id: "regular-message", category: "customer", title: "단골 안부 문자 문구", line: "다시 찾게 하는 짧은 안부 · 쿠폰 문구를 써요.", say: "단골손님에게 보낼 안부 문자 문구를 써 줘", status: "ready", tools: doc },

  // 운영 · 주문 — 재료 · 재고 · 거래처
  { id: "supplier-mail", category: "ops", title: "거래처 문의 글 초안", line: "물을 것을 말해 주면 견적 문의 글을 써요. 보내는 것은 직접.", say: "거래처에 보낼 견적 문의 글을 써 줘", status: "ready", tools: doc },
  { id: "order-list", category: "ops", title: "정기 주문 목록 정리", line: "자주 사는 재료를 말해 주면 주문 목록으로 정리해요.", say: "매주 사는 재료를 주문 목록으로 정리해 줘", status: "ready", tools: doc },
  { id: "stock-sheet", category: "ops", title: "재고 표 만들기", line: "품목 · 남은 양 · 다시 살 때를 표로 정리해요.", say: "재고를 관리할 표를 만들어 줘", status: "ready", tools: doc },
  { id: "quote-compare", category: "ops", title: "거래처 견적 비교", line: "받은 견적서를 올리면 값과 조건을 표로 견줘요.", say: "거래처 견적서를 올릴게요. 값과 조건을 비교해 줘", status: "ready", tools: attach },
  { id: "low-price", category: "ops", title: "재료 · 비품 싼 곳 찾기", line: "같은 물건의 값을 여러 곳에서 찾아요. 결제는 직접.", say: "재료와 비품을 싸게 파는 곳을 찾아 줘", status: "ready", tools: web, selfSubmit: true },
  { id: "reorder", category: "ops", title: "늘 사던 것 다시 주문 넣기", line: "장바구니까지 담아 둬요. 결제는 직접.", say: "지난번에 산 것을 다시 주문해 줘", status: "ready", tools: web, selfSubmit: true },
  { id: "visit-booking", category: "ops", title: "업체 방문 예약 잡기", line: "수리 · 설치 업체에 날짜를 잡아요. 결제는 직접.", say: "업체 방문 예약을 잡아 줘", status: "soon", tools: ["booking", "phone"], selfSubmit: true },
  { id: "phone-ask", category: "ops", title: "전화로 물어보기", line: "거래처나 관공서에 대신 전화해 답을 받아 와요.", say: "대신 전화해서 물어봐 줘", status: "soon", tools: ["phone"] },

  // 직원 — 뽑고 · 근무 짜고 · 돈 주고 · 신고
  { id: "hiring-post", category: "staff", title: "구인 글 초안", line: "시간 · 시급 · 하는 일을 말해 주면 구인 글을 써요.", say: "아르바이트 구인 글을 써 줘", status: "ready", tools: doc },
  { id: "work-schedule", category: "staff", title: "근무표 짜기", line: "사람과 되는 시간을 말해 주면 주간 근무표를 짜요.", say: "직원 주간 근무표를 짜 줘", status: "ready", tools: doc },
  { id: "labor-contract", category: "staff", title: "근로계약서 초안", line: "근무 조건으로 계약서 초안을 써요. 서명은 직접.", say: "아르바이트 근로계약서 초안을 써 줘", status: "ready", tools: doc, selfSubmit: true },
  { id: "wage-calc", category: "staff", title: "주휴수당 · 월급 계산", line: "시급과 근무 시간으로 한 달에 줄 돈을 셈해요.", say: "주휴수당을 넣어서 이번 달 월급을 계산해 줘", status: "ready", tools: doc },
  { id: "insurance", category: "staff", title: "직원 4대보험 신고 준비", line: "신고서 내용을 채워요. 인증과 제출은 직접.", say: "직원 4대보험 신고 준비해 줘", status: "soon", tools: web, recipeId: "insurance", selfSubmit: true },

  // 서류 · 세금
  { id: "quote-draft", category: "paper", title: "견적서 초안", line: "품목과 값을 말해 주면 견적서 글로 정리해요.", say: "견적서 초안을 써 줘", status: "ready", tools: doc },
  { id: "receipt-sort", category: "paper", title: "영수증 정리", line: "영수증 사진을 올리면 날짜 · 금액 · 쓴 곳 표로 정리해요.", say: "영수증 사진을 올릴게요. 경비 표로 정리해 줘", status: "ready", tools: attach },
  { id: "tax-calendar", category: "paper", title: "세금 내는 날 정리", line: "내 사업에 맞는 신고 · 납부 날짜를 한 장에 모아요.", say: "내 사업이 신고하고 내야 하는 세금 날짜를 정리해 줘", status: "ready", tools: doc },
  { id: "tax-papers", category: "paper", title: "세무사가 달라는 서류 챙기기", line: "받은 요청을 읽고 어디서 떼는지 순서대로 알려 줘요.", say: "세무사가 달라는 서류 목록을 올릴게요. 어디서 떼는지 알려 줘", status: "ready", tools: ["attachment", "browser"] },
  { id: "contract-read", category: "paper", title: "계약서 읽고 요약", line: "임대 · 거래 계약서를 올리면 꼭 볼 곳을 짚어 줘요.", say: "계약서를 올릴게요. 읽고 꼭 볼 곳을 짚어 줘", status: "ready", tools: attach },
  { id: "tax-invoice", category: "paper", title: "세금계산서 발행 준비", line: "발행 내용을 채워요. 인증과 발행은 직접.", say: "세금계산서 발행 준비해 줘", status: "soon", tools: web, recipeId: "tax-invoice", selfSubmit: true },
  { id: "vat-filing", category: "paper", title: "부가세 신고 준비", line: "신고서에 넣을 내용을 챙겨요. 확인과 제출은 직접.", say: "부가세 신고 준비해 줘", status: "soon", tools: ["attachment", "browser"], recipeId: "tax-filing", selfSubmit: true },

  // 키우기 · 정리 — 돌아보고 늘리고, 접을 때는 깔끔하게
  { id: "month-review", category: "grow", title: "이번 달 장사 돌아보기", line: "매출과 비용을 말해 주면 잘된 점과 고칠 점을 짚어요.", say: "이번 달 장사를 같이 돌아봐 줘", status: "ready", tools: doc },
  { id: "new-item", category: "grow", title: "새 메뉴 · 상품 아이디어", line: "지금 손님에 맞춰 더할 메뉴나 상품을 골라 봐요.", say: "우리 가게에 더할 새 메뉴나 상품 아이디어를 줘", status: "ready", tools: doc },
  { id: "export-check", category: "grow", title: "해외 판매 알아보기", line: "내 상품을 해외에 팔 방법과 조건을 찾아 정리해요.", say: "내 상품을 해외에 팔 수 있는 방법을 찾아 줘", status: "ready", tools: web },
  { id: "close-steps", category: "grow", title: "폐업할 때 할 일 정리", line: "폐업 신고와 세금 정리 순서를 알려 줘요. 신고는 직접.", say: "가게를 접으려면 뭘 해야 하는지 순서대로 알려 줘", status: "ready", tools: doc, selfSubmit: true },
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
