import { sensitiveField } from "../run/guard";
import type { ScreenElement, ScreenRead } from "../run/types";

/*
 * 기기 안 브라우저 — 서버 브라우저를 막는 사이트를 손님 휴대폰 안(우리 앱 안 브라우저 화면)에서 연다. 엔진(lib/agent/run/runner.ts) · 두뇌 · 안전 검사(guard)는
 * 서버 브라우저와 같다. 다른 것은 '어디서 열렸는가' 하나 — 드라이버(lib/agent/device/driver.ts)가 크롬 대신 휴대폰으로 같은 걸음을 보낸다.
 *
 * 약속(작업 서버 ↔ 손님 기기, 기존 넘겨받기 통로 wss://작업서버/runs/:id/live — 붙을 때 주소에 device=1):
 *   작업 서버 → 기기  { event: "device", data: { seq, op, args? } }
 *     op   open · goto{url} · where · read · click{x,y} · type{text} · key{key} · scroll{dy} · select{x,y,option} · shot · turn{who} · close
 *          (BrowserDriver 의 걸음 그대로 — 새 행동 종류가 없다. turn 은 지금 누구 차례인지: agent 면 손님이 화면을 만지는 순간 기기가 멈추고 알린다)
 *   기기 → 작업 서버  { type: "device", seq, ok: true, result? } · { type: "device", seq, ok: false, error } — error: paused(손님이 만져서 멈춤) · refused(비밀 칸 · 막힌 주소) · failed
 *                    { type: "device", event: "touched" } — 에이전트 차례에 손님이 화면을 만졌다(엔진이 곧바로 멈추고 손님 차례로)
 *   읽은 화면(read)은 서버 브라우저와 같은 화면 읽기 스크립트(lib/agent/run/read-script.ts)의 결과 + 주소 · 제목. 비밀 칸의 값은 기기에서 지우고, 받는 쪽에서 한 번 더 지운다.
 * 화면 요약 · 그림은 저장하지 않는다(엔진의 걸음 기록에는 '무엇을 했다' 한 줄만 — 입력값 · 비밀 칸 값 없음).
 * 이 파일은 작업 서버 이미지에도 들어간다(ops/agent-runner — lib/agent 통째) — lib/agent 밖을 가져오지 않는다.
 */

/** 스위치 — 켜져 있고(1) 운영자 계정일 때만 이 길이 보인다. 기본 꺼짐 */
export const DEVICE_BROWSER_ENV = "DEVICE_BROWSER_ENABLED";
export function deviceBrowserEnabled(env?: Record<string, string | undefined>): boolean {
  const source = env ?? (typeof process !== "undefined" ? process.env : {});
  return source[DEVICE_BROWSER_ENV] === "1";
}

export const DEVICE_OPS = ["open", "goto", "where", "read", "click", "type", "key", "scroll", "select", "shot", "turn", "close"] as const;
export type DeviceOp = (typeof DEVICE_OPS)[number];
/** 화면을 바꾸는 걸음 — 손님이 만져서 멈춘 동안 기기가 하지 않는다 · 끊겼다 다시 붙어도 다시 보내지 않는다 */
export const DEVICE_MUTATING: ReadonlySet<DeviceOp> = new Set<DeviceOp>(["goto", "click", "type", "key", "scroll", "select"]);
export type DeviceTurn = "agent" | "human";
export type DeviceCommand = { seq: number; op: DeviceOp; args?: Record<string, unknown> };
export type DeviceReply = { seq: number; ok: true; result?: unknown } | { seq: number; ok: false; error: DeviceError };
export type DeviceError = "paused" | "refused" | "failed";
export const DEVICE_ERRORS: readonly DeviceError[] = ["paused", "refused", "failed"];
export type DeviceEvent = { event: "touched" };

export const DEVICE_LIMITS = {
  /** 걸음 하나를 기다리는 시간(주소 열기는 더 길게) */
  stepMs: 20_000, gotoMs: 35_000,
  /** 기기가 붙지 않았거나 끊겼을 때 다시 붙기를 기다리는 시간 — 넘으면 작업을 멈춘다 */
  connectMs: 60_000,
  text: 8_000, elements: 400, label: 80, value: 200, options: 40, url: 2_000, title: 200,
  /** 안전 검사만 보는 모든 글(두뇌에게 가지 않는다) · 머리말 수 */
  scan: 200_000, heads: 7,
  /** 화면 그림(두뇌용) base64 글자 수 상한 */
  shot: 1_500_000,
  /** 넣는 글 · 키 이름 길이 */
  typeText: 500, key: 20,
} as const;
/** 기기가 할 수 있는 키 — 서버 브라우저 넘겨받기와 같은 이름(lib/agent/remote/input.ts 의 PLAIN_KEYS 가운데 페이지 안에서 흉내 낼 수 있는 것) */
export const DEVICE_KEYS: readonly string[] = ["Enter", "Tab", "Backspace", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

/** 손님 기기가 내는 말 — 기기는 믿지 않는다(모양 · 길이만 통과) */
export function parseDeviceMessage(raw: unknown): DeviceReply | DeviceEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  if (input.event === "touched") return { event: "touched" };
  if (typeof input.seq !== "number" || !Number.isInteger(input.seq) || input.seq < 1) return null;
  if (input.ok === true) return { seq: input.seq, ok: true, ...(input.result === undefined ? {} : { result: input.result }) };
  if (input.ok === false) return { seq: input.seq, ok: false, error: DEVICE_ERRORS.includes(input.error as DeviceError) ? input.error as DeviceError : "failed" };
  return null;
}

const KINDS: ReadonlyArray<ScreenElement["kind"]> = ["button", "link", "input", "select", "textarea", "other"];
const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const int = (value: unknown, min: number, max: number) => (typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(Math.max(value, min), max)) : min);

/** 주소 — http(s) · about:blank 만. 아니면 빈 글(엔진의 주소 규칙이 막는다) */
export function cleanDeviceUrl(value: unknown): string {
  const url = str(value, DEVICE_LIMITS.url);
  if (url === "about:blank") return url;
  try { const parsed = new URL(url); return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : ""; } catch { return ""; }
}

/** 기기가 읽어 보낸 화면 — 서버 브라우저의 ScreenRead 와 같은 모양으로 다듬는다. 비밀 칸의 값은 여기서 한 번 더 지운다(guard.sensitiveField) */
export function cleanDeviceRead(raw: unknown): ScreenRead & { url: string; title: string; held: number } {
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const list = Array.isArray(input.elements) ? input.elements.slice(0, DEVICE_LIMITS.elements) : [];
  const elements: ScreenElement[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const el = item as Record<string, unknown>;
    const rect = el.rect && typeof el.rect === "object" ? el.rect as Record<string, unknown> : {};
    const kind = KINDS.includes(el.kind as ScreenElement["kind"]) ? el.kind as ScreenElement["kind"] : "other";
    const out: ScreenElement = { label: str(el.label, DEVICE_LIMITS.label), kind, rect: { x: int(rect.x, 0, 10_000), y: int(rect.y, 0, 10_000), w: int(rect.w, 0, 10_000), h: int(rect.h, 0, 10_000) } };
    if (typeof el.inputType === "string") out.inputType = str(el.inputType, 20).toLowerCase();
    if (typeof el.name === "string" && el.name) out.name = str(el.name, 60);
    if (typeof el.autocomplete === "string" && el.autocomplete) out.autocomplete = str(el.autocomplete, 60);
    if (typeof el.value === "string" && (kind === "input" || kind === "textarea" || kind === "select")) out.value = str(el.value, DEVICE_LIMITS.value);
    if (Array.isArray(el.options) && kind === "select") out.options = el.options.slice(0, DEVICE_LIMITS.options).map((option) => str(option, DEVICE_LIMITS.label)).filter(Boolean);
    if (el.submit === true) out.submit = true;
    if (el.formSensitive === true) out.formSensitive = true;
    if (typeof el.checked === "boolean") out.checked = el.checked;
    // 누르기 관문(guard.ts)이 보는 표시 — 서버 브라우저의 화면 읽기와 같은 모양(없으면 더 조심스럽게 본다)
    if (Array.isArray(el.texts)) { const texts = el.texts.slice(0, 6).map((text) => str(text, DEVICE_LIMITS.label)).filter(Boolean); if (texts.length) out.texts = texts; }
    for (const flag of ["cut", "nav", "tab", "inForm", "shadow", "control", "pseudo"] as const) if (el[flag] === true) out[flag] = true;
    if (el.role === "checkbox" || el.role === "radio") out.role = el.role;
    if (typeof el.formAt === "string") out.formAt = str(el.formAt, 120);
    if (typeof el.formHead === "string" && el.formHead) out.formHead = str(el.formHead, DEVICE_LIMITS.label);
    if (typeof el.formFields === "number") out.formFields = int(el.formFields, 0, 1000);
    // 비밀 칸(비밀번호 · 인증번호 · 카드 · 주민번호 …)의 값은 받지 않는다 — 기기가 지워 보내도 여기서 다시
    if (sensitiveField(out)) out.value = "";
    elements.push(out);
  }
  const focused = typeof input.focused === "number" && Number.isInteger(input.focused) && input.focused >= 0 && input.focused < elements.length ? input.focused : null;
  const heads = Array.isArray(input.heads) ? input.heads.slice(0, DEVICE_LIMITS.heads).map((text) => str(text, DEVICE_LIMITS.label)).filter(Boolean) : undefined;
  const scan = typeof input.scan === "string" ? input.scan : undefined;
  // 누르기 그물 — 기기 쪽 그물은 페이지가 적고 지울 수 있는 글(data-oneul-net · held)이라 믿지 않는다(6차 대조 d3 · d4 · d9).
  // 앱이 문서 시작 주입(WKUserScript atDocumentStart · 안드로이드 문서 시작 스크립트)과 앱 쪽 요청 가로채기를 갖추고 앱이 가진 길로 알려 줄 때까지 늘 '그물 없음' — 엔진은 그냥 누르지 않고 승인한 제출도 손님이 누른다
  return { net: { guard: false }, held: 0, ...(input.pad === true ? { pad: true } : {}), url: cleanDeviceUrl(input.url), title: str(input.title, DEVICE_LIMITS.title), text: str(input.text, DEVICE_LIMITS.text), elements, focused, ...(heads ? { heads } : {}), ...(scan !== undefined ? { scan: scan.slice(0, DEVICE_LIMITS.scan) } : {}), ...(input.scanCut === true || (scan?.length ?? 0) > DEVICE_LIMITS.scan ? { scanCut: true } : {}) };
}

/** 서버 → 기기 걸음의 인자 — 작업 서버가 만들지만 기기 쪽(lib/agent/device/bridge.ts)도 받기 전에 같은 표로 다시 본다 */
export function cleanDeviceCommand(raw: unknown): DeviceCommand | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const op = input.op as DeviceOp;
  if (typeof input.seq !== "number" || !Number.isInteger(input.seq) || input.seq < 1 || !DEVICE_OPS.includes(op)) return null;
  const args = input.args && typeof input.args === "object" ? input.args as Record<string, unknown> : {};
  const point = () => ({ x: int(args.x, 0, 10_000), y: int(args.y, 0, 10_000) });
  switch (op) {
    case "goto": { const url = cleanDeviceUrl(args.url); return url ? { seq: input.seq, op, args: { url } } : null; }
    case "click": return { seq: input.seq, op, args: point() };
    case "type": return typeof args.text === "string" && args.text.length <= DEVICE_LIMITS.typeText ? { seq: input.seq, op, args: { text: args.text } } : null;
    case "key": return typeof args.key === "string" && (DEVICE_KEYS.includes(args.key) || [...args.key].length === 1) ? { seq: input.seq, op, args: { key: args.key } } : null;
    case "scroll": return { seq: input.seq, op, args: { dy: int(args.dy, -5_000, 5_000) } };
    case "select": return typeof args.option === "string" && args.option.length <= DEVICE_LIMITS.label ? { seq: input.seq, op, args: { ...point(), option: args.option } } : null;
    case "turn": return args.who === "agent" || args.who === "human" ? { seq: input.seq, op, args: { who: args.who } } : null;
    default: return { seq: input.seq, op };
  }
}
