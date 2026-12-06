import { COUNTERPARTS, DELEGATE_LEVELS, EVIDENCE_KINDS, GAP_KINDS, PEOPLE_KINDS, SIGNAL_KINDS, type Cadence, type CadenceKind, type GapHint, type WorkItem, type WorkMap, type WorkSignal } from "./types";

/*
 * 개인정보 가림 · 일 지도 마지막 문(규칙 시험 (a) — scripts/staff-map.test.ts).
 *   maskForAi        AI 에게 보내기 전 — 메일 주소 · 전화 · 주소(URL) · 긴 번호 · 아는 사람 이름을 [메일] · [전화] · [주소] · [번호] · [이름] 으로
 *   scrubLine        AI 가 준 글(이름 · 서식 · 까닭)을 일 지도에 넣기 전 — 같은 것을 지우고, 자료 원문을 10자 넘게 옮겨 적었거나 파일 이름이 통째로 들어 있으면 버린다(null)
 *   normalizeWorkMap 아는 칸만 다시 짓는다(모르는 칸은 버린다) — 기기 저장 · 읽기에서
 *   workMapViolations 마지막 문 — 지도 안 모든 글에 메일 주소 · 전화번호 · 주소 · 긴 번호가 없고, 글자 상한 · 정해진 보기 안이며, (자료가 있으면) 원문 · 이름 · 파일 이름이 없는지
 */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_LIKE = /\b(?:https?:\/\/|www\.)\S+/gi;
/** 전화 — 국번 · 휴대폰(010-0000-0000 · 02)123-4567 · +82 10 …) */
const PHONE = /(?:\+?82[-.\s]?)?\(?0\d{1,2}\)?[-.\s]?\d{3,4}[-.\s]?\d{4}/g;
/** 붙임표로 이은 번호(사업자 번호 · 계좌 · 주민 번호 꼴) */
const ID_LIKE = /\d{2,6}(?:-\d{1,7}){2,}/g;
const LONG_DIGITS = /\d{7,}/g;
/** 지도 글에서 지우는 숫자 묶음(금액 · 연도 · 번호) — 셋 이상 이어진 숫자 */
const NUMBER_RUN = /\d[\d,.]{2,}/g;
/**
 * 호칭이 붙은 이름(아는 이름 목록에 없어도) — '한지우님' · '김민수 과장' 처럼 한글 2~4자 뒤에 호칭. 일을 뜻하는 낱말(고객님 · 거래처 담당 · 세무사님)은 남긴다
 */
const TITLE = "님|씨|과장님?|대리님?|팀장님?|부장님?|차장님?|실장님?|주임님?|사원|선생님|원장님?|사장님|대표님";
const TITLED_NAME = new RegExp(`([가-힣]{2,4})\\s?(?:${TITLE})(?![가-힣])`, "g");
const ROLE_WORDS = new Set(["고객", "손님", "거래처", "사장", "대표", "선생", "회원", "직원", "담당", "담당자", "세무사", "회계사", "노무사", "원장", "관리자", "사용자", "학부모", "환자", "구매자", "판매자", "주문자", "업체", "협력사", "관계자", "임대인", "임차인", "집주인", "기사", "작가", "강사", "수강생", "회원님"]);
const dropTitledNames = (text: string) => text.replace(TITLED_NAME, (whole, word: string) => (ROLE_WORDS.has(word) ? whole : " "));

const PLACEHOLDERS = /\[(?:메일|전화|주소|번호|이름)\]/g;
const squash = (text: string) => text.replace(/\s+/g, "");
const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, " ").replace(/\s+/g, " ").trim();

/** 이름 목록 — 두 글자 이상만(한 글자는 낱말을 망가뜨린다). 긴 것부터 지운다(김영수 과장 → 김영수 순) */
export function nameList(names: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const raw of names) {
    const name = clean(raw ?? "").replace(/["'<>]/g, "");
    if (name.length >= 2 && !name.includes("@")) {
      out.add(name);
      // '김영수 과장' 같은 표시 이름 — 사람 이름처럼 생긴 낱말만 따로(한글 3~4자 · 대문자로 시작하는 영문 3자 이상). '과장' · '주문 담당'의 '주문'처럼 흔한 두 글자 낱말은 지우지 않는다
      for (const part of name.split(/[\s(),/·]+/)) if (/^[가-힣]{3,4}$/.test(part) || /^[A-Z][a-z]{2,}$/.test(part)) out.add(part);
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function maskForAi(text: string, names: ReadonlyArray<string> = []): string {
  let out = text.replace(EMAIL, "[메일]").replace(URL_LIKE, "[주소]").replace(PHONE, "[전화]").replace(ID_LIKE, "[번호]").replace(LONG_DIGITS, "[번호]");
  for (const name of names) out = out.replace(new RegExp(escapeRe(name), "g"), "[이름]");
  return out;
}

export type ScrubContext = {
  /** 아는 사람 이름(메일 머리글 표시 이름 · 파일 고친 사람) */
  names: ReadonlyArray<string>;
  /** AI 에게 보낸 자료 원문(가리기 전)과 메일 제목 — 10자 넘게 옮겨 적었는지 */
  rawTexts: ReadonlyArray<string>;
  /** 파일 이름 — 통째로 들어 있는지(공백 빼고 6자 이상인 것만) */
  fileNames: ReadonlyArray<string>;
};
const ECHO = 10;
type Echo = { names: string[]; windows: Set<string>; files: string[] };
const echoCache = new WeakMap<ScrubContext, Echo>();
function echoOf(ctx: ScrubContext): Echo {
  const hit = echoCache.get(ctx);
  if (hit) return hit;
  const windows = new Set<string>();
  for (const raw of ctx.rawTexts) {
    const flat = squash(raw.replace(/\d/g, ""));
    for (let at = 0; at + ECHO <= flat.length; at++) windows.add(flat.slice(at, at + ECHO));
  }
  const files = ctx.fileNames.map((name) => squash(name.replace(/\.[A-Za-z0-9]{1,5}$/, "")).toLowerCase()).filter((name) => name.length >= 6);
  const made = { names: nameList(ctx.names), windows, files };
  echoCache.set(ctx, made);
  return made;
}
const echoes = (text: string, echo: Echo) => {
  const flat = squash(text.replace(/\d/g, ""));
  for (let at = 0; at + ECHO <= flat.length; at++) if (echo.windows.has(flat.slice(at, at + ECHO))) return true;
  return false;
};
const hasFileName = (text: string, echo: Echo) => { const flat = squash(text).toLowerCase(); return echo.files.some((name) => flat.includes(name)); };

/** AI 글 한 줄 → 일 지도에 넣을 글(없거나 위험하면 null) */
export function scrubLine(value: unknown, ctx: ScrubContext, max: number): string | null {
  if (typeof value !== "string") return null;
  const echo = echoOf(ctx);
  const original = clean(value);
  let text = original.replace(EMAIL, " ").replace(URL_LIKE, " ").replace(PHONE, " ").replace(ID_LIKE, " ").replace(PLACEHOLDERS, " ");
  for (const name of echo.names) text = text.replace(new RegExp(escapeRe(name), "g"), " ");
  text = dropTitledNames(text);
  // 사람 · 연락처 · 번호 조각이 하나라도 섞인 글은 구멍 난 채로 남기지 않고 통째로 버린다(코드 글로 바뀐다)
  if (clean(text) !== original) return null;
  text = clean(text.replace(NUMBER_RUN, " ")).replace(/^[\s,.·:;()\-–—]+|[\s,.·:;(\-–—]+$/g, "").trim();
  if (!text) return null;
  if (echoes(text, echo) || hasFileName(text, echo)) return null;
  if (text.length > max) { const head = text.slice(0, max + 1), cut = head.lastIndexOf(" "); text = (cut >= Math.floor(max / 2) ? head.slice(0, cut) : text.slice(0, max)).trim(); }
  return text || null;
}

/* ── 모양 다시 짓기 · 마지막 문 ── */
export const WORK_MAP_TEXT_MAX = { name: 24, template: 40, why: 40, service: 60 } as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const CADENCE_KINDS: readonly CadenceKind[] = ["daily", "weekly", "biweekly", "monthly", "quarterly", "yearly", "irregular"];
const isObj = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const count = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : null);
const pick = <T extends string>(value: unknown, allowed: readonly T[]) => (typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : null);
const textOrNull = (value: unknown, max: number) => (typeof value === "string" && value.length <= max ? value : null);
const SERVICE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function cadenceFrom(value: unknown): Cadence | null {
  if (!isObj(value)) return null;
  const kind = pick(value.kind, CADENCE_KINDS);
  if (!kind) return null;
  const everyDays = value.everyDays === null ? null : count(value.everyDays);
  const weekday = value.weekday === null ? null : count(value.weekday);
  const dayOfMonth = value.dayOfMonth === null ? null : count(value.dayOfMonth);
  if ((value.everyDays !== null && everyDays === null) || (weekday !== null && weekday > 6) || (value.weekday !== null && weekday === null) || (dayOfMonth !== null && (dayOfMonth < 1 || dayOfMonth > 31)) || (value.dayOfMonth !== null && dayOfMonth === null)) return null;
  return { kind, everyDays, weekday, dayOfMonth };
}
function itemFrom(value: unknown): WorkItem | null {
  if (!isObj(value) || !isObj(value.delegate)) return null;
  const name = textOrNull(value.name, WORK_MAP_TEXT_MAX.name), cadence = cadenceFrom(value.cadence), total = count(value.total);
  const template = value.template === null ? null : textOrNull(value.template, WORK_MAP_TEXT_MAX.template);
  const level = pick(value.delegate.level, DELEGATE_LEVELS), why = textOrNull(value.delegate.why, WORK_MAP_TEXT_MAX.why);
  const counterpart = pick(value.counterpart, COUNTERPARTS), namedBy = pick(value.namedBy, ["ai", "code"] as const);
  if (typeof value.id !== "string" || !/^w[0-9a-z]{1,12}$/.test(value.id) || !name || !cadence || total === null || !level || why === null || !counterpart || !namedBy) return null;
  if (value.template !== null && template === null) return null;
  if (typeof value.lastOn !== "string" || !DAY.test(value.lastOn) || (value.nextOn !== null && (typeof value.nextOn !== "string" || !DAY.test(value.nextOn)))) return null;
  if (!Array.isArray(value.evidence) || !Array.isArray(value.people)) return null;
  const evidence = value.evidence.map((row) => (isObj(row) && pick(row.kind, EVIDENCE_KINDS) && count(row.count) !== null ? { kind: pick(row.kind, EVIDENCE_KINDS)!, count: count(row.count)! } : null));
  const people = value.people.map((row) => (isObj(row) && pick(row.kind, PEOPLE_KINDS) && count(row.count) !== null ? { kind: pick(row.kind, PEOPLE_KINDS)!, count: count(row.count)! } : null));
  if (evidence.some((row) => !row) || people.some((row) => !row) || evidence.length > EVIDENCE_KINDS.length || people.length > PEOPLE_KINDS.length) return null;
  return {
    id: value.id, name, namedBy, cadence, evidence: evidence as WorkItem["evidence"], total, lastOn: value.lastOn, nextOn: value.nextOn as string | null,
    template, people: people as WorkItem["people"], counterpart, delegate: { level, why },
  };
}
function signalFrom(value: unknown): WorkSignal | null {
  if (!isObj(value)) return null;
  const kind = pick(value.kind, SIGNAL_KINDS), cadence = cadenceFrom(value.cadence), n = count(value.count);
  if (!kind || !cadence || n === null || typeof value.service !== "string" || value.service.length > WORK_MAP_TEXT_MAX.service || !SERVICE.test(value.service)) return null;
  if (typeof value.lastOn !== "string" || !DAY.test(value.lastOn) || (value.nextOn !== null && (typeof value.nextOn !== "string" || !DAY.test(value.nextOn)))) return null;
  return { kind, service: value.service, count: n, cadence, lastOn: value.lastOn, nextOn: value.nextOn as string | null };
}
function gapFrom(value: unknown): GapHint | null {
  if (!isObj(value)) return null;
  const kind = pick(value.kind, GAP_KINDS);
  const n = value.count === null ? null : count(value.count);
  const service = value.service === null ? null : typeof value.service === "string" && value.service.length <= WORK_MAP_TEXT_MAX.service && SERVICE.test(value.service) ? value.service : undefined;
  if (!kind || (value.count !== null && n === null) || service === undefined) return null;
  return { kind, count: n, service };
}

/** 아는 칸만으로 다시 짓는다 — 하나라도 모양이 어긋나면 null(고쳐 쓰지 않는다) */
export function normalizeWorkMap(value: unknown): WorkMap | null {
  if (!isObj(value) || value.version !== 1 || !isObj(value.coverage) || !isObj(value.ai)) return null;
  if (typeof value.scannedAt !== "string" || !ISO.test(value.scannedAt) || count(value.windowDays) === null) return null;
  const source = pick(value.source, ["google", "fixture"] as const);
  const cov = value.coverage, ai = value.ai;
  const coverage = { files: count(cov.files), mailSent: count(cov.mailSent), mailHuman: count(cov.mailHuman), mailAuto: count(cov.mailAuto) };
  if (!source || Object.values(coverage).some((n) => n === null) || typeof cov.truncated !== "boolean") return null;
  let categories: WorkMap["coverage"]["categories"] = null;
  if (cov.categories !== null) {
    if (!isObj(cov.categories)) return null;
    const c = { promotions: count(cov.categories.promotions), social: count(cov.categories.social), updates: count(cov.categories.updates), forums: count(cov.categories.forums) };
    if (Object.values(c).some((n) => n === null)) return null;
    categories = c as NonNullable<WorkMap["coverage"]["categories"]>;
  }
  const aiOut = { calls: count(ai.calls), cap: count(ai.cap), failed: count(ai.failed), dropped: count(ai.dropped) };
  if (Object.values(aiOut).some((n) => n === null)) return null;
  if (!Array.isArray(value.items) || !Array.isArray(value.signals) || !Array.isArray(value.gaps) || value.items.length > 40 || value.signals.length > 20 || value.gaps.length > 20) return null;
  const items = value.items.map(itemFrom), signals = value.signals.map(signalFrom), gaps = value.gaps.map(gapFrom);
  if (items.some((row) => !row) || signals.some((row) => !row) || gaps.some((row) => !row)) return null;
  return {
    version: 1, scannedAt: value.scannedAt, windowDays: value.windowDays as number, source,
    coverage: { ...(coverage as { files: number; mailSent: number; mailHuman: number; mailAuto: number }), categories, truncated: cov.truncated },
    items: items as WorkItem[], signals: signals as WorkSignal[], gaps: gaps as GapHint[], ai: aiOut as WorkMap["ai"],
  };
}

/** 지도 안의 글(날짜 칸 · 서비스 도메인 말고) */
function freeTexts(map: WorkMap): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  for (const item of map.items) {
    out.push({ where: `${item.id}.name`, text: item.name }, { where: `${item.id}.why`, text: item.delegate.why });
    if (item.template) out.push({ where: `${item.id}.template`, text: item.template });
  }
  return out;
}
const hit = (pattern: RegExp, text: string) => { pattern.lastIndex = 0; const found = pattern.test(text); pattern.lastIndex = 0; return found; };

/** 마지막 문 — 어긋난 곳 목록(비어 있어야 저장 · 응답한다) */
export function workMapViolations(map: unknown, ctx?: ScrubContext): string[] {
  const shaped = normalizeWorkMap(map);
  if (!shaped) return ["shape"];
  const problems: string[] = [];
  // 다시 지은 것과 받은 것이 같아야 한다(모르는 칸이 붙어 있지 않다)
  if (JSON.stringify(shaped) !== JSON.stringify(map)) problems.push("unknown-fields");
  const whole = JSON.stringify(shaped);
  if (hit(EMAIL, whole)) problems.push("email");
  if (hit(URL_LIKE, whole)) problems.push("url");
  if (hit(LONG_DIGITS, whole)) problems.push("long-digits");
  for (const { where, text } of freeTexts(shaped)) {
    if (hit(PHONE, text)) problems.push(`${where}:phone`);
    if (hit(ID_LIKE, text)) problems.push(`${where}:id-number`);
    if (hit(NUMBER_RUN, text)) problems.push(`${where}:number`);
    if (dropTitledNames(text) !== text) problems.push(`${where}:titled-name`);
    if (ctx) {
      const echo = echoOf(ctx);
      if (echo.names.some((name) => text.includes(name))) problems.push(`${where}:name`);
      if (echoes(text, echo)) problems.push(`${where}:raw-text`);
      if (hasFileName(text, echo)) problems.push(`${where}:file-name`);
    }
  }
  return problems;
}
