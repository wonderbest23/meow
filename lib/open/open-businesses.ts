import type { AgentIdentity } from "../agent/remote/service";
import { SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_STAGES, type ShowcaseCategoryId, type ShowcaseCostBand, type ShowcaseStage } from "../explore/showcase-data";
import {
  OPEN_ERROR, OPEN_ID, OPEN_LIMITS, OPEN_REGIONS, openBusinessesOn, sampleOf,
  type OpenBusinessView, type OpenDetailView, type OpenRegion, type OpenSuggestionState, type OpenSuggestionView,
} from "./open-config";
import { openText, openTextProblem } from "./open-text";

/*
 * 열린 사업의 판단 — 올리기 · 고치기 · 내리기 · 고칠 점 적기 · 반영 표시 · 신고로 내려가기. AI 를 부르지 않는다. 길: /api/open/businesses · 규칙 시험: scripts/open-businesses.test.ts
 *   보기는 로그인 전에도, 올리기 · 적기는 로그인한 계정만. 답에는 계정을 가리키는 값이 없다(mine 참 · 거짓만).
 *   글은 한 줄로 눌러 담고 연락처 · 링크 · 투자 모집 글은 받지 않는다(lib/open/open-text.ts).
 *   신고한 계정은 그 사업에서만 뜻이 있는 짧은 표시(reporterMark)로 세고, 서로 다른 셋이면 운영팀이 볼 때까지 가려진다(held).
 *   가려진 사업은 올린 사람(내릴 수 있다)과 운영자(다시 보이게 · 지우기)만 본다. 다시 보이게 하면 그때까지의 신고는 본 것으로 치고 새로 센다.
 */
export type OpenRow = {
  id: string; owner: string; name: string; category: ShowcaseCategoryId; stage: ShowcaseStage; region: OpenRegion; line: string; costBand: ShowcaseCostBand | null;
  learned: string; from: string | null; state: "open" | "held"; reporters: string[]; createdAt: string; updatedAt: string;
};
export type OpenSuggestionRow = { id: string; businessId: string; owner: string; text: string; state: OpenSuggestionState | "held"; reporters: string[]; createdAt: string };
export interface OpenStore {
  list(limit: number): Promise<OpenRow[]>;
  get(id: string): Promise<OpenRow | null>;
  ofOwner(owner: string): Promise<OpenRow[]>;
  put(row: OpenRow): Promise<void>;
  remove(id: string): Promise<void>;
  suggestions(businessId: string, limit: number): Promise<OpenSuggestionRow[]>;
  suggestion(id: string): Promise<OpenSuggestionRow | null>;
  putSuggestion(row: OpenSuggestionRow): Promise<void>;
  /** 사업마다 반영한 제안 수 */
  usedCounts(ids: readonly string[]): Promise<Record<string, number>>;
}
export type OpenDeps = {
  env?: Record<string, string | undefined>;
  previewCookie(): Promise<boolean>;
  /** 표가 없거나 운영 DB 가 없으면 null */
  store(): OpenStore | null;
  admit(kind: "share" | "suggest" | "edit", owner: string, limit: number): Promise<boolean>;
  /** 우리 운영자인가 — 가려진 글을 보고 되돌린다(없으면 아무도 아니다) */
  operator?(identity: AgentIdentity): boolean;
  now?: () => Date;
  newId?: () => string;
};
type Fail = { error: { code: string; message: string } };
export type OpenResult<T> = { status: number; body: T | Fail };
const fail = (status: number, code: string): OpenResult<never> => ({ status, body: { error: { code, message: OPEN_ERROR[code] ?? "요청을 처리하지 못했어요." } } });
const closed = (): OpenResult<never> => fail(404, "OPEN_CLOSED");

const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
export const newOpenId = () => { const bytes = crypto.getRandomValues(new Uint8Array(10)); return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join(""); };
async function reporterMark(rowId: string, reporter: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`open-report|${rowId}|${reporter}`)));
  return Array.from(bytes.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
/** 운영자가 본 신고는 앞에 - 를 달아 세지 않는다(같은 계정이 다시 눌러도 늘지 않는다) */
const SEEN = "-";
const seenMarks = (marks: readonly string[]) => marks.map((mark) => (mark.startsWith(SEEN) ? mark : `${SEEN}${mark}`));
const freshCount = (marks: readonly string[]) => marks.filter((mark) => !mark.startsWith(SEEN)).length;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 고치거나 반영하면 목록 위로 — 하루 한 번까지(자꾸 고쳐 맨 위를 차지하지 못하게) */
const raised = (row: OpenRow, now: string) => (Date.parse(now) - Date.parse(row.updatedAt) >= DAY_MS ? now : row.updatedAt);
const inTable = <T extends string>(table: ReadonlyArray<{ id: T }>, value: unknown): value is T => table.some((item) => item.id === value);

async function ready(deps: OpenDeps): Promise<OpenStore | null> {
  return openBusinessesOn({ env: deps.env, previewCookie: await deps.previewCookie() }) ? deps.store() : null;
}

async function views(store: OpenStore, rows: readonly OpenRow[], all: readonly OpenRow[], owner: string | null): Promise<OpenBusinessView[]> {
  const used = rows.length ? await store.usedCounts(rows.map((row) => row.id)) : {};
  const started = new Map<string, number>();
  for (const row of all) if (row.from && row.state === "open") started.set(row.from, (started.get(row.from) ?? 0) + 1);
  return Promise.all(rows.map(async (row) => {
    const sample = sampleOf(row.from);
    const parent = sample || !row.from ? null : all.find((item) => item.id === row.from) ?? await store.get(row.from);
    return {
      id: row.id, name: row.name, category: row.category, stage: row.stage, region: row.region, line: row.line, costBand: row.costBand, learned: row.learned,
      from: sample ? { id: row.from!, name: sample.name } : parent && parent.state === "open" ? { id: parent.id, name: parent.name } : null,
      started: started.get(row.id) ?? 0, used: used[row.id] ?? 0, createdAt: row.createdAt, updatedAt: row.updatedAt, mine: owner !== null && row.owner === owner, held: row.state === "held",
    };
  }));
}

/** 목록 — 새로 올리거나 고친 것이 위. 신고로 가려진 내 사업은 나에게만, 맨 위에 */
export async function listOpen(identity: AgentIdentity | null, deps: OpenDeps): Promise<OpenResult<{ businesses: OpenBusinessView[]; signedIn: boolean }>> {
  const store = await ready(deps);
  if (!store) return closed();
  const owner = identity?.ownerHash ?? null;
  const all = await store.list(OPEN_LIMITS.list), held = owner ? (await store.ofOwner(owner)).filter((row) => row.state === "held") : [];
  return { status: 200, body: { businesses: await views(store, [...held, ...all.filter((row) => row.state === "open")], all, owner), signedIn: Boolean(identity) } };
}

export async function readOpen(identity: AgentIdentity | null, id: unknown, deps: OpenDeps): Promise<OpenResult<OpenDetailView>> {
  const store = await ready(deps);
  if (!store) return closed();
  const row = typeof id === "string" && OPEN_ID.test(id) ? await store.get(id) : null;
  const owner = identity?.ownerHash ?? null;
  const operator = identity !== null && deps.operator?.(identity) === true;
  if (!row || (row.state !== "open" && row.owner !== owner && !operator)) return fail(404, "OPEN_MISSING");
  const [business] = await views(store, [row], await store.list(OPEN_LIMITS.list), owner);
  const mine = row.owner === owner;
  const suggestions = (await store.suggestions(row.id, OPEN_LIMITS.suggestions))
    .filter((item) => (item.state === "held" ? operator : item.state !== "hidden" || mine || item.owner === owner))
    .map((item): OpenSuggestionView => ({ id: item.id, text: item.text, state: item.state, at: item.createdAt, mine: item.owner === owner }));
  return { status: 200, body: { business: business!, suggestions, signedIn: Boolean(identity), operator } };
}

type Clean = Pick<OpenRow, "name" | "category" | "stage" | "region" | "line" | "costBand" | "learned">;
function clean(input: Record<string, unknown>): Clean | string {
  const name = openText(input.name, OPEN_LIMITS.name), line = openText(input.line, OPEN_LIMITS.line), learned = openText(input.learned ?? "", OPEN_LIMITS.learned);
  if (!name) return "OPEN_NAME";
  if (!inTable(SHOWCASE_CATEGORIES, input.category) || !inTable(SHOWCASE_STAGES, input.stage) || !(OPEN_REGIONS as readonly unknown[]).includes(input.region)) return "OPEN_PICK";
  if (!line) return "OPEN_LINE";
  if (learned === null) return "OPEN_TEXT";
  const problem = openTextProblem(name, line, learned);
  if (problem) return problem;
  return { name, line, learned, category: input.category, stage: input.stage, region: input.region as OpenRegion, costBand: inTable(SHOWCASE_COST_BANDS, input.costBand) ? input.costBand : null };
}

export async function writeOpen(identity: AgentIdentity | null, body: unknown, deps: OpenDeps): Promise<OpenResult<{ id: string }>> {
  const store = await ready(deps);
  if (!store) return closed();
  if (!identity) return fail(401, "OPEN_LOGIN");
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const owner = identity.ownerHash, now = (deps.now ?? (() => new Date()))().toISOString(), newId = deps.newId ?? newOpenId;

  if (input.op === "share") {
    const next = clean(input);
    if (typeof next === "string") return fail(400, next);
    if (input.agree !== true) return fail(400, "OPEN_AGREE");
    if ((await store.ofOwner(owner)).filter((row) => row.state === "open").length >= OPEN_LIMITS.perAccount) return fail(409, "OPEN_MANY");
    // 시작한 곳 — 표에 있는 예시이거나 지금 열려 있는 사업일 때만 적는다
    const from = typeof input.from === "string" ? input.from : null;
    const parent = from && OPEN_ID.test(from) ? await store.get(from) : null;
    if (!(await deps.admit("share", owner, OPEN_LIMITS.sharesPerDay))) return fail(429, "OPEN_DAILY");
    const id = newId();
    await store.put({ id, owner, ...next, from: sampleOf(from) || parent?.state === "open" ? from : null, state: "open", reporters: [], createdAt: now, updatedAt: now });
    return { status: 200, body: { id } };
  }

  const row = typeof input.id === "string" && OPEN_ID.test(input.id) ? await store.get(input.id) : null;
  const operator = deps.operator?.(identity) === true;
  if (!row || (row.state !== "open" && row.owner !== owner && !operator)) return fail(404, "OPEN_MISSING");

  // 운영자 — 가려진 사업 · 고칠 점을 다시 보이게, 아니면 지운다
  if (input.op === "restore") {
    if (!operator) return fail(404, "OPEN_MISSING");
    if (input.suggestion === undefined) { await store.put({ ...row, state: "open", reporters: seenMarks(row.reporters) }); return { status: 200, body: { id: row.id } }; }
    const item = typeof input.suggestion === "string" && OPEN_ID.test(input.suggestion) ? await store.suggestion(input.suggestion) : null;
    if (!item || item.businessId !== row.id || item.state !== "held") return fail(404, "OPEN_MISSING");
    await store.putSuggestion({ ...item, state: "new", reporters: seenMarks(item.reporters) });
    return { status: 200, body: { id: item.id } };
  }
  if (input.op === "close" && (row.owner === owner || (operator && row.state === "held"))) { await store.remove(row.id); return { status: 200, body: { id: row.id } }; }
  if (row.state !== "open") return fail(404, "OPEN_MISSING");

  if (input.op === "suggest") {
    // 내 사업에 스스로 적고 반영해 '반영한 제안' 수를 올리지 못하게
    if (row.owner === owner) return fail(403, "OPEN_OWN");
    const text = openText(input.text, OPEN_LIMITS.suggestion);
    if (!text) return fail(400, "OPEN_TEXT");
    const problem = openTextProblem(text);
    if (problem) return fail(400, problem);
    if (!(await deps.admit("suggest", owner, OPEN_LIMITS.suggestionsPerDay))) return fail(429, "OPEN_DAILY");
    const id = newId();
    await store.putSuggestion({ id, businessId: row.id, owner, text, state: "new", reporters: [], createdAt: now });
    return { status: 200, body: { id } };
  }

  // 여기부터는 올린 사람만 — 남에게는 '없는 사업'과 같은 답
  if (row.owner !== owner) return fail(404, "OPEN_MISSING");
  if (input.op === "edit") {
    const next = clean(input);
    if (typeof next === "string") return fail(400, next);
    if (!(await deps.admit("edit", owner, OPEN_LIMITS.editsPerDay))) return fail(429, "OPEN_DAILY");
    await store.put({ ...row, ...next, updatedAt: raised(row, now) });
    return { status: 200, body: { id: row.id } };
  }
  if (input.op === "mark") {
    const item = typeof input.suggestion === "string" && OPEN_ID.test(input.suggestion) ? await store.suggestion(input.suggestion) : null;
    if (!item || item.businessId !== row.id || item.state === "held") return fail(404, "OPEN_MISSING");
    if (input.state !== "new" && input.state !== "used" && input.state !== "hidden") return fail(400, "OPEN_TEXT");
    await store.putSuggestion({ ...item, state: input.state });
    // 제안을 반영하면 사업도 '고친 것' — 목록에서 위로
    if (input.state === "used") await store.put({ ...row, updatedAt: raised(row, now) });
    return { status: 200, body: { id: item.id } };
  }
  return fail(400, "OPEN_TEXT");
}

/**
 * 신고(lib/reports/reports.ts 가 부른다) — 있는 글이면 이름을 돌려준다. 로그인한 계정의 신고만 세어 서로 다른 셋이면 내린다
 * (로그인 전 신고도 운영팀에 가지만 저절로 내리지는 않는다 — 한 사람이 여러 번 눌러 남의 글을 내리지 못하게).
 */
export async function reportOpen(kind: "business" | "suggestion", ref: unknown, reporter: string | null, deps: OpenDeps): Promise<{ label: string; held: boolean } | null> {
  const store = await ready(deps);
  if (!store || typeof ref !== "string" || !OPEN_ID.test(ref)) return null;
  const row = kind === "business" ? await store.get(ref) : await store.suggestion(ref);
  if (!row || row.state === "held") return null;
  const label = "name" in row ? row.name : row.text;
  if (!reporter || row.owner === reporter) return { label, held: false };
  const mark = await reporterMark(row.id, reporter);
  if (row.reporters.includes(mark) || row.reporters.includes(`${SEEN}${mark}`)) return { label, held: false };
  const reporters = [...row.reporters, mark], held = freshCount(reporters) >= OPEN_LIMITS.holdAfterReports;
  if ("name" in row) await store.put({ ...row, reporters, state: held ? "held" : row.state });
  else await store.putSuggestion({ ...row, reporters, state: held ? "held" : row.state });
  return { label, held };
}

/* ── 저장소 ── */
export function memoryOpenStore(): OpenStore {
  const rows = new Map<string, OpenRow>(), notes = new Map<string, OpenSuggestionRow>();
  const copy = <T,>(value: T): T => structuredClone(value);
  return {
    async list(limit) { return [...rows.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit).map(copy); },
    async get(id) { const row = rows.get(id); return row ? copy(row) : null; },
    async ofOwner(owner) { return [...rows.values()].filter((row) => row.owner === owner).map(copy); },
    async put(row) { rows.set(row.id, copy(row)); },
    async remove(id) { rows.delete(id); for (const [key, note] of notes) if (note.businessId === id) notes.delete(key); },
    async suggestions(businessId, limit) { return [...notes.values()].filter((note) => note.businessId === businessId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map(copy); },
    async suggestion(id) { const note = notes.get(id); return note ? copy(note) : null; },
    async putSuggestion(row) { notes.set(row.id, copy(row)); },
    async usedCounts(ids) { const out: Record<string, number> = {}; for (const note of notes.values()) if (note.state === "used" && ids.includes(note.businessId)) out[note.businessId] = (out[note.businessId] ?? 0) + 1; return out; },
  };
}

type Supa = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
export const OPEN_TABLE = "open_businesses";
export const OPEN_SUGGESTIONS_TABLE = "open_suggestions";
type DbRow = { id: string; owner_hash: string; name: string; category: ShowcaseCategoryId; stage: ShowcaseStage; region: OpenRegion; line: string; cost_band: ShowcaseCostBand | null; learned: string; from_id: string | null; state: "open" | "held"; reporters: string[]; created_at: string; updated_at: string };
type DbNote = { id: string; business_id: string; owner_hash: string; text: string; state: OpenSuggestionRow["state"]; reporters: string[]; created_at: string };
const rowFrom = (row: DbRow): OpenRow => ({ id: row.id, owner: row.owner_hash, name: row.name, category: row.category, stage: row.stage, region: row.region, line: row.line, costBand: row.cost_band, learned: row.learned, from: row.from_id, state: row.state, reporters: row.reporters ?? [], createdAt: row.created_at, updatedAt: row.updated_at });
const rowTo = (row: OpenRow): DbRow => ({ id: row.id, owner_hash: row.owner, name: row.name, category: row.category, stage: row.stage, region: row.region, line: row.line, cost_band: row.costBand, learned: row.learned, from_id: row.from, state: row.state, reporters: row.reporters, created_at: row.createdAt, updated_at: row.updatedAt });
const noteFrom = (row: DbNote): OpenSuggestionRow => ({ id: row.id, businessId: row.business_id, owner: row.owner_hash, text: row.text, state: row.state, reporters: row.reporters ?? [], createdAt: row.created_at });
const noteTo = (row: OpenSuggestionRow): DbNote => ({ id: row.id, business_id: row.businessId, owner_hash: row.owner, text: row.text, state: row.state, reporters: row.reporters, created_at: row.createdAt });
export function supabaseOpenStore(supabase: Supa): OpenStore {
  const must = <T,>(result: { data: T; error: { message: string } | null }): T => { if (result.error) throw new Error(`${OPEN_TABLE}: ${result.error.message}`); return result.data; };
  return {
    async list(limit) { return (must(await supabase.from(OPEN_TABLE).select("*").eq("state", "open").order("updated_at", { ascending: false }).limit(limit)) as DbRow[]).map(rowFrom); },
    async get(id) { const row = must(await supabase.from(OPEN_TABLE).select("*").eq("id", id).maybeSingle()) as DbRow | null; return row ? rowFrom(row) : null; },
    async ofOwner(owner) { return (must(await supabase.from(OPEN_TABLE).select("*").eq("owner_hash", owner)) as DbRow[]).map(rowFrom); },
    async put(row) { must(await supabase.from(OPEN_TABLE).upsert(rowTo(row), { onConflict: "id" })); },
    async remove(id) { must(await supabase.from(OPEN_TABLE).delete().eq("id", id)); },
    async suggestions(businessId, limit) { return (must(await supabase.from(OPEN_SUGGESTIONS_TABLE).select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(limit)) as DbNote[]).map(noteFrom); },
    async suggestion(id) { const row = must(await supabase.from(OPEN_SUGGESTIONS_TABLE).select("*").eq("id", id).maybeSingle()) as DbNote | null; return row ? noteFrom(row) : null; },
    async putSuggestion(row) { must(await supabase.from(OPEN_SUGGESTIONS_TABLE).upsert(noteTo(row), { onConflict: "id" })); },
    async usedCounts(ids) {
      const out: Record<string, number> = {};
      if (!ids.length) return out;
      for (const row of must(await supabase.from(OPEN_SUGGESTIONS_TABLE).select("business_id").eq("state", "used").in("business_id", [...ids]).limit(5000)) as Array<{ business_id: string }>) out[row.business_id] = (out[row.business_id] ?? 0) + 1;
      return out;
    },
  };
}
