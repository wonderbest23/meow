import type { ShowcaseCategoryId, ShowcaseCostBand, ShowcaseStage } from "../explore/showcase-data";
import type { OpenRegion, OpenSuggestionState } from "./open-config";

/*
 * 열린 사업의 저장소 — 줄의 꼴과 읽고 쓰는 길. 운영은 표 셋(supabase/migrations/20261225120000_open_businesses.sql), 미리보기와 시험은 메모리. 판단은 open-businesses.ts.
 *   있는 줄을 통째로 덮어쓰는 길은 없다: 바꿀 칸만 적고(change), 읽은 뒤 가려졌거나 신고가 더 들어왔으면 바꾸지 않고 false 를 돌려준다 — 고치기가 신고를 지우지 못하게.
 */
export type OpenRow = {
  id: string; owner: string; name: string; category: ShowcaseCategoryId; stage: ShowcaseStage; region: OpenRegion; line: string; costBand: ShowcaseCostBand | null;
  learned: string; from: string | null; state: "open" | "held"; reporters: string[]; createdAt: string; updatedAt: string;
};
/** 고칠 점 — 가려짐(held)은 처지(state)와 따로 둔다: 되돌리면 반영 · 숨김이 그대로 남는다 */
export type OpenSuggestionRow = { id: string; businessId: string; owner: string; text: string; state: OpenSuggestionState; held: boolean; reporters: string[]; createdAt: string };
/** 신고가 있던 사업을 내린 자리 — 글은 없고, 같은 글인지 알아볼 표시(prints)와 신고 표시만. removed 는 운영팀이 지운 글(다시 올릴 수 없다) */
export type OpenClosed = { id: string; owner: string; prints: string[]; state: "open" | "held" | "removed"; reporters: string[]; closedAt: string };
/** 이럴 때만 바꾼다 — 가려졌는가 · (주면) 신고 표시가 읽을 때와 같은가 */
export type OpenWhen = { held: boolean; reporters?: readonly string[] };

export interface OpenStore {
  list(limit: number): Promise<OpenRow[]>;
  get(id: string): Promise<OpenRow | null>;
  ofOwner(owner: string): Promise<OpenRow[]>;
  /** 이미 있는 번호이거나 같은 계정의 똑같은 글이면 false(두 번 누름) */
  add(row: OpenRow): Promise<boolean>;
  change(id: string, when: OpenWhen, patch: Partial<Omit<OpenRow, "id" | "owner">>): Promise<boolean>;
  /** 지운다(받은 고칠 점도 함께) */
  remove(id: string, when: OpenWhen): Promise<boolean>;
  suggestions(businessId: string, limit: number): Promise<OpenSuggestionRow[]>;
  suggestion(id: string): Promise<OpenSuggestionRow | null>;
  /** 한 사람이 한 사업에 적은 고칠 점 */
  suggestionsBy(businessId: string, owner: string): Promise<OpenSuggestionRow[]>;
  addSuggestion(row: OpenSuggestionRow): Promise<void>;
  changeSuggestion(id: string, when: OpenWhen, patch: Partial<Pick<OpenSuggestionRow, "state" | "held" | "reporters">>): Promise<boolean>;
  /** 사업마다 반영한 제안 수(가려진 것은 빼고) */
  usedCounts(ids: readonly string[]): Promise<Record<string, number>>;
  closed(owner: string): Promise<OpenClosed[]>;
  keepClosed(row: OpenClosed): Promise<void>;
  dropClosed(id: string): Promise<void>;
}

export function memoryOpenStore(): OpenStore {
  const rows = new Map<string, OpenRow>(), notes = new Map<string, OpenSuggestionRow>(), gone = new Map<string, OpenClosed>();
  const copy = <T,>(value: T): T => structuredClone(value);
  const fits = (when: OpenWhen, held: boolean, reporters: readonly string[]) => when.held === held && (!when.reporters || when.reporters.join() === reporters.join());
  return {
    async list(limit) { return [...rows.values()].filter((row) => row.state === "open").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit).map(copy); },
    async get(id) { const row = rows.get(id); return row ? copy(row) : null; },
    async ofOwner(owner) { return [...rows.values()].filter((row) => row.owner === owner).map(copy); },
    async add(row) { if (rows.has(row.id) || [...rows.values()].some((item) => item.owner === row.owner && item.name === row.name && item.line === row.line && item.learned === row.learned)) return false; rows.set(row.id, copy(row)); return true; },
    async change(id, when, patch) { const row = rows.get(id); if (!row || !fits(when, row.state === "held", row.reporters)) return false; rows.set(id, copy({ ...row, ...patch })); return true; },
    async remove(id, when) {
      const row = rows.get(id);
      if (!row || !fits(when, row.state === "held", row.reporters)) return false;
      rows.delete(id); for (const [key, note] of notes) if (note.businessId === id) notes.delete(key);
      return true;
    },
    async suggestions(businessId, limit) { return [...notes.values()].filter((note) => note.businessId === businessId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map(copy); },
    async suggestion(id) { const note = notes.get(id); return note ? copy(note) : null; },
    async suggestionsBy(businessId, owner) { return [...notes.values()].filter((note) => note.businessId === businessId && note.owner === owner).map(copy); },
    async addSuggestion(row) { if (notes.has(row.id)) throw new Error("이미 있는 번호"); notes.set(row.id, copy(row)); },
    async changeSuggestion(id, when, patch) { const note = notes.get(id); if (!note || !fits(when, note.held, note.reporters)) return false; notes.set(id, copy({ ...note, ...patch })); return true; },
    async usedCounts(ids) { const out: Record<string, number> = {}; for (const note of notes.values()) if (note.state === "used" && !note.held && ids.includes(note.businessId)) out[note.businessId] = (out[note.businessId] ?? 0) + 1; return out; },
    async closed(owner) { return [...gone.values()].filter((row) => row.owner === owner).map(copy); },
    async keepClosed(row) { gone.set(row.id, copy(row)); },
    async dropClosed(id) { gone.delete(id); },
  };
}

/* ── 운영 DB ── */
type Supa = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
export const OPEN_TABLE = "open_businesses";
export const OPEN_SUGGESTIONS_TABLE = "open_suggestions";
export const OPEN_CLOSED_TABLE = "open_closed";
/** 칸 이름 — 여기 없는 칸은 이름이 같다 */
const COLUMN: Record<string, string> = { owner: "owner_hash", costBand: "cost_band", from: "from_id", createdAt: "created_at", updatedAt: "updated_at", businessId: "business_id", closedAt: "closed_at" };
const FIELD = Object.fromEntries(Object.entries(COLUMN).map(([field, column]) => [column, field]));
const renamed = (value: object, names: Record<string, string>) => Object.fromEntries(Object.entries(value).map(([key, item]) => [names[key] ?? key, item]));
const toDb = (value: object) => renamed(value, COLUMN);
const fromDb = <T,>(value: unknown) => renamed(value as object, FIELD) as T;

export function supabaseOpenStore(supabase: Supa): OpenStore {
  const must = <T,>(result: { data: T; error: { message: string } | null }): T => { if (result.error) throw new Error(`${OPEN_TABLE}: ${result.error.message}`); return result.data; };
  const rowsOf = <T,>(result: { data: unknown; error: { message: string } | null }) => (must(result) as unknown[]).map((row) => fromDb<T>(row));
  const oneOf = <T,>(result: { data: unknown; error: { message: string } | null }) => { const row = must(result); return row ? fromDb<T>(row) : null; };
  /** 조건에 맞는 줄에만 — 신고 표시는 배열 그대로 견준다(표시는 16진수와 앞의 - 뿐이라 따옴표가 필요 없다) */
  const only = async (query: any, id: string, held: [string, string | boolean], reporters?: readonly string[]) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const picked = query.eq("id", id).eq(held[0], held[1]);
    return (must(await (reporters ? picked.eq("reporters", `{${reporters.join(",")}}`) : picked).select("id")) as unknown[]).length > 0;
  };
  const businessHeld = (when: OpenWhen): [string, string] => ["state", when.held ? "held" : "open"];
  return {
    async list(limit) { return rowsOf<OpenRow>(await supabase.from(OPEN_TABLE).select("*").eq("state", "open").order("updated_at", { ascending: false }).limit(limit)); },
    async get(id) { return oneOf<OpenRow>(await supabase.from(OPEN_TABLE).select("*").eq("id", id).maybeSingle()); },
    async ofOwner(owner) { return rowsOf<OpenRow>(await supabase.from(OPEN_TABLE).select("*").eq("owner_hash", owner)); },
    async add(row) { const result = await supabase.from(OPEN_TABLE).insert(toDb(row)); if (result.error?.code === "23505") return false; must(result); return true; },
    async change(id, when, patch) { return only(supabase.from(OPEN_TABLE).update(toDb(patch)), id, businessHeld(when), when.reporters); },
    async remove(id, when) { return only(supabase.from(OPEN_TABLE).delete(), id, businessHeld(when), when.reporters); },
    async suggestions(businessId, limit) { return rowsOf<OpenSuggestionRow>(await supabase.from(OPEN_SUGGESTIONS_TABLE).select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(limit)); },
    async suggestion(id) { return oneOf<OpenSuggestionRow>(await supabase.from(OPEN_SUGGESTIONS_TABLE).select("*").eq("id", id).maybeSingle()); },
    async suggestionsBy(businessId, owner) { return rowsOf<OpenSuggestionRow>(await supabase.from(OPEN_SUGGESTIONS_TABLE).select("*").eq("business_id", businessId).eq("owner_hash", owner)); },
    async addSuggestion(row) { must(await supabase.from(OPEN_SUGGESTIONS_TABLE).insert(toDb(row))); },
    async changeSuggestion(id, when, patch) { return only(supabase.from(OPEN_SUGGESTIONS_TABLE).update(toDb(patch)), id, ["held", when.held], when.reporters); },
    async usedCounts(ids) {
      const out: Record<string, number> = {};
      if (!ids.length) return out;
      for (const row of must(await supabase.from(OPEN_SUGGESTIONS_TABLE).select("business_id").eq("state", "used").eq("held", false).in("business_id", [...ids]).limit(5000)) as Array<{ business_id: string }>) out[row.business_id] = (out[row.business_id] ?? 0) + 1;
      return out;
    },
    async closed(owner) { return rowsOf<OpenClosed>(await supabase.from(OPEN_CLOSED_TABLE).select("*").eq("owner_hash", owner)); },
    async keepClosed(row) { must(await supabase.from(OPEN_CLOSED_TABLE).upsert(toDb(row), { onConflict: "id" })); },
    async dropClosed(id) { must(await supabase.from(OPEN_CLOSED_TABLE).delete().eq("id", id)); },
  };
}
