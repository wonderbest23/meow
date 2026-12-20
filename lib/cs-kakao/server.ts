import { open, seal, toBase64, type Binding, type KeyRing } from "../agent/vault-sealed/crypto";
import { connectKeyRingFromEnv } from "../connect/config";
import { CS_REPLY_LIMITS, csReplyEnabled } from "../cs-reply/config";
import type { ReplyReason } from "../cs-reply/copy";
import { defaultReplyStore, type ReplyStore } from "../cs-reply/store";
import type { LandingSiteRecord } from "../landing/domain";
import { getLandingForProject, listOwnerSiteRefs, type OwnerSiteRef } from "../landing/repository";
import { KAKAO_EVENT_NAME, KAKAO_HEADER_NAME, KAKAO_LIMITS, csKakaoEnabled } from "./config";
import { KAKAO_CUSTOMER, KAKAO_UI } from "./copy";
import type { AiChoice, MessageDir, MessageState } from "./events";
import { kakaoSecretHash, kakaoTokenHash } from "./inbound";
import { sendKakaoEvent, type KakaoSendOutcome } from "./send";
import { defaultKakaoStore, type KakaoConnection, type KakaoMessage, type KakaoStore, type KakaoThread, type KeyState } from "./store";

/*
 * 카카오톡 채널 — 사장님 쪽 흐름(길 app/api/projects/[projectId]/kakao/** · 목록 app/api/plan/inquiries). 이 파일은 AI 를 부르지 않는다.
 *   AI 초안 쓰기는 lib/cs-kakao/draft.ts 한 곳(AI 국외 이전 동의 문을 지나는 길에서만 가져온다).
 *   연결: 로그인한 계정만. 받는 주소 열쇠 · 헤더 비밀 값을 새로 만들어 해시와 봉인 사본(CONNECT_VAULT_KEY)만 저장한다. 보내기 키(REST API 키)도 봉인해서만 둔다.
 *     화면 · 응답에는 받는 주소 · 헤더 이름과 값 · 이벤트 이름만(사장님이 챗봇 관리자센터에 붙여넣을 것) — 보내기 키는 다시 보여 주지 않는다.
 *   보내기: 사장님이 [카카오로 보내기]를 눌렀을 때만 Event API 로(lib/cs-kakao/send.ts). 채널 친구가 아닌 손님에게는 부르지 않는다(NOT_FRIEND — 카카오가 보내지 않는다).
 *     한 대화에 보내기는 하나씩(보내기 자리 — 겹친 요청은 SEND_BUSY) · 같은 누름(sendId)의 다시 시도는 다시 보내지 않는다.
 *     보내기 전에 '보내는 중'으로 먼저 적는다. 카카오의 SUCCESS 는 요청 접수일 뿐이라(문서) 그 뒤에도 '보내는 중'으로 두고 taskId 를 남긴다.
 *     이벤트 블록이 우리 스킬을 불러 그 줄을 내줄 때(inbound.ts) '보냄'이 되고 대화도 답한 것으로 적힌다. 2분 넘게 그대로면 화면에 '갔는지 모름'.
 *     이미 '보냄'이거나 아직 기다리는 '보내는 중'인 같은 글은 그 뒤 손님 새 말이 없으면 다시 부르지 않는다(notSent: "repeat").
 *     키 틀림(FAIL appKey · HTTP 401 · 403)은 보낼 때 쓴 키가 지금 저장된 키와 같을 때만 표시한다(그 사이 사장님이 새 키를 넣었으면 덮지 않는다).
 *     보낸 뒤의 기록이 실패해도 던지지 않는다(다시 누르면 손님에게 두 번 간다).
 *   한 '차례' = 사장님이 마지막으로 답한 뒤 손님이 보낸 말들. 새 말이 오면 새 차례로 다시 쓴다(옛 초안은 버린다).
 * 남의 홈페이지 · 대화는 404 와 같다. 손님 글 · 키 · 비밀 값은 기록(로그)에 남기지 않는다.
 */
type Env = Record<string, string | undefined>;
export type KakaoDeps = {
  env?: Env;
  now?: () => number;
  store?: KakaoStore;
  replyStore?: ReplyStore;
  site?: (projectId: string, ownerHash: string) => Promise<LandingSiteRecord | null>;
  sites?: (ownerHash: string) => Promise<OwnerSiteRef[]>;
  ring?: () => Promise<KeyRing | null>;
  send?: (input: { key: string; bot: string; user: string; replyId: string }) => Promise<KakaoSendOutcome>;
};

export type KakaoConnectionState =
  | { connected: false; aiOn: boolean }
  | { connected: true; aiOn: boolean; url: string | null; header: { name: string; value: string } | null; eventName: string; live: boolean; key: KeyState };

export type KakaoReplyState =
  | { kind: "off" }
  | { kind: "none" }
  | { kind: "refused" }
  | { kind: "skipped"; why: "no_consent" | "before_consent" | "sensitive" | "no_message" }
  | { kind: "pending"; stale: boolean }
  | { kind: "drafting" }
  | { kind: "ready"; draft: string; need: "none" | "owner"; reasons: ReplyReason[]; unknown: string[]; regenLeft: number; retryFailed: boolean }
  | { kind: "failed"; regenLeft: number }
  | { kind: "limit" }
  | { kind: "not_published" };

export type KakaoInboxItem = { id: string; projectId: string; planId: string; businessName: string; label: string; lastText: string; lastAt: string; answeredAt: string | null };
export type KakaoThreadView = {
  thread: KakaoInboxItem & { choice: AiChoice; friend: boolean };
  /** state: 보낸 답만 — 보내는 중 · 갔는지 모름(보내는 중이 오래 남은 것 포함) · 보냄 */
  messages: Array<{ id: string; dir: MessageDir; text: string; at: string; state: MessageState }>;
  reply: KakaoReplyState;
  key: KeyState;
  /**
   * 이번 누름은 보내지 않았다 — 'repeat': 같은 글이 이미 보냄이거나 아직 기다리는 보내는 중이고 그 뒤 손님 새 말이 없다(두 번 누름 막기 · 15원 두 번 막기).
   * 화면은 '보냈어요'를 띄우지 않고 한 줄로 알린다(톡톡과 같다)
   */
  notSent?: "repeat";
};

export const iso = (now: number) => new Date(now).toISOString();
const binding = (siteId: string, kind: "webhook-token" | "header-secret" | "rest-key"): Binding => ({ id: siteId, customerId: siteId, site: "kakao", kind });
/** 보내기 키(REST API 키) 모양 — 카카오 디벨로퍼스 앱 키(영문 · 숫자). 공백은 앞뒤만 지운다 */
export const KAKAO_KEY_PATTERN = /^[A-Za-z0-9]{20,64}$/;
export const KAKAO_INBOUND_PATH = "/api/inbound/kakao/";

export function resolveKakao(deps: KakaoDeps) {
  return {
    env: deps.env ?? process.env,
    now: deps.now ?? Date.now,
    store: deps.store ?? defaultKakaoStore(),
    replyStore: deps.replyStore ?? defaultReplyStore(),
    site: deps.site ?? getLandingForProject,
    sites: deps.sites ?? listOwnerSiteRefs,
    ring: deps.ring ?? (() => connectKeyRingFromEnv(deps.env)),
    send: deps.send ?? ((input: { key: string; bot: string; user: string; replyId: string }) => sendKakaoEvent(input, { env: deps.env })),
  };
}
type Resolved = ReturnType<typeof resolveKakao>;

export async function ownedSite(projectId: string, ownerHash: string, r: Resolved) {
  if (!csKakaoEnabled(r.env)) throw new Error("KAKAO_OFF");
  const site = await r.site(projectId, ownerHash).catch((error: unknown) => { if (error instanceof Error && error.message === "PROJECT_NOT_FOUND") return null; throw error; });
  if (!site) throw new Error("PROJECT_NOT_FOUND");
  return site;
}
/** 이 홈페이지의 AI 답 초안이 켜져 있나 — 홈페이지 문의와 같은 스위치(cs_reply_sites) */
export async function siteAiOn(siteId: string, r: Resolved) {
  return csReplyEnabled(r.env) && (await r.replyStore.readSite(siteId))?.enabled === true;
}
const randomToken = () => toBase64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function connectionState(connection: KakaoConnection | null, origin: string, aiOn: boolean, r: Resolved): Promise<KakaoConnectionState> {
  if (!connection) return { connected: false, aiOn };
  const ring = await r.ring();
  const token = ring ? await open(ring, binding(connection.siteId, "webhook-token"), connection.tokenSealed).catch(() => null) : null;
  const secret = ring ? await open(ring, binding(connection.siteId, "header-secret"), connection.secretSealed).catch(() => null) : null;
  return {
    connected: true, aiOn, url: token ? `${origin}${KAKAO_INBOUND_PATH}${token}` : null,
    header: secret ? { name: KAKAO_HEADER_NAME, value: secret } : null, eventName: KAKAO_EVENT_NAME, live: Boolean(connection.lastEventAt), key: connection.keyState,
  };
}

export async function kakaoConnectionState(projectId: string, ownerHash: string, origin: string, deps: KakaoDeps = {}): Promise<KakaoConnectionState> {
  const r = resolveKakao(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  return connectionState(await r.store.connectionBySite(site.id), origin, await siteAiOn(site.id, r), r);
}

/** 연결 시작 — 로그인한 계정만. 이미 있으면 그 주소 · 값을 그대로 */
export async function connectKakao(projectId: string, identity: { hash: string; userId: string | null }, origin: string, deps: KakaoDeps = {}): Promise<KakaoConnectionState> {
  const r = resolveKakao(deps);
  const site = await ownedSite(projectId, identity.hash, r);
  if (!identity.userId) throw new Error("ACCOUNT_LOGIN_REQUIRED");
  const aiOn = await siteAiOn(site.id, r);
  const existing = await r.store.connectionBySite(site.id);
  if (existing) return connectionState(existing, origin, aiOn, r);
  const ring = await r.ring();
  if (!ring) throw new Error("VAULT_UNAVAILABLE");
  const token = randomToken();
  const secret = randomToken();
  const connection = await r.store.createConnection({
    siteId: site.id,
    tokenHash: await kakaoTokenHash(token), tokenSealed: await seal(ring, binding(site.id, "webhook-token"), token),
    secretHash: await kakaoSecretHash(secret), secretSealed: await seal(ring, binding(site.id, "header-secret"), secret),
  }, r.now());
  return connectionState(connection, origin, aiOn, r);
}

export async function saveKakaoKey(projectId: string, ownerHash: string, key: string, origin: string, deps: KakaoDeps = {}): Promise<KakaoConnectionState> {
  const r = resolveKakao(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  const connection = await r.store.connectionBySite(site.id);
  if (!connection) throw new Error("NOT_CONNECTED");
  const clean = key.trim();
  if (!KAKAO_KEY_PATTERN.test(clean)) throw new Error("KEY_FORMAT");
  const ring = await r.ring();
  if (!ring) throw new Error("VAULT_UNAVAILABLE");
  const saved = await r.store.updateConnection(connection.id, { keySealed: await seal(ring, binding(site.id, "rest-key"), clean), keyState: "ok" }, r.now());
  return connectionState(saved, origin, await siteAiOn(site.id, r), r);
}

/** 연결 끊기 — 받은 카카오 대화도 함께 지운다(외래 키 cascade) */
export async function disconnectKakao(projectId: string, ownerHash: string, deps: KakaoDeps = {}): Promise<KakaoConnectionState> {
  const r = resolveKakao(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  const connection = await r.store.connectionBySite(site.id);
  if (connection) await r.store.deleteConnection(connection.id);
  return { connected: false, aiOn: await siteAiOn(site.id, r) };
}

/* ---------- 손님 문의 목록 · 대화 ---------- */
const lastAt = (thread: KakaoThread) => [thread.lastInAt, thread.lastOutAt].filter((value): value is string => Boolean(value)).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? thread.createdAt;
/** 손님 이름 대신 쓰는 짧은 표시(대화 번호 앞 네 글자) — 카카오는 이름을 주지 않는다 */
const labelOf = (thread: KakaoThread) => thread.id.replace(/-/g, "").slice(0, 4).toUpperCase();
function itemOf(thread: KakaoThread, ref: Pick<OwnerSiteRef, "projectId" | "planId" | "businessName">): KakaoInboxItem {
  return { id: thread.id, projectId: ref.projectId, planId: ref.planId ?? "", businessName: ref.businessName, label: labelOf(thread), lastText: thread.lastText ?? "", lastAt: lastAt(thread), answeredAt: thread.answeredAt };
}

/** 이 주인의 모든 홈페이지의 카카오 대화(받은 말이 있는 것만) — 스위치가 꺼지면 빈 목록(표를 읽지 않는다) */
export async function listKakaoInbox(ownerHash: string, deps: KakaoDeps = {}): Promise<KakaoInboxItem[]> {
  const r = resolveKakao(deps);
  if (!csKakaoEnabled(r.env)) return [];
  const refs = await r.sites(ownerHash);
  if (!refs.length) return [];
  const bySite = new Map(refs.map((ref) => [ref.siteId, ref]));
  const threads = await r.store.listThreads([...bySite.keys()]);
  return threads.flatMap((thread) => { const ref = bySite.get(thread.siteId); return ref ? [itemOf(thread, ref)] : []; });
}

/** 한 차례 — 사장님이 마지막으로 보낸 답 뒤에 손님이 보낸 말 · 그중 AI 에 갈 수 있는 말(동의 뒤에 온 글). 말의 순서로 자른다 */
export function roundOf(messages: readonly KakaoMessage[]) {
  let start = 0;
  // 안 간 답(failed)은 답이 아니다
  messages.forEach((message, index) => { if (message.dir === "out" && message.state !== "failed") start = index + 1; });
  const pending = messages.slice(start).filter((message) => message.dir === "in");
  const eligible = pending.filter((message) => message.aiOk);
  return { pending, eligible, last: eligible.at(-1) ?? null };
}
/**
 * 이번 차례에 동의 뒤에 온 손님 말 — 있는데 AI 에 갈 글이 없으면 글이 아닌 메시지(사진 · 파일 · 주소뿐 · 빈 말)이거나,
 * 받을 때 자르기 전 글 전체로 민감하다고 본 글이다(events.ts — 그 글은 이 표시가 아닌 손님 글 그대로 적혀 있다)
 */
const NOT_TEXT: readonly string[] = [KAKAO_UI.noText, KAKAO_UI.photo, KAKAO_CUSTOMER.consentSay];
function afterConsentWhy(messages: readonly KakaoMessage[], pending: readonly KakaoMessage[]): "before_consent" | "no_message" | "sensitive" {
  let consent = -1;
  messages.forEach((message, index) => { if (message.dir === "consent") consent = index; });
  const after = pending.filter((message) => messages.indexOf(message) > consent);
  if (!after.length) return "before_consent";
  return after.some((message) => !NOT_TEXT.includes(message.text)) ? "sensitive" : "no_message";
}
const attemptsLeft = (thread: KakaoThread) => Math.max(0, CS_REPLY_LIMITS.attemptsPerLead - thread.attempts);
export const regenLeft = (thread: KakaoThread) => Math.min(Math.max(0, CS_REPLY_LIMITS.regenPerLead - thread.regenerations), attemptsLeft(thread));

export function kakaoReplyStateOf(thread: KakaoThread, messages: readonly KakaoMessage[], now: number, aiOn: boolean): KakaoReplyState {
  if (!aiOn) return { kind: "off" };
  if (thread.aiChoice === "refused") return { kind: "refused" };
  const round = roundOf(messages);
  if (!round.pending.length) return { kind: "none" };
  if (thread.aiChoice !== "consented") return { kind: "skipped", why: "no_consent" };
  if (!round.last) return { kind: "skipped", why: afterConsentWhy(messages, round.pending) };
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
/** 보내는 중으로 적힌 채 2분(카카오가 그리러 오기를 기다리는 시간)이 지난 답 — 갔는지 모름으로 보인다 */
const shownState = (message: KakaoMessage, now: number): MessageState =>
  message.state === "sending" && Date.parse(message.createdAt) + KAKAO_LIMITS.confirmMs < now ? "unknown" : message.state;
function viewOf(site: LandingSiteRecord, connection: KakaoConnection, thread: KakaoThread, messages: readonly KakaoMessage[], reply: KakaoReplyState, now: number): KakaoThreadView {
  return {
    thread: { ...itemOf(thread, { projectId: site.projectId, planId: null, businessName: site.draft.businessName }), choice: thread.aiChoice, friend: thread.friend },
    // 안 간 답(지우지 못한 줄)은 보이지 않는다
    messages: messages.filter((message) => message.state !== "failed").map((message) => ({ id: message.id, dir: message.dir, text: message.text, at: message.createdAt, state: shownState(message, now) })),
    reply,
    key: connection.keyState,
  };
}

export async function kakaoThreadView(projectId: string, ownerHash: string, threadId: string, deps: KakaoDeps = {}): Promise<KakaoThreadView> {
  const r = resolveKakao(deps);
  const { site, connection, thread } = await ownedThread(projectId, ownerHash, threadId, r);
  const messages = await r.store.listMessages(thread.id);
  const now = r.now();
  return viewOf(site, connection, thread, messages, kakaoReplyStateOf(thread, messages, now, await siteAiOn(site.id, r)), now);
}

const FAIL_CODE: Record<Exclude<KakaoSendOutcome, { ok: true }>["code"], string> = { key_invalid: "KEY_INVALID", wallet: "WALLET", setup: "SETUP", failed: "SEND_FAILED", unknown: "SEND_UNKNOWN" };

/**
 * [카카오로 보내기] — 사장님이 누른 글 그대로. 실패는 상태 이름으로 던진다.
 * sendId: 사장님의 한 누름(화면이 만든다). 같은 누름의 다시 시도(끊긴 요청)는 보내지 않고 대화를 돌려준다.
 */
export async function sendKakaoReply(projectId: string, ownerHash: string, threadId: string, input: { text: string; edited: boolean; sendId?: string }, deps: KakaoDeps = {}): Promise<KakaoThreadView> {
  const r = resolveKakao(deps);
  const { site, connection, thread } = await ownedThread(projectId, ownerHash, threadId, r);
  const text = input.text.replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error("TEXT_EMPTY");
  if (text.length > KAKAO_LIMITS.sendChars) throw new Error("TEXT_TOO_LONG");
  if (!connection.keySealed || connection.keyState === "none") throw new Error("KEY_MISSING");
  if (connection.keyState === "invalid") throw new Error("KEY_INVALID");
  // 채널 친구가 아닌 손님 — 카카오가 보내지 않는다(Event API 는 채널을 추가한 손님에게만). 부르지 않는다
  if (!thread.friend) throw new Error("NOT_FRIEND");
  if (!connection.botId) throw new Error("SETUP");
  const ring = await r.ring();
  if (!ring) throw new Error("VAULT_UNAVAILABLE");
  const key = await open(ring, binding(site.id, "rest-key"), connection.keySealed).catch(() => null);
  if (!key) throw new Error("KEY_MISSING");
  const started = r.now();
  // 한 대화에 보내기는 하나씩 — 두 탭 · 두 기기 · 다시 시도가 겹치면 먼저 잡은 요청만 보낸다
  const until = iso(started + KAKAO_LIMITS.sendLeaseMs);
  if (!(await r.store.claimSend(thread.id, site.id, until, started))) throw new Error("SEND_BUSY");
  try {
    const before = await r.store.listMessages(thread.id);
    const finish = async (messages: readonly KakaoMessage[], at: number) => viewOf(site, connection, thread, messages, kakaoReplyStateOf(thread, messages, at, await siteAiOn(site.id, r)), at);
    // 같은 누름(sendId)의 다시 시도 — 다시 보내지 않는다(갔는지 모름으로 끝난 누름이면 그 한 줄을 그대로)
    const same = input.sendId === undefined ? undefined : before.find((message) => message.sendId === input.sendId);
    if (same) {
      if (same.state === "unknown") throw new Error("SEND_UNKNOWN");
      if (same.state === "failed") throw new Error("SEND_FAILED");
      return finish(before, started);
    }
    // 번호 없는 두 번 누름 · 다른 누름의 같은 글 — 이미 보냄이거나 아직 기다리는 보내는 중이고 그 뒤 손님 새 말이 없으면 다시 부르지 않는다(시간 창이 아니라 '이미 보냄'이 기준)
    const sameText = (message: KakaoMessage, index: number) => message.dir === "out" && message.text === text && !before.slice(index + 1).some((later) => later.dir === "in");
    const fresh = (message: KakaoMessage) => Date.parse(message.createdAt) + KAKAO_LIMITS.confirmMs >= started;
    const repeat = before.some((message, index) => sameText(message, index) && (message.state === "done" || (message.state === "sending" && fresh(message))));
    if (repeat) return { ...(await finish(before, started)), notSent: "repeat" };
    // 2분 안의 '갔는지 모름'인 같은 글 — 아직 손님에게 닿는 중일 수 있다. 다시 부르지 않는다(두 번 나가지 않게 — 대조 #966 2차 b3). 2분이 지나면 다시 보낼 수 있다
    if (before.some((message, index) => sameText(message, index) && message.state === "unknown" && fresh(message))) throw new Error("SEND_UNKNOWN");
    // 보내기 전에 먼저 적는다 — 이벤트 블록이 우리 스킬을 부를 때 이 줄을 내준다(적지 못하면 보내지 않는다)
    const pending = await r.store.addMessage(thread.id, { dir: "out", text, aiOk: false, state: "sending", sendId: input.sendId ?? null }, started);
    const outcome = await r.send({ key, bot: connection.botId, user: thread.user, replyId: pending.id });
    const now = r.now();
    if (!outcome.ok) {
      if (outcome.code === "unknown") {
        // 갔는지 모름 — 아직 '보내는 중'일 때만 그렇게 바꾼다. 그 사이 카카오가 그 답을 그리러 왔으면(보냄 — 대화도 그때 답한 것으로 적혔다) 보낸 것으로 끝낸다
        const marked = await r.store.setMessageState(pending.id, thread.id, "unknown", ["sending"]).catch(() => true);
        const settled = marked ? null : await r.store.messageById(thread.id, pending.id).catch(() => null);
        if (settled?.state !== "done") {
          console.warn("[cs-kakao]", JSON.stringify({ event: "send_failed", code: outcome.code }));
          throw new Error("SEND_UNKNOWN");
        }
      } else {
        // 확실히 안 감 — 보내는 중인 줄을 지운다. 지우지 못하면 '안 감'(failed)으로 — 화면 · 차례 · 보관에서 없는 것과 같다
        const deleted = await r.store.deleteSendingMessage(pending.id, thread.id).then(() => true).catch(() => false);
        if (!deleted) await r.store.setMessageState(pending.id, thread.id, "failed", ["sending"]).catch(() => false);
        // 키 틀림 — 보낼 때 쓴 키가 지금 저장된 키와 같을 때만 '다시 넣기'로(그 사이 새 키를 넣었으면 덮지 않는다)
        if (outcome.code === "key_invalid") {
          const current = await r.store.connectionBySite(site.id).catch(() => null);
          if (current && JSON.stringify(current.keySealed) === JSON.stringify(connection.keySealed)) await r.store.updateConnection(connection.id, { keyState: "invalid" }, now).catch(() => null);
        }
        console.warn("[cs-kakao]", JSON.stringify({ event: "send_failed", code: outcome.code }));
        throw new Error(FAIL_CODE[outcome.code]);
      }
    } else {
      // 카카오가 접수했다 — '보내는 중' 그대로(우리 스킬이 그 답을 내줄 때 보냄 · 답함). 여기부터 기록이 실패해도 던지지 않는다(다시 누르면 손님에게 두 번 간다)
      if (outcome.taskId) await r.store.setMessageTask(pending.id, thread.id, outcome.taskId).catch(() => null);
      await r.store.patchOwner(thread.id, site.id, { sentAt: iso(now), sentEdited: input.edited }, now).catch(() => null);
    }
    const updated = await r.store.threadById(thread.id, site.id).catch(() => null) ?? thread;
    const messages = await r.store.listMessages(thread.id).catch(() => null) ?? [...before, pending];
    const aiOn = await siteAiOn(site.id, r).catch(() => false);
    return viewOf(site, connection, updated, messages, kakaoReplyStateOf(updated, messages, now, aiOn), now);
  } finally {
    await r.store.releaseSend(thread.id, until).catch(() => null);
  }
}

/** 처리 완료 표시 · 되돌리기 */
export async function markKakaoHandled(projectId: string, ownerHash: string, threadId: string, handled: boolean, deps: KakaoDeps = {}): Promise<{ answeredAt: string | null }> {
  const r = resolveKakao(deps);
  const { site, thread } = await ownedThread(projectId, ownerHash, threadId, r);
  const now = r.now();
  const updated = await r.store.patchOwner(thread.id, site.id, { answeredAt: handled ? iso(now) : null }, now);
  return { answeredAt: updated?.answeredAt ?? null };
}
