import { agentDeps, agentVaultStore } from "../agent/remote/server";
import { agentRemoteStatus, readAgentRun, startAgentRun, stopAgentRun, type AgentIdentity } from "../agent/remote/service";
import { accountTarget } from "../agent/remote/notices";
import { vaultAccessStore } from "../agent/vault-access-server";
import { accountConsentStore } from "../consent/ai-consent-server";
import { AI_CONSENT_VERSION } from "../consent/ai-routes";
import { landingEmailConfiguration, sendLandingLeadEmail } from "../landing/lead-email";
import { krwPerUsd, cappedCostUsd, webSearchCostUsd } from "../llm/cost";
import { roomMutedServer } from "../talk/room-mute-server";
import { noticeHandleSecret, openNoticeHandle, sealNoticeHandle } from "../notify-work/handle";
import { getServerSupabase } from "../persistence";
import { syntheticPreviewUser } from "../synthetic-preview";
import { pushActivity } from "../push/server";
import { normalizeAutonomy, type AutonomyLevel } from "../prefs/autonomy";
import { talkMaxSteps, talkModel } from "../talk/config";
import type { TalkIdentity } from "../talk/gate";
import { talkHistoryServer } from "../talk/history-server";
import { talkModelCall, talkModelConfig, talkNextSayFill, talkStore } from "../talk/server";
import { playbookRunCostCapWon, scheduleEnabled } from "./config";
import { activityStoreFor, memoryActivityStore, memoryNoticeSettings, noticeSettingsFor, type ActivityStore, type NoticeSettingsStore } from "./notices";
import { flushActivityMail, sweepSchedules, type RunnerIdentity, type SweepDeps } from "./runner";
import { draftSchedule } from "./service";
import { memoryScheduleStore, type Playbook, type ScheduleStore } from "./store";
import { supabaseScheduleStore, withFallback } from "./store-supabase";
import type { ScheduleToolDeps } from "./tool";
import { scheduledTurn } from "./turn";
import { scheduleVaultGate } from "./vault-gate";
import { seesOperatorFeaturesByEmail } from "../landing/editor-preview";

/*
 * 예약 작업의 서버 쪽 연결(서버 전용) — 저장(운영 DB 표 · 표가 없거나 DB 가 없으면 이 서버의 메모리) · 문 · 대화 도구 · 5분 실행 · 메일.
 *   문            lib/schedule/api.ts(자율 채팅과 같은 로그인 · 운영자 판별 + 운영자만 + 스위치)
 *   메일 받을 곳   확정할 때 그 계정 번호를 이 서버만 아는 열쇠로 봉인해 절차에 둔다(lib/notify-work/handle.ts — 가명과 짝일 때만 열린다).
 *                 5분 실행은 봉인을 열어 계정의 확인된 메일 주소를 그때만 읽고 남기지 않는다. 봉인 비밀값이 없으면 메일 없이 앱 안 목록만
 *   실행          같은 대화 엔진(lib/schedule/turn.ts — runTalkTurn) · 같은 AI 호출(talkModelCall — 사용량 기록 · 사업별 비용 상한) · 같은 서버 브라우저 문(startAgentRun)
 */
const MEMORY = globalThis as typeof globalThis & { __talkScheduleMemory?: ScheduleStore; __talkActivityMemory?: ActivityStore; __talkNoticeSettingsMemory?: NoticeSettingsStore };
export function scheduleStoreServer(): ScheduleStore {
  const db = getServerSupabase();
  return withFallback(db ? supabaseScheduleStore(db) : null, (MEMORY.__talkScheduleMemory ??= memoryScheduleStore({ random: () => crypto.randomUUID() })));
}
export const activityServer = (): ActivityStore => activityStoreFor(getServerSupabase(), (MEMORY.__talkActivityMemory ??= memoryActivityStore()));
export const noticeSettingsServer = (): NoticeSettingsStore => noticeSettingsFor(getServerSupabase(), (MEMORY.__talkNoticeSettingsMemory ??= memoryNoticeSettings()));

/** 확정하는 계정의 봉인 — 비밀값이 없으면 null(메일 없이 앱 안 목록만) */
export async function routeFor(identity: TalkIdentity): Promise<string | null> {
  const secret = noticeHandleSecret(process.env);
  return secret ? sealNoticeHandle(secret, { userId: identity.userId, owner: identity.ownerHash }).catch(() => null) : null;
}
async function userIdFor(route: string | null, ownerHash: string): Promise<string | null> {
  return route ? openNoticeHandle(noticeHandleSecret(process.env), route, ownerHash) : null;
}

/** /api/talk 가 넣는 대화 도구 준비물 — 운영자 + 스위치 켜짐일 때만(아니면 undefined → AI 에게 도구가 보이지 않는다) */
export function scheduleToolDeps(identity: TalkIdentity, operator: boolean, input: { planId: () => string | null; autonomy: AutonomyLevel | null; now?: () => Date }): ScheduleToolDeps | undefined {
  if (!operator || !scheduleEnabled()) return undefined;
  return {
    async draft(raw) {
      const saved = await draftSchedule(scheduleStoreServer(), { ownerHash: identity.ownerHash, planId: input.planId(), ...raw, autonomy: input.autonomy ?? "ask_irreversible", now: input.now?.() ?? new Date() });
      return saved.ok ? { ok: true, scheduleId: saved.entry.schedule.id, name: saved.entry.playbook.name, line: saved.line } : saved;
    },
  };
}

/** 걸음 하나의 비용(원) — 사용량 × 요금표(lib/llm/cost.ts) + 웹 검색 번 수 × 값. 요금표에 없는 모델은 가장 비싼 값으로, 사용량이 없으면 0 */
function costWon(model: string, usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; webSearchRequests?: number } | null): number {
  if (!usage) return 0;
  const usd = cappedCostUsd({ kind: "talk", model, ok: true, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cache_read_tokens: usage.cacheReadTokens, cache_write_tokens: usage.cacheWriteTokens, created_at: new Date().toISOString() });
  // 웹 검색 번 수도 같은 실행 상한에 센다(값은 lib/llm/cost.ts 한 곳)
  return (usd + webSearchCostUsd(usage.webSearchRequests ?? 0)) * krwPerUsd();
}

/** 5분 실행 준비물 — 스위치 · 계정 · 대화 차례 · 서버 대화 기록 · 서버 브라우저 */
export function sweepDeps(now: () => Date = () => new Date()): SweepDeps {
  const identityOf = async (playbook: Playbook): Promise<RunnerIdentity | null> => {
    const userId = await userIdFor(playbook.body.route, playbook.ownerHash);
    if (!userId) return null;
    // 합성 미리보기(lib/synthetic-preview.ts — 운영에서는 늘 undefined)는 계정 표가 없다 — 합성 계정의 메일(syn-…@synthetic.invalid)로 운영자를 가린다
    const email = syntheticPreviewUser(userId)?.email ?? (await accountTarget(userId).catch(() => ({ email: null }))).email ?? null;
    const consent = await accountConsentStore().read(userId).catch(() => null);
    return { userId, email, operator: seesOperatorFeaturesByEmail(email), consented: consent?.version === AI_CONSENT_VERSION };
  };
  const agentOf = (identity: RunnerIdentity, ownerHash: string): AgentIdentity => ({ userId: identity.userId, email: identity.email, ownerHash });
  return {
    env: process.env, now, store: scheduleStoreServer(), activity: activityServer(), settings: noticeSettingsServer(),
    identityFor: identityOf,
    // 금고 허락이 끝나면 맡긴 로그인을 쓰는 예약을 멈춘다(E17) — 스위치 AGENT_VAULT_ACCESS_ENABLED 가 꺼져 있으면 문이 없다
    vaultGate: scheduleVaultGate({ env: process.env, access: vaultAccessStore(), vault: agentVaultStore(), now: () => now().getTime() }),
    accountAutonomy: async (ownerHash) => normalizeAutonomy(await agentDeps.readAutonomy?.(ownerHash)),
    async turn({ playbook, schedule, autonomy, identity }) {
      const config = talkModelConfig();
      if (!config) return { reason: "failed", text: "", cards: [], costWon: 0, agentRunId: null };
      const agent = agentOf(identity, playbook.ownerHash);
      // 예약 실행의 서버 브라우저는 따로 둔 문(lib/agent/remote/access.ts scope "schedule") — 손님에게 여는 스위치(AGENT_OPEN_TO_ALL)를 켜도 열리지 않는다
      const remote = agentRemoteStatus(agent, agentDeps, "schedule").remote;
      const signal = AbortSignal.timeout(110_000);
      const model = talkModelCall(config, { ownerHash: playbook.ownerHash, planId: playbook.body.planId }, signal);
      return scheduledTurn({ playbook, schedule, autonomy }, {
        model, store: talkStore, now, maxSteps: talkMaxSteps(), costCapWon: playbookRunCostCapWon(), costOf: (answer) => costWon(talkModel(), answer.usage),
        // 다음 말 채우기 — 첫 호출이 제안을 빠뜨리면 가장 싼 모델로 한 번(lib/talk/next-say-fill.ts · 값은 한 번에 1원 아래라 실행 비용 상한 셈에는 넣지 않는다)
        fill: talkNextSayFill(config, { ownerHash: playbook.ownerHash, planId: playbook.body.planId }, signal),
        // 서버 브라우저 일 — /api/agent/* 와 같은 문 · 하루 상한, 자율 단계는 이 실행의 단계(min(계정, 절차))
        work: remote ? { async start(spec, level) { const result = await startAgentRun(agent, spec, { ...agentDeps, readAutonomy: async () => level }); return "runId" in result.body ? { ok: true as const, runId: result.body.runId } : { ok: false as const, message: result.body.error.message }; } } : null,
      });
    },
    async record(ownerHash, planId, message) {
      const history = talkHistoryServer();
      if (!history) return false;
      const saved = await history.record(ownerHash, planId, { clientMsgId: message.id, role: "assistant", kind: "server", status: "done", text: message.text, cards: message.cards.length ? message.cards : null, choices: null, meta: message.next?.length ? { next: message.next } : null, at: new Date(message.at).toISOString() });
      return Boolean(saved);
    },
    async agentPhase(run, identity) {
      if (!run.agentRunId) return null;
      const read = await readAgentRun(agentOf(identity, run.ownerHash), run.agentRunId, agentDeps);
      if (!("run" in read.body)) return null;
      const status = read.body.run.status;
      return status === "stopped" ? "failed" : status;
    },
    async stopAgent(run, identity) { if (run.agentRunId) await stopAgentRun(agentOf(identity, run.ownerHash), run.agentRunId, agentDeps); },
    // 기기 알림(웹 푸시) — 스위치가 꺼져 있거나 켜 둔 기기가 없으면 아무것도 안 함
    // 사업(대화)별 알림 끄기(lib/talk/room-mute.ts) — 끈 사업이면 기기 알림을 보내지 않는다(앱 안 목록 · 대화 기록은 그대로)
    async push(row, playbook) { if (await roomMutedServer(playbook.ownerHash, playbook.body.planId)) return null; const userId = await userIdFor(playbook.body.route, playbook.ownerHash); return userId ? pushActivity(row, userId, now().getTime()) : null; },
    log: (line) => console.warn(line),
  };
}

/** 5분 실행의 한 걸음(sweepLeadNotifications 안) — 스위치가 꺼져 있으면 저장소도 부르지 않는다. 그다음 때가 된 메일 */
export async function sweepTalkSchedules(now: () => Date = () => new Date()) {
  if (!scheduleEnabled()) return { off: true as const };
  const deps = sweepDeps(now);
  const swept = await sweepSchedules(deps);
  const mailed = await flushActivityMail({
    activity: deps.activity, now, config: landingEmailConfiguration(),
    emailFor: async (row) => { const userId = await userIdFor(row.route, row.ownerHash); return userId ? (await accountTarget(userId)).email ?? null : null; },
    send: async (payload, key, idempotencyKey) => { const result = await sendLandingLeadEmail(payload, key, idempotencyKey); return result.ok ? { ok: true as const } : { ok: false as const, retryable: result.retryable }; },
  });
  return { ...swept, mailed };
}
