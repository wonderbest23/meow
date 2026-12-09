import { FUNDING_SAFETY, kstAddDays, kstDate, kstDeadlineEnd, validShipMonth, type ChargeMode, type SellerModel } from "./config";

/*
 * 보상형 펀딩 순수 도메인 — 모집(campaign) · 보상(reward) · 참여(pledge) · 지급(payout)의 모양과 상태 기계. 네트워크 · 저장소를 모른다.
 * 법의 선(설계: 저장소 밖 docs/연동-펀딩-설계-2026-12-08.md 2~3장):
 *   - 실제 돈은 보상형(돈을 내고 물건 · 서비스를 받음)만. 수익 · 원금 · 이자 · 배당 · 지분 같은 말이 든 모집은 열 수 없다(FORBIDDEN_TERMS).
 *   - 판매 모델(lib/funding/config.ts FUNDING_SELLER_MODEL): direct(기본) = 오늘창업이 파는 곳(판매 당사자 — 환불 · 청약철회 책임), 창업자 = 만드는 곳(공급자, 신원 다섯 칸 · 공급 약정 동의 · 정산 계좌가 없으면 공개 불가).
 *     broker(나중 — 지급대행 계약 뒤) = 오늘창업은 중개자, 창업자가 판매자.
 *   - 바로 결제(기본): 참여 때 결제 → 마감 전 취소는 그 자리에서 전액 취소 → 미달이면 결제분 전부 자동 취소. 결제 예약(빌링 계약 뒤)이면 미달 때 결제 0.
 *   - 금액은 원 단위 정수. 모은 돈 = 수수료 + 공급가, 공급가 = 1차 지급 + 2차 지급(원 단위까지).
 * 규칙 시험: scripts/funding-rules.test.ts
 */

export type CampaignStatus = "draft" | "review" | "public" | "succeeded" | "failed" | "canceled";
/** cancel_pending = 카드 취소를 요청했는데 결과를 확인하지 못함('확인 필요') — 다시 돌리면 이어서 끝낸다 */
export type PledgeStatus = "card_pending" | "reserved" | "charging" | "paid" | "cancel_pending" | "charge_failed" | "canceled" | "refunded";
/** ready = 운영자가 보낼 금액(직접 이체 전) · sent = 이체했다고 기록함 / waiting_contract · requested · done · failed = 지급대행(broker) */
export type PayoutStatus = "ready" | "sent" | "waiting_contract" | "requested" | "done" | "failed";
export type PayoutStage = 1 | 2;

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "초안", review: "확인 대기", public: "모집 중", succeeded: "목표 달성", failed: "목표 미달", canceled: "취소됨",
};
export const PLEDGE_STATUS_LABEL: Record<PledgeStatus, string> = {
  card_pending: "결제 전", reserved: "결제 예약됨", charging: "결제 중", paid: "결제됨", cancel_pending: "확인 필요", charge_failed: "결제 실패", canceled: "취소됨", refunded: "환불됨",
};
export const PAYOUT_STATUS_LABEL: Record<PayoutStatus, string> = {
  ready: "이체 전", sent: "이체함", waiting_contract: "계약 전", requested: "지급 요청함", done: "지급됨", failed: "지급 실패",
};

/** 창업자 신원 — direct 에서는 '만드는 곳(공급자)', broker 에서는 '판매자'. 참여자에게 보이는 공개 정보 */
export type Seller = { tradeName: string; representative: string; bizNo: string; address: string; contact: string };
export const SELLER_FIELDS: ReadonlyArray<{ key: keyof Seller; label: string }> = [
  { key: "tradeName", label: "상호" }, { key: "representative", label: "대표자" }, { key: "bizNo", label: "사업자등록번호" },
  { key: "address", label: "사업장 주소" }, { key: "contact", label: "연락처" },
];

export type Reward = {
  id: string; campaignId: string; name: string; price: number;
  /** 준비한 수량(상한) · 지금까지 잡힌 수량(예약 · 결제분) */
  quantity: number; claimed: number;
  /** 보내는 달 YYYY-MM */
  shipMonth: string;
  /** 약속한 달에 못 보내면 어떻게 하는지 */
  delayPromise: string;
  sort: number;
};

export type Campaign = {
  id: string; ownerHash: string; status: CampaignStatus;
  title: string; summary: string; goalAmount: number;
  /** 마감일(한국 날짜 YYYY-MM-DD) · 그날 끝 시각(UTC ISO) */
  deadline: string; deadlineAt: string;
  seller: Seller;
  /** 청약철회 예외(주문 제작 등)를 미리 알리는 글 — 없으면 빈 글(받은 뒤 7일 철회 그대로) */
  withdrawalNote: string;
  /** 확인 · 공개 때 박아 두는 수수료율(만분율) · 결제 방식 — 공개 뒤에 설정이 바뀌어도 이 모집은 그대로 */
  feeBps: number | null; chargeMode: ChargeMode | null;
  /** 확인 · 공개 때 박아 두는 판매 모델 · 1차 지급 비율(만분율) */
  sellerModel: SellerModel | null; firstPayoutBps: number | null;
  /** 창업자 공급 약정 동의 — 판 이름 · 시각(없으면 확인 요청 불가) */
  supplyTermsVersion: string; supplyAgreedAt: string | null;
  /** 정산 계좌를 봉인해 두었는가(값은 봉투에만 — lib/funding/billkey-vault.ts) */
  hasPayoutAccount: boolean;
  /** 창업자가 '보냈어요'를 누른 때 — 2차 지급은 이때부터 청약철회 기간이 지나야 */
  shippedAt: string | null;
  /** 마감 처리가 끝까지 끝난 때(미달 = 결제분이 모두 취소 확인됨) — 하나라도 남으면 비어 있다 */
  settledAt: string | null;
  /** 나이스페이 지급대행 서브몰 번호(broker — 계약 뒤 등록) */
  submallId: string | null;
  reviewNote: string;
  createdAt: string; updatedAt: string; publishedAt: string | null; closedAt: string | null;
  rewards: Reward[];
};

export type Pledge = {
  id: string; campaignId: string; rewardId: string; ownerHash: string;
  quantity: number; amount: number; status: PledgeStatus;
  /** 카드 등록(빌링 결제창) · 바로 결제창 주문 번호 */
  orderId: string;
  /** 마감 때 빌링키 결제에 쓰는 고정 주문 번호(같은 참여는 늘 같은 번호 — 나이스페이가 같은 번호 재결제를 거절) */
  chargeOrderId: string;
  /** 나이스페이 거래 번호(결제된 뒤) */
  tid: string | null;
  /** 카드사 이름만(예: 신한) — 카드 번호 · 빌링키는 이 모양에 없다 */
  cardLabel: string;
  failureCode: string; failureMessage: string;
  termsVersion: string;
  /** 참여 때 약정한 보내는 달(YYYY-MM — 전자상거래법 제15조 ① 단서의 '따로 약정한 공급 시기') */
  shipAgreed: string;
  agreedAt: string;
  createdAt: string; updatedAt: string;
};

/**
 * 지급 — 모집마다 두 줄(1차 · 2차). gross · fee · net 은 그 줄을 만들 때 결제된 돈 기준(gross = fee + net), amount = 이번에 보낼 금액.
 *   1차 amount = 공급가 × 1차 비율(원 미만 버림) · 2차 amount = (그때 남은 결제분의 공급가) − 1차 amount
 * 운영자 직접 이체(direct): ready → sent(이체한 날 · 금액을 다시 적어 amount 와 같아야 기록 — 한 번만).
 */
export type Payout = {
  id: string; campaignId: string; stage: PayoutStage; gross: number; fee: number; net: number; amount: number; status: PayoutStatus;
  transferredOn: string; transferredAmount: number | null;
  providerRef: string; resultCode: string; createdAt: string; updatedAt: string;
};

/* ── 금지 문구 한 표 — 증권 · 유사수신으로 넘어가는 말(설계 3-5 · 2장 2 · 6) ── */
export const FORBIDDEN_TERMS: ReadonlyArray<{ term: string; why: string }> = [
  { term: "수익", why: "수익을 나누는 약정은 증권(투자계약증권)이에요" },
  { term: "원금", why: "원금을 약속하면 유사수신이에요" },
  { term: "이자", why: "이자를 약속하면 유사수신이에요" },
  { term: "배당", why: "배당은 지분증권이에요" },
  { term: "투자", why: "투자 권유는 등록한 중개업자만 할 수 있어요" },
  { term: "투자금회수", why: "돈을 돌려준다는 약속은 유사수신이에요" },
  { term: "수익률", why: "수익률은 투자 상품의 말이에요" },
  { term: "지분", why: "지분은 증권이에요" },
  { term: "주식", why: "주식은 증권이에요" },
  { term: "이익배분", why: "이익을 나누는 약정은 증권이에요" },
  { term: "이익분배", why: "이익을 나누는 약정은 증권이에요" },
  { term: "원금보장", why: "원금 보장은 유사수신이에요" },
];
/** 금지 말을 품었지만 다른 뜻인 낱말(먼저 지우고 본다) */
export const FORBIDDEN_TERM_EXCEPTIONS: readonly string[] = ["이자카야"];

const squash = (text: string) => text.normalize("NFC").replace(/\s+/g, "");

/** 글에서 걸리는 금지 말들(중복 없이, 표 순서) */
export function forbiddenTermsIn(text: string): string[] {
  let body = squash(text);
  for (const word of FORBIDDEN_TERM_EXCEPTIONS) body = body.split(word).join("");
  return FORBIDDEN_TERMS.filter(({ term }) => body.includes(term)).map(({ term }) => term);
}

/* ── 사업자등록번호 — 10자리 + 검증 숫자(국세청 공개 규칙). 실제 상태 조회(휴업 · 폐업)는 확인 단계에서 따로 ── */
export function normalizeBizNo(raw: string): string { return raw.replace(/[^0-9]/g, ""); }
export function validBizNo(raw: string): boolean {
  const digits = normalizeBizNo(raw);
  if (!/^\d{10}$/.test(digits)) return false;
  const d = [...digits].map(Number);
  const weights = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = weights.reduce((acc, w, i) => acc + d[i] * w, 0);
  sum += Math.floor((d[8] * 5) / 10);
  return (10 - (sum % 10)) % 10 === d[9];
}

export const isWon = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/* ── 모집 글 확인 — 그 자리에서 알려 줄 문제 목록(칸 이름 → 한 줄) ── */
export type Problem = { field: string; message: string };

export const MIN_GOAL = 10_000;
export const MAX_GOAL = 1_000_000_000;
export const MAX_PRICE = 10_000_000;

export type CampaignLimits = { maxGoal: number };
type ProblemInput = Pick<Campaign, "title" | "summary" | "goalAmount" | "deadline" | "seller" | "withdrawalNote"> & Partial<Pick<Campaign, "supplyAgreedAt" | "hasPayoutAccount">>
  & { rewards: Array<Pick<Reward, "name" | "price" | "quantity" | "shipMonth" | "delayPromise">> };

export function campaignProblems(input: ProblemInput, now: Date, limits: CampaignLimits = { maxGoal: FUNDING_SAFETY.defaultMaxGoal }): Problem[] {
  const out: Problem[] = [];
  const maxGoal = Math.min(MAX_GOAL, limits.maxGoal);
  if (!input.title.trim()) out.push({ field: "title", message: "무엇을 파는지 제목을 적어 주세요" });
  if (input.title.length > 60) out.push({ field: "title", message: "제목은 60자 안으로" });
  if (!input.summary.trim()) out.push({ field: "summary", message: "무엇을 · 어떻게 만드는지 적어 주세요" });
  if (input.summary.length > 3000) out.push({ field: "summary", message: "설명은 3000자 안으로" });
  if (!isWon(input.goalAmount) || input.goalAmount < MIN_GOAL || input.goalAmount > maxGoal) out.push({ field: "goalAmount", message: `목표 금액은 1만 원에서 ${won(maxGoal)} 사이 원 단위로(지금은 ${won(maxGoal)}까지만 열 수 있어요)` });
  const end = kstDeadlineEnd(input.deadline);
  if (!end) out.push({ field: "deadline", message: "마감일을 골라 주세요" });
  else if (end.getTime() <= now.getTime()) out.push({ field: "deadline", message: "마감일은 오늘 뒤로" });
  else if (input.deadline > kstAddDays(kstDate(now), FUNDING_SAFETY.maxDays)) out.push({ field: "deadline", message: `마감일은 오늘부터 ${FUNDING_SAFETY.maxDays}일 안으로 골라 주세요(참여자 돈이 마감까지 묶여요)` });
  for (const { key, label } of SELLER_FIELDS) if (!input.seller[key]?.trim()) out.push({ field: `seller.${key}`, message: `만드는 곳 ${label}을(를) 적어 주세요` });
  if (input.seller.bizNo?.trim() && !validBizNo(input.seller.bizNo)) out.push({ field: "seller.bizNo", message: "사업자등록번호 10자리를 다시 확인해 주세요" });
  if (!input.rewards.length) out.push({ field: "rewards", message: "보상을 하나 이상 넣어 주세요" });
  input.rewards.forEach((reward, index) => {
    const at = `rewards.${index}`;
    if (!reward.name.trim()) out.push({ field: `${at}.name`, message: "보상 이름을 적어 주세요" });
    if (!isWon(reward.price) || reward.price > MAX_PRICE) out.push({ field: `${at}.price`, message: "값은 1원에서 1천만 원 사이 원 단위로" });
    if (!Number.isSafeInteger(reward.quantity) || reward.quantity < 1 || reward.quantity > 100_000) out.push({ field: `${at}.quantity`, message: "수량은 1개 이상으로" });
    if (!validShipMonth(reward.shipMonth)) out.push({ field: `${at}.shipMonth`, message: "보내는 달을 골라 주세요" });
    if (!reward.delayPromise.trim()) out.push({ field: `${at}.delayPromise`, message: "약속한 달에 못 보내면 어떻게 할지 적어 주세요" });
  });
  if (input.supplyAgreedAt !== undefined && !input.supplyAgreedAt) out.push({ field: "supply", message: "공급 약정에 동의해 주세요" });
  if (input.hasPayoutAccount !== undefined && !input.hasPayoutAccount) out.push({ field: "payoutAccount", message: "돈을 받을 정산 계좌를 적어 주세요" });
  const texts: Array<[string, string]> = [["title", input.title], ["summary", input.summary], ["withdrawalNote", input.withdrawalNote]];
  input.rewards.forEach((reward, index) => texts.push([`rewards.${index}.name`, reward.name], [`rewards.${index}.delayPromise`, reward.delayPromise]));
  for (const [field, text] of texts) {
    const hits = forbiddenTermsIn(text);
    if (hits.length) out.push({ field, message: `'${hits.join("' · '")}' 같은 말은 쓸 수 없어요 — 물건 · 서비스를 보내는 모집만 열 수 있어요` });
  }
  return out;
}

/** 파는 곳(오늘창업) 표시 정보 — 전자상거래법 제10조 ① · 제13조 ①(상호 · 대표자 · 주소 · 전화 · 사업자등록번호 · 통신판매업 신고번호). 저장소의 사업자 정보 표에서 읽는다(lib/funding/server.ts fundingOperator) */
export type OperatorInfo = { name: string; representative: string; bizNo: string; mailOrderNo: string; address: string; contact: string };
export const OPERATOR_FIELDS: ReadonlyArray<{ key: keyof OperatorInfo; label: string }> = [
  { key: "name", label: "상호" }, { key: "representative", label: "대표자" }, { key: "bizNo", label: "사업자등록번호" },
  { key: "mailOrderNo", label: "통신판매업 신고번호" }, { key: "address", label: "사업장 주소" }, { key: "contact", label: "연락처" },
];

/** 공개(운영자 확인) 전에 막는 것 — 글 문제 + 수수료율 미정 + (직접 판매면) 파는 곳 표시 정보가 빠짐 */
export function publishBlockers(campaign: ProblemInput, feeBps: number | null, now: Date, options: { limits?: CampaignLimits; model?: SellerModel; operator?: OperatorInfo | null } = {}): Problem[] {
  const out = campaignProblems(campaign, now, options.limits);
  if (feeBps === null) out.push({ field: "fee", message: "수수료율이 정해지지 않아 모집을 열 수 없어요(사장님 설정 FUNDING_FEE_RATE_BPS)" });
  if ((options.model ?? "direct") === "direct") {
    const operator = options.operator ?? null;
    for (const { key, label } of OPERATOR_FIELDS) if (!operator?.[key]?.trim()) out.push({ field: `operator.${key}`, message: `파는 곳(오늘창업) ${label}이 비어 있어 열 수 없어요(사업자 정보 설정)` });
  }
  return out;
}

/* ── 상태 기계 ── */
const CAMPAIGN_MOVES: Record<CampaignStatus, readonly CampaignStatus[]> = {
  draft: ["review", "canceled"],
  review: ["draft", "public", "canceled"],
  public: ["succeeded", "failed", "canceled"],
  succeeded: [], failed: [], canceled: [],
};
export const canMoveCampaign = (from: CampaignStatus, to: CampaignStatus) => CAMPAIGN_MOVES[from].includes(to);

const PLEDGE_MOVES: Record<PledgeStatus, readonly PledgeStatus[]> = {
  card_pending: ["reserved", "paid", "canceled"],
  reserved: ["charging", "canceled"],
  charging: ["paid", "charge_failed"],
  charge_failed: ["charging", "canceled"],
  paid: ["cancel_pending", "refunded", "canceled"],
  cancel_pending: ["canceled", "refunded"],
  canceled: [], refunded: [],
};
export const canMovePledge = (from: PledgeStatus, to: PledgeStatus) => PLEDGE_MOVES[from].includes(to);

/** 수량을 잡고 있는 참여(취소 · 환불 · 결제 실패는 풀어 준다) */
export const holdsQuantity = (status: PledgeStatus) => status === "card_pending" || status === "reserved" || status === "charging" || status === "paid" || status === "cancel_pending";
/** 끝난 참여(더 할 일이 없음) */
export const pledgeSettled = (status: PledgeStatus) => status === "canceled" || status === "refunded" || status === "charge_failed";

/** 목표 계산에 넣는 참여 — 결제 예약 모드는 예약분, 바로 결제 모드는 결제분 */
export const countsTowardGoal = (status: PledgeStatus, mode: ChargeMode) => (mode === "reserve" ? status === "reserved" || status === "charging" || status === "paid" : status === "paid");

export function pledgedTotal(pledges: readonly Pledge[], mode: ChargeMode): number {
  return pledges.filter((pledge) => countsTowardGoal(pledge.status, mode)).reduce((sum, pledge) => sum + pledge.amount, 0);
}

/** 마감 결과 — 합계 ≥ 목표면 달성 */
export const closeOutcome = (total: number, goal: number): "succeeded" | "failed" => (total >= goal ? "succeeded" : "failed");

/** 정산 — 모은 돈(원) = 공급가(net) + 수수료. 수수료는 원 미만 버림(창업자 몫이 늘어나는 쪽) */
export function settle(paidAmounts: readonly number[], feeBps: number): { gross: number; fee: number; net: number } {
  if (!Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps > 10_000) throw new Error("FUNDING_FEE_INVALID");
  for (const amount of paidAmounts) if (!isWon(amount)) throw new Error("FUNDING_AMOUNT_INVALID");
  const gross = paidAmounts.reduce((sum, amount) => sum + amount, 0);
  const fee = Math.floor((gross * feeBps) / 10_000);
  return { gross, fee, net: gross - fee };
}

/** 1차 지급액 — 공급가 × 1차 비율(원 미만 버림). 나머지는 2차로 남는다(환불 재원) */
export function firstPayoutAmount(net: number, firstBps: number): number {
  if (!Number.isSafeInteger(net) || net < 0) throw new Error("FUNDING_AMOUNT_INVALID");
  if (!Number.isSafeInteger(firstBps) || firstBps < 0 || firstBps > 10_000) throw new Error("FUNDING_FIRST_BPS_INVALID");
  return Math.floor((net * firstBps) / 10_000);
}

/** 2차 지급 — 지금 남은 결제분으로 다시 정산하고 1차에 보낸 돈을 뺀다. 환불이 1차보다 커서 음수면 멈춘다(창업자에게서 돌려받아야 함) */
export function secondPayout(paidNow: readonly number[], feeBps: number, firstSent: number): { gross: number; fee: number; net: number; amount: number } {
  const money = paidNow.length ? settle(paidNow, feeBps) : { gross: 0, fee: 0, net: 0 };
  const amount = money.net - firstSent;
  if (amount < 0) throw new Error("FUNDING_REFUND_EXCEEDS_FIRST");
  return { ...money, amount };
}

/** 참여 금액 = 값 × 수량(원 단위 정수) */
export function pledgeAmount(reward: Pick<Reward, "price">, quantity: number): number {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) throw new Error("FUNDING_QUANTITY_INVALID");
  const amount = reward.price * quantity;
  if (!isWon(amount)) throw new Error("FUNDING_AMOUNT_INVALID");
  return amount;
}

/** 나이스페이 주문 번호 규칙(64자 안 · 영문 숫자 _) — 참여 번호에서 나온 고정 번호 */
const compact = (id: string) => id.replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
export const cardOrderId = (pledgeId: string, attempt = 0) => `fcard_${compact(pledgeId)}${attempt ? `_${attempt}` : ""}`;
export const chargeOrderIdFor = (pledgeId: string) => `fpay_${compact(pledgeId)}`;
export const cancelOrderIdFor = (pledgeId: string) => `fcancel_${compact(pledgeId)}`;
export const expireOrderIdFor = (pledgeId: string) => `fexpire_${compact(pledgeId)}`;

/** 화면용 금액 */
export const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;

/** 약관 판 — 약관 초안(docs/펀딩-약관-초안-2026-12-08.md, 직접 판매 구조)이 들어가면 판을 올린다 */
export const FUNDING_TERMS_VERSION = "draft-2026-12-09-direct";
/** 창업자 공급 약정 판 — 동의 문장은 lib/funding/copy.ts FUNDING_COPY.supply.lines */
export const SUPPLY_TERMS_VERSION = "supply-draft-2026-12-09";
/** 참여 때 받는 동의 칸 — 모델마다 다르다(direct: 파는 곳 · 만드는 곳 / broker: 중개자). ship = 보내는 달 약정(전자상거래법 제15조 ① 단서 — 따로 약정한 공급 시기) */
export const PLEDGE_AGREEMENTS = ["seller", "broker", "ship", "charge", "cancel"] as const;
export type PledgeAgreement = (typeof PLEDGE_AGREEMENTS)[number];
export const pledgeAgreementsFor = (model: SellerModel): readonly PledgeAgreement[] => (model === "direct" ? ["seller", "ship", "charge", "cancel"] : ["broker", "ship", "charge", "cancel"]);
