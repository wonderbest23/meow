import { OPEN_WAIT_STATUSES, type WaitOutcome } from "../rules/wait-wake";
import type { Wait, WaitNotice } from "./machine";
import type { WaitDraft } from "./spec";

/*
 * 기다림 저장 — 표 talk_waits(기다림 한 건 = 한 줄) · talk_wait_notices(알림 한 줄 = 앱 안 목록 + 메일 보낼 곳). 마이그레이션 supabase/migrations/*_talk_waits.sql.
 * 순수 모듈: 모양 · 메모리 구현만. Supabase 구현은 store-supabase.ts, 고르는 곳은 server.ts.
 *   한 번만 집기    claim 은 '읽은 판(version) 그대로 · 아직 열림 · 집은 표시가 없거나 지남 · 때가 됨'일 때만 집은 표시를 달고 판을 올린다(조건 쓰기 한 번)
 *   덮어쓰기 막기   save 는 읽은 판 그대로일 때만 쓴다 — 실행기가 집은 사이 손님이 그만두면(판이 오름) 실행기 결과는 버려진다
 *   동시 수        create 가 열린 기다림 수 · 같은 이름을 다시 본다(손님당 상한 — 설정 WAIT_MAX_ACTIVE)
 *   알림 한 번     같은 기다림 · 같은 갈래 · 같은 확인 수의 알림은 한 줄(두 번 넣어도 메일이 두 번 가지 않는다)
 * 표에는 이름 · 주소 · 견줄 글 · 받은 답의 '누구에게서'만 — 답 내용 · 화면 글 · 메일 주소는 없다(메일 주소는 봉인을 열어 그때만 읽는다).
 */
export type WaitNoticeRow = {
  id: string; waitId: string; ownerHash: string; outcome: WaitOutcome; atCheck: number; title: string; line: string; href: string; route: string | null;
  mailState: "none" | "pending" | "sent" | "skipped"; mailAfter: string | null; seenAt: string | null; createdAt: string;
};
export type NewWait = WaitDraft & { ownerHash: string; planId: string | null; route: string | null; now: Date };
export type CreateResult = { ok: true; wait: Wait } | { ok: false; why: "too_many" | "same_name" };
export type NoticeInput = { wait: Wait; notice: WaitNotice; href: string; mailAfter: string; now: Date };

export interface WaitStore {
  mode(): "db" | "memory";
  create(input: NewWait, maxActive: number): Promise<CreateResult>;
  /** 열린(지켜보는 중 · 막힘) 기다림 — 손님 것만 */
  open(ownerHash: string): Promise<Wait[]>;
  /** 열린 기다림 가운데 그 이름 */
  byName(ownerHash: string, name: string): Promise<Wait | null>;
  get(id: string): Promise<Wait | null>;
  /** 손님의 기다림 — 열린 것 먼저(만든 순서), 그다음 끝난 것(최근에 끝난 것부터). 화면 목록(lib/wait/screen.ts) */
  recent(ownerHash: string, limit: number): Promise<Wait[]>;
  due(now: Date, limit: number): Promise<Wait[]>;
  claim(wait: Wait, now: Date, leaseMs: number): Promise<Wait | null>;
  save(prev: Wait, next: Wait): Promise<Wait | null>;
  addNotice(input: NoticeInput): Promise<WaitNoticeRow | null>;
  notices(ownerHash: string, limit: number): Promise<WaitNoticeRow[]>;
  pendingMail(now: Date, limit: number): Promise<WaitNoticeRow[]>;
  markMail(id: string, state: "sent" | "skipped"): Promise<void>;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const isOpen = (wait: Pick<Wait, "status">) => OPEN_WAIT_STATUSES.includes(wait.status);
export const isDue = (wait: Wait, now: Date) => isOpen(wait) && Boolean(wait.nextCheckAt) && Date.parse(wait.nextCheckAt!) <= now.getTime() && (!wait.claimedUntil || Date.parse(wait.claimedUntil) < now.getTime());

/** 새 줄 — 저장소 둘(메모리 · DB)이 같은 값으로 만든다 */
export function newWaitRow(input: NewWait, id: string): Wait {
  const at = input.now.toISOString();
  return {
    id, ownerHash: input.ownerHash, planId: input.planId, name: input.name, kind: input.kind, check: clone(input.check), resume: clone(input.resume), status: "watching",
    deadline: input.deadline, nextCheckAt: input.nextCheckAt, checks: 0, maxChecks: input.maxChecks, blockedReason: null, got: [], route: input.route, agentRunId: null,
    version: 1, claimedUntil: null, createdAt: at, updatedAt: at, endedAt: null,
  };
}
/** 알림 줄 — 메일은 표가 메일이라 한 갈래이고 받을 계정의 봉인이 있을 때만 */
export function newNoticeRow(input: NoticeInput, id: string): WaitNoticeRow {
  return {
    id, waitId: input.wait.id, ownerHash: input.wait.ownerHash, outcome: input.notice.outcome, atCheck: input.notice.atCheck, title: input.notice.title, line: input.notice.line, href: input.href, route: input.wait.route,
    mailState: input.notice.mail && input.wait.route ? "pending" : "none", mailAfter: input.notice.mail && input.wait.route ? input.mailAfter : null, seenAt: null, createdAt: input.now.toISOString(),
  };
}

/** 메모리 저장(시험 · 미리보기 · 표가 없을 때) — DB 와 같은 규칙(조건 쓰기 · 판 · 동시 수 · 알림 한 번) */
export function memoryWaitStore(seed: { random?: () => string } = {}): WaitStore {
  const waits = new Map<string, Wait>();
  const notices = new Map<string, WaitNoticeRow>();
  let counter = 0;
  const id = seed.random ?? (() => `00000000-0000-4000-9000-${String(++counter).padStart(12, "0")}`);
  const openOf = (ownerHash: string) => [...waits.values()].filter((row) => row.ownerHash === ownerHash && isOpen(row)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    mode: () => "memory",
    async create(input, maxActive) {
      const open = openOf(input.ownerHash);
      if (open.length >= maxActive) return { ok: false, why: "too_many" };
      if (open.some((row) => row.name === input.name)) return { ok: false, why: "same_name" };
      const row = newWaitRow(input, id());
      waits.set(row.id, row);
      return { ok: true, wait: clone(row) };
    },
    async open(ownerHash) { return openOf(ownerHash).map(clone); },
    async byName(ownerHash, name) { const row = openOf(ownerHash).find((item) => item.name === name); return row ? clone(row) : null; },
    async get(waitId) { const row = waits.get(waitId); return row ? clone(row) : null; },
    async recent(ownerHash, limit) {
      const ended = [...waits.values()].filter((row) => row.ownerHash === ownerHash && !isOpen(row)).sort((a, b) => (b.endedAt ?? b.updatedAt).localeCompare(a.endedAt ?? a.updatedAt));
      return [...openOf(ownerHash), ...ended].slice(0, limit).map(clone);
    },
    async due(now, limit) {
      return [...waits.values()].filter((row) => isDue(row, now)).sort((a, b) => (a.nextCheckAt ?? "").localeCompare(b.nextCheckAt ?? "")).slice(0, limit).map(clone);
    },
    async claim(seen, now, leaseMs) {
      const row = waits.get(seen.id);
      // 조건 쓰기 — 읽은 판 그대로이고 아직 때가 된 열린 줄일 때만
      if (!row || row.version !== seen.version || !isDue(row, now)) return null;
      Object.assign(row, { claimedUntil: new Date(now.getTime() + leaseMs).toISOString(), version: row.version + 1 });
      return clone(row);
    },
    async save(prev, next) {
      const row = waits.get(prev.id);
      if (!row || row.version !== prev.version || row.ownerHash !== next.ownerHash) return null;
      const saved: Wait = { ...clone(next), id: row.id, ownerHash: row.ownerHash, createdAt: row.createdAt, version: row.version + 1, claimedUntil: null };
      waits.set(row.id, saved);
      return clone(saved);
    },
    async addNotice(input) {
      if ([...notices.values()].some((row) => row.waitId === input.wait.id && row.outcome === input.notice.outcome && row.atCheck === input.notice.atCheck)) return null;
      const row = newNoticeRow(input, id());
      notices.set(row.id, row);
      return clone(row);
    },
    async notices(ownerHash, limit) {
      return [...notices.values()].filter((row) => row.ownerHash === ownerHash).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map(clone);
    },
    async pendingMail(now, limit) {
      return [...notices.values()].filter((row) => row.mailState === "pending" && (!row.mailAfter || Date.parse(row.mailAfter) <= now.getTime())).slice(0, limit).map(clone);
    },
    async markMail(noticeId, state) { const row = notices.get(noticeId); if (row && row.mailState === "pending") row.mailState = state; },
  };
}
