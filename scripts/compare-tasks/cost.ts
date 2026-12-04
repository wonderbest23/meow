import { DEFAULT_KRW_PER_USD } from "../../lib/llm/cost";
import { TALK_DEFAULTS } from "../../lib/talk/config";
import type { CompareTask } from "./tasks";

/*
 * 실제 AI 로 돌릴 때의 횟수 · 예상 비용 — 부르기 전에 이것만 보여 주고 멈춘다(run.ts --real).
 * 근거는 저장소에 적힌 실측과 상한뿐이다(지어낸 단가 없음):
 *   대화 AI 한 번   HANDOFF.md 13장(2026-12-04 운영, 실제 AI + 실제 작업 서버 + 홈택스): "대화 AI 4회 약 34원" → 한 번 8.5원
 *   서버 브라우저   같은 실측: "서버 브라우저 약 43원"(홈택스 간편인증 창까지 한 번)
 *   환율           lib/llm/cost.ts DEFAULT_KRW_PER_USD(1달러 = 1,400원, 참고값)
 *   상한           대화: 한 차례 걸음 상한(lib/talk/config.ts TALK_DEFAULTS.maxSteps)까지 다 쓸 때 · 서버 브라우저: 한 실행 AI 비용 상한
 *                 (scripts/agent-runner/remote/core.ts AGENT_RUN_USD_LIMIT 기본 1달러)
 * 참고 앱 쪽은 참고 앱의 크레딧을 쓰므로 우리 돈에 들지 않는다.
 */
export const COST_BASIS = {
  talkCallKrw: 34 / 4,
  browserRunKrw: 43,
  krwPerUsd: DEFAULT_KRW_PER_USD,
  talkMaxSteps: TALK_DEFAULTS.maxSteps,
  runUsdCap: 1,
} as const;

export const COST_SOURCES = [
  "대화 AI 한 번 8.5원 — HANDOFF.md 13장 실측 '대화 AI 4회 약 34원'(2026-12-04)",
  "서버 브라우저 한 번 43원 — 같은 실측 '서버 브라우저 약 43원'(홈택스 간편인증 창까지)",
  `환율 1달러 = ${DEFAULT_KRW_PER_USD.toLocaleString("ko-KR")}원 — lib/llm/cost.ts(참고값)`,
  `상한 — 대화 한 차례 최대 ${TALK_DEFAULTS.maxSteps}걸음(lib/talk/config.ts) · 서버 브라우저 한 실행 1달러(scripts/agent-runner/remote/core.ts)`,
];

export type CostLine = { id: string; talkCalls: number; browserRuns: number; krw: number; capKrw: number };
export type CostEstimate = { lines: CostLine[]; talkCalls: number; browserRuns: number; krw: number; usd: number; capKrw: number; capUsd: number };

const won = (value: number) => Math.round(value);

export function estimateCost(tasks: readonly CompareTask[]): CostEstimate {
  const lines = tasks.map((task) => {
    const { talkCalls, browserRuns } = task.real;
    // 대화 상한: 손님 말 하나(+ 결과 차례)마다 걸음 상한까지 — 결과 차례는 서버 실행 하나에 하나
    const turns = task.say.length + browserRuns;
    return { id: task.id, talkCalls, browserRuns, krw: won(talkCalls * COST_BASIS.talkCallKrw + browserRuns * COST_BASIS.browserRunKrw), capKrw: won(turns * COST_BASIS.talkMaxSteps * COST_BASIS.talkCallKrw + browserRuns * COST_BASIS.runUsdCap * COST_BASIS.krwPerUsd) };
  });
  const sum = (pick: (line: CostLine) => number) => lines.reduce((total, line) => total + pick(line), 0);
  const krw = sum((line) => line.krw), capKrw = sum((line) => line.capKrw);
  return { lines, talkCalls: sum((line) => line.talkCalls), browserRuns: sum((line) => line.browserRuns), krw, usd: Math.round((krw / COST_BASIS.krwPerUsd) * 100) / 100, capKrw, capUsd: Math.round((capKrw / COST_BASIS.krwPerUsd) * 100) / 100 };
}

export function formatCost(estimate: CostEstimate): string {
  return [
    `실제 AI 로 돌리면: 대화 AI ${estimate.talkCalls}번 · 서버 브라우저 ${estimate.browserRuns}번`,
    `예상 약 ${estimate.krw.toLocaleString("ko-KR")}원(약 ${estimate.usd}달러) · 상한 약 ${estimate.capKrw.toLocaleString("ko-KR")}원(약 ${estimate.capUsd}달러)`,
    "근거:",
    ...COST_SOURCES.map((line) => `  - ${line}`),
    ...estimate.lines.filter((line) => line.talkCalls || line.browserRuns).map((line) => `  ${line.id}: 대화 ${line.talkCalls} · 브라우저 ${line.browserRuns} → 약 ${line.krw}원(상한 ${line.capKrw.toLocaleString("ko-KR")}원)`),
  ].join("\n");
}
