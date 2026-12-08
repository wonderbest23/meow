import { mailAfter } from "../schedule/notices";
import { runAutonomy } from "../schedule/runner";
import type { AutonomyLevel } from "../prefs/autonomy";
import type { TalkCard } from "../talk/protocol";
import { connectionForSite } from "../agent/connections";
import { needConnectionCard } from "../talk/connect-need";
import { blockSpec, fillWaitLine, WAIT_TABLE } from "../rules/wait-wake";
import { WAIT_SCREEN_HREF, WAKE_AUTONOMY_CEILING } from "./config";
import type { Wait, WaitStep } from "./machine";
import type { WaitNoticeRow, WaitStore } from "./store";

/*
 * 깨어난 소식 전하기 — 5분 실행 · 받는 길 소식이 같은 함수 하나로(손님이 대화에 없을 때).
 *   알림 한 번    알림 줄(talk_wait_notices)을 먼저 넣는다 — 이미 있으면(같은 기다림 · 갈래 · 확인 수) 아무것도 하지 않는다(일 시작도)
 *   잇기          조건 맞음 + continue 면 맡긴 일 길(startWork — 운영은 startAgentRun: 같은 문 · 같은 하루 상한 · 같은 승인 카드)로 한 번 시작한다.
 *                 자율 단계는 wakeAutonomy(계정) — '되돌리기 어려운 것은 묻기'보다 느슨할 수 없다(결제 · 제출 · 예약 확정 · 보내기를 자동으로 누르지 않음).
 *                 동의가 없거나 문이 닫혔거나 거절당하면 시작하지 않고 그 까닭을 한 줄로 — 다시 시도하지 않는다(기다림은 이미 깨어남)
 *   대화          알림 한 줄(+ 잇기 한 줄 · 작업 카드)을 그 대화에 오늘창업 말로 남긴다. 막힌 까닭의 카드가 connect 면(로그인이 필요해요) 그 사이트 연결 카드 한 장
 *                 (lib/talk/connect-need.ts 의 같은 카드 — 연결은 손님이 직접, 비밀번호를 받지 않는다). 사이트는 연결 표(connectionForSite)의 이름으로 넘기고,
 *                 연결 표에서 미리 연결할 수 없는 사이트면 카드를 내지 않는다(누를 수 없는 [연결하기]를 내지 않는다 — scripts/rule-connect-card-startable.test.ts)
 *   여는 곳        알림 · 메일 · 기기 알림은 기다림 화면(WAIT_SCREEN_HREF)을 연다
 *   기기 알림     메일과 같은 때만(표의 mail · 받을 계정 봉인이 있을 때)
 */
export type WakeIdentity = { userId: string; consented: boolean };
export type StartResult = { ok: true; runId: string } | { ok: false; why: string };
export type WaitRecord = { id: string; text: string; cards: TalkCard[] };
export type DeliverDeps = {
  store: WaitStore;
  now: () => Date;
  /** 깨어난 일을 시작할 계정 — 봉인을 열어 찾는다. 못 찾으면 null */
  identityFor?(wait: Wait): Promise<WakeIdentity | null>;
  /** 맡긴 일 시작(손님 없이) — 없으면 '지금은 대신 진행할 수 없어요' */
  startWork?(wait: Wait, identity: WakeIdentity): Promise<StartResult>;
  /** 그 대화에 오늘창업 말 한 줄. 기록이 꺼져 있으면 false */
  record?(wait: Wait, message: WaitRecord): Promise<boolean>;
  /** 기기 알림 한 통 */
  push?(notice: WaitNoticeRow, wait: Wait): Promise<unknown>;
  log?(line: string): void;
};

/** 깨어나 손님 없이 시작하는 일의 자율 단계 = min(계정, 되돌리기 어려운 것은 묻기). 이상한 값은 '다 묻기' */
export const wakeAutonomy = (account: unknown): AutonomyLevel => runAutonomy(account, WAKE_AUTONOMY_CEILING);
export const WAIT_RESULT_ID = (wait: Pick<Wait, "id">, step: { outcome: string; atCheck: number }) => `wait-${wait.id}-${step.outcome}-${step.atCheck}`;

const WHY = { account: "계정을 다시 찾지 못했어요.", consent: "AI 사용 동의가 있어야 시작할 수 있어요.", closed: "지금은 서버에서 대신 진행할 수 없어요.", failed: "잠시 뒤 다시 말씀해 주세요." } as const;

export async function deliverStep(deps: DeliverDeps, step: WaitStep): Promise<{ noticed: boolean; started: boolean }> {
  const { wait, notice } = step;
  if (!notice) return { noticed: false, started: false };
  const now = deps.now();
  const row = await deps.store.addNotice({ wait, notice, href: WAIT_SCREEN_HREF, mailAfter: mailAfter(now.getTime()), now });
  if (!row) return { noticed: false, started: false };

  let resumeText = "";
  const cards: TalkCard[] = [];
  let started = false;
  const resume = step.resume;
  if (resume?.do === "continue") {
    const identity = deps.identityFor ? await deps.identityFor(wait).catch(() => null) : null;
    let result: StartResult;
    if (!identity) result = { ok: false, why: WHY.account };
    else if (!identity.consented) result = { ok: false, why: WHY.consent };
    else if (!deps.startWork) result = { ok: false, why: WHY.closed };
    else result = await deps.startWork(wait, identity).catch(() => ({ ok: false as const, why: WHY.failed }));
    if (result.ok) {
      started = true;
      resumeText = WAIT_TABLE.resumeLines.started;
      const startUrl = resume.startUrl ?? ("url" in wait.check ? wait.check.url : undefined);
      cards.push({ kind: "work", id: `wait-${wait.id}`, ...(wait.planId ? { planId: wait.planId } : {}), title: wait.name, line: resumeText, goal: resume.goal, ...(startUrl ? { startUrl } : {}), runId: result.runId, at: now.getTime() });
      await deps.store.save(wait, { ...wait, agentRunId: result.runId }).catch(() => null);
    } else resumeText = fillWaitLine(WAIT_TABLE.resumeLines.notStarted, { why: result.why });
  }

  // 로그인이 필요해요 — 그 사이트 연결 카드 한 장(표의 blockReasons card)
  if (notice.outcome === "blocked" && blockSpec(wait.blockedReason)?.card === "connect" && "url" in wait.check) {
    const host = new URL(wait.check.url).hostname.replace(/^www\./, "");
    const made = needConnectionCard({ id: `wait-${wait.id}-connect-${notice.atCheck}`, services: [connectionForSite(host)?.name ?? host], then: "이어서 지켜볼게요", now, planId: wait.planId });
    if (made.ok) cards.push(made.card);
  }
  const text = `${row.line}${resumeText ? ` ${resumeText}` : ""}`;
  if (deps.record) await deps.record(wait, { id: WAIT_RESULT_ID(wait, notice), text, cards }).catch(() => false);
  if (deps.push && row.mailState === "pending") await deps.push(row, wait).catch(() => undefined);
  deps.log?.(`[wait] ${notice.outcome}${resume ? (started ? " started" : " not_started") : ""}`);
  return { noticed: true, started };
}
