import { NextResponse } from "next/server";
import { agentDeps } from "../../../../lib/agent/remote/server";
import { AWAY_NOTICE, noticeLine } from "../../../../lib/talk/away-notice";
import { talkGate } from "../../../../lib/talk/gate";
import { NEW_THREAD } from "../../../../lib/talk/history";
import { talkHistoryServer } from "../../../../lib/talk/history-server";
import { talkIdentity } from "../../../../lib/talk/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
/** 너무 옛 시각을 물으면 하루 전부터만 — 오래 쉰 탭이 한꺼번에 알림을 쏟지 않게 */
const OLDEST_MS = 24 * 60 * 60_000;

/*
 * 다른 화면 결과 알림(lib/talk/away-notice.ts)의 서버 쪽 — 예약한 일 결과(서버가 적은 sch-… 줄)가 after 뒤에 왔는지.
 *   GET ?after=ISO → { enabled, notices: [{ id, planId, line }], cursor } — 오래된 것 먼저 AWAY_NOTICE.maxQueue 개, cursor = 다음에 물을 시각.
 *   after 가 없으면 알림 없이 cursor 만(서버 지금 — 그 뒤에 오는 것부터).
 * 문은 /api/talk 와 같다(talkGate — 손님에게 열면 로그인한 모든 계정). 읽는 곳은 로그인한 계정(ownerHash)의 서버 대화 기록뿐이고,
 * 대화 기록 읽기 관문(TalkHistory — 기준 시각 HIDE_BEFORE 전 말 뺌)을 그대로 지난다. AI 를 부르지 않는다. 서버 기록이 꺼져 있으면 { enabled: false }.
 * 규칙 시험: scripts/talk-away-notice.test.ts
 */
export async function GET(request: Request) {
  const checked = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!checked.ok) return NextResponse.json({ error: { code: checked.code, message: checked.message } }, { status: checked.status, headers: NO_STORE });
  const history = talkHistoryServer();
  if (!history) return NextResponse.json({ enabled: false }, { headers: NO_STORE });
  const now = Date.now(), raw = Date.parse(new URL(request.url).searchParams.get("after") ?? "");
  if (!Number.isFinite(raw)) return NextResponse.json({ enabled: true, notices: [], cursor: new Date(now).toISOString() }, { headers: NO_STORE });
  const after = new Date(Math.min(Math.max(raw, now - OLDEST_MS), now));
  const rows = await history.posted(checked.identity.ownerHash, after, AWAY_NOTICE.postedPrefix, AWAY_NOTICE.maxQueue);
  if (!rows) return NextResponse.json({ error: { code: "TALK_NOTICES_FAILED", message: "새 결과를 읽지 못했어요." } }, { status: 503, headers: NO_STORE });
  const notices = rows.flatMap((row) => {
    const line = noticeLine(row.text) || noticeLine(row.cards?.[0]?.title ?? "");
    return line ? [{ id: row.clientMsgId, planId: row.planKey === NEW_THREAD ? null : row.planKey, line }] : [];
  });
  const last = rows.at(-1)?.at;
  return NextResponse.json({ enabled: true, notices, cursor: last && Date.parse(last) > after.getTime() ? last : after.toISOString() }, { headers: NO_STORE });
}
