import { DOMAIN_PRODUCT_AMOUNT, HOMEPAGE_MAKE_ADDRESS_AMOUNT, HOMEPAGE_MAKE_PRODUCT_AMOUNT, HOMEPAGE_CARE_DAYS, HOMEPAGE_CARE_FIX_COUNT, HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_CARE_RENEW_DAYS, HOMEPAGE_MAKE_DAYS, HOMEPAGE_MAKE_FIX_COUNT, HOMEPAGE_WORK_SALE_FROM } from "../payments/domain";

/*
 * 홈페이지 제작 · 홈페이지 관리 — 일의 단계(순수 함수, 화면과 서버가 같이 쓴다).
 * 단계는 따로 적지 않고 기록(시작 · 완성 알림 · 공개 · 고치기)에서 읽는다 — 적힌 단계와 기록이 어긋날 수 없다.
 *   paid(결제됨) → making(만드는 중) → ready(손님 확인) → [고쳐 주세요 = making] → approved(공개 = 완성)
 * 기록은 payment_orders.opportunity.work 에 남는다(lib/payments/homepage-work-orders.ts).
 */
export type HomepageWorkKind = "make" | "care";
export type HomepageFix = { at: string; text: string; doneAt?: string };
/** 검색 등록 — 네이버 서치어드바이저 · 구글 서치콘솔이 준 소유 확인 글자(그 주소의 머리 태그로 나간다)와 등록을 마친 때 */
export type HomepageSearch = { host: string; naver?: string; google?: string; at?: string };
export type HomepageWork = { wish: string; startedAt?: string; readyAt?: string; approvedAt?: string; search?: HomepageSearch; fixes: HomepageFix[] };
export type HomepageMakeState = "paid" | "making" | "ready" | "approved";

export const HOMEPAGE_WISH_MAX = 1000;
export const HOMEPAGE_FIX_MAX = 1000;
export const homepageFixLimit = (kind: HomepageWorkKind) => (kind === "make" ? HOMEPAGE_MAKE_FIX_COUNT : HOMEPAGE_CARE_FIX_COUNT);

const iso = (value: unknown) => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined);
const clip = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** 주문에 남은 기록 읽기 — 없거나 모양이 틀린 칸은 빈 기록으로 */
export function readHomepageWork(value: unknown): HomepageWork {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const fixes = Array.isArray(record.fixes) ? record.fixes.flatMap((item): HomepageFix[] => {
    const at = iso((item as HomepageFix | null)?.at), text = clip((item as HomepageFix | null)?.text, HOMEPAGE_FIX_MAX), doneAt = iso((item as HomepageFix | null)?.doneAt);
    return at && text ? [{ at, text, ...(doneAt ? { doneAt } : {}) }] : [];
  }) : [];
  const work: HomepageWork = { wish: clip(record.wish, HOMEPAGE_WISH_MAX), fixes };
  for (const key of ["startedAt", "readyAt", "approvedAt"] as const) { const at = iso(record[key]); if (at) work[key] = at; }
  const search = readSearch(record.search);
  if (search) work.search = search;
  return work;
}

/** 붙여 넣은 것이 태그 전체(<meta … content="…">)여도 확인 글자만 뽑는다. 태그에 그대로 나가므로 영문 · 숫자 · - · _ 만 받는다 */
export function searchToken(value: unknown): string {
  const text = clip(value, 400);
  const token = /content\s*=\s*["']([^"']+)["']/i.exec(text)?.[1] ?? text;
  return /^[A-Za-z0-9_-]{10,100}$/.test(token) ? token : "";
}
function readSearch(value: unknown): HomepageSearch | undefined {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const host = clip(record.host, 100).toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return undefined;
  const naver = searchToken(record.naver), google = searchToken(record.google), at = iso(record.at);
  return { host, ...(naver ? { naver } : {}), ...(google ? { google } : {}), ...(at ? { at } : {}) };
}

export const openFixes = (work: HomepageWork) => work.fixes.filter(fix => !fix.doneAt);
export const fixesLeft = (kind: HomepageWorkKind, work: HomepageWork) => Math.max(0, homepageFixLimit(kind) - work.fixes.length);

export function homepageMakeState(work: HomepageWork): HomepageMakeState {
  if (work.approvedAt) return "approved";
  if (!work.startedAt) return "paid";
  return work.readyAt && !openFixes(work).length ? "ready" : "making";
}

export type HomepageWorkAction = { type: "start" } | { type: "done" } | { type: "approve" } | { type: "fix"; text: string } | { type: "search"; host: string; naver: string; google: string; finished: boolean };
export type HomepageWorkError = "ALREADY_STARTED" | "NOT_STARTED" | "NOT_READY" | "ALREADY_APPROVED" | "NOT_APPROVED" | "NOTHING_TO_FIX" | "NO_FIX_LEFT" | "FIX_TEXT" | "NO_ADDRESS";
export const HOMEPAGE_WORK_ERRORS: Record<HomepageWorkError, string> = {
  ALREADY_STARTED: "이미 제작을 시작한 주문이에요.",
  NOT_STARTED: "먼저 제작 시작을 눌러 주세요.",
  NOT_READY: "아직 제작 중이에요. 완료되면 알려 드릴게요.",
  ALREADY_APPROVED: "이미 공개해서 제작이 완료된 주문이에요.",
  NOT_APPROVED: "홈페이지를 공개한 뒤에 할 수 있어요.",
  NOTHING_TO_FIX: "수정 요청이 없어요.",
  NO_FIX_LEFT: "수정 횟수를 모두 사용했어요.",
  FIX_TEXT: "수정할 내용을 5자 이상 입력해 주세요.",
  NO_ADDRESS: "도메인이 연결된 뒤에 검색 등록을 할 수 있어요.",
};
/** 길(app/api)에서 돌려주는 글 — 손님 · 운영자가 같이 읽는다 */
export const HOMEPAGE_WORK_MESSAGES = {
  ACCOUNT_LOGIN_REQUIRED: "로그인한 뒤 볼 수 있어요.",
  ADMIN_AUTH_REQUIRED: "관리자 로그인이 필요해요.",
  HOMEPAGE_WORK_FAILED: "처리하지 못했어요. 잠시 후 다시 시도해 주세요.",
  RATE_LIMITED: "너무 자주 눌렀어요. 잠시 후 다시 시도해 주세요.",
  PLAN_REQUIRED: "사업을 선택해 주세요.",
  INVALID_REQUEST: "보낸 내용을 확인해 주세요.",
  CONSENT_REQUIRED: "명의자 정보를 등록기관에 전하는 데 동의해 주세요.",
  DOMAIN_INVALID: "도메인은 영문으로, .kr · .co.kr · .com 중 하나로 입력해 주세요.",
  DOMAIN_TAKEN: "이미 사용 중인 도메인이에요. 다른 도메인을 입력해 주세요.",
  SLUG_TAKEN: "이 무료 주소는 다른 홈페이지가 쓰고 있어요.",
  HOMEPAGE_BEING_MADE: "제작 중이에요. 완료되면 공개할 수 있어요.",
  HOMEPAGE_REFUND_ASKED: "환불 요청을 확인하고 있어요. 답변을 받은 뒤 공개할 수 있어요.",
  HOMEPAGE_MAKE_ADDRESS: "홈페이지 제작에 포함된 도메인이에요. ‘다른 도메인 요청’을 눌러 주세요.",
} as const;

/** 한 걸음 — 할 수 없는 걸음이면 까닭(위 표)을 돌려주고 기록은 그대로다 */
export function stepHomepageWork(kind: HomepageWorkKind, work: HomepageWork, action: HomepageWorkAction, now = new Date()): { work: HomepageWork } | { error: HomepageWorkError } {
  const at = now.toISOString();
  const state = homepageMakeState(work);
  const closed = () => work.fixes.map(fix => (fix.doneAt ? fix : { ...fix, doneAt: at }));
  if (action.type === "fix") {
    const text = clip(action.text, HOMEPAGE_FIX_MAX);
    if (kind === "make" && state === "approved") return { error: "ALREADY_APPROVED" };
    if (kind === "make" && state !== "ready") return { error: "NOT_READY" };
    if (!fixesLeft(kind, work)) return { error: "NO_FIX_LEFT" };
    if (text.length < 5) return { error: "FIX_TEXT" };
    return { work: { ...work, fixes: [...work.fixes, { at, text }] } };
  }
  if (kind === "care") {
    if (action.type !== "done" || !openFixes(work).length) return { error: "NOTHING_TO_FIX" };
    return { work: { ...work, fixes: closed() } };
  }
  if (action.type === "search") {
    if (state !== "approved") return { error: "NOT_APPROVED" };
    const search = readSearch({ ...action, at: action.finished ? at : undefined });
    return search ? { work: { ...work, search } } : { error: "NO_ADDRESS" };
  }
  if (state === "approved") return { error: "ALREADY_APPROVED" };
  if (action.type === "start") return work.startedAt ? { error: "ALREADY_STARTED" } : { work: { ...work, startedAt: at } };
  if (!work.startedAt) return { error: "NOT_STARTED" };
  if (action.type === "done") return { work: { ...work, readyAt: at, fixes: closed() } };
  return state === "ready" ? { work: { ...work, approvedAt: at } } : { error: "NOT_READY" };
}

const DAY = 86_400_000;
const KST = 9 * 3_600_000;
/** 제작 마감 — 결제일(한국 날짜) 다음 날부터 세어 마지막 날이 끝나는 때. 약관 8조와 같은 셈 */
export function homepageMakeDue(paidAt: string): string {
  const paidDay = Math.floor((Date.parse(paidAt) + KST) / DAY);
  return new Date((paidDay + HOMEPAGE_MAKE_DAYS + 1) * DAY - KST - 1).toISOString();
}
/** 마감이 지났는데 아직 한 번도 완성을 알리지 않았는지 — 완성 뒤의 수정은 제작 기간 밖이다 */
export const homepageMakeLate = (paidAt: string, work: HomepageWork, now = Date.now()) => !work.readyAt && now > Date.parse(homepageMakeDue(paidAt));

/**
 * 홈페이지 관리의 기간 — 결제 순서대로, 각 30일은 '결제일'과 '그때까지의 끝나는 날' 중 늦은 날부터 센다(미리 사도 남은 날이 사라지지 않게).
 */
export function homepageCareTerms<T extends { paidAt: string }>(orders: T[]): Array<T & { from: string; until: string }> {
  let end = 0;
  return orders.filter(order => iso(order.paidAt)).sort((a, b) => Date.parse(a.paidAt) - Date.parse(b.paidAt)).map(order => {
    const from = Math.max(Date.parse(order.paidAt), end);
    end = from + HOMEPAGE_CARE_DAYS * DAY;
    return { ...order, from: new Date(from).toISOString(), until: new Date(end).toISOString() };
  });
}
export const activeCareTerm = <T extends { from: string; until: string }>(terms: T[], now = Date.now()) => terms.find(term => Date.parse(term.from) <= now && now < Date.parse(term.until)) ?? null;
/** 이미 산 기간이 많이 남았으면 또 팔지 않는다 — 끝나기 7일 전부터 */
export const careRenewable = (terms: Array<{ until: string }>, now = Date.now()) => !terms.some(term => Date.parse(term.until) - now > HOMEPAGE_CARE_RENEW_DAYS * DAY);

/** 환불 제안(now = 손님이 요청한 때) — 약관(lib/platform-legal/domain.ts HOMEPAGE_WORK_REFUND_ITEMS)과 같은 셈. 카드 취소는 운영자가 확인하고 누른다 */
export function homepageMakeRefund(amount: number, work: HomepageWork, address: { registeredAt?: string } | null, now = Date.now()): { suggested: number; why: string } {
  /* 요청한 때까지 있었던 일만 본다 — 요청한 뒤에 공개되거나 도메인이 등록돼도 손님 몫이 줄지 않는다 */
  if (!work.approvedAt || now < Date.parse(work.approvedAt)) return { suggested: amount, why: work.approvedAt ? "요청할 때는 공개 전 — 전액" : "공개 전 — 전액" };
  /* 공개 뒤 — 만든 값은 단순 변심으로 돌려주지 않고, 아직 드리지 않은 주소 몫만(전자상거래법 17조 2항 단서: 나눌 수 있고 아직 제공하지 않은 부분) */
  if (!address?.registeredAt || now < Date.parse(address.registeredAt)) return { suggested: Math.min(amount, HOMEPAGE_MAKE_ADDRESS_AMOUNT), why: "공개 뒤 · 도메인 등록 전 — 도메인 비용" };
  if (now - Date.parse(address.registeredAt) <= 7 * DAY) return { suggested: Math.min(amount, DOMAIN_PRODUCT_AMOUNT), why: "도메인 등록 뒤 7일 이내 — 연결·호스팅 비용 전액. 약속과 다르면 수정해 드리거나 환불" };
  const months = Math.min(12, Math.max(1, Math.ceil((now - Date.parse(address.registeredAt)) / (30 * DAY))));
  return { suggested: Math.floor((DOMAIN_PRODUCT_AMOUNT * (12 - months)) / 12), why: `도메인 등록 뒤 ${months}개월 — 연결·호스팅 ${12 - months}개월분. 약속과 다르면 수정해 드리거나 환불` };
}
export function homepageCareRefund(amount: number, work: HomepageWork, until: string, now = Date.now()): { suggested: number; why: string } {
  if (now >= Date.parse(until)) return { suggested: 0, why: "관리 기간 30일 종료" };
  const used = Math.min(HOMEPAGE_CARE_FIX_COUNT, work.fixes.filter(fix => fix.doneAt).length);
  return { suggested: Math.floor((amount * (HOMEPAGE_CARE_FIX_COUNT - used)) / HOMEPAGE_CARE_FIX_COUNT), why: used ? `수정 ${HOMEPAGE_CARE_FIX_COUNT}회 중 ${used}회 사용 — 남은 횟수만큼` : "수정을 사용하지 않음 — 전액" };
}

/** 두 상품을 지금 파는지 — 약관을 알린 뒤 정한 날부터(한국 0시). 서버만 판단하고 화면은 서버가 알려 준 값을 쓴다 */
export function homepageWorkOnSale(now = Date.now(), from = HOMEPAGE_WORK_SALE_FROM): boolean {
  return now >= Date.parse(`${from}T00:00:00+09:00`);
}

/**
 * 지금 이 사업에 권할 상품 하나(값과 함께) — 계획서 끝 · 공개한 홈페이지 · 문의 목록이 같은 답을 쓴다.
 * 파는지 · 이미 맡겼는지는 서버가 정한 값 그대로. 앱 안(값을 보일 수 없다)이거나 앱인지 아직 모르면(null) 없다. 규칙 시험: scripts/rule-paid-offer-moments.test.ts
 */
export function homepageWorkDoor(view: { offer: boolean; careOffer: boolean } | null, inApp: boolean | null): { kind: HomepageWorkKind; amount: number } | null {
  if (!view || inApp !== false) return null;
  if (view.careOffer) return { kind: "care", amount: HOMEPAGE_CARE_PRODUCT_AMOUNT };
  return view.offer ? { kind: "make", amount: HOMEPAGE_MAKE_PRODUCT_AMOUNT } : null;
}

/** 운영자가 손님에게 보낼 문자 글 — 지금 단계에 맞는 한 가지 */
export function homepageWorkSms({ kind, state, work, door, address, name }: { kind: HomepageWorkKind; state: HomepageMakeState; work: HomepageWork; door: boolean; address: string | null; name: string }): string {
  const site = `${name ? `${name} ` : ""}홈페이지`, finished = kind === "make" ? state === "ready" : !door && work.fixes.length > 0;
  const line = finished ? `${site} ${work.fixes.length ? "수정이 완료됐어요" : "제작이 완료됐어요"}. 확인하고 공개해 주세요.`
    : kind === "make" && state === "approved" && !address ? `${site}에 연결할 도메인을 신청해 주세요.` : `${site} 관련해서 연락드려요.`;
  return `[오늘창업] ${line}\nhttps://oneulstart.com/plan/homepage`;
}
