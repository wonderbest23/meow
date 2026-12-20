import { open, seal, toBase64, type Binding, type KeyRing } from "../agent/vault-sealed/crypto";
import { connectKeyRingFromEnv } from "../connect/config";
import { CS_REPLY_LIMITS, csReplyEnabled } from "../cs-reply/config";
import type { ReplyReason } from "../cs-reply/copy";
import { defaultReplyStore, type ReplyStore } from "../cs-reply/store";
import type { LandingSiteRecord } from "../landing/domain";
import { getLandingForProject, listOwnerSiteRefs, type OwnerSiteRef } from "../landing/repository";
import { TALKTALK_LIMITS, csTalktalkEnabled } from "./config";
import type { Age, MessageDir } from "./events";
import { talkTokenHash } from "./inbound";
import { sendTalkText, type SendOutcome } from "./send";
import { defaultTalkStore, type KeyState, type TalkConnection, type TalkMessage, type TalkStore, type TalkThread } from "./store";

/*
 * 네이버 톡톡 — 사장님 쪽 흐름(길 app/api/projects/[projectId]/talktalk/** · 목록 app/api/plan/inquiries). 이 파일은 AI 를 부르지 않는다.
 *   AI 초안 쓰기는 lib/cs-talktalk/draft.ts 한 곳(AI 국외 이전 동의 문을 지나는 길에서만 가져온다 — scripts/ai-transfer-consent.test.ts).
 *   연결: 로그인한 계정만. 받는 주소 열쇠를 새로 만들어 해시와 봉인 사본(CONNECT_VAULT_KEY)만 저장한다. 보내기 키도 봉인해서만 둔다.
 *   보내기: 사장님이 [톡톡으로 보내기]를 눌렀을 때만 톡톡 보내기 API 로(lib/cs-talktalk/send.ts). 보낸 글은 대화에 적는다.
 *   한 '차례' = 사장님이 마지막으로 답한 뒤 손님이 보낸 말들. 새 말이 오면 새 차례로 다시 쓴다(옛 초안은 버린다).
 * 남의 홈페이지 · 대화는 404 와 같다(있는지도 알리지 않는다). 손님 글 · 키는 기록(로그)에 남기지 않는다.
 */
type Env = Record<string, string | undefined>;
export type TalkDeps = {
  env?: Env;
  now?: () => number;
  store?: TalkStore;
  replyStore?: ReplyStore;
  site?: (projectId: string, ownerHash: string) => Promise<LandingSiteRecord | null>;
  sites?: (ownerHash: string) => Promise<OwnerSiteRef[]>;
  ring?: () => Promise<KeyRing | null>;
  send?: (input: { key: string; user: string; text: string }) => Promise<SendOutcome>;
};

export type TalkConnectionState =
  | { connected: false; aiOn: boolean }
  | { connected: true; aiOn: boolean; url: string | null; live: boolean; key: KeyState };

export type TalkReplyState =
  | { kind: "off" }
  | { kind: "none" }
  | { kind: "refused" }
  | { kind: "skipped"; why: "minor" | "before_notice" | "sensitive" | "no_message" }
  | { kind: "pending"; stale: boolean }
  | { kind: "drafting" }
  | { kind: "ready"; draft: string; need: "none" | "owner"; reasons: ReplyReason[]; unknown: string[]; regenLeft: number; retryFailed: boolean }
  | { kind: "failed"; regenLeft: number }
  | { kind: "limit" }
  | { kind: "not_published" };

export type TalkInboxItem = { id: string; projectId: string; planId: string; businessName: string; label: string; lastText: string; lastAt: string; answeredAt: string | null };
export type TalkThreadView = {
  thread: TalkInboxItem & { age: Age; refused: boolean };
  messages: Array<{ id: string; dir: MessageDir; text: string; at: string }>;
  reply: TalkReplyState;
  key: KeyState;
};

export const iso = (now: number) => new Date(now).toISOString();
const binding = (siteId: string, kind: "webhook-token" | "send-key"): Binding => ({ id: siteId, customerId: siteId, site: "talktalk", kind });
/** 보내기 키 모양 — 파트너센터가 만든 글자열(영문 · 숫자 · _ · -). 공백은 앞뒤만 지운다 */
export const TALK_KEY_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;
export const INBOUND_PATH = "/api/inbound/talktalk/";

export function resolveTalk(deps: TalkDeps) {
  return {
    env: deps.env ?? process.env,
    now: deps.now ?? Date.now,
    store: deps.store ?? defaultTalkStore(),
    replyStore: deps.replyStore ?? defaultReplyStore(),
    site: deps.site ?? getLandingForProject,
    sites: deps.sites ?? listOwnerSiteRefs,
    ring: deps.ring ?? (() => connectKeyRingFromEnv(deps.env)),
    send: deps.send ?? ((input: { key: string; user: string; text: string }) => sendTalkText(input, { env: deps.env })),
  };
}
type Resolved = ReturnType<typeof resolveTalk>;

export async function ownedSite(projectId: string, ownerHash: string, r: Resolved) {
  if (!csTalktalkEnabled(r.env)) throw new Error("TALKTALK_OFF");
  const site = await r.site(projectId, ownerHash).catch((error: unknown) => { if (error instanceof Error && error.message === "PROJECT_NOT_FOUND") return null; throw error; });
  if (!site) throw new Error("PROJECT_NOT_FOUND");
  return site;
}
/** 이 홈페이지의 AI 답 초안이 켜져 있나 — 홈페이지 문의와 같은 스위치(cs_reply_sites) */
export async function siteAiOn(siteId: string, r: Resolved) {
  return csReplyEnabled(r.env) && (await r.replyStore.readSite(siteId))?.enabled === true;
}
async function connectionState(connection: TalkConnection | null, origin: string, aiOn: boolean, r: Resolved): Promise<TalkConnectionState> {
  if (!connection) return { connected: false, aiOn };
  const ring = await r.ring();
  const token = ring ? await open(ring, binding(connection.siteId, "webhook-token"), connection.tokenSealed).catch(() => null) : null;
  return { connected: true, aiOn, url: token ? `${origin}${INBOUND_PATH}${token}` : null, live: Boolean(connection.lastEventAt), key: connection.keyState };
}

export async function talkConnectionState(projectId: string, ownerHash: string, origin: string, deps: TalkDeps = {}): Promise<TalkConnectionState> {
  const r = resolveTalk(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  return connectionState(await r.store.connectionBySite(site.id), origin, await siteAiOn(site.id, r), r);
}

/** 연결 시작 — 로그인한 계정만. 이미 있으면 그 주소를 그대로 */
export async function connectTalk(projectId: string, identity: { hash: string; userId: string | null }, origin: string, deps: TalkDeps = {}): Promise<TalkConnectionState> {
  const r = resolveTalk(deps);
  const site = await ownedSite(projectId, identity.hash, r);
  if (!identity.userId) throw new Error("ACCOUNT_LOGIN_REQUIRED");
  const aiOn = await siteAiOn(site.id, r);
  const existing = await r.store.connectionBySite(site.id);
  if (existing) return connectionState(existing, origin, aiOn, r);
  const ring = await r.ring();
  if (!ring) throw new Error("VAULT_UNAVAILABLE");
  const token = toBase64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const connection = await r.store.createConnection({ siteId: site.id, tokenHash: await talkTokenHash(token), tokenSealed: await seal(ring, binding(site.id, "webhook-token"), token) }, r.now());
  return connectionState(connection, origin, aiOn, r);
}

export async function saveTalkKey(projectId: string, ownerHash: string, key: string, origin: string, deps: TalkDeps = {}): Promise<TalkConnectionState> {
  const r = resolveTalk(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  const connection = await r.store.connectionBySite(site.id);
  if (!connection) throw new Error("NOT_CONNECTED");
  const clean = key.trim();
  if (!TALK_KEY_PATTERN.test(clean)) throw new Error("KEY_FORMAT");
  const ring = await r.ring();
  if (!ring) throw new Error("VAULT_UNAVAILABLE");
  const saved = await r.store.updateConnection(connection.id, { keySealed: await seal(ring, binding(site.id, "send-key"), clean), keyState: "ok" }, r.now());
  return connectionState(saved, origin, await siteAiOn(site.id, r), r);
}

/** 연결 끊기 — 받은 톡톡 대화도 함께 지운다(외래 키 cascade) */
export async function disconnectTalk(projectId: string, ownerHash: string, deps: TalkDeps = {}): Promise<TalkConnectionState> {
  const r = resolveTalk(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  const connection = await r.store.connectionBySite(site.id);
  if (connection) await r.store.deleteConnection(connection.id);
  return { connected: false, aiOn: await siteAiOn(site.id, r) };
}

/* ---------- 손님 문의 목록 · 대화 ---------- */
const lastAt = (thread: TalkThread) => [thread.lastInAt, thread.lastOutAt].filter((value): value is string => Boolean(value)).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? thread.createdAt;
/** 손님 이름 대신 쓰는 짧은 표시(대화 번호 앞 네 글자) — 톡톡은 이름을 주지 않는다 */
const labelOf = (thread: TalkThread) => thread.id.replace(/-/g, "").slice(0, 4).toUpperCase();
function itemOf(thread: TalkThread, ref: Pick<OwnerSiteRef, "projectId" | "planId" | "businessName">): TalkInboxItem {
  return { id: thread.id, projectId: ref.projectId, planId: ref.planId ?? "", businessName: ref.businessName, label: labelOf(thread), lastText: thread.lastText ?? "", lastAt: lastAt(thread), answeredAt: thread.answeredAt };
}

/** 이 주인의 모든 홈페이지의 톡톡 대화(받은 말이 있는 것만) — 스위치가 꺼지면 빈 목록 */
export async function listTalkInbox(ownerHash: string, deps: TalkDeps = {}): Promise<TalkInboxItem[]> {
  const r = resolveTalk(deps);
  if (!csTalktalkEnabled(r.env)) return [];
  const refs = await r.sites(ownerHash);
  if (!refs.length) return [];
  const bySite = new Map(refs.map((ref) => [ref.siteId, ref]));
  const threads = await r.store.listThreads([...bySite.keys()]);
  return threads.flatMap((thread) => { const ref = bySite.get(thread.siteId); return ref ? [itemOf(thread, ref)] : []; });
}

/**
 * 한 차례 — 사장님이 마지막으로 답한 말(우리 화면에서 보낸 답 · 파트너센터 상담사 답) 뒤에 손님이 보낸 말 · 그중 AI 에 갈 수 있는 말(안내 뒤에 온 말).
 * 시각이 아니라 말의 순서로 자른다(같은 밀리초 · 서버 시계 차이에 흔들리지 않는다).
 */
export function roundOf(messages: readonly TalkMessage[]) {
  let start = 0;
  messages.forEach((message, index) => { if (message.dir === "out" || message.dir === "partner") start = index + 1; });
  const pending = messages.slice(start).filter((message) => message.dir === "in");
  const eligible = pending.filter((message) => message.aiOk);
  return { pending, eligible, last: eligible.at(-1) ?? null };
}

/**
 * 이 차례에 안내 뒤에 온 손님 말이 있는가 — 있는데 AI 에 갈 글이 없으면 사진 · 스티커처럼 글이 아닌 메시지만 온 것이다('안내 전'이 아니다).
 * 말은 대화마다 최근 200개만 두므로 안내 말이 잘려 없으면 남은 말은 모두 안내 뒤다.
 */
function pendingAfterNotice(thread: TalkThread, messages: readonly TalkMessage[], pending: readonly TalkMessage[]): boolean {
  if (!thread.noticeAt) return false;
  let notice = -1;
  messages.forEach((message, index) => { if (message.dir === "notice") notice = index; });
  return pending.some((message) => messages.indexOf(message) > notice);
}
/** 이번 차례에 AI 를 더 부를 수 있는 수 — 쓰다 끊긴 것도 센다(lib/cs-reply/config.ts attemptsPerLead). 새 차례는 draft.ts 가 잡을 때 1부터 다시 센다 */
const attemptsLeft = (thread: TalkThread) => Math.max(0, CS_REPLY_LIMITS.attemptsPerLead - thread.attempts);
export const regenLeft = (thread: TalkThread) => Math.min(Math.max(0, CS_REPLY_LIMITS.regenPerLead - thread.regenerations), attemptsLeft(thread));

export function talkReplyStateOf(thread: TalkThread, messages: readonly TalkMessage[], now: number, aiOn: boolean): TalkReplyState {
  if (!aiOn) return { kind: "off" };
  if (thread.aiChoice === "refused") return { kind: "refused" };
  if (thread.age === "under14") return { kind: "skipped", why: "minor" };
  const round = roundOf(messages);
  if (!round.pending.length) return { kind: "none" };
  if (!round.last) return { kind: "skipped", why: pendingAfterNotice(thread, messages, round.pending) ? "no_message" : "before_notice" };
  const current = thread.draftUpTo === round.last.id;
  if (current && thread.draftStatus === "skipped") return { kind: "skipped", why: thread.errorCode === "sensitive" ? "sensitive" : "no_message" };
  if (current && thread.draftStatus === "drafting" && thread.leaseUntil && Date.parse(thread.leaseUntil) > now) return { kind: "drafting" };
  if (current && thread.draft && thread.draftStatus !== "none")
    return { kind: "ready", draft: thread.draft, need: thread.need, reasons: thread.reasons as ReplyReason[], unknown: thread.unknown, regenLeft: regenLeft(thread), retryFailed: thread.draftStatus !== "ready" || Boolean(thread.errorCode) };
  if (current && thread.draftStatus === "failed") return { kind: "failed", regenLeft: regenLeft(thread) };
  if (current && attemptsLeft(thread) === 0) return { kind: "failed", regenLeft: 0 };
  return { kind: "pending", stale: Boolean(thread.draft) && !current };
}

export async function ownedThread(projectId: string, ownerHash: string, threadId: string, r: Resolved) {
  const site = await ownedSite(projectId, ownerHash, r);
  const connection = await r.store.connectionBySite(site.id);
  if (!connection) throw new Error("THREAD_NOT_FOUND");
  const thread = await r.store.threadById(threadId, site.id);
  if (!thread || thread.connectionId !== connection.id) throw new Error("THREAD_NOT_FOUND");
  return { site, connection, thread };
}
function viewOf(site: LandingSiteRecord, connection: TalkConnection, thread: TalkThread, messages: readonly TalkMessage[], reply: TalkReplyState): TalkThreadView {
  return {
    thread: { ...itemOf(thread, { projectId: site.projectId, planId: null, businessName: site.draft.businessName }), age: thread.age, refused: thread.aiChoice === "refused" },
    messages: messages.map((message) => ({ id: message.id, dir: message.dir, text: message.text, at: message.createdAt })),
    reply,
    key: connection.keyState,
  };
}

export async function talkThreadView(projectId: string, ownerHash: string, threadId: string, deps: TalkDeps = {}): Promise<TalkThreadView> {
  const r = resolveTalk(deps);
  const { site, connection, thread } = await ownedThread(projectId, ownerHash, threadId, r);
  const messages = await r.store.listMessages(thread.id);
  return viewOf(site, connection, thread, messages, talkReplyStateOf(thread, messages, r.now(), await siteAiOn(site.id, r)));
}

/** [톡톡으로 보내기] — 사장님이 누른 글 그대로 보낸다. 실패는 상태 이름으로 던진다 */
export async function sendTalkReply(projectId: string, ownerHash: string, threadId: string, input: { text: string; edited: boolean }, deps: TalkDeps = {}): Promise<TalkThreadView> {
  const r = resolveTalk(deps);
  const { site, connection, thread } = await ownedThread(projectId, ownerHash, threadId, r);
  const text = input.text.replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error("TEXT_EMPTY");
  if (text.length > TALKTALK_LIMITS.sendChars) throw new Error("TEXT_TOO_LONG");
  if (!connection.keySealed || connection.keyState === "none") throw new Error("KEY_MISSING");
  if (connection.keyState === "invalid") throw new Error("KEY_INVALID");
  const ring = await r.ring();
  if (!ring) throw new Error("VAULT_UNAVAILABLE");
  const key = await open(ring, binding(site.id, "send-key"), connection.keySealed).catch(() => null);
  if (!key) throw new Error("KEY_MISSING");
  const outcome = await r.send({ key, user: thread.user, text });
  const now = r.now();
  if (!outcome.ok) {
    if (outcome.code === "key_invalid") { await r.store.updateConnection(connection.id, { keyState: "invalid" }, now); throw new Error("KEY_INVALID"); }
    console.warn("[cs-talktalk]", JSON.stringify({ event: "send_failed", code: outcome.code }));
    throw new Error(outcome.code === "unknown" ? "SEND_UNKNOWN" : "SEND_FAILED");
  }
  await r.store.addMessage(thread.id, { dir: "out", text, aiOk: false }, now);
  const updated = await r.store.patchOwner(thread.id, site.id, { answeredAt: iso(now), lastOutAt: iso(now), sentAt: iso(now), sentEdited: input.edited }, now) ?? thread;
  const messages = await r.store.listMessages(thread.id);
  return viewOf(site, connection, updated, messages, talkReplyStateOf(updated, messages, now, await siteAiOn(site.id, r)));
}

/** 처리 완료 표시 · 되돌리기 */
export async function markTalkHandled(projectId: string, ownerHash: string, threadId: string, handled: boolean, deps: TalkDeps = {}): Promise<{ answeredAt: string | null }> {
  const r = resolveTalk(deps);
  const { site, thread } = await ownedThread(projectId, ownerHash, threadId, r);
  const now = r.now();
  const updated = await r.store.patchOwner(thread.id, site.id, { answeredAt: handled ? iso(now) : null }, now);
  return { answeredAt: updated?.answeredAt ?? null };
}
