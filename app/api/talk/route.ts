import { NextResponse } from "next/server";
import { entryDecision } from "../../../lib/entry/gate";
import { entryStoreServer } from "../../../lib/entry/server";
import { addTurn, playStatsEnabled, updateStats } from "../../../lib/play/stats";
import { playStoreServer } from "../../../lib/play/server";
import { crossSiteBlocked } from "../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../lib/rate-limit";
import { loadBusiness, savedRows, startBusiness, talkStateHead } from "../../../lib/talk/business";
import { supportStateLine } from "../../../lib/startup-info/talk-store";
import { settleSwitch, switchPendingState } from "../../../lib/talk/business-switch";
import { aboutOtherShop, businessLineState, savedAsideIn, savedAsideState } from "../../../lib/talk/business-line";
import { talkMaxSteps } from "../../../lib/talk/config";
import { runTalkTurn } from "../../../lib/talk/engine";
import { serverBrowserState, talkSystemPrompt, todayState } from "../../../lib/talk/prompt";
import { TALK_MESSAGES, type TalkEvent } from "../../../lib/talk/protocol";
import { talkFailLine } from "../../../lib/talk/fail-table";
import { talkOwnerRefusal } from "../../../lib/talk/owner-refusal";
import { turnWasCut } from "../../../lib/talk/limits";
import { DAILY_LIMIT_LINK, dailyLimitEnabled } from "../../../lib/talk/daily-limit";
import { refundTalkTurn, talkAdmissionDeps, talkIdentity, talkModelCall, talkModelConfig, talkNextSayFill, talkRemoteAvailable, talkStore, talkWorkDeps } from "../../../lib/talk/server";
import { talkBusinessNote, talkDocumentFacts, talkDocuments } from "../../../lib/talk/documents";
import { admitTalkTurn } from "../../../lib/talk/service";
import { pendingRequestState, promptTools, TALK_TOOLS, type TalkToolContext } from "../../../lib/talk/tools";
import { talkGate } from "../../../lib/talk/gate";
import { resumeWithTime, talkResume } from "../../../lib/talk/resume";
import { agentDeps, agentVaultStore } from "../../../lib/agent/remote/server";
import { seesOperatorFeatures } from "../../../lib/landing/editor-preview";
import { activeRuns } from "../../../lib/agent/remote/active-runs";
import { quietRepeat, workActive } from "../../../lib/talk/work-active";
import { agentIdentitySaved, answerAgentRun, pendingAgentRequest, readAgentIdentity, readAgentRun, removeAgentIdentity, startAgentRun, stopAgentRun } from "../../../lib/agent/remote/service";
import { attachmentBlocks, attachmentUploads, fileMetaOf, filesLine, TALK_BODY_BYTES } from "../../../lib/talk/attach";
import { runningWorkState, workPlace } from "../../../lib/talk/stop";
import { CHANGE_WORK_STATE, supersededReport } from "../../../lib/talk/change-work";
import { TALK_REPORT_SAID, workReport } from "../../../lib/talk/report";
import { groundedSaid, RESULT_CARD_TOOLS, resultSaid } from "../../../lib/talk/result-cards";
import { resultLinkCard, type TalkLinkCard } from "../../../lib/talk/result-link";
import { reportFollowUp, talkDeviceBrowser } from "../../../lib/talk/continue";
import { talkTurnRecorder } from "../../../lib/talk/history";
import { talkHistoryServer } from "../../../lib/talk/history-server";
import { talkMemoryTools } from "../../../lib/talk/memory";
import { connectionSettingsEnabled } from "../../../lib/agent/connection-settings";
import { talkMemoryServer } from "../../../lib/talk/memory-server";
import { talkPhone } from "../../../lib/talk/calls-server";
import { talkIntegrations } from "../../../lib/integrations/server";
import { scheduleToolDeps } from "../../../lib/schedule/server";
import { talkWaitWiring } from "../../../lib/wait/server";
import { withWaitState, withWaitTools } from "../../../lib/wait/wire";
import { applyTalkTools } from "../../../lib/apply/server";
import { factsState } from "../../../lib/facts/tax-basics";
import { policyFundState, preOpeningState } from "../../../lib/facts/policy-funds";
import { benefitState, kstDay } from "../../../lib/facts/benefits";
import { heldBenefits, readyHeld } from "../../../lib/facts/fresh";
import { commonBaseState, type JobRead } from "../../../lib/talk/common-base";
import { needsReading, readTalkJob } from "../../../lib/talk/read-job";
import { withUsageContext } from "../../../lib/llm/usage-context";
import { applyCardIfAsked, withApplyEnsure } from "../../../lib/apply/asked";
import { normalizeAutonomy } from "../../../lib/prefs/autonomy";
import { talkArtifacts } from "../../../lib/artifacts/server";
import { talkBuiltinTools, talkToolsWith } from "../../../lib/talk/builtin/server";
import { meteredWebSearchModel, talkWebSearchMeter, talkWebSearchOpen, talkWebSearchRuleFor, talkWebSearchServerTools } from "../../../lib/talk/web-search-server";
import { webSearchTurn } from "../../../lib/talk/web-sources";
import { pricedProviderTurn, withPricedTools } from "../../../lib/providers/tools";
import { seedRows } from "../../../lib/providers/seed";
import { adoptedWords, planOfferState, planOptionalResume, planOptionalRules, planOptionalTools, talkPlanOptional } from "../../../lib/talk/plan-optional";
import { bubbleParts, talkModelRetryEnabled } from "../../../lib/talk/stream-events";
import { keepTurnAlive, talkFinishOnServerEnabled, TALK_FINISH_HEADER } from "../../../lib/talk/finish-turn";
import { restCardsOn } from "../../../lib/talk/cards-rest";
import { connectDeferReply } from "../../../lib/talk/connect-need";
import { listConnections } from "../../../lib/agent/connections-service";
import { talkReplayEvents, talkResend, talkSeqEnabled, TALK_IN_PROGRESS } from "../../../lib/talk/seq";

export const runtime = "nodejs";
export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/*
 * 자율 채팅 — 손님 말 하나를 받아 Claude(도구를 쥔 대화)의 답을 한 줄에 JSON 하나씩(NDJSON) 흘려보낸다(lib/talk/protocol.ts).
 * 문 · 상한은 lib/talk/service.ts(꺼짐 404 · 로그인 401 · 운영자 403 · 사업별 비용 상한 · 하루 말 횟수), 걸음 · 도구는 lib/talk/engine.ts · tools.ts.
 * 서버 브라우저 일(start_work)과 승인 요청에 말로 답하기(answer_request)는 /api/agent/* 와 같은 문지기(lib/agent/remote/service.ts)를 지난다.
 * 대화 기록은 손님 기기에 두고, 서버 기록(TALK_HISTORY_ENABLED=1 · 표 talk_threads · talk_messages)이 켜져 있으면 차례마다 손님 말(받음) · AI 답(보내는 중 → 완료 · 끊김)을 적는다(lib/talk/history.ts).
 * 서버 기록이 꺼져 있거나 표가 없으면 적지 않고 대화는 그대로. 사업 정보는 기존 저장 함수로 저장한다. 규칙 시험: scripts/talk-engine.test.ts · scripts/talk-history.test.ts
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("talk-turn", request, { limit: 20, windowMs: 60_000, message: TALK_MESSAGES.busy });
  if (limited) return limited;
  // 사진 · 파일을 실은 말까지 받는다(첨부 모두 6MB — lib/talk/attach.ts)
  const body = await readBoundedJson(request, TALK_BODY_BYTES).catch(() => null);
  const who = await talkIdentity();
  // 이 화면의 주인(화면이 실어 온 값 — 서버가 그 화면을 그릴 때 확인한 계정)이 지금 로그인한 계정과 다르면 받지 않는다: 화면에 있던 앞 계정의 말(history)을 지금 계정의 대화로 쓰지 않게.
  // 몸통의 내용을 쓰는 모든 일(입장 · 하루 말 수 세기 · AI · 사업 만들기 · 기록)보다 앞이다. 이보다 앞선 것은 내용을 쓰지 않는 문뿐이다(미들웨어의 AI 동의 문 — 지금 계정의 동의 기록이 없으면 거기서 끝난다 · 다른 사이트 요청 막기 · 1분 요청 수 세기 — 받지 않은 요청도 한 번으로 센다 · 몸통 읽기 · 로그인 확인).
  // 주인을 안 실은 요청은 그대로 받는다(lib/talk/owner-refusal.ts)
  const stale = who ? talkOwnerRefusal(request, who.ownerHash, body) : null;
  if (stale) return stale;
  // 입장 제한(ENTRY_GATE_ENABLED · 운영자는 통과 — lib/entry/gate.ts): 초대 코드 · 혼잡. 하루 말 수를 세기 전에 본다
  const entry = who ? await entryDecision({ userId: who.userId, operator: agentDeps.isOperator(who.email), now: new Date() }, entryStoreServer()) : { ok: true as const };
  if (!entry.ok) return NextResponse.json({ error: { code: entry.code, message: entry.message } }, { status: 403, headers: { ...NO_STORE, ...(entry.retryAfterS ? { "Retry-After": String(entry.retryAfterS) } : {}) } });
  const admitted = await admitTalkTurn(who, body, talkAdmissionDeps);
  // 대화 하루 한도(TALK_DAILY_LIMIT_ENABLED)가 켜져 있으면 한도 거절에 사용량 화면 단추를 싣는다 — 화면이 띠 안에 그린다(lib/talk/daily-limit.ts)
  if (!admitted.ok) return NextResponse.json({ error: { code: admitted.code, message: admitted.message, ...(admitted.code === "TALK_DAILY_LIMIT" && dailyLimitEnabled() ? { link: DAILY_LIMIT_LINK } : {}) } }, { status: admitted.status, headers: NO_STORE });
  const config = talkModelConfig();
  if (!config) return NextResponse.json({ error: { code: "TALK_NOT_READY", message: TALK_MESSAGES.closed } }, { status: 503, headers: NO_STORE });
  const { identity, request: turn } = admitted;
  // 운영자에게만 보이던 기능(도구 · 카드 · 기억 · 놀이 · 예약 …)을 볼 수 있나 — 운영자, 또는 모두에게 열기(lib/landing/editor-preview.ts · 표 lib/access/feature-gates.ts).
  // 한도 · 입장 제한 · 검색 상한은 진짜 운영자(agentDeps.isOperator)로 본다
  const sees = seesOperatorFeatures(identity);
  /*
   * 같은 말 번호를 다시 보냈다(명세 02 §2-2 · ②-1) — TALK_SEQ_ENABLED + 서버 기록일 때 AI 를 다시 부르지 않는다(lib/talk/seq.ts).
   * 끝난 답은 기록에서 그대로 흘려보내고, 아직 만드는 중이면 409. 끊긴 답 · 처음 보는 번호는 보통 차례
   */
  const seqHistory = talkSeqEnabled() && turn.clientMsgId ? talkHistoryServer() : null;
  const again = talkResend(seqHistory && turn.clientMsgId ? await seqHistory.prior(identity.ownerHash, turn.clientMsgId) : null, Date.now());
  if (again.kind === "in_progress") return NextResponse.json({ error: { code: TALK_IN_PROGRESS.code, message: TALK_IN_PROGRESS.message } }, { status: TALK_IN_PROGRESS.status, headers: NO_STORE });
  if (again.kind === "replay") {
    const lines = talkReplayEvents(again).map((event) => `${JSON.stringify(event)}\n`).join("");
    return new Response(lines, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", ...NO_STORE, "X-Accel-Buffering": "no" } });
  }
  // 놀이 요소(PLAY_STATS_ENABLED · 운영자 — lib/play/stats.ts): 대화 한 차례 XP(다시 보낸 같은 말은 세지 않음) · 오늘 말 수. 기다리지 않는다(실패해도 대화는 그대로)
  if (playStatsEnabled() && sees) void updateStats(playStoreServer(), identity.ownerHash, new Date(), (stats) => addTurn(stats, new Date())).catch(() => undefined);
  // '어디까지 알아서 할까요' — 쿠키는 요청 안에서 미리 읽어 둔다(답을 흘려보내는 중에는 읽지 않는다). AI 의 도구 입력으로는 바뀌지 않는다
  const autonomy = await agentDeps.readAutonomy?.(identity.ownerHash).catch(() => null) ?? null;
  const startDeps = { ...agentDeps, readAutonomy: async () => autonomy };
  // 전화 대행(place_call) — 운영자 + TALK_PHONE_ENABLED 일 때만(lib/talk/calls-server.ts). 쿠키를 읽으므로 답을 흘려보내기 전에
  const phone = await talkPhone(identity).catch(() => undefined);
  // 문자 · 알림톡 · 서명 요청(send_text · request_signature) — INTEGRATIONS_SEND_ENABLED + 서명 열쇠일 때만, 로그인한 모든 계정(lib/integrations/server.ts). 열쇠는 도구에 가지 않는다
  const integrations = await talkIntegrations(identity).catch(() => undefined);
  // 내장 도구(날씨 · 길찾기 · X 검색 · 당근 매물 · 주차장) — 운영자 + 스위치 + 업체가 있을 때만. 없으면 도구 표 · 지침이 예전 그대로(lib/talk/builtin/server.ts)
  // + 신청 도구(apply_request — APPLY_REQUEST_ENABLED, lib/apply)는 스위치가 켜졌을 때만 같은 자리에 덧붙는다. 꺼짐이면 빈 배열 그대로 → 도구 표 TALK_TOOLS · 지침 예전 그대로
  const builtin = talkBuiltinTools({ operator: sees }).concat(applyTalkTools() ?? []);
  const tools = talkToolsWith(builtin);
  /*
   * 결과 차례 — 화면이 '이 작업이 끝났다'(작업 번호만)를 보냈다. 결과는 작업 서버에서 직접 읽는다(그 손님의 작업일 때만 — /api/agent/* 와 같은 문지기).
   * 화면이 보낸 글은 쓰지 않고, 손님 쪽 말은 정해진 한 줄. AI 는 한 걸음으로 결과를 말로 전하고, 쥐는 도구는 표 카드 하나뿐(lib/talk/report.ts · lib/talk/result-cards.ts · scripts/talk-flow.test.ts)
   */
  // 손님 휴대폰 안 브라우저 — 앱이 '부품 있음'을 알렸고(turn.deviceBrowser) 스위치 DEVICE_BROWSER_ENABLED=1 · 운영자 또는 모두에게 열기일 때만(lib/talk/continue.ts). 꺼져 있으면 아무것도 달라지지 않는다
  const deviceBrowser = talkDeviceBrowser({ remote: talkRemoteAvailable(identity), asked: turn.deviceBrowser === true, operator: sees });
  let report: ReturnType<typeof workReport> = null;
  /*
   * 막혀서 끝난 일 — 끝내지 않는다(lib/talk/continue.ts). 기기 길이 열려 있으면 그 자리에서 하던 일(목표 · 지금까지 한 것)을 들고 휴대폰 안 브라우저로 다시 시작하고(새 작업 카드),
   * 아니면 이 결과 차례가 도구를 쥐고 웹 검색 · 같은 정보가 있는 다른 사이트로 먼저 알아본다(막힌 사이트는 다시 열지 않는다)
   */
  let followUp: Awaited<ReturnType<typeof reportFollowUp>> = null;
  // 거둔 일의 뒤늦은 결과(조건을 바꿔 다시 시작 — lib/talk/change-work.ts) — 같은 손님의 다른 일이 지금 돌고 있으면 앞 일의 결과는 말하지 않는다(AI 없이 빈 차례). 묻지 못했으면 보통 결과 차례
  let superseded = false;
  // 결과 링크 카드 — 끝난 일의 결과 차례에만, 그 사이트 첫 화면 주소 하나(작업 설명서 사이트가 먼저 · 없으면 화면이 보낸 시작 사이트를 다시 거름). AI 에게는 주지 않는다(lib/talk/result-link.ts)
  let resultLink: TalkLinkCard | null = null;
  if (turn.report) {
    superseded = talkRemoteAvailable(identity) && supersededReport(turn.report.runId, await activeRuns(identity, agentDeps).then((result) => ("runs" in result.body ? result.body.runs : null)).catch(() => null));
    const read = talkRemoteAvailable(identity) && !superseded ? await readAgentRun(identity, turn.report.runId, agentDeps).catch(() => null) : null;
    followUp = read && "run" in read.body ? await reportFollowUp(read.body.run, {
      deviceBrowser, planId: turn.planId ?? null,
      startDevice: async (spec) => { const result = await startAgentRun(identity, spec, startDeps); return "runId" in result.body ? { ok: true as const, runId: result.body.runId } : { ok: false as const }; },
    }) : null;
    report = followUp?.report ?? null;
    if (report?.work && !followUp?.avoid && read && "run" in read.body) resultLink = resultLinkCard({ recipeId: read.body.run.recipeId, site: turn.report.site, runId: turn.report.runId });
    if (!report && !superseded) return NextResponse.json({ error: { code: "TALK_REPORT_NOT_READY", message: "아직 결과를 읽지 못했어요." } }, { status: 409, headers: NO_STORE });
  }
  // 다른 길로 알아보는 결과 차례 — 도구를 쥐고 여러 걸음(보통 차례처럼). 그 밖의 결과 차례는 도구 없이 한 걸음
  const otherWay = Boolean(followUp?.avoid);

  // 서버 기록 — 같은 말 번호면 한 줄. 시작 기록은 AI 를 기다리게 하지 않고, 끝 기록은 답을 닫기 전에 적는다
  /*
   * 일이 실제로 도는 중(승인 기다림 · 끝난 일 제외) 그 일을 시작시킨 말을 또 보냈다 — AI 를 부르지 않고 빈 차례로 끝낸다(손님 말풍선만 쌓이고 답 · 비용 0, 진행은 머리줄 한 줄 · 결과는 한 번).
   * 화면이 보낸 일 번호는 이 손님 이름으로 작업 서버에 다시 묻는다(남의 일 · 없는 번호면 AI 가 답한다). 하루 횟수는 되돌리지 않는다 — 횟수는 말 번호당 한 번만 세므로 되돌리면 같은 번호로 거듭 보내 한도가 늘어난다(lib/talk/work-active.ts)
   */
  /*
   * 연결 카드를 낸 바로 다음 말이 '나중에 할게'류 — AI 를 부르지 않고 한 줄로 받는다(다시 권하지 않는다 · 카드는 그대로 살아 있다). 대화 카드 스위치(운영자 + TALK_CARDS_REST_ENABLED)일 때만(lib/talk/connect-need.ts)
   */
  const later = !report && restCardsOn(sees) ? connectDeferReply(turn) : null;
  /*
   * 끝내지 못한 일의 끝 한 줄이 이미 실패 답 꼴이면(엔진 표의 말 · [취소] 뒤 '…않고 …닫았어요' — lib/talk/report.ts fixed) AI 를 부르지 않고 그 한 줄을 그대로 전한다
   */
  const fixed = report?.fixed && !otherWay ? report.say : null;
  const quiet = superseded || (!report && await quietRepeat(turn, { status: async (runId) => (talkRemoteAvailable(identity) ? (await pendingAgentRequest(identity, runId, agentDeps))?.status ?? null : null) }));

  const recorder = talkTurnRecorder(talkHistoryServer(), identity.ownerHash, turn, report ? TALK_REPORT_SAID : turn.message || filesLine(fileMetaOf(turn.attachments ?? [])));
  const encoder = new TextEncoder(), abort = new AbortController();
  // 서버가 끝까지(명세 10 §12-5) — 스위치 + 서버 기록이 있으면 손님 연결이 끊겨도 AI 차례를 멈추지 않고 기록을 끝까지 적는다(lib/talk/finish-turn.ts)
  const finishOnServer = talkFinishOnServerEnabled() && Boolean(recorder);
  request.signal.addEventListener("abort", () => { if (!finishOnServer) abort.abort(); }, { once: true });
  const turnWork = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
      let closed = false;
      // 손님에게 보인 글 · 카드(기록 · 끊김 표시용). 하루 횟수는 우리 쪽 오류로 끊긴 차례만 돌려준다 — 손님이 끊은 차례는 글이 없어도 센다(lib/talk/limits.ts)
      // apply: 이 차례에 신청 카드가 나갔나(차례 끝 덧붙임이 또 내지 않게 — lib/apply/asked.ts)
      const shown = { text: 0, cards: 0, apply: false };
      let cut = false;
      const emit = (event: TalkEvent) => { recorder?.see(event); if (event.type === "text" && event.text.trim()) shown.text += 1; if (event.type === "card") shown.cards += 1; if (event.type === "card" && event.card.kind === "apply") shown.apply = true; if (closed) return; try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { closed = true; } };
      // 받은 말의 번호를 흐름 첫 줄로(스위치) — 아니면 시작 기록은 AI 를 기다리게 하지 않는다
      if (seqHistory && recorder) { const accepted = await recorder.accepted().catch(() => null); if (accepted) emit({ type: "accepted", ...accepted }); }
      else void recorder?.begin();
      if (quiet) { emit({ type: "done", reason: "end", steps: 0 }); await recorder?.finish(false).catch(() => undefined); closed = true; try { controller.close(); } catch { /* 이미 닫힘 */ } return; }
      if (later) { emit({ type: "text", text: later, seg: 1 }); emit({ type: "assistant", text: later, parts: bubbleParts(later) }); emit({ type: "done", reason: "end", steps: 0 }); await recorder?.finish(false).catch(() => undefined); closed = true; try { controller.close(); } catch { /* 이미 닫힘 */ } return; }
      if (fixed) { emit({ type: "text", text: fixed, seg: 1 }); emit({ type: "assistant", text: fixed, parts: bubbleParts(fixed) }); emit({ type: "done", reason: "end", steps: 0 }); await recorder?.finish(false).catch(() => undefined); closed = true; try { controller.close(); } catch { /* 이미 닫힘 */ } return; }
      try {
        // 이번 말이 어느 일인지 뜻으로 읽기(lib/talk/read-job.ts) — 표의 낱말로 이미 알면 부르지 않는다. 아래 준비와 나란히 돌고, 상태 덩어리를 만들기 직전에 받는다
        const saidNow = [...turn.history.filter((item) => item.role === "user").map((item) => item.text), turn.message];
        const reading = report ? null : withUsageContext({ planId: turn.planId ?? undefined, ownerHash: identity.ownerHash }, () => readTalkJob(config, saidNow, abort.signal)).catch(() => undefined);
        let job: JobRead, missed = false, elsewhere = false;
        // 남의 사업 · 없는 사업 번호면 사업이 없는 것으로 본다(새로 시작)
        const saved = await loadBusiness(talkStore, identity.ownerHash, turn.planId ?? null);
        // 사업 바꾸기 물음의 답 — 보기 칩 글(새 사업으로 · ○○ 이어 가기)과 정확히 같으면 코드가 받는다(AI 없이). 새 사업이면 그 문장으로 사업을 만들고 이 차례부터 그 사업.
        //   글로 한 다른 답은 AI 가 읽어 save_facts switch_choice 로 넘기고 같은 함수(takeSwitch)가 실행한다(lib/talk/business-switch.ts · lib/talk/tools.ts businessSwitchStep)
        const switched = report ? null : await settleSwitch({ history: turn.history, message: turn.message, planId: saved?.business.planId ?? null }, (sentence) => startBusiness(talkStore, identity.ownerHash, sentence));
        const current = switched?.choice === "new" ? await loadBusiness(talkStore, identity.ownerHash, switched.planId) : saved;
        if (switched?.choice === "new" && current) emit({ type: "plan", planId: current.business.planId, title: current.business.title });
        // 본인확인 정보 — AI 에게 가는 것은 '받았어요 / 아직' 한 줄뿐(값은 이 서버에 없다)
        const remote = talkRemoteAvailable(identity);
        const identitySaved = remote ? await agentIdentitySaved(identity, agentDeps) : false;
        // 지금 돌고 있는 서버 작업의 대기 중인 승인 요청 — 손님이 말로 답할 수 있게 상태 블록에 한 줄로 싣는다(값 · 화면 내용은 없다)
        const waiting = remote && turn.runId ? await pendingAgentRequest(identity, turn.runId, agentDeps).catch(() => null) : null;
        const pending = waiting?.request ? { runId: waiting.runId, request: waiting.request } : null;
        // 지금 도는 일 — 있으면 손님이 말로 멈출 수 있다(stop_work · lib/talk/stop.ts)
        const running = Boolean(waiting && (waiting.status === "running" || waiting.status === "needs_human"));
        // 기다렸다 깨어나 잇기(TALK_WAIT_ENABLED — 로그인한 모든 계정, lib/wait/server.ts) — 꺼져 있으면 null: context 칸 · 도구 · 상태 줄이 하나도 생기지 않는다
        const waits = talkWaitWiring(identity, { planId: () => context.planId });
        const context: TalkToolContext = {
          ownerHash: identity.ownerHash, planId: current?.business.planId ?? null, ...(switched ? { businessSwitch: switched.choice } : {}),
          said: saidNow,
          adopted: adoptedWords(turn.history, turn.message),
          // 도는 일을 시작시킨 말과 이번 말이 같은지(같으면 답 없이 · 다르면 줄 세움 — lib/talk/work-active.ts sameAsk) · 화면이 지켜보는 일
          history: turn.history, ...(turn.runId ? { watching: turn.runId } : {}),
          store: talkStore, remoteAvailable: remote, now: () => new Date(), emit,
          identitySaved: () => agentIdentitySaved(identity, agentDeps),
          identityAvailable: async () => { const result = await readAgentIdentity(identity, agentDeps); return "available" in result.body && result.body.available === true; },
          // 손님 휴대폰 안 브라우저를 쓸 수 있는가(앱 + 스위치 + 운영자) · 이 차례에 다시 열지 않을 막힌 사이트
          deviceBrowser, ...(followUp?.avoid ? { avoidSites: [followUp.avoid] } : {}),
          // 신청 카드를 낼 수 있는 차례인가(APPLY_REQUEST_ENABLED + 저장소) — 신청을 부탁한 말이 다른 길(start_work)로 새도 그 차례에 카드를 낸다(lib/apply/asked.ts)
          apply: Boolean(applyTalkTools()),
          // 서버 브라우저 일 — 문 걸기 · 하루 상한 · 남의 작업 막기는 /api/agent/* 와 같은 함수(lib/agent/remote/service.ts)
          ...(remote ? { work: {
            start: async (spec) => { const result = await startAgentRun(identity, spec, startDeps); return "runId" in result.body ? { ok: true as const, runId: result.body.runId } : { ok: false as const, message: result.body.error.message }; },
            // 도는 일이 있으면 새 일을 시작하지 않는다 — 화면이 보낸 번호는 작업 서버에 다시 묻고, 그 손님의 진행 중 목록도 본다(lib/talk/work-active.ts)
            active: () => workActive({ claimed: turn.runId, status: async (runId) => (await pendingAgentRequest(identity, runId, agentDeps))?.status ?? null, list: async () => { const result = await activeRuns(identity, agentDeps); return "runs" in result.body ? result.body.runs : null; } }),
            // 이번 차례에 이미 답한 요청을 또 넘기지 않게, 차례 안에서는 다시 묻는다
            pending: async () => { if (!turn.runId) return null; const now = await pendingAgentRequest(identity, turn.runId, agentDeps).catch(() => null); return now?.request ? { runId: now.runId, request: now.request } : null; },
            answer: async (runId, requestId, answer) => { const result = await answerAgentRun(identity, runId, { requestId, answer }, agentDeps); return "ok" in result.body && result.body.ok === true; },
            // 손님 손을 기다리기만 하는, 이 화면이 지켜보지 않는 앞 일 거두기(lib/talk/work-line.ts reap) — 멈추기와 같은 함수(남의 작업은 못 멈춘다). 그 순간에도 기다리는 중일 때만
            reap: async (runId) => {
              const now = await pendingAgentRequest(identity, runId, agentDeps).catch(() => null);
              if (!now || now.status !== "needs_human") return false;
              const result = await stopAgentRun(identity, now.runId, agentDeps);
              return "ok" in result.body && result.body.ok === true;
            },
            // 말로 멈추기 — 작업 카드 [멈추기]와 같은 함수(남의 작업은 못 멈춘다). 멈추기 직전 상태를 다시 읽어 이미 끝난 일은 멈췄다고 하지 않는다
            ...(running && turn.runId ? { stop: async () => {
              const now = await pendingAgentRequest(identity, turn.runId, agentDeps).catch(() => null);
              if (!now || (now.status !== "running" && now.status !== "needs_human")) return { ok: false as const, why: "not_running" as const };
              const result = await stopAgentRun(identity, now.runId, agentDeps);
              return "ok" in result.body && result.body.ok === true ? { ok: true as const, runId: now.runId, closedRequest: Boolean(now.request), where: workPlace(now) } : { ok: false as const, why: "failed" as const };
            } } : {}),
          } } : {}),
          // 서류 준비 — 운영자에게만. 이번 말에 붙여 넣은 글 · 첨부한 사진 · 파일을 읽는다(lib/talk/attach.ts). 저장 위치는 lib/talk/server.ts talkWorkStore 한 곳
          documents: talkDocuments({ operator: sees, deps: talkWorkDeps(config, { ownerHash: identity.ownerHash, get planId() { return context.planId; } }, abort.signal), message: turn.message, files: attachmentUploads(turn.attachments ?? []), business: () => talkDocumentFacts(talkStore, identity.ownerHash, context.planId) }),
          ...(phone ? { phone } : {}),
          ...(integrations ? { integrations } : {}),
          // 결과물(문서 · 그림 · 미니앱) — 스위치 + 운영자에게만. 사업 메모는 손님이 말한 값 + 짐작이라고 적은 짐작 · 공통 기준의 재료(손님 말 · 찾은 곳 — lib/talk/common-base.ts)
          artifacts: talkArtifacts({ operator: sees, config, context: { ownerHash: identity.ownerHash, get planId() { return context.planId; } }, signal: abort.signal, business: () => talkBusinessNote(talkStore, identity.ownerHash, context.planId), base: () => ({ said: context.said, found: context.searched?.list() ?? [], today: kstDay(new Date()), held: heldBenefits(), read: job, missed, otherShop: elsewhere }) }),
          forgetIdentity: async () => { const result = await removeAgentIdentity(identity, agentDeps); return "removed" in result.body && result.body.removed === true; }, ...(turn.shown ? { lastChoices: turn.shown } : {}),
          // 예약 초안(draft_schedule) — 운영자 + TALK_SCHEDULE_ENABLED 일 때만. 확정은 손님 단추(/api/talk/actions)뿐(lib/schedule/tool.ts)
          schedule: scheduleToolDeps(identity, sees, { planId: () => context.planId, autonomy: autonomy ? normalizeAutonomy(autonomy) : null }),
          // 기다림 만들기 · 그만두기 · 답 알리기 — 문이 켜졌을 때만 칸이 있다. 깨어나도 결제 · 제출 · 예약 확정은 승인 카드 길 그대로(lib/wait/tool.ts)
          ...(waits ? { wait: waits.deps } : {}),
          // 설정 여는 카드(open_settings) — 운영자 + 스위치일 때만. AI 는 금고 · 권한 · 공개 범위를 바꾸지 못한다(lib/talk/settings-tool.ts)
          settingsCards: sees && connectionSettingsEnabled(),
          // 대화 카드 나머지(show_request_card) — 운영자 + TALK_CARDS_REST_ENABLED 일 때만(lib/talk/cards-rest.ts)
          restCards: restCardsOn(sees),
          // 연결 상태(연결 표 id · 연결됨만) — 연결 카드가 이미 연결된 서비스를 뺀다(lib/talk/connect-need.ts). 금고 값은 없다
          connections: async () => { const listed = await listConnections(identity, { ...agentDeps, vault: agentVaultStore() }); return "items" in listed.body ? listed.body.items.map((item) => ({ id: item.id, connected: item.connected })) : []; },
          // 끝난 일의 결과 차례 — 표 카드가 견줄 결과 글(lib/talk/result-cards.ts)
          ...(report?.work && !otherWay ? { workResult: report.work } : {}),
        };
        // 기억(TALK_MEMORY_ENABLED + 운영자만, lib/talk/memory.ts) — 켜져 있으면 기억 도구를 더하고 상태 블록 끝에 기억 칸(자료일 뿐 지시가 아니다)을 싣는다. 지침은 기억 내용과 상관없이 같다
        const memory = talkMemoryServer({ operator: sees });
        // 계획서는 고르는 옵션(기본 — 범용 비서, lib/talk/plan-optional.ts) — 계획서 카드를 강제로 내지 않고 홈페이지 · 보관함 도구를 더한다. TALK_PLAN_FORCED=1 이면 옛 '계획서 먼저' 대화
        const planOptional = talkPlanOptional({ operator: sees });
        // 권했다 · 거절했다는 지금 사업의 이야기에서만 센다(사업 바꾸기 물음으로 시작된 새 사업이면 그 물음 뒤부터) · [새 사업으로]가 멈춘 계획서 부탁을 잇는다(2026-12-13 운영)
        const offer = planOfferState(turn.history, turn.message, current?.business ?? null);
        const planTools = planOptional ? planOptionalTools(tools, { ...offer, hadBusiness: Boolean(current) }) : tools;
        // 기다림 도구는 문이 켜졌을 때만 덧붙는다 — 꺼짐이면 같은 배열(지침도 예전 그대로, lib/wait/wire.ts)
        const base = withWaitTools(planTools, waits?.tools ?? null);
        const turnTools = memory ? [...base, ...talkMemoryTools(memory, { sourceMsg: turn.clientMsgId ?? `turn-${crypto.randomUUID()}` })] : base;
        const memoryState = memory && !report ? await memory.state(identity.ownerHash) : null;
        // 열린 기다림 한 줄(문이 켜졌고 결과 차례가 아닐 때만 — 꺼짐이면 상태 덩어리 그대로)
        const waitLine = waits && !report ? await waits.state().catch(() => null) : null;
        // 저장해 둔 지원사업 찾기 조건 한 줄(창업 정보가 켜졌고 조건이 있을 때만 — 다시 묻지 않게, lib/startup-info/talk.ts). 결과 차례에는 붙이지 않는다
        const supportLine = report ? "" : await supportStateLine(identity.ownerHash).catch(() => "");
        // 사업 상태는 사업이 있거나 계획서가 켜졌을 때(손님이 원함 · 옛 스위치)만 붙인다 — 그 밖에는 머리 한 줄(lib/talk/business.ts talkStateHead)
        // 저장된 사업이 지금 이야기하는 사업이 아니면 '꺼내지 말라'는 표시 줄 — 엔진이 같은 줄을 읽어 그 사업에 잇는 문장을 뺀다(2026-12-11 점검 22차 20 · lib/talk/business-line.ts)
        //   결과 차례(맡긴 일의 보고)에는 붙이지 않는다 — 보고 글은 그 일의 이야기다
        // 표의 일이 아니라고 읽었으면 null — 못 읽은 것(undefined)과 다르다: 앞말의 일로 넘겨짚지 않는다
        job = reading ? await reading : undefined;
        // 읽으려다 못 읽은 차례(늦음 · 실패) — 버튼 말 · 첫 인사는 읽을 까닭이 없었던 것이라 아니다. 확인한 '지킬 것'을 모두 건넨다(lib/talk/common-base.ts missedMust)
        missed = Boolean(reading) && !job && needsReading(saidNow);
        const aside = report ? "" : savedAsideState(current?.business ?? null, context.said, job, missed);
        // 저장된 가게가 아닌 다른 가게의 일(친구 카페의 리뷰 답글)이면 저장된 가게의 값을 재료에도 문서에도 싣지 않는다
        elsewhere = !report && aboutOtherShop(current?.business ?? null, context.said, job);
        // 무엇으로 읽었는지 — 답이 가게 값을 빠뜨린 까닭을 짐작하지 않고 찾게(고른 번호뿐 · 손님 글 없음)
        if (reading) console.log("[talk-read]", JSON.stringify({ task: job?.task ?? null, shop: job?.shop ?? null, missed, elsewhere, aside: Boolean(aside) }));
        // 바로 앞 AI 차례가 사업 바꾸기 물음이고 보기를 누르지 않았다 — 물어 둔 것(새 · 원래)과 글 답을 save_facts switch_choice 로 넘기라는 줄(lib/talk/business-switch.ts)
        const switchLine = report || switched || !current ? "" : switchPendingState(turn.history);
        // 혜택 사실(세금 감면 · 공제 · 면제 · 수수료 — lib/facts/benefits.ts): 손님 말과 맞는 확인된 줄만 싣는다. 운영에서는 공식 글을 다시 읽어 구절이 없어진 줄을 숨긴다
        // (lib/facts/fresh.ts — 나눠 쓰는 판정만 잠깐 기다리고, 다시 읽기는 응답 뒤에 돈다 · 미리보기 · 시험에서는 아무것도 읽지 않는다)
        await readyHeld(new Date(), (fresh) => void keepTurnAlive(fresh)).catch(() => undefined);
        // 공통 기준 — 이번 일의 네 가지(하려는 것 · 우리 가게 · 어느 가게나 지킬 것 · 찾은 곳)를 나란히. 표의 일이 아니면 빈 글(lib/talk/common-base.ts). 결과 차례에는 붙이지 않는다
        const baseLine = report ? "" : commonBaseState(context.said, { today: kstDay(new Date()), held: heldBenefits(), read: job, missed, otherShop: elsewhere, shop: savedAsideIn(aside).length ? [] : savedRows(current?.business ?? null) });
        const benefitFacts = report ? "" : benefitState(turn.message, context.said, kstDay(new Date()), heldBenefits());
        const state = withWaitState(`${talkStateHead(current?.business ?? null, { planOn: !planOptional || offer.asked })}\n${businessLineState(current?.business ?? null, context.said)}${aside ? `\n${aside}` : ""}${baseLine ? `\n${baseLine}` : ""}${switchLine ? `\n${switchLine}` : ""}\n${todayState(new Date())}\n${serverBrowserState(remote)}\n[본인확인 정보(간편인증용 — 값은 금고에만 있다)] ${identitySaved ? "받았어요" : "아직 받지 않았어요"}${remote ? `\n${pendingRequestState(pending?.request ?? null)}` : ""}${running ? `\n${runningWorkState(true, workPlace(waiting))}` : ""}${running ? ` ${CHANGE_WORK_STATE}` : ""}${turn.channel === "voice" ? "\n[음성 대화] 손님이 말로 했고 답은 소리로 읽힌다 — 짧은 문장 두세 개로, 목록 · 표 · 주소 없이" : ""}${memoryState ? `\n${memoryState}` : ""}${!report && factsState(turn.message, new Date()) ? `\n${factsState(turn.message, new Date())}` : ""}${!report && policyFundState(turn.message) ? `\n${policyFundState(turn.message)}` : ""}${!report && preOpeningState(turn.message, context.said) ? `\n${preOpeningState(turn.message, context.said)}` : ""}${benefitFacts ? `\n${benefitFacts}` : ""}${supportLine ? `\n${supportLine}` : ""}`, waitLine);
        // 답장 — 고른 말풍선 글을 손님 말 앞에 붙여 AI 가 무엇에 대한 말인지 알게 한다(손님이 쓴 글처럼 보이지 않게 따옴표 줄로)
        const said = turn.replyTo ? `[${turn.replyTo.role === "user" ? "내가 앞서 한 말" : "오늘창업이 앞서 한 말"}에 답장: "${turn.replyTo.text}"]\n${turn.message}` : turn.message;
        // 결과 차례의 비교 카드 — 작업 서버 자료로 만든 카드가 AI 말보다 먼저(lib/talk/report.ts)
        if (report?.card) emit({ type: "card", card: report.card });
        // 결과 링크 카드 — 화면은 표 카드 뒤 · 맺음 글 앞에, 표가 없으면 말 뒤에 놓는다(lib/talk/result-cards.ts turnCards)
        if (resultLink) emit({ type: "card", card: resultLink });
        // 휴대폰 안 브라우저로 이어서 시작한 일의 작업 카드 — AI 말보다 먼저(lib/talk/continue.ts)
        if (followUp?.card) emit({ type: "card", card: followUp.card });
        // 이번 말에 붙인 사진 · 파일 — 그 차례 AI 에게만(어디에도 남기지 않는다)
        const attachments = !report && turn.attachments?.length ? await attachmentBlocks(turn.attachments) : undefined;
        // 일반 웹 검색(Anthropic 서버 도구 — TALK_WEB_SEARCH_ENABLED=1 이고 (운영자 또는 TALK_WEB_SEARCH_OPEN_TO_ALL=1), 기본 꺼짐 · lib/talk/web-search-server.ts). 결과 차례에는 붙이지 않는다
        // 손님은 하루 검색 수 상한(TALK_WEB_SEARCH_DAILY_PER_USER) — 남은 수로 붙이고, 걸음마다 쓴 번 수를 센다. 운영자는 상한 없음. 검색 값은 사용량 기록 · 사업별 비용 상한에 잡힌다(lib/llm/usage.ts)
        const operator = agentDeps.isOperator(identity.email);
        const searchMeter = !operator && talkWebSearchOpen(sees) ? talkWebSearchMeter(identity.userId) : null;
        const webSearch = report && !otherWay ? [] : talkWebSearchServerTools({ operator: sees, model: config.model, builtin, ...(searchMeter ? { remaining: await searchMeter.remaining().catch(() => 0) } : {}) });
        // 사실 질문은 웹 검색 먼저(웹 검색이 붙은 차례에만 — lib/talk/web-sources.ts): AI 에게 가는 start_work 설명에 한 문장 + 인용 출처를 답 끝 '출처' 줄로(깨끗한 주소만). 검색이 없으면 모델 · 답 그대로
        // 가격을 공개한 업체 찾기 → 비교 카드 → 신청(lib/providers — 서비스 표 data/providers/services.json). 검색할 길이 있는 차례에만 두 도구를 덧붙이고, 그 차례 검색 바구니를 웹 검색 자리 · 도구 맥락에 같이 넘긴다
        const search = webSearchTurn({ serverTools: webSearch, voice: turn.channel === "voice" });
        // 신청하겠다는 말인데 이 차례에 신청 카드가 없으면 차례 끝에 카드 + 한 줄(lib/apply/asked.ts) — 출처 줄 덧붙임 앞에 잇는다. 결과 차례에는 붙이지 않는다
        if (!report) search.ensure = withApplyEnsure(search.ensure, (text, cards) => applyCardIfAsked(context, turn.message, { shown: shown.apply, said: text, cards }));
        const priced = report && !otherWay ? { pool: null, tools: [] } : pricedProviderTurn({ serverTools: webSearch, builtin, apply: Boolean(applyTalkTools()), voice: turn.channel === "voice", ...(search.pool ? { pool: search.pool } : {}), seed: (row, region, said) => seedRows(row, region, said, { fetch: (url, init) => fetch(url, init) }) });
        if (priced.pool) context.searched = priced.pool;
        context.searchable = webSearch.length > 0 || builtin.some((tool) => tool.name === "web_search");
        const talkTools = withPricedTools(turnTools, priced.tools);
        const turnModel = search.wrap(talkModelCall(config, context, abort.signal));
        // 지침의 도구 목록 — 이 차례에 부를 수 없는 도구는 '준비 중'으로(서명 표 열쇠가 없으면 request_signature · 2026-12-10 점검 7차 23)
        const promptList = promptTools(talkTools, context);
        const result = await runTalkTurn({ message: report ? TALK_REPORT_SAID : said, history: turn.history, state: report ? `${state}\n${report.state}` : state, ...(report ? { fallback: report.say } : {}), ...(search.ensure ? { ensure: search.ensure } : {}), ...(report?.work && !otherWay ? { ensure: resultSaid(report.work) } : {}), ...(report?.work && !otherWay ? { guard: groundedSaid(report.work) } : {}), ...(attachments ? { attachments } : {}) },
          { nextSay: true, model: searchMeter && webSearch.length ? meteredWebSearchModel(turnModel, searchMeter) : turnModel, system: talkSystemPrompt({ ...(promptList === TALK_TOOLS ? {} : { tools: promptList }), ...(planOptional ? { rules: planOptionalRules() } : { mode: "plan-first" as const }) }) + talkWebSearchRuleFor(webSearch), tools: report && !otherWay ? RESULT_CARD_TOOLS : talkTools, context, maxSteps: report && !otherWay ? 1 : talkMaxSteps(), retry: talkModelRetryEnabled(), fill: talkNextSayFill(config, context, abort.signal), ...(webSearch.length ? { serverTools: webSearch } : {}) });
        console.log("[talk]", JSON.stringify({ event: "turn", reason: result.reason, steps: result.steps, tools: result.toolCalls }));
        cut = result.reason === "failed";
        if (turnWasCut(result, { aborted: abort.signal.aborted })) await refundTalkTurn(identity.userId).catch(() => undefined);
      } catch {
        cut = true;
        emit({ type: "error", code: "failed", message: talkFailLine("failed") });
        // 글이 나오다 끊겼다(명세 02 §2-1 system chat_response_interrupted)
        if (shown.text) emit({ type: "system", event: "chat_response_interrupted" });
        emit({ type: "done", reason: "failed", steps: 0 });
        if (turnWasCut({ reason: "failed" }, { aborted: abort.signal.aborted })) await refundTalkTurn(identity.userId).catch(() => undefined);
      }
      await recorder?.finish(cut || abort.signal.aborted).catch(() => undefined);
      closed = true;
      try { controller.close(); } catch { /* 이미 닫힘 */ }
  };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const work = turnWork(controller);
      if (finishOnServer) void keepTurnAlive(work);
      return work;
    },
    cancel() { if (!finishOnServer) abort.abort(); },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", ...NO_STORE, "X-Accel-Buffering": "no", ...(finishOnServer ? { [TALK_FINISH_HEADER]: "1" } : {}) } });
}

/*
 * 다시 들어왔을 때 — 지금 사업의 이름과 "여기까지 했어요 / 다음은 ○○" 한 줄(lib/talk/resume.ts) + 사업이 마지막으로 바뀐 때(at — 그 뒤 손님이 다른 말을 했으면 화면이 줄을 보이지 않는다). AI 를 부르지 않는다. 문은 POST 와 같다.
 * 남의 사업 · 없는 사업 번호면 business 가 null(화면은 새 대화로 돌아간다).
 */
export async function GET(request: Request) {
  const gate = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: gate.status, headers: NO_STORE });
  const planId = new URL(request.url).searchParams.get("planId");
  const current = planId && planId.length <= 120 ? await loadBusiness(talkStore, gate.identity.ownerHash, planId).catch(() => null) : null;
  return NextResponse.json({ business: current ? { planId: current.business.planId, title: current.business.title, hasPlan: current.business.hasPlan, hasDirection: current.business.hasDirection } : null, resume: resumeWithTime(talkPlanOptional({ operator: gate.sees }) ? planOptionalResume(current?.business ?? null) : talkResume(current?.business ?? null), current?.plan.updatedAt) }, { headers: NO_STORE });
}
