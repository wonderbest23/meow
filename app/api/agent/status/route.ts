import { NextResponse } from "next/server";
import { agentDeps, agentIdentity } from "../../../../lib/agent/remote/server";
import { agentRemoteAvailable } from "../../../../lib/agent/remote/service";

export const runtime = "nodejs";

// 화면이 [서버에서 진행하기] 단추를 보일지 묻는다 — 기능이 켜져 있고(작업 서버 주소 · 열쇠) 운영자 계정일 때만 true. 까닭은 알리지 않는다.
export async function GET() {
  const remote = agentRemoteAvailable(await agentIdentity(), agentDeps);
  return NextResponse.json({ remote }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
