import { factorProof } from "../../../../lib/account-protection-server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";

export const runtime = "nodejs";

/* 로그인 2단계 코드 확인 — 참고 앱 factor_proof_confirm 과 같은 일. 로그인 때 둔 '코드 대기'(10분)로만. 스위치 꺼지면 404. AI 를 부르지 않는다 */
export async function POST(request: Request) { const cross = crossSiteBlocked(request); if (cross) return cross; return factorProof(await request.json().catch(() => null)); }
