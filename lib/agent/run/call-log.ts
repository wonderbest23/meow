import { RESULT_CODES, type ClaudeTrace, type ResultCode, type ShotNote } from "./claude-brain";
export { blockWhy } from "./block-why";

/*
 * AI 호출 한 번마다 한 줄 — 작업 서버가 실행 기록(runs/<id>.json) 옆 runs/<id>.calls.json 에 남긴다(보관은 실행 기록과 같이 — 끝난 뒤 24시간).
 * 2026-12-07 운영 실행: AI 호출 21번 가운데 행동 걸음은 11개였는데, 나머지 10번이 무엇이었는지(화면 다시 달라 · 못 하는 행동 · 도구 없이 글만) 알 길이 없었다.
 *
 * 남기는 것은 도구 이름과 숫자뿐이다 — 화면 글 · 손님 값 · 주소(쿼리 포함) · 좌표 · 두뇌의 말(say) · 입력(detail)은 받지도 않는다.
 *   n       이 실행에서 몇 번째 호출인가
 *   tool    고른 도구 이름(left_click · screenshot · finish …). 모양이 이상하면 "other" · 도구 없이 답했으면 "(end_turn)" 꼴
 *   result  그 호출의 결과 종류(claude-brain.ts RESULT_CODES) — 아직 모르면 "pending"
 *   in · out · cacheWrite · cacheRead  토큰 수 · usd  그 호출의 달러
 *   shot    그 호출에 새로 간 화면 그림 — 종류(png · jpeg) · 너비 w · 높이 h · 바이트 수. 안 갔으면 kind:none 과 까닭(withheld 엔진이 가림 · empty 빈 그림 · blank 한 색 그림이라 안 보냄 · unreadable 못 읽음).
 *           새 화면이 없던 호출(두뇌 안 답 뒤 다시 부름)은 칸이 없다. 2026-12-07 운영: 기록만으로는 두뇌에게 그림이 갔는지 알 수 없었다
 *   why     막힌 걸음(result blocked)의 까닭 이름(block-why.ts — 짧은 영문)
 * 규칙 시험: scripts/agent-run-waste.test.ts · scripts/device-screen-brain.test.ts
 */
export type CallLine = { n: number; tool: string; result: ResultCode | "pending"; in: number; out: number; cacheWrite: number; cacheRead: number; usd: number; shot?: ShotNote; why?: string };

/** 도구 이름 모양 — 영어 소문자 · 밑줄 · 괄호(stop_reason 꼴)만. 그 밖은 'other'(이름 자리에 다른 글이 들어오지 않게) */
const TOOL_NAME = /^\(?[a-z_]{1,40}\)?$/;
const CODES = new Set<string>(RESULT_CODES);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
const dollars = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value * 1e6) / 1e6 : 0);
const WHY_NAME = /^[a-z_]{1,40}$/;
/** 그림 칸 — 정해진 칸 · 숫자만 다시 만든다(받은 물체를 그대로 싣지 않는다) */
function shotLine(note: ShotNote): ShotNote {
  if (note.kind === "none") return { kind: "none", why: note.why === "withheld" || note.why === "empty" || note.why === "blank" ? note.why : "unreadable" };
  return { kind: note.kind === "png" ? "png" : "jpeg", w: count(note.w), h: count(note.h), bytes: count(note.bytes) };
}
/** 한 실행의 줄 수 상한 — 걸음 상한보다 넉넉하게(두뇌 안 답은 걸음마다 최대 세 번) */
export const MAX_CALL_LINES = 400;

export class CallLog {
  private readonly items: CallLine[] = [];
  /** 두뇌의 기록(onTrace)을 받는다 — call 은 새 줄, result 는 그 줄의 결과. 그 밖(retry · stop)은 줄을 만들지 않는다 */
  add(trace: ClaudeTrace): void {
    if (trace.type === "call") {
      if (this.items.length >= MAX_CALL_LINES) return;
      this.items.push({ n: count(trace.n), tool: TOOL_NAME.test(trace.tool) ? trace.tool : "other", result: "pending", in: count(trace.inputTokens), out: count(trace.outputTokens), cacheWrite: count(trace.cacheWriteTokens), cacheRead: count(trace.cacheReadTokens), usd: dollars(trace.usd), ...(trace.shot ? { shot: shotLine(trace.shot) } : {}) });
      return;
    }
    if (trace.type === "result") {
      const line = this.items.find((item) => item.n === trace.n);
      if (line && line.result === "pending") {
        line.result = CODES.has(trace.code) ? trace.code : "ok";
        if (line.result === "blocked") line.why = trace.why && WHY_NAME.test(trace.why) ? trace.why : "other";
      }
    }
  }
  lines(): CallLine[] { return this.items.map((item) => ({ ...item, ...(item.shot ? { shot: { ...item.shot } } : {}) })); }
}

/** 호출 줄 묶음의 짧은 셈 — 운영 로그 한 줄(run end)에 붙인다. 도구 이름 · 결과 이름과 숫자뿐 */
export function callTally(lines: readonly CallLine[]): string {
  const by = new Map<string, number>();
  for (const line of lines) { const key = line.result === "ok" || line.result === "pending" ? line.tool : `${line.tool}:${line.result}`; by.set(key, (by.get(key) ?? 0) + 1); }
  return `calls=${lines.length}${by.size ? ` ${[...by].map(([key, n]) => `${key}=${n}`).join(",")}` : ""}`;
}
