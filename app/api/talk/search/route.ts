import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { loadBusiness } from "../../../../lib/talk/business";
import { talkGate } from "../../../../lib/talk/gate";
import { NEW_THREAD } from "../../../../lib/talk/history";
import { talkHistoryServer } from "../../../../lib/talk/history-server";
import { cleanSearchQuery, searchSnippet, TALK_SEARCH, TALK_SEARCH_PLACE_NEW, type TalkSearchHit } from "../../../../lib/talk/search";
import { talkIdentity, talkStore } from "../../../../lib/talk/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/*
 * 대화 찾기(☰ 서랍 돋보기 → /plan/talk/search) — POST { q: 찾을 말 } → { enabled, results: TalkSearchHit[] }(새것 먼저 · TALK_SEARCH.limit 개까지).
 * 찾는 말은 손님의 글이라 주소(?q=)에 싣지 않고 본문으로 받는다 — 접속 기록 · 방문 기록에 남지 않게.
 * 문은 /api/talk 와 같다(talkGate — 손님에게 열면 로그인한 모든 계정). 찾는 곳은 로그인한 계정(ownerHash)의 서버 대화 기록뿐 —
 * 대화 기록 읽기 관문(TalkHistory — 기준 시각 HIDE_BEFORE 전 말 · 숨은 결과 차례 · 만드는 중 답 뺌)을 그대로 지난다.
 * 사업 대화의 이름은 그 계정의 사업을 다시 읽어 붙인다(숨긴 사업 · 없는 사업의 말은 뺀다 — 눌러도 열 수 없다). AI 를 부르지 않는다.
 * 서버 기록이 꺼져 있으면 { enabled: false }, 못 읽으면 503. 규칙 시험: scripts/talk-search.test.ts
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const checked = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!checked.ok) return NextResponse.json({ error: { code: checked.code, message: checked.message } }, { status: checked.status, headers: NO_STORE });
  const history = talkHistoryServer();
  if (!history) return NextResponse.json({ enabled: false }, { headers: NO_STORE });
  const body = await readBoundedJson(request, 4_096).catch(() => null) as { q?: unknown } | null;
  const query = cleanSearchQuery(body && typeof body === "object" ? body.q : "");
  if (!query) return NextResponse.json({ enabled: true, results: [] }, { headers: NO_STORE });
  const ownerHash = checked.identity.ownerHash;
  const rows = await history.search(ownerHash, query, TALK_SEARCH.limit);
  if (!rows) return NextResponse.json({ error: { code: "TALK_SEARCH_FAILED", message: "지금은 찾지 못했어요." } }, { status: 503, headers: NO_STORE });
  // 사업 이름 — 요청 하나에서 사업마다 한 번만 읽는다
  const places = new Map<string, Promise<string | null>>();
  const placeOf = (planKey: string) => {
    if (planKey === NEW_THREAD) return Promise.resolve(TALK_SEARCH_PLACE_NEW);
    if (!places.has(planKey)) places.set(planKey, loadBusiness(talkStore, ownerHash, planKey).then((found) => found?.business.title || null).catch(() => null));
    return places.get(planKey)!;
  };
  const results: TalkSearchHit[] = [];
  for (const row of rows) {
    const snippet = searchSnippet(row.text, query), place = await placeOf(row.planKey);
    if (!snippet || !place) continue;
    results.push({ id: row.clientMsgId, planId: row.planKey === NEW_THREAD ? null : row.planKey, place, role: row.role, text: snippet.text, hit: snippet.hit, at: row.at });
  }
  return NextResponse.json({ enabled: true, results }, { headers: NO_STORE });
}
