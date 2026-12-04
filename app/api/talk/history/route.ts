import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { cleanTalkMessages } from "../../../../lib/talk/storage";
import { talkGate } from "../../../../lib/talk/gate";
import { talkHistoryServer } from "../../../../lib/talk/history-server";
import { talkIdentity } from "../../../../lib/talk/server";
import { talkFinishOnServerEnabled } from "../../../../lib/talk/finish-turn";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const OFF = () => NextResponse.json({ enabled: false }, { headers: NO_STORE });
const PLAN_ID = /^[^\s\u0000-\u001f]{1,120}$/;
const CLIENT_ID = /^[A-Za-z0-9_-]{1,100}$/;

/*
 * 자율 채팅 대화 기록(서버) — 대화 화면이 열릴 때 받고(GET), 기기에만 있던 말 · 일 카드 상태 · 읽은 위치 · 되돌리기를 올리고(POST),
 * 새 대화(?new=1)에서 '사업 전' 대화를 비운다(DELETE). 문은 /api/talk 와 같다(talkGate). 모든 일은 로그인한 계정(ownerHash) 안에서만.
 * 서버 기록이 꺼져 있거나(TALK_HISTORY_ENABLED) 표가 없으면 { enabled: false } — 화면은 지금처럼 기기 기록만 쓴다.
 * 손님 말 · 차례 기록은 /api/talk 가 적는다(lib/talk/history.ts talkTurnRecorder). 규칙 시험: scripts/talk-history.test.ts
 */
async function gate() {
  const checked = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!checked.ok) return { refused: NextResponse.json({ error: { code: checked.code, message: checked.message } }, { status: checked.status, headers: NO_STORE }) } as const;
  return { ownerHash: checked.identity.ownerHash } as const;
}
const planOf = (raw: unknown) => (typeof raw === "string" && PLAN_ID.test(raw) ? raw : null);

export async function GET(request: Request) {
  const checked = await gate();
  if ("refused" in checked) return checked.refused;
  const history = talkHistoryServer();
  if (!history) return OFF();
  const read = await history.read(checked.ownerHash, planOf(new URL(request.url).searchParams.get("planId")));
  // 만드는 중인 답 번호는 '서버가 끝까지' 스위치가 켜졌을 때만 준다(lib/talk/finish-turn.ts)
  return read ? NextResponse.json({ enabled: true, ...read, ...(talkFinishOnServerEnabled() ? {} : { sending: [] }) }, { headers: NO_STORE }) : OFF();
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const checked = await gate();
  if ("refused" in checked) return checked.refused;
  const history = talkHistoryServer();
  if (!history) return OFF();
  const body = await readBoundedJson(request, 900_000).catch(() => null) as { planId?: unknown; messages?: unknown; read?: unknown; rewind?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: { code: "TALK_BAD_REQUEST", message: "보낸 기록을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
  const planId = planOf(body.planId);
  const saved = Array.isArray(body.messages) ? await history.upload(checked.ownerHash, planId, cleanTalkMessages(body.messages)) : 0;
  if (typeof body.rewind === "string" && CLIENT_ID.test(body.rewind)) await history.rewind(checked.ownerHash, planId, body.rewind);
  if (typeof body.read === "number" && Number.isFinite(body.read) && body.read > 0) await history.markRead(checked.ownerHash, planId, body.read);
  return saved === null ? OFF() : NextResponse.json({ enabled: true, saved }, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const checked = await gate();
  if ("refused" in checked) return checked.refused;
  const history = talkHistoryServer();
  if (!history) return OFF();
  // 지우는 것은 '사업 전' 대화 하나뿐 — 사업 대화는 탈퇴 · 보관 기간(180일)이 지운다
  const cleared = await history.clear(checked.ownerHash, null);
  return cleared === null ? OFF() : NextResponse.json({ enabled: true, cleared }, { headers: NO_STORE });
}
