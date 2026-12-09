import type { DeclineReason } from "./config";
import type { SignEvent, SignMark, SignRequest, SignState } from "./domain";

/*
 * 서명 요청 저장소 — 표 sign_requests(요청 한 줄 · 지금 상태) + sign_events(열람 · 서명 · 거절 · 취소 기록, 덧붙이기만).
 *   토큰은 해시(token_hash)만. 서명 · 거절 · 취소는 '기다림일 때만' 바꾸는 조건부 갱신 — 두 번 눌러도 한 번만 바뀐다(move 가 false)
 *   운영은 Supabase(서비스 열쇠 · RLS 로 다른 길 막힘), 합성 미리보기 · 시험은 메모리
 * 규칙 시험: scripts/sign-link.test.ts
 */
export type SignPatch = Partial<Pick<SignRequest, "tokenHash" | "openedAt" | "signerMark" | "declinedAt" | "declineReason" | "canceledAt" | "signedHash" | "signedBytes" | "signedArtifactId">> & { state?: SignState };
export interface SignStore {
  /** 새 요청 — 같은 계정 · 같은 카드(ticketId)가 이미 있으면 false */
  create(row: SignRequest): Promise<boolean>;
  byTokenHash(hash: string): Promise<SignRequest | null>;
  byId(owner: string, id: string): Promise<SignRequest | null>;
  byTicket(owner: string, ticketId: string): Promise<SignRequest | null>;
  /** 조건부 갱신 — 지금 상태가 from 일 때만. 바꿨으면 true */
  move(id: string, from: SignState, patch: SignPatch): Promise<boolean>;
  addEvent(event: SignEvent): Promise<void>;
  events(id: string): Promise<SignEvent[]>;
}

export function memorySignStore(): SignStore {
  const rows = new Map<string, SignRequest>();
  const events: SignEvent[] = [];
  const copy = (row: SignRequest | undefined | null) => (row ? structuredClone(row) : null);
  return {
    async create(row) {
      if ([...rows.values()].some((item) => item.owner === row.owner && item.ticketId === row.ticketId) || rows.has(row.id)) return false;
      rows.set(row.id, structuredClone(row));
      return true;
    },
    async byTokenHash(hash) { return copy([...rows.values()].find((row) => row.tokenHash === hash)); },
    async byId(owner, id) { const row = rows.get(id); return row && row.owner === owner ? copy(row) : null; },
    async byTicket(owner, ticketId) { return copy([...rows.values()].find((row) => row.owner === owner && row.ticketId === ticketId)); },
    async move(id, from, patch) {
      const row = rows.get(id);
      if (!row || row.state !== from) return false;
      rows.set(id, { ...row, ...structuredClone(patch) });
      return true;
    },
    async addEvent(event) { events.push({ ...event }); },
    async events(id) { return events.filter((event) => event.requestId === id).map((event) => ({ ...event })); },
  };
}

type Supa = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type DbRow = {
  id: string; token_hash: string; owner_hash: string; ticket_id: string; artifact_id: string; version: number; title: string; doc_date: string; doc_hash: string; doc_bytes: number; pages: number;
  signer_name: string; sender_name: string; owner_mark: SignMark | null; state: SignState; created_at: string; expires_at: string; opened_at: string | null; signer_mark: SignMark | null;
  declined_at: string | null; decline_reason: DeclineReason | null; canceled_at: string | null; signed_hash: string | null; signed_bytes: number | null; signed_artifact_id: string | null;
};
const fromDb = (row: DbRow): SignRequest => ({
  id: row.id, tokenHash: row.token_hash, owner: row.owner_hash, ticketId: row.ticket_id, artifactId: row.artifact_id, version: row.version, title: row.title, docDate: row.doc_date, docHash: row.doc_hash,
  docBytes: row.doc_bytes, pages: row.pages, signerName: row.signer_name, senderName: row.sender_name, ownerMark: row.owner_mark, state: row.state, createdAt: row.created_at, expiresAt: row.expires_at,
  openedAt: row.opened_at, signerMark: row.signer_mark, declinedAt: row.declined_at, declineReason: row.decline_reason, canceledAt: row.canceled_at, signedHash: row.signed_hash, signedBytes: row.signed_bytes, signedArtifactId: row.signed_artifact_id,
});
const PATCH_COLUMNS: Record<keyof SignPatch, string> = { state: "state", tokenHash: "token_hash", openedAt: "opened_at", signerMark: "signer_mark", declinedAt: "declined_at", declineReason: "decline_reason", canceledAt: "canceled_at", signedHash: "signed_hash", signedBytes: "signed_bytes", signedArtifactId: "signed_artifact_id" };

export function supabaseSignStore(supabase: Supa): SignStore {
  const must = <T>(result: { data: T; error: { message: string; code?: string } | null }, table: string) => { if (result.error) throw new Error(`${table}: ${result.error.code ?? "error"}`); return result.data; };
  const one = async (query: Promise<{ data: DbRow | null; error: { message: string } | null }>) => { const data = must(await query, "sign_requests"); return data ? fromDb(data) : null; };
  return {
    async create(row) {
      const result = await supabase.from("sign_requests").insert({
        id: row.id, token_hash: row.tokenHash, owner_hash: row.owner, ticket_id: row.ticketId, artifact_id: row.artifactId, version: row.version, title: row.title, doc_date: row.docDate, doc_hash: row.docHash,
        doc_bytes: row.docBytes, pages: row.pages, signer_name: row.signerName, sender_name: row.senderName, owner_mark: row.ownerMark, state: row.state, created_at: row.createdAt, expires_at: row.expiresAt,
      });
      // 같은 카드(owner_hash, ticket_id) 두 번 — 유일 제약 위반은 '이미 있음'
      if (result.error?.code === "23505") return false;
      must(result, "sign_requests");
      return true;
    },
    byTokenHash: (hash) => one(supabase.from("sign_requests").select("*").eq("token_hash", hash).maybeSingle()),
    byId: (owner, id) => one(supabase.from("sign_requests").select("*").eq("owner_hash", owner).eq("id", id).maybeSingle()),
    byTicket: (owner, ticketId) => one(supabase.from("sign_requests").select("*").eq("owner_hash", owner).eq("ticket_id", ticketId).maybeSingle()),
    async move(id, from, patch) {
      const values: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(patch)) values[PATCH_COLUMNS[key as keyof SignPatch]] = value;
      const data = must(await supabase.from("sign_requests").update(values).eq("id", id).eq("state", from).select("id"), "sign_requests") as Array<{ id: string }> | null;
      return Boolean(data?.length);
    },
    async addEvent(event) { must(await supabase.from("sign_events").insert({ request_id: event.requestId, kind: event.kind, at: event.at, ip: event.ip, agent: event.agent }), "sign_events"); },
    async events(id) {
      const data = must(await supabase.from("sign_events").select("request_id, kind, at, ip, agent").eq("request_id", id).order("at", { ascending: true }).limit(200), "sign_events") as Array<{ request_id: string; kind: SignEvent["kind"]; at: string; ip: string; agent: string }> | null;
      return (data ?? []).map((row) => ({ requestId: row.request_id, kind: row.kind, at: row.at, ip: row.ip, agent: row.agent }));
    },
  };
}
