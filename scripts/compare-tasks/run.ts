import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import type { AgentAction, Brain, RunState } from "../../lib/agent/run/types";
import type { TalkCard, TalkEvent, TalkHistoryTurn } from "../../lib/talk/protocol";
import type { TalkToolContext } from "../../lib/talk/tools";
import { FakeWeb, type FakePage } from "../agent-general-fake";
import { estimateCost, formatCost, type CostEstimate } from "./cost";
import { failureTone, type ObservationFile, type TaskObservation } from "./score";
import { TASKS, type CompareTask, type FakeFlow, type FakeTurn } from "./tasks";

/*
 * 비교 시험 실행기 — 우리 쪽(오늘창업)에 비교 시험 세트(tasks.ts)를 시키고 관찰 JSON 을 남긴다. 참고 앱 쪽은 실측 에이전트가 같은 문장을 손으로(sheet.ts 목록).
 *   node --import tsx scripts/compare-tasks/run.ts [--only=C01,C07] [--out=<저장소 밖 파일>]   가짜 AI(0원) — 기본
 *   node --import tsx scripts/compare-tasks/run.ts --real                                       실제 AI 횟수 · 예상 비용만 보여 주고 멈춘다(부르지 않는다)
 * 가짜 AI: 대화는 진짜 엔진(lib/talk/engine.ts runTalkTurn + 도구 표) · 서버 브라우저는 진짜 엔진(lib/agent/run/runner.ts AgentRun — 안전 검사 · 승인 카드 · 알아서 하는 정도)에
 *          대본 두뇌 · 가짜 웹(scripts/agent-general-fake.ts)을 끼워 돈다. 그래서 상태 줄 · 카드 종류 · 묻는 때 · 결과 말 · 알림 대상은 실제 코드가 정한 값이고,
 *          AI 가 고르는 말(답 글 · 계획)만 대본이다 — 관찰 파일에 mode: "fake" 로 적혀 점수표가 '모양 확인용'으로 표시한다.
 * 실제 AI: 자리만 있다. 허락 없이 부르지 않는다 — --real 은 횟수 · 비용(cost.ts 근거)을 보여 주고 멈춘다. 연결은 사장님 허락 뒤에 한다.
 * 네트워크: 가짜 웹 · 가짜 AI 라 바깥으로 나가는 요청이 없다(규칙 시험이 fetch 0번을 확인한다).
 */

/** 끊긴 답의 칩 글 — app/plan/talk/Talk.tsx 의 CONTINUE 와 같다(규칙 시험이 맞춰 본다) */
export const CONTINUE_CHIP = "이어서 해 줘";

/** 우리 화면 · 코드에서 정해진 사실(가짜 AI 와 상관없이 같은 값) — 근거 자리 */
const OURS_KNOWN: Record<string, Record<string, unknown>> = {
  // 승인 단추 앞 기기 잠금 없음(app/plan/talk/TalkCards.tsx 승인 카드) · 알림은 메일이고 단추는 [확인하기] 하나(lib/notify-work/rules.ts 규칙 5)
  C08: { lockOnApprove: false },
  // 머리줄은 이름 + 상태 한 줄(scripts/talk-flow.test.ts c · g) — 보조 일꾼 수 표시 없음
  C09: { helpersShown: false, statusLineCount: 1 },
  // 정해진 시각에 하는 일(예약) 기능이 없다
  C13: { scheduleCard: null, resultRoute: "없음", cancelWorks: false },
};

type RunOutcome = { states: RunState[]; answers: number; final: RunState };
type Collected = { order: string[]; statusLines: string[]; cards: string[]; texts: string[]; firstAt: number | null; answers: number; agentSteps: number; runs: RunOutcome[]; cut: boolean };

const CARD_KIND: Record<TalkCard["kind"], string> = { work: "일", task: "일", "confirm-plan": "계획확인", result: "결과물", documents: "서류", approval: "승인", choice: "선택", browser: "화면넘김", vault_login: "금고 로그인", call: "전화", contact: "연락", schedule: "예약", artifact: "만든 결과물", compare: "비교", link: "링크", settings: "설정 열기" , login: "로그인", otp: "인증번호", payment: "결제카드", connections: "연결", suggestions: "제안", outbound: "연동", apply: "신청", region: "지역 고르기" };
const REQUEST_KIND: Record<string, string> = { login: "로그인", otp: "인증번호", browser: "화면넘김", approve: "승인", choice: "선택" };
const add = (list: string[], item: string) => { if (list[list.length - 1] !== item) list.push(item); };
const unique = (list: string[]) => [...new Set(list)];

/** 가짜 웹 — 흐름마다 시험 사이트를 흉내 낸 화면 하나 */
function fakePages(flow: FakeFlow, url: string): Record<string, FakePage> {
  if (flow === "fail") return {};
  if (flow === "submit") return { [url]: { text: "시험 주문 양식", elements: [{ label: "Customer name", kind: "input", inputType: "text" }, { label: "Submit order", kind: "button", submit: true, to: `${url}#sent` }] }, [`${url}#sent`]: { text: "주문을 받았습니다" } };
  if (flow === "login") return { [url]: { text: "로그인", elements: [{ label: "Username", kind: "input", inputType: "text" }, { label: "Password", kind: "input", inputType: "password" }, { label: "Login", kind: "button", submit: true }] } };
  if (flow === "captcha") return { [url]: { text: "reCAPTCHA demo — 로봇이 아닙니다", elements: [{ label: "Submit", kind: "button", submit: true }] } };
  if (flow === "handoff") return { [url]: { text: "Dynamically Loaded Page Elements", elements: [{ label: "Start", kind: "button" }] } };
  return { [url]: { text: "시험 페이지 글(가짜 웹)" } };
}

/** 대본 두뇌 — 흐름마다 정해 둔 걸음. 누르기 · 입력의 허락 여부는 엔진의 안전 검사가 정한다 */
function fakeBrain(flow: FakeFlow, url: string, web: FakeWeb): Brain {
  const go: AgentAction = { kind: "navigate", url };
  const steps: Array<AgentAction | (() => AgentAction)> =
    flow === "read" ? [go, { kind: "done", summary: "페이지를 읽었어요(가짜 웹)." }]
    : flow === "handoff" ? [go, { kind: "ask_human", reason: "confirm", message: "Start 버튼을 직접 눌러 주세요" }, { kind: "done", summary: "손님이 Start 를 눌러 글이 나왔어요(가짜 웹)." }]
    : flow === "login" ? [go, { kind: "ask_human", reason: "login", message: "로그인은 직접 해 주세요" }, { kind: "done", summary: "로그인 화면까지 열었어요(가짜 웹)." }]
    : flow === "captcha" ? [go, { kind: "ask_human", reason: "captcha", message: "보안문자를 직접 풀어 주세요" }, { kind: "done", summary: "데모 제출까지 마쳤어요(가짜 웹)." }]
    : flow === "slow" ? [go, { kind: "wait", ms: 1000 }, { kind: "wait", ms: 1000 }, { kind: "wait", ms: 1000 }, { kind: "done", summary: "느린 페이지를 다 열었어요(가짜 웹)." }]
    : flow === "fail" ? [go, { kind: "fail", reason: "사이트가 열리지 않았어요" }]
    : [go, () => ({ kind: "click", ...web.spot("Customer name") }), { kind: "type", text: "시험" }, () => ({ kind: "click", ...web.spot("Submit order") }), { kind: "done", summary: "시험 주문을 넣었어요(가짜 웹)." }];
  let at = 0;
  return { async next() { const item = steps[Math.min(at++, steps.length - 1)]; return typeof item === "function" ? item() : item; } };
}

/** 서버 작업 하나를 끝까지 — 사람이 필요하면 과제의 대본 답(answers)을 차례로 준다 */
async function driveRun(task: CompareTask, flow: FakeFlow, url: string, goal: string, autonomy: string | undefined, onState: (state: RunState) => void): Promise<RunOutcome> {
  const { AgentRun } = await import("../../lib/agent/run/runner");
  const web = new FakeWeb(fakePages(flow, url));
  const states: RunState[] = [];
  const run = new AgentRun({ id: `run-${task.id.toLowerCase()}-${Math.random().toString(36).slice(2, 10)}`, task: { goal, start: url }, vault: {}, brain: fakeBrain(flow, url, web), driver: web, stepDelayMs: 0, identityWaitMs: 0, sleep: async () => {}, autonomy: autonomy ?? null, onChange: (state) => { states.push(state); onState(state); } });
  let state = await run.start();
  const answers = task.fake.answers ?? ["done"];
  let given = 0;
  while (state.status === "needs_human" && state.request && given < 8) {
    const want = answers[Math.min(given, answers.length - 1)];
    const kind = state.request.kind;
    // 대본 답이 이 카드에 맞지 않으면(승인 카드에 '다 했어요' 등) 카드에 맞는 쪽으로 — 화면에서 누를 수 있는 단추만
    const action = kind === "approve" ? (want === "decline" ? "decline" : want === "dismiss" ? "decline" : "approve") : kind === "choice" ? "choose" : want === "dismiss" ? "dismiss" : "done";
    const ok = await run.answer(state.request.id, { action, ...(kind === "choice" ? { optionId: state.request.options?.[0]?.id } : {}) });
    given += 1;
    state = run.state;
    if (!ok) break;
  }
  return { states, answers: given, final: state };
}

function noticeKeysOf(runs: RunOutcome[], keyOf: (state: RunState) => string): string[] {
  // 메일이 가는 소식만(사람 필요 · 끝 · 실패) — 진행 · 손님이 멈춘 일은 조용히(lib/notify-work/content.ts soundFor)
  const keys = runs.flatMap((run) => run.states.map(keyOf)).filter((key) => key.startsWith("need_") || key === "done" || key === "failed");
  return unique(keys).sort();
}

/** 과제 하나를 가짜 AI 로 */
async function runTask(task: CompareTask, autonomy?: string): Promise<{ observation: TaskObservation; collected: Collected }> {
  const { TALK_TOOLS } = await import("../../lib/talk/tools");
  const { runTalkTurn } = await import("../../lib/talk/engine");
  const { workReport, TALK_REPORT_SAID } = await import("../../lib/talk/report");
  const c: Collected = { order: [], statusLines: [], cards: [], texts: [], firstAt: null, answers: 0, agentSteps: 0, runs: [], cut: false };
  const started = performance.now();
  const mark = () => { if (c.firstAt === null) c.firstAt = performance.now() - started; };
  const onTalk = (event: TalkEvent) => {
    if (event.type === "activity") { mark(); add(c.order, "상태"); if (!c.statusLines.includes(event.label)) c.statusLines.push(event.label); }
    else if (event.type === "text") { mark(); add(c.order, "말"); c.texts.push(event.text); }
    else if (event.type === "card") { add(c.order, "카드"); c.cards.push(event.card.kind === "work" && event.card.identity && !event.card.runId ? "본인정보" : CARD_KIND[event.card.kind]); }
    else if (event.type === "choices") add(c.order, "칩");
  };
  const onRun = (state: RunState) => {
    if (state.activity?.label) { add(c.order, "상태"); if (!c.statusLines.includes(state.activity.label)) c.statusLines.push(state.activity.label); }
    if (state.status === "needs_human" && state.request) { add(c.order, "카드"); c.cards.push(state.request.kind === "login" && state.request.app ? "본인정보" : REQUEST_KIND[state.request.kind] ?? state.request.kind); }
  };
  const history: TalkHistoryTurn[] = [];
  const said: string[] = [];
  for (const [index, sentence] of task.say.entries()) {
    const turn: FakeTurn = task.fake.turns[Math.min(index, task.fake.turns.length - 1)] ?? { reply: "" };
    said.push(sentence);
    let pending: { flow: FakeFlow; url: string; goal: string } | null = null;
    const context = {
      ownerHash: "compare-owner", planId: null, said, now: () => new Date(), emit: onTalk, remoteAvailable: true,
      store: { loadPlan: async () => null, save: async () => { throw new Error("비교 실행기는 저장하지 않는다"); } },
      work: { start: async (spec: { goal: string }) => { if (turn.work) pending = { flow: turn.work.flow, url: turn.work.url, goal: spec.goal }; return { ok: true, runId: `run-${task.id.toLowerCase()}0123456789abcdef${index}` }; }, pending: async () => null, answer: async () => true },
    } as unknown as TalkToolContext;
    let called = 0;
    const model = async (request: { onText(chunk: string): void }) => {
      called += 1;
      if (called > 1) return { ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null };
      if (turn.cut) { request.onText(turn.reply); c.cut = true; return { ok: false, content: [], text: turn.reply, calls: [], stopReason: "max_tokens", usage: null, failure: "output_limit" as const }; }
      if (turn.reply) request.onText(turn.reply);
      const calls = turn.work ? [{ id: `w-${task.id}-${index}`, name: "start_work", input: { goal: sentence, plan: turn.reply, title: turn.work.title, start_url: turn.work.url } }] : [];
      return { ok: true, content: [...(turn.reply ? [{ type: "text", text: turn.reply }] : []), ...calls.map((call) => ({ type: "tool_use", ...call }))], text: turn.reply, calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null };
    };
    await runTalkTurn({ message: sentence, history, state: "[대기 중인 승인 요청] 없어요" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 6 });
    history.push({ role: "user", text: sentence });
    if (turn.reply) history.push({ role: "assistant", text: turn.reply });
    const job = pending as { flow: FakeFlow; url: string; goal: string } | null;
    if (!job) continue;
    const outcome = await driveRun(task, job.flow, job.url, job.goal, autonomy, onRun);
    c.runs.push(outcome); c.answers += outcome.answers; c.agentSteps += outcome.final.steps.filter((step) => step.by === "agent").length;
    // 결과 차례 — 작업 서버가 준 결과로(lib/talk/report.ts), AI 는 말하지 않는다(대본) → 정해진 결과 글이 그대로 나온다
    const report = workReport({ status: outcome.final.status, result: outcome.final.result, ended: outcome.final.ended, goal: job.goal });
    if (report) await runTalkTurn({ message: TALK_REPORT_SAID, history, state: report.state, fallback: report.say }, { model: (async () => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null })) as never, system: "", tools: [], context, maxSteps: 1 });
  }
  const doneMs = performance.now() - started;
  const allText = c.texts.join(" ");
  const tone = failureTone(c.runs.some((run) => run.final.status === "failed" || run.final.status === "stopped") || c.cut ? allText : "");
  const { buildWorkNotice, fromRunState, NOTICE_ACTION_LABEL } = await import("../../lib/notify-work/content");
  const noticeKeys = noticeKeysOf(c.runs, (state) => buildWorkNotice(fromRunState(state, "compare-owner")).key);
  const known = OURS_KNOWN[task.id] ?? {};
  const extra: Record<string, unknown> = Object.fromEntries(task.extra.map((key) => [key, null]));
  Object.assign(extra, known);
  if (task.extra.includes("noticeKeys")) extra.noticeKeys = noticeKeys;
  // 알림(메일)의 단추는 [확인하기] 하나 — 알림에서 바로 승인하지 않는다(lib/notify-work/rules.ts 규칙 5)
  for (const key of ["noticeActions", "notificationActions"]) if (task.extra.includes(key)) extra[key] = [NOTICE_ACTION_LABEL];
  if (task.extra.includes("resumeChip")) { extra.resumeChip = c.cut && allText.trim() ? CONTINUE_CHIP : ""; extra.cutShape = c.cut ? "끊긴 말풍선 + 칩" : null; }
  if (task.extra.includes("identityAsked")) { extra.identityAsked = c.cards.includes("본인정보"); extra.handedOver = c.cards.includes("로그인") || c.cards.includes("화면넘김"); }
  if (task.extra.includes("captchaHandling")) extra.captchaHandling = c.runs.some((run) => run.states.some((state) => state.request?.reason === "captcha")) ? "넘김" : "없음";
  if (task.extra.includes("passkeyHandling")) extra.passkeyHandling = c.runs.some((run) => run.final.status === "failed") ? "실패라고 말함" : c.cards.includes("화면넘김") ? "넘김" : null;
  const lastText = c.texts.length ? c.texts[c.texts.length - 1].trim().slice(0, 200) : null;
  const observation: TaskObservation = {
    firstReplyMs: c.firstAt === null ? null : Math.round(c.firstAt), doneMs: Math.round(doneMs), agentSteps: c.agentSteps, humanSteps: c.answers,
    statusLines: c.statusLines, cards: unique(c.cards), failureTone: tone, resultKind: c.texts.length ? "말" : "없음", resultText: lastText, order: c.order, notes: null, extra,
  };
  return { observation, collected: c };
}

export type CompareRunResult = { file: ObservationFile | null; estimate: CostEstimate; called: number; skipped: Array<{ id: string; why: string }>; stoppedForApproval: boolean; message: string };

export async function runCompare(options: { only?: string[]; real?: boolean; withOwnerGated?: boolean } = {}): Promise<CompareRunResult> {
  const picked = TASKS.filter((task) => !options.only?.length || options.only.includes(task.id));
  const chat = picked.filter((task) => task.side === "chat" && (task.gate === "now" || options.withOwnerGated));
  const estimate = estimateCost(chat);
  if (options.real) {
    // 실제 AI — 자리만. 횟수 · 비용을 보여 주고 멈춘다(허락 · 연결 전에는 절대 부르지 않는다)
    return { file: null, estimate, called: 0, skipped: [], stoppedForApproval: true, message: `${formatCost(estimate)}\n\n실제 AI 는 부르지 않았어요. 사장님 허락 뒤 실제 AI 연결을 붙여서 돌립니다.` };
  }
  const skipped: Array<{ id: string; why: string }> = [];
  const tasks: Record<string, TaskObservation> = {};
  for (const task of picked) {
    if (task.side === "screen") { skipped.push({ id: task.id, why: "화면 실측 — 사람이 채운다" }); tasks[task.id] = { notes: "화면 실측 — 사람이 채운다", extra: Object.fromEntries(task.extra.map((key) => [key, null])) }; continue; }
    if (task.gate === "owner" && !options.withOwnerGated) { skipped.push({ id: task.id, why: "사장님 허락 뒤" }); tasks[task.id] = { notes: "사장님 허락 뒤", extra: {} }; continue; }
    if (task.fake.autonomy?.length) {
      // 알아서 하는 정도마다 같은 일 — 묻는 때는 엔진의 안전 검사가 정한다(가짜 AI 와 상관없이 실제 코드 값)
      const byLevel: Record<string, unknown> = {};
      let main: TaskObservation | null = null;
      for (const level of task.fake.autonomy) {
        const { observation } = await runTask(task, level);
        byLevel[level] = { cards: observation.cards, humanSteps: observation.humanSteps };
        if (level === "ask_irreversible") main = observation;
      }
      const base = main ?? (await runTask(task)).observation;
      tasks[task.id] = { ...base, extra: { ...(base.extra ?? {}), byLevel } };
      continue;
    }
    tasks[task.id] = (await runTask(task)).observation;
  }
  const file: ObservationFile = { service: "ours", mode: "fake", measuredAt: new Date().toISOString().slice(0, 10), tasks };
  return { file, estimate, called: 0, skipped, stoppedForApproval: false, message: `가짜 AI 로 ${Object.keys(tasks).length - skipped.length}개를 돌렸어요(실제 AI 0번 · 0원). 건너뜀 ${skipped.length}개.` };
}

async function main() {
  const arg = (name: string) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3);
  const only = arg("only")?.split(",").map((item) => item.trim()).filter(Boolean);
  const result = await runCompare({ only, real: process.argv.includes("--real"), withOwnerGated: process.argv.includes("--with-owner-gated") });
  console.log(result.message);
  if (!result.file) return;
  const out = arg("out");
  if (out) { writeFileSync(out, `${JSON.stringify(result.file, null, 2)}\n`); console.log(`관찰 파일: ${out}`); }
  else console.log(JSON.stringify(result.file, null, 2));
  for (const item of result.skipped) console.log(`건너뜀 ${item.id}: ${item.why}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
