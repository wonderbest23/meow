import { maskPii, maskPiiNumbers } from "./pii";
import { answerShown, cleanThinking, THINKING_LIMITS, thinkingDone, thinkingSee, thinkingStart, type TalkThinking } from "./thinking";
import { TALK_MESSAGES, type TalkCard, type TalkEvent, type TalkMessage, type TalkReply } from "./protocol";
import { TALK_SEQ_LIMIT, talkSeqEnabled, type TalkAccepted, type TalkPageQuery, type TalkPrior } from "./seq";
import { cleanTalkCard, TALK_KEEP } from "./storage";
import { talkAnswerId } from "./history-sync";
import { talkStreamText } from "./stream-events";
import { isSilentAnswer } from "./no-reply";
import { visibleAt } from "../visibility/hidden-before";
import { cleanAgain, cleanQueued, QUEUED_META_BYTES, type TalkAgain, type TalkQueued } from "./work-line-keep";
import { cleanSearchQuery, searchSnippet, TALK_SEARCH } from "./search";

/*
 * 자율 채팅 대화 기록 — 서버 저장(표 talk_threads · talk_messages, 마이그레이션 20261205130000_talk_history.sql).
 * 기기 저장(lib/talk/storage.ts)은 그대로 두고, 서버 기록을 더한다: 다른 기기 · 끊긴 답 이어 받기 · 읽은 위치.
 *   켜기     TALK_HISTORY_ENABLED=1 일 때만 서버에 쓴다. 꺼져 있거나 표가 없으면 아무것도 하지 않고(null) 지금처럼 기기 저장만.
 *   대화     계정(owner_hash) × 사업(plan_key — 사업이 생기기 전은 'new'). 사업이 생기면 'new' 대화가 그 사업으로 옮겨 간다(adopt).
 *   말       화면이 붙인 말 번호(clientMsgId)가 계정 안에서 하나뿐 — 같은 말을 두 번 보내도 한 줄. AI 답의 번호는 '<손님 말 번호>-a'.
 *            seq 는 서버가 매기는 순서 번호(늘어나기만 한다). 상태: sending(AI 답이 만들어지는 중) · received(손님 말) · cut(끊김) · done(완료).
 *   가리기   적기 전에 손님 말은 maskPii(주민등록번호 · 카드 번호 · 비밀번호 모양), 오늘창업 말 · 카드 글은 번호 모양만 가린다(lib/talk/pii.ts).
 *   상한     말 글 12,000자 · 카드 64KB(넘으면 카드 없이 글만) · 보기 칩 5개 · 대화당 말 200개(넘으면 오래된 것부터 지운다) · 한 번에 올리는 말 200개.
 *   보관     마지막 말 뒤 180일 지난 대화는 지운다(새 차례를 적을 때 가끔 · 표 전체에서). 회원 탈퇴 때는 그 계정 줄을 모두 지운다.
 * 저장소: TalkHistoryStore — 메모리(시험 · 개발) · Supabase(lib/talk/history-supabase.ts). 문지기는 /api/talk · /api/talk/history 가 talkGate 로.
 * 규칙 시험: scripts/talk-history.test.ts
 */
export const TALK_HISTORY_ENV = "TALK_HISTORY_ENABLED";
export const TALK_HISTORY_LIMITS = { text: 12_000, cardsBytes: 64_000, choices: 5, choice: 60, perThread: TALK_KEEP, upload: TALK_KEEP, keepDays: 180, staleSendingMs: 3 * 60_000, pruneChance: 0.02 } as const;
/** 기기 말을 올릴 때 대화의 가장 새 말보다 이만큼 넘게 오래된 말은 새 줄로 만들지 않는다(덜어 낸 옛 말이 맨 끝에 살아나지 않게 — upload). 상한에 닿은 대화는 덜어 낸 경계보다 앞선 줄도(12차) */
export const TALK_UPLOAD_BEHIND_MS = 6 * 60 * 60 * 1000;
export const talkHistoryEnabled = (env: Record<string, string | undefined> = process.env) => env[TALK_HISTORY_ENV]?.trim() === "1";
/** 사업이 생기기 전의 대화 자리 */
export const NEW_THREAD = "new";
export const planKeyOf = (planId: string | null | undefined) => (planId && planId.trim() ? planId : NEW_THREAD);
/** AI 답의 말 번호 — 손님 말 번호에 붙인다(화면도 같은 함수를 쓴다) */
export { talkAnswerId };

export type TalkHistoryRole = "user" | "assistant";
export type TalkHistoryKind = "said" | "answer" | "report" | "server";
export type TalkHistoryStatus = "sending" | "received" | "cut" | "done";
export type TalkHistoryMeta = { replyTo?: TalkReply; report?: { runId: string }; /** 앞 차례 보기 칩을 눌러 보낸 말(lib/talk/seq.ts) */ context?: { kind: "choice"; index: number }; /** AI 답의 생각하는 중 덩어리(lib/talk/thinking.ts) — 있는 meta 칸에 넣는다(표는 그대로) */ thinking?: TalkThinking; /** 다음 말 제안(AI 답에만 — lib/talk/next-say.ts). 있는 meta 칸에 넣는다(표는 그대로) */ next?: string[]; /** 줄 세웠던 부탁을 앞 일이 끝난 뒤 다시 보낸 숨은 차례 — 처음 보낸 말 번호 + 다시 보낸 항목 열쇠(lib/talk/tools.ts WORK_ONE_AT_A_TIME.queued) */ again?: TalkAgain; /** 이 말에서 줄 선 부탁들 — 앱을 닫았다 열어도 줄이 남게(lib/talk/work-line-keep.ts) */ queued?: TalkQueued[] };
export type TalkHistoryRow = { seq: number; clientMsgId: string; role: TalkHistoryRole; kind: TalkHistoryKind; status: TalkHistoryStatus; text: string; cards: TalkCard[] | null; choices: string[] | null; meta: TalkHistoryMeta | null; at: string };
export type TalkHistoryPut = Omit<TalkHistoryRow, "seq">;
export type TalkHistoryChange = Partial<Pick<TalkHistoryRow, "status" | "text" | "cards" | "choices" | "meta">>;

/** 저장소 — 모든 일은 계정(ownerHash) 안에서만. 남의 대화 · 남의 말은 읽지도 바꾸지도 못한다 */
export interface TalkHistoryStore {
  /** 그 대화의 말(순서 번호 차례) · 읽은 위치. 대화가 없으면 빈 목록 */
  list(ownerHash: string, planKey: string, after?: number): Promise<{ rows: TalkHistoryRow[]; readSeq: number; lastSeq: number }>;
  /** 새 말이면 넣고(대화가 없으면 만든다), 같은 번호가 이미 있으면 그대로 둔다 — 그 줄과 새로 넣었는지 */
  put(ownerHash: string, planKey: string, row: TalkHistoryPut): Promise<{ row: TalkHistoryRow; created: boolean }>;
  /** 있는 말을 바꾼다(AI 답 끝 · 카드 상태). 없으면 null */
  update(ownerHash: string, clientMsgId: string, change: TalkHistoryChange): Promise<TalkHistoryRow | null>;
  /** 'new' 대화가 사업 대화가 됐다 */
  adopt(ownerHash: string, fromKey: string, toKey: string): Promise<void>;
  /** 고른 말 뒤의 말을 지운다(고른 말은 남는다). 지운 수 */
  rewind(ownerHash: string, planKey: string, clientMsgId: string): Promise<number>;
  /** 대화 하나를 통째로 지운다. 지운 말 수. keepBefore: 그 시각 전 말(숨긴 말)은 남긴다 — 남은 말이 있으면 대화도 남는다 */
  clear(ownerHash: string, planKey: string, keepBefore?: Date | null): Promise<number>;
  markRead(ownerHash: string, planKey: string, seq: number): Promise<void>;
  /** 대화당 말을 keep 개만 남긴다(오래된 것부터 지운다). 지운 수 */
  trim(ownerHash: string, planKey: string, keep: number): Promise<number>;
  /** before 뒤로 말이 없는 대화를 지운다(모든 계정). 지운 대화 수 */
  prune(before: Date): Promise<number>;
  /** 회원 탈퇴 — 그 계정의 대화 · 말을 모두 지운다. 지운 줄 수. keepBefore: '대화 기록 지우기'가 숨긴 말(그 시각 전)은 남긴다(탈퇴는 넘기지 않는다) */
  removeOwner(ownerHash: string, keepBefore?: Date | null): Promise<number>;
  /* ── 번호 · 이어 받기(lib/talk/seq.ts — TALK_SEQ_ENABLED 일 때만 부른다) ── */
  /** 말 번호로 한 줄 + 같은 대화의 바로 앞 말 번호(없으면 0) */
  find(ownerHash: string, clientMsgId: string): Promise<{ row: TalkHistoryRow; prevSeq: number } | null>;
  /** afterSeq 뒤 · beforeSeq 앞 · 아니면 처음부터 limit 개(번호 차례) + 대화 요약 */
  page(ownerHash: string, planKey: string, query: TalkPageQuery): Promise<TalkPage>;
  /** 되감기 — 그 대화에 만드는 중인 답(staleMs 안)이 있으면 rewind_in_progress, 대상이 그 대화에 없으면 conflict. 되감으면 logEpoch +1 · rewindFloorSeq = 대상 번호 */
  rewindTo(ownerHash: string, planKey: string, clientMsgId: string, staleAfter: Date): Promise<TalkRewind>;
  /* ── 찾기 · 다른 화면 결과 알림(lib/talk/search.ts · lib/talk/away-notice.ts) ── */
  /** 글에 찾는 말(text — 큰 · 작은 글자 가리지 않음)이 든 말 — 숨은 결과 차례(report) · 만드는 중 답(sending) · since 전 말은 빼고, 새것 먼저 limit 개 + 그 말의 대화(planKey) */
  search(ownerHash: string, query: TalkSearchQuery): Promise<TalkHistoryHit[]>;
  /** 서버가 적은 오늘창업 말(kind server · 말 번호가 prefix 로 시작) 중 after 뒤 · since 뒤 것 — 오래된 것 먼저 limit 개 + planKey */
  posted(ownerHash: string, query: TalkPostedQuery): Promise<TalkHistoryHit[]>;
}
export type TalkHistoryHit = TalkHistoryRow & { planKey: string };
export type TalkSearchQuery = { text: string; limit: number; since?: Date | null };
export type TalkPostedQuery = { after: Date; prefix: string; limit: number; since?: Date | null };
export type TalkPage = { rows: TalkHistoryRow[]; readSeq: number; lastSeq: number; headSeq: number; hasMore: boolean; logEpoch: number; rewindFloorSeq: number };
export type TalkRewind = { ok: true; removed: number } | { ok: false; code: "rewind_in_progress" | "conflict" };

/* ───────── 가리기 · 상한 ───────── */
const KEEP_AS_IS = new Set(["id", "runId", "href", "startUrl", "boardId", "planId", "recipeId", "kind", "what", "status", "tone", "app"]);
function maskDeep(value: unknown, key = ""): unknown {
  if (typeof value === "string") return KEEP_AS_IS.has(key) ? value : maskPiiNumbers(value);
  if (Array.isArray(value)) return value.map((item) => maskDeep(item));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, maskDeep(item, name)]));
  return value;
}
function safeCards(cards: TalkCard[] | null | undefined): TalkCard[] | null {
  const clean = (cards ?? []).map((card) => cleanTalkCard(maskDeep(card))).filter((card): card is TalkCard => Boolean(card)).slice(0, 4);
  if (!clean.length) return null;
  return new TextEncoder().encode(JSON.stringify(clean)).length <= TALK_HISTORY_LIMITS.cardsBytes ? clean : null;
}
const safeChoices = (choices: string[] | null | undefined) => { const clean = (choices ?? []).filter((item) => typeof item === "string" && item.trim()).map((item) => maskPii(item).slice(0, TALK_HISTORY_LIMITS.choice)).slice(0, TALK_HISTORY_LIMITS.choices); return clean.length ? clean : null; };
const safeText = (text: string, role: TalkHistoryRole) => (role === "user" ? maskPii(text) : maskPiiNumbers(text)).slice(0, TALK_HISTORY_LIMITS.text);
function safeMeta(meta: TalkHistoryMeta | null | undefined): TalkHistoryMeta | null {
  const replyTo = meta?.replyTo && typeof meta.replyTo.text === "string" && meta.replyTo.text.trim() ? { text: maskPii(meta.replyTo.text).slice(0, 200), role: meta.replyTo.role === "user" ? "user" as const : "assistant" as const } : null;
  const report = meta?.report && /^[A-Za-z0-9_-]{1,80}$/.test(meta.report.runId) ? { runId: meta.report.runId } : null;
  const context = meta?.context?.kind === "choice" && Number.isInteger(meta.context.index) && meta.context.index >= 0 && meta.context.index < 6 ? { kind: "choice" as const, index: meta.context.index } : null;
  // 생각하는 중 덩어리 — 줄 글은 다시 거르고(주소 · 비밀 값 · 오류 원문 없음) DB 칸(2048바이트)에 들게 줄인다
  const thinking = meta?.thinking ? cleanThinking(meta.thinking, THINKING_LIMITS.metaBytes) : null;
  const again = cleanAgain(meta?.again);
  const base = { ...(replyTo ? { replyTo } : {}), ...(report ? { report } : {}), ...(context ? { context } : {}), ...(thinking ? { thinking } : {}), ...(again ? { again } : {}) };
  // 다음 말 제안 — 보기 칩과 같은 거름(가리기 · 길이 · 셋까지), DB 칸(2048바이트)에 남는 자리가 있을 때만
  const next = safeChoices(meta?.next)?.slice(0, 3) ?? null;
  const rest = next && new TextEncoder().encode(JSON.stringify({ ...base, next })).length <= QUEUED_META_BYTES ? { ...base, next } : base;
  // 이 말에서 줄 선 부탁들 — 글은 가리고, DB 칸(2048바이트)의 남은 자리에 맞춘다(lib/talk/work-line-keep.ts)
  const queued = cleanQueued(meta?.queued, maskPii, QUEUED_META_BYTES - new TextEncoder().encode(JSON.stringify(rest)).length);
  return Object.keys(rest).length || queued.length ? { ...rest, ...(queued.length ? { queued } : {}) } : null;
}
const CLIENT_ID = /^[A-Za-z0-9_-]{1,100}$/;
/** 서버에 적기 전에 반드시 거친다 — 가리기 · 길이 · 모양. 모양이 틀린 말은 null(적지 않는다) */
export function safeTalkRow(row: TalkHistoryPut): TalkHistoryPut | null {
  if (!CLIENT_ID.test(row.clientMsgId) || (row.role !== "user" && row.role !== "assistant")) return null;
  return { ...row, text: safeText(row.text ?? "", row.role), cards: safeCards(row.cards), choices: safeChoices(row.choices), meta: safeMeta(row.meta) };
}
function safeChange(change: TalkHistoryChange, role: TalkHistoryRole): TalkHistoryChange {
  return { ...(change.status ? { status: change.status } : {}), ...(change.text !== undefined ? { text: safeText(change.text, role) } : {}), ...("cards" in change ? { cards: safeCards(change.cards) } : {}), ...("choices" in change ? { choices: safeChoices(change.choices) } : {}), ...("meta" in change ? { meta: safeMeta(change.meta) } : {}) };
}

/* ───────── 서버 기록 ↔ 화면의 말 ───────── */
/** 서버 기록 한 줄을 화면의 말로 — 오래 '보내는 중'인 답(서버가 중간에 멈춤)은 끊김으로 본다 */
export function rowToMessage(row: TalkHistoryRow, now = Date.now(), withSeq = talkSeqEnabled()): TalkMessage {
  const at = Date.parse(row.at) || now;
  const cut = row.status === "cut" || (row.status === "sending" && now - at > TALK_HISTORY_LIMITS.staleSendingMs);
  const empty = !row.text.trim() && !row.cards?.length;
  const thinking = row.role === "assistant" && row.meta?.thinking ? cleanThinking(row.meta.thinking, THINKING_LIMITS.metaBytes) : null;
  return {
    // 글 없이 끊긴 답은 화면이 지금 쓰는 실패 한 줄과 같게(빈 말풍선은 기록에서 버려진다)
    id: row.clientMsgId, role: row.role, text: row.role === "assistant" && cut && empty ? TALK_MESSAGES.failed : row.text, at,
    ...(row.cards?.length ? { cards: row.cards } : {}), ...(row.choices?.length ? { choices: row.choices } : {}),
    ...(row.role === "assistant" && row.meta?.next?.length ? { next: row.meta.next } : {}),
    ...(row.role === "assistant" && cut ? (empty ? { failed: true } : { cut: true }) : {}),
    ...(row.kind === "report" && row.meta?.report ? { report: row.meta.report } : {}),
    ...(row.role === "user" && row.meta?.again ? { again: row.meta.again } : {}),
    ...(row.role === "user" && row.meta?.queued?.length ? { queued: row.meta.queued } : {}),
    ...(row.meta?.replyTo ? { replyTo: row.meta.replyTo } : {}),
    // 생각하는 중 덩어리 — 다시 열어도 남는다(AI 답에만)
    ...(thinking ? { thinking } : {}),
    // 서버 번호는 대화 번호를 켰을 때만 싣는다(TALK_SEQ_ENABLED — 꺼져 있으면 지금과 같은 모양)
    ...(row.seq > 0 && withSeq ? { seq: row.seq } : {}),
  };
}
/** 기기에만 있는 말을 서버 기록으로 — 보내지 못한 말(sendError)은 올리지 않는다(서버도 AI 도 본 적이 없다) */
export function messageToRow(message: TalkMessage): TalkHistoryPut | null {
  // 할 말 없는 답('(답장 없음)' · 빈 글)은 올리지 않는다(lib/talk/no-reply.ts)
  if (message.sendError || !CLIENT_ID.test(message.id) || isSilentAnswer(message)) return null;
  const kind: TalkHistoryKind = message.role === "user" ? (message.report ? "report" : "said") : message.id.endsWith("-a") ? "answer" : "server";
  const status: TalkHistoryStatus = message.role === "user" ? "received" : message.failed || message.cut ? "cut" : "done";
  return { clientMsgId: message.id, role: message.role, kind, status, text: message.text, cards: message.cards ?? null, choices: message.choices ?? null, meta: { ...(message.replyTo ? { replyTo: message.replyTo } : {}), ...(message.report ? { report: message.report } : {}), ...(message.role === "assistant" && message.thinking ? { thinking: message.thinking } : {}), ...(message.role === "assistant" && message.next?.length ? { next: message.next } : {}), ...(message.role === "user" && message.again ? { again: message.again } : {}), ...(message.role === "user" && message.queued?.length ? { queued: message.queued } : {}) }, at: new Date(Number.isFinite(message.at) ? message.at : Date.now()).toISOString() };
}

/* ───────── 메모리 저장소(시험 · 개발) ───────── */
type MemoryThread = { id: number; ownerHash: string; planKey: string; readSeq: number; lastSeq: number; updatedAt: number; logEpoch?: number; rewindFloorSeq?: number };
export class MemoryTalkHistoryStore implements TalkHistoryStore {
  private threads: MemoryThread[] = [];
  private rows: Array<TalkHistoryRow & { ownerHash: string; threadId: number }> = [];
  private seq = 0;
  private threadIds = 0;
  constructor(private readonly now: () => number = Date.now) {}
  private thread(ownerHash: string, planKey: string) { return this.threads.find((item) => item.ownerHash === ownerHash && item.planKey === planKey); }
  private plain = ({ ownerHash: _owner, threadId: _thread, ...row }: TalkHistoryRow & { ownerHash: string; threadId: number }): TalkHistoryRow => structuredClone(row);
  async list(ownerHash: string, planKey: string, after = 0) {
    const thread = this.thread(ownerHash, planKey);
    if (!thread) return { rows: [], readSeq: 0, lastSeq: 0 };
    return { rows: this.rows.filter((row) => row.threadId === thread.id && row.seq > after).sort((a, b) => a.seq - b.seq).map(this.plain), readSeq: thread.readSeq, lastSeq: thread.lastSeq };
  }
  async put(ownerHash: string, planKey: string, row: TalkHistoryPut) {
    const existing = this.rows.find((item) => item.ownerHash === ownerHash && item.clientMsgId === row.clientMsgId);
    if (existing) return { row: this.plain(existing), created: false };
    let thread = this.thread(ownerHash, planKey);
    if (!thread) { thread = { id: ++this.threadIds, ownerHash, planKey, readSeq: 0, lastSeq: 0, updatedAt: this.now() }; this.threads.push(thread); }
    const saved = { ...structuredClone(row), seq: ++this.seq, ownerHash, threadId: thread.id };
    this.rows.push(saved);
    thread.lastSeq = saved.seq; thread.updatedAt = this.now();
    return { row: this.plain(saved), created: true };
  }
  async update(ownerHash: string, clientMsgId: string, change: TalkHistoryChange) {
    const row = this.rows.find((item) => item.ownerHash === ownerHash && item.clientMsgId === clientMsgId);
    if (!row) return null;
    Object.assign(row, structuredClone(change));
    const thread = this.threads.find((item) => item.id === row.threadId);
    if (thread) thread.updatedAt = this.now();
    return this.plain(row);
  }
  async adopt(ownerHash: string, fromKey: string, toKey: string) {
    const from = this.thread(ownerHash, fromKey);
    if (!from || fromKey === toKey) return;
    const to = this.thread(ownerHash, toKey);
    if (!to) { from.planKey = toKey; return; }
    for (const row of this.rows) if (row.threadId === from.id) row.threadId = to.id;
    to.lastSeq = Math.max(to.lastSeq, from.lastSeq); to.updatedAt = this.now();
    this.threads = this.threads.filter((item) => item !== from);
  }
  async rewind(ownerHash: string, planKey: string, clientMsgId: string) {
    const thread = this.thread(ownerHash, planKey), target = this.rows.find((item) => item.ownerHash === ownerHash && item.clientMsgId === clientMsgId);
    if (!thread || !target || target.threadId !== thread.id) return 0;
    const before = this.rows.length;
    this.rows = this.rows.filter((row) => !(row.threadId === thread.id && row.seq > target.seq));
    return before - this.rows.length;
  }
  async clear(ownerHash: string, planKey: string, keepBefore?: Date | null) {
    const thread = this.thread(ownerHash, planKey);
    if (!thread) return 0;
    const before = this.rows.length;
    this.rows = this.rows.filter((row) => row.threadId !== thread.id || !visibleAt(row.at, keepBefore ?? null));
    if (!this.rows.some((row) => row.threadId === thread.id)) this.threads = this.threads.filter((item) => item !== thread);
    return before - this.rows.length;
  }
  async markRead(ownerHash: string, planKey: string, seq: number) { const thread = this.thread(ownerHash, planKey); if (thread && seq > thread.readSeq) thread.readSeq = Math.min(seq, thread.lastSeq); }
  async trim(ownerHash: string, planKey: string, keep: number) {
    const thread = this.thread(ownerHash, planKey);
    if (!thread) return 0;
    const mine = this.rows.filter((row) => row.threadId === thread.id).sort((a, b) => b.seq - a.seq);
    const drop = new Set(mine.slice(keep));
    this.rows = this.rows.filter((row) => !drop.has(row));
    return drop.size;
  }
  async prune(before: Date) {
    const old = this.threads.filter((item) => item.updatedAt < before.getTime());
    const ids = new Set(old.map((item) => item.id));
    this.rows = this.rows.filter((row) => !ids.has(row.threadId));
    this.threads = this.threads.filter((item) => !ids.has(item.id));
    return old.length;
  }
  async removeOwner(ownerHash: string, keepBefore?: Date | null) {
    const before = this.rows.length + this.threads.length;
    this.rows = this.rows.filter((row) => row.ownerHash !== ownerHash || !visibleAt(row.at, keepBefore ?? null));
    this.threads = this.threads.filter((item) => item.ownerHash !== ownerHash || this.rows.some((row) => row.threadId === item.id));
    return before - this.rows.length - this.threads.length;
  }
  async find(ownerHash: string, clientMsgId: string) {
    const row = this.rows.find((item) => item.ownerHash === ownerHash && item.clientMsgId === clientMsgId);
    if (!row) return null;
    const prevSeq = Math.max(0, ...this.rows.filter((item) => item.threadId === row.threadId && item.seq < row.seq).map((item) => item.seq));
    return { row: this.plain(row), prevSeq };
  }
  async page(ownerHash: string, planKey: string, query: TalkPageQuery): Promise<TalkPage> {
    const thread = this.thread(ownerHash, planKey);
    if (!thread) return { rows: [], readSeq: 0, lastSeq: 0, headSeq: 0, hasMore: false, logEpoch: 1, rewindFloorSeq: 0 };
    const mine = this.rows.filter((row) => row.threadId === thread.id).sort((a, b) => a.seq - b.seq);
    const limit = query.limit ?? TALK_SEQ_LIMIT * 4;
    let picked: typeof mine, hasMore: boolean;
    if (query.beforeSeq !== undefined) { const older = mine.filter((row) => row.seq < query.beforeSeq!); picked = older.slice(-limit); hasMore = older.length > picked.length; }
    else { const newer = mine.filter((row) => row.seq > (query.afterSeq ?? 0)); picked = newer.slice(0, limit); hasMore = newer.length > picked.length; }
    return { rows: picked.map(this.plain), readSeq: thread.readSeq, lastSeq: thread.lastSeq, headSeq: mine.at(-1)?.seq ?? 0, hasMore, logEpoch: thread.logEpoch ?? 1, rewindFloorSeq: thread.rewindFloorSeq ?? 0 };
  }
  async rewindTo(ownerHash: string, planKey: string, clientMsgId: string, staleAfter: Date): Promise<TalkRewind> {
    const thread = this.thread(ownerHash, planKey);
    if (!thread) return { ok: false, code: "conflict" };
    if (this.rows.some((row) => row.threadId === thread.id && row.role === "assistant" && row.status === "sending" && Date.parse(row.at) > staleAfter.getTime())) return { ok: false, code: "rewind_in_progress" };
    const target = this.rows.find((item) => item.ownerHash === ownerHash && item.clientMsgId === clientMsgId);
    if (!target || target.threadId !== thread.id) return { ok: false, code: "conflict" };
    const removed = await this.rewind(ownerHash, planKey, clientMsgId);
    thread.logEpoch = (thread.logEpoch ?? 1) + 1; thread.rewindFloorSeq = target.seq;
    return { ok: true, removed };
  }
  private hit = (row: TalkHistoryRow & { ownerHash: string; threadId: number }): TalkHistoryHit => ({ ...this.plain(row), planKey: this.threads.find((item) => item.id === row.threadId)?.planKey ?? NEW_THREAD });
  async search(ownerHash: string, query: TalkSearchQuery) {
    const text = query.text.toLowerCase();
    return this.rows.filter((row) => row.ownerHash === ownerHash && row.kind !== "report" && row.status !== "sending" && row.text.toLowerCase().includes(text) && visibleAt(row.at, query.since ?? null))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.seq - a.seq).slice(0, query.limit).map(this.hit);
  }
  async posted(ownerHash: string, query: TalkPostedQuery) {
    return this.rows.filter((row) => row.ownerHash === ownerHash && row.role === "assistant" && row.kind === "server" && row.clientMsgId.startsWith(query.prefix) && Date.parse(row.at) > query.after.getTime() && visibleAt(row.at, query.since ?? null))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.seq - b.seq).slice(0, query.limit).map(this.hit);
  }
  /** 시험용 — 적힌 줄 그대로(가리기 확인) */
  dump() { return this.rows.map((row) => structuredClone(row)); }
}

/* ───────── 서비스 — 가리기 · 상한 · 보관 · 고장 나도 대화는 계속 ───────── */
/** 표가 없다 · 칸이 없다는 오류 — 이때는 잠깐 서버 기록을 쉰다(지금처럼 기기 저장만) */
const MISSING = new Set(["PGRST205", "42P01", "42703", "PGRST204"]);
export type TalkHistoryOptions = { now?: () => number; random?: () => number; log?: (line: string) => void; /** '표 없음'으로 쉬는 시각 — 요청마다 새로 만드는 서버에서도 같이 쓰게 밖에서 넘길 수 있다 */ down?: { until: number }; /** 기준 시각(HIDE_BEFORE) — 그 전에 한 말은 읽을 때 빼고, 올리지 않고, 지우기 길에서도 남긴다(lib/visibility/hidden-before.ts) */ hideBefore?: Date | null };

/**
 * 서버 기록을 쓰는 곳은 모두 이것을 거친다. 실패하면 던지지 않고 null — 대화(/api/talk)는 서버 기록 없이 그대로 이어진다.
 * 표가 없으면 5분 동안 다시 묻지 않는다(적용 전에 켜도 대화 · 운영 상태가 깨지지 않게).
 */
export class TalkHistory {
  private readonly down: { until: number };
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly log: (line: string) => void;
  /** 대화 기록 읽기 관문 — 기준 시각 전 말은 화면 · 이어 받기 · 실시간 통로 어디에도 나가지 않는다 */
  readonly hideBefore: Date | null;
  constructor(private readonly store: TalkHistoryStore, options: TalkHistoryOptions = {}) {
    this.now = options.now ?? Date.now; this.random = options.random ?? Math.random; this.log = options.log ?? ((line) => console.warn(line)); this.down = options.down ?? { until: 0 };
    this.hideBefore = options.hideBefore ?? null;
  }
  private shown = <T extends TalkHistoryRow>(rows: T[]): T[] => (this.hideBefore ? rows.filter((row) => visibleAt(row.at, this.hideBefore)) : rows);
  /** 응답에 싣는 기준(켜져 있을 때만 — 화면이 기기 저장본을 같은 기준으로 거른다) */
  private cutField() { return this.hideBefore ? { hiddenBefore: this.hideBefore.toISOString() } : {}; }
  private async safe<T>(what: string, work: () => Promise<T>): Promise<T | null> {
    if (this.now() < this.down.until) return null;
    try { return await work(); } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? "";
      if (MISSING.has(code)) this.down.until = this.now() + 5 * 60_000;
      // 오류 글에는 줄 내용이 섞일 수 있어 코드만 남긴다
      this.log(`[talk-history] ${what} failed ${code || "unknown"}`);
      return null;
    }
  }
  read(ownerHash: string, planId: string | null) {
    return this.safe("read", async () => {
      const raw = await this.store.list(ownerHash, planKeyOf(planId));
      const listed = { ...raw, rows: this.shown(raw.rows) };
      const now = this.now();
      // 아직 만드는 중인 AI 답(3분 안) — 흐름이 끊긴 화면이 끝날 때까지 다시 묻는다(lib/talk/finish-turn.ts)
      const sending = listed.rows.filter((row) => row.role === "assistant" && row.status === "sending" && now - (Date.parse(row.at) || now) <= TALK_HISTORY_LIMITS.staleSendingMs).map((row) => row.clientMsgId);
      return { messages: listed.rows.map((row) => rowToMessage(row, now)), readSeq: listed.readSeq, lastSeq: listed.lastSeq, sending, ...this.cutField() };
    });
  }
  /** 말 하나를 적는다(같은 번호면 그대로). 손님 차례가 새로 생기면 대화당 상한을 맞추고, 가끔 오래된 대화를 지운다 */
  record(ownerHash: string, planId: string | null, row: TalkHistoryPut) {
    return this.safe("record", async () => {
      const clean = safeTalkRow(row);
      if (!clean) return null;
      const planKey = planKeyOf(planId);
      const saved = await this.store.put(ownerHash, planKey, clean);
      if (saved.created && clean.role === "user") {
        await this.store.trim(ownerHash, planKey, TALK_HISTORY_LIMITS.perThread);
        if (this.random() < TALK_HISTORY_LIMITS.pruneChance) await this.store.prune(new Date(this.now() - TALK_HISTORY_LIMITS.keepDays * 86_400_000));
      }
      return saved;
    });
  }
  change(ownerHash: string, clientMsgId: string, role: TalkHistoryRole, change: TalkHistoryChange) {
    return this.safe("change", () => this.store.update(ownerHash, clientMsgId, safeChange(change, role)));
  }
  /**
   * 기기에만 있던 말을 올린다(서버가 기준 — 이미 있는 말의 글 · 상태는 바꾸지 않는다). 이미 있는 오늘창업 말은 카드만 바꾼다
   * (일 카드의 작업 번호 · 결과는 화면이 작업 서버에서 받아 적는다). 한 번에 200개까지. 적은 수
   */
  upload(ownerHash: string, planId: string | null, messages: readonly TalkMessage[]) {
    return this.safe("upload", async () => {
      const planKey = planKeyOf(planId);
      let saved = 0;
      // 대화의 가장 새 말보다 한참 오래된 기기 말은 새로 만들지 않는다 — 서버가 대화당 상한으로 덜어 낸 옛 말을 기기가 다시 올리면 새 번호(맨 끝)로 살아나
      //   새 부탁의 답처럼 보였다(2026-12-09 손님 대화 점검 2차 14: 12-06 의 옛 말이 답으로 나왔다). 이미 있는 말의 카드 바꾸기는 그대로
      const listed = (await this.store.list(ownerHash, planKey)).rows;
      const newest = listed.reduce((max, row) => Math.max(max, Date.parse(row.at) || 0), 0);
      // 상한에 닿은 대화 — 덜어 낸 경계(가장 낮은 번호 줄의 시각 · 가장 이른 시각이 아니다 — 저장소 list 는 번호 차례)보다 앞선 새 줄은 만들지 않는다.
      //   서버 trim 은 번호가 낮은 줄부터 지우는데 기기 사본에는 그 줄이 남아, 6시간 안이면 올리기가 새 번호(맨 끝)로 되살렸고 그 올리기가 다시 상한을 넘겨
      //   또 한 줄을 덜어 다음 합치기에서 살아났다(2026-12-10 손님 대화 점검 12차 — scripts/rule-trimmed-lines-stay-gone.test.ts)
      const floor = listed.length >= TALK_HISTORY_LIMITS.perThread ? Date.parse(listed[0]!.at) || 0 : 0;
      for (const message of messages.slice(0, TALK_HISTORY_LIMITS.upload)) {
        const row = messageToRow(message);
        const clean = row && safeTalkRow(row);
        // 숨긴 말(기준 전)은 옛 기기가 보내도 올리지 않는다
        if (!clean || !visibleAt(clean.at, this.hideBefore)) continue;
        const at = Date.parse(clean.at) || 0;
        const behind = (newest > 0 && at < newest - TALK_UPLOAD_BEHIND_MS) || (floor > 0 && at < floor);
        if (behind && !(await this.store.find(ownerHash, clean.clientMsgId))) continue;
        const put = await this.store.put(ownerHash, planKey, clean);
        if (put.created) saved += 1;
        else if (put.row.role === "assistant" && clean.cards && JSON.stringify(put.row.cards) !== JSON.stringify(clean.cards)) { await this.store.update(ownerHash, clean.clientMsgId, { cards: clean.cards }); saved += 1; }
      }
      if (saved) await this.store.trim(ownerHash, planKey, TALK_HISTORY_LIMITS.perThread);
      return saved;
    });
  }
  adopt(ownerHash: string, planId: string) { return this.safe("adopt", () => this.store.adopt(ownerHash, NEW_THREAD, planKeyOf(planId))); }
  rewind(ownerHash: string, planId: string | null, clientMsgId: string) { return this.safe("rewind", () => this.store.rewind(ownerHash, planKeyOf(planId), clientMsgId)); }
  /** 새 대화 · 대화 지우기 — 숨긴 말(기준 전)은 남긴다(되돌리면 다시 보이게) */
  clear(ownerHash: string, planId: string | null) { return this.safe("clear", () => this.store.clear(ownerHash, planKeyOf(planId), this.hideBefore)); }
  /** 이 계정의 모든 대화(사업 전 · 사업마다) — 내 설정 '대화 기록 지우기'(lib/prefs/erase-rows.ts). 숨긴 말은 남긴다 */
  clearAll(ownerHash: string) { return this.safe("clear-all", () => this.store.removeOwner(ownerHash, this.hideBefore)); }
  markRead(ownerHash: string, planId: string | null, seq: number) { return this.safe("read-mark", () => this.store.markRead(ownerHash, planKeyOf(planId), Math.max(0, Math.floor(seq)))); }
  /** after 번호 뒤의 줄과 마지막 번호 — 실시간 통로(lib/talk/live-events.ts)가 짧은 주기로 본다. 대화가 없으면 lastSeq 0 */
  tail(ownerHash: string, planKey: string, after: number) { return this.safe("tail", async () => { const listed = await this.store.list(ownerHash, planKey, Math.max(0, Math.floor(after))); return { ...listed, rows: this.shown(listed.rows) }; }); }
  /* ── 번호 · 이어 받기(lib/talk/seq.ts) ── */
  /** 같은 말 번호의 앞 차례 — 손님 말 줄 · AI 답 줄 · 손님 말의 앞 번호. 못 읽으면 null */
  prior(ownerHash: string, clientMsgId: string): Promise<TalkPrior> {
    return this.safe("prior", async () => {
      const said = await this.store.find(ownerHash, clientMsgId);
      if (!said) return { said: null, answer: null, prevSeq: 0 };
      const answer = await this.store.find(ownerHash, talkAnswerId(clientMsgId));
      return { said: said.row, answer: answer?.row ?? null, prevSeq: said.prevSeq };
    });
  }
  page(ownerHash: string, planId: string | null, query: TalkPageQuery) {
    return this.safe("page", async () => {
      const raw = await this.store.page(ownerHash, planKeyOf(planId), query);
      // 숨긴 말을 빼도 다음 번호(nextAfter)는 원본 기준으로 — 화면이 숨긴 줄 뒤로 넘어간다. 앞쪽 읽기에서 숨긴 줄이 나오면 그 앞은 모두 숨긴 것
      const rows = this.shown(raw.rows), olderHidden = query.beforeSeq !== undefined && rows.length < raw.rows.length;
      const page = { ...raw, rows, hasMore: olderHidden ? false : raw.hasMore };
      const last = raw.rows.at(-1)?.seq ?? query.afterSeq ?? 0, now = this.now();
      // 아직 만드는 중인 AI 답(3분 안) — read 와 같은 규칙(lib/talk/finish-turn.ts)
      const sending = page.rows.filter((row) => row.role === "assistant" && row.status === "sending" && now - (Date.parse(row.at) || now) <= TALK_HISTORY_LIMITS.staleSendingMs).map((row) => row.clientMsgId);
      return { messages: page.rows.map((row) => rowToMessage(row, now, true)), sending, readSeq: page.readSeq, lastSeq: page.lastSeq, headSeq: page.headSeq, hasMore: page.hasMore, nextAfter: last, logEpoch: page.logEpoch, rewindFloorSeq: page.rewindFloorSeq, ...this.cutField() };
    });
  }
  rewindChecked(ownerHash: string, planId: string | null, clientMsgId: string) {
    return this.safe("rewind", () => this.store.rewindTo(ownerHash, planKeyOf(planId), clientMsgId, new Date(this.now() - TALK_HISTORY_LIMITS.staleSendingMs)));
  }
  /* ── 찾기 · 다른 화면 결과 알림 — 읽기 관문(shown)을 똑같이 지난다: 기준 시각 전 말은 찾기에도 알림에도 나가지 않는다 ── */
  /** 대화 찾기(lib/talk/search.ts) — 이 계정의 말 중 찾는 말이 화면 글에 든 것, 새것 먼저. 숨은 결과 차례 · 만드는 중 답은 없다. 못 읽으면 null */
  search(ownerHash: string, text: string, limit: number = TALK_SEARCH.limit) {
    return this.safe("search", async () => {
      const query = cleanSearchQuery(text);
      if (!query) return [];
      // 저장소는 글 그대로 맞춰 본다 — 화면 글(굵게 표시를 지운 글)에서 다시 맞춰 보고 남는 것만(그래서 넉넉히 받는다)
      const rows = this.shown(await this.store.search(ownerHash, { text: query, limit: limit * 2, since: this.hideBefore }));
      return rows.filter((row) => row.kind !== "report" && row.status !== "sending" && searchSnippet(row.text, query)).slice(0, limit);
    });
  }
  /** 서버가 적은 결과(예약한 일 — 말 번호 prefix) 중 after 뒤 것 — 다른 화면 결과 알림(GET /api/talk/notices). 오래된 것 먼저. 못 읽으면 null */
  posted(ownerHash: string, after: Date, prefix: string, limit: number) {
    return this.safe("posted", async () => this.shown(await this.store.posted(ownerHash, { after, prefix, limit, since: this.hideBefore })).filter((row) => row.role === "assistant" && row.kind === "server" && row.clientMsgId.startsWith(prefix)));
  }
}

/* ───────── /api/talk 의 한 차례를 적는다 ───────── */
export type TalkTurnInput = { planId?: string; clientMsgId?: string; message: string; replyTo?: TalkReply; report?: { runId: string }; context?: { kind: "choice"; index: number }; again?: TalkAgain };
/**
 * 차례 하나 — 시작하면 손님 말(받음) + AI 답(보내는 중)을 적고, 흘려보낸 글 · 카드 · 보기 칩을 모았다가 끝에 완료 · 끊김으로 바꾼다.
 * 서버 기록이 꺼져 있거나 말 번호가 없으면 null(아무것도 적지 않는다). 시작 기록은 AI 를 기다리게 하지 않는다(finish 가 기다린다).
 * 손님 쪽 글: 결과 차례는 화면과 같은 정해진 한 줄(saidText), 보통은 손님이 쓴 말.
 */
export function talkTurnRecorder(history: TalkHistory | null, ownerHash: string, turn: TalkTurnInput, saidText: string, now: () => number = Date.now) {
  if (!history || !turn.clientMsgId) return null;
  const clientMsgId = turn.clientMsgId, answerId = talkAnswerId(clientMsgId), startPlan = turn.planId ?? null;
  const got = { text: "", cards: [] as TalkCard[], choices: null as string[] | null, next: null as string[] | null, planId: startPlan, queued: [] as TalkQueued[] }, reader = talkStreamText();
  const saidMeta: TalkHistoryMeta = { ...(turn.replyTo ? { replyTo: turn.replyTo } : {}), ...(turn.report ? { report: turn.report } : {}), ...(turn.context ? { context: turn.context } : {}), ...(turn.again ? { again: turn.again } : {}) };
  // 생각하는 중 덩어리 — 화면과 같은 함수로 같은 줄을 모아 답 줄의 meta 에 남긴다(다른 기기 · 새로 고침에도 남게)
  let thinking: TalkThinking | undefined = thinkingStart(now(), turn.report ? "report" : "ask");
  let begun: Promise<unknown> | null = null;
  let said: { row: TalkHistoryRow; created: boolean } | null = null;
  const begin = () => (begun ??= (async () => {
    const at = new Date(now()).toISOString();
    said = await history.record(ownerHash, startPlan, { clientMsgId, role: "user", kind: turn.report ? "report" : "said", status: "received", text: saidText, cards: null, choices: null, meta: saidMeta, at });
    const answer = await history.record(ownerHash, startPlan, { clientMsgId: answerId, role: "assistant", kind: "answer", status: "sending", text: "", cards: null, choices: null, meta: null, at: new Date(now() + 1).toISOString() });
    // 같은 말을 다시 보냈다(앞 답이 끊겼거나 닿지 못했다) — 앞 답 줄을 다시 '보내는 중'으로
    if (answer && !answer.created) await history.change(ownerHash, answerId, "assistant", { status: "sending", text: "", cards: null, choices: null, meta: null });
  })());
  return {
    begin,
    /** 받은 말의 번호 — 시작 기록을 기다려 손님 말 번호와 같은 대화의 앞 번호를 준다(흐름 첫 줄 accepted, lib/talk/seq.ts). 못 적었으면 null */
    async accepted(): Promise<TalkAccepted | null> {
      await begin();
      const row = (said as { row: TalkHistoryRow } | null)?.row;
      if (!row) return null;
      const found = await history.prior(ownerHash, clientMsgId);
      return { clientMsgId, seq: row.seq, prevSeq: found?.prevSeq ?? 0 };
    },
    see(event: TalkEvent) {
      // 글 조각 · 거둠(retract) · 확정 답 — 화면과 같은 규칙(lib/talk/stream-events.ts). 덩어리는 글을 붙인 뒤 '답이 보였나'로 멈춘다(화면과 같은 함수 — lib/talk/thinking.ts answerShown)
      if (event.type === "text" || event.type === "retract" || event.type === "assistant") got.text = reader.apply(got.text, event);
      thinking = thinkingSee(thinking, event, now(), { shown: event.type === "text" && answerShown(got.text) });
      if (event.type === "card") got.cards.push(event.card);
      else if (event.type === "choices") got.choices = event.options;
      else if (event.type === "next") got.next = event.says;
      else if (event.type === "plan") got.planId = event.planId;
      // 줄 선 부탁 — 손님 말 줄의 meta 에 남긴다(화면이 끊겨 이 흐름을 못 받았어도 다시 열면 줄이 남게, lib/talk/work-line-keep.ts)
      else if (event.type === "queued") got.queued.push({ runId: event.runId, ...(event.goal ? { goal: event.goal } : {}), order: event.order });
    },
    /** 끝 — cut: AI 가 실패했거나 손님 쪽 연결이 끊겼다 */
    async finish(cut: boolean) {
      await begin();
      if (!startPlan && got.planId) await history.adopt(ownerHash, got.planId);
      if (got.queued.length) await history.change(ownerHash, clientMsgId, "user", { meta: { ...saidMeta, queued: got.queued } });
      thinking = thinkingDone(thinking, now(), cut);
      // 할 말 없는 차례 — 빈 글 · 생각 덩어리 없이 적는다('N초 동안 생각함'만 남지 않게 — lib/talk/no-reply.ts)
      const silent = !cut && isSilentAnswer({ role: "assistant", text: got.text, cards: got.cards, choices: got.choices ?? undefined });
      await history.change(ownerHash, answerId, "assistant", { status: cut ? "cut" : "done", text: silent ? "" : got.text, cards: got.cards.length ? got.cards : null, choices: got.choices, meta: !silent && (thinking || got.next?.length) ? { ...(thinking ? { thinking } : {}), ...(got.next?.length ? { next: got.next } : {}) } : null });
    },
  };
}
