import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { artifactApiGate, NO_STORE, notFound, versionParam, versionView } from "../../../../lib/artifacts/api";
import { artifactStore } from "../../../../lib/artifacts/server";
import { isArtifactId } from "../../../../lib/artifacts/store";

export const runtime = "nodejs";

/*
 * 결과물 하나 — GET: 요약 · 판 목록 · 판 하나의 내용(?v=번호, 없으면 가장 새 판. 미니앱 HTML · 문서 내용 · 그림 정보 — 그림 바이트는 /file)
 *               미니앱 HTML 은 JSON 글로만 나간다(우리 주소에서 HTML 문서로 띄우지 않는다 — 화면이 가둔 틀(srcdoc)에 넣는다, lib/artifacts/miniapp.ts)
 *   DELETE: 지우기(판 · 저장 칸 함께). 남의 · 없는 번호는 404. AI 를 부르지 않는다.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await artifactApiGate();
  if (!gate.ok) return gate.response;
  const { id } = await context.params;
  if (!isArtifactId(id)) return notFound();
  const store = artifactStore();
  const found = await store.read(gate.ownerHash, id).catch(() => null);
  if (!found) return notFound();
  const version = await store.version(gate.ownerHash, id, versionParam(new URL(request.url).searchParams.get("v"))).catch(() => null);
  if (!version) return notFound();
  return NextResponse.json({ artifact: found.summary, versions: found.versions, version: versionView(version) }, { headers: NO_STORE });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const gate = await artifactApiGate();
  if (!gate.ok) return gate.response;
  const { id } = await context.params;
  if (!isArtifactId(id)) return notFound();
  const removed = await artifactStore().remove(gate.ownerHash, id).catch(() => null);
  if (removed === null) return NextResponse.json({ error: { code: "ARTIFACT_DELETE_FAILED", message: "지우지 못했어요. 다시 시도해 주세요." } }, { status: 503, headers: NO_STORE });
  return removed ? NextResponse.json({ removed: true }, { headers: NO_STORE }) : notFound();
}
