import { blockSpec, checkSpec, fillWaitLine, kindSpec, outcomeSpec, switchFor, waitCell, type BlockReason, type WaitCheckHow, type WaitKind, type WaitOutcome, type WaitStatus } from "../rules/wait-wake";
import type { WaitLimits } from "./config";

export type { BlockReason } from "../rules/wait-wake";

/*
 * 기다림 한 건의 상태 기계 — 순수 함수 하나(stepWait). 사건 하나를 받아 다음 상태 · 결과 갈래 · 알림 글 · 이어 갈 것을 돌려준다.
 * 갈래마다 상태(to) · 끝남(ends) · 이어 가기(resumes)는 표의 결과 갈래에서, 알림 글은 표의 칸(확인 길 × 결과 갈래)에서, 막힌 까닭의 말은 blockReasons 에서 읽는다 — 사례 규칙은 없다.
 *   사건      tick(5분 실행이 들름 — 기한 · 확인 횟수 · 시각) · check(되풀이해 보는 길의 확인 결과 — 화면 판정 · 메일의 새 답 · 바빠서 못 봄)
 *             signal(손님이 대화로 알려 준 답 — 답 기다림만) · cancel(손님이 그만둠)
 *   길 바꾸기 check 의 via · on — 표의 switches 에 (지금 길, 까닭) 줄이 있을 때만(공개 화면이 로그인 화면 → 맡겨 둔 로그인). 그 확인이 새 길의 첫 확인이다(한 번으로 센다)
 *   표에 없는 칸은 생기지 않는다 — 그 확인 길이 받지 않는 사건은 거절(refused)하고 아무것도 바꾸지 않는다
 *   끝난 기다림(woke · expired · capped · cancelled)은 어떤 사건에도 바뀌지 않는다
 * 시각은 밖에서 받는다(now) — 시험이 시계를 돌린다. 저장 · 알림 보내기 · 일 시작은 하지 않는다(lib/wait/sweep.ts · service.ts).
 */
/** 화면 조건 네 가지 — lib/agent/run/page-test.ts 한 곳(작업 서버의 지켜보기와 같은 모양) */
export type { PageTest } from "../agent/run/page-test";
import type { PageTest } from "../agent/run/page-test";
export type WaitCheck =
  /** 공개 화면(이 서버가 읽음) · 로그인 화면(맡겨 둔 로그인으로 작업 서버가 읽음) — 같은 모양, 길만 다르다 */
  | { how: "page" | "session"; url: string; test: PageTest; everyMin: number }
  | { how: "clock"; at: string }
  | { how: "inbox"; need: number; of: number; from: string[] }
  /** 연결된 메일 — 어느 연결(번호) · 어느 스레드(번호). 본문 · 제목은 없다 */
  | { how: "mail"; need: number; of: number; from: string[]; connection: string; thread: string };
export type WaitResume = { do: "notify" } | { do: "continue"; goal: string; startUrl?: string };
export type Answer = { from: string | null; at: string };
export type CheckResult =
  | { state: "met" } | { state: "not_yet" } | { state: "blocked"; reason: BlockReason }
  /** 메일 길 — 이번에 본 새 답(누구에게서 · 언제만) */
  | { state: "answers"; answers: Answer[] }
  /** 확인하지 못함(작업 서버가 바쁨) — 확인으로 세지 않고 다음 차례에 */
  | { state: "later" };

export type Wait = {
  id: string;
  ownerHash: string;
  /** 결과를 남길 대화(사업) — 없으면 새 대화 */
  planId: string | null;
  name: string;
  kind: WaitKind;
  check: WaitCheck;
  resume: WaitResume;
  status: WaitStatus;
  deadline: string;
  /** 5분 실행이 다음에 들를 때 — 되풀이 확인은 다음 확인 시각, 시계는 그 시각, 손님 말은 기한 */
  nextCheckAt: string | null;
  checks: number;
  maxChecks: number;
  blockedReason: BlockReason | null;
  /** 들어온 답 — 누구에게서(이름만) · 언제. 내용은 남기지 않는다 */
  got: Answer[];
  /** 알림 받을 계정을 다시 찾는 봉인(lib/notify-work/handle.ts) */
  route: string | null;
  /** 깨어나 시작한 맡긴 일 번호 */
  agentRunId: string | null;
  version: number;
  claimedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  endedAt: string | null;
};
export type WaitEvent =
  | { type: "tick" }
  | { type: "check"; result: CheckResult; via?: WaitCheckHow; on?: BlockReason }
  | { type: "signal"; from?: string | null }
  | { type: "cancel" };
export type WaitNotice = { outcome: WaitOutcome; title: string; line: string; mail: boolean; /** 같은 갈래 알림을 한 번만 — 그때까지 한 확인 수 */ atCheck: number };
export type WaitStep = { wait: Wait; outcome: WaitOutcome | null; notice: WaitNotice | null; resume: WaitResume | null; refused?: "ended" | "not_for_this_check" };

const ENDED: readonly WaitStatus[] = ["woke", "expired", "capped", "cancelled"];
export const waitEnded = (wait: Pick<Wait, "status">) => ENDED.includes(wait.status);
const MIN = 60_000;

/** 표 글의 자리에 넣을 값 — 이름 · 받은 답 수 · 몇 곳 · 확인 수 · 막힌 까닭(blockReasons 의 말) */
export function waitVars(wait: Wait): Record<string, string | number> {
  return { name: wait.name, got: wait.got.length, of: "of" in wait.check ? wait.check.of : 0, checks: wait.checks, why: blockSpec(wait.blockedReason)?.line ?? "" };
}
/** 되풀이 확인 간격(분) — 화면 길은 그 기다림의 간격, 메일은 설정의 바닥 */
export const waitEveryMin = (wait: Pick<Wait, "check">, limits: Pick<WaitLimits, "everyMin">) => ("everyMin" in wait.check ? wait.check.everyMin : limits.everyMin);

/** 다음 확인 시각 — 간격대로(막혔으면 늦춤 배수), 기한을 넘기지 않는다(기한에 한 번 더 들러 끝낸다) */
function nextCheck(wait: Wait, now: Date, limits: WaitLimits, blocked: boolean): string {
  const at = now.getTime() + waitEveryMin(wait, limits) * (blocked ? limits.blockedSlowdown : 1) * MIN;
  return new Date(Math.min(at, Date.parse(wait.deadline))).toISOString();
}

function land(wait: Wait, outcome: WaitOutcome, now: Date, patch: Partial<Wait> = {}): WaitStep {
  const spec = outcomeSpec(outcome);
  const at = now.toISOString();
  const next: Wait = { ...wait, ...patch, status: spec.to, updatedAt: at, ...(spec.ends ? { endedAt: at, nextCheckAt: null } : {}) };
  const cell = waitCell(next.check.how, outcome);
  if (!cell.applies) throw new Error(`wait cell ${next.check.how} × ${outcome} does not apply`);
  const notice = cell.notice ? { outcome, title: cell.notice.title, line: fillWaitLine(cell.notice.line, waitVars(next)), mail: cell.notice.mail, atCheck: next.checks } : null;
  const resume = spec.resumes && next.resume.do === "continue" ? next.resume : null;
  return { wait: next, outcome, notice, resume };
}
const quiet = (wait: Wait, patch: Partial<Wait> = {}, now?: Date): WaitStep => ({ wait: Object.keys(patch).length ? { ...wait, ...patch, ...(now ? { updatedAt: now.toISOString() } : {}) } : wait, outcome: null, notice: null, resume: null });
const refuse = (wait: Wait, why: WaitStep["refused"]): WaitStep => ({ wait, outcome: null, notice: null, resume: null, refused: why });

/** 답을 더한다 — 같은 곳(이름)은 한 번만(이름이 없으면 따로 센다) · 몇 곳까지만 */
function addAnswers(got: readonly Answer[], answers: readonly Answer[], of: number): Answer[] {
  const out = [...got];
  for (const answer of answers) {
    const from = typeof answer.from === "string" && answer.from.trim() ? answer.from.trim().slice(0, 30) : null;
    if (from && out.some((item) => item.from === from)) continue;
    out.push({ from, at: answer.at });
  }
  return out.slice(0, of);
}

export function stepWait(wait: Wait, event: WaitEvent, now: Date, limits: WaitLimits): WaitStep {
  if (waitEnded(wait)) return refuse(wait, "ended");
  if (event.type === "cancel") return land(wait, "cancelled", now);

  if (event.type === "tick") {
    // 기한이 먼저 — 시각 · 답 · 화면 모두 기한이 지나면 끝
    if (now.getTime() >= Date.parse(wait.deadline)) return land(wait, "expired", now);
    if (checkSpec(wait.check.how).polls && wait.checks >= wait.maxChecks) return land(wait, "capped", now);
    if (wait.check.how === "clock" && now.getTime() >= Date.parse(wait.check.at)) return land(wait, "met", now);
    return quiet(wait);
  }

  if (event.type === "check") {
    // 길 바꾸기 — 표의 switches 줄이 있을 때만, 같은 종류 안에서(같은 모양의 길끼리)
    let base = wait;
    if (event.via && event.via !== wait.check.how) {
      if (switchFor(wait.check.how, event.on) !== event.via || !kindSpec(wait.kind).checks.includes(event.via) || !("url" in wait.check)) return refuse(wait, "not_for_this_check");
      base = { ...wait, check: { ...wait.check, how: event.via } as WaitCheck };
    }
    const how = base.check.how;
    if (!checkSpec(how).polls) return refuse(wait, "not_for_this_check");
    const result = event.result;
    // 메일 길은 답으로만 깨어나고, 화면 길은 판정으로만 — 서로의 결과를 받지 않는다
    if (how === "mail" ? result.state === "met" : result.state === "answers") return refuse(wait, "not_for_this_check");
    if (result.state === "later") return quiet(wait);
    const checks = base.checks + 1;
    const switched: Partial<Wait> = base !== wait ? { check: base.check } : {};
    if (result.state === "met") return land(base, "met", now, { ...switched, checks, blockedReason: null });
    let got = base.got;
    if (result.state === "answers" && base.check.how === "mail") {
      got = addAnswers(base.got, result.answers, base.check.of);
      if (got.length >= base.check.need) return land(base, "met", now, { checks, got, blockedReason: null });
    }
    const blocked = result.state === "blocked";
    const patch: Partial<Wait> = { ...switched, checks, ...(got !== base.got ? { got } : {}), blockedReason: blocked ? result.reason : null };
    // 확인 횟수를 다 썼으면 끝(막힘 · 풀림 알림보다 끝이 먼저)
    if (checks >= base.maxChecks) return land(base, "capped", now, patch);
    const nextCheckAt = nextCheck({ ...base, ...patch }, now, limits, blocked);
    if (blocked) return base.status === "blocked" ? quiet(base, { ...patch, nextCheckAt }, now) : land(base, "blocked", now, { ...patch, nextCheckAt });
    return base.status === "blocked" ? land(base, "recovered", now, { ...patch, nextCheckAt }) : quiet(base, { ...patch, nextCheckAt }, now);
  }

  // signal — 손님이 대화로 알려 준 답(답 기다림만 — 손님 말 길 · 메일 길 모두). 같은 곳의 답은 한 번만 센다
  if (wait.check.how !== "inbox" && wait.check.how !== "mail") return refuse(wait, "not_for_this_check");
  const reply = wait.check;
  const got = addAnswers(wait.got, [{ from: typeof event.from === "string" ? event.from : null, at: now.toISOString() }], reply.of);
  if (got.length === wait.got.length) return quiet(wait);
  if (got.length >= reply.need) return land(wait, "met", now, { got, blockedReason: null });
  return quiet(wait, { got }, now);
}
