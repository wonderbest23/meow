import type { SupabaseClient } from "@supabase/supabase-js";
import { IDENTITY_SITE } from "../identity";
import { vaultLoginEnabled } from "../vault-login/items";
import type { Envelope } from "./crypto";

/*
 * 금고 저장소 경계 — 암호문만 오간다. 평문 · 열쇠는 이 경계를 넘지 않는다.
 *   MemorySealedStore   개발 · 시험용(프로세스 메모리)
 *   SupabaseSealedStore 운영용 — 표 agent_sealed_items(마이그레이션 20261203120000). 서비스 역할만 접근
 *                       금고형 로그인의 새 종류(2단계 키 · 앱 비밀번호 · API 키 · 주소 · 전화)는 새 표 agent_vault_items(마이그레이션 20261207153000) — 기존 표의 kind 제약을 바꾸지 않으려고.
 *                       새 표는 스위치 AGENT_VAULT_LOGIN_ENABLED="1" 일 때만 읽고 쓴다(꺼져 있으면 표가 없어도 지금과 같다)
 * 지우기는 줄을 실제로 지운다(지웠다는 표시만 하는 방식이 아니다).
 */

/**
 * 금고 종류 — 사이트 로그인(아이디 · 비밀번호) · 로그인 상태(쿠키 묶음) · 본인확인 정보(이름 · 생년월일 · 휴대폰 — lib/agent/identity.ts)
 *   + 금고형 로그인(lib/agent/vault-login/items.ts): 사이트 2단계 키(totp) · 앱 비밀번호 · API 키 · 주소 · 전화.
 * 카드 번호 · 주민등록번호 원문은 종류에 없다. 본인확인 정보는 자리 이름이 IDENTITY_SITE 인 한 줄뿐이다(손님마다 하나).
 */
export type SealedKind = "login" | "session" | "identity" | "totp" | "app_password" | "api_key" | "address" | "phone";
/** 새 표(agent_vault_items)에 가는 종류 */
export const ITEM_TABLE_KINDS: readonly SealedKind[] = ["totp", "app_password", "api_key", "address", "phone"];
/** 이름(label)마다 여러 개를 두는 종류 — 같은 손님 · 자리 · 종류라도 이름이 다르면 따로 */
export const NAMED_KINDS: readonly SealedKind[] = ["address", "phone"];
/** 같은 줄로 보는 열쇠 — 이름 붙는 종류는 이름까지 */
export const sameSlot = (a: Pick<SealedRow, "customerId" | "site" | "kind" | "label">, b: Pick<SealedRow, "customerId" | "site" | "kind" | "label">) =>
  a.customerId === b.customerId && a.site === b.site && a.kind === b.kind && (!NAMED_KINDS.includes(a.kind) || a.label === b.label);

export type SealedRow = Envelope & {
  id: string;
  customerId: string;
  site: string;
  kind: SealedKind;
  /** 손님에게 보일 이름 — 비밀이 아니다(예: '홈택스 로그인') */
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export interface SealedStore {
  /** 같은 손님 · 사이트 · 종류(이름 붙는 종류는 이름까지)는 하나만 — 있으면 바꾼다 */
  put(row: SealedRow): Promise<void>;
  get(customerId: string, id: string): Promise<SealedRow | null>;
  list(customerId: string): Promise<SealedRow[]>;
  touch(customerId: string, id: string, at: string): Promise<void>;
  /** 실제로 지운다. 지운 줄 수 */
  remove(customerId: string, id: string): Promise<number>;
  removeAll(customerId: string): Promise<number>;
}

export class MemorySealedStore implements SealedStore {
  private rows: SealedRow[] = [];
  async put(row: SealedRow) {
    this.rows = this.rows.filter((item) => !sameSlot(item, row));
    this.rows.push({ ...row });
  }
  async get(customerId: string, id: string) { const row = this.rows.find((item) => item.customerId === customerId && item.id === id); return row ? { ...row } : null; }
  async list(customerId: string) { return this.rows.filter((item) => item.customerId === customerId).map((item) => ({ ...item })); }
  async touch(customerId: string, id: string, at: string) { const row = this.rows.find((item) => item.customerId === customerId && item.id === id); if (row) row.lastUsedAt = at; }
  async remove(customerId: string, id: string) { const before = this.rows.length; this.rows = this.rows.filter((item) => !(item.customerId === customerId && item.id === id)); return before - this.rows.length; }
  async removeAll(customerId: string) { const before = this.rows.length; this.rows = this.rows.filter((item) => item.customerId !== customerId); return before - this.rows.length; }
  /** 시험용 — 저장된 줄을 그대로(암호문 확인) */
  dump(): SealedRow[] { return this.rows.map((item) => ({ ...item })); }
}

const TABLE = "agent_sealed_items";
/*
 * DB 표의 kind 칸은 'login' · 'session' 만 받는다(마이그레이션 20261203120000 의 제약). 표를 바꾸지 않으려고 본인확인 줄은 DB 에 kind='session' 으로 적고,
 * 자리 이름(site = IDENTITY_SITE)으로 구별한다 — 읽을 때 되돌린다. 암호문은 종류 identity 에 묶여 있어(AAD) 로그인 상태로는 열리지 않는다.
 */
type DbKind = "login" | "session";
const dbKind = (row: Pick<SealedRow, "kind">): DbKind => (row.kind === "identity" ? "session" : row.kind === "login" ? "login" : "session");
const rowKind = (row: { site: string; kind: DbKind }): SealedKind => (row.site === IDENTITY_SITE ? "identity" : row.kind);
const ITEMS = "agent_vault_items";
type ItemDbRow = Omit<DbRow, "kind"> & { kind: SealedKind };
const fromItemDb = (row: ItemDbRow): SealedRow => ({ ...fromDb({ ...row, kind: "login" }), kind: row.kind });
const toItemDb = (row: SealedRow): ItemDbRow => ({ ...toDb(row), kind: row.kind });
type DbRow = { id: string; owner_id: string; site: string; kind: DbKind; label: string; key_version: string; wrapped_key: string; wrap_nonce: string; ciphertext: string; nonce: string; created_at: string; last_used_at: string | null };
const COLUMNS = "id,owner_id,site,kind,label,key_version,wrapped_key,wrap_nonce,ciphertext,nonce,created_at,last_used_at";
const fromDb = (row: DbRow): SealedRow => ({ id: row.id, customerId: row.owner_id, site: row.site, kind: rowKind(row), label: row.label, keyVersion: row.key_version, wrappedKey: row.wrapped_key, wrapNonce: row.wrap_nonce, ciphertext: row.ciphertext, nonce: row.nonce, createdAt: row.created_at, lastUsedAt: row.last_used_at });
const toDb = (row: SealedRow): DbRow => ({ id: row.id, owner_id: row.customerId, site: row.site, kind: dbKind(row), label: row.label, key_version: row.keyVersion, wrapped_key: row.wrappedKey, wrap_nonce: row.wrapNonce, ciphertext: row.ciphertext, nonce: row.nonce, created_at: row.createdAt, last_used_at: row.lastUsedAt });
/** DB 오류 글에는 줄 내용이 섞일 수 있어 그대로 내보내지 않는다 */
const fail = (what: string) => new Error(`금고 저장소: ${what}에 실패했어요`);

/** 운영용 저장소 — 서비스 역할 클라이언트(lib/persistence.ts 의 getServerSupabase)를 받아 쓴다. items: 새 표(agent_vault_items)를 쓰는가(기본 = 스위치) */
export class SupabaseSealedStore implements SealedStore {
  private readonly items: boolean;
  constructor(private readonly client: SupabaseClient, opts: { items?: boolean } = {}) { this.items = opts.items ?? vaultLoginEnabled(); }
  private tables(): string[] { return this.items ? [TABLE, ITEMS] : [TABLE]; }
  async put(row: SealedRow) {
    if (ITEM_TABLE_KINDS.includes(row.kind)) {
      if (!this.items) throw fail("넣기");
      const { error } = await this.client.from(ITEMS).upsert(toItemDb(row), { onConflict: "owner_id,site,kind,label" });
      if (error) throw fail("넣기");
      return;
    }
    const { error } = await this.client.from(TABLE).upsert(toDb(row), { onConflict: "owner_id,site,kind" });
    if (error) throw fail("넣기");
  }
  async get(customerId: string, id: string) {
    const { data, error } = await this.client.from(TABLE).select(COLUMNS).eq("owner_id", customerId).eq("id", id).maybeSingle();
    if (error) throw fail("읽기");
    if (data) return fromDb(data as DbRow);
    if (!this.items) return null;
    const more = await this.client.from(ITEMS).select(COLUMNS).eq("owner_id", customerId).eq("id", id).maybeSingle();
    if (more.error) throw fail("읽기");
    return more.data ? fromItemDb(more.data as ItemDbRow) : null;
  }
  async list(customerId: string) {
    const { data, error } = await this.client.from(TABLE).select(COLUMNS).eq("owner_id", customerId).order("created_at");
    if (error) throw fail("읽기");
    const rows = ((data ?? []) as DbRow[]).map(fromDb);
    if (!this.items) return rows;
    const more = await this.client.from(ITEMS).select(COLUMNS).eq("owner_id", customerId).order("created_at");
    if (more.error) throw fail("읽기");
    return [...rows, ...((more.data ?? []) as ItemDbRow[]).map(fromItemDb)];
  }
  async touch(customerId: string, id: string, at: string) {
    for (const table of this.tables()) {
      const { error } = await this.client.from(table).update({ last_used_at: at }).eq("owner_id", customerId).eq("id", id);
      if (error) throw fail("쓴 때 적기");
    }
  }
  async remove(customerId: string, id: string) {
    let removed = 0;
    for (const table of this.tables()) {
      const { data, error } = await this.client.from(table).delete().eq("owner_id", customerId).eq("id", id).select("id");
      if (error) throw fail("지우기");
      removed += data?.length ?? 0;
    }
    return removed;
  }
  async removeAll(customerId: string) {
    let removed = 0;
    for (const table of this.tables()) {
      const { data, error } = await this.client.from(table).delete().eq("owner_id", customerId).select("id");
      if (error) throw fail("지우기");
      removed += data?.length ?? 0;
    }
    return removed;
  }
}
