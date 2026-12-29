import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { hasAdminSession } from "../../../../../lib/support-chat/admin-auth";
import { landingDraftSchema } from "../../../../../lib/landing/domain";
import { LANDING_CONFLICT_MESSAGE } from "../../../../../lib/landing/save-contract";
import { HOMEPAGE_WORK_MESSAGES, homepageCareTerms, homepageMakeState, openFixes } from "../../../../../lib/landing/homepage-work";
import { homepageDoorOpen, homepageSiteOf, HomepageWorkFailure, listHomepageWork, openHomepageDraft, saveHomepageDraft, startHomepageMake, stepHomepageOrder, type HomepageWorkOrder } from "../../../../../lib/payments/homepage-work-orders";
import { mailHomepageReady } from "../../../../../lib/payments/homepage-work-notices";

export const runtime = "nodejs";

/*
 * 운영자 — 홈페이지 제작 · 홈페이지 관리 처리함(/admin/makes).
 * GET              — 결제된 주문 목록(할 일이 있는 것부터)
 * GET  ?orderId=   — 그 손님의 홈페이지 초안(만드는 중 · 고칠 일이 있을 때만 열린다)
 * PUT              — 초안 저장(같은 문)
 * POST             — start(만들기 시작) · done(다 만들었어요 / 다 고쳤어요) · search(검색 등록)
 * 손님 문의 · 계획서 · 다른 사업은 이 길로 나가지 않는다.
 */
function privateJson(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}
const fail = (code: string, status: number, message: string = HOMEPAGE_WORK_MESSAGES[code as keyof typeof HOMEPAGE_WORK_MESSAGES]) => privateJson({ error: { code, message } }, { status });

async function authorize() {
  return await hasAdminSession("payments") ? null : fail("ADMIN_AUTH_REQUIRED", 401);
}
function failure(error: unknown) {
  if (error instanceof HomepageWorkFailure) return fail(error.code, error.status, error.message);
  if (error instanceof ZodError) return fail("INVALID_REQUEST", 400);
  if (error instanceof Error && error.message === "LANDING_DRAFT_CONFLICT") return fail(error.message, 409, LANDING_CONFLICT_MESSAGE);
  if (error instanceof Error && error.message === "SLUG_TAKEN") return fail(error.message, 409);
  console.error("[admin/homepage-work] failed", error);
  return fail("HOMEPAGE_WORK_FAILED", 503);
}

async function row(order: HomepageWorkOrder, all: HomepageWorkOrder[]) {
  const found = await homepageSiteOf(order.planId, order.ownerHash).catch(() => null);
  const site = found?.site;
  const term = order.kind === "care" ? homepageCareTerms(all.filter(item => item.kind === "care" && item.ownerId === order.ownerId && item.planId === order.planId)).find(item => item.orderId === order.orderId) : null;
  return {
    orderId: order.orderId, kind: order.kind, paidAt: order.paidAt, amount: order.amount, phone: order.phone, email: order.email,
    state: order.kind === "make" ? homepageMakeState(order.work) : openFixes(order.work).length ? "making" : "approved",
    until: term?.until ?? null, work: order.work, door: homepageDoorOpen(order), address: order.address?.domain ?? null, addressClosed: order.addressClosed,
    site: site ? { name: site.draft.businessName, live: site.status === "published" ? `/launch/${site.publishedSlug ?? site.slug}` : null, customDomain: site.customDomain ?? null } : null,
  };
}
async function list() {
  const all = await listHomepageWork();
  const rows = await Promise.all(all.map(order => row(order, all)));
  const waiting = (item: { state: string }) => (item.state === "paid" || item.state === "making" ? 0 : 1);
  /* 할 일끼리는 먼저 결제한 것부터 — 마감이 가까운 순서다 */
  return rows.sort((a, b) => waiting(a) - waiting(b) || (waiting(a) ? 0 : Date.parse(a.paidAt) - Date.parse(b.paidAt)));
}

export async function GET(request: Request) {
  const unauthorized = await authorize();
  if (unauthorized) return unauthorized;
  try {
    const orderId = new URL(request.url).searchParams.get("orderId");
    if (!orderId) return privateJson({ orders: await list() });
    const { site } = await openHomepageDraft(orderId.slice(0, 128));
    return privateJson({ draft: site.draft, updatedAt: site.updatedAt });
  } catch (error) { return failure(error); }
}

const orderId = z.string().min(1).max(128);
const putSchema = z.object({ orderId, draft: landingDraftSchema, expectedUpdatedAt: z.string().datetime({ offset: true }) });
export async function PUT(request: Request) {
  const unauthorized = await authorize();
  if (unauthorized) return unauthorized;
  try {
    const body = putSchema.parse(await request.json().catch(() => null));
    const site = await saveHomepageDraft(body.orderId, body.draft, body.expectedUpdatedAt);
    return privateJson({ draft: site.draft, updatedAt: site.updatedAt });
  } catch (error) { return failure(error); }
}

const postSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), orderId }),
  z.object({ action: z.literal("done"), orderId }),
  z.object({ action: z.literal("search"), orderId, naver: z.string().max(400).default(""), google: z.string().max(400).default(""), finished: z.boolean().default(false) }),
]);
export async function POST(request: Request) {
  const unauthorized = await authorize();
  if (unauthorized) return unauthorized;
  try {
    const body = postSchema.parse(await request.json().catch(() => null));
    let mailed = false;
    if (body.action === "start") await startHomepageMake(body.orderId);
    else if (body.action === "done") mailed = await mailHomepageReady(await stepHomepageOrder(body.orderId, { type: "done" }));
    else {
      const [order] = await listHomepageWork({ orderId: body.orderId });
      const host = order ? (await homepageSiteOf(order.planId, order.ownerHash))?.site.customDomain ?? "" : "";
      await stepHomepageOrder(body.orderId, { type: "search", host, naver: body.naver, google: body.google, finished: body.finished });
    }
    return privateJson({ orders: await list(), mailed });
  } catch (error) { return failure(error); }
}
