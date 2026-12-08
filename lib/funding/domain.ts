import { kstDeadlineEnd, validShipMonth, type ChargeMode } from "./config";

/*
 * 보상형 펀딩 순수 도메인 — 모집(campaign) · 보상(reward) · 참여(pledge) · 지급(payout)의 모양과 상태 기계. 네트워크 · 저장소를 모른다.
 * 법의 선(설계: 저장소 밖 docs/연동-펀딩-설계-2026-12-08.md 2~3장):
 *   - 실제 돈은 보상형(돈을 내고 물건 · 서비스를 받음)만. 수익 · 원금 · 이자 · 배당 · 지분 같은 말이 든 모집은 열 수 없다(FORBIDDEN_TERMS).
 *   - 오늘창업 = 통신판매중개자, 창업자 = 판매자(신원 다섯 칸이 없으면 공개 불가), 나이스페이 = 결제 · 보관 · 지급(지급대행 포트로만).
 *   - 목표에 못 미치면 아무것도 결제하지 않는다(결제 예약) / 바로 결제 모드면 전부 취소.
 *   - 금액은 원 단위 정수. 모은 돈 = 지급 + 수수료(원 단위까지).
 * 규칙 시험: scripts/funding-rules.test.ts
 */

export type CampaignStatus = "draft" | "review" | "public" | "succeeded" | "failed" | "canceled";
export type PledgeStatus = "card_pending" | "reserved" | "charging" | "paid" | "charge_failed" | "canceled" | "refunded";
export type PayoutStatus = "waiting_contract" | "requested" | "done" | "failed";

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "초안", review: "확인 대기", public: "모집 중", succeeded: "목표 달성", failed: "목표 미달", canceled: "취소됨",
};
export const PLEDGE_STATUS_LABEL: Record<PledgeStatus, string> = {
  card_pending: "카드 등록 전", reserved: "결제 예약됨", charging: "결제 중", paid: "결제됨", charge_failed: "결제 실패", canceled: "취소됨", refunded: "환불됨",
};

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
  /** 나이스페이 지급대행 서브몰 번호(계약 뒤 등록) */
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
  termsVersion: string; agreedAt: string;
  createdAt: string; updatedAt: string;
};

export type Payout = {
  id: string; campaignId: string; gross: number; fee: number; net: number; status: PayoutStatus;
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

export function campaignProblems(input: Pick<Campaign, "title" | "summary" | "goalAmount" | "deadline" | "seller" | "withdrawalNote"> & { rewards: Array<Pick<Reward, "name" | "price" | "quantity" | "shipMonth" | "delayPromise">> }, now: Date): Problem[] {
  const out: Problem[] = [];
  if (!input.title.trim()) out.push({ field: "title", message: "무엇을 파는지 제목을 적어 주세요" });
  if (input.title.length > 60) out.push({ field: "title", message: "제목은 60자 안으로" });
  if (!input.summary.trim()) out.push({ field: "summary", message: "무엇을 · 어떻게 만드는지 적어 주세요" });
  if (input.summary.length > 3000) out.push({ field: "summary", message: "설명은 3000자 안으로" });
  if (!isWon(input.goalAmount) || input.goalAmount < MIN_GOAL || input.goalAmount > MAX_GOAL) out.push({ field: "goalAmount", message: "목표 금액은 1만 원에서 10억 원 사이 원 단위로" });
  const end = kstDeadlineEnd(input.deadline);
  if (!end) out.push({ field: "deadline", message: "마감일을 골라 주세요" });
  else if (end.getTime() <= now.getTime()) out.push({ field: "deadline", message: "마감일은 오늘 뒤로" });
  else if (end.getTime() - now.getTime() > 60 * 24 * 60 * 60 * 1000) out.push({ field: "deadline", message: "모집은 60일 안으로" });
  for (const { key, label } of SELLER_FIELDS) if (!input.seller[key]?.trim()) out.push({ field: `seller.${key}`, message: `판매자 ${label}을(를) 적어 주세요` });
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
  const texts: Array<[string, string]> = [["title", input.title], ["summary", input.summary], ["withdrawalNote", input.withdrawalNote]];
  input.rewards.forEach((reward, index) => texts.push([`rewards.${index}.name`, reward.name], [`rewards.${index}.delayPromise`, reward.delayPromise]));
  for (const [field, text] of texts) {
    const hits = forbiddenTermsIn(text);
    if (hits.length) out.push({ field, message: `'${hits.join("' · '")}' 같은 말은 쓸 수 없어요 — 물건 · 서비스를 보내는 모집만 열 수 있어요` });
  }
  return out;
}

/** 공개(운영자 확인) 전에 막는 것 — 글 문제 + 수수료율 미정 */
export function publishBlockers(campaign: Campaign, feeBps: number | null, now: Date): Problem[] {
  const out = campaignProblems(campaign, now);
  if (feeBps === null) out.push({ field: "fee", message: "수수료율이 정해지지 않아 모집을 열 수 없어요(사장님 설정 FUNDING_FEE_RATE_BPS)" });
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
  paid: ["refunded", "canceled"],
  canceled: [], refunded: [],
};
export const canMovePledge = (from: PledgeStatus, to: PledgeStatus) => PLEDGE_MOVES[from].includes(to);

/** 수량을 잡고 있는 참여(취소 · 환불 · 결제 실패는 풀어 준다) */
export const holdsQuantity = (status: PledgeStatus) => status === "card_pending" || status === "reserved" || status === "charging" || status === "paid";

/** 목표 계산에 넣는 참여 — 결제 예약 모드는 예약분, 바로 결제 모드는 결제분 */
export const countsTowardGoal = (status: PledgeStatus, mode: ChargeMode) => (mode === "reserve" ? status === "reserved" || status === "charging" || status === "paid" : status === "paid");

export function pledgedTotal(pledges: readonly Pledge[], mode: ChargeMode): number {
  return pledges.filter((pledge) => countsTowardGoal(pledge.status, mode)).reduce((sum, pledge) => sum + pledge.amount, 0);
}

/** 마감 결과 — 합계 ≥ 목표면 달성 */
export const closeOutcome = (total: number, goal: number): "succeeded" | "failed" => (total >= goal ? "succeeded" : "failed");

/** 정산 — 모은 돈(원) = 지급 + 수수료. 수수료는 원 미만 버림(창업자 몫이 늘어나는 쪽) */
export function settle(paidAmounts: readonly number[], feeBps: number): { gross: number; fee: number; net: number } {
  if (!Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps > 10_000) throw new Error("FUNDING_FEE_INVALID");
  for (const amount of paidAmounts) if (!isWon(amount)) throw new Error("FUNDING_AMOUNT_INVALID");
  const gross = paidAmounts.reduce((sum, amount) => sum + amount, 0);
  const fee = Math.floor((gross * feeBps) / 10_000);
  return { gross, fee, net: gross - fee };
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

/** 약관 판 — 약관 초안(docs/펀딩-약관-초안-2026-12-08.md)이 변호사 확인 뒤 들어가면 판을 올린다 */
export const FUNDING_TERMS_VERSION = "draft-2026-12-08";
/** 참여 때 받는 동의 칸 */
export const PLEDGE_AGREEMENTS = ["broker", "charge", "cancel"] as const;
export type PledgeAgreement = (typeof PLEDGE_AGREEMENTS)[number];
