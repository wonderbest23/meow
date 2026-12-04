/*
 * 시스템 동작 한 벌 — 참고 앱은 화면의 단추가 '동작 이름 + 값'(예: vault_put_phone { label, number })을 서버로 보내고,
 * 서버가 바뀐 화면을 돌려준다(앱 코드: defpackage/dha.java 의 동작 표 go7Var2.put("이름", 처리기)). 우리도 같은 모양으로 둔다.
 *   동작 표   이름 → { 값 규칙, 처리 }. 값 이름은 참고 앱 그대로(필수는 required)
 *   값 읽기   readParams — 표에 없는 값은 버리고, 필수가 없거나 모양이 틀리면 처리 전에 멈춘다(BAD_PARAMS)
 *   저장      주인(ownerHash) 하나에 문서 하나(DocStore) — 운영 표가 없으면(적용 전) 이 서버의 메모리로 이어 간다
 *   화면      처리 뒤 바뀐 화면(ScreenSection[])을 같이 돌려준다 — 화면은 그리기만 한다(app/plan/my/ActionPanel.tsx)
 * 아무것도 가져오지 않는다(시험 · 엣지에서 그대로 돈다). 이 파일은 여러 묶음 PR 에 같은 내용으로 들어간다 — 고칠 때는 모두 같이.
 */
export type Param =
  | { kind: "text"; max: number; required?: boolean; pattern?: RegExp }
  | { kind: "bool"; required?: boolean }
  | { kind: "int"; min: number; max: number; required?: boolean }
  | { kind: "enum"; values: readonly string[]; required?: boolean }
  | { kind: "list"; max: number; item: number; required?: boolean };
export type ParamSpec = Readonly<Record<string, Param>>;
export type Values = Record<string, string | boolean | number | string[] | undefined>;
export type ActionResult = { ok: true; line: string; data?: Record<string, unknown> } | { ok: false; code: string; line: string };
export type ActionDef<Ctx> = { params: ParamSpec; run(values: Values, ctx: Ctx): Promise<ActionResult> | ActionResult };
export type ActionTable<Ctx> = Readonly<Record<string, ActionDef<Ctx>>>;

const CONTROL = /[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩؜]/g;
export const cleanText = (value: string, max: number) => value.replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function readParams(spec: ParamSpec, raw: unknown): { ok: true; values: Values } | { ok: false; code: "BAD_PARAMS"; line: string; name: string } {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const values: Values = {};
  const bad = (name: string) => ({ ok: false as const, code: "BAD_PARAMS" as const, line: "입력한 값을 다시 확인해 주세요.", name });
  for (const [name, rule] of Object.entries(spec)) {
    const value = input[name];
    if (value === undefined || value === null || value === "") { if (rule.required) return bad(name); continue; }
    if (rule.kind === "text") {
      if (typeof value !== "string") return bad(name);
      // 모양 규칙은 자르기 전 글 전체에 — 길게 넣은 값의 앞부분만 통과시키지 않는다(카드 번호 16자리 → '끝 4자리' 칸)
      const full = cleanText(value, 4_000);
      if (rule.pattern && full && !rule.pattern.test(full)) return bad(name);
      const text = full.slice(0, rule.max);
      if (!text && rule.required) return bad(name);
      if (text) values[name] = text;
    } else if (rule.kind === "bool") {
      if (typeof value !== "boolean") return bad(name);
      values[name] = value;
    } else if (rule.kind === "int") {
      if (typeof value !== "number" || !Number.isInteger(value) || value < rule.min || value > rule.max) return bad(name);
      values[name] = value;
    } else if (rule.kind === "enum") {
      if (typeof value !== "string" || !rule.values.includes(value)) return bad(name);
      values[name] = value;
    } else {
      if (!Array.isArray(value) || value.length > rule.max || value.some((item) => typeof item !== "string")) return bad(name);
      values[name] = [...new Set((value as string[]).map((item) => cleanText(item, rule.item)).filter(Boolean))];
    }
  }
  return { ok: true, values };
}

/** 몸 { action, params } 하나를 처리한다. 표에 없는 이름은 404 성격(UNKNOWN_ACTION) */
export async function runAction<Ctx>(table: ActionTable<Ctx>, body: unknown, ctx: Ctx): Promise<{ status: number; result: ActionResult; action: string | null }> {
  const input = body && typeof body === "object" ? (body as { action?: unknown; params?: unknown }) : {};
  const action = typeof input.action === "string" && Object.hasOwn(table, input.action) ? input.action : null;
  if (!action) return { status: 404, action: null, result: { ok: false, code: "UNKNOWN_ACTION", line: "지금은 할 수 없는 동작이에요." } };
  const def = table[action]!;
  const read = readParams(def.params, input.params);
  if (!read.ok) return { status: 400, action, result: read };
  const result = await def.run(read.values, ctx);
  return { status: result.ok ? 200 : 409, action, result };
}

/* ── 주인 하나에 문서 하나 ── */
export type DocStore<T> = { mode(): "db" | "memory"; read(owner: string): Promise<T>; write(owner: string, doc: T): Promise<void> };

export function memoryDocs<T>(fresh: () => T, normalize: (raw: unknown) => T = (raw) => raw as T): DocStore<T> {
  const docs = new Map<string, string>();
  return {
    mode: () => "memory",
    async read(owner) { const raw = docs.get(owner); return raw ? normalize(JSON.parse(raw)) : fresh(); },
    async write(owner, doc) { docs.set(owner, JSON.stringify(doc)); },
  };
}

type Db = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const MISSING = new Set(["PGRST205", "42P01"]);
export class DocTableMissing extends Error {}
/** 운영 표(owner_hash 기본 열쇠 · doc jsonb · updated_at) — 서비스 열쇠만(RLS 켬). 표가 없으면 DocTableMissing */
export function supabaseDocs<T>(db: Db, table: string, fresh: () => T, normalize: (raw: unknown) => T): DocStore<T> {
  const check = (error: { code?: string } | null, what: string) => {
    if (!error) return;
    if (MISSING.has(error.code ?? "")) throw new DocTableMissing(`${table} ${what}`);
    throw Object.assign(new Error(`${table} ${what} ${error.code ?? "error"}`), { code: error.code });
  };
  return {
    mode: () => "db",
    async read(owner) {
      const found = await db.from(table).select("doc").eq("owner_hash", owner).maybeSingle();
      check(found.error, "read");
      return found.data ? normalize((found.data as { doc: unknown }).doc) : fresh();
    },
    async write(owner, doc) {
      const saved = await db.from(table).upsert({ owner_hash: owner, doc, updated_at: new Date().toISOString() }, { onConflict: "owner_hash" });
      check(saved.error, "write");
    },
  };
}
/** 표가 없을 때만 메모리로 넘어간다(그 밖의 오류는 그대로 던진다) */
export function withDocFallback<T>(primary: DocStore<T> | null, memory: DocStore<T>): DocStore<T> {
  if (!primary) return memory;
  let missing = false;
  const pick = () => (missing ? memory : primary);
  const guard = async <R>(run: (store: DocStore<T>) => Promise<R>) => {
    try { return await run(pick()); } catch (error) { if (!(error instanceof DocTableMissing)) throw error; missing = true; return run(memory); }
  };
  return { mode: () => pick().mode(), read: (owner) => guard((store) => store.read(owner)), write: (owner, doc) => guard((store) => store.write(owner, doc)) };
}

/* ── 화면 모양(서버가 만들고 화면은 그리기만) ── */
export type ScreenField = { name: string; label: string; type?: "text" | "tel" | "number" | "date" | "url" | "image"; required?: boolean; max?: number; value?: string };
export type ScreenButton = { label: string; action: string; params?: Values; fields?: ScreenField[]; danger?: boolean; confirm?: string };
export type ScreenRow = { id: string; label: string; value?: string; note?: string; toggle?: { action: string; params: Values; key: string; on: boolean }; buttons?: ScreenButton[] };
export type ScreenSection = { id: string; title: string; rows: ScreenRow[]; empty?: string; buttons?: ScreenButton[] };

export const nowIso = (now: Date) => now.toISOString();
export const ok = (line: string, data?: Record<string, unknown>): ActionResult => ({ ok: true, line, ...(data ? { data } : {}) });
export const fail = (code: string, line: string): ActionResult => ({ ok: false, code, line });
