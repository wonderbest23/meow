import { z } from "zod";
import { opportunitySnapshotSchema } from "../service-domain";

/*
 * 첫 결제 문턱을 낮춘 가격(2026-09 출시). 할인율·종전가와 '출시 기념가' 같은 기간 한정 표현은 쓰지 않는다 —
 * 이 가격이 실제 판매가다(표시광고법상 허위 할인 방지, 2026-11-17 대표 결정으로 '출시 기념가' 표시도 뺐다).
 *
 * 가격 구조(소유자 결정 2026-10-09): 사업계획서 본문은 결제 후에 쓴다(2026-11-10부터 첫 항목 하나만 결제 전에 먼저 보여 준다 — free-tier.ts).
 * 입구(첫 결제)는 싸게, 홈페이지 · 도메인 연결로 계속 받는다(다시 생성 묶음은 2026-11-30 판매 종료).
 * 운영 실측 AI 원가(Opus 5.5, 2026-08~10 llm_usage): 계획서 1부 약 5~8천원, 항목 하나 다시 쓰기 약 430원,
 * 홈페이지 AI 채우기 1회 약 120원.
 */
export const PACKAGE_AMOUNT = 49_000;
export const PACKAGE_LIST_AMOUNT = 199_000;
export const CUSTOM_HOMEPAGE_FROM_AMOUNT = 490_000;
/** 계획서로 만든 홈페이지의 수정·공개 권한 가격 — 그 사업의 계획서를 결제한 분만 살 수 있다(법적 고지 문서도 이 값을 쓴다) */
export const HOMEPAGE_PRODUCT_AMOUNT = 19_000;
/** 계획서 + 홈페이지 묶음 — 따로 사면 68,000원. 주력 상품(첫 결제 입구) */
export const BUNDLE_PRODUCT_NAME = "사업계획서 + 홈페이지";
export const BUNDLE_PRODUCT_AMOUNT = 59_000;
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

/** 결제 때 동의한 약관 판 — 주문에 남는다. 2026-11-30: 결제한 계획서는 AI로 다시 쓰지 않음(7조) */
export const TERMS_VERSION = "2026-11-30-no-ai-rewrite";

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
 * 홈페이지 부가 상품 — 원가 대비 남는 구조로 잡았다.
 *
 * 도메인 연결 + 호스팅 1년 59,000원
 *   원가: Cloudflare for SaaS 커스텀 호스트네임(100개까지 무료, 이후 월 $0.10)
 *   + 트래픽·저장 ≈ 연 1,000~2,000원. 마진 95% 안팎. 도메인 '등록'은 손님이
 *   가비아 등에서 직접 사고(연 1~2만원), 우리는 연결과 운영을 판다.
 *   1년 지나면 연결을 끊지 않고 갱신을 안내한다(갱신 전까지 편집만 막는다).
 *
 * AI 수정 토큰 20만 9,900원
 *   홈페이지 글을 AI 에게 시켜 고치는 기능. 한 번에 페이지 글 자리 전체
 *   (~6k 입력) + 답(~2k 출력) ≈ 8k 토큰 → 팩 하나로 25회 안팎.
 *   원가(Claude Sonnet 5 기준 입력 $3/M·출력 $15/M): 20만 토큰 ≈ $1.2 ≈
 *   1,700원 → 마진 80% 이상. 플랜(홈페이지) 단위로 쌓이고, 실패한 호출은
 *   차감하지 않는다.
 */
export const DOMAIN_PRODUCT_NAME = "내 도메인 연결 + 호스팅 1년";
export const DOMAIN_PRODUCT_AMOUNT = 59_000;
export const DOMAIN_PRODUCT_DAYS = 365;
/* 도메인이 없는 분 — 운영자가 사장님 명의로 사서 연결한다(첫해 등록비 포함, .com·.kr·.co.kr) */
export const DOMAIN_PURCHASE_PRODUCT_NAME = "도메인 구매 + 연결·호스팅 1년";
export const DOMAIN_PURCHASE_PRODUCT_AMOUNT = 79_000;
/** 등록한 뒤에는 돌려받을 수 없는 등록비 몫 — 나머지는 연결·호스팅 환불 기준을 따른다 */
export const DOMAIN_PURCHASE_REGISTRATION_AMOUNT = DOMAIN_PURCHASE_PRODUCT_AMOUNT - DOMAIN_PRODUCT_AMOUNT;

export const TOKEN_PACK_NAME = "홈페이지 AI 수정 토큰 20만";
export const TOKEN_PACK_AMOUNT = 9_900;
export const TOKEN_PACK_TOKENS = 200_000;
/** 충전한 토큰은 충전일부터 이 기간 동안 쓸 수 있다 (약관·환불 기준에 같은 값으로 고지) */
export const TOKEN_VALIDITY_DAYS = 365;
