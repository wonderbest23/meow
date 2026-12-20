import { NextResponse } from "next/server";
import { z } from "zod";
import { requireGuestIdentity } from "../../../../../../../lib/api-auth";
import { csTalktalkEnabled } from "../../../../../../../lib/cs-talktalk/config";
import { TALK_ROUTE_MESSAGES } from "../../../../../../../lib/cs-talktalk/copy";
import { draftTalkReply } from "../../../../../../../lib/cs-talktalk/draft";
import { TALK_HEADERS, talkFail, talkFailure } from "../../../../../../../lib/cs-talktalk/http";
import { markTalkHandled, sendTalkReply, talkThreadView } from "../../../../../../../lib/cs-talktalk/server";
import { enforceRateLimit } from "../../../../../../../lib/rate-limit";

/*
 * 톡톡 대화 하나(lib/cs-talktalk) — 사장님만. 스위치 CS_TALKTALK_ENABLED 가 꺼지면 모든 메서드가 404.
 *   GET    대화 · 초안 상태(읽기 — AI 를 부르지 않는다)
 *   POST   { regenerate? } 초안 쓰기 — 대화를 열 때 · [다시 쓰기](AI 국외 이전 동의 문을 지난다 — lib/consent/ai-routes.ts)
 *   PUT    { text, edited, sendId? } [톡톡으로 보내기] — 사장님이 누른 글을 톡톡 보내기 API 로(AI 없음)
 *   PATCH  { handled } 처리 완료 표시 · 되돌리기(AI 없음)
 * 다른 홈페이지의 대화 번호는 404. 손님 글 · 초안 · 키는 기록(로그)에 남기지 않는다.
 */
const draftSchema = z.object({ regenerate: z.boolean().optional() }).strict();
/** sendId: 화면이 누름마다 만드는 번호 — 같은 누름의 다시 시도는 다시 보내지 않는다(lib/cs-talktalk/server.ts) */
const sendSchema = z.object({ text: z.string().max(4000), edited: z.boolean(), sendId: z.string().uuid().optional() }).strict();
const handledSchema = z.object({ handled: z.boolean() }).strict();
const threadIdSchema = z.string().uuid();
type Context = { params: Promise<{ projectId: string; threadId: string }> };

async function ids(context: Context) {
  const { projectId, threadId } = await context.params;
  return threadIdSchema.safeParse(threadId).success ? { projectId, threadId } : null;
}

export async function GET(_request: Request, context: Context) {
  if (!csTalktalkEnabled()) return talkFail("TALKTALK_OFF", 404);
  try {
    const target = await ids(context);
    if (!target) return talkFail("THREAD_NOT_FOUND", 404);
    const identity = await requireGuestIdentity();
    return NextResponse.json({ view: await talkThreadView(target.projectId, identity.hash, target.threadId) }, { headers: TALK_HEADERS });
  } catch (error) {
    return talkFailure(error);
  }
}

export async function POST(request: Request, context: Context) {
  if (!csTalktalkEnabled()) return talkFail("TALKTALK_OFF", 404);
  const limited = await enforceRateLimit("talktalk-draft", request, { limit: 30, windowMs: 10 * 60_000, message: TALK_ROUTE_MESSAGES.TALKTALK_FAILED });
  if (limited) return limited;
  const parsed = draftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return talkFail("INVALID_REQUEST", 400);
  try {
    const target = await ids(context);
    if (!target) return talkFail("THREAD_NOT_FOUND", 404);
    const identity = await requireGuestIdentity();
    return NextResponse.json({ reply: await draftTalkReply(target.projectId, identity.hash, target.threadId, { regenerate: parsed.data.regenerate }) }, { headers: TALK_HEADERS });
  } catch (error) {
    return talkFailure(error);
  }
}

export async function PUT(request: Request, context: Context) {
  if (!csTalktalkEnabled()) return talkFail("TALKTALK_OFF", 404);
  const limited = await enforceRateLimit("talktalk-send", request, { limit: 60, windowMs: 10 * 60_000, message: TALK_ROUTE_MESSAGES.TALKTALK_FAILED });
  if (limited) return limited;
  const parsed = sendSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return talkFail("INVALID_REQUEST", 400);
  try {
    const target = await ids(context);
    if (!target) return talkFail("THREAD_NOT_FOUND", 404);
    const identity = await requireGuestIdentity();
    return NextResponse.json({ view: await sendTalkReply(target.projectId, identity.hash, target.threadId, parsed.data) }, { headers: TALK_HEADERS });
  } catch (error) {
    return talkFailure(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  if (!csTalktalkEnabled()) return talkFail("TALKTALK_OFF", 404);
  const parsed = handledSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return talkFail("INVALID_REQUEST", 400);
  try {
    const target = await ids(context);
    if (!target) return talkFail("THREAD_NOT_FOUND", 404);
    const identity = await requireGuestIdentity();
    return NextResponse.json(await markTalkHandled(target.projectId, identity.hash, target.threadId, parsed.data.handled), { headers: TALK_HEADERS });
  } catch (error) {
    return talkFailure(error);
  }
}
