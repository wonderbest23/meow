import type { RunState } from "../run/types";

/*
 * 맡긴 일 지킴이 — 대화 화면이 '아직 끝나지 않은 일'마다 하나씩 돌린다(손님 기기). 실시간 통로(lib/agent/remote/live.ts)나 작업 서버의 알림이 없어도
 * 진행 한 줄과 끝난 결과가 대화에 오게 하는 두 번째 길이다(2026-12-06 운영: 일은 64초에 끝났는데 결과가 대화에 오지 않았다).
 *   규칙  끝난 일은 알림 없이도 RUN_WATCH.everyMs + 조회 한 번 안에 알려진다(onEnd 는 한 번만).
 *         잠깐의 실패(연결 끊김 · 5xx · 403 · 429)로는 포기하지 않는다 — 다시 묻되, 이어서 못 읽으면 간격을 두 배씩 늘린다(RUN_WATCH.slowestMs 까지).
 *         없는 작업(404)이 RUN_WATCH.goneAfter 번 이어지면 그때만 그만둔다(onGone).
 *         화면이 가려져 있는 동안은 묻지 않고, 다시 보이면 곧바로 한 번 묻는다(브라우저가 가려진 탭의 시계를 늦춘다).
 * 묻는 곳은 오늘창업 서버의 GET /api/agent/runs/:id 하나(그 손님의 작업일 때만 답한다). 작업 서버 열쇠 · 주소는 손님 기기에 오지 않는다.
 * 규칙 시험: scripts/run-watch.test.ts
 */
export const RUN_WATCH = {
  /** 묻는 간격 */
  everyMs: 4_000,
  /** 못 읽은 조회가 이어지면 간격을 두 배씩 늘린다 — 여기까지(읽히면 처음 간격으로 돌아온다). 문이 닫힌 계정의 옛 카드가 4초마다 묻지 않게 */
  slowestMs: 60_000,
  /** 없는 작업(404)이 이만큼 이어지면 그만둔다 */
  goneAfter: 3,
} as const;

/** steps: 걸음 기록(쉬운 말 한 줄씩) — 대화 안 생각하는 중 덩어리가 한 줄씩 쌓는다(lib/talk/thinking.ts workThinking) */
export type WatchedRun = Pick<RunState, "status" | "result" | "ended"> & { activity?: { label?: string } | null; steps?: RunState["steps"] };
/** 한 번 물은 답 — state: 지금 상태 · gone: 없는 작업(남의 것 · 지워짐) · retry: 이번에는 못 읽음 */
export type RunRead = { kind: "state"; run: WatchedRun } | { kind: "gone" } | { kind: "retry" };
export type RunWatchClock = { after(fn: () => void, ms: number): () => void };
export type RunWatchDoc = { visibilityState: string; addEventListener(type: "visibilitychange", fn: () => void): void; removeEventListener(type: "visibilitychange", fn: () => void): void };

const ENDED = new Set(["done", "failed", "stopped"]);
export const runEnded = (status: string | undefined) => ENDED.has(String(status));

/** 일 카드에 적어 둘 끝난 결과 — 실시간 통로로 알았든 지킴이로 알았든 같은 모양(대화 기록 · 결과 차례가 실패했을 때의 한 줄) */
export function workOutcome(run: WatchedRun): { status: "done" | "stopped" | "failed"; line: string; label?: string; value?: string } {
  const status = run.status === "done" ? "done" : run.status === "stopped" ? "stopped" : "failed";
  const full = (status === "done" ? run.result?.summary : run.ended) || (status === "done" ? "끝났어요" : "멈췄어요");
  // 대화 저장 거르기(lib/talk/storage.ts cleanOutcome)와 같은 길이로 — 긴 요약 때문에 결과가 사라지지 않게(scripts/rule-finished-job-stays.test.ts)
  const cap = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
  return { status, line: cap(full, 300), ...(run.result?.label ? { label: cap(run.result.label, 40) } : {}), ...(run.result?.value ? { value: cap(run.result.value, 120) } : {}) };
}

/** GET /api/agent/runs/:id 한 번 — 던지지 않는다 */
export async function readRunOnce(runId: string, request: typeof fetch = fetch): Promise<RunRead> {
  try {
    const res = await request(`/api/agent/runs/${encodeURIComponent(runId)}`, { cache: "no-store" });
    if (res.status === 404) return { kind: "gone" };
    if (!res.ok) return { kind: "retry" };
    const body = await res.json().catch(() => null) as { run?: WatchedRun } | null;
    return body?.run && typeof body.run.status === "string" ? { kind: "state", run: body.run } : { kind: "retry" };
  } catch { return { kind: "retry" }; }
}

export function watchRun(opts: {
  read(): Promise<RunRead>; clock: RunWatchClock; doc: RunWatchDoc;
  /** 도는 중의 상태 한 줄(없으면 null — 사람 차례 · 아직 모름) */
  onLine?(text: string | null): void;
  /** 읽은 상태 그대로(걸음 · 상태) — 도는 동안 읽을 때마다(끝난 상태는 onEnd 가 같은 모양으로 받는다) */
  onState?(run: WatchedRun): void;
  onEnd(run: WatchedRun): void; onGone?(): void;
}): { stop(): void } {
  let stopped = false, asking = false, missing = 0, failed = 0, timer: (() => void) | null = null;
  const finish = () => { stopped = true; timer?.(); timer = null; opts.doc.removeEventListener("visibilitychange", wake); opts.onLine?.(null); };
  const next = () => { if (stopped) return; timer?.(); timer = opts.clock.after(() => { timer = null; void ask(); }, Math.min(RUN_WATCH.everyMs * 2 ** Math.min(failed, 10), RUN_WATCH.slowestMs)); };
  async function ask() {
    if (stopped || asking) return;
    if (opts.doc.visibilityState !== "visible") { next(); return; }
    asking = true;
    const got = await opts.read().catch((): RunRead => ({ kind: "retry" }));
    asking = false;
    if (stopped) return;
    failed = got.kind === "state" ? 0 : failed + 1;
    if (got.kind === "gone") { if (++missing >= RUN_WATCH.goneAfter) { finish(); opts.onGone?.(); return; } }
    else if (got.kind === "state") {
      missing = 0;
      if (runEnded(got.run.status)) { finish(); opts.onEnd(got.run); return; }
      opts.onState?.(got.run);
      opts.onLine?.(got.run.status === "running" ? got.run.activity?.label || null : null);
    }
    next();
  }
  function wake() { if (!stopped && opts.doc.visibilityState === "visible") { timer?.(); timer = null; void ask(); } }
  opts.doc.addEventListener("visibilitychange", wake);
  next();
  return { stop: () => { if (!stopped) finish(); } };
}
