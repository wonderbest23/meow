// 합성 미리보기 전용(lib/synthetic-preview.ts) — 가짜 계정이 지금 계정에게 보낸 친구 요청 하나를 만든다(화면 규칙이 수락 · 막기를 눌러 보게).
// 운영에서는 404(미들웨어 · 이 조건 둘 다). 친구 기능 문(스위치 또는 syn_friends=1)도 그대로 지난다. 규칙 시험: scripts/people-friends.test.ts
import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { seedPreviewRequest } from "../../../../lib/people/friends";
import { friendsDeps, NO_STORE } from "../../../../lib/people/friends-server";
import { syntheticPreviewEnabled, syntheticPreviewNotFound } from "../../../../lib/synthetic-preview";

export async function POST(request: Request) {
  if (!syntheticPreviewEnabled()) return syntheticPreviewNotFound();
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const index = Number(new URL(request.url).searchParams.get("n") ?? "1");
  const result = await seedPreviewRequest(await agentIdentity(), index, friendsDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
