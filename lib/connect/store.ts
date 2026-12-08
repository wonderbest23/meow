import type { SupabaseClient } from "@supabase/supabase-js";
import { open, seal, type Binding, type Envelope, type KeyRing } from "../agent/vault-sealed/crypto";
import type { PinnedTool } from "./mcp-client";

/*
 * 연결 저장소 — 표 셋(supabase/migrations/20261204150230_connections.sql). 서비스 역할로만 닿는다.
 *   connections         이름 · 서버 주소 · 상태 · 도구 고정본 · OAuth 정보(공개 값만: 권한 서버 · 토큰 주소 · 철회 주소 · 클라이언트 번호 · 자원)
 *   connection_secrets  접근 · 갱신 열쇠와 클라이언트 비밀을 **통째로** 봉인한 봉투(CONNECT_VAULT_KEY). 평문 칸이 없다
 *   connection_events   사용 기록 — 시각 · 연결 · 행동 · 도구 이름 · 결과. 열쇠 · 입력값 · 결과 내용은 없다
 * 열쇠 봉인 · 열기는 이 파일의 sealSecret / openSecret 만 한다(봉투는 연결 번호 · 계정 해시 · 서비스 · 종류에 묶인다 — 다른 줄로 옮기면 안 열린다).
 * 종류(kind) 둘: mcp_oauth(앱 연결 — OAuth 열쇠) · api_key(바깥 연동 — 손님이 업체에서 받은 열쇠 칸 묶음, lib/integrations/catalog.ts). 목록은 종류별로 읽는다(기본 mcp_oauth).
 *   api_key 의 봉투 내용은 { fields: { 칸 이름: 값 } } — 봉인 · 열기는 같은 길(sealSecret · openKeyFields), 같은 묶음(연결 번호 · 계정 · 업체 · 종류).
 * 합성 미리보기 · 시험은 MemoryConnectStore. 규칙 시험: scripts/connect-mcp.test.ts · scripts/integrations-connect.test.ts
 */
export const CONNECTIONS = "connections", SECRETS = "connection_secrets", EVENTS = "connection_events";
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

export type ConnectionStatus = "active" | "needs_reauth" | "tools_changed" | "paused" | "revoked";
export type OAuthPublic = { issuer: string; tokenEndpoint: string; revocationEndpoint: string | null; clientId: string; resource: string };
export type ConnectionKind = "mcp_oauth" | "api_key";
export type ConnectionRecord = {
  id: string;
  ownerHash: string;
  kind: ConnectionKind;
  provider: string;
  label: string;
  serverUrl: string;
  status: ConnectionStatus;
  scopes: string[];
  toolsPinned: PinnedTool[];
  toolsHash: string;
  oauth: OAuthPublic;
  createdAt: string;
  lastUsedAt: string | null;
};
/** 봉인하는 것 — 이 모양 그대로 JSON 으로 잠근다 */
export type SecretPayload = { accessToken: string; refreshToken: string | null; clientSecret: string | null };
/** api_key 연결이 봉인하는 것 — 업체 표(lib/integrations/catalog.ts)의 넣을 칸 이름 → 값 */
export type KeyFieldsPayload = { fields: Record<string, string> };
export type SecretRecord = { connectionId: string; ownerHash: string; envelope: Envelope; accessExpiresAt: string | null };
export type EventAction = "connect" | "disconnect" | "refresh" | "token_sent" | "blocked" | "send" | "save" | "asked" | "approved" | "declined";
export type EventRecord = { ownerHash: string; connectionId: string | null; provider: string; action: EventAction; tool?: string; context?: string; result: "pending" | "ok" | "error" | "blocked" };

export interface ConnectStore {
  /** 그 계정의 연결 — 종류별(기본 mcp_oauth: 앱 연결 화면 · 철회 길이 예전 그대로) */
  list(ownerHash: string, kind?: ConnectionKind): Promise<ConnectionRecord[]>;
  get(ownerHash: string, id: string): Promise<ConnectionRecord | null>;
  /** 연결 줄과 비밀 줄을 같이 넣는다(비밀이 실패하면 연결 줄도 지운다) */
  insert(record: ConnectionRecord, secret: SecretRecord): Promise<void>;
  readSecret(ownerHash: string, id: string): Promise<SecretRecord | null>;
  /** 사용 기록 — 실패하면 던진다(부른 쪽이 그 일을 하지 않는다) */
  log(event: EventRecord): Promise<void>;
  /** 연결 하나 지우기(비밀 · 연결 줄). 지운 연결 줄 수 */
  remove(ownerHash: string, id: string): Promise<number>;
  /** 회원 탈퇴 — 그 계정의 세 표 줄을 모두 지운다. 지운 줄 수 */
  removeOwner(ownerHash: string): Promise<number>;
}

const bindingOf = (record: Pick<ConnectionRecord, "id" | "ownerHash" | "provider" | "kind">): Binding => ({ id: record.id, customerId: record.ownerHash, site: record.provider, kind: record.kind });

export async function sealSecret(ring: KeyRing, record: Pick<ConnectionRecord, "id" | "ownerHash" | "provider" | "kind">, payload: SecretPayload | KeyFieldsPayload, accessExpiresAt: string | null): Promise<SecretRecord> {
  return { connectionId: record.id, ownerHash: record.ownerHash, envelope: await seal(ring, bindingOf(record), JSON.stringify(payload)), accessExpiresAt };
}
export async function openSecret(ring: KeyRing, record: Pick<ConnectionRecord, "id" | "ownerHash" | "provider" | "kind">, secret: SecretRecord): Promise<SecretPayload> {
  const value = JSON.parse(await open(ring, bindingOf(record), secret.envelope)) as Partial<SecretPayload>;
  if (typeof value.accessToken !== "string") throw new Error("금고를 열지 못했어요");
  return { accessToken: value.accessToken, refreshToken: typeof value.refreshToken === "string" ? value.refreshToken : null, clientSecret: typeof value.clientSecret === "string" ? value.clientSecret : null };
}
/** api_key 연결의 열쇠 칸 묶음을 연다 — 종류가 api_key 가 아니거나 모양이 틀리면 던진다(값은 오류에 넣지 않는다) */
export async function openKeyFields(ring: KeyRing, record: Pick<ConnectionRecord, "id" | "ownerHash" | "provider" | "kind">, secret: SecretRecord): Promise<Record<string, string>> {
  if (record.kind !== "api_key") throw new Error("금고를 열지 못했어요");
  const value = JSON.parse(await open(ring, bindingOf(record), secret.envelope)) as Partial<KeyFieldsPayload>;
  const fields = value && typeof value.fields === "object" && value.fields ? value.fields : null;
  if (!fields || Object.values(fields).some((item) => typeof item !== "string")) throw new Error("금고를 열지 못했어요");
  return { ...fields } as Record<string, string>;
}

/* ── 메모리(합성 미리보기 · 시험) ── */
export class MemoryConnectStore implements ConnectStore {
  connections = new Map<string, ConnectionRecord>();
  secrets = new Map<string, SecretRecord>();
  events: Array<EventRecord & { at: string }> = [];
  failLog = false;
  async list(ownerHash: string, kind: ConnectionKind = "mcp_oauth") { return [...this.connections.values()].filter((row) => row.ownerHash === ownerHash && row.kind === kind).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); }
  async get(ownerHash: string, id: string) { const row = this.connections.get(id); return row && row.ownerHash === ownerHash ? row : null; }
  async insert(record: ConnectionRecord, secret: SecretRecord) { this.connections.set(record.id, record); this.secrets.set(secret.connectionId, secret); }
  async readSecret(ownerHash: string, id: string) { const row = this.secrets.get(id); return row && row.ownerHash === ownerHash ? row : null; }
  async log(event: EventRecord) { if (this.failLog) throw new Error("CONNECT_LOG_FAILED"); this.events.push({ ...event, at: new Date().toISOString() }); }
  async remove(ownerHash: string, id: string) {
    const row = await this.get(ownerHash, id);
    if (!row) return 0;
    this.secrets.delete(id); this.connections.delete(id);
    return 1;
  }
  async removeOwner(ownerHash: string) {
    let removed = 0;
    for (const row of [...this.connections.values()].filter((item) => item.ownerHash === ownerHash)) removed += await this.remove(ownerHash, row.id);
    const before = this.events.length;
    this.events = this.events.filter((event) => event.ownerHash !== ownerHash);
    return removed + before - this.events.length;
  }
}

/* ── Supabase(운영) ── */
type Row = Record<string, unknown>;
const toRecord = (row: Row): ConnectionRecord => ({
  id: String(row.id), ownerHash: String(row.owner_hash), kind: row.kind === "api_key" ? "api_key" : "mcp_oauth", provider: String(row.provider), label: String(row.label ?? ""),
  serverUrl: String(row.server_url ?? ""), status: (row.status as ConnectionStatus) ?? "active", scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : [],
  toolsPinned: Array.isArray(row.tools_pinned) ? row.tools_pinned as PinnedTool[] : [], toolsHash: String(row.tools_hash ?? ""),
  oauth: (row.oauth ?? {}) as OAuthPublic, createdAt: String(row.created_at), lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
});
const fail = (table: string, error: { code?: string } | null) => { if (error) throw Object.assign(new Error(`CONNECT_STORE_FAILED:${table}`), { code: error.code }); };

export class SupabaseConnectStore implements ConnectStore {
  constructor(private readonly db: Pick<SupabaseClient, "from">) {}
  private static readonly COLUMNS = "id, owner_hash, kind, provider, label, server_url, status, scopes, tools_pinned, tools_hash, oauth, created_at, last_used_at";
  async list(ownerHash: string, kind: ConnectionKind = "mcp_oauth") {
    const { data, error } = await this.db.from(CONNECTIONS).select(SupabaseConnectStore.COLUMNS).eq("owner_hash", ownerHash).eq("kind", kind).order("created_at", { ascending: true });
    if (error && MISSING_TABLE.has(error.code ?? "")) return [];
    fail(CONNECTIONS, error);
    return (data ?? []).map((row) => toRecord(row as Row));
  }
  async get(ownerHash: string, id: string) {
    const { data, error } = await this.db.from(CONNECTIONS).select(SupabaseConnectStore.COLUMNS).eq("owner_hash", ownerHash).eq("id", id).maybeSingle();
    if (error && MISSING_TABLE.has(error.code ?? "")) return null;
    fail(CONNECTIONS, error);
    return data ? toRecord(data as Row) : null;
  }
  async insert(record: ConnectionRecord, secret: SecretRecord) {
    const inserted = await this.db.from(CONNECTIONS).insert({
      id: record.id, owner_hash: record.ownerHash, kind: record.kind, provider: record.provider, label: record.label, server_url: record.serverUrl || null,
      status: record.status, scopes: record.scopes, tools_pinned: record.kind === "api_key" ? null : record.toolsPinned, tools_hash: record.kind === "api_key" ? null : record.toolsHash, oauth: record.kind === "api_key" ? null : record.oauth, created_at: record.createdAt,
    });
    fail(CONNECTIONS, inserted.error);
    const envelope = secret.envelope;
    const sealed = await this.db.from(SECRETS).insert({
      connection_id: secret.connectionId, owner_hash: secret.ownerHash, key_version: envelope.keyVersion, wrapped_key: envelope.wrappedKey,
      wrap_nonce: envelope.wrapNonce, ciphertext: envelope.ciphertext, nonce: envelope.nonce, access_expires_at: secret.accessExpiresAt,
    });
    if (sealed.error) { await this.db.from(CONNECTIONS).delete().eq("owner_hash", record.ownerHash).eq("id", record.id); fail(SECRETS, sealed.error); }
  }
  async readSecret(ownerHash: string, id: string) {
    const { data, error } = await this.db.from(SECRETS).select("connection_id, owner_hash, key_version, wrapped_key, wrap_nonce, ciphertext, nonce, access_expires_at").eq("owner_hash", ownerHash).eq("connection_id", id).maybeSingle();
    if (error && MISSING_TABLE.has(error.code ?? "")) return null;
    fail(SECRETS, error);
    if (!data) return null;
    const row = data as Row;
    return { connectionId: String(row.connection_id), ownerHash: String(row.owner_hash), accessExpiresAt: row.access_expires_at ? String(row.access_expires_at) : null,
      envelope: { keyVersion: String(row.key_version), wrappedKey: String(row.wrapped_key), wrapNonce: String(row.wrap_nonce), ciphertext: String(row.ciphertext), nonce: String(row.nonce) } };
  }
  async log(event: EventRecord) {
    const { error } = await this.db.from(EVENTS).insert({ owner_hash: event.ownerHash, connection_id: event.connectionId, provider: event.provider, action: event.action, tool: event.tool ?? "", context: event.context ?? "", result: event.result });
    fail(EVENTS, error);
  }
  async remove(ownerHash: string, id: string) {
    const secret = await this.db.from(SECRETS).delete().eq("owner_hash", ownerHash).eq("connection_id", id);
    if (secret.error && !MISSING_TABLE.has(secret.error.code ?? "")) fail(SECRETS, secret.error);
    const { count, error } = await this.db.from(CONNECTIONS).delete({ count: "exact" }).eq("owner_hash", ownerHash).eq("id", id);
    if (error && MISSING_TABLE.has(error.code ?? "")) return 0;
    fail(CONNECTIONS, error);
    return count ?? 0;
  }
  async removeOwner(ownerHash: string) { return removeConnectRows(this.db, ownerHash); }
}

/**
 * 회원 탈퇴 — 그 계정의 연결 · 비밀 · 기록을 모두 지운다(lib/account-delete.ts 가 부른다). 표가 없으면(적용 전) 0줄.
 * 그 밖의 DB 오류는 던진다 — 탈퇴가 '완료'라고 답하지 않게(account-delete.ts 와 같은 규칙)
 */
export async function removeConnectRows(db: Pick<SupabaseClient, "from">, ownerHash: string): Promise<number> {
  let removed = 0;
  for (const table of [SECRETS, EVENTS, CONNECTIONS]) {
    const result = await db.from(table).delete({ count: "exact" }).eq("owner_hash", ownerHash);
    if (result.error && !MISSING_TABLE.has(result.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${table}`), { cause: result.error });
    removed += result.error ? 0 : result.count ?? 0;
  }
  return removed;
}
