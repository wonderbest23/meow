import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { saveAutonomy } from "../../../../lib/prefs/autonomy";
import { autonomyStore } from "../../../../lib/prefs/autonomy-server";
import { settingReply } from "../../../../lib/talk/no-ai-turns";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

// '어디까지 알아서 할까요' — 로그인한 본인의 단계 읽기 · 바꾸기. 규칙은 lib/prefs/autonomy.ts(saveAutonomy), 시험은 scripts/prefs-autonomy.test.ts
// 저장했으면 고른 단계의 한 줄(line)을 함께 돌려준다 — 첫 대화 선택지가 AI 를 부르지 않고 그 한 줄로 답한다(lib/talk/no-ai-turns.ts, scripts/no-ai-turns.test.ts)
export async function GET() {
  const identity = await agentIdentity();
  if (!identity) return NextResponse.json({ error: { code: "ACCOUNT_LOGIN_REQUIRED", message: "로그인이 필요해요." } }, { status: 401, headers: NO_STORE });
  return NextResponse.json({ level: await autonomyStore().read(identity.ownerHash) }, { headers: NO_STORE });
}

export async function PUT(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const identity = await agentIdentity();
  const body = await request.json().catch(() => null) as { level?: unknown } | null;
  const result = await saveAutonomy(autonomyStore(), identity?.ownerHash ?? null, body?.level);
  const line = result.status === 200 ? settingReply(body?.level) : null;
  return NextResponse.json(line ? { ...result.body, line } : result.body, { status: result.status, headers: NO_STORE });
}
