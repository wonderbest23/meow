import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { cleanTalkMessages } from "../../../../lib/talk/storage";
import { talkOwnerRefusal } from "../../../../lib/talk/owner-refusal";
import { talkGate } from "../../../../lib/talk/gate";
import { talkHistoryServer } from "../../../../lib/talk/history-server";
import { rewindTalkMemory } from "../../../../lib/talk/memory";
import { talkMemoryServer } from "../../../../lib/talk/memory-server";
import { talkIdentity } from "../../../../lib/talk/server";
import { talkFinishOnServerEnabled } from "../../../../lib/talk/finish-turn";
import { talkPageQuery, talkSeqEnabled, TALK_REWIND_ERRORS } from "../../../../lib/talk/seq";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const OFF = () => NextResponse.json({ enabled: false }, { headers: NO_STORE });
const PLAN_ID = /^[^\s\u0000-\u001f]{1,120}$/;
const CLIENT_ID = /^[A-Za-z0-9_-]{1,100}$/;

/*
 * 자율 채팅 대화 기록(서버) — 대화 화면이 열릴 때 받고(GET), 기기에만 있던 말 · 일 카드 상태 · 읽은 위치 · 되돌리기를 올리고(POST),
 * 새 대화(?new=1)에서 '사업 전' 대화를, ?planId= 로 그 사업 대화 전체를 비운다(DELETE). 문은 /api/talk 와 같다(talkGate). 모든 일은 로그인한 계정(ownerHash) 안에서만.
 * 서버 기록이 꺼져 있거나(TALK_HISTORY_ENABLED) 표가 없으면 { enabled: false } — 화면은 지금처럼 기기 기록만 쓴다.
 * 손님 말 · 차례 기록은 /api/talk 가 적는다(lib/talk/history.ts talkTurnRecorder). 규칙 시험: scripts/talk-history.test.ts
 */
async function gate() {
  const checked = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!checked.ok) return { refused: NextResponse.json({ error: { code: checked.code, message: checked.message } }, { status: checked.status, headers: NO_STORE }) } as const;
  return { ownerHash: checked.identity.ownerHash, sees: checked.sees } as const;
}
const planOf = (raw: unknown) => (typeof raw === "string" && PLAN_ID.test(raw) ? raw : null);

export async function GET(request: Request) {
  const checked = await gate();
  if ("refused" in checked) return checked.refused;
  const history = talkHistoryServer();
  if (!history) return OFF();
  const params = new URL(request.url).searchParams;
  // 번호로 이어 받기(명세 02 §3-2 delta · page) — TALK_SEQ_ENABLED 일 때만(lib/talk/seq.ts). 꺼져 있으면 지금처럼 통째로
  if (talkSeqEnabled()) {
    const query = talkPageQuery(params);
    if (!query) return NextResponse.json({ error: { code: "TALK_BAD_REQUEST", message: "afterSeq 와 beforeSeq 는 함께 쓸 수 없어요." } }, { status: 400, headers: NO_STORE });
    const page = await history.page(checked.ownerHash, planOf(params.get("planId")), query);
    // 만드는 중인 답 번호는 '서버가 끝까지' 스위치가 켜졌을 때만 준다(lib/talk/finish-turn.ts)
    return page ? NextResponse.json({ enabled: true, ...page, ...(talkFinishOnServerEnabled() ? {} : { sending: [] }) }, { headers: NO_STORE }) : OFF();
  }
  const read = await history.read(checked.ownerHash, planOf(params.get("planId")));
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
  const body = await readBoundedJson(request, 900_000).catch(() => null) as { planId?: unknown; messages?: unknown; read?: unknown; rewind?: unknown; owner?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: { code: "TALK_BAD_REQUEST", message: "보낸 기록을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
  // 화면이 실어 온 주인(그 화면이 열릴 때 서버가 확인해 준 계정 — /api/plan/state 의 accountKey 와 같은 값)이 지금 로그인한 계정과 다르면 받지 않는다.
  // 로그인이 다른 계정으로 바뀐 줄 모르는 옛 화면이 앞 계정의 대화 · 읽은 위치 · 되돌리기를 지금 계정의 기록에 올리지 않게. 주인을 안 실은 올리기는 그대로 받는다(거절은 한 곳 — lib/talk/owner-refusal.ts)
  const stale = talkOwnerRefusal(request, checked.ownerHash, body);
  if (stale) return stale;
  const planId = planOf(body.planId);
  const saved = Array.isArray(body.messages) ? await history.upload(checked.ownerHash, planId, cleanTalkMessages(body.messages)) : 0;
  // 되돌리기 — 그 뒤 차례에서 나온 기억도 함께 지운다(참고 앱 실측 3-8 · lib/talk/memory.ts R-MEM-4). 기억이 꺼져 있으면 대화만
  // 대화 번호를 켰으면(TALK_SEQ_ENABLED) 되감기 응답(명세 02 §2-2 `J/j32.java:266-316`) — 만드는 중 503 rewind_in_progress · 대상 없음 409, 그때는 기억도 그대로
  const rewind = typeof body.rewind === "string" && CLIENT_ID.test(body.rewind) ? body.rewind : null;
  if (rewind) {
    let refusedRewind: { code: keyof typeof TALK_REWIND_ERRORS } | null = null;
    const cut = async () => {
      if (!talkSeqEnabled()) return history.rewind(checked.ownerHash, planId, rewind);
      const rewound = await history.rewindChecked(checked.ownerHash, planId, rewind);
      if (rewound && !rewound.ok) { refusedRewind = { code: rewound.code }; throw new Error("rewind refused"); }
      return rewound;
    };
    await rewindTalkMemory(talkMemoryServer({ operator: checked.sees }), () => history.read(checked.ownerHash, planId), checked.ownerHash, rewind, cut).catch((error) => { if (!refusedRewind) throw error; });
    const refused = refusedRewind as { code: keyof typeof TALK_REWIND_ERRORS } | null;
    if (refused) return NextResponse.json({ error: { code: refused.code, message: TALK_REWIND_ERRORS[refused.code].message } }, { status: TALK_REWIND_ERRORS[refused.code].status, headers: NO_STORE });
  }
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
  // 로그인이 다른 계정으로 바뀐 줄 모르는 옛 화면(새 대화 ?new=1 · 내 설정의 지우기)이 지금 계정의 기록을 비우지 않게 — 화면이 실어 온 주인이 지금 계정과 다르면 지우지 않는다(lib/talk/owner-refusal.ts)
  const stale = talkOwnerRefusal(request, checked.ownerHash);
  if (stale) return stale;
  // ?planId= 가 있으면 그 사업 대화 전체를, 없으면 '사업 전' 대화를 지운다 — 모두 로그인한 계정(ownerHash) 안에서만.
  // 예전엔 사업 대화를 손님이 지울 길이 없었다(탈퇴 · 180일 보관 기간만). 규칙 시험: scripts/retention-purge.test.ts
  // ?all=1 — 이 계정의 대화 전부(내 설정 '대화 기록 지우기' — 확인 창을 거친 뒤에만 부른다, lib/prefs/erase-rows.ts)
  const params = new URL(request.url).searchParams;
  const cleared = params.get("all") === "1" ? await history.clearAll(checked.ownerHash) : await history.clear(checked.ownerHash, planOf(params.get("planId")));
  return cleared === null ? OFF() : NextResponse.json({ enabled: true, cleared }, { headers: NO_STORE });
}
