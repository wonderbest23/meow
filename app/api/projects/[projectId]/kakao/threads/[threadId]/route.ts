import { NextResponse } from "next/server";
import { z } from "zod";
import { requireGuestIdentity } from "../../../../../../../lib/api-auth";
import { csKakaoEnabled } from "../../../../../../../lib/cs-kakao/config";
import { KAKAO_ROUTE_MESSAGES } from "../../../../../../../lib/cs-kakao/copy";
import { draftKakaoReply } from "../../../../../../../lib/cs-kakao/draft";
import { KAKAO_HEADERS, kakaoFail, kakaoFailure } from "../../../../../../../lib/cs-kakao/http";
import { markKakaoHandled, sendKakaoReply, kakaoThreadView } from "../../../../../../../lib/cs-kakao/server";
import { enforceRateLimit } from "../../../../../../../lib/rate-limit";

/*
 * 카카오 대화 하나(lib/cs-kakao) — 사장님만. 스위치 CS_KAKAO_ENABLED 가 꺼지면 모든 메서드가 404.
 *   GET    대화 · 초안 상태(읽기 — AI 를 부르지 않는다)
 *   POST   { regenerate? } 초안 쓰기 — 대화를 열 때 · [다시 쓰기](AI 국외 이전 동의 문을 지난다 — lib/consent/ai-routes.ts)
 *   PUT    { text, edited, sendId? } [카카오로 보내기] — 사장님이 누른 글을 카카오 Event API 로(AI 없음 · 1건 15원)
 *   PATCH  { handled } 처리 완료 표시 · 되돌리기(AI 없음)
 * 다른 홈페이지의 대화 번호는 404. 손님 글 · 초안 · 키는 기록(로그)에 남기지 않는다.
 */
const draftSchema = z.object({ regenerate: z.boolean().optional() }).strict();
/** sendId: 화면이 누름마다 만드는 번호 — 같은 누름의 다시 시도는 다시 보내지 않는다(lib/cs-kakao/server.ts) */
const sendSchema = z.object({ text: z.string().max(4000), edited: z.boolean(), sendId: z.string().uuid().optional() }).strict();
const handledSchema = z.object({ handled: z.boolean() }).strict();
const threadIdSchema = z.string().uuid();
type Context = { params: Promise<{ projectId: string; threadId: string }> };

async function ids(context: Context) {
  const { projectId, threadId } = await context.params;
  return threadIdSchema.safeParse(threadId).success ? { projectId, threadId } : null;
}

export async function GET(_request: Request, context: Context) {
  if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);
  try {
    const target = await ids(context);
    if (!target) return kakaoFail("THREAD_NOT_FOUND", 404);
    const identity = await requireGuestIdentity();
    return NextResponse.json({ view: await kakaoThreadView(target.projectId, identity.hash, target.threadId) }, { headers: KAKAO_HEADERS });
  } catch (error) {
    return kakaoFailure(error);
  }
}

export async function POST(request: Request, context: Context) {
  if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);
  const limited = await enforceRateLimit("kakao-draft", request, { limit: 30, windowMs: 10 * 60_000, message: KAKAO_ROUTE_MESSAGES.KAKAO_FAILED });
  if (limited) return limited;
  const parsed = draftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return kakaoFail("INVALID_REQUEST", 400);
  try {
    const target = await ids(context);
    if (!target) return kakaoFail("THREAD_NOT_FOUND", 404);
    const identity = await requireGuestIdentity();
    return NextResponse.json({ reply: await draftKakaoReply(target.projectId, identity.hash, target.threadId, { regenerate: parsed.data.regenerate }) }, { headers: KAKAO_HEADERS });
  } catch (error) {
    return kakaoFailure(error);
  }
}

export async function PUT(request: Request, context: Context) {
  if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);
  const limited = await enforceRateLimit("kakao-send", request, { limit: 60, windowMs: 10 * 60_000, message: KAKAO_ROUTE_MESSAGES.KAKAO_FAILED });
  if (limited) return limited;
  const parsed = sendSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return kakaoFail("INVALID_REQUEST", 400);
  try {
    const target = await ids(context);
    if (!target) return kakaoFail("THREAD_NOT_FOUND", 404);
    const identity = await requireGuestIdentity();
    return NextResponse.json({ view: await sendKakaoReply(target.projectId, identity.hash, target.threadId, parsed.data) }, { headers: KAKAO_HEADERS });
  } catch (error) {
    return kakaoFailure(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);
  const parsed = handledSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return kakaoFail("INVALID_REQUEST", 400);
  try {
    const target = await ids(context);
    if (!target) return kakaoFail("THREAD_NOT_FOUND", 404);
    const identity = await requireGuestIdentity();
    return NextResponse.json(await markKakaoHandled(target.projectId, identity.hash, target.threadId, parsed.data.handled), { headers: KAKAO_HEADERS });
  } catch (error) {
    return kakaoFailure(error);
  }
}
