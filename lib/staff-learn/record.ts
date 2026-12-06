import { elementAt, SECRET_WORDS, sensitiveField } from "../agent/run/guard";
import type { HumanInput, ScreenElement, ScreenRead } from "../agent/run/types";
import { maskForAi } from "../staff-map/scrub";
import { maskPii } from "../talk/pii";
import { LEARN_LIMITS } from "./config";

/*
 * 보여 주며 가르치기의 기록기 — 작업 서버(scripts/agent-runner/remote/core.ts)가 넘겨받기 입력을 브라우저에 넣기 직전에 부른다. 순수 모듈(브라우저 · 네트워크 없음).
 *   한 줄 = { 시각, 화면(사이트 + 경로, 쿼리 · 조각 뺌), 동작(누름 · 칸 채움 · 고름 · 키), 대상 { 종류 · 보이는 이름 · name · input type } , 값? }
 *   대상은 그 순간 화면에서 읽은 요소(ScreenElement)에서 이름만 옮긴다 — 좌표 · 크기 · 화면 그림은 남기지 않는다(설계 13 E10 — 화면이 조금 바뀌어도 이름으로 찾게)
 *   값       입력 내용(text · paste 의 글)은 보지도 적지도 않는다. 칸을 떠날 때 화면이 읽어 준 그 칸의 값만 가려서 적는다:
 *            비밀번호 · 인증번호 · 카드 · 계좌 · 전화 칸이면 '[직접 입력]'(드라이버도 이 칸의 값은 읽지 않는다) · 붙여 넣은 칸이면 '[붙여넣음]' ·
 *            그 밖은 메일 · 전화 · 주소 · 긴 번호 · 주민번호 · 카드 · 비밀번호 모양을 가린 뒤(maskLearnText)
 *   모든 글(이름 · 화면 주소 · 값)은 가린 뒤 글자 상한으로 자른다 — 오늘창업 서버가 받을 때 같은 규칙으로 다시 본다(cleanLearnEvents)
 * 규칙 시험: scripts/staff-learn.test.ts
 */
export const LEARN_VALUE_PERSON = "[직접 입력]";
export const LEARN_VALUE_PASTED = "[붙여넣음]";
export const LEARN_PICKED = "고름";
export const LEARN_UNPICKED = "고르지 않음";
export const LEARN_ACTS = ["tap", "fill", "pick", "key"] as const;
export type LearnAct = (typeof LEARN_ACTS)[number];
/** 걸음으로 적는 키 — 그 밖의 키(지우기 · 방향키 · 전체 선택)는 칸을 고치는 중이라 값으로만 남는다 */
export const LEARN_KEYS = ["Enter", "Tab"] as const;
export type LearnKey = (typeof LEARN_KEYS)[number];
export const LEARN_TARGET_KINDS: readonly ScreenElement["kind"][] = ["button", "link", "input", "select", "textarea", "other"];

export type LearnTarget = {
  kind: ScreenElement["kind"];
  /** 보이는 이름(가린 뒤) */
  label: string;
  name?: string;
  type?: string;
  /** 신청서를 보내는 단추 · 비밀 칸이 든 신청서의 단추 — 되돌리기 어려운 걸음을 나누는 데만(lib/agent/run/guard.ts irreversibleButton) */
  submit?: true;
  secretForm?: true;
};
export type LearnEvent = { at: number; page: string; act: LearnAct; target: LearnTarget | null; value?: string; key?: LearnKey };
export type LearnSnapshot = { url: string; screen: ScreenRead };
export type LearnRecording = { events: LearnEvent[]; truncated: boolean };

const CONTROL = /[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;
const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text);
/** 가리기 — 메일 · 주소 · 전화 · 붙임표 번호 · 7자리 넘는 번호(lib/staff-map/scrub.ts maskForAi) + 주민번호 · 카드 · 비밀번호(lib/talk/pii.ts maskPii) */
const DATE = /(?<!\d)(?:19|20)\d{2}\s*[-./년]\s*(?:0?[1-9]|1[0-2])\s*[-./월]\s*(?:0?[1-9]|[12]\d|3[01])(?:\s*일)?(?!\d)/g;
export function maskLearnText(text: string): string {
  return maskPii(maskForAi(text.replace(CONTROL, " ").replace(/\s+/g, " ").trim().replace(DATE, "[날짜]"))).replace(/\s+/g, " ").trim();
}
/** 가린 뒤에도 그대로인 글인가(한 번 더 가려도 바뀌지 않는다 = 가릴 것이 남아 있지 않다) */
export const learnTextClean = (text: string) => maskLearnText(text) === text;
const cleanText = (text: string | undefined, max: number) => clip(maskLearnText(text ?? ""), max);

/** 화면 주소 → '사이트/경로'(https · http 만 · 쿼리 · 조각 · www. 뺌 · 경로의 번호 · 메일은 가림). 못 읽으면 빈 글 */
export function learnPage(url: string): string {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return ""; }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
  let path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
  try { path = decodeURIComponent(path); } catch { /* 그대로 */ }
  return cleanText(`${parsed.host.replace(/^www\./, "").toLowerCase()}${path}`, LEARN_LIMITS.page);
}

const NAME = /^[A-Za-z0-9_.:\-[\]]{1,40}$/;
const TYPE = /^[a-z-]{1,20}$/;
/** 화면 요소 → 기록의 대상(이름만) */
export function learnTarget(el: ScreenElement): LearnTarget {
  const name = el.name && NAME.test(el.name) && learnTextClean(el.name) ? el.name : undefined;
  const type = el.inputType && TYPE.test(el.inputType) ? el.inputType : undefined;
  return { kind: LEARN_TARGET_KINDS.includes(el.kind) ? el.kind : "other", label: cleanText(el.label, LEARN_LIMITS.label), ...(name ? { name } : {}), ...(type ? { type } : {}), ...(el.submit ? { submit: true as const } : {}), ...(el.formSensitive ? { secretForm: true as const } : {}) };
}

/** 전화 · 연락처 칸 — 비밀 칸 규칙(guard.ts sensitiveField)에 더해 값을 적지 않는다(설계 13 의 4-3) */
const PHONE_WORDS = /전화|휴대\s*폰|핸드폰|연락처|phone|mobile|\btel\b/i;
/** 값을 적지 않는 칸 — 비밀번호 · 인증번호 · 카드 · 계좌 · 주민번호(guard.ts) · 전화 */
export function learnSecretField(el: ScreenElement | LearnTarget): boolean {
  const asElement = "rect" in el ? el : { label: el.label, kind: el.kind, inputType: el.type, name: el.name, rect: { x: 0, y: 0, w: 0, h: 0 } } as ScreenElement;
  const words = `${asElement.label} ${asElement.name ?? ""} ${asElement.autocomplete ?? ""}`;
  return sensitiveField(asElement) !== null || SECRET_WORDS.test(words) || asElement.inputType === "tel" || /^tel/.test(asElement.autocomplete ?? "") || PHONE_WORDS.test(words);
}

const FIELD_KINDS = new Set<ScreenElement["kind"]>(["input", "textarea", "select"]);
const CHOICE = /^(checkbox|radio)$/i;
const isField = (el: ScreenElement) => FIELD_KINDS.has(el.kind) && !el.submit && !/^(submit|button|reset|image)$/i.test(el.inputType ?? "");
const isChoice = (el: ScreenElement) => el.kind === "input" && CHOICE.test(el.inputType ?? "");
const keyOf = (el: { kind: string; label: string; name?: string; inputType?: string; type?: string }) => `${el.kind}|${el.name ?? ""}|${el.label}|${"inputType" in el ? el.inputType ?? "" : el.type ?? ""}`;
const focusedOf = (snap: LearnSnapshot | null) => (snap && snap.screen.focused !== null ? snap.screen.elements[snap.screen.focused] ?? null : null);

type Pending = { key: string; target: LearnTarget; page: string; at: number; secret: boolean; pasted: boolean; typed: boolean; select: boolean; before: string };

/**
 * 한 번 보여 주기의 기록 — note 는 입력이 브라우저에 들어가기 '전'에 부른다(누른 자리의 요소 · 지금 입력 칸을 그 순간 화면에서 찾는다).
 * read 는 필요할 때만 부른다(누름 · 걸음 키 · 칸의 첫 글자) — 글자마다 화면을 읽지 않는다
 */
export class LearnRecorder {
  private readonly events: LearnEvent[] = [];
  private pending: Pending | null = null;
  private cut = false;
  constructor(private readonly now: () => number = Date.now) {}

  get size() { return this.events.length; }

  async note(input: HumanInput, read: () => Promise<LearnSnapshot | null>): Promise<void> {
    switch (input.type) {
      case "tap": case "down": {
        const snap = await read();
        this.close(snap);
        const el = snap ? elementAt(snap.screen.elements, input.x, input.y) : null;
        const page = snap ? learnPage(snap.url) : "";
        if (el && isChoice(el)) { this.push({ act: "pick", page, target: learnTarget(el), value: el.checked ? LEARN_UNPICKED : LEARN_PICKED }); return; }
        if (el && isField(el)) { this.open(el, page); return; }
        // 같은 것을 곧바로 다시 누름(두 번 누름 · 누름 = down 뒤 tap)은 한 줄
        const target = el ? learnTarget(el) : null, last = this.events[this.events.length - 1];
        if (last && last.act === "tap" && last.page === page && JSON.stringify(last.target) === JSON.stringify(target) && this.now() - last.at < 1500) return;
        this.push({ act: "tap", page, target });
        return;
      }
      case "key": {
        if (!input.mods?.length && (LEARN_KEYS as readonly string[]).includes(input.key)) {
          const snap = await read();
          this.close(snap);
          const el = focusedOf(snap);
          if (input.key !== "Tab") this.push({ act: "key", key: input.key as LearnKey, page: snap ? learnPage(snap.url) : "", target: el ? learnTarget(el) : null });
          return;
        }
        // 지우기 · 방향키 · 전체 선택 — 칸을 고치는 중(값은 칸을 떠날 때 읽는다)
        await this.typing(read, false);
        return;
      }
      case "text": await this.typing(read, false); return;
      case "paste": await this.typing(read, true); return;
      default: return; // move · up · context · scroll — 걸음이 아니다
    }
  }

  /** 끝 — 열린 칸을 마지막 화면으로 닫고 기록을 돌려준다 */
  finish(snap: LearnSnapshot | null): LearnRecording {
    this.close(snap);
    return { events: this.events.map((event) => ({ ...event, ...(event.target ? { target: { ...event.target } } : {}) })), truncated: this.cut };
  }

  private async typing(read: () => Promise<LearnSnapshot | null>, pasted: boolean) {
    if (!this.pending) {
      const snap = await read();
      const el = focusedOf(snap);
      if (!el || !isField(el) || isChoice(el)) return;
      this.open(el, snap ? learnPage(snap.url) : "");
    }
    const pending = this.pending!;
    pending.typed = true;
    if (pasted) pending.pasted = true;
  }

  private open(el: ScreenElement, page: string) {
    const target = learnTarget(el);
    const secret = learnSecretField(el);
    this.pending = { key: keyOf(el), target, page, at: this.now(), secret, pasted: false, typed: false, select: el.kind === "select", before: secret ? "" : el.value ?? "" };
  }

  /** 열린 칸을 닫는다 — 값은 지금 화면이 읽어 준 그 칸의 값(비밀 · 붙여넣음이면 표시만). 고르는 칸은 값이 바뀌었을 때, 글 칸은 무엇을 쳤을 때만 한 줄 */
  private close(snap: LearnSnapshot | null) {
    const pending = this.pending;
    this.pending = null;
    if (!pending) return;
    const now = snap?.screen.elements.find((el) => keyOf(el) === pending.key) ?? null;
    const raw = now?.value ?? "";
    if (pending.select ? raw === pending.before || !raw : !pending.typed) return;
    const value = pending.secret ? LEARN_VALUE_PERSON : pending.pasted ? LEARN_VALUE_PASTED : cleanText(raw, LEARN_LIMITS.value);
    this.push({ act: "fill", page: pending.page, target: pending.target, value }, pending.at);
  }

  private push(event: Omit<LearnEvent, "at">, at = this.now()) {
    if (this.events.length >= LEARN_LIMITS.events) { this.cut = true; return; }
    this.events.push({ at, ...event });
  }
}

/* ── 오늘창업 서버가 받을 때 — 같은 규칙으로 다시 짓는다(모르는 칸 · 상한 넘음 · 가릴 것이 남은 글은 버린다) ── */
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const fits = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max && learnTextClean(value);

function cleanTarget(raw: unknown): LearnTarget | null | undefined {
  if (raw === null) return null;
  if (!isObject(raw)) return undefined;
  if (!LEARN_TARGET_KINDS.includes(raw.kind as ScreenElement["kind"]) || !fits(raw.label, LEARN_LIMITS.label)) return undefined;
  if (raw.name !== undefined && !(typeof raw.name === "string" && NAME.test(raw.name) && learnTextClean(raw.name))) return undefined;
  if (raw.type !== undefined && !(typeof raw.type === "string" && TYPE.test(raw.type))) return undefined;
  return { kind: raw.kind as ScreenElement["kind"], label: raw.label, ...(raw.name ? { name: raw.name as string } : {}), ...(raw.type ? { type: raw.type as string } : {}), ...(raw.submit === true ? { submit: true as const } : {}), ...(raw.secretForm === true ? { secretForm: true as const } : {}) };
}

/** 받은 기록을 다시 짓는다 — 줄 하나라도 규칙을 어기면 그 줄을 버리고 dropped 를 센다 */
export function cleanLearnEvents(raw: unknown): { events: LearnEvent[]; dropped: number } {
  const list = Array.isArray(raw) ? raw.slice(0, LEARN_LIMITS.events) : [];
  const events: LearnEvent[] = [];
  let dropped = Array.isArray(raw) ? Math.max(0, raw.length - LEARN_LIMITS.events) : 0;
  for (const item of list) {
    const target = isObject(item) ? cleanTarget(item.target) : undefined;
    const ok = isObject(item) && typeof item.at === "number" && Number.isFinite(item.at) && fits(item.page, LEARN_LIMITS.page) && (LEARN_ACTS as readonly unknown[]).includes(item.act) && target !== undefined;
    if (!ok) { dropped++; continue; }
    const act = item.act as LearnAct;
    if (act === "key" ? !(LEARN_KEYS as readonly unknown[]).includes(item.key) : item.key !== undefined) { dropped++; continue; }
    if (act === "fill" || act === "pick" ? !fits(item.value, LEARN_LIMITS.value) : item.value !== undefined) { dropped++; continue; }
    // 비밀 칸의 값은 표시뿐이어야 한다
    if (act === "fill" && target && learnSecretField(target) && item.value !== LEARN_VALUE_PERSON) { dropped++; continue; }
    if (act === "pick" && item.value !== LEARN_PICKED && item.value !== LEARN_UNPICKED) { dropped++; continue; }
    events.push({ at: item.at as number, page: item.page as string, act, target, ...(item.value !== undefined ? { value: item.value as string } : {}), ...(act === "key" ? { key: item.key as LearnKey } : {}) });
  }
  return { events, dropped };
}
