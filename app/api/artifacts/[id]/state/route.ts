import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { artifactApiGate, NO_STORE, notFound } from "../../../../../lib/artifacts/api";
import { cleanBridgeOps } from "../../../../../lib/artifacts/miniapp";
import { artifactStore } from "../../../../../lib/artifacts/server";
import { isArtifactId } from "../../../../../lib/artifacts/store";
import { readBoundedJson } from "../../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 미니앱 저장 칸(참고 앱 html_artifact 의 storage — 쓰기는 opId, 읽기는 번호 seq 로 서버와 맞춤).
 *   GET  { state, seq } — 화면이 틀을 띄울 때 처음 값(initialData)으로 넣는다
 *   PUT  { ops: [{ op: set|remove|clear, key, value, opId }] } — 틀이 보낸 쓰기 묶음(부모 화면이 거른 것). 상한(칸 200 · 글자 10만)을 넘는 쓰기부터는 받지 않는다
 * 남의 · 없는 번호 · 미니앱이 아닌 결과물은 404. AI 를 부르지 않는다.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await artifactApiGate();
  if (!gate.ok) return gate.response;
  const { id } = await context.params;
  if (!isArtifactId(id)) return notFound();
  const state = await artifactStore().readState(gate.ownerHash, id).catch(() => null);
  return state ? NextResponse.json(state, { headers: NO_STORE }) : notFound();
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("artifact-state", request, { limit: 120, windowMs: 60_000, message: "잠시 뒤에 다시 저장할게요." });
  if (limited) return limited;
  const gate = await artifactApiGate();
  if (!gate.ok) return gate.response;
  const { id } = await context.params;
  if (!isArtifactId(id)) return notFound();
  const body = await readBoundedJson(request, 240_000).catch(() => null) as { ops?: unknown } | null;
  const ops = cleanBridgeOps(body?.ops);
  if (!ops) return NextResponse.json({ error: { code: "ARTIFACT_STATE_BAD_REQUEST", message: "저장하지 못했어요." } }, { status: 400, headers: NO_STORE });
  const written = await artifactStore().writeState(gate.ownerHash, id, ops).catch(() => null);
  return written ? NextResponse.json(written, { headers: NO_STORE }) : notFound();
}
