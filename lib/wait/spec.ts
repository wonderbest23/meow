import { checkUrl } from "../agent/run/net-guard";
import { cleanPageTest } from "../agent/run/page-test";
import { secretLooking } from "../agent/run/requests";
import { checkSpec, kindSpec, WAIT_KINDS, type WaitKind } from "../rules/wait-wake";
import type { WaitLimits } from "./config";
import type { PageTest, Wait, WaitCheck, WaitResume } from "./machine";


/*
 * 기다림 초안 읽기 — AI 는 모양(이름 · 종류 · 확인 · 기한 · 이어 가기)만 내고, 시각 계산 · 검사 · 상한은 이 코드가 한다(예약과 같은 방식 — lib/schedule/rule.ts).
 * 사례(표의 examples)마다 다른 갈래가 없다 — 종류는 표의 셋, 화면 조건은 네 가지(나타남 · 사라짐 · 아래로 · 위로)뿐.
 *   화면 주소    https 공개 사이트만(lib/agent/run/net-guard.ts checkUrl — 내부 · 자기 주소 막음)
 *   글           이름 · 찾을 글 · 목표에 비밀처럼 생긴 글(비밀번호 · 카드 · 주민번호 모양)이 있으면 받지 않는다(lib/agent/run/requests.ts secretLooking)
 *   기한         'YYYY-MM-DD'(한국 날짜, 그날까지) — 없으면 기본 일수, 상한 일수를 넘으면 상한까지로 줄인다. 시각 기다림은 그 시각 + 놓침 여유
 *   간격         화면 확인 간격은 설정의 바닥보다 촘촘할 수 없다 · 확인 횟수 상한은 설정 값
 *   길           종류의 첫 길로 만든다(조건 → 공개 화면 · 시각 → 시계 · 답 → 손님 말). 답 기다림에 메일 연결 번호 · 스레드 번호가 있으면 메일 길 —
 *                읽을 수 있는 연결인지는 만들 때 service.ts 가 본다(아니면 손님 말 길로 내려간다). 로그인 화면 길은 만들 때가 아니라 확인하다 바뀐다(표의 switches)
 * 틀리면 까닭(AI 에게 돌려줄 짧은 영어 — 손님 화면에는 가지 않는다).
 */
/** 화면 조건 네 가지 — lib/agent/run/page-test.ts 한 곳(작업 서버의 지켜보기도 같은 검사) */
export { cleanPageTest };
export type WaitDraft = Pick<Wait, "name" | "kind" | "check" | "resume" | "deadline" | "nextCheckAt" | "maxChecks">;
export type DraftCheck = { ok: true; draft: WaitDraft } | { ok: false; why: string };

const KST = 9 * 60 * 60_000;
const DAY = 24 * 60 * 60_000;
const MIN = 60_000;
const AT = /^(\d{4})-(\d{2})-(\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CONNECTION_ID = /^[A-Za-z0-9_.:-]{1,120}$/;
/** 연결 · 스레드 번호 — 메일 서버가 준 불투명한 번호 모양만(글자 · 숫자 · 몇 가지 기호). @ 는 받지 않는다(주소가 번호에 섞여 저장되지 않게). 비밀 모양 검사는 하지 않는다(base64 번호가 비밀번호 모양으로 오인된다) */
const THREAD_ID = /^[A-Za-z0-9_.:+=\/-]{1,200}$/;

const obj = (raw: unknown): Record<string, unknown> | null => (raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null);
const words = (raw: unknown, min: number, max: number): string | null => {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  return [...text].length >= min && [...text].length <= max && !secretLooking(text) ? text : null;
};
const publicUrl = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const url = raw.trim();
  return url.length <= 500 && url.startsWith("https://") && checkUrl(url).ok ? url : null;
};
/** 한국 시각 'YYYY-MM-DDTHH:MM' → 그 순간(UTC). 없는 날짜면 null */
function koreaMoment(text: string): number | null {
  const match = AT.exec(text.trim());
  if (!match) return null;
  const [y, m, d, h, mi] = match.slice(1).map(Number);
  const at = Date.UTC(y, m - 1, d, h, mi);
  const check = new Date(at);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return at - KST;
}
/** 한국 날짜 'YYYY-MM-DD' 그날이 끝나는 순간(다음 날 0시, UTC) */
function koreaDayEnd(text: string): number | null {
  const match = DATE.exec(text.trim());
  if (!match) return null;
  const [y, m, d] = match.slice(1).map(Number);
  const at = Date.UTC(y, m - 1, d);
  const check = new Date(at);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return at + DAY - KST;
}


function parseCheck(kind: WaitKind, raw: unknown, now: number, limits: WaitLimits): { ok: true; check: WaitCheck } | { ok: false; why: string } {
  const input = obj(raw);
  if (!input) return { ok: false, why: "check must be an object" };
  if (kind === "condition") {
    const url = publicUrl(input.url);
    if (!url) return { ok: false, why: "check.url must be a public https page" };
    const test = cleanPageTest(input.test);
    if (!test) return { ok: false, why: "check.test must be {type: appears|disappears, text} or {type: below|above, value, near?}" };
    const asked = typeof input.everyMin === "number" && Number.isInteger(input.everyMin) ? input.everyMin : limits.everyMin;
    // 바닥(설정) 아래로는 못 내리고, 기한 상한보다 길게는 의미가 없다
    return { ok: true, check: { how: "page", url, test, everyMin: Math.max(limits.everyMin, Math.min(asked, limits.maxDays * DAY / MIN)) } };
  }
  if (kind === "time") {
    const at = typeof input.at === "string" ? koreaMoment(input.at) : null;
    if (at === null) return { ok: false, why: "check.at must be YYYY-MM-DDTHH:MM in Korean time" };
    if (at <= now + MIN) return { ok: false, why: "check.at must be in the future" };
    if (at > now + limits.maxDays * DAY) return { ok: false, why: `check.at must be within ${limits.maxDays} days` };
    return { ok: true, check: { how: "clock", at: new Date(at).toISOString() } };
  }
  const need = input.need ?? 1, of = input.of ?? need;
  if (!Number.isInteger(need) || !Number.isInteger(of) || (need as number) < 1 || (of as number) > 10 || (need as number) > (of as number)) return { ok: false, why: "check.need and check.of must be whole numbers, 1 <= need <= of <= 10" };
  const from = Array.isArray(input.from) ? input.from.map((item) => words(item, 1, 30)) : [];
  if (from.some((item) => !item) || from.length > (of as number)) return { ok: false, why: "check.from must be short names, at most check.of of them" };
  const base = { need: need as number, of: of as number, from: from as string[] };
  if (input.mail === undefined || input.mail === null) return { ok: true, check: { how: "inbox", ...base } };
  // 연결된 메일 — 연결 번호 · 스레드 번호만(본문 · 제목 · 주소를 받지 않는다)
  const mail = obj(input.mail);
  const connection = typeof mail?.connection === "string" && CONNECTION_ID.test(mail.connection) ? mail.connection : null;
  const thread = typeof mail?.thread === "string" && THREAD_ID.test(mail.thread) ? mail.thread : null;
  if (!connection || !thread) return { ok: false, why: "check.mail must be {connection, thread} ids from the connected mail" };
  return { ok: true, check: { how: "mail", ...base, connection, thread } };
}

function parseResume(kind: WaitKind, raw: unknown): { ok: true; resume: WaitResume } | { ok: false; why: string } {
  const input = obj(raw) ?? { do: "notify" };
  if (!(kindSpec(kind).resume as string[]).includes(String(input.do))) return { ok: false, why: "resume.do must be notify or continue" };
  if (input.do === "notify") return { ok: true, resume: { do: "notify" } };
  const goal = words(input.goal, 2, 300);
  if (!goal) return { ok: false, why: "resume.goal must say in one sentence what to do next (no secrets)" };
  if (input.startUrl === undefined || input.startUrl === null || input.startUrl === "") return { ok: true, resume: { do: "continue", goal } };
  const startUrl = publicUrl(input.startUrl);
  return startUrl ? { ok: true, resume: { do: "continue", goal, startUrl } } : { ok: false, why: "resume.startUrl must be a public https page" };
}

export function parseWaitDraft(raw: unknown, now: Date, limits: WaitLimits): DraftCheck {
  const input = obj(raw);
  if (!input) return { ok: false, why: "input must be an object" };
  const name = words(input.name, 2, 30);
  if (!name) return { ok: false, why: "name must be a short Korean noun phrase, 2-30 characters" };
  const kind = WAIT_KINDS.find((item) => item === input.kind);
  if (!kind) return { ok: false, why: "kind must be condition, time or reply" };
  const at = now.getTime();
  const check = parseCheck(kind, input.check, at, limits);
  if (!check.ok) return check;
  const resume = parseResume(kind, input.resume);
  if (!resume.ok) return resume;
  let deadline: number;
  if (check.check.how === "clock") deadline = Date.parse(check.check.at) + limits.timeGraceMin * MIN;
  else {
    const asked = typeof input.until === "string" && input.until ? koreaDayEnd(input.until) : at + limits.defaultDays * DAY;
    if (asked === null) return { ok: false, why: "until must be YYYY-MM-DD" };
    if (asked <= at) return { ok: false, why: "until must be in the future" };
    deadline = Math.min(asked, at + limits.maxDays * DAY);
  }
  const polls = checkSpec(check.check.how).polls;
  return {
    ok: true,
    draft: {
      name, kind, check: check.check, resume: resume.resume, deadline: new Date(deadline).toISOString(),
      // 화면은 다음 5분 실행에 바로 한 번 · 시각은 그 시각 · 답은 기한(그때 들러 끝낸다)
      nextCheckAt: polls ? now.toISOString() : check.check.how === "clock" ? check.check.at : new Date(deadline).toISOString(),
      maxChecks: polls ? limits.maxChecks : 0,
    },
  };
}

const kstParts = (iso: string) => { const at = new Date(Date.parse(iso) + KST); return { m: at.getUTCMonth() + 1, d: at.getUTCDate(), h: at.getUTCHours(), mi: at.getUTCMinutes() }; };
export const dayLine = (iso: string) => { const p = kstParts(new Date(Date.parse(iso) - 1).toISOString()); return `${p.m}월 ${p.d}일`; };
export const clockLine = (iso: string) => { const p = kstParts(iso); return `${p.m}월 ${p.d}일 ${p.h < 12 ? "오전" : "오후"} ${p.h % 12 === 0 ? 12 : p.h % 12}시${p.mi ? ` ${p.mi}분` : ""}`; };

/** 만든 뒤 손님에게 보일 한 줄 — 얼마마다 · 언제까지 · 몇 번까지(시각은 5분 단위라 조금 늦을 수 있다는 것까지) */
export function waitPlanLine(draft: WaitDraft, limits: WaitLimits): string {
  if ("url" in draft.check) return `‘${draft.name}’ — ${draft.check.everyMin}분마다 확인할게요 · ${dayLine(draft.deadline)}까지(최대 ${draft.maxChecks}번).`;
  if (draft.check.how === "mail") return `‘${draft.name}’ — 연결된 메일에서 ${draft.check.of}곳 가운데 ${draft.check.need}곳의 답을 ${limits.everyMin}분마다 확인할게요 · ${dayLine(draft.deadline)}까지(최대 ${draft.maxChecks}번).`;
  if (draft.check.how === "clock") return `‘${draft.name}’ — ${clockLine(draft.check.at)}에 시작할게요(${limits.sweepMin}분 단위라 조금 늦을 수 있어요).`;
  return `‘${draft.name}’ — ${draft.check.of}곳 가운데 ${draft.check.need}곳의 답을 ${dayLine(draft.deadline)}까지 기다릴게요.`;
}
