import { NextResponse } from "next/server";
import { agentDeps } from "../../../../lib/agent/remote/server";
import { kstDay, memoryItem, talkMemoryGate } from "../../../../lib/talk/memory";
import { talkMemoryServer } from "../../../../lib/talk/memory-server";
import { talkIdentity } from "../../../../lib/talk/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const DAY = /^\d{4}-\d{2}-\d{2}$/, MONTH = /^\d{4}-\d{2}$/;

/*
 * 기억 목록 — 참고 앱 GET bubbles(cursor, date) 와 같은 범위: 최신부터 · 쪽 넘김(cursor) · 날짜 하나(date, 한국 날짜) + 달력 부품의 날짜별 개수(day_counts, month 한 달).
 * 문: 기억이 꺼져 있으면(TALK_MEMORY_ENABLED) 로그인 여부와 상관없이 404, 이 계정에게 열리지 않았으면 404(lib/talk/memory.ts talkMemoryGate · talkMemoryFor). AI 를 부르지 않는다.
 * 기억 하나 보기 · 고치기 · 지우기는 ./[path]/route.ts. 규칙 시험: scripts/talk-memory.test.ts
 */
export async function GET(request: Request) {
  const gate = talkMemoryGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: gate.status, headers: NO_STORE });
  const memory = talkMemoryServer({ operator: gate.operator });
  if (!memory) return NextResponse.json({ error: { code: "TALK_CLOSED", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE });
  const params = new URL(request.url).searchParams;
  const date = DAY.test(params.get("date") ?? "") ? params.get("date")! : undefined;
  const month = MONTH.test(params.get("month") ?? "") ? params.get("month")! : (date ?? kstDay(Date.now())).slice(0, 7);
  const cursor = (params.get("cursor") ?? "").slice(0, 40) || undefined;
  const [list, days] = await Promise.all([memory.list(gate.identity.ownerHash, { cursor, day: date }), memory.days(gate.identity.ownerHash, month)]);
  if (!list || !days) return NextResponse.json({ error: { code: "TALK_MEMORY_NOT_READY", message: "기억을 지금 읽지 못했어요. 잠시 뒤에 다시 열어 주세요." } }, { status: 503, headers: NO_STORE });
  return NextResponse.json({ items: list.items.map(memoryItem), next_cursor: list.nextCursor, day_counts: days, month }, { headers: NO_STORE });
}
