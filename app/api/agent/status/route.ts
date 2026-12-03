import { NextResponse } from "next/server";
import { agentDeps, agentIdentity } from "../../../../lib/agent/remote/server";
import { agentRemoteStatus } from "../../../../lib/agent/remote/service";

export const runtime = "nodejs";

// 화면이 [시작하기] · [서버에서 진행하기] 단추를 보일지 묻는다 — 기능이 켜져 있고(작업 서버 주소 · 열쇠) 운영자 계정일 때만 remote 가 true.
// why(ok · off · login · not_operator)는 단추가 왜 안 보이는지 알아보는 진단용 — 화면은 remote 만 쓴다. 개인정보는 싣지 않는다.
export async function GET() {
  const { remote, why } = agentRemoteStatus(await agentIdentity(), agentDeps);
  return NextResponse.json({ remote, why }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
