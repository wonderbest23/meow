import type { AutonomyLevel } from "../prefs/autonomy";
import { businessState, loadBusiness, type BusinessStore } from "../talk/business";
import { runTalkTurn, type TalkModel } from "../talk/engine";
import type { NextSayFill } from "../talk/next-say-fill";
import { serverBrowserState, talkSystemPrompt } from "../talk/prompt";
import type { TalkCard, TalkEvent } from "../talk/protocol";
import { TALK_TOOLS, type TalkToolContext } from "../talk/tools";
import type { ScheduledTurnResult } from "./runner";
import { ruleLine } from "./rule";
import type { Playbook, Schedule } from "./store";

/*
 * 예약 실행의 '화면 없는 대화 차례' — 손님이 보낸 말 하나와 같은 runTalkTurn 을 그대로 돌린다(설계 13 의 4-5). AI 는 밖에서 받는다(시험은 가짜 AI).
 *   손님 말 자리     절차의 할 일(body.task) — 손님이 예약할 때 한 말 그대로. 프롬프트 규칙(lib/talk/prompt.ts)은 고치지 않고, 예약 차례라는 사실은 상태 자료 한 줄로 싣는다
 *   쓰는 도구        정해진 기본 도구만(E5) — 사업 보기 · 할 수 있는 일 · 결과물 카드 · 서버 브라우저 일. 사업을 바꾸는 저장 · 계획서 만들기 · 보기 칩 · 서류 · 예약 초안은 주지 않는다
 *                   (손님이 화면에 없다 — 묻는 보기 칩을 내도 답할 사람이 없고, 비용이 큰 일은 손님이 눌러야 시작한다)
 *   자율 단계        서버 브라우저 일은 min(계정, 절차) 단계로 시작한다(startWork 가 받는다) — 되돌리기 어려운 걸음은 작업 서버가 승인 카드로 멈춘다(기존 길)
 *   비용 상한        걸음마다 쓴 돈(원)을 더해, 상한에 닿으면 다음 걸음을 부르지 않는다(reason 'cost')
 *   다음 말          대화 차례와 같이 제안 도구(suggest_next)를 주고, 엔진이 붙인 다음 말을 결과와 함께 돌려준다 — 실행기가 대화 기록 meta.next 에 남겨 손님이 나중에 열면 마지막 답 아래 칩(사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩)
 */
export const SCHEDULED_TOOL_NAMES = ["get_business", "list_tasks", "show_card", "start_work"] as const;
export const scheduledTools = () => TALK_TOOLS.filter((tool) => (SCHEDULED_TOOL_NAMES as readonly string[]).includes(tool.name));

/** 상태 자료 한 줄 — 예약 차례라는 것 · 무엇을 · 언제 정했는지(손님 화면에는 가지 않는다) */
export function scheduledRunState(playbook: Playbook, schedule: Schedule): string {
  return `[예약한 일 — 서버가 붙인 자료]\nThis turn was started by a schedule the founder confirmed earlier (${ruleLine(schedule.rule)}: "${playbook.name}"). The founder is not looking at the screen now; your reply is left in the conversation and they are notified. Do the task in the founder's message now as far as you can without asking anything, then report the result in a few short sentences.`;
}

export type ScheduledTurnDeps = {
  /** 걸음 하나를 부르는 AI(운영: talkModelCall · 시험: 가짜) */
  model: TalkModel;
  store: BusinessStore;
  now: () => Date;
  maxSteps: number;
  costCapWon: number;
  /** 걸음 하나가 쓴 돈(원) — 사용량 → 원(lib/llm/cost.ts). 모르면 0 */
  costOf(result: Awaited<ReturnType<TalkModel>>): number;
  /** 다음 말 채우기(lib/talk/next-say-fill.ts) — 없으면 채우지 않는다(시험) */
  fill?: NextSayFill;
  /** 서버 브라우저 일 — 이 계정이 쓸 수 있을 때만(운영자 + 작업 서버 켜짐). 받은 자율 단계로 시작한다 */
  work: null | { start(spec: { goal: string; startUrl?: string; recipeId?: string; planId?: string }, autonomy: AutonomyLevel): Promise<{ ok: true; runId: string } | { ok: false; message: string }> };
};

export async function scheduledTurn(input: { playbook: Playbook; schedule: Schedule; autonomy: AutonomyLevel }, deps: ScheduledTurnDeps): Promise<ScheduledTurnResult> {
  const { playbook, schedule, autonomy } = input;
  const current = await loadBusiness(deps.store, playbook.ownerHash, playbook.body.planId).catch(() => null);
  let text = "";
  const cards: TalkCard[] = [];
  let next: string[] = [];
  const emit = (event: TalkEvent) => {
    if (event.type === "text") text += event.text;
    else if (event.type === "card") cards.push(event.card);
    else if (event.type === "next") next = event.says;
  };
  let spent = 0, capped = false;
  const model: TalkModel = async (request) => {
    if (spent >= deps.costCapWon) { capped = true; return { ok: false, content: [], text: "", calls: [], stopReason: null, usage: null, failure: "cancelled" }; }
    const answer = await deps.model(request);
    spent += Math.max(0, deps.costOf(answer) || 0);
    return answer;
  };
  const work = deps.work;
  const context: TalkToolContext = {
    ownerHash: playbook.ownerHash, planId: current?.business.planId ?? null, said: [playbook.body.task], store: deps.store,
    remoteAvailable: Boolean(work), now: deps.now, emit,
    // 예약한 일 — 손님이 앱을 보고 있지 않을 때 돈다: 어디서 돌릴지 표(lib/agent/where.ts)의 scheduled 줄 = 서버 브라우저
    workJob: "scheduled",
    ...(work ? { work: {
      start: (spec) => work.start(spec, autonomy),
      // 화면 없는 차례에는 손님이 답할 대기 요청이 없다
      pending: async () => null,
      answer: async () => false,
    } } : {}),
  };
  const tools = scheduledTools();
  const state = `${businessState(current?.business ?? null)}\n${serverBrowserState(Boolean(work))}\n${scheduledRunState(playbook, schedule)}`;
  const result = await runTalkTurn({ message: playbook.body.task, history: [], state }, { nextSay: true, ...(deps.fill ? { fill: deps.fill } : {}), model, system: talkSystemPrompt({ tools }), tools, context, maxSteps: deps.maxSteps });
  // 실패 차례가 흘린 '잠시 뒤 다시' 한 줄은 대화에 남기지 않는다 — 실패는 알림이 전한다
  const agentRunId = cards.map((card) => (card.kind === "work" ? card.runId : undefined)).find((id): id is string => Boolean(id)) ?? null;
  if (capped) return { reason: "cost", text, cards, costWon: spent, agentRunId };
  return { reason: result.reason === "failed" ? "failed" : "done", text: result.reason === "failed" ? "" : text, cards: result.reason === "failed" ? [] : cards, costWon: spent, agentRunId, ...(result.reason !== "failed" && next.length ? { next } : {}) };
}
