import table from "./wait-wake.json";

/*
 * 기다렸다 깨어나 잇기 — 한 표(lib/rules/wait-wake.json) 읽기. 순수 모듈(시험 · 워커 · 화면 어디서나).
 * 기다림 한 건 = 무엇을 기다리나(kind) + 어떻게 확인하나(check) + 언제까지(deadline · 확인 횟수 상한) + 깨어나면 무엇을 잇나(resume).
 * 기계(lib/wait/machine.ts)는 결과 갈래마다 이 표의 칸(cell = 확인 길 × 결과 갈래)을 읽어 상태 · 알림 글을 정한다 — 칸 밖의 사례 규칙은 없다.
 * 길 바꾸기는 switches 의 줄뿐 · 막힌 까닭의 말과 카드는 blockReasons 한 곳 · 메일 읽는 도구는 mailReaders 한 곳.
 * 규칙 시험: scripts/wait-wake-table.test.ts(모든 칸) · wait-wake-limits(상한 · 승인 길) · wait-wake-off(문 꺼짐 = 지금 그대로) ·
 *           wait-wake-session(로그인 화면) · wait-wake-mail(연결된 메일) · wait-wake-screen(화면 · 청소)
 */
export type WaitKind = "condition" | "time" | "reply";
export type WaitCheckHow = "page" | "session" | "clock" | "inbox" | "mail";
export type WaitOutcome = "met" | "expired" | "cancelled" | "blocked" | "recovered" | "capped";
export type WaitStatus = "watching" | "blocked" | "woke" | "expired" | "capped" | "cancelled";
export type ResumeDo = "notify" | "continue";
export type BlockReason = "site_blocked" | "login" | "http" | "unreadable" | "network" | "channel";

export type WaitCheckSpec = { id: WaitCheckHow; label: string; polls: boolean; canBlock: boolean; live: boolean; liveNote?: string };
export type WaitKindSpec = { id: WaitKind; label: string; what: string; checks: WaitCheckHow[]; resume: ResumeDo[] };
export type WaitSwitch = { from: WaitCheckHow; to: WaitCheckHow; on: BlockReason; why: string };
export type WaitOutcomeSpec = { id: WaitOutcome; label: string; ends: boolean; to: WaitStatus; resumes: boolean; needs?: "polls" | "canBlock" };
export type WaitNoticeText = { title: string; line: string; mail: boolean };
export type WaitCell = { check: WaitCheckHow; outcome: WaitOutcome; applies: boolean; live?: boolean; why?: string; notice?: WaitNoticeText | null };
export type WaitBlockSpec = { line: string; card: "connect" | null };
/** 메일 읽는 도구 한 줄 — 연결 목록의 서버 하나에서 스레드의 메시지 목록을 주는 읽기 도구(lib/wait/mail-probe.ts) */
export type MailReader = { provider: string; tool: string; thread: string; list: string; from: string; at: string; mine?: string; source: string; checkedAt: string };
export type WaitExample = { case: string; evidence: string; draft: Record<string, unknown> };
type Table = {
  _: string;
  parts: Record<"kind" | "check" | "deadline" | "resume", string>;
  checks: WaitCheckSpec[];
  kinds: WaitKindSpec[];
  switches: WaitSwitch[];
  outcomes: WaitOutcomeSpec[];
  blockReasons: Record<BlockReason, WaitBlockSpec>;
  statuses: Record<WaitStatus, string>;
  resumeLines: { started: string; notStarted: string; present: string };
  cells: WaitCell[];
  mailReaders: MailReader[];
  examples: WaitExample[];
};

export const WAIT_TABLE = table as unknown as Table;
export const WAIT_KINDS: readonly WaitKind[] = WAIT_TABLE.kinds.map((kind) => kind.id);
export const WAIT_CHECKS: readonly WaitCheckHow[] = WAIT_TABLE.checks.map((check) => check.id);
export const WAIT_OUTCOMES: readonly WaitOutcome[] = WAIT_TABLE.outcomes.map((outcome) => outcome.id);
export const BLOCK_REASONS = Object.keys(WAIT_TABLE.blockReasons) as BlockReason[];
/** 아직 끝나지 않은 상태 — 5분 실행이 들여다보고, 손님당 동시 수에 센다 */
export const OPEN_WAIT_STATUSES: readonly WaitStatus[] = ["watching", "blocked"];

export const kindSpec = (kind: WaitKind): WaitKindSpec => WAIT_TABLE.kinds.find((item) => item.id === kind)!;
export const checkSpec = (how: WaitCheckHow): WaitCheckSpec => WAIT_TABLE.checks.find((item) => item.id === how)!;
export const outcomeSpec = (outcome: WaitOutcome): WaitOutcomeSpec => WAIT_TABLE.outcomes.find((item) => item.id === outcome)!;
export const isBlockReason = (value: unknown): value is BlockReason => typeof value === "string" && Object.hasOwn(WAIT_TABLE.blockReasons, value);
/** 막힌 까닭의 손님 말 한 줄 · 카드 — 모르는 까닭이면 null */
export const blockSpec = (reason: BlockReason | null | undefined): WaitBlockSpec | null => (reason && isBlockReason(reason) ? WAIT_TABLE.blockReasons[reason] : null);

/** 그 칸 — 표에 없으면 던진다(표가 칸을 빠뜨리면 시험이 먼저 잡는다) */
export function waitCell(how: WaitCheckHow, outcome: WaitOutcome): WaitCell {
  const cell = WAIT_TABLE.cells.find((item) => item.check === how && item.outcome === outcome);
  if (!cell) throw new Error(`wait table has no cell ${how} × ${outcome}`);
  return cell;
}

/** 칸이 생길 수 있나 — 확인 길의 성질(되풀이해 보나 · 막힐 수 있나)에서 나온다. 표의 applies 와 같아야 한다 */
export function derivedApplies(how: WaitCheckHow, outcome: WaitOutcome): boolean {
  const needs = outcomeSpec(outcome).needs;
  if (!needs) return true;
  return checkSpec(how)[needs];
}

/** 길 바꾸기 — 표의 switches 에 (지금 길, 까닭) 줄이 있으면 새 길, 없으면 null */
export function switchFor(from: WaitCheckHow, on: BlockReason | null | undefined): WaitCheckHow | null {
  return WAIT_TABLE.switches.find((item) => item.from === from && item.on === on)?.to ?? null;
}

/** 표 글의 자리({name} · {got} · {of} · {checks} · {why})를 채운다. 모르는 자리는 그대로 두지 않고 지운다 */
export function fillWaitLine(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => (key in values ? String(values[key]) : "")).replace(/\s+/g, " ").trim();
}
