import { checkSpec, switchFor, type BlockReason, type WaitCheckHow } from "../rules/wait-wake";
import { waitEnabled, type WaitLimits } from "./config";
import { deliverStep, type DeliverDeps } from "./deliver";
import { stepWait, waitEveryMin, type CheckResult, type Wait, type WaitEvent, type WaitStep } from "./machine";
import type { WaitStore } from "./store";

export { wakeAutonomy } from "./deliver";

/*
 * 5분 실행의 한 걸음(lib/plan-builder/section-service.ts sweepLeadNotifications → lib/wait/server.ts sweepTalkWaits) — 때가 된 기다림을 하나씩 집어 한 번 들여다본다.
 * 순수 모듈: 저장 · 화면 읽기 · 계정 · 맡긴 일 · 대화 기록 · 기기 알림은 밖에서 받는다(시험은 메모리 저장 · 가짜 확인).
 *   문          TALK_WAIT_ENABLED 가 "1" 이 아니면 { off: true } — 저장소 · 시계 · 화면 읽기를 하나도 부르지 않는다
 *   한 번만      store.claim(읽은 판 그대로일 때만 집음) — 두 실행기가 같은 기다림을 집어도 하나만. 저장도 집은 판 그대로일 때만(손님이 그사이 그만두면 버린다)
 *   들여다보기   tick(기한 · 확인 횟수 · 시각) 먼저, 끝나지 않았고 되풀이해 보는 길이면 그 길의 확인 함수로 한 번(AI 없음 · 확인 횟수 +1)
 *                공개 화면 → 이 서버 fetch · 로그인 화면 → 작업 서버(맡겨 둔 로그인) · 메일 → 연결된 메일의 읽기 도구. 함수가 없으면:
 *                공개 화면 · 메일 길은 다음 차례로 미루고, 로그인 화면 길은 막힘(login — 지금처럼 연결 카드)
 *   길 바꾸기    공개 화면 판정의 막힌 까닭이 표의 switches 줄이면(로그인 화면) 같은 확인에서 새 길 함수로 한 번 더 — 확인은 한 번으로 센다
 *   못 봄        확인 함수가 later(작업 서버가 바쁨)를 주면 세지 않고 간격만큼 미룬다
 *   소식        갈래가 생기면 알림 한 줄 · 대화 한 줄 · (표의 mail 이면) 메일 · 기기 알림, 조건 맞음 + continue 면 맡긴 일 길로 한 번(lib/wait/deliver.ts)
 *   상한        한 번 실행에 perSweep 건 · 확인 횟수 상한 · 막히면 천천히(간격 × 늦춤 배수) — 숫자는 lib/wait/config.ts
 */
type Env = Record<string, string | undefined>;
export type SweepWaitDeps = DeliverDeps & {
  env: Env;
  store: WaitStore;
  now: () => Date;
  limits: WaitLimits;
  /** 길마다 확인 함수 — 공개 화면(lib/wait/probes.ts pageProbe) · 로그인 화면(session-probe.ts) · 메일(mail-probe.ts) */
  probes?: Partial<Record<"page" | "session" | "mail", (wait: Wait) => Promise<CheckResult>>>;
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
      if (!step.outcome && checkSpec(claimed.check.how).polls) {
        const event = await look(claimed, deps.probes ?? {});
        if (event) {
          if (event.result.state !== "later") out.checked += 1;
          step = stepWait(claimed, event, deps.now(), limits);
        }
      }
      let next = step.wait;
      // 아무 일도 없었는데 여전히 때가 됐으면(화면 확인 함수가 없음 등) 간격만큼 미룬다 — 같은 줄을 5분마다 헛되이 집지 않게
      const now = deps.now();
      if (!step.outcome && next.nextCheckAt && Date.parse(next.nextCheckAt) <= now.getTime()) {
        const every = waitEveryMin(next, limits);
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

type Probe = (wait: Wait) => Promise<CheckResult>;
/** 확인 함수가 던지면 — 화면 길은 network, 메일 길은 channel */
const safely = (probe: Probe, wait: Wait): Promise<CheckResult> => probe(wait).catch((): CheckResult => ({ state: "blocked", reason: wait.check.how === "mail" ? "channel" : "network" }));
const asWay = (wait: Wait, how: WaitCheckHow): Wait => ({ ...wait, check: { ...wait.check, how } as Wait["check"] });

/** 그 길의 확인 한 번 — 사건(check)으로. 확인할 함수가 없으면 null(다음 차례로) */
async function look(wait: Wait, probes: NonNullable<SweepWaitDeps["probes"]>): Promise<Extract<WaitEvent, { type: "check" }> | null> {
  const how = wait.check.how;
  if (how === "session") {
    // 로그인 화면 길은 공개 화면으로 돌아가 읽지 않는다 — 작업 서버 길이 없으면 지금처럼 막힘(로그인 → 연결 카드)
    return { type: "check", result: probes.session ? await safely(probes.session, wait) : { state: "blocked", reason: "login" } };
  }
  const probe = how === "page" || how === "mail" ? probes[how] : undefined;
  if (!probe) return null;
  const result = await safely(probe, wait);
  // 길 바꾸기 — 표의 switches 줄(공개 화면이 로그인 화면)이고 새 길 함수가 있을 때만, 같은 확인에서
  const on: BlockReason | null = result.state === "blocked" ? result.reason : null;
  const to = switchFor(how, on);
  const next = to === "page" || to === "session" || to === "mail" ? probes[to] : undefined;
  if (to && next && on) return { type: "check", result: await safely(next, asWay(wait, to)), via: to, on };
  return { type: "check", result };
}
