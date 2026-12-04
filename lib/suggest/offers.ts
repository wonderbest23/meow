import type { SupabaseClient } from "@supabase/supabase-js";
import { koreaDay } from "../schedule/rule";
import { detectPii, maskPii } from "../talk/pii";

/*
 * 먼저 하는 제안 — 참고 앱 offers 의 동작 이름 · 인자 그대로(명세 05 의 5절 · 내장 도구 표):
 *   offer_accept(offer_id, label, quote) · offer_like(offer_id, on) · offer_reject(offer_id) · offer_reject_undo(offer_id) · offer_seen(offer_id) · POST offers/impressions
 *   받기(accept)는 보내지 않는다 — 대화 입력창에 초안을 넣을 글(quote)을 돌려줄 뿐(참고 앱 open_character_room_with_draft(text) · 명세 05 R-TOOL-2)
 * 무엇을 제안하는지는 참고 앱에서 찾지 못했다 — 우리는 손님 사업 정보 · 지난 대화로 '이거 해 둘까요?' 한 줄을 만든다(AI 는 밖에서 받는다 · 시험은 가짜 AI).
 *   하루 상한     계정 하나가 한국 날짜 하루에 받는 제안 수(TALK_SUGGEST_DAILY_LIMIT, 기본 3). 그날 이미 만들었으면 AI 를 다시 부르지 않는다.
 *                 AI 가 쓸 만한 것을 못 냈어도 그날 AI 는 SUGGEST_AI_TRIES_PER_DAY 번까지만(allowAi)
 *   거르기        보이는 글 2~20자 · 초안 4~120자 · 주소 · 비밀번호 · 주민번호 · 카드 모양 · 금액 없음 · 같은 글 하나 — 어기면 버린다(AI 를 믿지 않는다)
 * 저장: 표 talk_offers(마이그레이션 20261206130000_schedules_offers.sql), 표가 없으면 메모리. 규칙 시험: scripts/talk-offers.test.ts
 */
export type OfferState = "new" | "seen" | "accepted" | "rejected";
export type Offer = { id: string; ownerHash: string; day: string; label: string; quote: string; state: OfferState; liked: boolean; impressions: number; createdAt: string; answeredAt: string | null };
export type PublicOffer = Pick<Offer, "id" | "label" | "quote" | "state" | "liked">;
export const publicOffer = (offer: Offer): PublicOffer => ({ id: offer.id, label: offer.label, quote: offer.quote, state: offer.state, liked: offer.liked });
export const OFFER_LIMITS = { label: { min: 2, max: 20 }, quote: { min: 4, max: 120 }, historyLines: 12, historyText: 300 } as const;

export interface OfferStore {
  today(ownerHash: string, day: string): Promise<Offer[]>;
  insert(ownerHash: string, day: string, items: ReadonlyArray<{ label: string; quote: string }>, now: Date): Promise<Offer[]>;
  get(ownerHash: string, id: string): Promise<Offer | null>;
  update(ownerHash: string, id: string, patch: Partial<Pick<Offer, "state" | "liked" | "answeredAt">>): Promise<Offer | null>;
  impressions(ownerHash: string, ids: readonly string[]): Promise<number>;
}

/* ── 만들기 ── */
/** AI 한 번 — 시스템 글 · 사용자 글 → JSON 글. 시험은 가짜 */
export type SuggestModel = (input: { system: string; user: string }) => Promise<string | null>;
export const SUGGEST_SYSTEM = [
  "You suggest small things that 오늘창업 could do for a Korean small-business founder today, so the founder can start one with a tap.",
  "Use only the business facts and recent conversation lines given. Never invent facts, numbers, prices, people or places.",
  "Each suggestion: label = a short Korean noun phrase shown on a chip (2-20 characters, e.g. 이번 주 할 일 정리), quote = the founder's own request sentence put into their message box (4-120 characters, ending like ~해 줘).",
  "Do not suggest anything that pays, transfers money, submits to an institution, signs up, or needs a password or personal ID number. No links.",
  'Reply with JSON only: {"offers":[{"label":"...","quote":"..."}]}',
].join("\n");
const URL_LIKE = /https?:\/\/|www\.|\.(com|kr|net)\b/i;
const MONEY = /\d[\d,.]*\s*(원|만원|억|달러)|₩|\$/;
const fold = (text: string) => text.normalize("NFC").replace(/\s+/g, "");

/** AI 답(JSON 글) → 쓸 수 있는 제안만. 상한 개수까지 */
export function cleanOffers(raw: string | null, limit: number): Array<{ label: string; quote: string }> {
  if (!raw || limit <= 0) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")); } catch { return []; }
  const items = Array.isArray((parsed as { offers?: unknown } | null)?.offers) ? (parsed as { offers: unknown[] }).offers : [];
  const out: Array<{ label: string; quote: string }> = [];
  const seen = new Set<string>();
  for (const item of items) {
    const label = typeof (item as { label?: unknown })?.label === "string" ? ((item as { label: string }).label).replace(/\s+/g, " ").trim() : "";
    const quote = typeof (item as { quote?: unknown })?.quote === "string" ? ((item as { quote: string }).quote).replace(/\s+/g, " ").trim() : "";
    const labelLength = [...label].length, quoteLength = [...quote].length;
    if (labelLength < OFFER_LIMITS.label.min || labelLength > OFFER_LIMITS.label.max || quoteLength < OFFER_LIMITS.quote.min || quoteLength > OFFER_LIMITS.quote.max) continue;
    if (detectPii(label) || detectPii(quote) || URL_LIKE.test(label + quote) || MONEY.test(label + quote) || /[<>]/.test(label + quote)) continue;
    if (seen.has(fold(label))) continue;
    seen.add(fold(label));
    out.push({ label, quote });
    if (out.length >= limit) break;
  }
  return out;
}

/** AI 에게 가는 글 — 사업 상태(서버가 붙인 자료) + 손님이 최근에 한 말(가린 뒤 · 줄 수 · 길이 상한) */
export function suggestInput(input: { businessState: string; said: readonly string[]; limit: number }): { system: string; user: string } {
  const lines = input.said.filter((line) => typeof line === "string" && line.trim()).slice(-OFFER_LIMITS.historyLines).map((line) => `- ${maskPii(line).replace(/\s+/g, " ").slice(0, OFFER_LIMITS.historyText)}`);
  return { system: SUGGEST_SYSTEM, user: `${input.businessState}\n\n[손님이 최근에 한 말]\n${lines.length ? lines.join("\n") : "(none)"}\n\nSuggest at most ${input.limit}.` };
}

/** 하루에 AI 를 부르는 횟수 상한 — AI 가 쓸 만한 제안을 못 내 저장된 것이 없어도, 그날은 이 횟수까지만 다시 부른다 */
export const SUGGEST_AI_TRIES_PER_DAY = 2;
export type EnsureDeps = { store: OfferStore; model: SuggestModel | null; now: () => Date; limit: number; context: () => Promise<{ businessState: string; said: string[] }>; /** AI 를 불러도 되나(하루 횟수) — 부르기 직전에 한 번 센다 */ allowAi?: (day: string) => Promise<boolean> };
/** 오늘 제안 — 이미 있으면 그대로(AI 0번). 없고 상한이 남았으면 AI 한 번으로 만든다. 거절한 것은 목록에서 빼지 않는다(되돌리기가 있다) */
export async function ensureOffers(ownerHash: string, deps: EnsureDeps): Promise<{ offers: Offer[]; generated: boolean }> {
  const day = koreaDay(deps.now());
  const existing = await deps.store.today(ownerHash, day);
  if (existing.length || deps.limit <= 0 || !deps.model) return { offers: existing, generated: false };
  if (deps.allowAi && !(await deps.allowAi(day).catch(() => false))) return { offers: [], generated: false };
  const context = await deps.context();
  const raw = await deps.model(suggestInput({ ...context, limit: deps.limit })).catch(() => null);
  const items = cleanOffers(raw, deps.limit);
  if (!items.length) return { offers: [], generated: true };
  return { offers: await deps.store.insert(ownerHash, day, items, deps.now()), generated: true };
}

/* ── 동작 ── */
export type OfferActionKind = "offer_accept" | "offer_like" | "offer_reject" | "offer_reject_undo" | "offer_seen";
export const OFFER_ACTIONS: readonly OfferActionKind[] = ["offer_accept", "offer_like", "offer_reject", "offer_reject_undo", "offer_seen"];
export type OfferActionResult = { ok: true; offer: PublicOffer; draft?: string } | { ok: false; status: 400 | 404; code: string; message: string };
const ID = /^[A-Za-z0-9-]{1,64}$/;

export async function offerAction(store: OfferStore, ownerHash: string, kind: OfferActionKind, payload: Record<string, unknown>, now: Date): Promise<OfferActionResult> {
  const id = typeof payload.offer_id === "string" && ID.test(payload.offer_id) ? payload.offer_id : "";
  const offer = id ? await store.get(ownerHash, id) : null;
  if (!offer) return { ok: false, status: 404, code: "OFFER_NOT_FOUND", message: "그 제안을 찾지 못했어요." };
  const at = now.toISOString();
  const done = (next: Offer | null, draft?: string): OfferActionResult => (next ? { ok: true, offer: publicOffer(next), ...(draft !== undefined ? { draft } : {}) } : { ok: false, status: 404, code: "OFFER_NOT_FOUND", message: "그 제안을 찾지 못했어요." });
  switch (kind) {
    case "offer_accept":
      // 받기 = 입력창 초안. 보내는 글은 저장된 quote 그대로(화면이 보낸 label · quote 로 바꾸지 않는다 — 남이 넣은 글을 초안으로 쓰지 않게)
      return done(await store.update(ownerHash, id, { state: "accepted", answeredAt: at }), offer.quote);
    case "offer_like":
      if (typeof payload.on !== "boolean") return { ok: false, status: 400, code: "OFFER_BAD_REQUEST", message: "좋아요를 켤지 끌지 알려 주세요." };
      return done(await store.update(ownerHash, id, { liked: payload.on }));
    case "offer_reject": return done(await store.update(ownerHash, id, { state: "rejected", answeredAt: at }));
    case "offer_reject_undo": return done(offer.state === "rejected" ? await store.update(ownerHash, id, { state: "seen", answeredAt: null }) : offer);
    case "offer_seen": return done(offer.state === "new" ? await store.update(ownerHash, id, { state: "seen" }) : offer);
  }
}

/* ── 저장 ── */
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export function memoryOfferStore(): OfferStore & { rows: Offer[] } {
  const rows: Offer[] = [];
  let counter = 0;
  return {
    rows,
    async today(ownerHash, day) { return rows.filter((row) => row.ownerHash === ownerHash && row.day === day).map(clone); },
    async insert(ownerHash, day, items, now) {
      const out: Offer[] = [];
      for (const item of items) {
        if (rows.some((row) => row.ownerHash === ownerHash && row.day === day && row.label === item.label)) continue;
        const row: Offer = { id: `00000000-0000-4000-9000-${String(++counter).padStart(12, "0")}`, ownerHash, day, label: item.label, quote: item.quote, state: "new", liked: false, impressions: 0, createdAt: now.toISOString(), answeredAt: null };
        rows.push(row); out.push(clone(row));
      }
      return out;
    },
    async get(ownerHash, id) { const row = rows.find((item) => item.id === id && item.ownerHash === ownerHash); return row ? clone(row) : null; },
    async update(ownerHash, id, patch) { const row = rows.find((item) => item.id === id && item.ownerHash === ownerHash); if (!row) return null; Object.assign(row, patch); return clone(row); },
    async impressions(ownerHash, ids) { let count = 0; for (const row of rows) if (row.ownerHash === ownerHash && ids.includes(row.id)) { row.impressions += 1; count += 1; } return count; },
  };
}

const MISSING = new Set(["PGRST205", "42P01"]);
class Missing extends Error {}
const check = (error: { code?: string } | null, what: string) => { if (!error) return; if (MISSING.has(error.code ?? "")) throw new Missing(what); throw Object.assign(new Error(`talk offers ${what} ${error.code ?? "error"}`), { code: error.code }); };
type Row = Record<string, unknown>;
const toOffer = (row: Row): Offer => ({ id: String(row.id), ownerHash: String(row.owner_hash), day: String(row.day), label: String(row.label), quote: String(row.quote), state: row.state as OfferState, liked: row.liked === true, impressions: Number(row.impressions) || 0, createdAt: String(row.created_at), answeredAt: typeof row.answered_at === "string" ? row.answered_at : null });
function supabaseOfferStore(db: SupabaseClient): OfferStore {
  return {
    async today(ownerHash, day) { const found = await db.from("talk_offers").select("*").eq("owner_hash", ownerHash).eq("day", day).order("created_at", { ascending: true }).limit(20); check(found.error, "today"); return (found.data as Row[] ?? []).map(toOffer); },
    async insert(ownerHash, day, items, now) {
      const saved = await db.from("talk_offers").upsert(items.map((item) => ({ owner_hash: ownerHash, day, label: item.label, quote: item.quote, created_at: now.toISOString() })), { onConflict: "owner_hash,day,label", ignoreDuplicates: true }).select("*");
      check(saved.error, "insert"); return (saved.data as Row[] ?? []).map(toOffer);
    },
    async get(ownerHash, id) { const found = await db.from("talk_offers").select("*").eq("owner_hash", ownerHash).eq("id", id).maybeSingle(); check(found.error, "get"); return found.data ? toOffer(found.data as Row) : null; },
    async update(ownerHash, id, patch) {
      const columns: Row = {};
      if (patch.state) columns.state = patch.state;
      if (patch.liked !== undefined) columns.liked = patch.liked;
      if (patch.answeredAt !== undefined) columns.answered_at = patch.answeredAt;
      const saved = await db.from("talk_offers").update(columns).eq("owner_hash", ownerHash).eq("id", id).select("*").maybeSingle();
      check(saved.error, "update"); return saved.data ? toOffer(saved.data as Row) : null;
    },
    async impressions(ownerHash, ids) {
      // 노출 수는 정확한 셈보다 '본 적 있음'이 목적 — 줄마다 한 번 올린다(경쟁 쓰기는 하나가 묻혀도 된다)
      let count = 0;
      for (const id of ids) {
        const found = await this.get(ownerHash, id);
        if (!found) continue;
        check((await db.from("talk_offers").update({ impressions: found.impressions + 1 }).eq("owner_hash", ownerHash).eq("id", id)).error, "impressions");
        count += 1;
      }
      return count;
    },
  };
}
export function offerStoreFor(db: SupabaseClient | null, memory: OfferStore): OfferStore {
  let useDb = Boolean(db);
  const primary = db ? supabaseOfferStore(db) : null;
  const call = <K extends keyof OfferStore>(key: K) => (async (...args: unknown[]) => {
    if (useDb && primary) {
      try { return await (primary[key] as (...a: unknown[]) => Promise<unknown>).apply(primary, args); }
      catch (error) { if (!(error instanceof Missing)) throw error; useDb = false; }
    }
    return (memory[key] as (...a: unknown[]) => Promise<unknown>).apply(memory, args);
  }) as OfferStore[K];
  return { today: call("today"), insert: call("insert"), get: call("get"), update: call("update"), impressions: call("impressions") };
}
