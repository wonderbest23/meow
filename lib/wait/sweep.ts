import { checkOf } from "../rules/wait-wake";
import { waitEnabled, type WaitLimits } from "./config";
import { deliverStep, type DeliverDeps } from "./deliver";
import { stepWait, type CheckResult, type Wait, type WaitStep } from "./machine";
import type { WaitStore } from "./store";

export { wakeAutonomy } from "./deliver";

/*
 * 5분 실행의 한 걸음(lib/plan-builder/section-service.ts sweepLeadNotifications → lib/wait/server.ts sweepTalkWaits) — 때가 된 기다림을 하나씩 집어 한 번 들여다본다.
 * 순수 모듈: 저장 · 화면 읽기 · 계정 · 맡긴 일 · 대화 기록 · 기기 알림은 밖에서 받는다(시험은 메모리 저장 · 가짜 확인).
 *   문          TALK_WAIT_ENABLED 가 "1" 이 아니면 { off: true } — 저장소 · 시계 · 화면 읽기를 하나도 부르지 않는다
 *   한 번만      store.claim(읽은 판 그대로일 때만 집음) — 두 실행기가 같은 기다림을 집어도 하나만. 저장도 집은 판 그대로일 때만(손님이 그사이 그만두면 버린다)
 *   들여다보기   tick(기한 · 확인 횟수 · 시각) 먼저, 끝나지 않았고 되풀이해 보는 확인이면 화면을 한 번 읽는다(AI 없음 · 확인 횟수 +1)
 *   소식        갈래가 생기면 알림 한 줄 · 대화 한 줄 · (표의 mail 이면) 메일 · 기기 알림, 조건 맞음 + continue 면 맡긴 일 길로 한 번(lib/wait/deliver.ts)
 *   상한        한 번 실행에 perSweep 건 · 확인 횟수 상한 · 막히면 천천히(간격 × 늦춤 배수) — 숫자는 lib/wait/config.ts
 */
type Env = Record<string, string | undefined>;
export type SweepWaitDeps = DeliverDeps & {
  env: Env;
  store: WaitStore;
  now: () => Date;
  limits: WaitLimits;
  /** 화면 확인(lib/wait/probes.ts pageProbe) — 없으면 화면 기다림은 다음 차례로 미룬다 */
  probe?(wait: Wait): Promise<CheckResult>;
};
export type WaitSweepResult = { off: true } | { off: false; looked: number; checked: number; woke: number; ended: number; noticed: number; started: number; lost: number; failed: number };

const MIN = 60_000;

export async function sweepWaits(deps: SweepWaitDeps): Promise<WaitSweepResult> {
  if (!waitEnabled(deps.env)) return { off: true };
  const limits = deps.limits;
  const out = { off: false as const, looked: 0, checked: 0, woke: 0, ended: 0, noticed: 0, started: 0, lost: 0, failed: 0 };
  for (const seen of await deps.store.due(deps.now(), limits.perSweep)) {
    out.looked += 1;
    try {
      const claimed = await deps.store.claim(seen, deps.now(), limits.leaseMin * MIN);
      if (!claimed) { out.lost += 1; continue; }
      let step: WaitStep = stepWait(claimed, { type: "tick" }, deps.now(), limits);
      if (!step.outcome && checkOf(claimed.kind).polls && deps.probe) {
        const result = await deps.probe(claimed).catch((): CheckResult => ({ state: "blocked", reason: "network" }));
        out.checked += 1;
        step = stepWait(claimed, { type: "check", result }, deps.now(), limits);
      }
      let next = step.wait;
      // 아무 일도 없었는데 여전히 때가 됐으면(화면 확인 함수가 없음 등) 간격만큼 미룬다 — 같은 줄을 5분마다 헛되이 집지 않게
      const now = deps.now();
      if (!step.outcome && next.nextCheckAt && Date.parse(next.nextCheckAt) <= now.getTime()) {
        const every = next.check.how === "page" ? next.check.everyMin : limits.everyMin;
        next = { ...next, nextCheckAt: new Date(Math.min(now.getTime() + every * MIN, Date.parse(next.deadline))).toISOString(), updatedAt: now.toISOString() };
      }
      const saved = await deps.store.save(claimed, next);
      if (!saved) { out.lost += 1; continue; }
      if (!step.outcome) continue;
      if (step.outcome === "met") out.woke += 1;
      if (saved.endedAt) out.ended += 1;
      const delivered = await deliverStep(deps, { ...step, wait: saved });
      if (delivered.noticed) out.noticed += 1;
      if (delivered.started) out.started += 1;
    } catch (error) {
      out.failed += 1;
      deps.log?.(`[wait] sweep failed ${error instanceof Error ? error.message.slice(0, 80) : "unknown"}`);
    }
  }
  return out;
}
