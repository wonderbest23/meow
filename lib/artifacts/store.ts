import type { SupabaseClient } from "@supabase/supabase-js";
import { ARTIFACT_LIMITS } from "./config";
import { applyBridgeOp, type BridgeOp } from "./miniapp";
import type { ArtifactContent, ArtifactKind, ArtifactSummary, ArtifactVersion, ArtifactVersionInfo, DocFormat } from "./types";

/*
 * 결과물 저장소 — 계정(owner_hash)마다 결과물 · 판(version) · 미니앱 저장 칸(state).
 *   MemoryArtifactStore    개발 · 합성 미리보기 · 시험(프로세스 메모리 하나)
 *   SupabaseArtifactStore  운영 표 talk_artifacts · talk_artifact_versions(마이그레이션 20261206150000_talk_artifacts.sql · 20261206160000_talk_artifacts_chat_files.sql — 파일만, 적용은 사장님 OK 뒤)
 * 규칙: 모든 읽기 · 쓰기에 owner_hash 를 건다(남의 결과물 번호는 없는 것과 같다). 고치면 새 판(번호 +1), 옛 판은 ARTIFACT_LIMITS.versions 개까지 남는다.
 *       저장 칸 쓰기는 상한(칸 수 · 글자)을 넘으면 그 쓰기부터 받지 않는다(lib/artifacts/miniapp.ts applyBridgeOp). 번호(seq)는 쓸 때마다 +1.
 * 규칙 시험: scripts/artifacts.test.ts
 */
export type NewArtifact = { kind: ArtifactKind; title: string; icon?: string | null; planId: string | null; format: DocFormat | null; content: ArtifactContent; note: string; /** 대화의 어느 카드에서 나왔는지(묶음 · 캡처) */ chatKey?: string | null };
export type NextVersion = { title?: string; icon?: string | null; format?: DocFormat | null; content: ArtifactContent; note: string };
export type ArtifactState = { state: Record<string, string>; seq: number };
export type StateWrite = ArtifactState & { applied: number; rejected: number };

export interface ArtifactStore {
  list(ownerHash: string): Promise<ArtifactSummary[]>;
  read(ownerHash: string, id: string): Promise<{ summary: ArtifactSummary; versions: ArtifactVersionInfo[] } | null>;
  /** 판 하나 — 번호가 없으면 가장 새 판 */
  version(ownerHash: string, id: string, version?: number): Promise<ArtifactVersion | null>;
  create(ownerHash: string, input: NewArtifact): Promise<{ summary: ArtifactSummary; version: ArtifactVersion } | "full">;
  addVersion(ownerHash: string, id: string, input: NextVersion): Promise<{ summary: ArtifactSummary; version: ArtifactVersion } | null>;
  remove(ownerHash: string, id: string): Promise<boolean>;
  /** 이름 바꾸기 · 탭(서랍)에 두기 — 판은 늘지 않는다. 없는 번호면 null */
  update(ownerHash: string, id: string, change: { title?: string; inTab?: boolean }): Promise<ArtifactSummary | null>;
  readState(ownerHash: string, id: string): Promise<ArtifactState | null>;
  writeState(ownerHash: string, id: string, ops: BridgeOp[]): Promise<StateWrite | null>;
}

/** 결과물 번호 모양 — 표의 uuid. 모양이 다르면 묻지도 않는다(없는 것과 같다) */
export const isArtifactId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** 쓰기 여러 개를 차례로 — 상한에 걸린 쓰기부터는 받지 않는다 */
export function applyStateOps(state: Record<string, string>, ops: BridgeOp[]): { state: Record<string, string>; applied: number; rejected: number } {
  let now = state, applied = 0;
  for (const op of ops) { const next = applyBridgeOp(now, op); if (!next) break; now = next; applied += 1; }
  return { state: now, applied, rejected: ops.length - applied };
}

type Row = { id: string; ownerHash: string; kind: ArtifactKind; title: string; icon: string | null; planId: string | null; format: DocFormat | null; chatKey: string | null; inTab: boolean; latest: number; createdAt: string; updatedAt: string; state: Record<string, string>; seq: number; versions: ArtifactVersion[] };
const summaryOf = (row: Pick<Row, "id" | "kind" | "title" | "icon" | "planId" | "format" | "chatKey" | "inTab" | "latest" | "createdAt" | "updatedAt">): ArtifactSummary => ({ id: row.id, kind: row.kind, title: row.title, icon: row.icon, planId: row.planId, format: row.format, version: row.latest, createdAt: row.createdAt, updatedAt: row.updatedAt, deletable: true, chatKey: row.chatKey, inTab: row.inTab });
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export class MemoryArtifactStore implements ArtifactStore {
  private rows = new Map<string, Row>();
  constructor(private readonly now: () => Date = () => new Date(), private readonly newId: () => string = () => crypto.randomUUID()) {}
  private own(ownerHash: string, id: string) { const row = this.rows.get(id); return row && row.ownerHash === ownerHash ? row : null; }
  async list(ownerHash: string) { return [...this.rows.values()].filter((row) => row.ownerHash === ownerHash).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt)).map(summaryOf); }
  async read(ownerHash: string, id: string) { const row = this.own(ownerHash, id); return row ? { summary: summaryOf(row), versions: row.versions.map(({ version, at, note }) => ({ version, at, note })).reverse() } : null; }
  async version(ownerHash: string, id: string, version?: number) { const row = this.own(ownerHash, id); const found = row ? (version === undefined ? row.versions.at(-1) : row.versions.find((item) => item.version === version)) : undefined; return found ? copy(found) : null; }
  async create(ownerHash: string, input: NewArtifact) {
    if ([...this.rows.values()].filter((row) => row.ownerHash === ownerHash).length >= ARTIFACT_LIMITS.perOwner) return "full" as const;
    const at = this.now().toISOString(), version: ArtifactVersion = { version: 1, at, note: input.note, content: copy(input.content) };
    const row: Row = { id: this.newId(), ownerHash, kind: input.kind, title: input.title, icon: input.icon ?? null, planId: input.planId, format: input.format, chatKey: input.chatKey ?? null, inTab: true, latest: 1, createdAt: at, updatedAt: at, state: {}, seq: 0, versions: [version] };
    this.rows.set(row.id, row);
    return { summary: summaryOf(row), version: copy(version) };
  }
  async addVersion(ownerHash: string, id: string, input: NextVersion) {
    const row = this.own(ownerHash, id);
    if (!row || row.kind !== input.content.kind) return null;
    const at = this.now().toISOString(), version: ArtifactVersion = { version: row.latest + 1, at, note: input.note, content: copy(input.content) };
    row.versions.push(version);
    row.versions = row.versions.slice(-ARTIFACT_LIMITS.versions);
    Object.assign(row, { latest: version.version, updatedAt: at, ...(input.title ? { title: input.title } : {}), ...(input.icon ? { icon: input.icon } : {}), ...(input.format !== undefined ? { format: input.format } : {}) });
    return { summary: summaryOf(row), version: copy(version) };
  }
  async remove(ownerHash: string, id: string) { return this.own(ownerHash, id) ? this.rows.delete(id) : false; }
  async update(ownerHash: string, id: string, change: { title?: string; inTab?: boolean }) {
    const row = this.own(ownerHash, id);
    if (!row) return null;
    if (change.title) row.title = change.title;
    if (change.inTab !== undefined) row.inTab = change.inTab;
    return summaryOf(row);
  }
  async readState(ownerHash: string, id: string) { const row = this.own(ownerHash, id); return row ? { state: { ...row.state }, seq: row.seq } : null; }
  async writeState(ownerHash: string, id: string, ops: BridgeOp[]) {
    const row = this.own(ownerHash, id);
    if (!row || row.kind !== "miniapp") return null;
    const out = applyStateOps(row.state, ops);
    if (out.applied) { row.state = out.state; row.seq += out.applied; }
    return { state: { ...row.state }, seq: row.seq, applied: out.applied, rejected: out.rejected };
  }
  /** 회원 탈퇴 — 그 계정 줄을 모두 지운다 */
  async removeAll(ownerHash: string) { let count = 0; for (const [id, row] of this.rows) if (row.ownerHash === ownerHash) { this.rows.delete(id); count += 1; } return count; }
}

/* ── 운영 표 ── */
const ARTIFACTS = "talk_artifacts", VERSIONS = "talk_artifact_versions";
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
type DbError = { code?: string | null } | null;
type DbArtifact = { id: string; kind: ArtifactKind; title: string; icon: string | null; plan_id: string | null; format: DocFormat | null; chat_key: string | null; in_tab: boolean | null; latest_version: number; created_at: string; updated_at: string };
const ARTIFACT_COLUMNS = "id,kind,title,icon,plan_id,format,chat_key,in_tab,latest_version,created_at,updated_at";
const fromDb = (row: DbArtifact) => summaryOf({ id: row.id, kind: row.kind, title: row.title, icon: row.icon ?? null, planId: row.plan_id, format: row.format, chatKey: row.chat_key ?? null, inTab: row.in_tab !== false, latest: Number(row.latest_version), createdAt: row.created_at, updatedAt: row.updated_at });
/** 오류 글에는 줄 내용이 섞일 수 있어 코드만 싣는다 */
const fail = (what: string, error: DbError) => Object.assign(new Error(`결과물: ${what}에 실패했어요`), { code: error?.code ?? "unknown" });

export class SupabaseArtifactStore implements ArtifactStore {
  constructor(private readonly client: SupabaseClient) {}
  private async row(ownerHash: string, id: string): Promise<DbArtifact | null> {
    if (!isArtifactId(id)) return null;
    const { data, error } = await this.client.from(ARTIFACTS).select(ARTIFACT_COLUMNS).eq("owner_hash", ownerHash).eq("id", id).maybeSingle();
    if (error) throw fail("찾기", error);
    return (data as DbArtifact | null) ?? null;
  }
  async list(ownerHash: string) {
    const { data, error } = await this.client.from(ARTIFACTS).select(ARTIFACT_COLUMNS).eq("owner_hash", ownerHash).order("updated_at", { ascending: false }).limit(ARTIFACT_LIMITS.perOwner);
    if (error) throw fail("목록", error);
    return ((data ?? []) as DbArtifact[]).map(fromDb);
  }
  async read(ownerHash: string, id: string) {
    const row = await this.row(ownerHash, id);
    if (!row) return null;
    const { data, error } = await this.client.from(VERSIONS).select("version,note,created_at").eq("owner_hash", ownerHash).eq("artifact_id", id).order("version", { ascending: false }).limit(ARTIFACT_LIMITS.versions);
    if (error) throw fail("판 목록", error);
    return { summary: fromDb(row), versions: ((data ?? []) as Array<{ version: number; note: string; created_at: string }>).map((item) => ({ version: Number(item.version), at: item.created_at, note: item.note ?? "" })) };
  }
  async version(ownerHash: string, id: string, version?: number) {
    if (!isArtifactId(id)) return null;
    let query = this.client.from(VERSIONS).select("version,note,content,created_at").eq("owner_hash", ownerHash).eq("artifact_id", id);
    query = version === undefined ? query.order("version", { ascending: false }).limit(1) : query.eq("version", version).limit(1);
    const { data, error } = await query;
    if (error) throw fail("판 읽기", error);
    const found = ((data ?? []) as Array<{ version: number; note: string; content: ArtifactContent; created_at: string }>)[0];
    return found ? { version: Number(found.version), at: found.created_at, note: found.note ?? "", content: found.content } : null;
  }
  async create(ownerHash: string, input: NewArtifact) {
    const counted = await this.client.from(ARTIFACTS).select("id", { count: "exact", head: true }).eq("owner_hash", ownerHash);
    if (counted.error) throw fail("세기", counted.error);
    if ((counted.count ?? 0) >= ARTIFACT_LIMITS.perOwner) return "full" as const;
    const made = await this.client.from(ARTIFACTS).insert({ owner_hash: ownerHash, kind: input.kind, title: input.title, icon: input.icon ?? null, plan_id: input.planId, format: input.format, chat_key: input.chatKey ?? null, latest_version: 1 }).select(ARTIFACT_COLUMNS).single();
    if (made.error || !made.data) throw fail("만들기", made.error);
    const row = made.data as DbArtifact;
    const first = await this.client.from(VERSIONS).insert({ artifact_id: row.id, owner_hash: ownerHash, version: 1, note: input.note, content: input.content }).select("version,note,created_at").single();
    if (first.error || !first.data) { await this.client.from(ARTIFACTS).delete().eq("owner_hash", ownerHash).eq("id", row.id); throw fail("첫 판 넣기", first.error); }
    return { summary: fromDb(row), version: { version: 1, at: (first.data as { created_at: string }).created_at, note: input.note, content: input.content } };
  }
  async addVersion(ownerHash: string, id: string, input: NextVersion) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await this.row(ownerHash, id);
      if (!row || row.kind !== input.content.kind) return null;
      const next = Number(row.latest_version) + 1;
      const put = await this.client.from(VERSIONS).insert({ artifact_id: id, owner_hash: ownerHash, version: next, note: input.note, content: input.content }).select("created_at").single();
      // 같은 번호가 이미 있다(동시에 고침) — 다시 읽고 한 번 더
      if (put.error?.code === "23505") continue;
      if (put.error || !put.data) throw fail("판 넣기", put.error);
      const at = (put.data as { created_at: string }).created_at;
      const updated = await this.client.from(ARTIFACTS).update({ latest_version: next, updated_at: at, ...(input.title ? { title: input.title } : {}), ...(input.icon ? { icon: input.icon } : {}), ...(input.format !== undefined ? { format: input.format } : {}) }).eq("owner_hash", ownerHash).eq("id", id).select(ARTIFACT_COLUMNS).single();
      if (updated.error || !updated.data) throw fail("판 번호 적기", updated.error);
      const pruned = await this.client.from(VERSIONS).delete().eq("owner_hash", ownerHash).eq("artifact_id", id).lte("version", next - ARTIFACT_LIMITS.versions);
      if (pruned.error) throw fail("옛 판 지우기", pruned.error);
      return { summary: fromDb(updated.data as DbArtifact), version: { version: next, at, note: input.note, content: input.content } };
    }
    return null;
  }
  async remove(ownerHash: string, id: string) {
    if (!isArtifactId(id)) return false;
    const { count, error } = await this.client.from(ARTIFACTS).delete({ count: "exact" }).eq("owner_hash", ownerHash).eq("id", id);
    if (error) throw fail("지우기", error);
    return (count ?? 0) > 0;
  }
  async update(ownerHash: string, id: string, change: { title?: string; inTab?: boolean }) {
    if (!isArtifactId(id)) return null;
    const patch = { ...(change.title ? { title: change.title } : {}), ...(change.inTab !== undefined ? { in_tab: change.inTab } : {}) };
    if (!Object.keys(patch).length) { const row = await this.row(ownerHash, id); return row ? fromDb(row) : null; }
    const { data, error } = await this.client.from(ARTIFACTS).update(patch).eq("owner_hash", ownerHash).eq("id", id).select(ARTIFACT_COLUMNS).maybeSingle();
    if (error) throw fail("결과물 고치기", error);
    return data ? fromDb(data as DbArtifact) : null;
  }
  async readState(ownerHash: string, id: string) {
    if (!isArtifactId(id)) return null;
    const { data, error } = await this.client.from(ARTIFACTS).select("state,state_seq").eq("owner_hash", ownerHash).eq("id", id).maybeSingle();
    if (error) throw fail("저장 칸 읽기", error);
    return data ? { state: ((data as { state: Record<string, string> | null }).state ?? {}), seq: Number((data as { state_seq: number }).state_seq) || 0 } : null;
  }
  async writeState(ownerHash: string, id: string, ops: BridgeOp[]) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!isArtifactId(id)) return null;
      const { data, error } = await this.client.from(ARTIFACTS).select("kind,state,state_seq").eq("owner_hash", ownerHash).eq("id", id).maybeSingle();
      if (error) throw fail("저장 칸 읽기", error);
      if (!data || (data as { kind: string }).kind !== "miniapp") return null;
      const seq = Number((data as { state_seq: number }).state_seq) || 0;
      const out = applyStateOps(((data as { state: Record<string, string> | null }).state ?? {}), ops);
      if (!out.applied) return { state: ((data as { state: Record<string, string> | null }).state ?? {}), seq, applied: 0, rejected: out.rejected };
      // 읽은 번호 그대로일 때만 쓴다(그 사이 다른 기기가 썼으면 다시 읽고 다시 적용)
      const written = await this.client.from(ARTIFACTS).update({ state: out.state, state_seq: seq + out.applied }).eq("owner_hash", ownerHash).eq("id", id).eq("state_seq", seq).select("state_seq");
      if (written.error) throw fail("저장 칸 쓰기", written.error);
      if ((written.data ?? []).length) return { state: out.state, seq: seq + out.applied, applied: out.applied, rejected: out.rejected };
    }
    return null;
  }
}

/** 회원 탈퇴 — 그 계정의 결과물 · 판을 모두 지운다. 표가 없으면(적용 전) 0, 그 밖의 오류는 던진다(lib/account-delete.ts) */
export async function removeArtifactRows(client: SupabaseClient, ownerHash: string): Promise<number> {
  const versions = await client.from(VERSIONS).delete({ count: "exact" }).eq("owner_hash", ownerHash);
  if (versions.error && !MISSING_TABLE.has(versions.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${VERSIONS}`), { cause: { code: versions.error.code } });
  const artifacts = await client.from(ARTIFACTS).delete({ count: "exact" }).eq("owner_hash", ownerHash);
  if (artifacts.error && !MISSING_TABLE.has(artifacts.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${ARTIFACTS}`), { cause: { code: artifacts.error.code } });
  return artifacts.error ? 0 : artifacts.count ?? 0;
}
