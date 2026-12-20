import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedIdentity, requireGuestIdentity } from "../../../../../../lib/api-auth";
import { csReplyEnabled } from "../../../../../../lib/cs-reply/config";
import { REPLY_ROUTE_MESSAGES, type ReplyRouteCode } from "../../../../../../lib/cs-reply/copy";
import { draftLeadReply, leadReplyState, recordReplySent, setSiteReply, siteReplyState } from "../../../../../../lib/cs-reply/server";
import { enforceRateLimit } from "../../../../../../lib/rate-limit";

/*
 * 손님 문의 AI 답 초안(lib/cs-reply) — 사장님만. 스위치 CS_REPLY_ENABLED 가 꺼지면 모든 메서드가 404(없던 길과 같다).
 *   GET    ?leadId= 없으면 홈페이지의 켬 · 공개 여부, 있으면 그 문의의 초안 상태(읽기 — AI 를 부르지 않는다)
 *   POST   { leadId, regenerate? } 초안 쓰기 — 사장님이 문의를 열 때 · [다시 쓰기](AI 국외 이전 동의 문을 지난다 — lib/consent/ai-routes.ts)
 *   PUT    켜기 — 로그인한 계정만(재위탁 동의를 계정에 남긴다 · 동의 문을 지난다)
 *   DELETE 끄기
 *   PATCH  { leadId, via, edited } 보낸 방법만 적고 처리 완료로 표시(보낸 글은 적지 않는다)
 * 주인 확인: 이 프로젝트의 주인 해시로 홈페이지를 찾고, 그 홈페이지의 문의만 본다(다른 홈페이지의 문의 번호는 404).
 * 손님 글 · 초안 · 메일은 기록(로그)에 남기지 않는다. 한국어 한 줄은 lib/cs-reply/copy.ts 에서 읽는다.
 */
const headers = { "Cache-Control": "private, no-store" };
const fail = (code: ReplyRouteCode, status: number) => NextResponse.json({ error: { code, message: REPLY_ROUTE_MESSAGES[code] } }, { status, headers });
const leadIdSchema = z.string().uuid();
const draftSchema = z.object({ leadId: leadIdSchema, regenerate: z.boolean().optional() }).strict();
const sentSchema = z.object({ leadId: leadIdSchema, via: z.enum(["sms", "email"]), edited: z.boolean() }).strict();
type Context = { params: Promise<{ projectId: string }> };

function failure(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  if (code === "CS_REPLY_OFF") return fail("CS_REPLY_OFF", 404);
  if (code === "PROJECT_NOT_FOUND") return fail("PROJECT_NOT_FOUND", 404);
  if (code === "LEAD_NOT_FOUND") return fail("LEAD_NOT_FOUND", 404);
  if (code === "ACCOUNT_LOGIN_REQUIRED") return fail("ACCOUNT_LOGIN_REQUIRED", 401);
  console.warn("[cs-reply]", JSON.stringify({ event: "route_failed", code: /^[A-Z_]{3,40}$/.test(code) ? code : "unknown" }));
  return fail("REPLY_FAILED", 500);
}

export async function GET(request: Request, context: Context) {
  if (!csReplyEnabled()) return fail("CS_REPLY_OFF", 404);
  try {
    const { projectId } = await context.params;
    const identity = await requireGuestIdentity();
    const leadId = new URL(request.url).searchParams.get("leadId");
    if (!leadId) return NextResponse.json({ site: await siteReplyState(projectId, identity.hash) }, { headers });
    if (!leadIdSchema.safeParse(leadId).success) return fail("INVALID_REQUEST", 400);
    return NextResponse.json({ reply: await leadReplyState(projectId, identity.hash, leadId) }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, context: Context) {
  if (!csReplyEnabled()) return fail("CS_REPLY_OFF", 404);
  const limited = await enforceRateLimit("cs-reply-draft", request, { limit: 30, windowMs: 10 * 60_000, message: REPLY_ROUTE_MESSAGES.REPLY_FAILED });
  if (limited) return limited;
  const parsed = draftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("INVALID_REQUEST", 400);
  try {
    const { projectId } = await context.params;
    const identity = await requireGuestIdentity();
    return NextResponse.json({ reply: await draftLeadReply(projectId, identity.hash, parsed.data.leadId, { regenerate: parsed.data.regenerate }) }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(_request: Request, context: Context) {
  if (!csReplyEnabled()) return fail("CS_REPLY_OFF", 404);
  try {
    const { projectId } = await context.params;
    const identity = await requireAuthenticatedIdentity();
    return NextResponse.json({ site: await setSiteReply(projectId, identity, true) }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  if (!csReplyEnabled()) return fail("CS_REPLY_OFF", 404);
  try {
    const { projectId } = await context.params;
    const identity = await requireGuestIdentity();
    return NextResponse.json({ site: await setSiteReply(projectId, identity, false) }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  if (!csReplyEnabled()) return fail("CS_REPLY_OFF", 404);
  const limited = await enforceRateLimit("cs-reply-sent", request, { limit: 120, windowMs: 10 * 60_000, message: REPLY_ROUTE_MESSAGES.REPLY_FAILED });
  if (limited) return limited;
  const parsed = sentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("INVALID_REQUEST", 400);
  try {
    const { projectId } = await context.params;
    const identity = await requireGuestIdentity();
    return NextResponse.json(await recordReplySent(projectId, identity.hash, parsed.data.leadId, { via: parsed.data.via, edited: parsed.data.edited }), { headers });
  } catch (error) {
    return failure(error);
  }
}
