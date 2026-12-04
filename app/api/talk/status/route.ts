import { NextResponse } from "next/server";
import { agentDeps, agentIdentity } from "../../../../lib/agent/remote/server";
import { talkEntryOf } from "../../../../lib/talk/entry";
import { talkGate } from "../../../../lib/talk/gate";

export const runtime = "nodejs";

/*
 * 대화 입구를 보일지 묻는다(lib/talk/entry.ts) — 자율 채팅의 문(lib/talk/gate.ts)을 그대로 지나 본 결과 두 값만.
 *   open: 이 계정이 대화를 쓸 수 있다 → 메뉴 첫 줄 '대화' · home: 앱을 열면 대화가 첫 화면(운영자만)
 * 언제나 200 이다(손님 화면에 401 · 403 · 404 가 찍히지 않게). 이메일 · 운영자 목록 · 까닭은 싣지 않는다. AI 를 부르지 않는다.
 */
export async function GET() {
  const entry = talkEntryOf(talkGate(await agentIdentity(), { isOperator: agentDeps.isOperator }));
  return NextResponse.json({ open: entry.open, home: entry.home }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
