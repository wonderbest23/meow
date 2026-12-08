import { sensitiveField } from "../run/guard";
import type { ScreenElement, ScreenRead } from "../run/types";

/*
 * 기기 안 브라우저 — 서버 브라우저를 막는 사이트를 손님 휴대폰 안(우리 앱 안 브라우저 화면)에서 연다. 엔진(lib/agent/run/runner.ts) · 두뇌 · 안전 검사(guard)는
 * 서버 브라우저와 같다. 다른 것은 '어디서 열렸는가' 하나 — 드라이버(lib/agent/device/driver.ts)가 크롬 대신 휴대폰으로 같은 걸음을 보낸다.
 *
 * 약속(작업 서버 ↔ 손님 기기, 기존 넘겨받기 통로 wss://작업서버/runs/:id/live — 붙을 때 주소에 device=1):
 *   작업 서버 → 기기  { event: "device", data: { seq, op, args? } }
 *     op   open{url?} · goto{url} · where · read · click{x,y} · type{text} · key{key} · scroll{dy} · select{x,y,option} · shot · turn{who} · close
 *          (BrowserDriver 의 걸음 그대로 — 새 행동 종류가 없다. turn 은 지금 누구 차례인지: agent 면 손님이 화면을 만지는 순간 기기가 멈추고 알린다.
 *          open 의 url 은 다시 붙은 기기에 마지막으로 연 주소를 알리는 것 — 앱 부품은 페이지가 없을 때(앱이 다시 켜져 화면을 잃었을 때)만 그 주소를 연다)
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

/*
 * 작업 서버가 보낼 수 있는 걸음 — 카드 로그인(card_login — 손님이 대화 안 카드에 넣은 아이디 · 비밀번호를 휴대폰 안 화면에 넣기)은 여기에 없다.
 * 그 걸음은 앱 안 카드만 앱 부품을 직접 불러 한다(lib/agent/device/card-login.ts) — 값이 작업 서버 · 기록 · 두뇌를 지나지 않는다. 다리(bridge.ts)는 이 표로 걸러 작업 서버가 보낸 card_login 을 거절한다.
 * 규칙 시험: scripts/device-login-card.test.ts
 */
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
  /** 화면 그림(두뇌용) base64 글자 수 상한 */
  shot: 1_500_000,
  /** 넣는 글 · 키 이름 길이 */
  typeText: 500, key: 20,
  /**
   * 기기 → 작업 서버 답 한 줄의 상한(바이트) — 가장 큰 답(화면 그림 shot 1.5MB + 모양)이 지나간다. 작업 서버는 기기 작업의 기기 통로만 이 크기로 받고(그 밖은 8KB 그대로),
   * 기기는 이보다 큰 답을 보내지 않는다(그림은 빈 그림 · 나머지는 failed — lib/agent/device/bridge.ts). 2026-12-07 운영: 화면 그림 답이 8KB 통로를 못 지나 통로가 끊기고 1.2초마다 다시 붙었다
   */
  replyBytes: 2_000_000,
} as const;
/** 기기가 보낼 한 줄의 바이트 수(통로에 실리는 모양 그대로 — JSON) */
export function deviceReplyBytes(message: object): number {
  return new TextEncoder().encode(JSON.stringify({ ...message, type: "device" })).length;
}
/*
 * 기기 키 — 두뇌가 낼 수 있는 키(lib/agent/run/claude-brain.ts mapKey: 이름표 KEY_NAMES · 방향키 · F 키 · 글자 하나)를 기기 길에서 어떻게 하나.
 *   ① 기기가 하는 키(DEVICE_BASE_KEYS + 기기가 읽기 답 keys 로 알린 키)와 글자 하나 → key 걸음 그대로
 *   ② 아니면 웹 걸음으로 되는 것 → 바꿔 보낸다: PageUp/PageDown = 위아래 넘기기(scroll), Space = 글자 ' '(칸에서는 빈칸)
 *   ③ 그 밖(예전 앱의 Delete · Home · End, F 키 …) → 기기에 보내지 않고 곧바로 '못 씀'(드라이버가 KeyUnavailableError — 엔진은 일을 잇는다)
 * 2026-12-07 앞: 기기 쪽 표에 없는 키를 다리가 말없이 버려 작업 서버가 20초를 기다린 뒤 일 전체가 '화면 오류'로 끝났다. 규칙 시험: scripts/device-keys.test.ts
 */
/** 모든 앱 버전의 화면 스크립트(page-agent 1판부터)가 하는 키 */
export const DEVICE_BASE_KEYS: readonly string[] = ["Enter", "Tab", "Backspace", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
/** 화면 스크립트 2판(다음 앱 빌드)부터 하는 키 — 기기가 where · read 답의 keys 로 알린다. 알리지 않는 예전 앱에는 ②③ 으로 */
export const DEVICE_NEW_KEYS: readonly string[] = ["Delete", "Home", "End", "Space", "PageUp", "PageDown"];
/** 기기 쪽 표가 받는 키 이름 전부(글자 하나는 따로 받는다) — 다리(bridge.ts)가 이 표로 거른다 */
export const DEVICE_KEYS: readonly string[] = [...DEVICE_BASE_KEYS, ...DEVICE_NEW_KEYS];
/** PageUp/PageDown 을 넘기기로 바꿀 때 한 번에 넘기는 몫(화면 높이의 비율 — 브라우저의 한 쪽 넘기기와 비슷하게 겹치는 줄을 남긴다) */
export const PAGE_KEY_FRACTION = 0.85;
/** 기기가 알린 키(where · read 답의 keys) — 표에 있는 이름만 */
export function cleanDeviceKeys(raw: unknown): string[] {
  const keys = raw && typeof raw === "object" ? (raw as Record<string, unknown>).keys : null;
  return Array.isArray(keys) ? keys.filter((key): key is string => typeof key === "string" && DEVICE_KEYS.includes(key)) : [];
}
/** 기기가 카드 로그인(화면 스크립트 3판 — 다음 앱 빌드)을 한다고 알렸는가(where · read 답의 cardLogin:true). 알리지 않는 예전 앱이면 false — 엔진은 지금처럼 화면 넘겨받기 */
export function cleanDeviceCardLogin(raw: unknown): boolean {
  return Boolean(raw && typeof raw === "object" && (raw as Record<string, unknown>).cardLogin === true);
}
export type DeviceKeyStep = { op: "key"; key: string } | { op: "scroll"; dy: number };
/** 두뇌 키 하나 → 기기 걸음 하나, 못 쓰면 null. known: 이 기기가 하는 키(DEVICE_BASE_KEYS + 알린 키) · viewHeight: 기기 화면 높이(CSS px) */
export function deviceKeyStep(key: string, known: ReadonlySet<string>, viewHeight: number): DeviceKeyStep | null {
  if ([...key].length === 1) return { op: "key", key };
  if (known.has(key) && DEVICE_KEYS.includes(key)) return { op: "key", key };
  if (key === "Space") return { op: "key", key: " " };
  if (key === "PageDown" || key === "PageUp") return { op: "scroll", dy: (key === "PageDown" ? 1 : -1) * Math.max(Math.round(viewHeight * PAGE_KEY_FRACTION), 100) };
  return null;
}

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
export function cleanDeviceRead(raw: unknown): ScreenRead & { url: string; title: string } {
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
    // 비밀 칸(비밀번호 · 인증번호 · 카드 · 주민번호 …)의 값은 받지 않는다 — 기기가 지워 보내도 여기서 다시
    if (sensitiveField(out)) out.value = "";
    elements.push(out);
  }
  const focused = typeof input.focused === "number" && Number.isInteger(input.focused) && input.focused >= 0 && input.focused < elements.length ? input.focused : null;
  return { url: cleanDeviceUrl(input.url), title: str(input.title, DEVICE_LIMITS.title), text: str(input.text, DEVICE_LIMITS.text), elements, focused };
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
    // 다시 붙은 기기의 페이지 되살리기 — 열 수 없는 주소면 버리고 열기만
    case "open": { const url = cleanDeviceUrl(args.url); return url && url !== "about:blank" ? { seq: input.seq, op, args: { url } } : { seq: input.seq, op }; }
    case "click": return { seq: input.seq, op, args: point() };
    case "type": return typeof args.text === "string" && args.text.length <= DEVICE_LIMITS.typeText ? { seq: input.seq, op, args: { text: args.text } } : null;
    case "key": return typeof args.key === "string" && (DEVICE_KEYS.includes(args.key) || [...args.key].length === 1) ? { seq: input.seq, op, args: { key: args.key } } : null;
    case "scroll": return { seq: input.seq, op, args: { dy: int(args.dy, -5_000, 5_000) } };
    case "select": return typeof args.option === "string" && args.option.length <= DEVICE_LIMITS.label ? { seq: input.seq, op, args: { ...point(), option: args.option } } : null;
    case "turn": return args.who === "agent" || args.who === "human" ? { seq: input.seq, op, args: { who: args.who } } : null;
    default: return { seq: input.seq, op };
  }
}

/**
 * 두뇌에 가는 기기 화면 그림의 최대 너비(CSS px) — 앱 부품(mobile/plugins/device-browser 의 iOS · Android)이 줄이기 시작하는 너비와 같은 값.
 * 그림은 화면 너비(CSS px)로 간다: Android 부품은 그렇게 찍고, iOS 부품은 화면 배율로 찍어 웹 다리(bridge.ts)가 줄인다
 */
export const SHOT_MAX_WIDTH = 480;

/**
 * 기기가 화면 그림 대신 보내는 까닭 — shot 답 { jpeg: "", why: SHOT_BLANK }. 찍힌 그림이 사실상 한 색(빈 그림)이었다는 뜻.
 * 2026-12-07 운영: 앱 안 브라우저가 숨어 있을 때(AI 차례 · 기기 화면 카드가 닫힘) iOS 부품이 찍은 그림이 매번 같은 한 색 그림이었다 — 두뇌는 그 그림을 보고 '화면이 안 보인다'며 손님에게 넘겼다.
 * 웹 다리(bridge.ts blankPixels)가 판별해 그림을 보내지 않으면, 두뇌는 그림 없이 요소 목록으로 일하고 호출 기록에는 그림 없음 까닭 blank 가 남는다
 */
export const SHOT_BLANK = "blank";
