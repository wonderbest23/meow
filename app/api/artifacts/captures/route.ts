import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { artifactApiGate, NO_STORE } from "../../../../lib/artifacts/api";
import { archiveCapture } from "../../../../lib/artifacts/archive";
import { ARTIFACT_LIMITS } from "../../../../lib/artifacts/config";
import { artifactStore } from "../../../../lib/artifacts/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 화면 캡처를 보관함에 — 대화 화면이 답한 승인 카드 · 끝난 브라우저 카드의 그림을 보낸다(lib/artifacts/capture-client.ts · R-FILE-1 '신청서 캡처').
 *   POST { cardId, title, image: data 주소(png · jpeg · webp), planId } → { id, created }
 * 문: 다른 사이트에서 온 쓰기는 막고(crossSiteBlocked) · 자율 채팅 문 + 결과물 스위치 + 운영자(artifactApiGate) · 1분 30번.
 * 그림은 바이트 머리로 형식을 보고 2MB 까지만(lib/artifacts/archive.ts) — SVG · HTML 은 받지 않는다. 같은 카드는 한 줄만. AI 를 부르지 않는다.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("artifact-capture", request, { limit: 30, windowMs: 60_000, message: "잠시 뒤에 다시 저장할게요." });
  if (limited) return limited;
  const gate = await artifactApiGate();
  if (!gate.ok) return gate.response;
  const body = await readBoundedJson(request, Math.ceil(ARTIFACT_LIMITS.chatFile * 4 / 3) + 4_000).catch(() => null) as Record<string, unknown> | null;
  const out = body ? await archiveCapture({ store: artifactStore() }, { ownerHash: gate.ownerHash, planId: body.planId, cardId: body.cardId, title: body.title, image: body.image }) : { ok: false as const, code: "invalid" as const };
  if (!out.ok) return NextResponse.json({ error: { code: out.code === "full" ? "ARTIFACT_FULL" : out.code === "invalid" ? "ARTIFACT_CAPTURE_BAD_REQUEST" : "ARTIFACT_STORE_FAILED", message: "보관함에 넣지 못했어요." } }, { status: out.code === "invalid" ? 400 : out.code === "full" ? 409 : 503, headers: NO_STORE });
  return NextResponse.json({ id: out.summary.id, created: out.created }, { headers: NO_STORE });
}
