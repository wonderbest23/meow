import { NextResponse } from "next/server";
import { agentDeps } from "../../../../lib/agent/remote/server";
import { ERASE_ROWS_ENV, eraseOptions } from "../../../../lib/prefs/erase-rows";
import { suggestEnabled } from "../../../../lib/schedule/config";
import { talkGate } from "../../../../lib/talk/gate";
import { talkHistoryServer } from "../../../../lib/talk/history-server";
import { talkIdentity } from "../../../../lib/talk/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/*
 * 내 설정의 '지우기' 줄을 보일지 — { talk, offers }. 운영자이거나 ERASE_ROWS_ENABLED="1" 이고, 그 기능이 켜져 있을 때만 true.
 * 대화 기록: 서버 기록(TALK_HISTORY_ENABLED)이 켜져 있어야. 지난 제안: 제안(TALK_SUGGEST_ENABLED)이 켜져 있고 운영자여야(제안 API 의 문과 같다).
 * 읽기만 하고 아무것도 지우지 않는다. 규칙 시험: scripts/erase-rows.test.ts
 */
export async function GET() {
  const gate = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return NextResponse.json({ talk: false, offers: false }, { headers: NO_STORE });
  return NextResponse.json(eraseOptions({ operator: gate.operator, switchOn: process.env[ERASE_ROWS_ENV] === "1", history: talkHistoryServer() !== null, suggest: suggestEnabled() }), { headers: NO_STORE });
}
