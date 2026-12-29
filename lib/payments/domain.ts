import { z } from "zod";
import { opportunitySnapshotSchema } from "../service-domain";

/*
 * ── 가격표: 손님에게 보이는 모든 값(화면 · 약관 · 법적 고지 · FAQ · 관리자)은 이 파일의 상수에서만 온다 ──
 * 다른 파일에 원화 금액을 글자로 적지 않는다 — 규칙 시험 scripts/price-single-source.test.ts 가 PR 마다 막는다.
 * 할인율 · 종전가 · 정가 줄긋기 · '출시 기념가' 같은 표현은 쓰지 않는다 — 이 가격이 실제 판매가다(표시광고법상 허위 할인 방지).
 *
 * 2026-12-05 가격 개편(대표 결정 "가격 추천대로 해"):
 *  - 홈페이지: 무료. 대신 AI 채우기는 손님 한 사람당 하루 HOMEPAGE_AI_FILL_DAILY_LIMIT 번(1회 원가 약 120원).
 *  - 사업계획서: PACKAGE_AMOUNT 에 팔았다(2026-12-27 까지).
 *  - 도메인 연결: DOMAIN_PRODUCT_AMOUNT + (대신 사 드릴 때만) 도메인 첫해 등록비.
 *  - 묶음(계획서 + 홈페이지)과 홈페이지 단독 상품은 판매를 마쳤다 — 이름만 예전 주문을 읽으려고 남긴다.
 * 운영 실측 AI 원가: 계획서 1부 Opus 5.5 약 5~8천원(Sonnet 5.5 는 PR 본문 실측), 홈페이지 AI 채우기 1회 약 120원.
 */
/*
 * 2026-12-27 사장님: "계획서 자체가 무료로 나오는 게 맞겠네, 100명 한정이 아니라 … 부가적으로 홈페이지 제작이나 사무실 계약으로 돈 벌면 되잖아"
 *  - 사업계획서: 무료(로그인 필요). 더 팔지 않는다. PACKAGE_AMOUNT 는 예전 주문을 읽고 끝맺을 때(결제 내역 · 환불 · 이미 낸 앱 영수증)만 쓰고 손님 화면에 보이지 않는다.
 *  - 대신 하루에 쓰는 편 수에 끝이 있다: 한 편 AI 원가 약 1,400원(2026-12-26 실측 1,378원) × PLAN_FREE_DAILY_TOTAL 30편 = 보통 하루 많아야 약 42,000원.
 *  - 편 수는 '새로 시작하는 편'만 세므로, AI 값 자체에도 끝을 둔다: 한 사람 하루 PLAN_WORK_DAILY_LIMIT_KRW · 모두 합쳐 하루 PLAN_WORK_DAILY_TOTAL_KRW.
 */
export const PACKAGE_AMOUNT = 9_900;
/** 무료 사업계획서 — 한 계정이 하루에 새로 쓰기 시작할 수 있는 편 수(한국 시간 자정에 다시 센다). 이어 쓰기 · 다시 시도는 세지 않는다 */
export const PLAN_FREE_DAILY_LIMIT = 2;
/** 무료 사업계획서 — 모든 손님을 합쳐 하루에 새로 쓰기 시작하는 편 수(값이 드는 호출의 안전판) */
export const PLAN_FREE_DAILY_TOTAL = 30;
/** 하루 몫이 찼을 때 서버 답의 이유 코드 — 화면은 이 코드면 실패가 아니라 '내일 다시'로 보여 준다 */
export const PLAN_LIMIT_CODE = "plan_daily_limit";
/*
 * 계획서를 쓰는 AI 값의 끝(원, 한국 날짜로 하루). 부를 때마다 실제로 든 값을 센다(lib/llm/spend.ts · lib/plan-builder/free-plan.ts planMeter).
 * 계획서로 더 만드는 AI 일(홍보 키트 · 발표자료 · 제안서 · 문서 맞추기)도 같은 셈에 든다.
 */
/** 한 사람이 하루에 쓸 수 있는 값 — 보통 두 편은 약 2,800원. 전체 쓰기가 두 번 다 실패해 장마다 다시 쓰는 날(약 8,600원)도 한 편은 그날 끝난다 */
export const PLAN_WORK_DAILY_LIMIT_KRW = 12_000;
/** 모든 손님을 합쳐 하루에 쓰는 값의 끝 — 무료로 쓰는 계획서는 하루에 이보다 더 나가지 않는다. 예전에 돈을 낸 계획서만 그 뒤에도 쓴다(한 사람 몫까지) */
export const PLAN_WORK_DAILY_TOTAL_KRW = 60_000;
/** 이만큼은 남아 있어야 시작시킨다 — 시작해 놓고 몇 분 뒤 멈추지 않게(새 계획서 한 편 · 이어 쓰기 · 더 만들기). 부를 때 잡는 값은 가장 길게 나올 때라 실제 값보다 크다 */
export const PLAN_WORK_NEED_KRW = { start: 2_000, resume: 900, extra: 900 } as const;
/** 계획서로 더 만드는 AI 일(홍보 키트 · 발표자료 · 제안서 · 문서 맞추기) — 한 계정 하루 횟수 · 모두 합친 하루 횟수 */
export const PLAN_EXTRA_DAILY_LIMIT = 10;
export const PLAN_EXTRA_DAILY_TOTAL = 100;
export const CUSTOM_HOMEPAGE_FROM_AMOUNT = 490_000;
/** 홈페이지 AI 채우기 — 손님(계정) 한 사람당 하루 몇 번까지(모든 사업 합쳐서, 한국 시간 자정에 다시 센다). 홈페이지 수정 · 공개 자체는 무료 */
export const HOMEPAGE_AI_FILL_DAILY_LIMIT = 3;
/*
 * 글 채우기 하루 전체 합계(모든 손님) — 값이 드는 호출의 안전판. 계정 한도를 풀어 둔 동안(HOMEPAGE_AI_LIMIT_OPEN)에도 하루에 나가는 값에 끝이 있다:
 * 1회 원가 약 120원 × 150 = 하루 많아야 약 18,000원. 차면 그날은 누구도 더 채우지 못하고(한도 안내 그대로) 자정(한국 시간)에 다시 센다.
 */
export const HOMEPAGE_AI_FILL_DAILY_TOTAL = 150;
/*
 * 홈페이지 사진 · 로고 AI 만들기(그림 AI — HOMEPAGE_AI_PHOTOS_ENABLED, 기본 꺼짐) — 손님(계정) 한 사람당 하루 몇 번까지(모든 사업 합쳐서, 한국 시간 자정에 다시 센다).
 * 원가(구글 Gemini 그림 모델 gemini-nano-banana-3 공개 요금, 장당): 1K 0.0336달러 · 2K 0.0504달러 — 달러 값의 정본은 lib/llm/cost.ts IMAGE_USD_PER_IMAGE.
 * 한 번에 가장 많이 만드는 디자인(대표 2K 1장 + 카드 1K 4장 + 로고 1K 1장)이 0.2184달러 — 1달러 1,400원 기준 약 306원, 하루 상한 2번이면 손님 한 사람 약 612원.
 * 글 채우기(HOMEPAGE_AI_FILL_DAILY_LIMIT)와는 따로 센다(lib/daily-usage.ts 'landing-ai-photos' · 전체 합계 'landing-ai-photos-all').
 */
export const HOMEPAGE_AI_PHOTOS_DAILY_LIMIT = 2;
/** 홈페이지 AI 시안 그림 하루 상한(계정마다 · 한 번 = 그림 셋) · 모든 손님 하루 합계 — lib/landing/design-mockup.ts */
export const HOMEPAGE_AI_DRAFTS_DAILY_LIMIT = 3;
export const HOMEPAGE_AI_DRAFTS_DAILY_TOTAL = 60;
/** 예전 묶음 상품 이름 — 2026-12-05 판매 종료. 예전 주문을 알아볼 때(권한 · 환불 · 결제 내역)만 쓴다. 바꾸면 예전 주문을 못 알아본다 */
export const BUNDLE_PRODUCT_NAME = "사업계획서 + 홈페이지";
/*
 * 판매를 마친 앱 상품의 예전 값 — 개편 전에 스토어에서 이미 결제했는데(또는 결제 대기) 개편 뒤에 앱이 완료를 보내면
 * 그 주문을 예전 값 그대로 기록해 권한을 연다(app/api/payments/iap/complete). 새 결제 시작에는 쓰지 않고, 손님 화면에도 보이지 않는다.
 */
export const LEGACY_BUNDLE_IAP_AMOUNT = 59_000;
export const LEGACY_HOMEPAGE_IAP_AMOUNT = 19_000;
export const PACKAGE_NAME = "맞춤 사업 실행 파일";
export const PACKAGE_SUPPLY_AMOUNT = Math.round(PACKAGE_AMOUNT / 1.1);
export const PACKAGE_VAT_AMOUNT = PACKAGE_AMOUNT - PACKAGE_SUPPLY_AMOUNT;
/*
 * 다시 생성 10회(9,900원) — 2026-11-30 판매를 마쳤다(결제한 계획서는 AI로 다시 쓰지 않는다). 포함 횟수 · 무료 반영도 없앴다.
 * 이름은 예전 주문을 읽을 때(내 계정 결제 내역 · 환불 · Apple 환불 알림)만 쓴다 — 바꾸면 예전 주문을 못 알아본다.
 */
export const REGEN_PACK_NAME = "다시 생성 10회";
/** 예전 주문의 결제 금액(9,900원) — 예전 주문을 다시 만들지 않으므로 새 결제에는 쓰지 않는다 */
export const LEGACY_REGEN_PACK_AMOUNT = 9_900;

/** 결제 때 동의한 약관 판 — 주문에 남는다. 2026-11-30: 결제한 계획서는 AI로 다시 쓰지 않음(7조) · 2026-12-05: 가격 개편(홈페이지 무료 · 묶음 판매 종료) · 2026-12-07: AI 비서 무료 대화 · 대행 승인 · 금고 · 약관 변경(3 · 14~16조) · 2027-01-05: 사업계획서 무료 · 2027-01-12: 홈페이지 제작 · 홈페이지 관리 */
export const TERMS_VERSION = "2027-01-12-homepage-make";
/** 사업계획서를 마지막으로 팔던 때의 약관 판 — 무료가 되기 전에 앱에서 낸 영수증이 뒤늦게 들어오면 새 약관이 아니라 이 판으로 적는다(lib/payments/iap-orders.ts) */
export const PLAN_LAST_SOLD_TERMS_VERSION = "2026-12-07-agent-terms";
/*
 * 판매를 마친 묶음 · 홈페이지 앱 영수증의 약관 판 — 그 상품은 새 약관(2026-12-05)으로 판 적이 없다.
 * 스토어 결제 시각이 2026-11-30 판 시행(한국 2026-11-30 0시) 뒤면 그 판, 아니면(또는 시각을 모르면) 예전 판이라는 표시.
 */
export const PREVIOUS_TERMS_VERSION = "2026-11-30-no-ai-rewrite";
export const PREVIOUS_TERMS_FROM_MS = Date.parse("2026-11-29T15:00:00Z");
export const LEGACY_IAP_TERMS_MARKER = "legacy-iap-before-2026-11-30";

export const paymentMethodSchema = z.enum(["CARD", "TOSSPAY", "TRANSFER"]);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const cashReceiptTypeSchema = z.enum(["PERSONAL", "BUSINESS", "NONE"]);
export type CashReceiptType = z.infer<typeof cashReceiptTypeSchema>;

export const manualTransferCustomerSchema = z.object({
  depositorName: z.string().trim().min(2, "입금자명을 2자 이상 입력해주세요.").max(40),
  phone: z.string().trim().regex(/^01[016789]-?\d{3,4}-?\d{4}$/, "휴대전화 번호를 확인해주세요."),
  cashReceiptType: cashReceiptTypeSchema,
  cashReceiptIdentifier: z.string().trim().max(30).default(""),
}).superRefine((value, context) => {
  if (value.cashReceiptType === "PERSONAL" && !/^01[016789]\d{7,8}$/.test(value.cashReceiptIdentifier.replaceAll("-", ""))) {
    context.addIssue({ code: "custom", path: ["cashReceiptIdentifier"], message: "현금영수증용 휴대전화 번호를 확인해주세요." });
  }
  if (value.cashReceiptType === "BUSINESS" && !/^\d{10}$/.test(value.cashReceiptIdentifier.replaceAll("-", ""))) {
    context.addIssue({ code: "custom", path: ["cashReceiptIdentifier"], message: "현금영수증용 사업자등록번호 10자리를 확인해주세요." });
  }
});

export const createPaymentOrderSchema = z.object({
  opportunity: opportunitySnapshotSchema,
  founderProfile: z.record(z.string(), z.unknown()).default({}),
  method: paymentMethodSchema,
  customer: manualTransferCustomerSchema.optional(),
  terms: z.object({
    service: z.literal(true),
    privacy: z.literal(true),
    refund: z.literal(true),
    aiLimitations: z.literal(true),
    digitalSupply: z.literal(true),
    personalizedDigitalNoRefund: z.literal(true),
  }),
}).superRefine((value, context) => {
  if (value.method === "TRANSFER" && !value.customer) {
    context.addIssue({ code: "custom", path: ["customer"], message: "계좌이체 주문 정보를 입력해주세요." });
  }
});

export const confirmPaymentSchema = z.object({
  paymentKey: z.string().min(10).max(300),
  orderId: z.string().min(6).max(64),
  amount: z.number().int().positive(),
});

export const testConfirmSchema = z.object({
  orderId: z.string().min(6).max(64),
});

export type PaymentOrderStatus =
  | "created"
  | "awaiting_deposit"
  | "deposit_reported"
  | "confirming"
  | "done"
  | "refunded"
  | "canceled"
  | "partial_canceled"
  | "aborted"
  | "expired"
  | "failed";

export type PaymentOrder = {
  id: string;
  orderId: string;
  guestTokenHash: string;
  amount: number;
  currency: "KRW";
  orderName: string;
  ownerId: string | null;
  customerEmail: string | null;
  method: PaymentMethod;
  status: PaymentOrderStatus;
  providerStatus: string | null;
  paymentKey: string | null;
  projectId: string | null;
  opportunity: Record<string, unknown>;
  founderProfile: Record<string, unknown>;
  termsVersion: string;
  termsAgreedAt: string;
  rawResponse: Record<string, unknown> | null;
  failureCode: string | null;
  failureMessage: string | null;
  expiresAt: string;
  confirmedAt: string | null;
  depositorName: string | null;
  customerPhone: string | null;
  cashReceiptType: CashReceiptType | null;
  cashReceiptIdentifier: string | null;
  cashReceiptStatus: "not_requested" | "requested" | "issued";
  cashReceiptIssuedAt: string | null;
  depositReportedAt: string | null;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TossPaymentResponse = {
  paymentKey: string;
  orderId: string;
  orderName: string;
  status: string;
  totalAmount: number;
  balanceAmount: number;
  method: string | null;
  approvedAt: string | null;
  cancels?: Array<{ cancelAmount: number; canceledAt: string; cancelStatus: string }> | null;
  [key: string]: unknown;
};

/*
 * 도메인 연결 + 호스팅 1년 — 연결 · 운영 수수료만 받는다(2026-12-05).
 *   원가: Cloudflare for SaaS 커스텀 호스트네임(100개까지 무료, 이후 월 $0.10) + 트래픽·저장 ≈ 연 1,000~2,000원.
 *   도메인 '등록'은 손님이 가비아 등에서 직접 사는 것이 기본이다(그 값은 손님이 등록기관에 낸다).
 *   1년 지나면 연결을 끊지 않고 갱신을 안내한다(갱신 전까지 편집만 막는다).
 * 대신 사 드릴 때는 연결 수수료 + 도메인 첫해 등록비(첫해, 등록기관에 그대로 내는 돈)를 받는다.
 *
 * AI 수정 토큰(판매 종료) — 이미 충전한 토큰의 환불 계산에만 쓴다.
 */
export const DOMAIN_PRODUCT_NAME = "내 도메인 연결 + 호스팅 1년";
export const DOMAIN_PRODUCT_AMOUNT = 9_900;
export const DOMAIN_PRODUCT_DAYS = 365;
/* 도메인이 없는 분 — 운영자가 사장님 명의로 사서 연결한다(첫해 등록비 포함, .com·.kr·.co.kr) */
export const DOMAIN_PURCHASE_PRODUCT_NAME = "도메인 구매 + 연결·호스팅 1년";
/** 도메인 첫해 등록비(첫해) — 등록기관에 그대로 내는 몫이라 등록한 뒤에는 돌려받을 수 없다. 나머지는 연결·호스팅 환불 기준을 따른다 */
export const DOMAIN_PURCHASE_REGISTRATION_AMOUNT = 20_000;
export const DOMAIN_PURCHASE_PRODUCT_AMOUNT = DOMAIN_PRODUCT_AMOUNT + DOMAIN_PURCHASE_REGISTRATION_AMOUNT;

/*
 * 홈페이지 제작 · 홈페이지 관리(대표 결정 2026-12-28 "이 값으로 시작") — 웹에서만 판다. 앱 안에서는 팔지 않는다.
 *   홈페이지 제작: 담당자가 이용자의 홈페이지 초안을 고쳐 완성한다. 내 주소(.com·.kr·.co.kr) 첫해 등록 · 1년 연결, 네이버 · 구글 등록 신청, 고치기 2번 포함.
 *   홈페이지 관리: 홈페이지 제작을 마친 홈페이지만. 30일 동안 고치기 2번, 자동 결제 없음.
 * 이름은 예전 주문을 알아보는 열쇠라 바꾸지 않는다.
 */
export const HOMEPAGE_MAKE_PRODUCT_NAME = "홈페이지 제작";
export const HOMEPAGE_MAKE_PRODUCT_AMOUNT = 99_000;
export const HOMEPAGE_MAKE_FIX_COUNT = 2;
/** 제작 기간 — 결제일 다음 날부터 세어 처음 완성까지(대표 결정 2026-12-29 "7일로 넣어"). 결제 화면 · 약관 · 고객센터 답 · 처리함 마감일이 이 값을 읽는다 */
export const HOMEPAGE_MAKE_DAYS = 7;
/** 홈페이지 제작에 든 주소 1년 몫 — 2년째 갱신 값이자, 공개한 뒤 주소를 등록하기 전에 환불할 때 돌려주는 몫 */
export const HOMEPAGE_MAKE_ADDRESS_AMOUNT = DOMAIN_PURCHASE_PRODUCT_AMOUNT;
export const HOMEPAGE_CARE_PRODUCT_NAME = "홈페이지 관리";
export const HOMEPAGE_CARE_PRODUCT_AMOUNT = 19_000;
export const HOMEPAGE_CARE_DAYS = 30;
export const HOMEPAGE_CARE_FIX_COUNT = 2;
/** 다시 살 수 있는 때 — 관리가 끝나기 이만큼 전부터(남은 날에 이어 붙인다) */
export const HOMEPAGE_CARE_RENEW_DAYS = 7;
/** 두 상품을 팔기 시작하는 날(한국 0시) — 약관 16조의 '시행 7일 전부터 알림' 뒤. 약관 시행일(lib/platform-legal/domain.ts)과 같은 날이다 */
export const HOMEPAGE_WORK_SALE_FROM = "2027-01-12";
/** 도메인 등록이 딸린 상품 — 관리자 도메인 처리함 · 자동 등록 · 연결이 이 주문들을 함께 본다 */
export const DOMAIN_REGISTERING_PRODUCT_NAMES = [DOMAIN_PURCHASE_PRODUCT_NAME, HOMEPAGE_MAKE_PRODUCT_NAME] as const;

export const TOKEN_PACK_NAME = "홈페이지 AI 수정 토큰 20만";
export const TOKEN_PACK_AMOUNT = 9_900;
export const TOKEN_PACK_TOKENS = 200_000;
/** 충전한 토큰은 충전일부터 이 기간 동안 쓸 수 있다 (약관·환불 기준에 같은 값으로 고지) */
export const TOKEN_VALIDITY_DAYS = 365;
