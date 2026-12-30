import { withEul } from "../josa";
import { z } from "zod";
import {
  CUSTOM_HOMEPAGE_FROM_AMOUNT, DOMAIN_PRODUCT_AMOUNT, DOMAIN_PRODUCT_NAME, DOMAIN_PURCHASE_PRODUCT_AMOUNT, DOMAIN_PURCHASE_PRODUCT_NAME, DOMAIN_PURCHASE_REGISTRATION_AMOUNT, HOMEPAGE_AI_FILL_DAILY_LIMIT,
  HOMEPAGE_CARE_DAYS, HOMEPAGE_CARE_FIX_COUNT, HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_CARE_PRODUCT_NAME, HOMEPAGE_CARE_RENEW_DAYS, HOMEPAGE_MAKE_ADDRESS_AMOUNT, HOMEPAGE_MAKE_DAYS, HOMEPAGE_MAKE_FIX_COUNT, HOMEPAGE_MAKE_PRODUCT_AMOUNT, HOMEPAGE_MAKE_PRODUCT_NAME, HOMEPAGE_WORK_SALE_FROM, PLAN_FREE_DAILY_LIMIT,
  TOKEN_PACK_AMOUNT, TOKEN_PACK_NAME, TOKEN_PACK_TOKENS, TOKEN_VALIDITY_DAYS,
} from "../payments/domain";
import { RETENTION_DAYS } from "../retention/rules";

export const PLATFORM_POLICY_VERSION = "2026-07-23";

export const mailOrderStatusSchema = z.enum(["preparing", "reported", "exempt"]);
export type MailOrderStatus = z.infer<typeof mailOrderStatusSchema>;

export const mailOrderStatusLabels: Record<MailOrderStatus, string> = {
  preparing: "통신판매업 신고 준비 중",
  reported: "통신판매업 신고 완료",
  exempt: "통신판매업 신고 면제",
};

export const platformLegalSettingsSchema = z.object({
  serviceName: z.string().trim().min(1).max(80),
  operatorName: z.string().trim().max(120),
  representativeName: z.string().trim().max(80),
  businessRegistrationNumber: z.string().trim().max(20),
  mailOrderStatus: mailOrderStatusSchema,
  mailOrderSalesNumber: z.string().trim().max(60),
  mailOrderExemptionReason: z.string().trim().max(500),
  internetDomainName: z.string().trim().max(240),
  hostServerLocation: z.string().trim().max(240),
  businessAddress: z.string().trim().max(240),
  supportEmail: z.string().trim().max(160),
  supportPhone: z.string().trim().max(40),
  privacyOfficer: z.string().trim().max(100),
  privacyEmail: z.string().trim().max(160),
  hostingProvider: z.string().trim().max(120),
  policyEffectiveDate: z.string().trim().max(20),
  accountRetention: z.string().trim().max(500),
  projectRetention: z.string().trim().max(500),
  infrastructureRecipients: z.string().trim().max(500),
  infrastructureCountries: z.string().trim().max(500),
  infrastructureProcessingDetails: z.string().trim().max(1000),
  overseasRecipient: z.string().trim().max(240),
  overseasCountries: z.string().trim().max(500),
  overseasTransferredData: z.string().trim().max(1000),
  overseasPurpose: z.string().trim().max(500),
  overseasTimingAndMethod: z.string().trim().max(500),
  overseasRetention: z.string().trim().max(500),
  overseasRefusalImpact: z.string().trim().max(500),
  refundBeforeSupply: z.string().trim().max(1000),
  refundAfterSupply: z.string().trim().max(1000),
  serviceSupplyTiming: z.string().trim().max(500),
  legalReviewConfirmed: z.boolean(),
  openAiRegionConfirmed: z.boolean(),
  infrastructureRegionConfirmed: z.boolean(),
  authEmailDeliveryConfirmed: z.boolean(),
});

export type PlatformLegalSettings = z.infer<typeof platformLegalSettingsSchema>;

export const defaultPlatformLegalSettings: PlatformLegalSettings = {
  serviceName: "오늘창업",
  operatorName: "",
  representativeName: "",
  businessRegistrationNumber: "",
  mailOrderStatus: "preparing",
  mailOrderSalesNumber: "",
  mailOrderExemptionReason: "",
  internetDomainName: "oneulstart.com",
  hostServerLocation: "Cloudflare 글로벌 네트워크",
  businessAddress: "",
  supportEmail: "",
  supportPhone: "",
  privacyOfficer: "",
  privacyEmail: "",
  hostingProvider: "Cloudflare, Inc.",
  /* 2026-10-05: 결제 수단을 카드로 한정(계좌이체 삭제), 제공 범위에서 발표자료(PPT) 삭제
   * 2026-10-09: 가격 개편(묶음 59,000원·홈페이지는 계획서 구매자 전용 19,000원·다시 생성 10회 9,900원 — 2026-11-30 판매 종료), 포함 다시 생성 10회, 무료 체험 없음
   * 2026-10-14: 아이폰·안드로이드 앱 — 애플 로그인, 앱 안 결제(App Store·Google Play)의 수집 항목·제공 시기·환불 신청 방법 추가
   * 2026-11-10: 결제 전 사업계획서 첫 항목 미리 보기(회원당 문서 3개까지) — 약관 3조
   * 2026-11-17: 환불 기준을 '작성이 시작되기 전(시작 못 함·실패)/시작된 뒤' 하나로 — 결제하면 작성이 바로 시작되는 지금 흐름 그대로(대표 결정) — 날짜를 올려야 저장된 예전 환불 문구가 새 기준으로 바뀐다(applyCurrentPlatformPolicy)
   * 2026-11-30: 결제한 사업계획서는 AI로 다시 쓰지 않는다 — '다시 생성' 포함 횟수 · 10회 추가 상품을 없애고 7조를 '결제한 사업계획서 고치기'로(대표 승인 2026-11-30)
   * 2026-12-05: 가격 개편 — 홈페이지 무료(AI 채우기 하루 상한), 묶음 · 홈페이지 단독 상품 판매 종료, 사업계획서 · 도메인 연결 가격 변경(대표 결정 "가격 추천대로 해")
   * 2026-12-07: 지금 앱이 하는 일과 대조 — AI 비서 무료 대화와 하루 한도, 대신 하기(대행)의 승인 원칙, 금고, 약관 변경 조항, 처리방침의 대화 · 대행 · 금고 · 알림 항목
   * 2027-01-05: 사업계획서를 누구에게나 무료로(대표 결정 2026-12-27) — 유료 판매를 마치고, 예전에 결제한 계획서의 환불 기준은 남긴다. 16조(시행 7일 전부터 알림)에 맞춰 올리는 날보다 7일 뒤로 잡았다 — 늦게 올리면 이 날짜도 미룬다
   * 2027-01-12: 홈페이지 제작 · 홈페이지 관리(대표 승인 2026-12-28 "이 값으로 시작") — 파는 날(lib/payments/domain.ts HOMEPAGE_WORK_SALE_FROM)과 같은 날. 늦게 올리면 둘을 같이 미룬다 */
  policyEffectiveDate: "2027-01-12",
  accountRetention: "회원 탈퇴 시까지 보관하며, 법령상 보존 의무가 있는 정보는 해당 기간 동안 분리 보관합니다.",
  projectRetention: "사용자가 프로젝트를 삭제하거나 회원 탈퇴를 요청할 때까지 보관합니다.",
  infrastructureRecipients: "Supabase, Inc. 및 Cloudflare, Inc.",
  infrastructureCountries: "",
  infrastructureProcessingDetails: "Supabase는 로그인·계정 복구와 프로젝트 데이터베이스를, Cloudflare는 웹 호스팅·콘텐츠 전송·보안과 오류 기록을 처리합니다.",
  overseasRecipient: "Anthropic, OpenAI 및 각 사가 공개한 하위처리자",
  overseasCountries: "",
  overseasTransferredData: "사업 아이디어, 경력·관심사, 예산·가능 시간, 지역과 사용자가 입력한 프로젝트 내용 중 생성에 필요한 부분",
  overseasPurpose: "맞춤 사업 추천, 문서 초안 작성, 문장 수정과 이미지 생성",
  overseasTimingAndMethod: "사용자가 인공지능 생성 기능을 실행할 때 암호화된 통신망으로 전송",
  overseasRetention: "텍스트 생성 요청은 저장 옵션을 끄고 전송합니다. 이미지 생성 등 기능별 처리 기준은 다를 수 있으며, 오남용 방지 로그는 각 인공지능 사업자의 기본 정책에 따라 최대 30일 보관될 수 있습니다. 법적 의무가 있으면 더 길어질 수 있습니다.",
  overseasRefusalImpact: "인공지능 처리를 원하지 않으면 해당 생성 기능을 사용하지 않을 수 있습니다. 이 경우 기본 계산·서식 기능은 이용할 수 있지만 맞춤 문장·이미지 생성은 제한됩니다.",
  refundBeforeSupply: "사업계획서는 무료로 제공하므로 환불할 금액이 없습니다. 예전에 결제한 사업계획서는 작성이 시작되지 못했거나 작성이 실패하면 전액 환불됩니다. 카드 결제는 카드 승인 취소로 돌려드리며, 승인 전이라면 주문을 바로 취소할 수 있습니다.",
  refundAfterSupply: "예전에 결제한 사업계획서는 이용자 입력에 맞춘 인공지능 작성이 시작된 뒤에는 AI 작성 비용이 들어 환불되지 않습니다. 제3자에게 재판매할 수 없는 맞춤 결과물이 만들어지므로, 전자상거래법 제17조 제2항에 따라 단순 변심에 따른 청약철회와 환불이 제한됩니다. 다만 약정한 핵심 결과물이 제공되지 않았거나 표시·광고 또는 계약 내용과 다르게 제공된 경우, 정상 이용할 수 없는 중대한 하자가 합리적인 기간 안에 고쳐지지 않은 경우와 그 밖에 관계 법령이 보장하는 경우에는 재제공, 일부 환급 또는 전액 환급을 요청할 수 있습니다.",
  serviceSupplyTiming: `사업계획서의 맞춤 작성(인공지능 호출)은 로그인한 이용자가 사업계획서 만들기 버튼을 누를 때 시작합니다. 도메인 연결·호스팅은 신용·체크카드 결제가 NicePay(나이스페이먼츠)에서 승인되는 즉시 이용할 수 있습니다. 홈페이지 제작은 결제가 승인되면 담당자가 시작해 결제일부터 ${HOMEPAGE_MAKE_DAYS}일 이내에 홈페이지를 완성하고 알리며, 홈페이지 관리는 결제가 승인되는 즉시(이미 관리 기간이면 그 기간이 끝나는 날부터) 시작합니다.`,
  legalReviewConfirmed: false,
  openAiRegionConfirmed: false,
  infrastructureRegionConfirmed: false,
  authEmailDeliveryConfirmed: false,
};

export function applyCurrentPlatformPolicy(settings: PlatformLegalSettings): PlatformLegalSettings {
  const savedDate = Date.parse(settings.policyEffectiveDate);
  const currentDate = Date.parse(defaultPlatformLegalSettings.policyEffectiveDate);
  if (Number.isFinite(savedDate) && savedDate >= currentDate) return settings;
  return {
    ...settings,
    policyEffectiveDate: defaultPlatformLegalSettings.policyEffectiveDate,
    refundBeforeSupply: defaultPlatformLegalSettings.refundBeforeSupply,
    refundAfterSupply: defaultPlatformLegalSettings.refundAfterSupply,
    serviceSupplyTiming: defaultPlatformLegalSettings.serviceSupplyTiming,
  };
}

const requiredFields: Array<{ key: keyof PlatformLegalSettings; label: string }> = [
  { key: "operatorName", label: "상호 또는 운영자명" },
  { key: "representativeName", label: "대표자명" },
  { key: "businessRegistrationNumber", label: "사업자등록번호" },
  { key: "businessAddress", label: "사업장 주소" },
  { key: "supportEmail", label: "고객 문의 이메일" },
  { key: "supportPhone", label: "고객 문의 전화번호" },
  { key: "privacyOfficer", label: "개인정보 보호책임자" },
  { key: "privacyEmail", label: "개인정보 문의 이메일" },
  { key: "policyEffectiveDate", label: "정책 시행일" },
  { key: "internetDomainName", label: "인터넷 도메인 이름" },
  { key: "hostServerLocation", label: "호스트서버 소재지" },
  { key: "infrastructureCountries", label: "Supabase·Cloudflare 실제 처리 국가" },
  { key: "overseasRecipient", label: "국외 이전받는 자" },
  { key: "overseasCountries", label: "실제 국외 처리 국가" },
  { key: "refundBeforeSupply", label: "제공 시작 전 환불 기준" },
  { key: "refundAfterSupply", label: "제공 시작 후 환불 기준" },
  { key: "serviceSupplyTiming", label: "서비스 제공 시기" },
];

export type LaunchReadiness = {
  siteOpen: boolean;
  commerceReportReady: boolean;
  ready: boolean;
  paymentAllowed: boolean;
  missing: string[];
  warnings: string[];
};

export function evaluatePlatformLaunchReadiness(
  settings: PlatformLegalSettings,
  options: { authConfigured: boolean; paymentsConfigured: boolean },
): LaunchReadiness {
  const missing = requiredFields
    .filter(({ key }) => {
      const value = settings[key];
      return typeof value === "string" && value.trim().length === 0;
    })
    .map(({ label }) => label);
  if (!settings.openAiRegionConfirmed) missing.push("Anthropic·OpenAI 실제 처리 지역 확인");
  if (!settings.infrastructureRegionConfirmed) missing.push("Supabase·Cloudflare 처리 지역 확인");
  if (!settings.authEmailDeliveryConfirmed) missing.push("가입·계정복구 메일 실사용 확인");
  if (!settings.legalReviewConfirmed) missing.push("운영자 최종 검토 확인");
  if (!options.authConfigured) missing.push("로그인·계정 복구 설정");
  if (settings.mailOrderStatus === "preparing") missing.push("통신판매업 신고 완료 또는 신고 면제 근거");
  if (settings.mailOrderStatus === "reported" && !settings.mailOrderSalesNumber.trim()) missing.push("통신판매업 신고번호");
  if (settings.mailOrderStatus === "exempt" && !settings.mailOrderExemptionReason.trim()) missing.push("통신판매업 신고 면제 근거");

  const warnings = [
    "운영자 정보나 수탁사 설정이 바뀌면 공개 문서도 즉시 갱신해야 합니다.",
    "이 자동 문서는 실제 운영값을 반영하는 초안이며 법률 자문을 대신하지 않습니다.",
  ];

  const siteOpen = [
    settings.operatorName,
    settings.representativeName,
    settings.businessRegistrationNumber,
    settings.businessAddress,
    settings.internetDomainName,
  ].every((value) => value.trim().length > 0);
  const commerceReportReady = siteOpen && [
    settings.supportPhone,
    settings.supportEmail,
    settings.hostServerLocation,
  ].every((value) => value.trim().length > 0);
  const ready = missing.length === 0;
  return {
    siteOpen,
    commerceReportReady,
    ready,
    paymentAllowed: ready && options.paymentsConfigured,
    missing,
    warnings,
  };
}

export type LegalDocumentType = "business" | "privacy" | "ai" | "terms" | "refund";

export type LegalSection = {
  /** 바로 가기 자리(#id) — 동의 카드의 '자세히 보기'가 이 절로 온다 */
  id?: string;
  title: string;
  paragraphs?: string[];
  items?: string[];
};

export type LegalDocument = {
  title: string;
  summary: string;
  effectiveDate: string;
  sections: LegalSection[];
};

const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
const tokenCount = (tokens: number) => `${(tokens / 10_000).toLocaleString("ko-KR")}만`;
/** 도메인 환불 예시: 3개월 사용 → 12개월 중 9개월분 */
const DOMAIN_REFUND_EXAMPLE = Math.floor((DOMAIN_PRODUCT_AMOUNT * 9) / 12);
/** 토큰 환불 예시: 20만 중 12만 남음 */
const TOKEN_REFUND_EXAMPLE_LEFT = 120_000;
const TOKEN_REFUND_EXAMPLE = Math.floor((TOKEN_PACK_AMOUNT * TOKEN_REFUND_EXAMPLE_LEFT) / TOKEN_PACK_TOKENS);
const TOKEN_VALIDITY = TOKEN_VALIDITY_DAYS === 365 ? "1년" : `${TOKEN_VALIDITY_DAYS}일`;

/* 지금 결제 화면은 카드만 받는다 — 받지 않는 결제 수단을 법적 안내에 적지 않는다 */
const PAYMENT_METHODS = "신용·체크카드(결제대행: 나이스페이먼츠 NicePay). 아이폰·안드로이드 앱 안에서는 지금 판매하는 상품이 없습니다";
/*
 * 앱(아이폰·안드로이드) 안에서 여는 안내 — 앱 안에서는 지금 파는 상품이 없다(2026-12-27 사업계획서 무료). 카드·웹 결제를 안내하지 않는다(App Store 3.1.1).
 * 화면(서버)은 요청의 User-Agent 에 붙은 앱 표시(OneulstartApp)로 앱인지 안다.
 */
const APP_PAYMENT_METHODS = "앱 안에서는 지금 판매하는 상품이 없습니다";
export type LegalDocumentOptions = { inApp?: boolean };
const paymentMethods = (options: LegalDocumentOptions) => options.inApp ? APP_PAYMENT_METHODS : PAYMENT_METHODS;

const SALE_FROM = HOMEPAGE_WORK_SALE_FROM.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, "$1년 $2월 $3일");
const PRODUCT_ITEMS = [
  `사업계획서 작성·직접 수정·파일 다운로드: 무료(로그인 필요). 새로 작성하는 것은 이용자 한 사람당 하루 ${PLAN_FREE_DAILY_LIMIT}편까지이며, 하루에 작성할 수 있는 전체 편수가 다 차면 다음 날 작성할 수 있습니다. 하루에 쓸 수 있는 AI 작업의 양에도 한도가 있어, 한도가 차면 쓴 글은 그대로 두고 다음 날 이어서 작성할 수 있습니다`,
  `홈페이지(사업계획서로 만든 홈페이지) 만들기·수정·공개: 무료(로그인 필요). 계획서로 홈페이지 글을 채우는 AI 기능은 이용자 한 사람당 하루 ${HOMEPAGE_AI_FILL_DAILY_LIMIT}회까지 쓸 수 있습니다`,
  `${DOMAIN_PRODUCT_NAME}: ${won(DOMAIN_PRODUCT_AMOUNT)}(부가세 포함, 결제일부터 1년. 도메인 등록비는 별도)`,
  `${DOMAIN_PURCHASE_PRODUCT_NAME}: ${won(DOMAIN_PURCHASE_PRODUCT_AMOUNT)}(부가세 포함, 결제일부터 1년. 연결·호스팅 ${won(DOMAIN_PRODUCT_AMOUNT)}에 .com·.kr·.co.kr 주소의 첫해 등록비 ${withEul(won(DOMAIN_PURCHASE_REGISTRATION_AMOUNT))} 더한 금액)`,
  `${HOMEPAGE_MAKE_PRODUCT_NAME}: ${won(HOMEPAGE_MAKE_PRODUCT_AMOUNT)}(부가세 포함, 홈페이지 하나에 한 번. 도메인 1년과 수정 ${HOMEPAGE_MAKE_FIX_COUNT}회 포함. ${SALE_FROM}부터 판매)`,
  `${HOMEPAGE_CARE_PRODUCT_NAME}: ${won(HOMEPAGE_CARE_PRODUCT_AMOUNT)}(부가세 포함, ${HOMEPAGE_CARE_DAYS}일 동안 수정 ${HOMEPAGE_CARE_FIX_COUNT}회, 자동 결제 없음. ${SALE_FROM}부터 판매)`,
];
/*
 * AI 수정 토큰 — 오픈 범위(2026-10-08)에서 새로 팔지 않는다. 그래서 판매 목록(PRODUCT_ITEMS, 사업자 정보의 '판매 사이트 정보')에는
 * 넣지 않고, 약관 '4. 상품, 가격과 결제'에만 이미 충전한 토큰의 가격 기준으로 적는다 — 약관 4·9항과 환불 기준이 토큰을 말하는데
 * 가격이 없었다(2026-10-21 점검).
 */
const TOKEN_PRICE_ITEM = `AI 수정 토큰: 지금은 새로 판매하지 않습니다. 이미 충전한 토큰은 ${tokenCount(TOKEN_PACK_TOKENS)} 토큰 ${won(TOKEN_PACK_AMOUNT)}(부가세 포함) 기준이며, 사용 기간(충전일부터 ${TOKEN_VALIDITY})과 환불은 '9. AI 수정 토큰'을 따릅니다.`;

const DOMAIN_REFUND_ITEMS = [
  "도메인 연결을 완료하기 전에 요청하면 전액 환불합니다.",
  "연결을 완료한 날부터 7일 이내에 요청하면 전액 환불합니다.",
  `그 이후에는 남은 개월 수만큼 월할로 환불합니다. 사용 기간은 결제일부터 계산하며 일부라도 사용한 달은 한 달로 봅니다. 환불 금액은 그 주문의 결제 금액을 기준으로 합니다. 예: 지금 가격 ${won(DOMAIN_PRODUCT_AMOUNT)}에 3개월 사용 후 요청 → 12개월 중 9개월분 ${won(DOMAIN_REFUND_EXAMPLE)}.`,
  "환불 수수료는 받지 않습니다. 환불하면 해당 도메인 연결과 호스팅이 종료됩니다.",
  "가비아 등 도메인 등록기관에서 이용자가 직접 구매한 도메인 등록비는 오늘창업이 받은 금액이 아니므로 환불 대상이 아니며, 해당 등록기관의 기준을 따릅니다.",
];

const DOMAIN_PURCHASE_ITEMS = [
  `${DOMAIN_PURCHASE_PRODUCT_NAME} 상품은 이용자가 고른 주소(.com·.kr·.co.kr)를 오늘창업이 이용자 명의로 등록기관에 등록하고, 결제일부터 1년 동안 홈페이지에 연결해 호스팅합니다.`,
  "등록에 필요한 명의자 정보(이름·연락처·주소)는 결제 화면에서 받습니다. .com 은 결제 직후 자동으로 등록하고(보통 몇 분), .kr·.co.kr 은 영업일 1~2일 안에 등록합니다. 결제 전에 보여 드리는 '비어 있음' 확인은 등록소 조회 결과를 옮긴 참고 정보입니다.",
  "등록할 수 없는 주소(이미 등록됨, 등록기관이 거절한 주소 등)로 확인되면 이용자와 다른 주소를 정하거나 전액 환불합니다.",
  "등록한 도메인은 이용자 소유입니다. 환불·해지 뒤에도 도메인은 이용자에게 남으며, 요청하면 등록기관의 이전 절차를 안내합니다.",
  `2년째부터는 같은 상품(${won(DOMAIN_PURCHASE_PRODUCT_AMOUNT)})으로 등록 갱신과 호스팅을 함께 연장합니다. 만료 30일 전부터 갱신할 수 있으며, 갱신하지 않으면 등록기관 기준에 따라 도메인이 만료될 수 있습니다.`,
];

const DOMAIN_PURCHASE_REFUND_ITEMS = [
  "도메인을 등록하기 전에 요청하면 전액 환불합니다.",
  `등록한 뒤에는 결제 금액에서 첫해 등록비 ${withEul(won(DOMAIN_PURCHASE_REGISTRATION_AMOUNT))} 뺀 금액(지금 가격이면 ${won(DOMAIN_PURCHASE_PRODUCT_AMOUNT - DOMAIN_PURCHASE_REGISTRATION_AMOUNT)})에 위 도메인 연결·호스팅 기준(연결 완료 후 7일 이내 전액, 그 뒤 남은 개월 수만큼 월할)을 적용합니다.`,
  "환불하면 홈페이지 연결과 호스팅이 종료되며, 등록한 도메인은 이용자 소유로 남습니다.",
];

/* 홈페이지 제작 · 홈페이지 관리 — 단계와 환불 셈은 lib/landing/homepage-work.ts 와 같다(scripts/rule-homepage-make.test.ts) */
const HOMEPAGE_WORK_ITEMS = [
  `${HOMEPAGE_MAKE_PRODUCT_NAME} 상품은 담당자가 이용자의 사업 정보와 요청사항에 맞춰 홈페이지 하나를 제작하는 상품입니다. 제작 후 수정 ${HOMEPAGE_MAKE_FIX_COUNT}회, 도메인 1년, 네이버·구글 검색 등록 신청 대행을 포함합니다.`,
  `담당자는 결제일부터 ${HOMEPAGE_MAKE_DAYS}일 이내에 홈페이지를 완성하고 이용자에게 알립니다. 결제일은 세지 않으며, 완성을 알린 뒤 요청한 수정에 걸리는 기간은 포함하지 않습니다.`,
  "담당자는 제작하거나 수정하는 동안에만 이용자의 홈페이지 초안을 열어 작업합니다. 제작 중에는 홈페이지를 새로 공개할 수 없습니다.",
  "이용자가 완성된 홈페이지를 확인하고 공개하면 제작이 완료된 것으로 봅니다. 수정은 공개하기 전에 요청합니다.",
  "수정 1회는 이용자가 한 번에 모아 보낸 글·사진·색·배치 수정 요청 한 건입니다. 예약이나 결제 같은 기능을 새로 개발하는 작업은 포함하지 않습니다.",
  `도메인은 공개한 뒤 이용자가 신청하며(.com·.kr·.co.kr), 이용자 명의로 등록하고 등록한 날부터 1년 동안 홈페이지에 연결해 호스팅합니다. 등록할 수 없는 도메인이면 다른 도메인을 신청할 수 있습니다. 2년째부터는 위 ${DOMAIN_PURCHASE_PRODUCT_NAME} 상품으로 연장합니다.`,
  "네이버·구글 검색 등록은 신청을 대행하는 것입니다. 검색 결과에 나오는 시기와 순서는 네이버·구글이 정하며 오늘창업이 보장하지 않습니다.",
  `${HOMEPAGE_CARE_PRODUCT_NAME} 상품은 홈페이지 제작으로 제작한 홈페이지에 ${HOMEPAGE_CARE_DAYS}일 동안 수정 ${HOMEPAGE_CARE_FIX_COUNT}회를 제공합니다. 자동으로 결제되지 않습니다. 끝나기 ${HOMEPAGE_CARE_RENEW_DAYS}일 전부터 연장 결제할 수 있고, 이때 종료일부터 ${HOMEPAGE_CARE_DAYS}일이 더해집니다. 사용하지 않은 수정 횟수는 다음 기간으로 이월되지 않습니다.`,
];
const HOMEPAGE_WORK_REFUND_ITEMS = [
  `${HOMEPAGE_MAKE_PRODUCT_NAME}: 공개하기 전에 요청하면 전액 환불합니다. 담당자가 제작한 내용은 회수하고 제작 전 상태로 되돌립니다.`,
  `${HOMEPAGE_MAKE_PRODUCT_NAME}: 공개한 뒤에는 이용자에게 맞춘 제작이 완료된 것이므로 제작비는 단순 변심으로 환불하지 않습니다(전자상거래법 제17조 제2항). 다만 도메인을 아직 등록하지 않았으면 도메인 비용 ${withEul(won(HOMEPAGE_MAKE_ADDRESS_AMOUNT))} 환불하고, 등록한 뒤에는 연결·호스팅 비용(${won(DOMAIN_PRODUCT_AMOUNT)})을 위 도메인 연결·호스팅 기준에 따라 등록일부터 계산해 환불합니다.`,
  `${HOMEPAGE_CARE_PRODUCT_NAME}: 관리 기간 안에 요청하면 사용하지 않은 수정 횟수만큼 환불합니다(사용하지 않았으면 전액, ${HOMEPAGE_CARE_FIX_COUNT}회를 모두 사용했으면 환불 없음). ${HOMEPAGE_CARE_DAYS}일이 지나면 환불하지 않습니다.`,
  "약속한 내용과 다르게 제작했거나 수정하지 않은 경우에는 다시 수정하거나 환불합니다. 환불 수수료는 받지 않습니다.",
];

const TOKEN_REFUND_ITEMS = [
  `충전한 토큰은 충전일부터 ${TOKEN_VALIDITY} 동안 해당 홈페이지에서 사용할 수 있습니다. 먼저 충전한 토큰부터 차감하며, 유효기간이 지난 토큰은 소멸합니다.`,
  "인공지능이 실제로 결과를 만든 경우에만 사용한 만큼 차감하며, 실패한 요청은 차감하지 않습니다.",
  "충전일부터 7일 이내이고 사용하지 않았다면 전액 환불합니다.",
  `일부 사용했거나 7일이 지났다면, 유효기간 안에서 남은 토큰 비율만큼 환불합니다(원 단위 미만 버림). 예: ${tokenCount(TOKEN_PACK_TOKENS)} 중 ${tokenCount(TOKEN_REFUND_EXAMPLE_LEFT)} 남음 → ${won(TOKEN_REFUND_EXAMPLE)}.`,
  "환불 수수료는 받지 않습니다. 유효기간이 지나 소멸한 토큰은 환불 대상이 아닙니다.",
];

/** 아직 비어 있는 사업자 정보 값 — 사업자 정보 화면과 첫 화면 바닥글이 같은 말을 쓴다 */
export const LEGAL_PENDING_TEXT = "정식 출시 전 입력 예정";
function shown(value: string, fallback = LEGAL_PENDING_TEXT) {
  return value.trim() || fallback;
}

/*
 * 처리 국가 — 운영 설정에 'usa, singapore'처럼 영어·약어로 들어가 있어도 공개 문서에는 한국어 나라 이름으로 적는다(점검 2026-11-16).
 * 모르는 이름은 적힌 그대로 둔다.
 */
const COUNTRY_NAMES: Record<string, string> = {
  usa: "미국", us: "미국", "u.s.": "미국", "u.s.a.": "미국", "united states": "미국", "united states of america": "미국", america: "미국",
  singapore: "싱가포르", sg: "싱가포르",
  korea: "대한민국", "south korea": "대한민국", "republic of korea": "대한민국", kr: "대한민국", kor: "대한민국", 한국: "대한민국",
  japan: "일본", jp: "일본", germany: "독일", de: "독일", ireland: "아일랜드", ie: "아일랜드", netherlands: "네덜란드", nl: "네덜란드",
  france: "프랑스", fr: "프랑스", "united kingdom": "영국", uk: "영국", gb: "영국", canada: "캐나다", ca: "캐나다",
  australia: "호주", au: "호주", india: "인도", in: "인도", "hong kong": "홍콩", hk: "홍콩", taiwan: "대만", tw: "대만",
  eu: "유럽연합", "european union": "유럽연합",
};
export function countryNamesKo(value: string): string {
  const names = value.split(/\s*[,·/]\s*/).map((part) => part.trim()).filter(Boolean).map((part) => COUNTRY_NAMES[part.toLowerCase()] ?? part);
  return [...new Set(names)].join(", ");
}

/*
 * AI 국외 이전 고지 — 한 자료(2026-12-04). 첫 대화 전 동의 카드(components/ai-consent)와 '인공지능 및 국외 처리 안내' 3절,
 * 개인정보처리방침 5절(국외 이전)의 AI 줄이 모두 이 자료에서 나온다. 카드와 방침이 어긋나지 않게 문구를 여기서만 고친다.
 * 문구를 바꾸면 lib/consent/ai-routes.ts 의 AI_CONSENT_VERSION 을 올린다(손님에게 다시 묻는다) — 규칙 시험 scripts/ai-transfer-consent.test.ts 가 지문으로 막는다.
 *
 * 받는 곳은 운영에서 손님 자료가 실제로 갈 수 있는 업체를 모두 적는다(코드 근거):
 *   Anthropic — 기본 글쓰기 · 대화 · 대행(lib/llm/config.ts singleTextProvider · resolveTextLLMConfig, lib/talk/server.ts, lib/agent/run/claude-brain.ts)
 *   OpenAI   — Anthropic 호출이 실패할 때의 대체(lib/llm/complete.ts envAlternate — 운영에 OPENAI_API_KEY 가 있다, 2026-12-04 비밀값 이름으로 확인),
 *              LLM_TEXT_PROVIDER=openai 로 바꾸거나 Anthropic 열쇠가 없으면 기본 글쓰기 · 교차 다듬기(lib/llm/config.ts). 로고 그림(/api/brand)은 운영에서 닫혀 있다
 * 나라는 업체마다 이 표에 적은 확인된 값만 쓴다. 비어 있으면 규칙 시험이 떨어진다(빈 칸을 기본값으로 채우지 않는다).
 */
export const AI_TRANSFER_POLICY_HREF = "/ai-notice#ai-transfer";
/*
 * 2026-12-07 검토: 대화에 붙인 사진 · 파일(lib/talk/attach.ts — 그 차례 AI 에게 한 번), 웹 검색의 검색어(Anthropic 서버 도구 — lib/talk/web-search-server.ts),
 * 휴대폰 안 브라우저에서 읽은 화면 글(lib/agent/device/page-agent.ts read — 비밀 칸 값은 지움), 예약한 일 · 먼저 하는 제안 · 기억 정리(이용자가 누르지 않아도 정해진 때 — lib/schedule)를 더했다.
 */
export const AI_TRANSFER_AGENT_ITEMS = "대화 내용, 대화에 붙인 사진 · 파일(동영상은 기기에서 뽑은 장면 사진), 웹 검색을 할 때의 검색어, 맡긴 일의 목표, 신청서에 넣을 사업 정보, 작업 중 서버 브라우저 화면 그림과 휴대폰 안 브라우저에서 읽은 화면 글(그 사이트 화면에 보이는 이용자 정보 포함, 비밀번호 · 본인확인 정보를 넣은 칸의 값은 제외)";
export const AI_TRANSFER_AGENT_PURPOSE = "대화 답변, 웹 검색, 대행 중 다음 동작 선택, 예약한 일 실행과 기억 정리";
/** 이용자가 누르지 않아도 보내는 때 — 처리방침 '시기와 방법'에 덧붙인다(운영 설정 칸과 따로, 코드 사실) */
export const AI_TRANSFER_UNATTENDED = "이용자가 예약한 일, 먼저 하는 제안과 대화 기억 정리는 이용자가 화면을 열어 두지 않아도 정해진 때에 같은 방법으로 보냅니다.";
export const AI_TRANSFER_WORK_SERVER = { to: "오늘창업 작업 서버(대행 기능의 서버 브라우저)", country: "대한민국 서울", line: "국외 이전이 아니에요. 대행할 때 사이트를 여는 서버예요." } as const;
/** 업체 표 — 받는 곳 · 나라 · 연락처 · 이 업체로 가는 경우. 나라는 확인된 값만(빈 칸 금지) */
export const AI_TRANSFER_RECIPIENTS = [
  { id: "anthropic", to: "Anthropic, PBC", country: "미국", contact: "privacy@anthropic.com(국내대리인 Anthropic Korea, Limited, 02-734-0940, anthropic_privacy@kimchang.com)", when: "기본 글쓰기 · 대화 · 대행" },
  { id: "openai", to: "OpenAI, L.L.C.", country: "미국", contact: "dsar@openai.com", when: "Anthropic 호출이 실패할 때 대신 글쓰기 · 조사" },
] as const;
/** 동의하지 않아도 AI 없이 할 수 있는 것 — 카드의 '동의하지 않음' 안내 */
export const AI_FREE_ACTIONS: readonly string[] = [
  "내 사업 정보와 계획서 글을 직접 쓰고 수정하기",
  "이미 만든 계획서 · 홈페이지 보기와 다운로드",
  "결제 · 환불 · 계정 관리와 고객센터 문의",
];
export type AiTransferRow = { id: string; to: string; country: string; contact: string; when: string; items: string; purpose: string; retention: string };
export type AiTransferNotice = { rows: AiTransferRow[]; workServer: typeof AI_TRANSFER_WORK_SERVER; refusal: string; freeActions: readonly string[]; policyHref: string };

export function aiTransferNotice(settings: PlatformLegalSettings): AiTransferNotice {
  const items = `${settings.overseasTransferredData}. 대화 · 대행을 쓰면 ${AI_TRANSFER_AGENT_ITEMS}`;
  const purpose = `${settings.overseasPurpose}, ${AI_TRANSFER_AGENT_PURPOSE}`;
  return {
    rows: AI_TRANSFER_RECIPIENTS.map((vendor) => ({ ...vendor, items, purpose, retention: settings.overseasRetention })),
    workServer: AI_TRANSFER_WORK_SERVER,
    refusal: settings.overseasRefusalImpact,
    freeActions: AI_FREE_ACTIONS,
    policyHref: AI_TRANSFER_POLICY_HREF,
  };
}

/*
 * 홈페이지 AI 사진 · 로고 만들기의 국외 이전(2026-12-17 사장님 결정) — 위 AI 국외 이전 고지(Anthropic · OpenAI)와 따로 둔다.
 * 가입 때 · 첫 AI 기능 때 묻지 않고, 손님이 홈페이지 만들기 화면에서 AI 사진을 처음 만들 때 그 화면의 시트로만 동의를 받는다
 * (components/homepage-photo-consent/PhotoConsentSheet.tsx · 기록 lib/consent/photo-consent.ts). 그래서 AI_TRANSFER_RECIPIENTS · AI_CONSENT_VERSION 은 건드리지 않는다.
 * 시트 네 줄과 처리방침 5절의 한 줄이 이 자료 하나에서 나온다. 이 글을 바꾸면 lib/consent/photo-consent.ts 의 HOMEPAGE_PHOTO_CONSENT_VERSION 을 올린다.
 * 코드 근거:
 *   받는 곳   lib/artifacts/image.ts geminiImageEngine(구글 그림 API) — lib/landing/ai-photos-config.ts homepageImageEngine 이 고른다
 *   보내는 것 lib/landing/ai-photos.ts photoPrompt — 영어 틀 글 + 업종을 나타내는 영어 말(INDUSTRY_EN 표) + 한국어 장면 설명(대표 · 메뉴 · 카드 · 분위기 · 로고 도형과 색).
 *             장면 설명은 글 채우기 AI 가 계획서로 쓴 것이고(lib/landing/ai-fill.ts photos), 알고 있는 상호 · 대표자 이름, 연락처 · 주소 · 숫자열 모양에 걸린 줄은 비운다(sanitizeScene) — 글자 맞추기라 줄임말 · 다른 표기 · 꼬리표 없는 사람 이름은 남을 수 있다.
 *             title 은 빈 값. 사진 파일 · 계정 정보는 보내지 않는다
 *   보관      코드에 구글 쪽 보관 기간을 정하는 값이 없다 — 날수를 적지 않고 구글의 약관 · 정책에 따른다고만 적는다(전문가 · 구글 약관 확인 필요)
 * 규칙 시험: scripts/homepage-photo-consent.test.ts ⑥
 */
export const HOMEPAGE_PHOTO_POLICY_HREF = "/plan/info?doc=privacy";
export const HOMEPAGE_PHOTO_TRANSFER = {
  to: "Google LLC",
  country: "미국",
  /* 2026-12-18 사장님 — AI 시안 그리기와 동의를 하나로 묶었다(①을 더했다. ②는 예전 글 그대로) */
  items: "① 홈페이지 시안을 그릴 때: 홈페이지에 들어갈 글(가게 이름, 메뉴 이름과 가격, 소개 · 안내 글, 후기, 주소, 영업시간, 자주 묻는 질문)과 업종을 나타내는 말, 시안의 색과 배치. 전화번호 칸은 빼고 보내며, 글 속에 섞인 번호도 자동으로 지우지만 자동으로 지우는 것이라 일부가 남을 수 있습니다. ② 사진 · 로고를 만들 때: 업종을 나타내는 말과, 홈페이지 글을 채울 때 가게 설명을 바탕으로 AI가 쓴 사진 · 로고 장면 설명 글. 가게 이름 · 연락처 · 주소 · 대표자 이름이 든 부분은 보내기 전에 자동으로 걸러 내지만, 자동으로 걸러 내는 것이라 일부가 남을 수 있습니다.",
  purpose: "홈페이지 시안 그리기 · 사진 · 로고 만들기",
  retention: "보낸 글은 시안 · 사진 · 로고를 만드는 데 쓰이며, Google이 보관하는 기간은 Google의 API 이용 약관과 기본 정책에 따릅니다. 법적 의무가 있으면 더 길어질 수 있습니다. 만든 시안 그림은 고르는 화면에서만 쓰고 오늘창업 저장소에 두며, 시안을 고르거나 홈페이지 · 계정을 지우면 지웁니다.",
} as const;
/** 처리방침 5절(국외 이전)의 한 줄 — 시트와 같은 자료에서 */
export function homepagePhotoTransferPolicyLine(): string {
  const row = HOMEPAGE_PHOTO_TRANSFER;
  return `${row.to}(홈페이지 AI 시안 · 사진 · 로고 만들기) / 국가: ${row.country} / 항목: ${row.items} / 시기·방법: 이용자가 홈페이지 AI 시안 · 사진 만들기를 쓸 때 암호화된 통신망으로 전송 / 목적: ${row.purpose} / 보유: ${row.retention} 이 이전은 이용자가 홈페이지 AI 사진 만들기를 쓰면서 그 화면에서 따로 동의한 경우에만 이루어집니다. 동의하지 않아도 홈페이지는 그대로 만들 수 있고, 동의는 ‘내 계정’의 동의 목록에서 언제든 철회할 수 있습니다.`;
}

/** 처리방침에 쓰는 줄 — 카드와 같은 자료에서 */
export function aiTransferPolicyLines(settings: PlatformLegalSettings): { policy: string; detail: string[] } {
  const notice = aiTransferNotice(settings), timing = `${settings.overseasTimingAndMethod.trim().replace(/\.$/, "")}. ${AI_TRANSFER_UNATTENDED}`;
  return {
    // 처리방침 5절의 한 줄 — 다른 업체 줄처럼 다섯 항목(받는 곳 · 연락처, 나라, 항목, 시기 · 방법, 목적 · 보유)과 거부 방법을 본문에 다 적는다(제28조의8 ②). 동의 화면 · 안내와 같은 자료
    policy: `인공지능 — ${notice.rows.map((row) => `${row.to}(${row.contact}): ${row.when}`).join(" / ")} / 국가: ${[...new Set(notice.rows.map((row) => row.country))].join(", ")} / 항목: ${notice.rows[0]?.items ?? ""} / 시기·방법: ${timing} / 목적: ${notice.rows[0]?.purpose ?? ""} / 보유: ${notice.rows[0]?.retention ?? ""} / 거부 방법과 영향: ${settings.overseasRefusalImpact} 동의는 ‘내 설정’에서 언제든 철회할 수 있습니다.`,
    detail: [
      ...notice.rows.flatMap((row) => [
        `이전받는 자: ${row.to} — ${row.when}`,
        `연락처: ${row.contact}`,
        `처리 국가: ${row.country}`,
      ]),
      `이전 항목: ${notice.rows[0]?.items ?? ""}`,
      `목적: ${notice.rows[0]?.purpose ?? ""}`,
      `시기와 방법: ${timing}`,
      `보관 기준: ${notice.rows[0]?.retention ?? ""}`,
      `${notice.workServer.to}: ${notice.workServer.country} — ${notice.workServer.line}`,
      "동의: 로그인·가입 화면이나 처음 AI 기능을 쓰기 전 화면에서 동의를 받으며, 동의 전에는 어떤 내용도 인공지능 사업자에게 보내지 않습니다. 동의는 ‘내 설정’에서 언제든 철회할 수 있고, 철회하면 진행 중인 대행 작업도 멈춥니다.",
      `거부 방법과 영향: ${settings.overseasRefusalImpact}`,
    ],
  };
}

/** 도로명 주소의 건물번호 앞 띄어쓰기 — '독막로6길9' → '독막로6길 9'(도로명 주소 표기). 이미 띄어 쓴 주소는 그대로 */
export function formatRoadAddress(value: string): string {
  return value.replace(/([가-힣0-9])(로|길)(\d+(?:-\d+)?)(?=$|[\s,(])/g, "$1$2 $3");
}

function businessDocument(settings: PlatformLegalSettings, options: LegalDocumentOptions = {}): LegalDocument {
  const mailOrderStatus = mailOrderStatusLabels[settings.mailOrderStatus];
  const supportChannels = [settings.supportPhone, settings.supportEmail].filter((value) => value.trim()).join(" / ");
  return {
    title: "사업자·통신판매 정보",
    summary: "오늘창업을 운영하고 온라인으로 디지털 결과물과 홈페이지 제작 서비스를 제공하는 판매자 정보입니다.",
    effectiveDate: settings.policyEffectiveDate,
    sections: [{
      title: "판매자 정보",
      items: [
        `상호 또는 운영자명: ${shown(settings.operatorName)}`,
        `대표자: ${shown(settings.representativeName)}`,
        `사업자등록번호: ${shown(settings.businessRegistrationNumber)}`,
        `통신판매업 상태: ${mailOrderStatus}`,
        settings.mailOrderStatus === "reported"
          ? `통신판매업 신고번호: ${shown(settings.mailOrderSalesNumber)}`
          : settings.mailOrderStatus === "exempt"
            ? `신고 면제 근거: ${shown(settings.mailOrderExemptionReason)}`
            : "통신판매업 신고번호: 신고 완료 후 표시",
        `사업장 주소: ${shown(formatRoadAddress(settings.businessAddress))}`,
        `고객 문의: ${supportChannels || "고객센터"}`,
        `인터넷 도메인 이름: ${shown(settings.internetDomainName)}`,
        `호스팅서비스 제공자: ${shown(settings.hostingProvider)}`,
        `호스트서버 소재지: ${shown(settings.hostServerLocation)}`,
      ],
    }, {
      title: "판매 사이트 정보",
      items: [
        "판매 방식: 인터넷",
        // 오픈 범위(2026-10-08): AI 수정 토큰은 팔지 않는다(이미 산 토큰의 환불 기준은 아래 그대로)
        "취급 품목: 홈페이지 도메인 연결·호스팅, 홈페이지 제작·관리(사업계획서와 홈페이지 만들기는 무료)",
        ...PRODUCT_ITEMS,
        `결제 방법: ${paymentMethods(options)}`,
        `서비스 제공 시기: ${settings.serviceSupplyTiming}`,
      ],
    }, {
      title: "취소·환불 확인",
      paragraphs: [
        settings.refundBeforeSupply,
        settings.refundAfterSupply,
        "홈페이지 제작은 공개하기 전에 전액 환불합니다. 도메인 연결·호스팅, 홈페이지 관리와 AI 수정 토큰은 남은 기간·수량에 따라 환불하며, 자세한 기준은 ‘취소·환불 기준’에서 확인할 수 있습니다.",
      ],
    }],
  };
}

/** 개인정보처리방침 변경 이력 (최신이 위). 방침 본문을 바꾸면 여기에 한 줄 추가한다. */
export const PRIVACY_POLICY_HISTORY = [
  { date: "2027-01-12", summary: "홈페이지 제작·홈페이지 관리(선택 상품)의 수집 항목 추가 — 휴대폰 번호, 요청사항과 수정 요청 내용. 도메인 명의자 정보를 홈페이지 화면에서도 받음. 메뉴·항목 이름을 화면에 쓰는 말로 맞춤(내용은 같음)" },
  { date: "2027-01-07", summary: "인공지능 사업자(Anthropic·OpenAI)의 연락처·항목·시기와 방법·목적·보유 기간을 이 방침 본문에도 적음(내용은 ‘인공지능 및 국외 처리 안내’와 같음)" },
  { date: "2026-12-18", summary: "홈페이지 AI 시안 그리기(선택) 추가 — Google LLC(미국)에 보내는 항목에 홈페이지 글(가게 이름·메뉴와 가격·소개 글·주소·영업시간, 전화번호 제외)을 더하고, 시안 그림 보관 기준(고르거나 홈페이지를 지우면 삭제) 추가. 사진 동의와 하나로 묶어 다시 동의를 받음" },
  { date: "2026-12-17", summary: "홈페이지 AI 사진 · 로고 만들기(선택)의 국외 이전 추가 — 받는 곳 Google LLC(미국), 이용자가 이 기능을 쓰면서 따로 동의한 경우에만 이전" },
  { date: "2026-12-09", summary: "사무실 계약 신청·세무사 상담 신청의 처리 항목·보유 기간·제3자 제공 추가" },
  { date: "2026-12-09", summary: "서명 링크(서명할 사람 이름·서명 그림·접속 IP·기기 정보·시각·문서)의 처리 항목·보유 기간 추가" },
  { date: "2026-12-09", summary: "문자·알림톡 보내기(이용자가 연결한 문자 업체에 승인한 받는 번호·글 전달, 알리고는 회사 중계 서버 경유) 추가" },
  { date: "2026-12-08", summary: "큰 일·기다림, 업무 가르치기, 친구, 앱 설정·캐릭터·놀이 기록의 처리 항목·보유 기간 추가" },
  { date: "2026-12-07", summary: "AI 비서 대화 기록, 사진·파일 첨부, 기억, 대신 하기(대행), 로그인 정보 맡기기(금고), 예약한 일, 연결한 서비스, 알림의 처리 항목·보유 기간·국외 이전 추가. 쓰지 않는 'API 키 직접 연결' 항목 삭제" },
  { date: "2026-10-14", summary: "아이폰·안드로이드 앱의 애플 로그인 수집 항목, 앱 안 결제(App Store·Google Play) 기록과 Google Play 결제 확인을 위한 국외 이전 추가" },
  { date: "2026-10-08", summary: "홈페이지 방문자에게 보내던 접수 확인 문자 중단(방문자 휴대폰 번호는 홈페이지 운영자 전달에만 사용)" },
  { date: "2026-10-06", summary: "도메인 명의자 정보를 결제 화면에서 받고, .com 도메인 등록기관 Cloudflare(미국) 국외 이전 추가. 결제 완료 안내 문자(선택 휴대폰), 세금 신고 마감·도메인 연결 문자, 홈페이지 문의자 이름·연락처의 운영자 문자 전달과 방문자 접수 확인 문자 추가" },
  { date: "2026-10-05", summary: "결제 수단을 신용·체크카드로 한정하고, 계좌이체 관련 항목은 이전 주문의 처리 기준으로 정리" },
  { date: "2026-10-01", summary: "홈페이지 문의·주간 리포트 문자 알림(선택)의 휴대폰 번호 수집과 문자 발송 수탁사(알리고) 추가" },
  { date: "2026-09-30", summary: "도메인 구매 대행(선택 상품)의 수집 항목과 도메인 등록기관 제공 추가" },
  { date: "2026-09-28", summary: "신용카드 결제(나이스페이먼츠)와 이메일 발송(Resend) 수탁사, 소셜 로그인 수집 항목, 법정 보존기간, 국외 이전 세부 항목, 권익침해 구제 방법과 변경 이력 추가" },
  { date: "2026-07-23", summary: "맞춤 디지털 결과물 제공 시점과 결제·환불 처리 정보 정비" },
];

/*
 * AI 비서 · 대행 · 금고에서 다루는 정보(2026-12-07 검토) — 코드로 확인한 사실만 적는다.
 *   대화 기록: 서버 대화 기록(운영 TALK_HISTORY_ENABLED=1, wrangler.jsonc) · 마지막 말로부터 RETENTION_DAYS.talkHistory 일(lib/talk/history.ts keepDays) · 탈퇴 때 삭제(lib/account-delete.ts)
 *   첨부: 어디에도 남기지 않고 그 차례 AI 에게 한 번, 기록에는 이름 · 종류 · 크기만(lib/talk/attach.ts)
 *   금고: AES-256-GCM 봉투 암호화(lib/agent/vault-sealed/crypto.ts) · 카드 번호 · 주민등록번호 자리 없음(vault.ts) · 카드는 이름표만(lib/vault-info/actions.ts)
 *         마지막으로 쓴 때(안 썼으면 맡긴 때)부터 RETENTION_DAYS.vault 일이 지나면 쓰지 않고 지움(vaultRowExpired · liveVaultRows) · 정부 사이트 로그인 상태는 받지 않음(lib/agent/run/site-policy.ts)
 *   대행: 작업 서버에는 가명 + '내 사업 정보' 칸만(이름 · 주민번호 · 연락처 · 이메일 자리 없음 — HANDOFF 13장, lib/agent/types.ts)
 *   알림: Apple(APNs) · Google(FCM) · 웹 푸시(lib/push)
 * 기억 · 예약 실행 기록 · 제안 · 알림 기록의 날 수(lib/retention/rules.ts)는 청소 스위치(RETENTION_PURGE_ENABLED)가 운영에서 켜졌는지 확인한 뒤에 적는다 — 그 전에는 '탈퇴할 때까지'.
 */
const AGENT_PRIVACY_ITEMS = [
  `대화(AI 비서): 이용자가 쓴 말, AI의 답과 대화에서 만든 결과물 - 답변, 이어서 대화하기와 지난 대화 찾기. 이 기기에 저장하고, 서버 대화 기록에도 마지막 말로부터 ${RETENTION_DAYS.talkHistory}일 동안 보관합니다. 대화에 적은 주민등록번호·카드 번호·비밀번호 모양의 값은 저장할 때 가립니다.`,
  "대화에 붙인 사진·파일: 그 말에 대한 답을 만들 때 인공지능에 한 번 보내고 서버에 저장하지 않습니다. 대화 기록에는 파일 이름·종류·크기만 남습니다.",
  "기억: 대화에서 정리한 사업 정보와 이용자가 기억해 달라고 한 내용 - 다음 대화에서 같은 것을 다시 묻지 않기 위해. 대화에서 지우라고 하거나 회원 탈퇴하면 지웁니다.",
  "대신 하기(대행): 맡긴 일의 목표, 신청서에 넣을 사업 정보(상호·업종·주소 등), 진행 기록과 승인 카드에 보인 값, 작업 중 사이트 화면 - 이용자가 맡긴 일을 사이트에서 대신 진행. 작업 서버에는 계정 번호 대신 가명을 보내며, 주민등록번호·카드 번호·비밀번호는 대행이 입력하지 않습니다(이용자가 직접 넣습니다).",
  "로그인 정보 맡기기(금고, 선택): 이용자가 맡긴 사이트 로그인 상태(쿠키), 아이디·비밀번호, 2단계 인증 키, 앱 비밀번호·API 키, 본인확인 정보(이름·생년월일·휴대폰 번호), 주소·전화번호, 카드 이름표(이름·카드사·끝 4자리) - 이용자가 맡긴 일에서 그 사이트에 로그인하고 칸을 채우기. 항목마다 암호화(AES-256)해 보관하고, 카드 번호·유효기간·CVC와 주민등록번호는 받지 않습니다. 정부·공공기관 사이트의 로그인 상태는 맡지 않습니다.",
  "예약한 일·먼저 하는 제안: 예약 내용, 실행 기록, 앱 안 알림과 제안 기록 - 이용자가 정한 때에 일을 실행하고 결과를 알리기.",
  "연결한 서비스(선택): 이용자가 허락한 외부 서비스의 접근 토큰(암호화 보관)과 연결 사용 기록 - 이용자가 맡긴 일에서 그 서비스를 쓰기. 연결을 끊으면 그 서비스에 토큰 철회를 요청하고 토큰을 지웁니다.",
  "사무실 계약 신청·세무사 상담 신청(선택): 이름, 휴대폰 번호, 이메일(사무실 신청만), 업종, 지역, 신청서에 고른 칸(사업자 유형·계약 기간·시작일·원하는 일·과세 유형·연매출 구간·직원 수 구간·지금 상황·하고 싶은 말), 동의한 시각 - 신청 연락, 사무실 업체 또는 세무사 연결.",
  "서명 링크(선택): 서명을 요청한 이용자와 서명한 사람의 이름, 서명 그림(손으로 그린 선), 접속 IP, 기기 정보(브라우저 정보), 열람·서명·거절 시각, 서명할 문서(PDF와 그 지문), 거절했다면 고른 사유 - 서명 요청과 서명 사실 기록, 서명본(원본과 전자서명 확인서) 만들기, 분쟁이 생겼을 때 누가 언제 서명했는지 확인하기. 서명한 사람의 정보는 서명 화면에서 안내하고 동의를 받은 뒤 받습니다.",
  "알림(선택): 알림을 켠 기기의 알림 주소(앱 알림 토큰·웹 알림 구독 정보)와 마지막 접속 시각 - 맡긴 일이 끝나거나 확인이 필요할 때 알리기.",
  "큰 일·기다림: 이름 붙인 큰 일의 계획·진행 기록·결과, 기다려 달라고 한 조건(지켜볼 화면·정한 시각)과 확인 기록 - 맡긴 일을 이어서 하고 때가 되면 알리기. 큰 일의 글은 저장할 때 개인정보 모양의 값을 가립니다.",
  "업무 등록(선택): 이용자가 한 번 보여 준 작업에서 누른 버튼·칸의 이름, 사이트 주소, 칸에 넣은 값(가린 뒤 짧게) - 같은 일을 하는 절차 초안 만들기. 비밀번호 칸의 값과 화면 그림은 남기지 않으며, 초안은 이용자가 확정해야 쓰입니다.",
  "친구(선택): 친구 요청·초대 때 적은 이름(40자까지), 요청·친구·막음 상태, 사람마다 정한 공개 범위와 '이 사람에게 말하지 말 것' 한 마디 - 계정끼리 친구 맺기와 막기. 친구에게는 이용자가 적은 이름이 보이며, 이메일·전화번호는 두지 않고 '말하지 말 것'은 상대에게 보이지 않습니다.",
  "앱 설정·캐릭터·놀이 기록: 화면 언어, 탭 순서, 사업별 알림 끄기, 연결별 권한, AI 캐릭터의 이름·모양·색, 레벨·경험치·젤리와 대화·통화 횟수 합계 - 이용자가 고른 대로 앱을 보여 주기.",
  "이용 한도: 계정별 하루 대화 수·맡긴 일 시작 수 - 하루 이용 한도 적용과 남은 횟수 표시.",
];

const AGENT_RETENTION_ITEMS = [
  `서버 대화 기록: 마지막 말로부터 ${RETENTION_DAYS.talkHistory}일이 지나면 지우며, 회원 탈퇴 때 모두 지웁니다.`,
  `금고에 맡긴 로그인 정보: 마지막으로 쓴 때(쓴 적이 없으면 맡긴 때)부터 ${RETENTION_DAYS.vault}일이 지나면 더는 쓰지 않고 지웁니다. 이용자는 언제든 연결을 끊어 바로 지울 수 있고, 회원 탈퇴 때 모두 지웁니다.`,
  "기억, 예약 실행 기록, 제안·알림 기록, 연결 사용 기록, 알림 기기 정보, 큰 일·기다림 기록, 업무 등록 초안, 친구 관계, 앱 설정·캐릭터·놀이 기록: 이용자가 지우거나 회원 탈퇴할 때까지 보관합니다.",
  "사무실 계약 신청·세무사 상담 신청 기록: 처리가 끝난 날부터 1년 보관하며, 회원 탈퇴 때 바로 지웁니다.",
  "서명 링크의 서명 요청·서명 기록·서명본: 요청한 이용자가 회원 탈퇴할 때까지 보관하며, 길어도 요청을 만든 날부터 5년을 넘기지 않습니다. 서명한 사람은 문의로 요청 번호(SL-로 시작)를 알려 주시면 확인한 뒤 지웁니다.",
  "인공지능 사용량 기록(내용 없이 사용량·모델·걸린 시간과 가명 식별값): 비용 정산을 위해 회원 탈퇴 뒤에도 사람과 이어지지 않는 상태로 남을 수 있습니다.",
  "결제·환불 기록: 회원 탈퇴 뒤에도 아래 법정 기간 동안 계정과 분리해 보관합니다.",
];

/** 관계 법령에 따른 보존 기간 */
const LEGAL_RETENTION_ITEMS = [
  "계약 또는 청약철회 등에 관한 기록: 5년 (전자상거래 등에서의 소비자보호에 관한 법률)",
  "대금결제 및 재화 등의 공급에 관한 기록: 5년 (같은 법)",
  "소비자의 불만 또는 분쟁처리에 관한 기록: 3년 (같은 법)",
  "표시·광고에 관한 기록: 6개월 (같은 법)",
  "세법상 거래 증빙 서류: 5년 (국세기본법)",
  "서비스 접속 기록(로그인 기록, IP 주소 등): 3개월 (통신비밀보호법)",
];

/** 국외 이전 — 개인정보 보호법 제28조의8 고지 항목(이전받는 자·연락처, 국가, 항목, 시기·방법, 목적·보유기간, 거부 방법) */
/*
 * 관리자 화면의 '기반 서비스 이전받는 자·처리 내용'이 비어 있거나 기본값 그대로면 업체별로 연락처·항목을
 * 나눠 적은 기존 고지 문구를 쓴다. 저장된 설정 대부분이 기본값을 그대로 담고 있으므로, 기본값과 같을 때도
 * '수정하지 않음'으로 봐야 관리자가 직접 고치기 전까지 공개 방침 문구가 바뀌지 않는다.
 */
function editedInfrastructureText(value: string, defaultValue: string) {
  const trimmed = value.trim();
  return trimmed && trimmed !== defaultValue.trim() ? trimmed : null;
}

function infrastructureTransferItems(settings: PlatformLegalSettings, infraCountries: string) {
  const recipients = editedInfrastructureText(settings.infrastructureRecipients, defaultPlatformLegalSettings.infrastructureRecipients);
  const details = editedInfrastructureText(settings.infrastructureProcessingDetails, defaultPlatformLegalSettings.infrastructureProcessingDetails);
  if (recipients || details) {
    // 한쪽만 고쳤으면 다른 쪽은 기본 문구로 채워 이전받는 자·처리 내용이 빠지지 않게 한다
    return [
      `${recipients ?? defaultPlatformLegalSettings.infrastructureRecipients} / 국가: ${infraCountries} / 항목: 계정 정보, 프로젝트 입력, 주문·결제 기록, 접속 기록, IP 주소, 기기·브라우저 정보, 요청 내용 / 시기·방법: 가입·서비스 이용 시 암호화된 통신망으로 전송·저장 / 처리 내용: ${details ?? defaultPlatformLegalSettings.infrastructureProcessingDetails} / 보유: 이 방침의 보유 기간과 같으며, 접속 기록은 각 사 기본 정책에 따른 로그 보관 기간`,
    ];
  }
  return [
    `Supabase, Inc.(privacy@supabase.com) / 국가: ${infraCountries} / 항목: 계정 정보, 프로젝트 입력, 주문·결제 기록 / 시기·방법: 가입·이용 시 암호화된 통신망으로 저장 / 목적: 로그인·계정 복구, 데이터베이스 운영 / 보유: 이 방침의 보유 기간과 같음`,
    "Cloudflare, Inc.(privacyquestions@cloudflare.com) / 국가: 미국 등 이용자와 가까운 전 세계 Cloudflare 데이터센터 / 항목: 접속 기록, IP 주소, 기기·브라우저 정보, 요청 내용 / 시기·방법: 서비스 접속 시 암호화된 통신망으로 전송 / 목적: 호스팅, 콘텐츠 전송, 보안과 오류 기록 / 보유: Cloudflare 기본 정책에 따른 로그 보관 기간",
  ];
}

function overseasTransferItems(settings: PlatformLegalSettings) {
  const infraCountries = shown(countryNamesKo(settings.infrastructureCountries), "실제 Supabase 프로젝트와 Cloudflare 계약의 처리 지역 확인 후 입력");
  return [
    ...infrastructureTransferItems(settings, infraCountries),
    "Cloudflare, Inc.(도메인 등록, privacyquestions@cloudflare.com) / 국가: 미국 / 항목: .com 도메인 구매 시 명의자 이름·이메일·휴대폰·주소 / 시기·방법: 도메인 구매를 결제하거나 홈페이지 제작의 도메인을 신청한 직후 암호화된 통신망으로 등록 요청 / 목적: 이용자 명의 도메인 등록·관리와 등록기관의 법정 의무 이행 / 보유: 도메인 등록 기간과 등록기관이 정한 기간",
    "Google LLC(Google Play 결제 확인) / 국가: 미국 / 항목: 안드로이드 앱에서 결제한 상품 번호와 구매 토큰 / 시기·방법: 앱 안 결제 직후 암호화된 통신망으로 결제 내역 조회와 사용 처리 요청 / 목적: 결제 확인과 상품 제공 / 보유: Google Play 결제 기록 보관 기준에 따름",
    "Resend, Inc.(support@resend.com) / 국가: 미국 / 항목: 받는 사람 이메일, 메일 본문(결제·서비스 안내, 홈페이지 문의 알림) / 시기·방법: 메일 발송 시 암호화된 통신망으로 전송 / 목적: 서비스 이메일 발송 / 보유: 발송 기록 확인에 필요한 기간",
    aiTransferPolicyLines(settings).policy,
    homepagePhotoTransferPolicyLine(),
    "Apple Inc.(아이폰 앱 알림)·Google LLC(안드로이드 앱 알림)·이용자 브라우저 회사의 알림 서버(웹 알림) / 국가: 미국 등 각 사의 처리 지역 / 항목: 알림 주소(기기 토큰·구독 정보), 알림 제목·본문(맡긴 일의 진행·완료·확인 요청 소식), 계정 식별값 / 시기·방법: 알림을 보낼 때 암호화된 통신망으로 전송 / 목적: 알림 전달 / 보유: 각 사의 알림 전달 기준에 따름. 알림을 끄면 보내지 않습니다.",
    "국외 이전을 원하지 않으면 회원 탈퇴나 해당 기능 미사용으로 이전을 거부할 수 있습니다. 다만 Supabase·Cloudflare는 서비스 운영에 꼭 필요하므로 거부하면 서비스를 이용할 수 없고, 인공지능 생성을 거부하면 맞춤 문장·이미지 생성이 제한됩니다.",
  ];
}

function privacyDocument(settings: PlatformLegalSettings): LegalDocument {
  return {
    title: "개인정보처리방침",
    summary: `${settings.serviceName}은 필요한 개인정보만 수집하고, 이용 목적과 보관 기간을 분명하게 공개합니다.`,
    effectiveDate: settings.policyEffectiveDate,
    sections: [
      {
        title: "1. 처리하는 개인정보와 이용 목적",
        items: [
          "계정(이메일 가입): 이메일, 인증 식별자 - 로그인, 본인 확인, 계정 복구",
          "계정(카카오·구글·애플 로그인): 소셜 계정 식별자, 이메일, 이름(닉네임), 프로필 사진 - 로그인과 본인 확인. 카카오·구글·애플이 이용자의 동의를 받아 전달하는 항목만 받으며, 동의하지 않은 항목은 받지 않습니다. 애플 로그인에서 ‘나의 이메일 가리기’를 고르면 애플이 만든 전달용 이메일만 받습니다.",
          "사업 설계: 경력, 관심사, 예산, 가능한 시간, 지역, 사업 아이디어와 프로젝트 입력 - 맞춤 추천과 결과물 작성",
          "결제(카드): 주문번호, 상품명, 금액·상태, 결제일시, 구매자 이메일, 결제대행사 거래번호와 승인 결과(카드사명, 일부가 가려진 카드번호, 승인번호, 할부 개월) - 결제 확인, 취소·환불과 분쟁 대응. 전체 카드번호, 유효기간, CVC와 카드 비밀번호는 결제대행사(나이스페이먼츠)가 직접 처리하며 오늘창업은 수집·저장하지 않습니다.",
          "결제(앱 안 결제): 주문번호, 상품명, 금액·상태, 결제일시, 구매자 이메일, App Store·Google Play 거래번호와 결제 환경(실결제·시험 결제) - 결제 확인과 상품 제공, 환불·분쟁 대응. 카드번호 등 결제수단 정보는 Apple·Google이 직접 처리하며 오늘창업은 받지 않습니다.",
          "결제(이전 계좌이체 주문): 주문번호, 금액·상태, 입금자명, 연락처, 현금영수증 종류와 발급 식별정보 - 입금 확인, 현금영수증 발급, 취소·환급과 분쟁 대응. 계좌 비밀번호나 인터넷뱅킹 인증정보는 수집하지 않습니다.",
          "도메인 구매 대행(선택): 원하는 주소, 등록 명의자 이름·이메일·연락처·주소 - 이용자 명의 도메인 등록과 갱신. 이 상품의 결제 화면에서 받으며, 홈페이지 제작에 포함된 도메인은 홈페이지 화면에서 받습니다.",
          `${HOMEPAGE_MAKE_PRODUCT_NAME}·${HOMEPAGE_CARE_PRODUCT_NAME}(선택): 휴대폰 번호, 요청사항, 수정 요청 내용 - 담당자의 홈페이지 제작·수정과 그 연락. 담당자는 제작하거나 수정하는 동안에만 홈페이지 초안을 엽니다. 주문 기록과 함께 보관합니다.`,
          "문자 알림(선택): 홈페이지 주인이 등록한 휴대폰 번호와 동의 시각 - 새 홈페이지 문의, 주간 리포트, 세금 신고 마감(7일·1일 전), 도메인 연결 시작 문자 발송. 번호는 홈페이지에 공개하지 않으며, 지우면 문자 알림이 멈춥니다.",
          "결제 안내 문자(선택): 결제 화면에 적은 휴대폰 번호 - 결제 완료 안내 문자 한 번 발송. 주문 기록과 함께 보관하며 다른 용도로 쓰지 않습니다.",
          "문의: 이메일 또는 대화 내용 - 고객 요청 처리",
          "자동 생성 정보: 접속 기록, 쿠키, 기기·브라우저 정보, IP 주소 - 보안, 오류 대응, 부정 이용 방지",
          ...AGENT_PRIVACY_ITEMS,
        ],
      },
      {
        title: "2. 보유 및 이용 기간",
        paragraphs: ["이용 목적을 달성하면 지체 없이 파기합니다. 다만 관계 법령이 보존을 요구하는 정보는 아래 기간 동안 분리 보관한 뒤 파기합니다."],
        items: [
          `계정 정보: ${settings.accountRetention}`,
          `프로젝트 정보: ${settings.projectRetention}`,
          ...AGENT_RETENTION_ITEMS,
          ...LEGAL_RETENTION_ITEMS,
        ],
      },
      {
        title: "3. 개인정보의 제3자 제공",
        paragraphs: ["이용자의 개인정보를 제3자에게 제공하지 않습니다. 다만 이용자가 미리 동의한 경우와 법령에 특별한 규정이 있거나 수사기관 등이 법령에 정한 절차에 따라 요구하는 경우에는 필요한 범위에서 제공할 수 있습니다."],
        items: [
          "도메인 구매 대행을 결제하거나 홈페이지 제작의 도메인을 신청하며 동의한 경우 — 제공받는 자: 도메인 등록기관(.com 은 Cloudflare, Inc.(미국 — 국외 이전 항목 참고), .kr·.co.kr 은 ㈜가비아 등. 실제 등록한 기관은 등록 완료 때 알립니다) / 목적: 이용자 명의 도메인 등록·관리와 등록기관의 법정 의무 이행(도메인 등록정보 관리 등) / 항목: 등록 명의자 이름, 이메일, 연락처, 주소 / 보유: 도메인 등록 기간과 등록기관이 정한 기간. 동의하지 않으면 도메인 구매 대행을 이용할 수 없고, 직접 산 도메인의 연결 상품은 그대로 이용할 수 있습니다.",
          "이용자가 대행을 맡겨 승인한 경우 — 이용자가 고른 사이트(예: 신청·예약 사이트)에 이용자가 승인한 값이 이용자 이름으로 입력·제출됩니다. 이는 이용자 본인의 요청에 따른 전달이며, 그 사이트에서의 처리는 그 사이트의 개인정보처리방침을 따릅니다.",
          "사무실 계약 신청 — 제공받는 자: 이용자가 고른 사무실 업체 / 항목: 이름, 휴대폰 번호, 이메일, 신청서에 고른 칸 / 목적: 계약 안내 / 회사가 이용자에게 연락해 확인한 뒤에 제공하며, 보유 기간은 그 업체의 처리방침을 따릅니다.",
          "세무사 상담 신청 — 제공받는 자: 이용자가 고른 세무사 / 항목: 이름, 휴대폰 번호, 신청서에 고른 칸 / 목적: 세무 상담 / 이용자가 세무사를 고른 뒤에만 제공하며, 회사는 세무사에게서 소개 대가를 받지 않습니다.",
          "문자·알림톡 보내기 — 이용자가 직접 연결한 문자 업체(예: 알리고, 솔라피)에, 이용자가 대화에서 [보내기]를 눌러 승인한 받는 사람 휴대폰 번호와 보낼 글을 그 이용자의 계정으로 넘깁니다. 알리고는 접속 IP 등록이 필요해 회사의 중계 서버를 거치며, 중계 서버는 번호·글·열쇠를 저장하지 않습니다. 발송 기록에는 보낸 시각·업체·결과만 남깁니다.",
        ],
      },
      {
        title: "4. 개인정보의 처리위탁",
        paragraphs: ["서비스 운영을 위해 다음 업체에 개인정보 처리를 위탁합니다. 위탁 계약에서 목적 외 처리 금지, 안전성 확보 조치, 재위탁 제한과 관리·감독 등을 정하고 있습니다. 이전에 계좌이체로 받은 대금은 운영자가 거래내역을 직접 확인했습니다."],
        items: [
          "㈜나이스페이먼츠(NicePay): 신용·체크카드 결제 처리, 결제 취소와 환불",
          "Supabase, Inc.: 로그인·계정 복구, 데이터베이스",
          "Cloudflare, Inc.: 웹 호스팅, 콘텐츠 전송, 보안과 오류 기록",
          "Resend, Inc.: 결제·서비스 안내, 맡긴 일 알림과 홈페이지 문의 알림 이메일 발송",
          "알리고(Aligo): 홈페이지 문의·주간 리포트·결제·세금 신고 마감·운영 안내 문자 발송(받는 번호와 정해진 안내 문구만 전달합니다. 홈페이지 문의 알림에는 문의자의 이름·연락처가 들어가며, 문의 내용은 보내지 않습니다)",
          "Amazon Web Services, Inc.(Lightsail, 서울 리전): 문자 발송 중계 서버 호스팅(문자 발송사가 정해진 서버 주소에서만 요청을 받아 그 서버를 거칩니다)",
          "Anthropic, PBC·OpenAI: 인공지능 대화·글쓰기, 웹 검색, 대행 중 다음 동작 판단",
          "Apple Inc.·Google LLC·이용자 브라우저의 알림 서비스: 알림을 켠 경우 앱 알림·웹 알림 전달",
        ],
      },
      {
        title: "5. 개인정보의 국외 이전",
        paragraphs: ["서비스 제공에 필요한 범위에서 다음과 같이 개인정보를 국외로 이전(처리위탁·보관)합니다."],
        items: overseasTransferItems(settings),
      },
      {
        title: "6. 이용자 홈페이지 방문자의 개인정보",
        paragraphs: ["이용자가 오늘창업으로 만든 홈페이지에서 문의를 받으면, 방문자가 입력한 이름, 연락처, 이메일, 문의 내용과 동의 여부를 저장해 해당 홈페이지 운영자(이용자)에게 전달합니다. 운영자가 문자 알림을 켜 두었으면 문의자의 이름·연락처가 홈페이지 운영자에게 문자로 전달되고(문의 내용은 빠집니다). 이 정보의 처리자는 홈페이지 운영자이며, 오늘창업은 운영자를 위해 저장·전달을 대신하는 수탁자입니다. 방문자는 홈페이지 운영자에게 열람·삭제 등을 요청할 수 있고, 운영자가 해당 프로젝트를 삭제하면 함께 삭제됩니다."],
      },
      {
        title: "7. 파기 절차와 방법",
        paragraphs: ["이용 목적이 끝난 개인정보는 지체 없이 삭제합니다. 법령상 보존해야 하는 정보는 별도 공간에 분리한 뒤 보존기간이 끝나면 복구하기 어려운 방법으로 삭제합니다. 전자 파일은 복구할 수 없는 방법으로 삭제하고, 종이 문서는 분쇄하거나 소각합니다."],
      },
      {
        title: "8. 이용자의 권리와 행사 방법",
        paragraphs: ["이용자는 자신의 개인정보 열람, 정정, 삭제, 처리정지와 동의 철회를 요청할 수 있습니다. 계정 화면 또는 개인정보 문의처를 통해 요청하면 본인 확인 후 10일 이내에 처리하고 결과를 알려드립니다. 법정대리인이나 위임받은 사람을 통해서도 요청할 수 있습니다. 대화 기록·기억·금고 항목은 해당 화면에서 이용자가 직접 지울 수도 있습니다.", "만 14세 미만은 회원으로 가입할 수 없으며, 오늘창업은 법정대리인 동의 절차를 두지 않습니다. 만 14세 미만의 개인정보가 수집된 것을 알게 되면 지체 없이 지웁니다."],
      },
      {
        title: "9. 안전성 확보 조치",
        items: ["전송 구간 암호화", "비밀번호 원문 미보관", "전체 카드번호·카드 인증정보 미보관(결제대행사·앱스토어 처리)", "관리자 권한 제한과 인증", "서비스 역할키의 브라우저 비공개", "접근 기록과 오류 점검"],
      },
      {
        title: "10. 쿠키",
        paragraphs: [
          "로그인 상태와 비회원 프로젝트를 구분하기 위해 필수 쿠키를 사용합니다. 브라우저 설정에서 쿠키 저장을 거부할 수 있지만, 필수 쿠키를 차단하면 로그인 또는 저장한 프로젝트 이용이 어려울 수 있습니다. 광고 목적의 쿠키는 사용하지 않습니다.",
          "대화 기록, 진행 중인 작업 번호와 화면 설정 일부는 이용자 기기의 브라우저 저장소에도 둡니다. 브라우저·앱 데이터를 지우면 그 기기의 사본이 지워집니다.",
          "이용자가 고른 화면 언어는 쿠키(oneul_locale)에 둡니다.",
        ],
      },
      {
        title: "11. 개인정보 보호책임자",
        items: [
          `개인정보 보호책임자: ${shown(settings.privacyOfficer)}`,
          `이메일: ${shown(settings.privacyEmail)}`,
          `전화: ${shown(settings.supportPhone)}`,
        ],
      },
      {
        title: "12. 권익침해 구제 방법",
        paragraphs: ["개인정보 침해에 대한 상담이나 분쟁 해결이 필요하면 아래 기관에 문의할 수 있습니다."],
        items: [
          "개인정보분쟁조정위원회: 1833-6972 (www.kopico.go.kr)",
          "개인정보침해신고센터(한국인터넷진흥원): 국번 없이 118 (privacy.kisa.or.kr)",
          "대검찰청: 국번 없이 1301 (www.spo.go.kr)",
          "경찰청: 국번 없이 182 (ecrm.police.go.kr)",
        ],
      },
      {
        title: "13. 방침 변경과 이력",
        paragraphs: ["이 방침이 바뀌면 시행 7일 전부터 서비스 화면에서 변경 내용과 시행일을 알립니다. 수집 항목이나 이용 목적이 늘어나는 등 이용자 권리에 중대한 변경은 시행 30일 전부터 알리고 필요하면 다시 동의를 받습니다."],
        items: PRIVACY_POLICY_HISTORY.map((entry) => `${entry.date} 시행: ${entry.summary}`),
      },
    ],
  };
}

function aiDocument(settings: PlatformLegalSettings): LegalDocument {
  return {
    title: "인공지능 및 국외 처리 안내",
    summary: "오늘창업의 추천과 문서 일부는 생성형 인공지능으로 만들어지며, 이용자가 이를 분명히 알 수 있도록 표시합니다.",
    effectiveDate: settings.policyEffectiveDate,
    sections: [
      {
        title: "1. 인공지능 사용 사실",
        paragraphs: [
          "사업 추천, 문서 초안과 문장 수정에 생성형 인공지능을 사용할 수 있습니다. 생성된 화면과 파일에는 ‘인공지능 초안’ 또는 같은 의미의 표시를 제공합니다.",
          "AI 비서 대화의 답, 웹 검색 결과 정리, 대신 하기(대행) 중 사이트에서 무엇을 누르고 채울지 고르는 일, 예약한 일의 실행도 생성형 인공지능이 합니다.",
        ],
      },
      {
        title: "2. 결과 확인 원칙",
        items: [
          "인공지능 결과는 성공, 매출, 지원금 선정, 인허가 또는 법률·세무 판단을 보장하지 않습니다.",
          "AI의 답은 법률·세무·노무·회계·의료 전문가의 자문이 아닙니다. 신고·계약·세금처럼 결과가 큰 일은 관할 기관이나 전문가에게 확인하세요.",
          "웹 검색으로 찾은 내용은 인용한 글의 출처를 답 끝에 보여 드리지만, 원문이 틀리거나 바뀌었을 수 있습니다.",
          "AI는 사이트 화면을 잘못 읽거나 다른 칸을 고를 수 있습니다. 그래서 되돌리기 어려운 단계는 승인 카드로 먼저 묻고, 승인 카드의 값을 이용자가 확인한 뒤에 진행합니다.",
          "공식 자료로 확인되지 않은 숫자와 조건은 가정 또는 확인 필요로 표시합니다.",
          "최종 제출·계약·신고 전에는 원문, 실제 견적, 관할 기관 안내를 확인해야 합니다.",
        ],
      },
      {
        id: "ai-transfer",
        title: "3. 인공지능 국외 처리",
        // 첫 대화 전 동의 카드와 같은 자료(aiTransferNotice) — 받는 곳 · 나라 · 항목 · 목적 · 보관을 여기서 다시 쓰지 않는다
        items: aiTransferPolicyLines(settings).detail,
      },
      {
        title: "4. 민감정보 입력 금지",
        paragraphs: [
          "주민등록번호, 계좌 비밀번호, 카드번호, 건강정보, 타인의 개인정보처럼 사업 설계에 필요하지 않은 정보는 입력하지 마세요. 생성 요청에는 필요한 내용만 선별하여 사용합니다.",
          "사이트 비밀번호와 인증번호는 대화창에 적지 말고, 대행 중 넘겨받은 화면이나 금고 화면에서 직접 넣으세요. 대화창에 적은 주민등록번호·카드 번호·비밀번호 모양의 값은 인공지능에 보내기 전과 저장할 때 가리지만, 모든 경우를 알아보지는 못합니다.",
        ],
      },
    ],
  };
}

/*
 * AI 비서의 대신 하기 · 금고 · 약관 변경(2026-12-07 검토) — 코드로 확인한 동작만 약속한다.
 *   승인 원칙: lib/agent/run/guard.ts 2) 3) · pressTier(pay · transfer · leave · sign = hand, final · apply · delete · book = press) · site-policy.ts(정부 사이트 hand)
 *   알아서 단계: lib/prefs/autonomy.ts AUTONOMY_LEVELS(기본 ask_irreversible) · max_auto 는 보내기 · 예약 · 전화를 묻지 않는다
 *   보안문자 · 차단: guard.ts 머리 '캡차 풀이 · 자동화 숨기기 · 위장 없음' · 휴대폰 안 브라우저: 손님이 만지면 멈춤(wrangler.jsonc DEVICE_BROWSER_ENABLED 주석)
 *   금고: vault-sealed/vault.ts(꺼내는 함수 없음 · 두뇌는 비밀 값을 보지 못함 · 주소 · 전화는 읽는 종류) · 30일(RETENTION_DAYS.vault)
 */
const AGENT_TERMS_SECTIONS: LegalSection[] = [
  {
    title: "14. AI 비서의 대신 하기(대행)와 승인",
    items: [
      "이용자가 대화로 일을 맡기면 AI가 오늘창업 작업 서버의 브라우저나 이용자 휴대폰 앱 안의 브라우저에서 사이트를 열고, 읽고, 칸을 채워 일을 진행합니다. 예약한 일은 이용자가 화면을 보고 있지 않아도 정한 때에 실행됩니다.",
      "대행은 이용자의 요청에 따라 이용자의 이름으로 하는 일입니다. 이용자가 승인한 신청·제출·예약·메시지의 효과는 이용자에게 생깁니다.",
      "기본 설정(‘중요한 작업만 확인’)에서는 제출·신청·예약·보내기·삭제처럼 되돌리기 어려운 버튼을 누르기 전에 승인 카드로 사이트와 넣을 값을 보여 주고 묻습니다. 승인한 값 그대로일 때만 그 버튼 하나를 누르고, 이용자가 거절한 버튼은 누르지 않습니다.",
      "결제·송금·탈퇴·해지·서명·발행 버튼과 정부·공공기관 사이트의 되돌리기 어려운 버튼은 승인하더라도 AI가 누르지 않습니다. 이용자가 화면을 넘겨받아 직접 누릅니다. 비밀번호·인증번호·주민등록번호·카드·계좌 번호 칸도 이용자가 직접 넣습니다(15조에 따라 금고에 맡긴 그 사이트의 로그인은 예외).",
      "‘내 설정’의 ‘자동 처리 범위’에서 ‘자동 처리’를 고르면 메시지 보내기와 돈이 들지 않는 예약은 묻지 않고 진행합니다. 이 단계를 고른 이용자는 그 범위의 일을 미리 맡긴 것으로 보며, 단계는 언제든 바꿀 수 있습니다. 위 결제·송금 등은 어떤 단계에서도 직접 누릅니다.",
      "이용자는 대행을 언제든 멈출 수 있습니다. 휴대폰 안 브라우저에서는 이용자가 화면을 만지면 대행이 멈춥니다.",
      "보안문자나 자동화 차단을 만나면 우회하지 않고 이용자에게 화면을 넘깁니다. 사이트가 자동 프로그램을 막거나 화면을 바꾸면 대행이 끝나지 않을 수 있으며, 운영자는 대행의 성공이나 신청 결과(승인·접수 여부)를 보장하지 않습니다.",
      "이용자는 대행을 맡기는 사이트의 이용약관이 이런 이용을 허용하는지 확인해야 합니다.",
      "운영자의 고의 또는 과실로 승인 카드와 다른 값이 입력되거나 승인하지 않은 버튼이 눌려 손해가 생기면 운영자가 배상합니다. 이용자가 승인한 내용 자체의 잘못이나 상대 사이트의 장애·판단으로 생긴 손해는 운영자의 고의 또는 과실이 없는 한 책임지지 않습니다.",
    ],
  },
  {
    title: "15. 로그인 정보 맡기기(금고)와 서비스 연결",
    items: [
      "이용자는 선택에 따라 사이트 로그인 상태, 아이디·비밀번호, 2단계 인증 키, 본인확인 정보(이름·생년월일·휴대폰 번호), 주소·전화번호 등을 금고에 맡기거나 외부 서비스를 연결할 수 있습니다. 맡기지 않아도 대행은 이용할 수 있으며, 그때는 로그인할 때마다 이용자가 직접 넣습니다.",
      "맡긴 값은 항목마다 암호화해 보관하고, 이용자가 맡긴 일에서 그 사이트(같은 서비스의 주소 포함)에 넣을 때만 엽니다. 비밀번호·2단계 인증 키 같은 비밀 값은 AI에게 보여 주지 않으며, 주소·전화번호는 칸을 채우기 위해 AI가 읽을 수 있습니다.",
      "카드 번호·유효기간·CVC와 주민등록번호는 받지 않고, 정부·공공기관 사이트의 로그인 상태는 맡지 않습니다.",
      `마지막으로 쓴 때(쓴 적이 없으면 맡긴 때)부터 ${RETENTION_DAYS.vault}일이 지나면 더는 쓰지 않고 지웁니다. 이용자는 언제든 연결을 끊어 바로 지울 수 있고, 회원 탈퇴 때 모두 지웁니다.`,
      "이용자는 본인의 계정만 맡겨야 합니다. 맡긴 정보는 이용자가 맡긴 일 밖의 목적으로 쓰지 않습니다.",
    ],
  },
  {
    title: "16. 약관 변경",
    paragraphs: ["약관을 바꾸면 시행 7일 전부터 서비스 화면에 바뀌는 내용과 시행일을 알립니다. 무료 범위나 하루 한도를 줄이는 등 이용자에게 불리한 변경은 시행 30일 전부터 알리고 이메일 등으로 따로 알립니다. 바뀐 약관에 동의하지 않으면 시행 전에 탈퇴할 수 있습니다."],
  },
];

function termsDocument(settings: PlatformLegalSettings, options: LegalDocumentOptions = {}): LegalDocument {
  return {
    title: "이용약관",
    summary: `${settings.serviceName}의 계정, AI 비서 대화와 대신 하기(대행), 사업 설계, 디지털 결과물과 판매 페이지 이용 조건입니다.`,
    effectiveDate: settings.policyEffectiveDate,
    sections: [
      { title: "1. 목적과 적용", paragraphs: ["이 약관은 운영자와 이용자 사이의 서비스 이용 조건, 권리와 책임을 정합니다. 결제 화면에 별도로 표시한 상품명, 금액, 제공 시기와 환불 조건도 계약 내용에 포함됩니다."] },
      { title: "2. 계정", items: ["이용자는 본인의 이메일 또는 카카오·구글·애플 계정으로 가입하고 자신의 계정을 안전하게 관리해야 합니다.", "타인의 계정을 사용하거나 계정을 양도할 수 없습니다.", "계정 분실 시 이메일 계정 복구 절차를 이용할 수 있습니다.", "만 14세 미만은 가입할 수 없습니다. 만 19세 미만 미성년자가 법정대리인의 동의 없이 유료 상품을 결제한 경우 본인 또는 법정대리인이 그 계약을 취소할 수 있습니다(민법)."] },
      { title: "3. 서비스 제공", items: ["로그인한 회원은 AI 비서 대화(웹 검색, 사진·파일 첨부, 대신 하기, 예약한 일 포함)를 대화 요금 없이 이용할 수 있습니다. 다만 하루에 쓸 수 있는 대화 수와 맡긴 일 시작 수에 한도가 있으며, 남은 횟수는 ‘내 설정’의 사용량에서 볼 수 있습니다.", "하루 한도와 무료로 제공하는 범위는 비용과 서비스 상황에 따라 바뀔 수 있습니다. 이용자에게 불리하게 바꿀 때는 ‘16. 약관 변경’에 따라 미리 알리며, 이미 결제한 상품의 제공 범위는 줄이지 않습니다.", `아이디어 탐색과 사업 방향 정리는 사업자등록 여부와 관계없이 무료로 이용할 수 있습니다. 사업계획서도 로그인한 회원에게 무료로 작성해 드리며, 직접 수정과 파일 다운로드도 무료입니다. 새로 작성하는 것은 회원당 하루 ${PLAN_FREE_DAILY_LIMIT}편까지이고, 모든 회원이 하루에 작성한 수가 정해진 양에 이르면 다음 날부터 다시 작성할 수 있습니다.`, `서비스 제공 시기: ${settings.serviceSupplyTiming}`, "예전에 결제한 사업계획서는 결제 후 사업계획서 작성이 시작된 때가 맞춤 디지털 결과물 작성(제공) 개시 시점입니다.", "사용자의 입력과 승인에 따라 추천, 보고서, 사업계획서, 판매 페이지와 실행 안내를 제공합니다.", "베타 기능은 예고 후 변경될 수 있으나 이미 결제한 상품의 핵심 제공 범위를 일방적으로 축소하지 않습니다."] },
      { title: "4. 상품, 가격과 결제", items: [...PRODUCT_ITEMS, TOKEN_PRICE_ITEM, options.inApp ? `결제 방법: ${APP_PAYMENT_METHODS}. 예전에 앱 안에서 결제한 주문의 결제수단 정보는 Apple·Google이 직접 처리했으며 오늘창업은 받지 않았습니다.` : `결제 방법: ${PAYMENT_METHODS}. 카드 결제는 결제대행사 화면에서 이뤄지며 오늘창업은 카드번호 등 결제수단 정보를 받지 않습니다.`, "도메인 연결·호스팅, 홈페이지 제작, 홈페이지 관리와 AI 수정 토큰은 결제할 때 선택한 사업의 홈페이지에서만 사용할 수 있고 다른 홈페이지나 다른 계정으로 옮길 수 없습니다."] },
      { title: "5. 인공지능 결과", paragraphs: ["일부 결과는 생성형 인공지능이 작성한 초안입니다. 이용자는 실제 사업에 사용하기 전에 사실관계, 수치, 권리침해 여부와 관계 법령을 확인해야 합니다. AI의 답은 법률·세무·노무·회계 전문가의 자문이 아니며, 웹 검색으로 찾은 내용도 원문이 틀리거나 바뀌었을 수 있습니다. 운영자는 고의 또는 과실이 없는 한 이용자가 확인 없이 결과를 사용해 발생한 손해를 책임지지 않습니다."] },
      { title: "6. 맞춤 제작과 환불 제한(예전에 결제한 사업계획서)", paragraphs: [settings.refundAfterSupply] },
      {
        /*
         * 2026-11-30 대표 승인 문구. 하나하나 코드 · 미리보기로 확인했다:
         * ①② 전체 작성이 시작되면 답을 바꾸는 요청을 서버가 받지 않고(intake-service paid_locked), 이미 쓴 항목은 다시 쓰지 않는다(rewrite_closed · REWRITE_CLOSED).
         * ③ 직접 고치기 저장(/api/plan/document/section)에는 AI · 요금 · 횟수 세기가 없다(과도 요청 막기만). 고친 글이 Word · PDF에 들어가는 것은 미리보기에서 받아 열어 확인했다.
         *    발표용 PPT는 계획서 글을 AI가 슬라이드로 정리해 새로 만든다(deck-plan.ts) — 문장이 그대로 옮겨진다고 약속하지 않는다.
         * ④ 실패해 비어 있는 항목은 '남은 항목 이어서 작성하기'로 다시 쓴다(첫 작성의 일부, 비용 없음).
         */
        title: "7. 사업계획서 수정",
        items: [
          "사업계획서는 작성을 시작하기 전에 정한 답으로 작성합니다. 답은 작성을 시작하기 전까지 대화에서 확인하고 고칠 수 있습니다.",
          "작성을 시작한 뒤에는 인공지능으로 본문을 다시 쓰거나, 바꾼 답으로 새로 작성하지 않습니다.",
          "작성된 글은 이용자가 직접 고쳐 쓸 수 있으며, 고치는 데 추가 비용이 들지 않고 고친 횟수를 세지 않습니다. 고친 글은 Word·PDF 다운로드에 그대로 들어갑니다. 발표용 PPT는 고친 계획서를 바탕으로 인공지능이 슬라이드로 정리해 새로 만들며, 고친 문장이 그대로 옮겨지지 않을 수 있습니다.",
          "작성 중 실패해 비어 있는 항목은 추가 비용 없이 이어서 작성하며, 하루 편수에 다시 세지 않습니다.",
          "2026년 11월 30일 전에 결제한 문서에 포함됐던 ‘다시 생성’ 횟수와 따로 산 추가 횟수는 이날부터 쓸 수 없으며, 따로 산 추가 횟수 중 쓰지 않은 횟수는 그만큼 환불을 요청할 수 있습니다.",
        ],
      },
      { title: "8. 도메인 연결·호스팅과 홈페이지 제작", items: [`${DOMAIN_PRODUCT_NAME} 상품은 결제일부터 1년 동안 이용자의 도메인을 홈페이지에 연결하고 호스팅합니다.`, `${DOMAIN_PRODUCT_NAME} 상품에서 도메인 등록(구매)은 이용자가 가비아 등 등록기관에서 직접 하며, 등록비와 등록기관의 약관은 이 계약에 포함되지 않습니다.`, "기간이 끝나면 갱신을 안내하며, 갱신 전까지 홈페이지 편집이 제한될 수 있습니다.", ...DOMAIN_REFUND_ITEMS.slice(0, 3), ...DOMAIN_PURCHASE_ITEMS, ...HOMEPAGE_WORK_ITEMS, ...HOMEPAGE_WORK_REFUND_ITEMS] },
      { title: "9. AI 수정 토큰", items: TOKEN_REFUND_ITEMS },
      { title: "10. 이용자의 콘텐츠와 권리", paragraphs: ["이용자가 입력한 콘텐츠의 권리는 이용자에게 남습니다. 이용자는 서비스 제공에 필요한 범위에서 해당 콘텐츠를 처리할 권한을 운영자에게 부여합니다. 타인의 저작권, 상표권, 개인정보를 침해하는 내용을 입력해서는 안 됩니다."] },
      { title: "11. 금지행위", items: ["서비스 또는 계정의 부정 사용", "보안 우회, 과도한 자동 요청, 역공학", "불법·기만적 사업이나 타인의 권리를 침해하는 결과물 제작", "생성 결과를 전문가의 확정 판단으로 허위 표시하는 행위", "남의 계정·로그인 정보를 금고에 맡기거나, 대행으로 남의 이름으로 신청·제출하게 하는 행위", "대행이나 예약한 일로 광고성 메시지를 대량으로 보내거나, 다른 사이트에 과도한 요청을 보내는 행위", "친구 요청·초대에 남을 사칭하는 이름을 쓰거나, 원하지 않는 상대에게 요청을 거듭 보내는 행위"] },
      { title: "12. 이용 종료", paragraphs: ["이용자는 계정 삭제를 요청할 수 있습니다. 운영자는 중대한 약관 위반이나 서비스 보안 위험이 있는 경우 사전 통지 후 이용을 제한할 수 있으며, 긴급한 위험은 먼저 제한한 뒤 사유를 알릴 수 있습니다."] },
      { title: "13. 책임과 분쟁", paragraphs: [`문의는 ${shown(settings.supportEmail)} 또는 ${shown(settings.supportPhone)}로 접수합니다. 분쟁은 먼저 협의하여 해결하고, 해결되지 않으면 관계 법령에 따른 관할 법원이나 소비자분쟁조정 절차를 이용할 수 있습니다.`] },
      ...AGENT_TERMS_SECTIONS,
      { title: "17. 이번에 바뀐 내용", paragraphs: [`시행일 ${settings.policyEffectiveDate}: ${HOMEPAGE_MAKE_PRODUCT_NAME}과 ${HOMEPAGE_CARE_PRODUCT_NAME} 상품을 새로 추가했습니다(3·4·8조). 새 상품은 시행일부터 판매하며, 이미 이용 중인 무료 기능과 도메인 상품은 그대로입니다. 버튼과 항목 이름을 화면에 쓰는 말로 맞췄으며 내용은 같습니다.`, `시행일 2027-01-05: 사업계획서를 무료로 바꾸고 유료 판매를 마쳤습니다(3·4·6·7조). 이용자에게 유리한 변경이라 무료 제공은 시행일 전부터 합니다. 예전에 결제한 사업계획서의 제공 범위와 환불 기준은 그대로입니다.`] },
    ],
  };
}

function refundDocument(settings: PlatformLegalSettings, options: LegalDocumentOptions = {}): LegalDocument {
  return {
    title: "취소·환불 기준",
    summary: "사업계획서와 홈페이지 만들기는 무료입니다. 예전에 결제한 사업계획서는 작성이 시작되지 못했거나 실패하면 전액 환불되고, 작성이 시작된 뒤에는 AI 작성 비용이 들어 단순 변심 환불이 제한됩니다. 홈페이지 제작은 공개하기 전에 전액 환불하고, 도메인 연결·홈페이지 관리·AI 수정 토큰은 남은 기간·수량만큼 환불합니다. 미제공·계약 불일치·중대한 하자 등 법정 권리는 그대로 보장합니다.",
    effectiveDate: settings.policyEffectiveDate,
    sections: [
      { title: "1. 서비스 제공 시기", paragraphs: [settings.serviceSupplyTiming] },
      { title: "2. 예전에 결제한 사업계획서: 작성이 시작되지 못했거나 실패한 경우", paragraphs: [settings.refundBeforeSupply] },
      { title: "3. 예전에 결제한 사업계획서: 작성이 시작된 뒤", paragraphs: [settings.refundAfterSupply, "아래 도메인 연결·호스팅, 홈페이지 제작·홈페이지 관리와 AI 수정 토큰은 이 제한 대신 각 항목의 기준을 따릅니다."] },
      { title: "4. 결제 전 확인 방법", paragraphs: ["사업계획서와 홈페이지, AI 비서 대화는 무료라 결제할 것이 없습니다. 도메인 연결과 홈페이지 제작·홈페이지 관리는 결제 화면에서 금액과 이용 기간, 환불 기준을 확인하고 동의한 뒤 결제합니다."] },
      { title: "5. 하자와 계약 불이행", paragraphs: ["약정한 핵심 결과물이 제공되지 않거나 표시·광고 또는 계약 내용과 다르게 제공된 경우, 정상적으로 이용할 수 없는 중대한 하자가 있고 합리적인 기간 안에 고쳐지지 않은 경우에는 관계 법령에 따라 재제공, 일부 환급 또는 전액 환급을 요청할 수 있습니다."] },
      {
        title: "6. 예전에 산 다시 생성 추가 횟수",
        paragraphs: [
          "다시 생성 추가 횟수는 2026년 11월 30일에 판매를 마쳤습니다. 그 전에 산 추가 횟수 중 쓰지 않은 횟수는 남은 횟수에 해당하는 금액을 환급합니다.",
        ],
      },
      { title: "7. 도메인 연결 + 호스팅 1년, 홈페이지 제작과 홈페이지 관리", items: [...DOMAIN_REFUND_ITEMS, ...DOMAIN_PURCHASE_REFUND_ITEMS.map((item) => `${DOMAIN_PURCHASE_PRODUCT_NAME}: ${item}`), ...HOMEPAGE_WORK_REFUND_ITEMS] },
      { title: "8. AI 수정 토큰", items: TOKEN_REFUND_ITEMS },
      {
        title: "9. 신청 방법과 처리",
        items: [
          `신청: ${shown(settings.supportEmail)} / ${shown(settings.supportPhone)}`,
          "주문번호, 결제일과 신청 사유를 알려주세요. 이전에 계좌이체로 결제한 주문은 입금자명도 함께 알려주세요.",
          "환불이 확정되면 3영업일 이내에 처리합니다.",
          "아이폰·안드로이드 앱 안에서 결제한 주문은 결제를 처리한 스토어에 환불을 신청합니다. 아이폰은 Apple 문제 신고 페이지(reportaproblem.apple.com), 안드로이드는 Google Play 주문 내역에서 신청할 수 있으며, 환불 여부와 시기는 각 스토어가 정합니다. 이 기준에 따라 환불받아야 하는데 스토어에서 거절되면 위 연락처로 알려주세요.",
          ...(options.inApp ? [] : ["카드 결제는 결제대행사(나이스페이먼츠)를 통해 승인 취소하며, 일부 환불은 부분 취소로 처리합니다. 카드사 사정에 따라 청구 내역과 한도에 반영되기까지 영업일 기준 3~7일이 더 걸릴 수 있습니다."]),
          "이전에 계좌이체로 결제한 주문은 본인 확인이 가능한 환급 계좌를 안내받아 송금합니다. 운영자가 환급 완료를 기록한 뒤에도 은행 처리 시간에 따라 계좌 반영이 늦어질 수 있습니다.",
          "중복 결제나 금액 착오가 확인되면 실제 결제액을 기준으로 정산합니다.",
        ],
      },
      { title: "10. 법정 권리", paragraphs: ["이 기준은 전자상거래법 등 관계 법령이 보장하는 소비자의 청약철회, 계약 해제·해지, 손해배상 권리를 제한하지 않습니다."] },
    ],
  };
}

/*
 * 앱 안에서 여는 안내는 카드(나이스페이) 결제 문장을 스토어 결제 기준으로 바꾼다 — 앱에서는 스토어 결제만 받는다(App Store 3.1.1, 점검 2026-10-21).
 * 운영자가 고친 문구(settings)가 카드로 시작하면 그 앞부분만 바꾸고, 나머지 뜻은 그대로 둔다.
 */
function inAppSettings(settings: PlatformLegalSettings): PlatformLegalSettings {
  return {
    ...settings,
    serviceSupplyTiming: settings.serviceSupplyTiming.replace(/ ?도메인 연결·호스팅은 신용·체크카드 결제가 [^.]*\./, "").replace(/ ?홈페이지 제작은 결제가 [^.]*\./, "").replace(/^신용·체크카드 결제는 NicePay\(나이스페이먼츠\) 결제 승인 즉시, 앱 안 결제\(App Store·Google Play\)는/, "앱 안 결제(App Store·Google Play)는"),
    refundBeforeSupply: /^카드 결제/.test(settings.refundBeforeSupply) || settings.refundBeforeSupply === defaultPlatformLegalSettings.refundBeforeSupply
      ? "사업계획서는 무료로 제공하므로 환불할 금액이 없습니다. 예전에 앱 안에서 결제한 주문은 결제를 처리한 스토어(App Store·Google Play)에 취소·환불을 신청합니다. 사업계획서 작성이 시작되지 못했거나 실패했다면 전액 환불 대상입니다."
      : settings.refundBeforeSupply,
    refundAfterSupply: settings.refundAfterSupply.replace(/^카드 결제가 승인되어/, "결제가 확인되어"),
  };
}

export function createLegalDocument(type: LegalDocumentType, settings: PlatformLegalSettings, options: LegalDocumentOptions = {}): LegalDocument {
  const shownSettings = options.inApp ? inAppSettings(settings) : settings;
  if (type === "business") return businessDocument(shownSettings, options);
  if (type === "privacy") return privacyDocument(shownSettings);
  if (type === "ai") return aiDocument(shownSettings);
  if (type === "terms") return termsDocument(shownSettings, options);
  return refundDocument(shownSettings, options);
}
