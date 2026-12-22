import { inQuietHours } from "../notify-work/rules";
import type { ActivityRow, ActivityStore, NoticeSettingsStore } from "../schedule/notices";
import type { FactRow } from "../facts/tax-basics";
import { BRIEF, morningBriefEnabled } from "./config";
import { briefDue, briefMessageId, buildBriefItems, composeBrief, type BriefInquiry, type BriefRun, type BriefSite } from "./items";

/*
 * 아침 챙김 한 번 — 5분 실행이 부른다(lib/plan-builder/section-service.ts 의 morning_brief 걸음). 저장소는 밖에서 받는다(시험은 메모리 · 가짜 시계).
 *   꺼짐         스위치가 "1" 이 아니면 { off: true } — 어떤 저장소도 부르지 않는다
 *   때           한국 시간 8시대이고 조용한 시간(lib/notify-work/rules.ts inQuietHours)이 아닐 때만. 아니면 { due: false } — 어떤 저장소도 부르지 않는다
 *   누구         로그인 계정 목록의 이번 쪽(5분 칸 하나가 한 쪽) → 알림 설정('에이전트가 스스로 한 일')을 켠 계정 → 저장한 사업이 있는 계정
 *   하루 한 번    ① 맡기(claim — 계정 · 한국 날짜, 한 번만 참) ② 말 번호가 날짜(brief-YYYY-MM-DD)라 대화 기록의 유일 색인이 두 번째 줄을 받지 않는다(record 가 '새로 적힘'일 때만 알린다).
 *                맡기가 고장 나도 ②가 막는다. 맡은 뒤 실패하면 그날은 다시 하지 않는다(두 번 보내느니 한 번 빠진다)
 *   0개          챙길 일이 없으면 아무것도 남기지 않는다(말 · 알림 없음)
 *   까닭 없는 날   살아 있는 줄이 있어도 '오늘 보낼 까닭'(lib/brief/config.ts BRIEF_DUE)인 줄이 하나도 없으면 아무것도 남기지 않는다(quiet) — 같은 줄을 매일 되풀이하지 않는다.
 *                까닭이 있는 날에는 살아 있는 줄을 모두(급한 순서 · 5줄) 담는다
 *   알림         앱 안 알림 줄(까닭 표의 morning_brief) + 메일(그 줄의 메일 칸 — 조용한 시간 규칙은 저장소가 정한다) + 밀어 보내기(있을 때)
 * 자료 하나를 못 읽으면 그 종류의 줄만 빠진다 — 틀린 줄을 만들지 않는다.
 * 규칙 시험: scripts/rule-morning-brief.test.ts
 */
export type BriefAccount = { ownerHash: string; userId: string };
export type BriefBusiness = { planId: string; active: boolean };
export type BriefDeps = {
  env?: Record<string, string | undefined>;
  now(): Date;
  /** 로그인 계정 목록의 한 쪽(0부터) */
  accounts(page: number, size: number): Promise<BriefAccount[]>;
  /** 이 계정의 오늘 몫을 맡는다 — 처음 한 번만 참 */
  claim(ownerHash: string, day: string): Promise<boolean>;
  settings: Pick<NoticeSettingsStore, "read">;
  /** 저장한 사업들(지금 쓰는 사업 표시) */
  businesses(ownerHash: string): Promise<BriefBusiness[]>;
  sources: {
    runs(ownerHash: string): Promise<BriefRun[]>;
    inquiries(ownerHash: string): Promise<BriefInquiry[]>;
    sites(ownerHash: string): Promise<BriefSite[]>;
    facts(): readonly FactRow[];
  };
  /** 대화에 말 하나를 적는다 — 새로 적혔을 때만 참(같은 번호가 이미 있으면 거짓) */
  record(ownerHash: string, planId: string, message: { id: string; text: string; next: string[]; at: number }): Promise<boolean>;
  activity: Pick<ActivityStore, "add">;
  /** 메일 · 밀어 보내기 받을 계정을 다시 찾는 봉인(lib/notify-work/handle.ts) */
  route(account: BriefAccount): Promise<string | null>;
  push?(row: ActivityRow, account: BriefAccount, planId: string): Promise<unknown>;
  log?(line: string): void;
};
export type BriefSweepResult = { off: true } | { due: false } | { due: true; page: number; accounts: number; sent: number; /** 챙길 일이 없음 */ empty: number; /** 챙길 일은 있지만 오늘 보낼 까닭이 없음 */ quiet: number; skipped: number; failed: number };

const KST = 9 * 60 * 60_000;
/** 한국 날짜 · 시 · 분 */
export function briefClock(now: Date): { day: string; hour: number; minute: number } {
  const kst = new Date(now.getTime() + KST);
  return { day: kst.toISOString().slice(0, 10), hour: kst.getUTCHours(), minute: kst.getUTCMinutes() };
}
/** 5분 실행 결과 줄에 칸을 둘까 — 꺼짐 · 때가 아님이면 두지 않는다(결과 줄은 예전 그대로). 일했거나 실패했으면 둔다 */
export function briefShows(result: BriefSweepResult | { error: string }): boolean {
  if ("off" in result) return false;
  return !("due" in result && result.due === false);
}

async function briefOne(account: BriefAccount, day: string, now: Date, deps: BriefDeps): Promise<"sent" | "empty" | "quiet" | "skipped"> {
  const owner = account.ownerHash;
  if (!(await deps.settings.read(owner)).systemOwnedActions) return "skipped";
  const businesses = await deps.businesses(owner);
  if (!businesses.length) return "skipped";
  if (!(await deps.claim(owner, day))) return "skipped";
  const safe = <T>(what: string, read: Promise<T[]>) => read.catch(() => { deps.log?.(`[morning-brief] ${what} read failed`); return [] as T[]; });
  const [runs, inquiries, sites] = await Promise.all([safe("runs", deps.sources.runs(owner)), safe("inquiries", deps.sources.inquiries(owner)), safe("sites", deps.sources.sites(owner))]);
  const items = buildBriefItems({ runs, inquiries, sites, facts: deps.sources.facts() }, now);
  const brief = composeBrief(items);
  if (!brief) return "empty";
  if (!briefDue(items)) return "quiet";
  const planId = (businesses.find((item) => item.active) ?? businesses[0]).planId;
  if (!(await deps.record(owner, planId, { id: briefMessageId(day), text: brief.text, next: brief.next, at: now.getTime() }))) return "skipped";
  const route = await deps.route(account).catch(() => null);
  const row = await deps.activity.add({ ownerHash: owner, kind: "schedule_waiting", runId: null, route, name: brief.title, mail: Boolean(route), now: now.getTime(), reason: "morning_brief", planId }).catch(() => null);
  if (row && deps.push) await deps.push(row, account, planId).catch(() => null);
  return "sent";
}

export async function sweepMorningBrief(deps: BriefDeps): Promise<BriefSweepResult> {
  if (!morningBriefEnabled(deps.env)) return { off: true };
  const now = deps.now();
  const clock = briefClock(now);
  if (clock.hour !== BRIEF.hourKst || inQuietHours(now.getTime())) return { due: false };
  const page = Math.floor(clock.minute / BRIEF.slotMinutes);
  const accounts = await deps.accounts(page, BRIEF.perSweep);
  const result = { due: true as const, page, accounts: accounts.length, sent: 0, empty: 0, quiet: 0, skipped: 0, failed: 0 };
  for (const account of accounts) {
    try { result[await briefOne(account, clock.day, now, deps)] += 1; }
    catch { result.failed += 1; deps.log?.("[morning-brief] account failed"); }
  }
  return result;
}
