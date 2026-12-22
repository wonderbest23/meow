import type { SupabaseClient } from "@supabase/supabase-js";
import type { LeadEmailPayload } from "../landing/lead-email";
import { SITE_ORIGIN, WORK_SCREEN_PATH } from "../notify-work/content";
import { inQuietHours, nextQuietEnd } from "../notify-work/rules";
import { talkHref } from "../talk/talk-links";

/*
 * 예약한 일의 알림 — 앱 안 알림 목록(표 talk_activity — 참고 앱 activity 의 unread · seen) + 메일(기존 발송기 lib/landing/lead-email.ts).
 *   글은 서버가 완성한다(04 규칙 1) — 종류 → {제목, 한 줄} 표 하나(ACTIVITY_TEXT). 화면 · 메일은 받은 글을 그대로 쓴다
 *   같은 실행 · 같은 종류는 한 줄(설계 13 E3 · 표의 유일 색인) — 다시 넣어도 메일이 두 번 가지 않는다
 *   울리는 때      끝(done) · 실패 · 확인 필요 · 멈춤만(04 규칙 4). 진행 중 걸음은 알리지 않는다
 *   끄기          '에이전트가 스스로 한 일'(talk_notice_settings.system_owned_actions — 참고 앱 notification-settings 의 같은 칸)을 끄면 끝 · 실패 메일을 보내지 않는다.
 *                 확인이 필요한 일 · 멈춘 일(대기 만료 · 하루 상한 · 비용 상한)은 끄지 않는다(참고 앱에도 작업 알림 끄기가 없다 — 명세 10 의 2-7-3). 앱 안 목록에는 늘 남는다
 *   밤            21시~8시(한국 시간)에는 메일을 아침 8시로 미룬다(04 규칙 17 — 손님이 방금 시킨 일이 아니라 예외 없음)
 *   알림에 단추 없음 — 링크 하나(대화 화면)뿐. 승인 · 결제를 알림에서 하지 않는다(04 규칙 8 · R-NOTIFY-1)
 */
export type ActivityKind = "schedule_done" | "schedule_failed" | "schedule_waiting" | "schedule_expired" | "schedule_limit" | "schedule_cost";
export const ACTIVITY_KINDS: readonly ActivityKind[] = ["schedule_done", "schedule_failed", "schedule_waiting", "schedule_expired", "schedule_limit", "schedule_cost"];
/** 종류마다 제목 · 한 줄(이름 자리 {name}). 끌 수 있는 것(owned) = '에이전트가 스스로 한 일' */
export const ACTIVITY_TEXT: Record<ActivityKind, { title: string; line: string; owned: boolean }> = {
  schedule_done: { title: "예약한 일을 했어요", line: "{name} — 대화에서 결과를 볼 수 있어요.", owned: true },
  schedule_failed: { title: "예약한 일을 하지 못했어요", line: "{name} — 대화에서 까닭을 볼 수 있어요.", owned: true },
  schedule_waiting: { title: "예약한 일에 확인이 필요해요", line: "{name} — 대화에서 확인해 주세요.", owned: false },
  schedule_expired: { title: "확인을 기다리다 멈췄어요", line: "{name} — 하루 동안 답이 없어 이번 실행을 멈췄어요.", owned: false },
  schedule_limit: { title: "오늘 예약 실행을 다 썼어요", line: "{name} — 오늘은 더 실행하지 않고 내일 다시 해요.", owned: false },
  schedule_cost: { title: "비용 상한에 닿아 멈췄어요", line: "{name} — 이번 실행은 여기까지 했어요.", owned: false },
};
/**
 * 까닭 표 — 같은 저장 종류에 글만 다른 알림(운영 표 talk_activity 의 종류 제약을 바꾸지 않는다). 저장 종류는 뜻이 가장 가까운 칸, 끌 수 없는 칸에 둔다.
 *   vault_grant_*  금고 허락이 끝나(기간 지남 · 끔) 맡긴 로그인을 쓰는 예약을 멈췄다(규칙 memory-schedule-stop-on-grant-expiry · 시험 scripts/schedule-vault-grant.test.ts)
 *   morning_brief  아침 챙김 — 오늘 챙길 일을 대화에 남겼다({name} 자리 = '오늘 챙길 일 N가지'). 알림 설정을 끈 계정에는 만들지 않는다(lib/brief/sweep.ts · 시험 scripts/rule-morning-brief.test.ts)
 */
export type ActivityReason = "vault_grant_expired" | "vault_grant_off" | "morning_brief";
export const ACTIVITY_REASON_TEXT: Record<ActivityReason, { kind: ActivityKind; title: string; line: string }> = {
  vault_grant_expired: { kind: "schedule_expired", title: "금고 허락 기간이 끝나 예약을 멈췄어요", line: "{name} — 맡긴 로그인을 쓰는 예약이에요. 오늘창업을 열면 허락이 다시 이어지고, 예약은 다시 켜기로 켤 수 있어요." },
  vault_grant_off: { kind: "schedule_expired", title: "금고 허락을 꺼서 예약을 멈췄어요", line: "{name} — 맡긴 로그인을 쓰는 예약이에요. 허락을 다시 켠 뒤 예약을 다시 켜 주세요." },
  morning_brief: { kind: "schedule_waiting", title: "오늘 챙길 일이 있어요", line: "{name} — 대화에 정리해 두었어요." },
};
export const ACTIVITY_HREF = WORK_SCREEN_PATH;
/** 알림 줄에 적는 주소 길이 상한 — 표 검사(talk_activity href)와 같다 */
const ACTIVITY_HREF_MAX = 200;
/**
 * 알림이 가는 곳은 여기 한 곳 — 앱 안 알림 줄 · 밀어 보내기 · 메일이 모두 이 주소를 쓴다.
 * 글이 '대화에 적어 두었다'고 말하는 알림은 그 말이 적힌 사업(planId)을 주면 그 사업의 대화로 간다. 주지 않으면 대화 화면(마지막에 쓰던 대화).
 * 규칙 시험: scripts/rule-morning-brief.test.ts (거)
 */
export function activityHref(planId?: string | null): string {
  const href = planId ? talkHref(planId) : ACTIVITY_HREF;
  return href.length <= ACTIVITY_HREF_MAX ? href : ACTIVITY_HREF;
}
const NAME_MAX = 40;
export function activityText(kind: ActivityKind, name: string, reason?: ActivityReason): { title: string; line: string } {
  const short = [...name.trim()].slice(0, NAME_MAX).join("") || "예약한 일";
  const text = reason ? ACTIVITY_REASON_TEXT[reason] : ACTIVITY_TEXT[kind];
  return { title: text.title, line: text.line.replace("{name}", `‘${short}’`) };
}

export type ActivityRow = { id: string; ownerHash: string; kind: ActivityKind; title: string; line: string; href: string; runId: string | null; route: string | null; mailState: "none" | "pending" | "sent" | "skipped"; mailAfter: string | null; seenAt: string | null; createdAt: string };
export type ActivityInput = Pick<ActivityRow, "ownerHash" | "kind" | "runId" | "route"> & { name: string; mail: boolean; now: number; /** 글만 다른 알림(까닭 표) — kind 는 그 줄의 저장 종류여야 한다 */ reason?: ActivityReason; /** 알림 글이 가리키는 대화의 사업 — 주면 그 사업의 대화로 간다(activityHref) */ planId?: string | null };
/** 화면에 가는 칸(봉인 · 메일 상태는 가지 않는다) */
export type PublicActivity = Pick<ActivityRow, "id" | "kind" | "title" | "line" | "href" | "createdAt"> & { seen: boolean };
export const publicActivity = (row: ActivityRow): PublicActivity => ({ id: row.id, kind: row.kind, title: row.title, line: row.line, href: row.href, createdAt: row.createdAt, seen: Boolean(row.seenAt) });

export interface ActivityStore {
  /** 넣는다 — 같은 실행 · 같은 종류가 이미 있으면 null(두 번 넣지 않는다) */
  add(input: ActivityInput): Promise<ActivityRow | null>;
  /** 오늘(한국 날짜) 그 종류가 이미 있나 — 하루 상한 알림은 하루 한 번 */
  hasSince(ownerHash: string, kind: ActivityKind, since: Date): Promise<boolean>;
  list(ownerHash: string, limit: number): Promise<ActivityRow[]>;
  unread(ownerHash: string): Promise<number>;
  seen(ownerHash: string, now: Date): Promise<number>;
  pendingMail(now: Date, limit: number): Promise<ActivityRow[]>;
  markMail(id: string, state: "sent" | "skipped"): Promise<void>;
}
export interface NoticeSettingsStore {
  read(ownerHash: string): Promise<{ systemOwnedActions: boolean }>;
  write(ownerHash: string, patch: { systemOwnedActions: boolean }): Promise<{ systemOwnedActions: boolean }>;
}

/** 메일을 언제 보낼지 — 밤이면 아침 8시 */
export const mailAfter = (now: number) => new Date(inQuietHours(now) ? nextQuietEnd(now) : now).toISOString();

/** 메일 글 — 제목 · 한 줄 · [확인하기] 주소뿐(사이트 이름 · 결과 내용 · 본인 정보 없음) */
export function buildActivityMail(row: Pick<ActivityRow, "title" | "line" | "href">, from: string, to: string): LeadEmailPayload {
  const link = `${SITE_ORIGIN}${row.href.startsWith("/") ? row.href : ACTIVITY_HREF}`;
  return { from, to, subject: `[오늘창업] ${row.title}`, text: [row.title, row.line, "", `확인하기: ${link}`].join("\n") };
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export function memoryActivityStore(): ActivityStore & { rows: ActivityRow[] } {
  const rows: ActivityRow[] = [];
  let counter = 0;
  return {
    rows,
    async add(input) {
      if (input.runId && rows.some((row) => row.runId === input.runId && row.kind === input.kind)) return null;
      const text = activityText(input.kind, input.name, input.reason);
      const row: ActivityRow = { id: `act-${++counter}`, ownerHash: input.ownerHash, kind: input.kind, ...text, href: activityHref(input.planId), runId: input.runId, route: input.route, mailState: input.mail ? "pending" : "none", mailAfter: input.mail ? mailAfter(input.now) : null, seenAt: null, createdAt: new Date(input.now).toISOString() };
      rows.push(row);
      return clone(row);
    },
    async hasSince(ownerHash, kind, since) { return rows.some((row) => row.ownerHash === ownerHash && row.kind === kind && Date.parse(row.createdAt) >= since.getTime()); },
    async list(ownerHash, limit) { return rows.filter((row) => row.ownerHash === ownerHash).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map(clone); },
    async unread(ownerHash) { return rows.filter((row) => row.ownerHash === ownerHash && !row.seenAt).length; },
    async seen(ownerHash, now) { let count = 0; for (const row of rows) if (row.ownerHash === ownerHash && !row.seenAt) { row.seenAt = now.toISOString(); count += 1; } return count; },
    async pendingMail(now, limit) { return rows.filter((row) => row.mailState === "pending" && row.mailAfter && Date.parse(row.mailAfter) <= now.getTime()).slice(0, limit).map(clone); },
    async markMail(id, state) { const row = rows.find((item) => item.id === id); if (row) row.mailState = state; },
  };
}
export function memoryNoticeSettings(): NoticeSettingsStore {
  const map = new Map<string, boolean>();
  return {
    async read(ownerHash) { return { systemOwnedActions: map.get(ownerHash) ?? true }; },
    async write(ownerHash, patch) { map.set(ownerHash, patch.systemOwnedActions); return { systemOwnedActions: patch.systemOwnedActions }; },
  };
}

/* ── Supabase — 표가 없으면 메모리로(이 인스턴스 동안) ── */
const MISSING = new Set(["PGRST205", "42P01"]);
const UNIQUE = "23505";
class Missing extends Error {}
const check = (error: { code?: string } | null, what: string) => { if (!error) return; if (MISSING.has(error.code ?? "")) throw new Missing(what); throw Object.assign(new Error(`talk notices ${what} ${error.code ?? "error"}`), { code: error.code }); };
type Row = Record<string, unknown>;
const toActivity = (row: Row): ActivityRow => ({ id: String(row.id), ownerHash: String(row.owner_hash), kind: row.kind as ActivityKind, title: String(row.title), line: String(row.line ?? ""), href: String(row.href ?? ACTIVITY_HREF), runId: typeof row.run_id === "string" ? row.run_id : null, route: typeof row.route === "string" ? row.route : null, mailState: row.mail_state as ActivityRow["mailState"], mailAfter: typeof row.mail_after === "string" ? row.mail_after : null, seenAt: typeof row.seen_at === "string" ? row.seen_at : null, createdAt: String(row.created_at) });

function supabaseActivityStore(db: SupabaseClient): ActivityStore {
  return {
    async add(input) {
      const text = activityText(input.kind, input.name, input.reason);
      const saved = await db.from("talk_activity").insert({ owner_hash: input.ownerHash, kind: input.kind, title: text.title, line: text.line, href: activityHref(input.planId), run_id: input.runId, route: input.route, mail_state: input.mail ? "pending" : "none", mail_after: input.mail ? mailAfter(input.now) : null, created_at: new Date(input.now).toISOString() }).select("*").single();
      if (saved.error?.code === UNIQUE) return null;
      check(saved.error, "add");
      return toActivity(saved.data as Row);
    },
    async hasSince(ownerHash, kind, since) {
      const found = await db.from("talk_activity").select("id", { count: "exact", head: true }).eq("owner_hash", ownerHash).eq("kind", kind).gte("created_at", since.toISOString());
      check(found.error, "has"); return (found.count ?? 0) > 0;
    },
    async list(ownerHash, limit) {
      const found = await db.from("talk_activity").select("*").eq("owner_hash", ownerHash).order("created_at", { ascending: false }).limit(limit);
      check(found.error, "list"); return (found.data as Row[] ?? []).map(toActivity);
    },
    async unread(ownerHash) {
      const found = await db.from("talk_activity").select("id", { count: "exact", head: true }).eq("owner_hash", ownerHash).is("seen_at", null);
      check(found.error, "unread"); return found.count ?? 0;
    },
    async seen(ownerHash, now) {
      const updated = await db.from("talk_activity").update({ seen_at: now.toISOString() }, { count: "exact" }).eq("owner_hash", ownerHash).is("seen_at", null);
      check(updated.error, "seen"); return updated.count ?? 0;
    },
    async pendingMail(now, limit) {
      const found = await db.from("talk_activity").select("*").eq("mail_state", "pending").lte("mail_after", now.toISOString()).order("mail_after", { ascending: true }).limit(limit);
      check(found.error, "pending"); return (found.data as Row[] ?? []).map(toActivity);
    },
    async markMail(id, state) { check((await db.from("talk_activity").update({ mail_state: state }).eq("id", id).eq("mail_state", "pending")).error, "mark"); },
  };
}
function supabaseNoticeSettings(db: SupabaseClient): NoticeSettingsStore {
  return {
    async read(ownerHash) {
      const found = await db.from("talk_notice_settings").select("system_owned_actions").eq("owner_hash", ownerHash).maybeSingle();
      check(found.error, "settings read");
      const value = (found.data as Row | null)?.system_owned_actions;
      return { systemOwnedActions: typeof value === "boolean" ? value : true };
    },
    async write(ownerHash, patch) {
      check((await db.from("talk_notice_settings").upsert({ owner_hash: ownerHash, system_owned_actions: patch.systemOwnedActions, updated_at: new Date().toISOString() }, { onConflict: "owner_hash" })).error, "settings write");
      return { systemOwnedActions: patch.systemOwnedActions };
    },
  };
}
function fallbackOf<T extends object>(primary: T | null, fallback: T): T {
  let useDb = Boolean(primary);
  return new Proxy(fallback, {
    get(target, key) {
      const pick = (useDb && primary ? primary : target) as Record<string | symbol, unknown>;
      const value = pick[key];
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        if (useDb && primary) {
          try { return await (value as (...a: unknown[]) => Promise<unknown>).apply(primary, args); }
          catch (error) { if (!(error instanceof Missing)) throw error; useDb = false; }
        }
        return ((target as Record<string | symbol, unknown>)[key] as (...a: unknown[]) => Promise<unknown>).apply(target, args);
      };
    },
  });
}
export const activityStoreFor = (db: SupabaseClient | null, memory: ActivityStore) => fallbackOf(db ? supabaseActivityStore(db) : null, memory);
export const noticeSettingsFor = (db: SupabaseClient | null, memory: NoticeSettingsStore) => fallbackOf(db ? supabaseNoticeSettings(db) : null, memory);
