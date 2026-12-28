import { listConnections } from "../agent/connections-service";
import { accountTarget } from "../agent/remote/notices";
import { agentDeps, agentVaultStore } from "../agent/remote/server";
import { readAgentRun, startAgentRun, stopAgentRun } from "../agent/remote/service";
import { accountConsentStore } from "../consent/ai-consent-server";
import { AI_CONSENT_VERSION } from "../consent/ai-routes";
import { getServerSupabase, serverPersistenceMode } from "../persistence";
import { syntheticPreviewEnabled, syntheticPreviewUser } from "../synthetic-preview";
import { INSTAGRAM_BROWSER_GOAL, INSTAGRAM_BROWSER_START, type BrowserDeps, type IgWho } from "./browser";
import { MemoryIgBrowserStore, SupabaseIgBrowserStore, type IgBrowserDb, type IgBrowserStore } from "./browser-store";
import { instagramDeps } from "./server";

/*
 * 브라우저 제어 길의 서버 쪽 연결 — /api/instagram/* 와 5분 예약 실행이 같이 쓴다.
 * 서버 브라우저는 /api/agent/* 와 같은 문 · 같은 하루 상한(lib/agent/remote/service.ts startAgentRun)을 지난다. 로그인 상태는 손님이 앱 연결에서 맡긴 금고의 것.
 * 사진 보관 · 하루 올리기 수는 공식 API 길과 같은 것(lib/instagram/server.ts)을 쓴다.
 */
const memory = globalThis as typeof globalThis & { __instagramBrowserPreview?: MemoryIgBrowserStore };
function store(): IgBrowserStore | null {
  const supabase = getServerSupabase();
  if (supabase) return new SupabaseIgBrowserStore(supabase as unknown as IgBrowserDb);
  return serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled() ? (memory.__instagramBrowserPreview ??= new MemoryIgBrowserStore()) : null;
}
const agentOf = (who: IgWho) => ({ userId: who.userId, email: who.email, ownerHash: who.ownerHash });

export const browserDeps: BrowserDeps = {
  get env() { return process.env as Record<string, string | undefined>; },
  now: () => new Date(),
  store,
  images: () => instagramDeps.images(),
  admit: (ownerHash, limit) => instagramDeps.admit(ownerHash, limit),
  async connection(who) {
    // 합성 미리보기(운영에서는 늘 거짓 — 금고도 작업 서버도 없다): 환경 값을 준 때만 두 상태(ready · connected)를 눌러 본다. 안 주면 앱 · 서비스 연결 화면과 같은 답(두 화면이 다른 말을 하지 않게)
    const preview = serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled() ? process.env.INSTAGRAM_BROWSER_PREVIEW : undefined;
    if (preview === "ready" || preview === "connected") return { connected: preview === "connected", canConnect: true };
    const listed = await listConnections(agentOf(who), { ...agentDeps, vault: agentVaultStore() });
    if (!("items" in listed.body)) return { connected: false, canConnect: false };
    return { connected: listed.body.items.some((item) => item.id === "instagram" && item.connected), canConnect: listed.body.canConnect };
  },
  async whoFor(post) {
    // 합성 미리보기(운영에서는 늘 undefined)는 계정 표가 없다
    const email = syntheticPreviewUser(post.userId)?.email ?? (await accountTarget(post.userId).catch(() => ({ email: null }))).email ?? null;
    // AI 국외 이전 동의가 지금 판이 아니면(철회 · 판이 바뀜) 손님이 없는 차례에 AI 를 부르지 않는다
    const consent = await accountConsentStore().read(post.userId).catch(() => null);
    return consent?.version === AI_CONSENT_VERSION ? { userId: post.userId, email, ownerHash: post.ownerHash } : null;
  },
  async start(who, post) {
    const result = await startAgentRun(agentOf(who), { goal: INSTAGRAM_BROWSER_GOAL, startUrl: INSTAGRAM_BROWSER_START }, agentDeps, { post: { photos: post.imageUrls, caption: post.caption } });
    if ("runId" in result.body) return { ok: true, runId: result.body.runId };
    // 502 = 작업 서버의 답을 못 받았다(늦음 · 끊김) — 시작했을 수 있다. 그 밖은 사이트나 작업 서버가 시작하지 않았다고 분명히 답한 것
    if (result.status === 502 && result.body.error.code === "AGENT_RUNNER_RESTARTING") return { ok: false, started: "no", retry: true };
    if (result.status === 502) return { ok: false, started: "unknown", retry: false };
    // 자리가 없거나(429 바쁨) 그 손님의 다른 일이 돌거나(409) 작업 서버가 새 판으로 바뀌는 중(503)이면 다음 차례에 다시
    return { ok: false, started: "no", retry: result.status === 409 || result.status === 503 || (result.status === 429 && result.body.error.code !== "AGENT_DAILY_LIMIT") };
  },
  async read(who, runId) {
    const read = await readAgentRun(agentOf(who), runId, agentDeps);
    if (!("run" in read.body)) return null;
    const run = read.body.run;
    return { status: run.status, login: run.request?.reason === "login" || run.handoff?.reason === "login", post: run.post ? { shared: run.post.shared || run.post.maybe === true, confirmed: run.post.confirmed } : null };
  },
  async stop(who, runId) { await stopAgentRun(agentOf(who), runId, agentDeps); },
  log: (line) => console.warn(line),
};
