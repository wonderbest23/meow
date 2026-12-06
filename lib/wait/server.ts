import { runnerConfig } from "../agent/remote/config";
import { agentDeps } from "../agent/remote/server";
import { accountTarget } from "../agent/remote/notices";
import { agentRemoteStatus, countAgentDailyStart, startAgentRun, type AgentIdentity } from "../agent/remote/service";
import { accountConsentStore } from "../consent/ai-consent-server";
import { AI_CONSENT_VERSION } from "../consent/ai-routes";
import { landingEmailConfiguration, sendLandingLeadEmail } from "../landing/lead-email";
import { noticeHandleSecret, openNoticeHandle, sealNoticeHandle } from "../notify-work/handle";
import { getServerSupabase } from "../persistence";
import { normalizeAutonomy } from "../prefs/autonomy";
import { pushActivity } from "../push/server";
import { buildActivityMail } from "../schedule/notices";
import { connectDeps } from "../connect/server";
import type { TalkIdentity } from "../talk/gate";
import { talkHistoryServer } from "../talk/history-server";
import { roomMutedServer } from "../talk/room-mute-server";
import type { TalkTool } from "../talk/tools";
import { mailAllowedFor, mailAllowedForEmail, vaultOwnerFor } from "./borrowed-gates";
import { waitEnabled, waitLimits } from "./config";
import { wakeAutonomy, type DeliverDeps, type StartResult, type WakeIdentity } from "./deliver";
import type { Wait } from "./machine";
import { mailProbe, mailReady, type MailProbeDeps } from "./mail-probe";
import { pageProbe } from "./probes";
import { cancelWait, createWait, replyWait, type WaitDeps } from "./service";
import { sessionProbe } from "./session-probe";
import { memoryWaitStore, type WaitNoticeRow, type WaitStore } from "./store";
import { supabaseWaitStore, withWaitFallback } from "./store-supabase";
import { sweepWaits } from "./sweep";
import { WAIT_TOOLS, waitStateLine, type WaitToolDeps } from "./tool";

/*
 * 기다렸다 깨어나 잇기의 서버 쪽 연결(서버 전용) — 저장(운영 DB 표 · 표가 없거나 DB 가 없으면 이 서버의 메모리) · 대화 도구 준비물 · 5분 실행 · 메일.
 *   문            TALK_WAIT_ENABLED 가 "1" 일 때만(lib/wait/config.ts). 대화 문(lib/talk/gate.ts)을 지난 로그인한 모든 계정에 같다 — 계정을 가르지 않는다.
 *                 꺼져 있으면 두 입구(talkWaitWiring · sweepTalkWaits)가 맨 먼저 돌아온다(저장소를 만들지도 않는다)
 *   하루 한도      만들기 = 맡긴 일 하루 시작 한 번(countAgentDailyStart — 같은 장부 · 같은 상한). 세고 나서 못 만들면 돌려준다
 *   깨어나 잇기    손님이 보지 않는 동안 시작하는 일은 예약 실행과 같은 문(scope "schedule") · 같은 시작 함수(startAgentRun — 하루 상한 · 승인 카드) ·
 *                 자율 단계는 wakeAutonomy(계정) — 되돌리기 어려운 걸음은 늘 묻는다. 동의가 없으면 시작하지 않는다
 *   알림 받을 곳   만들 때 그 계정 번호를 봉인해 둔다(lib/notify-work/handle.ts — 예약과 같은 열쇠). 봉인 비밀값이 없으면 메일 · 기기 알림 · 이어 가기 없이 앱 안 목록과 대화 줄만
 *   확인 길        공개 화면 = 이 서버의 fetch 로 하나(lib/wait/probes.ts — AI 없음 · 브라우저 없음)
 *                 로그인 화면 = 작업 서버 POST /watch(lib/wait/session-probe.ts — 금고를 쓸 수 있는 계정의 가명만 · AI 없음 · 하루 장부 없음)
 *                 연결된 메일 = 그 연결의 읽기 도구 하나(lib/wait/mail-probe.ts — 연결 화면의 문 · AI 없음). 빌려 쓰는 문은 lib/wait/borrowed-gates.ts 한 곳
 */
const MEMORY = globalThis as typeof globalThis & { __talkWaitMemory?: WaitStore };
export function waitStoreServer(): WaitStore {
  const db = getServerSupabase();
  return withWaitFallback(db ? supabaseWaitStore(db) : null, (MEMORY.__talkWaitMemory ??= memoryWaitStore({ random: () => crypto.randomUUID() })));
}

async function sealedRoute(identity: TalkIdentity): Promise<string | null> {
  const secret = noticeHandleSecret(process.env);
  return secret ? sealNoticeHandle(secret, { userId: identity.userId, owner: identity.ownerHash }).catch(() => null) : null;
}
async function userIdFor(route: string | null, ownerHash: string): Promise<string | null> {
  return route ? openNoticeHandle(noticeHandleSecret(process.env), route, ownerHash).catch(() => null) : null;
}

export type TalkWaitInput = { planId: () => string | null; now?: () => Date };
export type TalkWaitWiring = { tools: readonly TalkTool[]; deps: WaitToolDeps; state(): Promise<string> };

/** /api/talk 가 넣는 준비물 — 문이 꺼져 있으면 null(도구 · 상태 줄 · context 칸이 하나도 생기지 않는다) */
export function talkWaitWiring(identity: TalkIdentity, input: TalkWaitInput): TalkWaitWiring | null {
  if (!waitEnabled()) return null;
  const store = waitStoreServer();
  const now = input.now ?? (() => new Date());
  const agent: AgentIdentity = { userId: identity.userId, email: identity.email, ownerHash: identity.ownerHash };
  const deps: WaitDeps = {
    store, now, limits: waitLimits(process.env),
    countStart: () => countAgentDailyStart(agent, agentDeps),
    refundStart: async () => { await agentDeps.refundDailyStart?.(identity.userId); },
    // 메일 길로 만들어도 되나 — 연결 화면의 문 + 읽을 수 있는 연결(부르지 않고 저장된 것만 본다). 아니면 손님 말 길
    mailReady: async (ownerHash, connection) => mailReady(await mailDeps(now, async () => mailAllowedForEmail(identity.email)))(ownerHash, connection),
  };
  return {
    tools: WAIT_TOOLS,
    deps: {
      create: async (raw) => createWait(deps, { ownerHash: identity.ownerHash, planId: input.planId(), route: await sealedRoute(identity) }, raw),
      cancel: (name) => cancelWait(deps, identity.ownerHash, name),
      reply: (name, from) => replyWait(deps, identity.ownerHash, name, from),
    },
    state: async () => waitStateLine(await store.open(identity.ownerHash), now()),
  };
}

/** 연결된 메일 읽기의 준비물 — 연결 저장소 · 연결 열쇠는 연결 화면과 같은 것(lib/connect/server.ts) */
async function mailDeps(now: () => Date, allowed: MailProbeDeps["allowed"]): Promise<MailProbeDeps> {
  return { store: connectDeps.store(), ring: await connectDeps.keyRing().catch(() => null), fetch: (input, init) => fetch(input, init), now, allowed };
}

/** 손님 없이 깨어날 때의 준비물 — 계정 다시 찾기 · 맡긴 일 시작 · 대화 기록 · 기기 알림 */
function wakeDeps(store: WaitStore, now: () => Date): DeliverDeps {
  return {
    store, now,
    async identityFor(wait): Promise<WakeIdentity | null> {
      const userId = await userIdFor(wait.route, wait.ownerHash);
      if (!userId) return null;
      const consent = await accountConsentStore().read(userId).catch(() => null);
      return { userId, consented: consent?.version === AI_CONSENT_VERSION };
    },
    async startWork(wait: Wait, identity: WakeIdentity): Promise<StartResult> {
      if (wait.resume.do !== "continue") return { ok: false, why: "이어 갈 일이 없어요." };
      const email = (await accountTarget(identity.userId).catch(() => ({ email: null }))).email ?? null;
      const agent: AgentIdentity = { userId: identity.userId, email, ownerHash: wait.ownerHash };
      // 손님이 보지 않는 동안 여는 서버 브라우저 — 예약 실행과 같은 문(AGENT_OPEN_TO_ALL 과 따로 · lib/agent/remote/access.ts)
      if (!agentRemoteStatus(agent, agentDeps, "schedule").remote) return { ok: false, why: "지금은 서버에서 대신 진행할 수 없어요." };
      const account = normalizeAutonomy(await agentDeps.readAutonomy?.(wait.ownerHash).catch(() => null));
      const startUrl = wait.resume.startUrl ?? ("url" in wait.check ? wait.check.url : undefined);
      const spec = { goal: wait.resume.goal, ...(startUrl ? { startUrl } : {}), ...(wait.planId ? { planId: wait.planId } : {}) };
      const result = await startAgentRun(agent, spec, { ...agentDeps, readAutonomy: async () => wakeAutonomy(account) });
      return "runId" in result.body ? { ok: true, runId: result.body.runId } : { ok: false, why: result.body.error.message };
    },
    async record(wait, message) {
      const history = talkHistoryServer();
      if (!history) return false;
      const saved = await history.record(wait.ownerHash, wait.planId, { clientMsgId: message.id, role: "assistant", kind: "server", status: "done", text: message.text, cards: message.cards.length ? message.cards : null, choices: null, meta: null, at: now().toISOString() });
      return Boolean(saved);
    },
    // 기기 알림 — 사업(대화)별 알림을 껐으면 보내지 않는다(앱 안 목록 · 대화 줄은 그대로)
    async push(row: WaitNoticeRow, wait: Wait) {
      if (await roomMutedServer(wait.ownerHash, wait.planId)) return null;
      const userId = await userIdFor(row.route, row.ownerHash);
      return userId ? pushActivity({ ...row, runId: `wait-${row.waitId}` }, userId, now().getTime()) : null;
    },
    log: (line) => console.warn(line),
  };
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
/** 때가 된 메일 줄만(밤에는 아침으로 미뤄 둔 mail_after) — 받을 곳이 없으면 건너뜀. 같은 줄은 메일 회사 쪽에서도 한 번 */
async function flushWaitMail(store: WaitStore, now: () => Date) {
  const out = { sent: 0, skipped: 0, waiting: 0 };
  const config = landingEmailConfiguration();
  if (!config) return out;
  for (const row of await store.pendingMail(now(), 20)) {
    const userId = await userIdFor(row.route, row.ownerHash);
    const to = (userId ? (await accountTarget(userId).catch(() => ({ email: null }))).email ?? "" : "").trim();
    if (!EMAIL.test(to)) { await store.markMail(row.id, "skipped"); out.skipped += 1; continue; }
    const payload = buildActivityMail(row, config.from, to);
    const sent = await sendLandingLeadEmail(config.replyTo ? { ...payload, replyTo: config.replyTo } : payload, config.key, `talk-wait/${row.id}`).catch(() => ({ ok: false as const, retryable: true }));
    if (sent.ok) { await store.markMail(row.id, "sent"); out.sent += 1; }
    else if (!sent.retryable) { await store.markMail(row.id, "skipped"); out.skipped += 1; }
    else out.waiting += 1;
  }
  return out;
}

/** 5분 실행의 한 걸음(sweepLeadNotifications 안) — 문이 꺼져 있으면 저장소도 만들지 않는다. 그다음 때가 된 메일 */
export async function sweepTalkWaits(now: () => Date = () => new Date()) {
  if (!waitEnabled()) return { off: true as const };
  const store = waitStoreServer();
  const probes = {
    page: pageProbe({ fetch }),
    session: sessionProbe({ runner: runnerConfig(process.env), fetch, ownerFor: (wait) => vaultOwnerFor(wait) }),
    mail: mailProbe(await mailDeps(now, (wait) => mailAllowedFor(wait))),
  };
  const swept = await sweepWaits({ ...wakeDeps(store, now), env: process.env, limits: waitLimits(process.env), probes });
  const mailed = await flushWaitMail(store, now);
  return { ...swept, mailed };
}
