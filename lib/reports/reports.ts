import type { AgentIdentity } from "../agent/remote/service";
import { actOnFriend, blockByInvite, friendsGate, isFriendsFail, openInvite, rowByLink, type FriendsDeps } from "../people/friends";
import { stripBidiControls } from "../text/bidi";
import { reportOpen, type OpenDeps } from "../open/open-businesses";
import { isReportReason, isReportTarget, REPORT_LIMITS, reportReasonLabel, type ReportReason, type ReportTarget } from "./report-config";

/*
 * 신고 접수 — 판단만 여기(서버 연결은 reports-server.ts, 길은 POST /api/reports). AI 를 부르지 않는다. 규칙 시험: scripts/user-content-report.test.ts
 *   friend    { ref: 내 사람 줄 번호 }   친구 · 받은 요청 · 보낸 요청 줄 — 신고하면 막기(친구 기능의 막기 그대로: 상대 쪽 줄이 사라진다)
 *   invite    { ref: 초대 링크 값 }      초대 링크를 보낸 사람 — 신고하면 막기(blockByInvite)
 *   homepage  { ref: 공개 주소(slug) }   다른 사장님의 공개 홈페이지 — 로그인 전 손님도 신고한다. 숨기기는 화면이 이 기기에 남긴다
 *   business · suggestion  { ref: 번호 }  사람들이 올린 사업 · 고칠 점(lib/open) — 로그인 전에도 신고한다. 서로 다른 계정 셋이면 그 글이 내려간다. 숨기기는 화면이 이 기기에 남긴다
 * 저장: 스위치 CONTENT_REPORTS_TABLE=1 이고 표 content_reports 가 있으면 표에 한 줄. 꺼져 있거나 표가 없으면(마이그레이션 전) 서버 기록 한 줄 —
 *   어느 쪽이든 운영 알림 메일(notifyOperator)을 보낸다. 저장이 실패해도 신고한 사람의 막기 · 숨기기는 그대로 된다.
 * 화면에 가는 답에는 상대 계정 값이 없다. 운영자 표에는 상대 계정 해시(target_ref)가 남는다 — 처리할 때 그 계정을 찾으려고.
 */
type Env = Record<string, string | undefined>;
export type ReportRow = {
  id: string; createdAt: string; reporter: string | null; target: ReportTarget; targetRef: string; targetLabel: string;
  reason: ReportReason; memo: string; status: "open" | "handled"; handledAt: string | null;
};
export interface ReportStore {
  insert(row: ReportRow): Promise<void>;
  list(limit: number): Promise<ReportRow[]>;
  mark(id: string, status: ReportRow["status"], at: string): Promise<ReportRow | null>;
}
export type ReportDeps = {
  env?: Env;
  friends: FriendsDeps;
  /** 표를 쓸 수 있으면 저장소, 아니면 null(스위치 꺼짐 · 운영 DB 없음) */
  store(): ReportStore | null;
  /** 공개 홈페이지의 가게 이름 — 공개 중이 아니면 null */
  homepage(slug: string): Promise<{ label: string } | null>;
  /** 사람들이 올린 사업 · 고칠 점 — 없으면 그 신고를 받지 않는다 */
  open?: OpenDeps;
  /** 하루 신고 수 — 넘으면 false */
  admit(key: string, limit: number): Promise<boolean>;
  notify(subject: string, lines: string[]): Promise<void>;
  log(line: string): void;
  now?: () => Date;
  newId?: () => string;
};
type Fail = { error: { code: string; message: string } };
export type ReportResult<T> = { status: number; body: T | Fail };
const fail = (status: number, code: string, message: string): ReportResult<never> => ({ status, body: { error: { code, message } } });

/** 선택 메모 — 숨은 방향 글자 · 제어 글자를 지우고 앞뒤 빈칸을 뺀 0~500자, 넘으면 null */
export function reportMemo(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;
  const text = stripBidiControls(value).replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ").trim();
  return text.length <= REPORT_LIMITS.memoMax ? text : null;
}
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/i;

/** 신고 한 건 — 대상 확인 → 하루 한도 → 막기(사람) → 저장 또는 기록 → 운영 알림 */
export async function submitReport(identity: AgentIdentity | null, body: unknown, deps: ReportDeps, visitorKey: string): Promise<ReportResult<{ ok: true; blocked: boolean }>> {
  const input = (body ?? {}) as { target?: unknown; ref?: unknown; reason?: unknown; memo?: unknown };
  if (!isReportTarget(input.target)) return fail(400, "REPORT_TARGET", "신고할 내용을 찾지 못했어요.");
  if (!isReportReason(input.reason)) return fail(400, "REPORT_REASON", "까닭을 하나 골라 주세요.");
  const memo = reportMemo(input.memo);
  if (memo === null) return fail(400, "REPORT_MEMO", "500자까지 적어 주세요.");
  const target = input.target, reason = input.reason, at = (deps.now ?? (() => new Date()))();

  // 대상 확인 — 사람 신고는 로그인 · 친구 기능 문을 지나야 하고, 상대는 서버만 안다
  let targetRef: string, targetLabel: string;
  if (target === "homepage") {
    if (typeof input.ref !== "string" || !SLUG_PATTERN.test(input.ref)) return fail(404, "REPORT_TARGET", "신고할 내용을 찾지 못했어요.");
    const page = await deps.homepage(input.ref);
    if (!page) return fail(404, "REPORT_TARGET", "신고할 내용을 찾지 못했어요.");
    targetRef = input.ref; targetLabel = page.label.slice(0, 80);
  } else if (target === "business" || target === "suggestion") {
    // 있는 글인지만 먼저 본다 — 세는 것은 하루 한도를 지난 뒤(아래)
    const found = deps.open ? await reportOpen(target, input.ref, null, deps.open) : null;
    if (!found) return fail(404, "REPORT_TARGET", "신고할 내용을 찾지 못했어요.");
    targetRef = String(input.ref); targetLabel = found.label.slice(0, 80);
  } else {
    const ready = await friendsGate(identity, deps.friends);
    if (isFriendsFail(ready)) return ready;
    if (target === "friend") {
      const row = await rowByLink(ready, input.ref);
      if (!row) return fail(404, "REPORT_TARGET", "신고할 내용을 찾지 못했어요.");
      targetRef = row.peer; targetLabel = row.name;
    } else {
      const opened = await openInvite(ready.secret, input.ref, at);
      if (!opened.ok || opened.owner === ready.identity.ownerHash) return fail(404, "REPORT_TARGET", "신고할 내용을 찾지 못했어요.");
      targetRef = opened.owner; targetLabel = opened.name;
    }
  }

  const reporter = identity?.ownerHash ?? null;
  if (!(await deps.admit(reporter ?? `visitor:${visitorKey}`, REPORT_LIMITS.perDay))) return fail(429, "REPORT_DAILY_LIMIT", "오늘은 신고를 더 보낼 수 없어요.");

  // 신고한 사람에게서 바로 안 보이게 — 사람은 막기(친구 기능 그대로), 홈페이지는 화면이 이 기기에 숨긴다
  let blocked = false;
  if (target === "friend") blocked = (await actOnFriend(identity, { action: "block", link: input.ref }, deps.friends)).status === 200;
  if (target === "invite") blocked = (await blockByInvite(identity, input.ref, deps.friends)).status === 200;

  const held = (target === "business" || target === "suggestion") && reporter !== null && deps.open ? (await reportOpen(target, input.ref, reporter, deps.open))?.held === true : false;

  const row: ReportRow = {
    id: (deps.newId ?? (() => crypto.randomUUID()))(), createdAt: at.toISOString(), reporter, target, targetRef, targetLabel,
    reason, memo, status: "open", handledAt: null,
  };
  let saved = false;
  const store = deps.store();
  if (store) {
    try { await store.insert(row); saved = true; }
    catch (error) { deps.log(`[reports] 표에 저장하지 못해 기록으로 남김: ${error instanceof Error ? error.message : String(error)}`); }
  }
  if (!saved) deps.log(`[reports] ${JSON.stringify({ id: row.id, at: row.createdAt, target, targetLabel, reason, memo: memo.slice(0, 200) })}`);
  await deps.notify(`신고 — ${reportReasonLabel(reason)} · ${TARGET_LABEL[target]}`, [
    `${TARGET_LABEL[target]}: ${targetLabel}`,
    `까닭: ${reportReasonLabel(reason)}`,
    ...(memo ? [`메모: ${memo}`] : []),
    `신고한 사람: ${reporter ? "로그인 계정" : "로그인 전 방문자"}${blocked ? " — 그 사람을 막았어요" : ""}`,
    ...(target === "homepage" ? [`홈페이지: https://oneulstart.com/launch/${targetRef}`] : []),
    ...(target === "business" ? [`사업: https://oneulstart.com/plan/explore/open/${targetRef}`] : []),
    ...(held ? ["서로 다른 계정 셋이 신고해 이 글을 내렸어요."] : []),
    saved ? "신고 목록: https://oneulstart.com/admin/reports" : "신고 표가 아직 꺼져 있어 이 메일 · 서버 기록으로만 받았어요.",
  ]).catch(() => undefined);
  return { status: 200, body: { ok: true, blocked } };
}
export const TARGET_LABEL: Record<ReportTarget, string> = { friend: "친구 · 친구 요청", invite: "친구 초대 링크를 보낸 사람", homepage: "공개 홈페이지", business: "사람들 사업", suggestion: "고칠 점" };

/* ── 저장소 ── */
export function memoryReportStore(): ReportStore {
  const rows: ReportRow[] = [];
  return {
    async insert(row) { rows.unshift({ ...row }); },
    async list(limit) { return rows.slice(0, limit).map((row) => ({ ...row })); },
    async mark(id, status, at) { const row = rows.find((item) => item.id === id); if (!row) return null; row.status = status; row.handledAt = status === "handled" ? at : null; return { ...row }; },
  };
}
type Supa = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
export const REPORTS_TABLE = "content_reports";
type DbRow = { id: string; created_at: string; reporter_hash: string | null; target_kind: ReportTarget; target_ref: string; target_label: string; reason: ReportReason; memo: string; status: "open" | "handled"; handled_at: string | null };
const fromDb = (row: DbRow): ReportRow => ({ id: row.id, createdAt: row.created_at, reporter: row.reporter_hash, target: row.target_kind, targetRef: row.target_ref, targetLabel: row.target_label, reason: row.reason, memo: row.memo ?? "", status: row.status, handledAt: row.handled_at });
export function supabaseReportStore(supabase: Supa): ReportStore {
  const must = <T>(result: { data: T; error: { message: string; code?: string } | null }) => { if (result.error) throw Object.assign(new Error(`${REPORTS_TABLE}: ${result.error.message}`), { code: result.error.code }); return result.data; };
  return {
    async insert(row) {
      must(await supabase.from(REPORTS_TABLE).insert({ id: row.id, created_at: row.createdAt, reporter_hash: row.reporter, target_kind: row.target, target_ref: row.targetRef, target_label: row.targetLabel, reason: row.reason, memo: row.memo, status: row.status, handled_at: row.handledAt }));
    },
    async list(limit) { return ((must(await supabase.from(REPORTS_TABLE).select("*").order("created_at", { ascending: false }).limit(limit)) as DbRow[]) ?? []).map(fromDb); },
    async mark(id, status, at) {
      const data = must(await supabase.from(REPORTS_TABLE).update({ status, handled_at: status === "handled" ? at : null }).eq("id", id).select("*").maybeSingle()) as DbRow | null;
      return data ? fromDb(data) : null;
    },
  };
}

/** 운영자 화면에 가는 줄 — 신고한 사람 · 상대 계정 해시는 보이지 않고 짧은 표시만 */
export type AdminReportView = Omit<ReportRow, "reporter" | "targetRef"> & { reporterKind: "account" | "visitor"; targetRef: string };
export function adminReportView(row: ReportRow): AdminReportView {
  const { reporter, targetRef, ...rest } = row;
  return { ...rest, reporterKind: reporter ? "account" : "visitor", targetRef: row.target === "homepage" ? targetRef : `${targetRef.slice(0, 8)}…` };
}
