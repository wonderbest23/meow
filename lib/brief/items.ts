import { deadlineText, nextDeadline, type FactRow } from "../facts/tax-basics";
import { withEunNeun, withIGa } from "../josa";
import { NEXT_SAY } from "../talk/next-say";
import { BRIEF, BRIEF_DUE } from "./config";

/*
 * 아침 챙김의 줄 — 저장된 줄(rows)에서 코드가 완성된 문장을 만든다. AI 를 부르지 않는다(글은 서버가 완성한다 — lib/schedule/notices.ts 와 같은 원칙).
 * 줄마다 근거(source — 어느 표의 어느 줄)를 들고 다닌다. 근거가 없는 줄은 만들지 않는다: 모르면(칸이 없음 · 아직 도는 중) 말하지 않는다.
 *   waiting  예약한 일이 손님 확인(승인 · 직접 하실 일)을 기다린다 — playbook_runs 의 waiting_approval · waiting_human
 *   tax      세금 마감이 7일 안 — 확인된 세금 사실 표(data/facts/tax-basics.json)의 마감 가운데 brief 칸이 있는 것만(일부에게만 해당하는 마감은 혼자서는 줄도 까닭도 아니고, 같은 표 줄의 줄 뒤에 예외 문장으로 붙는다).
 *            줄은 그 칸의 조건 말로 시작한다 — 이 손님에게 해당하는지 모르므로 단정하지 않는다. 표에 없는 세금 사실은 쓰지 않는다
 *   inquiry  '처리 완료'를 누르지 않은 홈페이지 문의 — landing_leads.handled_at 이 null
 *   failed   지난 하루 사이 끝까지 못 간 예약 — playbook_runs 의 failed · expired(같은 예약이 그 뒤에 잘 끝났으면 말하지 않는다)
 *   site     만들어 두고 한 번도 공개하지 않은 홈페이지 — landing_sites.status 가 draft(일부러 내린 unpublished 는 말하지 않는다)
 * 급한 순서 = BRIEF_ORDER(확인을 기다리는 일은 하루 뒤 멈추고, 세금 마감은 날짜가 정해져 있다). 줄마다 다음 말 칩(say) — 손님이 그 일을 맡길 때 할 말.
 * 줄마다 '오늘 보낼 까닭인가'(due — 날짜 표 lib/brief/config.ts BRIEF_DUE)를 든다: 살아 있는 줄이 있어도 까닭인 줄이 하나도 없는 날에는 말을 남기지 않는다(같은 줄을 매일 되풀이하지 않는다).
 * 규칙 시험: scripts/rule-morning-brief.test.ts
 */
export type BriefKind = "waiting" | "tax" | "inquiry" | "failed" | "site";
export const BRIEF_ORDER: readonly BriefKind[] = ["waiting", "tax", "inquiry", "failed", "site"];
export type BriefSourceTable = "playbook_runs" | "tax_facts" | "landing_leads" | "landing_sites";
export type BriefItem = { kind: BriefKind; line: string; say: string; source: { table: BriefSourceTable; ids: string[] }; /** 같은 종류 안의 차례(작을수록 먼저) */ weight: number; /** 오늘 말을 남길 까닭인가 — 아니면 다른 줄이 까닭인 날에만 함께 실린다 */ due: boolean };

/** 예약 실행 한 줄(이름은 그 예약의 이름) */
export type BriefRun = { id: string; scheduleId: string | null; name: string; status: string; startedAt: string; endedAt: string | null; waitingUntil: string | null };
/** 홈페이지 문의 한 줄 — handledAt: null 이면 처리 전, 칸이 없으면(undefined) 모름 */
export type BriefInquiry = { id: string; createdAt: string; handledAt?: string | null };
/** 홈페이지 한 줄 — updatedAt: 마지막으로 고친 시각(없으면 모름) */
export type BriefSite = { id: string; name: string; status: string; updatedAt?: string | null };
export type BriefRows = { runs: readonly BriefRun[]; inquiries: readonly BriefInquiry[]; sites: readonly BriefSite[]; facts: readonly FactRow[] };

export const BRIEF_SAY = { waiting: "기다리는 예약 보여 줘", inquiry: "밀린 문의 보여 줘", failed: "멈춘 예약 다시 해 줘", site: "홈페이지 공개해 줘", tax: "세금 신고 도와줘" } as const;

const DAY = 24 * 60 * 60_000;
const KST = 9 * 60 * 60_000;
const NAME_MAX = 30;
const quoted = (name: string) => { const short = [...name.replace(/\s+/g, " ").trim()].slice(0, NAME_MAX).join(""); return short ? `‘${short}’ ` : ""; };
const time = (value: string | null) => { const at = value ? Date.parse(value) : NaN; return Number.isFinite(at) ? at : null; };
const WAITING = new Set(["waiting_approval", "waiting_human"]);
/** 오늘 아침 8시(한국 시간)에서 그 시각까지 지난 날 수 — 0 = 지난 아침 8시 뒤 · 음수 = 오늘 8시 뒤(내일 아침의 0) */
function daysBefore(now: Date): (at: number) => number {
  const kst = new Date(now.getTime() + KST);
  const morning = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate(), BRIEF.hourKst) - KST;
  return (at) => Math.floor((morning - at) / DAY);
}
const among = (days: readonly number[], value: number) => days.includes(value);

function runItems(runs: readonly BriefRun[], now: Date): BriefItem[] {
  // 예약마다 가장 최근 실행 하나만 본다
  const latest = new Map<string, BriefRun>();
  for (const run of [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))) { const key = run.scheduleId ?? run.id; if (!latest.has(key)) latest.set(key, run); }
  const since = now.getTime() - BRIEF.lookbackMs;
  const out: BriefItem[] = [];
  for (const run of latest.values()) {
    const source = { table: "playbook_runs" as const, ids: [run.id] };
    if (WAITING.has(run.status)) {
      // 기다림이 이미 끝난 줄은 실행기가 곧 '멈춤'으로 바꾼다 — 기다린다고 말하지 않는다
      const until = time(run.waitingUntil);
      if (until !== null && until <= now.getTime()) continue;
      out.push({ kind: "waiting", line: `${quoted(run.name)}예약이 확인을 기다리고 있어요.`, say: BRIEF_SAY.waiting, source, weight: time(run.startedAt) ?? 0, due: true });
    } else if (run.status === "failed" || run.status === "expired") {
      const endedAt = time(run.endedAt);
      if (endedAt === null || endedAt < since || endedAt > now.getTime()) continue;
      out.push({ kind: "failed", line: run.status === "failed" ? `${quoted(run.name)}예약을 끝까지 하지 못했어요.` : `${quoted(run.name)}예약이 확인을 기다리다 멈췄어요.`, say: BRIEF_SAY.failed, source, weight: -endedAt, due: true });
    }
  }
  return out;
}

function inquiryItems(inquiries: readonly BriefInquiry[], now: Date): BriefItem[] {
  const open = inquiries.filter((item) => item.handledAt === null);
  if (!open.length) return [];
  const came = open.map((item) => time(item.createdAt)).filter((at): at is number => at !== null);
  const oldest = came.length ? Math.min(...came) : now.getTime();
  const days = Math.floor((now.getTime() - oldest) / DAY);
  const passed = daysBefore(now);
  // 까닭 — 지난 아침 뒤에 새로 온 문의가 있거나, 가장 오래된 문의가 표의 날 수째
  const due = came.some((at) => passed(at) === 0) || (came.length > 0 && among(BRIEF_DUE.inquiryDays, passed(oldest)));
  return [{ kind: "inquiry", line: `아직 처리하지 않은 홈페이지 문의가 ${open.length}건 있어요.${days >= 1 ? ` 가장 오래된 문의는 ${days}일 전에 왔어요.` : ""}`, say: BRIEF_SAY.inquiry, source: { table: "landing_leads", ids: open.map((item) => item.id) }, weight: 0, due }];
}

function taxItems(facts: readonly FactRow[], now: Date): BriefItem[] {
  const kst = new Date(now.getTime() + KST);
  const today = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  const out: BriefItem[] = [];
  for (const row of facts) for (const deadline of row.deadlines ?? []) {
    // 누구에게 해당하는지 적힌 마감만 줄이 된다(칸이 없으면 일부에게만 해당하는 마감 — 아래에서 예외 문장으로 붙는다)
    const when = deadline.brief?.trim();
    if (!when) continue;
    const next = nextDeadline(deadline, now);
    const left = Math.round((next.date.getTime() - today) / DAY);
    if (left < 0 || left > BRIEF.taxDays) continue;
    // 그 표 줄의 나머지 마감(칸이 없는 것)은 지우지 않는다 — 조건에 드는 사람 가운데 마감이 다른 사람에게 거짓이 되지 않게, 남은 날 수 뒤에 예외 문장으로(날짜는 답 글과 같은 계산)
    const others = (row.deadlines ?? []).filter((other) => other !== deadline && !other.brief?.trim()).map((other) => ` ${withEunNeun(other.label)} ${deadlineText(nextDeadline(other, now).date)}까지예요.`).join("");
    out.push({ kind: "tax", line: `${when}, ${withIGa(next.label)} ${deadlineText(next.date)}이에요. ${left === 0 ? "오늘이 마지막 날이에요." : `${left}일 남았어요.`}${others}`, say: row.repeats?.duty ? `${row.repeats.duty} 도와줘` : BRIEF_SAY.tax, source: { table: "tax_facts", ids: [row.id] }, weight: left, due: among(BRIEF_DUE.taxDaysLeft, left) });
  }
  return out;
}

function siteItems(sites: readonly BriefSite[], now: Date): BriefItem[] {
  const passed = daysBefore(now);
  return sites.filter((site) => site.status === "draft").map((site, index) => {
    // 까닭 — 마지막으로 고친 뒤 표의 날 수째. 고친 시각을 모르면 까닭이 아니다
    const edited = time(site.updatedAt ?? null);
    return { kind: "site" as const, line: `${quoted(site.name)}홈페이지를 만들어 두고 아직 공개하지 않았어요.`, say: BRIEF_SAY.site, source: { table: "landing_sites" as const, ids: [site.id] }, weight: index, due: edited !== null && among(BRIEF_DUE.siteDays, passed(edited)) };
  });
}

/** 저장된 줄 → 챙길 일(급한 순서). 줄이 없으면 빈 목록 */
export function buildBriefItems(rows: BriefRows, now: Date): BriefItem[] {
  const all = [...runItems(rows.runs, now), ...taxItems(rows.facts, now), ...inquiryItems(rows.inquiries, now), ...siteItems(rows.sites, now)];
  return all.sort((a, b) => BRIEF_ORDER.indexOf(a.kind) - BRIEF_ORDER.indexOf(b.kind) || a.weight - b.weight);
}

export type Brief = { title: string; text: string; lines: BriefItem[]; next: string[] };
/** 말 하나 — 제목 '오늘 챙길 일 N가지' · 많아야 maxLines 줄 · 다음 말 칩은 보이는 줄의 것만(급한 순서, 칩 줄 상한까지). 줄이 없으면 null */
export function composeBrief(items: readonly BriefItem[]): Brief | null {
  const lines = items.slice(0, BRIEF.maxLines);
  if (!lines.length) return null;
  const title = `오늘 챙길 일 ${lines.length}가지`;
  const body = lines.length === 1 ? [lines[0].line] : lines.map((item, index) => `${index + 1}. ${item.line}`);
  return { title, text: [title, "", ...body].join("\n"), lines, next: [...new Set(lines.map((item) => item.say))].slice(0, NEXT_SAY.max) };
}

/** 오늘 말을 남길 까닭이 있나 — 살아 있는 줄 가운데 까닭인 줄이 하나라도 있을 때만 */
export const briefDue = (items: readonly BriefItem[]) => items.some((item) => item.due);

/** 그날(한국 날짜) 말의 번호 — 대화 기록의 유일 색인(계정 · 말 번호)이 같은 날 두 번째 줄을 받지 않는다 */
export const briefMessageId = (day: string) => `brief-${day}`;
