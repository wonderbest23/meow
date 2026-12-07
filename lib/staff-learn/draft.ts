import { buttonKind, irreversibleButton, pressTier } from "../agent/run/guard";
import type { ScreenElement } from "../agent/run/types";
import { ACTION_KINDS, type ActionKind } from "../prefs/autonomy";
import { LEARN_LIMITS, STOP_ALWAYS } from "./config";
import { LEARN_PICKED, LEARN_VALUE_PASTED, LEARN_VALUE_PERSON, learnSecretField, learnTextClean, maskLearnText, type LearnEvent, type LearnTarget } from "./record";

/*
 * 기록 → 업무 절차 초안 — 코드만(AI 0번). 기존 표 playbooks 의 body 칸(lib/schedule/store.ts PlaybookBody — trigger · steps · connections · checks · stops · task · planId · route)에
 * 걸음마다 '쓰는 곳 · 화면 단서 · 값 출처 · 누가'를 더한 모양으로 넣는다(설계 13 의 4-2).
 *   걸음     첫 걸음은 늘 시작 화면 열기. 그다음 기록 한 줄 = 걸음 하나(같은 칸을 이어 고친 것은 마지막 값 하나 · Tab 은 걸음이 아니다)
 *   행동 종류 단추는 되돌리기 어려운 상태 변경 표(guard.ts irreversibleButton · buttonKind) 그대로. 누가 하나도 같은 표(guard.ts pressTier) — hand 줄(결제 · 송금 · 탈퇴 · 서명 · 발행) ·
 *            로그인 · 이름 모를 신청서 단추 · 정부 사이트의 단추는 '사람이 해요', press 줄(최종 제출 · 신청 · 담기 · 보내기 …)은 AI 걸음 — 실행할 때 엔진이 승인 카드로 먼저 묻는다(사장님 결정 D4)
 *   값 출처   sample(보여 줄 때 넣은 값 — 가린 뒤) · person(비밀 칸 — 사람이 직접) · ask(붙여 넣은 값 — 어디서 가져올지 정해야 함) · none
 *   멈출 조건 '처음 보는 화면 · 값이면 멈춤'은 늘 들어간다
 * 저장 전 마지막 문 playbookViolations — 필수 칸 · 종류 표 · 글자 상한 · 가릴 것이 남은 글 · 좌표 · 그림 칸이 하나라도 있으면 저장하지 않는다(AI 가 아니라 코드가 본다)
 */
export const LEARN_INPUTS = ["none", "sample", "person", "ask"] as const;
export type LearnInput = (typeof LEARN_INPUTS)[number];
export type LearnStep = { line: string; kind: ActionKind; where: string; clue: string; input: LearnInput; sample?: string; by: "ai" | "person" };
export type LearnBody = {
  trigger: { kind: "request" };
  steps: LearnStep[];
  connections: string[];
  /** 쓰는 사이트(호스트만) */
  sites: string[];
  checks: string[];
  stops: string[];
  /** 실행할 때 할 일 한 덩어리(3단계 실행이 손님 말 자리로 쓴다) */
  task: string;
  planId: null;
  route: null;
};
export type LearnDraft = { name: string; body: LearnBody; cut: boolean };

/** 어느 사이트에서든 늘 사람 몫인 행동 — 결제 · 송금 · 로그인(표의 hand 줄 · 작업 서버의 손님 몫과 같다) */
const PERSON_KINDS = new Set<ActionKind>(["pay", "transfer", "auth"]);
const BODY_KEYS = ["trigger", "steps", "connections", "sites", "checks", "stops", "task", "planId", "route"].sort().join(",");
const STEP_KEYS = new Set(["line", "kind", "where", "clue", "input", "sample", "by"]);
/** 기록 · 초안 어디에도 있으면 안 되는 칸 이름(좌표 · 크기 · 화면 그림) */
const FORBIDDEN_KEYS = /^(x|y|w|h|rect|left|top|width|height|coords?|point|screenshot|image|frame|png|jpe?g)$/i;
const SITE = /^[a-z0-9.-]{1,100}(:\d{1,5})?$/;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const quote = (text: string) => `'${text}'`;
const siteOf = (page: string) => page.split("/")[0] ?? "";

/** 기록의 대상 → 표 검사가 읽는 요소 모양(이름 · 종류만 — 좌표는 없다) */
function asElement(target: LearnTarget): ScreenElement {
  return { label: target.label, kind: target.kind, ...(target.type ? { inputType: target.type } : {}), ...(target.name ? { name: target.name } : {}), ...(target.submit ? { submit: true } : {}), ...(target.secretForm ? { formSensitive: true } : {}), rect: { x: 0, y: 0, w: 0, h: 0 } };
}
/**
 * 단추 · 링크를 누른 걸음을 누가 하나 — 표(guard.ts pressTier)가 정한다. 되돌리기 어렵지 않으면 AI, press 면 AI(엔진이 승인 카드로 먼저 묻는다), hand 면 사람.
 * page 는 기록의 화면 주소(호스트 + 경로) — 정부 사이트(site-policy)는 모든 단추가 사람 몫이다
 */
export function tapBy(target: LearnTarget, page: string): "ai" | "person" {
  const el = asElement(target);
  const reason = irreversibleButton(el);
  return !reason || pressTier(el, reason, `https://${page}`) === "press" ? "ai" : "person";
}
/** 단추 · 링크를 누른 걸음의 행동 종류 — 되돌리기 어려운 표에 걸리면 그 종류, 아니면 찾아보기 */
export function tapKind(target: LearnTarget): ActionKind {
  const el = asElement(target);
  const reason = irreversibleButton(el);
  return reason ? buttonKind(el, reason) : "look";
}

function stepFor(event: LearnEvent): LearnStep | null {
  const where = event.page, target = event.target;
  const clue = target?.label ?? "";
  const name = clue ? quote(clue) : "이름 없는 곳";
  switch (event.act) {
    case "tap": {
      if (!target || !clue) return { line: "이름을 읽지 못한 곳 누르기", kind: "look", where, clue: "", input: "none", by: "person" };
      const kind = tapKind(target);
      return { line: `${name} 누르기`, kind, where, clue, input: "none", by: PERSON_KINDS.has(kind) ? "person" : tapBy(target, where) };
    }
    case "pick": return { line: `${name} ${event.value === LEARN_PICKED ? "고르기" : "고르지 않기"}`, kind: "fill", where, clue, input: "none", by: target ? "ai" : "person" };
    case "key": return event.key === "Tab" ? null : { line: `${clue ? `${name}에서 ` : ""}${event.key === "Enter" ? "Enter" : "Esc"} 누르기`, kind: "look", where, clue, input: "none", by: "ai" };
    case "fill": {
      const secret = event.value === LEARN_VALUE_PERSON || (target ? learnSecretField(target) : false);
      if (secret) return { line: `${name} 칸은 사람이 직접 넣기`, kind: target?.type === "password" ? "auth" : "fill", where, clue, input: "person", by: "person" };
      if (event.value === LEARN_VALUE_PASTED) return { line: `${name} 칸에 붙여 넣은 값 넣기(어디서 가져올지 정하기)`, kind: "fill", where, clue, input: "ask", by: "person" };
      const sample = event.value ?? "";
      const line = target?.kind === "select" ? `${name}에서 ${quote(sample)} 고르기` : sample ? `${name} 칸에 ${quote(sample)} 넣기` : `${name} 칸 비우기`;
      return { line, kind: "fill", where, clue, input: "sample", sample, by: target ? "ai" : "person" };
    }
    default: return null;
  }
}

/**
 * 기록 → 초안. 걸음이 하나도 없으면 null(보여 준 것이 없다). 걸음이 상한을 넘으면 앞부분만 담고 cut=true
 * name 은 사장님이 적은 업무 이름(가린 뒤), start 는 시작 화면 주소(learnPage 모양)
 */
export function draftFromRecording(events: readonly LearnEvent[], input: { name: string; start: string }): LearnDraft | null {
  const name = clip(maskLearnText(input.name), LEARN_LIMITS.name);
  if (!name) return null;
  const steps: LearnStep[] = [];
  for (const event of events) {
    const step = stepFor(event);
    if (!step) continue;
    // 같은 칸을 이어 고쳤으면 마지막 값 하나
    const last = steps[steps.length - 1];
    if (last && step.input !== "none" && last.input !== "none" && last.where === step.where && last.clue === step.clue && last.clue) steps.pop();
    steps.push({ ...step, line: clip(step.line, LEARN_LIMITS.line) });
  }
  if (!steps.length) return null;
  const cut = steps.length > LEARN_LIMITS.steps;
  const kept = steps.slice(0, LEARN_LIMITS.steps);
  const start = input.start || kept[0].where;
  const all: LearnStep[] = [{ line: `${quote(start)} 열기`, kind: "look", where: start, clue: "", input: "none", by: "ai" }, ...kept];
  const sites = [...new Set(all.map((step) => siteOf(step.where)).filter((site) => SITE.test(site)))];
  const lastPage = all[all.length - 1].where;
  const task = clip([`${quote(name)} — 보여 준 걸음대로 해 주세요. 처음 보는 화면이나 값이 나오면 멈추고 물어봐 주세요.`, ...all.map((step, i) => `${i + 1}) ${step.line}${step.by === "person" ? " — 사람이 해요" : ""}`)].join("\n"), 4000);
  return {
    name,
    cut,
    body: { trigger: { kind: "request" }, steps: all, connections: [], sites, checks: lastPage ? [`끝 화면이 ${quote(lastPage)}인지`] : [], stops: [STOP_ALWAYS], task, planId: null, route: null },
  };
}

/** 저장된 누르기 걸음이 표에서 사람 몫인가 — 되돌리기 어려운 행동 종류(찾아보기 · 채우기가 아닌 것)일 때 단추로도 링크로도 본다 */
function savedTapPerson(step: Record<string, unknown>): boolean {
  if (step.kind === "look" || step.kind === "fill" || typeof step.clue !== "string" || typeof step.where !== "string") return false;
  return (["button", "link"] as const).some((kind) => tapBy({ kind, label: step.clue as string, ...(kind === "button" ? { submit: true } : {}) }, step.where as string) === "person");
}

/** 저장 전 마지막 문 — 어긴 것을 글로(빈 목록이면 통과). 사람 탭 화면 · 저장소가 이것을 지나야 한다 */
export function playbookViolations(name: unknown, body: unknown): string[] {
  const out: string[] = [];
  const text = (value: unknown, max: number, where: string, allowEmpty = false) => {
    if (typeof value !== "string") { out.push(`${where}: 글이 아님`); return; }
    if (!allowEmpty && !value) out.push(`${where}: 비어 있음`);
    if (value.length > max) out.push(`${where}: ${max}자 넘음`);
    if (!learnTextClean(value)) out.push(`${where}: 가릴 것이 남음`);
  };
  text(name, LEARN_LIMITS.name, "이름");
  const deep = (value: unknown, path: string) => {
    if (Array.isArray(value)) value.forEach((item, i) => deep(item, `${path}[${i}]`));
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) { if (FORBIDDEN_KEYS.test(key)) out.push(`${path}.${key}: 좌표 · 그림 칸`); deep(inner, `${path}.${key}`); }
  };
  deep(body, "body");
  if (!body || typeof body !== "object" || Array.isArray(body)) return [...out, "body: 모양이 아님"];
  const b = body as Record<string, unknown>;
  if (Object.keys(b).sort().join(",") !== BODY_KEYS) out.push("body: 칸이 다름");
  if (!b.trigger || typeof b.trigger !== "object" || (b.trigger as { kind?: unknown }).kind !== "request") out.push("trigger: 요청할 때가 아님");
  if (!Array.isArray(b.steps) || b.steps.length < 2 || b.steps.length > LEARN_LIMITS.steps + 1) out.push("steps: 개수");
  for (const [i, raw] of (Array.isArray(b.steps) ? b.steps : []).entries()) {
    const step = raw as Record<string, unknown>;
    if (!step || typeof step !== "object") { out.push(`steps[${i}]: 모양`); continue; }
    for (const key of Object.keys(step)) if (!STEP_KEYS.has(key)) out.push(`steps[${i}].${key}: 모르는 칸`);
    text(step.line, LEARN_LIMITS.line, `steps[${i}].line`);
    text(step.where, LEARN_LIMITS.page, `steps[${i}].where`);
    text(step.clue, LEARN_LIMITS.label, `steps[${i}].clue`, true);
    if (typeof step.kind !== "string" || !Object.hasOwn(ACTION_KINDS, step.kind)) out.push(`steps[${i}].kind: 표에 없음`);
    if (!(LEARN_INPUTS as readonly unknown[]).includes(step.input)) out.push(`steps[${i}].input: 표에 없음`);
    if (step.by !== "ai" && step.by !== "person") out.push(`steps[${i}].by: 표에 없음`);
    if (step.input === "sample") text(step.sample, LEARN_LIMITS.value, `steps[${i}].sample`, true);
    else if (step.sample !== undefined) out.push(`steps[${i}].sample: 보여 준 값이 아닌데 있음`);
    if (typeof step.sample === "string" && (step.sample === LEARN_VALUE_PERSON || step.sample === LEARN_VALUE_PASTED)) out.push(`steps[${i}].sample: 표시 글`);
    // 사람 몫 — 비밀 칸 · 붙여 넣은 값 · 결제 · 송금 · 로그인, 그리고 표(pressTier)가 hand 로 정한 단추(탈퇴 · 서명 · 발행 · 이름 모를 신청서 단추 · 정부 사이트)는 늘 사람이.
    // 저장된 걸음에는 단추 · 링크 구분이 없으니 둘 다로 보고 하나라도 사람 몫이면 사람
    if ((step.input === "person" || step.input === "ask" || PERSON_KINDS.has(step.kind as ActionKind) || savedTapPerson(step)) && step.by !== "person") out.push(`steps[${i}]: 사람이 할 걸음인데 ai`);
  }
  for (const key of ["connections", "checks", "stops", "sites"] as const) if (!Array.isArray(b[key]) || (b[key] as unknown[]).length > 20) out.push(`${key}: 목록이 아님`);
  for (const [i, line] of (Array.isArray(b.checks) ? b.checks : []).entries()) text(line, LEARN_LIMITS.line, `checks[${i}]`);
  for (const [i, line] of (Array.isArray(b.stops) ? b.stops : []).entries()) text(line, LEARN_LIMITS.line, `stops[${i}]`);
  for (const [i, site] of (Array.isArray(b.sites) ? b.sites : []).entries()) if (typeof site !== "string" || !SITE.test(site)) out.push(`sites[${i}]: 사이트 모양 아님`);
  if (!Array.isArray(b.stops) || !b.stops.includes(STOP_ALWAYS)) out.push(`stops: '${STOP_ALWAYS}' 없음`);
  if (typeof b.task !== "string" || !b.task || b.task.length > 4000) out.push("task: 모양");
  else for (const [i, line] of b.task.split("\n").entries()) text(line, LEARN_LIMITS.line + 40, `task[${i}]`);
  if (b.planId !== null || b.route !== null) out.push("planId · route: 비어 있어야 함");
  if (JSON.stringify(body).length > LEARN_LIMITS.bodyBytes / 2) out.push("body: 너무 큼");
  return out;
}
