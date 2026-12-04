import { NextResponse } from "next/server";
import { agentDeps, agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { talkExtrasOn } from "../../../../lib/talk/extras";
import { talkGate } from "../../../../lib/talk/gate";
import { dohResolve, fetchLinkPreview, firstLink } from "../../../../lib/talk/link-preview";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/*
 * 링크 미리보기 — 말풍선 안 주소 하나의 제목 · 도메인 · 대표 그림 주소(lib/talk/link-preview.ts). AI 를 부르지 않는다.
 * 문: 자율 채팅의 문(lib/talk/gate.ts — 꺼짐 404 · 로그인 401 · 운영자 403) + 새 기능 스위치(lib/talk/extras.ts — 손님은 TALK_EXTRAS_OPEN 일 때만).
 * 서버가 남의 주소를 여는 길이라 사설 · 내부 주소 막기(글자 · 이름 풀기 · 리다이렉트마다 다시)와 1분 30번 상한을 거친다. 못 읽으면 preview: null(화면은 카드를 그리지 않는다).
 */
export async function GET(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const gate = talkGate(await agentIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: gate.status, headers: NO_STORE });
  if (!talkExtrasOn(gate.operator)) return NextResponse.json({ error: { code: "TALK_EXTRAS_CLOSED", message: "아직 준비 중이에요." } }, { status: 403, headers: NO_STORE });
  const limited = await enforceRateLimit("talk-link-preview", request, { limit: 30, windowMs: 60_000, message: "잠시 뒤에 다시 열어 주세요." });
  if (limited) return limited;
  const asked = new URL(request.url).searchParams.get("url") ?? "";
  const url = asked.length <= 2000 ? firstLink(asked) : null;
  if (!url || url !== asked) return NextResponse.json({ preview: null }, { headers: NO_STORE });
  const preview = await fetchLinkPreview(url, { fetch, resolve: dohResolve() }).catch(() => null);
  return NextResponse.json({ preview }, { headers: { "Cache-Control": "private, max-age=3600" } });
}
