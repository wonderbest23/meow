import table from "./wait-wake.json";

/*
 * 기다렸다 깨어나 잇기 — 한 표(lib/rules/wait-wake.json) 읽기. 순수 모듈(시험 · 워커 · 화면 어디서나).
 * 기다림 한 건 = 무엇을 기다리나(kind) + 어떻게 확인하나(check) + 언제까지(deadline · 확인 횟수 상한) + 깨어나면 무엇을 잇나(resume).
 * 기계(lib/wait/machine.ts)는 결과 갈래마다 이 표의 칸(cell)을 읽어 상태 · 알림 글을 정한다 — 칸 밖의 사례 규칙은 없다.
 * 규칙 시험: scripts/wait-wake-table.test.ts(모든 칸) · scripts/wait-wake-limits.test.ts(상한 · 승인 길) · scripts/wait-wake-off.test.ts(문 꺼짐 = 지금 그대로)
 */
export type WaitKind = "condition" | "time" | "reply";
export type WaitCheckHow = "page" | "clock" | "inbox";
export type WaitOutcome = "met" | "expired" | "cancelled" | "blocked" | "recovered" | "capped";
export type WaitStatus = "watching" | "blocked" | "woke" | "expired" | "capped" | "cancelled";
export type ResumeDo = "notify" | "continue";

export type WaitCheckSpec = { id: WaitCheckHow; label: string; polls: boolean; canBlock: boolean; live: boolean; liveNote?: string };
export type WaitKindSpec = { id: WaitKind; label: string; what: string; check: WaitCheckHow; resume: ResumeDo[] };
export type WaitOutcomeSpec = { id: WaitOutcome; label: string; ends: boolean; to: WaitStatus; resumes: boolean; needs?: "polls" | "canBlock" };
export type WaitNoticeText = { title: string; line: string; mail: boolean };
export type WaitCell = { kind: WaitKind; outcome: WaitOutcome; applies: boolean; live?: boolean; why?: string; notice?: WaitNoticeText | null };
export type WaitExample = { case: string; evidence: string; draft: Record<string, unknown> };
type Table = {
  _: string;
  parts: Record<"kind" | "check" | "deadline" | "resume", string>;
  checks: WaitCheckSpec[];
  kinds: WaitKindSpec[];
  outcomes: WaitOutcomeSpec[];
  resumeLines: { started: string; notStarted: string; present: string };
  cells: WaitCell[];
  examples: WaitExample[];
};

export const WAIT_TABLE = table as unknown as Table;
export const WAIT_KINDS: readonly WaitKind[] = WAIT_TABLE.kinds.map((kind) => kind.id);
export const WAIT_OUTCOMES: readonly WaitOutcome[] = WAIT_TABLE.outcomes.map((outcome) => outcome.id);
/** 아직 끝나지 않은 상태 — 5분 실행이 들여다보고, 손님당 동시 수에 센다 */
export const OPEN_WAIT_STATUSES: readonly WaitStatus[] = ["watching", "blocked"];

export const kindSpec = (kind: WaitKind): WaitKindSpec => WAIT_TABLE.kinds.find((item) => item.id === kind)!;
export const checkSpec = (how: WaitCheckHow): WaitCheckSpec => WAIT_TABLE.checks.find((item) => item.id === how)!;
export const outcomeSpec = (outcome: WaitOutcome): WaitOutcomeSpec => WAIT_TABLE.outcomes.find((item) => item.id === outcome)!;
export const checkOf = (kind: WaitKind): WaitCheckSpec => checkSpec(kindSpec(kind).check);

/** 그 칸 — 표에 없으면 던진다(표가 칸을 빠뜨리면 시험이 먼저 잡는다) */
export function waitCell(kind: WaitKind, outcome: WaitOutcome): WaitCell {
  const cell = WAIT_TABLE.cells.find((item) => item.kind === kind && item.outcome === outcome);
  if (!cell) throw new Error(`wait table has no cell ${kind} × ${outcome}`);
  return cell;
}

/** 칸이 생길 수 있나 — 확인 방법의 성질(되풀이해 보나 · 막힐 수 있나)에서 나온다. 표의 applies 와 같아야 한다 */
export function derivedApplies(kind: WaitKind, outcome: WaitOutcome): boolean {
  const needs = outcomeSpec(outcome).needs;
  if (!needs) return true;
  return checkOf(kind)[needs];
}

/** 표 글의 자리({name} · {got} · {of} · {checks} · {why})를 채운다. 모르는 자리는 그대로 두지 않고 지운다 */
export function fillWaitLine(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => (key in values ? String(values[key]) : "")).replace(/\s+/g, " ").trim();
}
