import type { HumanInput } from "../run/types";
import type { HandoverClock, Cancel } from "./handover";

/*
 * 넘겨받기 입력의 약속 — 손님 기기(카드)와 작업 서버(scripts/agent-runner/remote/core.ts)가 같은 표를 쓴다. 규칙 시험 scripts/agent-live-input.test.ts.
 *   좌표는 0~1 비율(서버 화면 안). 작업 서버가 화면 픽셀로 바꾼다
 *   tap {x,y}                         누르기(손가락)
 *   context {x,y}                     오른쪽 클릭(두 손가락 톡 — 참고 앱 웹 도움말 tasks/take-over-browser)
 *   down · move · up {x,y}            마우스 누름 · 옮김 · 뗌 — 끌기 · 글자 고르기 · 트랙패드. move 는 기기에서 초당 60번까지(최신 것만) 합쳐 보낸다
 *   scroll {dy, dx?, x?, y?}          휠 — 누른(가리킨) 자리에서 굴린다(화면 가운데 고정이 아니다)
 *   text {text ≤200}                  휴대폰 키보드에서 온 글자
 *   key {key, mods?}                  허용한 키만 · 조합은 Ctrl+A(전체 선택) · Ctrl/Shift + 방향키(단어 이동 · 고르기)뿐
 *   paste {text ≤1000}                붙여넣기 — 서버 브라우저의 입력칸에 그대로 넣는다(Input.insertText). 비밀 칸(비밀번호)이면 128자까지
 * 붙여넣은 글 · 친 글은 이 파일 밖으로 남지 않는다(로그 · 상태 · 기록 · 두뇌에 주지 않는다 — 작업 서버는 받은 그대로 브라우저에 넣고 버린다).
 * 예전 작업 서버(hello 에 inputs 가 없음)에는 tap · text · key · scroll 만 보낸다 — 붙여넣기는 200자씩 text 로.
 */
export const LIVE_INPUT_LIMITS = { text: 200, paste: 1000, pasteSecret: 128, scroll: 5000, moveHz: 60 } as const;
/** 작업 서버가 hello 로 알리는 입력 종류 — 'key+mods' 는 조합 키를 받는다는 뜻 */
export const LIVE_INPUTS = ["tap", "text", "key", "key+mods", "scroll", "down", "move", "up", "paste", "context"] as const;
export const LEGACY_INPUTS = ["tap", "text", "key", "scroll"] as const;

/** 혼자 누르는 키(조합 없이) — 예전 작업 서버와 같은 목록 */
export const PLAIN_KEYS: readonly string[] = ["Backspace", "Enter", "Tab", "Delete", "Escape", "Space", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);
export type KeyMod = "Control" | "Shift";

/** 키 · 조합이 허용되는가 — 조합은 Ctrl+A, Ctrl/Shift(+둘 다)+방향키뿐(복사 · 붙여넣기 · 잘라내기 · 단축키는 없다 — 붙여넣기는 paste 로) */
export function keyAllowed(key: string, mods: readonly string[] = []): boolean {
  if (mods.some((mod) => mod !== "Control" && mod !== "Shift") || new Set(mods).size !== mods.length) return false;
  if (!mods.length) return PLAIN_KEYS.includes(key);
  if (key === "a") return mods.length === 1 && mods[0] === "Control";
  return ARROWS.has(key);
}

const unit = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null);
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** 기기에서 온 입력 하나 → 화면 픽셀의 HumanInput. 모양이 틀리면 null(버린다) */
export function parseHumanInput(raw: unknown, size: { width: number; height: number }): HumanInput | null {
  if (!isObject(raw)) return null;
  const at = () => { const x = unit(raw.x), y = unit(raw.y); return x === null || y === null ? null : { x: Math.round(x * size.width), y: Math.round(y * size.height) }; };
  switch (raw.type) {
    case "tap": { const point = at(); return point && { type: "tap", ...point }; }
    case "down": case "move": case "up": case "context": { const point = at(); return point && { type: raw.type, ...point }; }
    case "text": return typeof raw.text === "string" && raw.text.length > 0 && raw.text.length <= LIVE_INPUT_LIMITS.text ? { type: "text", text: raw.text } : null;
    case "paste": return typeof raw.text === "string" && raw.text.length > 0 && raw.text.length <= LIVE_INPUT_LIMITS.paste ? { type: "paste", text: raw.text } : null;
    case "key": {
      if (typeof raw.key !== "string" || raw.key.length > 20) return null;
      const mods = raw.mods === undefined ? [] : Array.isArray(raw.mods) && raw.mods.every((mod) => typeof mod === "string") ? raw.mods as string[] : null;
      if (!mods || !keyAllowed(raw.key, mods)) return null;
      return mods.length ? { type: "key", key: raw.key, mods: mods as KeyMod[] } : { type: "key", key: raw.key };
    }
    case "scroll": {
      const x = unit(raw.x) ?? 0.5, y = unit(raw.y) ?? 0.5;
      const limit = LIVE_INPUT_LIMITS.scroll;
      const dx = typeof raw.dx === "number" && Number.isFinite(raw.dx) && Math.abs(raw.dx) <= limit ? raw.dx : 0;
      return typeof raw.dy === "number" && Number.isFinite(raw.dy) && Math.abs(raw.dy) <= limit ? { type: "scroll", dy: raw.dy, dx, x: Math.round(x * size.width), y: Math.round(y * size.height) } : null;
    }
    default: return null;
  }
}

/* ── 손님 기기 쪽 ── */

/** 작업 서버가 받는 입력(hello) — 없으면 예전 작업 서버 */
export type LiveCaps = { inputs: readonly string[]; /** 실시간 영상(WebRTC)을 받는 작업 서버(hello.rtc) */ rtc?: boolean };
export const supports = (caps: LiveCaps | null | undefined, input: (typeof LIVE_INPUTS)[number]) => Boolean(caps?.inputs.includes(input));

/**
 * 붙여넣기 → 보낼 입력들. 비밀 칸이면 128자, 아니면 1000자까지(넘치는 뒷부분은 버린다). 예전 작업 서버면 200자씩 text 로.
 * 돌려준 배열 말고 어디에도 글을 두지 않는다(부르는 쪽도 보내고 버린다)
 */
export function pasteInputs(text: string, opts: { secret: boolean; caps: LiveCaps | null }): Array<{ type: "paste" | "text"; text: string }> {
  const clean = text.replace(/\r\n?/g, "\n");
  const cut = clean.slice(0, opts.secret ? LIVE_INPUT_LIMITS.pasteSecret : LIVE_INPUT_LIMITS.paste);
  if (!cut) return [];
  if (supports(opts.caps, "paste")) return [{ type: "paste", text: cut }];
  const out: Array<{ type: "text"; text: string }> = [];
  for (let at = 0; at < cut.length; at += LIVE_INPUT_LIMITS.text) out.push({ type: "text", text: cut.slice(at, at + LIVE_INPUT_LIMITS.text) });
  return out;
}

/**
 * 입력칸(휴대폰 키보드 · 붙인 키보드)의 keydown → 보낼 키. 글자는 input 사건으로 따로 가고, Backspace 는 지움 알아채기(보이지 않는 글자)로 간다 — 여기서는 보내지 않는다.
 * Mac 의 Cmd 는 Ctrl 로 바꾼다(서버 브라우저는 리눅스). 조합을 모르는 예전 작업 서버에는 조합 키를 보내지 않는다
 */
export function keyInput(event: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean; isComposing?: boolean }, caps: LiveCaps | null): { type: "key"; key: string; mods?: KeyMod[] } | null {
  if (event.isComposing || event.altKey || event.key === "Backspace") return null;
  const mods: KeyMod[] = [];
  if (event.ctrlKey || event.metaKey) mods.push("Control");
  if (event.shiftKey && (ARROWS.has(event.key) || mods.length)) mods.push("Shift");
  const key = event.key.length === 1 && mods.includes("Control") ? event.key.toLowerCase() : event.key;
  if (!keyAllowed(key, mods)) return null;
  if (mods.length && !supports(caps, "key+mods")) return null;
  return mods.length ? { type: "key", key, mods } : { type: "key", key };
}

/**
 * move 합치기 — 초당 60번까지, 그 사이에 온 것은 가장 최신 하나만. down · up · 그 밖의 입력이 오면 남은 move 를 먼저 보내 순서를 지킨다.
 * 작업 서버도 받은 move 를 브라우저가 따라오는 만큼만 넣는다(밀린 것은 최신 하나로 — core.ts)
 */
export function moveCoalescer(send: (input: unknown) => void, clock: HandoverClock): { push(input: { type: string; x?: number; y?: number }): void; flush(): void; stop(): void } {
  const gap = 1000 / LIVE_INPUT_LIMITS.moveHz;
  let pending: unknown = null, timer: Cancel | null = null, lastAt = -Infinity;
  const fire = () => { timer = null; if (pending === null) return; const input = pending; pending = null; lastAt = clock.now(); send(input); };
  return {
    push(input) {
      if (input.type !== "move") { timer?.(); fire(); send(input); return; }
      pending = input;
      if (timer) return;
      const wait = lastAt + gap - clock.now();
      if (wait <= 0) fire(); else timer = clock.after(fire, wait);
    },
    flush() { timer?.(); fire(); },
    stop() { timer?.(); timer = null; pending = null; },
  };
}
