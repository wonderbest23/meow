import { NextResponse } from "next/server";
import { artifactApiGate, NO_STORE } from "../../../lib/artifacts/api";
import { artifactStore } from "../../../lib/artifacts/server";

export const runtime = "nodejs";

/*
 * 보관함 결과물 목록(문서 · 그림 · 미니앱) — 이 계정 것만, 고친 때가 새 것이 위. AI 를 부르지 않는다.
 * 문: 자율 채팅 문 + 결과물 스위치(TALK_ARTIFACTS_ENABLED) + 운영자(lib/artifacts/api.ts). 아니면 404 · 로그인 전 401.
 */
export async function GET() {
  const gate = await artifactApiGate();
  if (!gate.ok) return gate.response;
  const items = await artifactStore().list(gate.ownerHash).catch(() => null);
  if (!items) return NextResponse.json({ error: { code: "ARTIFACTS_UNAVAILABLE", message: "모음함을 읽지 못했어요." } }, { status: 503, headers: NO_STORE });
  return NextResponse.json({ items }, { headers: NO_STORE });
}
