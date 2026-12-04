import { NextResponse } from "next/server";
import { handleRunEvent } from "../../../../../../lib/agent/remote/events";
import { runEventDeps } from "../../../../../../lib/agent/remote/notices";
import { AGENT_KEY_HEADER } from "../../../../../../lib/agent/remote/token";
import { readBoundedJson } from "../../../../../../lib/http/bounded-json";

export const runtime = "nodejs";

// 작업 상태가 바뀌었다는 알림(서버끼리 — 작업 서버만 부른다. 머리글 x-agent-key). 규칙은 lib/agent/remote/events.ts (시험 scripts/notify-work-wired.test.ts)
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const BODY_MAX_BYTES = 32 * 1024;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await readBoundedJson(request, BODY_MAX_BYTES).catch(() => null);
  const reply = await handleRunEvent({ key: request.headers.get(AGENT_KEY_HEADER), runId: id, body }, runEventDeps());
  return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
}
