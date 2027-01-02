import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { findProjectIdByPlan } from "../project-repository";
import { getLandingAlertPhone, getLandingForProject, saveLandingDraft, setLandingAlertPhone } from "../landing/repository";
import type { LandingDraft, LandingSiteRecord } from "../landing/domain";
import { normalizeAlertPhone } from "../notify/customer-sms";
import { readDomainRequest, registrantConsent, type DomainRegistrant, type DomainRequest } from "../landing/domain-purchase";
import {
  activeCareTerm, careRenewable, fixesLeft, HOMEPAGE_WORK_ERRORS, homepageCareTerms, homepageMakeState, homepageWorkOnSale, openFixes, readHomepageWork, stepHomepageWork,
  type HomepageFix, type HomepageMakeState, type HomepageWork, type HomepageWorkAction, type HomepageWorkError, type HomepageWorkKind,
} from "../landing/homepage-work";
import { HOMEPAGE_CARE_PRODUCT_NAME, HOMEPAGE_MAKE_PRODUCT_NAME } from "./domain";
import { refundAsked } from "./refund-requests";

/*
 * 홈페이지 제작 · 홈페이지 관리 주문 — 결제된 주문(payment_orders)의 opportunity.work 에 일의 기록을 둔다(새 표 없음).
 *   손님 길: app/api/plan/homepage-work · 운영자 길: app/api/admin/payments/homepage-work · 공개 = 완성: landing/publish 라우트
 *   운영자가 손님 초안을 여는 문은 '결제됐고(환불 안 함) 지금 할 일이 있는 주문'에서만 열린다(homepageDoorOpen).
 * 기록을 바꿀 때는 읽은 때(updated_at)가 그대로일 때만 쓴다 — 손님과 운영자가 동시에 눌러도 한쪽 기록이 사라지지 않게.
 */
const NAMES: Record<string, HomepageWorkKind> = { [HOMEPAGE_MAKE_PRODUCT_NAME]: "make", [HOMEPAGE_CARE_PRODUCT_NAME]: "care" };
const COLUMNS = "order_id, order_name, status, amount, owner_id, guest_token_hash, customer_email, opportunity, confirmed_at, created_at, updated_at";

export type HomepageWorkRow = {
  order_id: string; order_name: string; status: string; amount: number; owner_id: string | null; guest_token_hash: string; customer_email: string | null;
  opportunity: Record<string, unknown> | null; confirmed_at: string | null; created_at: string; updated_at: string; founder_profile?: Record<string, unknown> | null;
};
export type HomepageWorkOrder = {
  orderId: string; kind: HomepageWorkKind; planId: string; ownerId: string; ownerHash: string; email: string | null; phone: string | null; amount: number; paidAt: string;
  work: HomepageWork; address: DomainRequest | null; row: HomepageWorkRow;
  /** 공개한 뒤 주소 몫을 돌려준 만들기 주문 — 만든 홈페이지는 손님 것으로 남고 주소만 닫힌다 */
  addressClosed: boolean;
};

export class HomepageWorkFailure extends Error {
  constructor(readonly code: HomepageWorkError | "NOT_FOUND" | "BUSY" | "NO_HOMEPAGE" | "DOOR_CLOSED" | "ADDRESS_TAKEN" | "ADDRESS_BUSY", message: string, readonly status = 409) { super(message); }
}
const fail = (code: HomepageWorkError) => new HomepageWorkFailure(code, HOMEPAGE_WORK_ERRORS[code]);
const notFound = () => new HomepageWorkFailure("NOT_FOUND", "맡긴 주문을 찾지 못했어요.", 404);

/* 합성 미리보기(메모리)에서만 쓰는 주문 칸 — 운영은 늘 Supabase */
const memory = (() => { const holder = globalThis as typeof globalThis & { __homepageWorkRows?: Map<string, HomepageWorkRow> }; return holder.__homepageWorkRows ??= new Map(); })();
export function seedHomepageWorkRow(row: HomepageWorkRow) { if (!getServerSupabase()) memory.set(row.order_id, structuredClone(row)); }

/** 지금 새로 살 수 있는지 — 약관을 알린 뒤 정한 날부터(합성 미리보기는 화면을 보려고 늘 연다) */
export const homepageWorkOpen = () => homepageWorkOnSale() || syntheticPreviewEnabled();

function toOrder(row: HomepageWorkRow): HomepageWorkOrder | null {
  const kind = NAMES[row.order_name];
  const opportunity = row.opportunity ?? {};
  const planId = typeof opportunity.planId === "string" ? opportunity.planId : "";
  if (!kind || !planId || !row.owner_id) return null;
  const work = readHomepageWork(opportunity.work), addressClosed = row.status === "partial_canceled";
  /* 일부 환불은 약관이 정한 '공개 뒤 주소 몫'일 때만 맡긴 일이 남는다. 그 밖의 일부 환불은 닫힌 주문 */
  if (addressClosed && !(kind === "make" && work.approvedAt)) return null;
  const phone = typeof opportunity.noticePhone === "string" && /^010\d{8}$/.test(opportunity.noticePhone) ? opportunity.noticePhone : null;
  return { orderId: row.order_id, kind, planId, ownerId: row.owner_id, ownerHash: row.guest_token_hash, email: row.customer_email, phone, amount: Number(row.amount), paidAt: row.confirmed_at ?? row.created_at, work, address: addressClosed ? null : readDomainRequest(opportunity.domainRequest), row, addressClosed };
}

/** 살아 있는 주문 — 결제됐고 전액 환불하지 않은 것(공개 뒤 주소 몫만 돌려준 만들기 주문도 남는다). 최신순 */
const LIVE = ["done", "partial_canceled"];
export async function listHomepageWork(filter: { ownerId?: string; planId?: string; orderId?: string } = {}): Promise<HomepageWorkOrder[]> {
  const supabase = getServerSupabase();
  let rows: HomepageWorkRow[];
  if (!supabase) {
    rows = [...memory.values()].filter(row => LIVE.includes(row.status) && (!filter.ownerId || row.owner_id === filter.ownerId) && (!filter.orderId || row.order_id === filter.orderId))
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).map(row => structuredClone(row));
  } else {
    let query = supabase.from("payment_orders").select(COLUMNS).in("order_name", Object.keys(NAMES)).in("status", LIVE);
    if (filter.ownerId) query = query.eq("owner_id", filter.ownerId);
    if (filter.orderId) query = query.eq("order_id", filter.orderId);
    const { data, error } = await query.order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    rows = (data ?? []) as unknown as HomepageWorkRow[];
  }
  return rows.flatMap(row => toOrder(row) ?? []).filter(order => !filter.planId || order.planId === filter.planId);
}

/** 이 사업의 홈페이지 제작을 맡겼는지(환불한 것은 아니다) */
export const homepageMakeHired = async (ownerId: string, planId: string): Promise<boolean> => (await listHomepageWork({ ownerId, planId })).some(order => order.kind === "make");

async function readOrder(orderId: string): Promise<HomepageWorkOrder> {
  const [order] = await listHomepageWork({ orderId });
  if (!order) throw notFound();
  return order;
}

/** 읽은 뒤 아무도 바꾸지 않았을 때만 쓴다 — 바뀌었으면 false */
async function writeRow(order: HomepageWorkOrder, patch: { opportunity: Record<string, unknown>; founder_profile?: Record<string, unknown> }): Promise<boolean> {
  const supabase = getServerSupabase();
  const updatedAt = new Date().toISOString();
  if (!supabase) {
    const stored = memory.get(order.orderId);
    if (!stored || stored.status !== "done" || stored.updated_at !== order.row.updated_at) return false;
    memory.set(order.orderId, { ...stored, ...structuredClone(patch), updated_at: new Date(Math.max(Date.now(), Date.parse(stored.updated_at) + 1)).toISOString() });
    return true;
  }
  const { data, error } = await supabase.from("payment_orders").update({ ...patch, updated_at: updatedAt }).eq("order_id", order.orderId).eq("status", "done").eq("updated_at", order.row.updated_at).select("order_id");
  if (error) throw error;
  return Boolean(data?.length);
}

/** 읽고 → 바꾸고 → 쓰기. 그 사이 다른 곳이 바꿨으면 새로 읽어 한 번 더 — 규칙(단계 표)은 늘 새 기록으로 다시 본다 */
async function change(orderId: string, make: (order: HomepageWorkOrder) => { opportunity: Record<string, unknown>; founder_profile?: Record<string, unknown> }, allow: (order: HomepageWorkOrder) => boolean = () => true): Promise<HomepageWorkOrder> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const order = await readOrder(orderId);
    if (!allow(order) || order.addressClosed) throw notFound();
    if (await writeRow(order, make(order))) return readOrder(orderId);
  }
  throw new HomepageWorkFailure("BUSY", "다른 곳에서 방금 바꿨어요. 새로고침한 뒤 다시 눌러 주세요.");
}

function stepped(order: HomepageWorkOrder, action: HomepageWorkAction): Record<string, unknown> {
  const next = stepHomepageWork(order.kind, order.work, action);
  if ("error" in next) throw fail(next.error);
  return { ...order.row.opportunity, work: next.work };
}

/** 운영자 — 다 만들었어요 · 다 고쳤어요 · 검색 등록 */
export const stepHomepageOrder = (orderId: string, action: Extract<HomepageWorkAction, { type: "done" | "search" }>) => change(orderId, order => ({ opportunity: stepped(order, action) }));

/* ── 손님 홈페이지 초안 ── */

export async function homepageSiteOf(planId: string, ownerHash: string): Promise<{ projectId: string; site: LandingSiteRecord } | null> {
  const projectId = await findProjectIdByPlan(planId, ownerHash);
  const site = projectId ? await getLandingForProject(projectId, ownerHash) : null;
  return projectId && site ? { projectId, site } : null;
}
async function siteOf(order: HomepageWorkOrder) {
  const found = await homepageSiteOf(order.planId, order.ownerHash);
  if (!found) throw new HomepageWorkFailure("NO_HOMEPAGE", "이 손님의 홈페이지를 찾지 못했어요.", 404);
  return found;
}

/** 운영자가 이 손님의 초안을 열어도 되는 때 — 만드는 중이거나, 고쳐 달라는 요청이 남아 있을 때만 */
export const homepageDoorOpen = (order: Pick<HomepageWorkOrder, "kind" | "work">) => (order.kind === "make" ? homepageMakeState(order.work) === "making" : openFixes(order.work).length > 0);

/** 만들기 시작 — 맡기기 전 초안을 주문에 남긴다(공개 전에 환불하면 이 모습으로 되돌린다) */
export async function startHomepageMake(orderId: string): Promise<HomepageWorkOrder> {
  const { site } = await siteOf(await readOrder(orderId));
  return change(orderId, order => ({ opportunity: stepped(order, { type: "start" }), founder_profile: { homepageBefore: site.draft } }));
}

export async function openHomepageDraft(orderId: string): Promise<{ order: HomepageWorkOrder; site: LandingSiteRecord }> {
  const order = await readOrder(orderId);
  if (!homepageDoorOpen(order)) throw new HomepageWorkFailure("DOOR_CLOSED", "지금은 고칠 일이 없는 주문이라 열 수 없어요.", 403);
  return { order, site: (await siteOf(order)).site };
}

export async function saveHomepageDraft(orderId: string, draft: LandingDraft, expectedUpdatedAt: string): Promise<LandingSiteRecord> {
  const { order, site } = await openHomepageDraft(orderId);
  return saveLandingDraft(site.projectId, order.ownerHash, draft, { expectedUpdatedAt });
}

/** 공개 전에 환불한 주문 — 담당자가 만든 내용을 걷고 맡기기 전 초안으로(공개했거나 시작 전이면 손대지 않는다). 주문은 이미 '환불됨'이라 상태를 가리지 않고 읽는다 */
export async function restoreHomepageBefore(orderId: string): Promise<void> {
  const supabase = getServerSupabase();
  let row: HomepageWorkRow | null;
  if (supabase) {
    const { data, error } = await supabase.from("payment_orders").select(`${COLUMNS}, founder_profile`).eq("order_id", orderId).maybeSingle();
    if (error) throw error;
    row = data as unknown as HomepageWorkRow | null;
  } else row = memory.get(orderId) ?? null;
  const order = row ? toOrder(row) : null;
  const before = row?.founder_profile?.homepageBefore as LandingDraft | undefined;
  if (!order || order.kind !== "make" || order.work.approvedAt || !before) return;
  const found = await homepageSiteOf(order.planId, order.ownerHash);
  if (found) await saveLandingDraft(found.projectId, order.ownerHash, { ...before, slug: found.site.draft.slug });
}

/** 손님 주소의 머리에 실을 소유 확인 태그 — 검색 등록 칸에 적은 것만(결제된 주문의 그 주소만) */
export async function homepageSearchTags(host: string): Promise<{ naver?: string; google?: string } | null> {
  const supabase = getServerSupabase();
  if (!supabase) return (await listHomepageWork()).find(order => order.work.search?.host === host)?.work.search ?? null;
  const { data, error } = await supabase.from("payment_orders").select("opportunity").eq("order_name", HOMEPAGE_MAKE_PRODUCT_NAME).eq("status", "done").eq("opportunity->work->search->>host", host).order("created_at", { ascending: false }).limit(1);
  if (error) throw error;
  return readHomepageWork((data?.[0]?.opportunity as { work?: unknown } | null)?.work).search ?? null;
}

/* ── 손님 ── */

/**
 * 지금 공개하면 안 되는 까닭(없으면 null)
 *   제작 중(또는 수정 중) — 반쯤 만든 초안이 손님에게 나가지 않게, 다 만들었다고 알린 뒤에 공개한다
 *   환불 답을 기다리는 중 — 환불은 요청한 때로 세어 전액인데, 그 사이 공개하면 만든 홈페이지까지 남는다(2026-12-29 독립 대조). 요청이 거절되면 다시 열린다
 */
export async function homepagePublishBlock(ownerId: string, planId: string): Promise<"HOMEPAGE_BEING_MADE" | "HOMEPAGE_REFUND_ASKED" | null> {
  const makes = (await listHomepageWork({ ownerId, planId })).filter(order => order.kind === "make");
  if (makes.some(order => homepageMakeState(order.work) === "making")) return "HOMEPAGE_BEING_MADE";
  for (const order of makes) if (homepageMakeState(order.work) === "ready" && await refundAsked(order.orderId)) return "HOMEPAGE_REFUND_ASKED";
  return null;
}

/** 손님이 홈페이지를 공개했다 — 확인을 기다리던 주문이면 완성으로 적는다. 돌려주는 값은 완성된 주문(없으면 null) */
export async function approveHomepageMake(ownerId: string, planId: string): Promise<HomepageWorkOrder | null> {
  const ready = (await listHomepageWork({ ownerId, planId })).find(order => order.kind === "make" && homepageMakeState(order.work) === "ready");
  return ready ? change(ready.orderId, order => ({ opportunity: stepped(order, { type: "approve" }) })) : null;
}

/** 고쳐 주세요 — 만들기 주문이면 확인 중일 때, 공개 뒤에는 지금 기간의 관리 주문에 남긴다 */
export async function askHomepageFix(ownerId: string, planId: string, text: string): Promise<HomepageWorkOrder> {
  const orders = await listHomepageWork({ ownerId, planId });
  const make = orders.find(order => order.kind === "make" && !order.work.approvedAt);
  const target = make ?? activeCareTerm(homepageCareTerms(orders.filter(order => order.kind === "care")));
  if (!target) throw notFound();
  return change(target.orderId, order => ({ opportunity: stepped(order, { type: "fix", text }) }), order => order.ownerId === ownerId);
}

/** 주소를 정할 차례인지 — 공개했고, 아직 안 정했고, 주소 몫을 돌려주지 않았다 */
const addressOpen = (order: HomepageWorkOrder) => order.kind === "make" && Boolean(order.work.approvedAt) && !order.address && !order.addressClosed;

/** 공개한 뒤 고른 내 주소 — 도메인 처리함(/admin/domains)과 자동 등록이 읽는 자리에 적는다. 한 번 적으면 운영자가 비우기 전까지 바꾸지 않는다 */
export async function askHomepageAddress(ownerId: string, planId: string, domain: string, registrant: DomainRegistrant): Promise<HomepageWorkOrder> {
  const made = (await listHomepageWork({ ownerId, planId })).find(order => addressOpen(order));
  if (!made) throw fail("NOT_APPROVED");
  return change(made.orderId, order => {
    if (order.address) throw new HomepageWorkFailure("ADDRESS_TAKEN", "주소를 이미 정했어요.");
    return { opportunity: { ...order.row.opportunity, domainRequest: { domain, status: "requested", registrant, requestedAt: new Date().toISOString(), agreed: registrantConsent(domain) } } };
  }, order => order.ownerId === ownerId);
}

/** 운영자 — 등록할 수 없는 주소라 손님에게 다른 주소를 다시 받는다(등록을 마친 주소는 비우지 않는다) */
export const clearHomepageAddress = (orderId: string) => change(orderId, order => {
  if (order.kind !== "make" || !order.address || order.address.status === "registered") throw notFound();
  /* 자동 등록이 도는 동안 비우면 등록은 되고 기록만 사라진다 — 끝나거나 손으로 넘어온 뒤에만 비운다 */
  const auto = (order.row.opportunity?.domainRequest as { auto?: { state?: string } } | undefined)?.auto?.state;
  if (auto === "checking" || auto === "in_progress") throw new HomepageWorkFailure("ADDRESS_BUSY", "이 주소를 자동으로 등록하는 중이에요. 끝난 뒤 다시 눌러 주세요.");
  const { domainRequest: _cleared, ...rest } = order.row.opportunity ?? {};
  return { opportunity: rest };
});

export type HomepageWorkView = {
  /** 새로 맡길 수 있는지(지금 파는지 · 이미 맡긴 주문이 있는지) */
  offer: boolean;
  make: { state: HomepageMakeState; fixesLeft: number; fixes: HomepageFix[]; address: { domain: string; registered: boolean } | null; /** 지금 주소를 정할 차례 */ addressOpen: boolean } | null;
  care: { until: string; fixesLeft: number; fixes: HomepageFix[] } | null;
  /** 홈페이지 관리를 (더) 살 수 있는지 */
  careOffer: boolean;
  /** 주소를 정할 차례인데 문의 문자를 받을 번호가 아직 없다 — 그 자리에서 함께 받는다(값에 든 '손님 문의 문자 알림') */
  alertMissing?: boolean;
};

/** 손님 화면이 볼 만큼만 — 이름 · 주소 같은 명의자 정보와 주문 원본은 싣지 않는다 */
export function homepageWorkView(orders: HomepageWorkOrder[], open: boolean, now = Date.now()): HomepageWorkView {
  const make = orders.find(order => order.kind === "make") ?? null;
  const terms = homepageCareTerms(orders.filter(order => order.kind === "care"));
  const care = activeCareTerm(terms, now);
  return {
    offer: open && !make,
    make: make ? { state: homepageMakeState(make.work), fixesLeft: fixesLeft("make", make.work), fixes: make.work.fixes, address: make.address ? { domain: make.address.domain, registered: make.address.status === "registered" } : null, addressOpen: addressOpen(make) } : null,
    care: care ? { until: terms[terms.length - 1].until, fixesLeft: fixesLeft("care", care.work), fixes: care.work.fixes } : null,
    careOffer: open && Boolean(make?.work.approvedAt) && careRenewable(terms, now),
  };
}

/** 손님 화면 — 주문을 읽고, 홈페이지에서 함께 볼 것(공개했는데 완성으로 못 적은 것 · 문의 문자 번호)을 맞춘다 */
export async function homepageWorkViewFor(ownerId: string, ownerHash: string, planId: string): Promise<HomepageWorkView> {
  const read = async () => homepageWorkView(await listHomepageWork({ ownerId, planId }), homepageWorkOpen());
  let view = await read();
  if (view.make?.state !== "ready" && !view.make?.addressOpen) return view;
  const site = (await homepageSiteOf(planId, ownerHash))?.site;
  if (!site) return view;
  if (view.make.state === "ready") {
    /* 공개는 됐는데 그 순간 기록이 실패한 주문 — 다 만들었다고 알린 뒤에 공개한 판이 있으면 여기서 완성으로 적는다 */
    const ready = (await listHomepageWork({ ownerId, planId })).find(order => order.kind === "make")?.work.readyAt;
    const published = site.status === "published" ? site.versions.find(version => version.version === site.publishedVersion)?.publishedAt : null;
    if (!ready || !published || Date.parse(published) <= Date.parse(ready) || !await approveHomepageMake(ownerId, planId)) return view;
    view = await read();
  }
  return { ...view, alertMissing: await getLandingAlertPhone(site.id).catch(() => undefined) === null };
}

/** 주소를 정하며 함께 동의한 문의 문자 번호 — 이미 적어 둔 번호가 있으면 바꾸지 않는다 */
export async function setHomepageAlertPhone(ownerHash: string, planId: string, input: string): Promise<void> {
  const phone = normalizeAlertPhone(input), site = phone ? (await homepageSiteOf(planId, ownerHash))?.site : null;
  if (phone && site && await getLandingAlertPhone(site.id) === null) await setLandingAlertPhone(site.id, phone);
}

/** 카드 승인 바로 앞 — 두 창에서 따로 결제를 열었어도 같은 것을 두 번 받지 않는다. 돌려주는 값은 화면에 보일 까닭(없으면 null) */
export async function homepageWorkPaidTwice(kind: HomepageWorkKind, ownerId: string, planId: string): Promise<string | null> {
  const view = homepageWorkView(await listHomepageWork({ ownerId, planId }), true);
  if (kind === "make" ? view.make : view.care && !view.careOffer) return kind === "make" ? "이미 맡긴 홈페이지라 결제하지 않았어요." : "이미 관리받고 있어 결제하지 않았어요.";
  return null;
}

/** 결제 준비 — 이 상품을 지금 이 사업에 팔 수 없으면 화면에 보일 까닭 */
export async function homepageWorkSaleBlock(kind: HomepageWorkKind, ownerId: string, ownerHash: string, planId: string): Promise<{ error: string; message: string; status: number } | null> {
  if (!homepageWorkOpen()) return { error: "not_open_yet", message: "아직 받기 전이에요. 열리면 홈페이지 화면에서 바로 맡길 수 있어요.", status: 410 };
  const view = homepageWorkView(await listHomepageWork({ ownerId, planId }), true);
  if (kind === "care") {
    if (view.make?.state !== "approved") return { error: "make_first", message: "홈페이지 제작으로 만든 홈페이지를 공개한 뒤에 살 수 있어요.", status: 409 };
    return view.careOffer ? null : { error: "already_paid", message: `이미 관리받고 있어요(${view.care?.until.slice(0, 10) ?? ""}까지). 끝나기 7일 전부터 이어서 살 수 있어요.`, status: 409 };
  }
  if (view.make) return { error: "already_paid", message: "이미 맡긴 홈페이지예요. 홈페이지 화면에서 진행을 볼 수 있어요.", status: 409 };
  return await homepageSiteOf(planId, ownerHash) ? null : { error: "homepage_required", message: "홈페이지 화면을 한 번 연 뒤에 맡겨 주세요.", status: 409 };
}
