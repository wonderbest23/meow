import { checkOf, fillWaitLine, outcomeSpec, waitCell, type WaitKind, type WaitOutcome, type WaitStatus } from "../rules/wait-wake";
import type { WaitLimits } from "./config";

/*
 * 기다림 한 건의 상태 기계 — 순수 함수 하나(stepWait). 사건 하나를 받아 다음 상태 · 결과 갈래 · 알림 글 · 이어 갈 것을 돌려준다.
 * 갈래마다 상태(to) · 끝남(ends) · 이어 가기(resumes)는 표의 결과 갈래에서, 알림 글은 표의 칸(kind × outcome)에서 읽는다 — 사례 규칙은 없다.
 *   사건      tick(5분 실행이 들름 — 기한 · 확인 횟수 · 시각) · check(화면을 읽은 결과 — 되풀이해 보는 확인만) · signal(답이 들어옴 — inbox 만)
 *             channel(답을 받는 길이 막힘 / 다시 열림 — inbox 만) · cancel(손님이 그만둠)
 *   표에 없는 칸은 생기지 않는다 — 그 확인 방법이 받지 않는 사건은 거절(refused)하고 아무것도 바꾸지 않는다
 *   끝난 기다림(woke · expired · capped · cancelled)은 어떤 사건에도 바뀌지 않는다
 * 시각은 밖에서 받는다(now) — 시험이 시계를 돌린다. 저장 · 알림 보내기 · 일 시작은 하지 않는다(lib/wait/sweep.ts · service.ts).
 */
export type PageTest = { type: "appears" | "disappears"; text: string } | { type: "below" | "above"; value: number; near?: string };
export type WaitCheck =
  | { how: "page"; url: string; test: PageTest; everyMin: number }
  | { how: "clock"; at: string }
  | { how: "inbox"; need: number; of: number; from: string[] };
export type WaitResume = { do: "notify" } | { do: "continue"; goal: string; startUrl?: string };
export type BlockReason = "site_blocked" | "login" | "http" | "unreadable" | "network" | "channel";
export type CheckResult = { state: "met" } | { state: "not_yet" } | { state: "blocked"; reason: BlockReason };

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
  /** 5분 실행이 다음에 들를 때 — 화면 확인은 다음 확인 시각, 시계는 그 시각, 답은 기한 */
  nextCheckAt: string | null;
  checks: number;
  maxChecks: number;
  blockedReason: BlockReason | null;
  /** 들어온 답 — 누구에게서(이름만) · 언제. 내용은 남기지 않는다 */
  got: { from: string | null; at: string }[];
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
  | { type: "check"; result: CheckResult }
  | { type: "signal"; from?: string | null }
  | { type: "channel"; ok: boolean }
  | { type: "cancel" };
export type WaitNotice = { outcome: WaitOutcome; title: string; line: string; mail: boolean; /** 같은 갈래 알림을 한 번만 — 그때까지 한 확인 수 */ atCheck: number };
export type WaitStep = { wait: Wait; outcome: WaitOutcome | null; notice: WaitNotice | null; resume: WaitResume | null; refused?: "ended" | "not_for_this_check" };

const ENDED: readonly WaitStatus[] = ["woke", "expired", "capped", "cancelled"];
export const waitEnded = (wait: Pick<Wait, "status">) => ENDED.includes(wait.status);
const MIN = 60_000;

/** 표 글의 자리에 넣을 값 — 이름 · 받은 답 수 · 몇 곳 · 확인 수 */
export function waitVars(wait: Wait): Record<string, string | number> {
  return { name: wait.name, got: wait.got.length, of: wait.check.how === "inbox" ? wait.check.of : 0, checks: wait.checks };
}

/** 다음 확인 시각 — 화면 확인은 간격대로(막혔으면 늦춤 배수), 기한을 넘기지 않는다(기한에 한 번 더 들러 끝낸다) */
function nextPageCheck(wait: Wait, now: Date, limits: WaitLimits, blocked: boolean): string {
  const every = wait.check.how === "page" ? wait.check.everyMin : limits.everyMin;
  const at = now.getTime() + every * (blocked ? limits.blockedSlowdown : 1) * MIN;
  return new Date(Math.min(at, Date.parse(wait.deadline))).toISOString();
}

function land(wait: Wait, outcome: WaitOutcome, now: Date, patch: Partial<Wait> = {}): WaitStep {
  const spec = outcomeSpec(outcome);
  const cell = waitCell(wait.kind, outcome);
  if (!cell.applies) throw new Error(`wait cell ${wait.kind} × ${outcome} does not apply`);
  const at = now.toISOString();
  const next: Wait = { ...wait, ...patch, status: spec.to, updatedAt: at, ...(spec.ends ? { endedAt: at, nextCheckAt: null } : {}) };
  const notice = cell.notice ? { outcome, title: cell.notice.title, line: fillWaitLine(cell.notice.line, waitVars(next)), mail: cell.notice.mail, atCheck: next.checks } : null;
  const resume = spec.resumes && next.resume.do === "continue" ? next.resume : null;
  return { wait: next, outcome, notice, resume };
}
const quiet = (wait: Wait, patch: Partial<Wait> = {}, now?: Date): WaitStep => ({ wait: Object.keys(patch).length ? { ...wait, ...patch, ...(now ? { updatedAt: now.toISOString() } : {}) } : wait, outcome: null, notice: null, resume: null });
const refuse = (wait: Wait, why: WaitStep["refused"]): WaitStep => ({ wait, outcome: null, notice: null, resume: null, refused: why });

export function stepWait(wait: Wait, event: WaitEvent, now: Date, limits: WaitLimits): WaitStep {
  if (waitEnded(wait)) return refuse(wait, "ended");
  const check = checkOf(wait.kind);
  if (event.type === "cancel") return land(wait, "cancelled", now);

  if (event.type === "tick") {
    // 기한이 먼저 — 시각 · 답 · 화면 모두 기한이 지나면 끝
    if (now.getTime() >= Date.parse(wait.deadline)) return land(wait, "expired", now);
    if (check.polls && wait.checks >= wait.maxChecks) return land(wait, "capped", now);
    if (wait.check.how === "clock" && now.getTime() >= Date.parse(wait.check.at)) return land(wait, "met", now);
    return quiet(wait);
  }

  if (event.type === "check") {
    if (!check.polls) return refuse(wait, "not_for_this_check");
    const checks = wait.checks + 1;
    const result = event.result;
    if (result.state === "met") return land(wait, "met", now, { checks, blockedReason: null });
    const blocked = result.state === "blocked";
    const patch: Partial<Wait> = { checks, blockedReason: blocked ? result.reason : null };
    const counted: Wait = { ...wait, ...patch };
    // 확인 횟수를 다 썼으면 끝(막힘 · 풀림 알림보다 끝이 먼저)
    if (checks >= wait.maxChecks) return land(wait, "capped", now, patch);
    const nextCheckAt = nextPageCheck(counted, now, limits, blocked);
    if (blocked) return wait.status === "blocked" ? quiet(wait, { ...patch, nextCheckAt }, now) : land(wait, "blocked", now, { ...patch, nextCheckAt });
    return wait.status === "blocked" ? land(wait, "recovered", now, { ...patch, nextCheckAt }) : quiet(wait, { ...patch, nextCheckAt }, now);
  }

  if (wait.check.how !== "inbox") return refuse(wait, "not_for_this_check");
  const inbox = wait.check;

  if (event.type === "channel") {
    if (!check.canBlock) return refuse(wait, "not_for_this_check");
    if (!event.ok) return wait.status === "blocked" ? quiet(wait) : land(wait, "blocked", now, { blockedReason: "channel" });
    return wait.status === "blocked" ? land(wait, "recovered", now, { blockedReason: null }) : quiet(wait);
  }

  // signal — 같은 곳의 답은 한 번만 센다(이름이 없으면 따로 센다)
  const from = typeof event.from === "string" && event.from.trim() ? event.from.trim().slice(0, 30) : null;
  if (from && wait.got.some((item) => item.from === from)) return quiet(wait);
  const got = [...wait.got, { from, at: now.toISOString() }].slice(0, inbox.of);
  if (got.length >= inbox.need) return land(wait, "met", now, { got, blockedReason: null });
  // 답이 들어왔다 = 받는 길이 열려 있다
  return wait.status === "blocked" ? land(wait, "recovered", now, { got, blockedReason: null }) : quiet(wait, { got }, now);
}
