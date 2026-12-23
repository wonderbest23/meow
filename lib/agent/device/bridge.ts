import { imageInfo } from "../run/image-size";
import { cleanDeviceCommand, DEVICE_LIMITS, deviceReplyBytes, SHOT_BLANK, SHOT_MAX_WIDTH, type DeviceCommand, type DeviceError, type DeviceTurn } from "./protocol";

/*
 * 손님 기기 쪽 — 작업 서버가 보낸 걸음(lib/agent/device/protocol.ts)을 앱 부품(mobile/plugins/device-browser, 이름 DeviceBrowser)으로 실행하고 답한다.
 *   받은 걸음은 같은 표(cleanDeviceCommand)로 다시 거른 뒤 온 차례대로 하나씩 실행한다. 답은 { type: "device", seq, ok, result | error } 로 같은 통로에 돌려준다.
 *   앱 부품이 '손님이 만졌다(touched)'고 알리면 그대로 작업 서버에 전한다 — 엔진이 곧바로 멈추고 손님 차례가 된다.
 *   화면 보이기 · 숨기기(show · hide)는 이 브라우저 화면 부품(components/agent-device-screen.tsx)이 부른다.
 * 웹 브라우저(앱 아님)에는 이 부품이 없다 — 다른 탭을 조종할 수 없어서, 기기 안 브라우저는 앱에서만 열린다.
 * 이 파일은 화면 글 · 넣은 글을 어디에도 남기지 않는다(받아서 넘기고 버린다).
 */
export type DeviceRect = { x: number; y: number; width: number; height: number };
export type DeviceBrowserPlugin = {
  /** url — 다시 붙은 기기가 페이지를 잃었을 때만 그 주소를 연다(앱 부품이 판단 — 페이지가 있으면 그대로) */
  open(options: { url?: string }): Promise<{ width?: number; height?: number }>;
  navigate(options: { url: string }): Promise<{ ok?: boolean; why?: string; paused?: boolean }>;
  run(options: { op: string; args: Record<string, unknown> }): Promise<{ result?: string; paused?: boolean }>;
  turn(options: { who: DeviceTurn }): Promise<void>;
  pause(options: Record<string, never>): Promise<void>;
  shot(options: Record<string, never>): Promise<{ jpeg?: string }>;
  show(options: DeviceRect): Promise<void>;
  hide(options: Record<string, never>): Promise<void>;
  close(options: Record<string, never>): Promise<void>;
  addListener(event: "touched", listener: () => void): { remove(): unknown } | Promise<{ remove(): unknown }>;
};
export type DeviceOutgoing = { seq: number; ok: true; result?: unknown } | { seq: number; ok: false; error: DeviceError } | { event: "touched" };

type CapacitorLike = { isNativePlatform?: () => boolean; Plugins?: Record<string, unknown> };
/** 앱 안이고 이 부품이 든 앱(새 버전)일 때만 — 아니면 null(웹 · 예전 앱) */
export function deviceBrowserPlugin(): DeviceBrowserPlugin | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  const plugin = cap.Plugins?.DeviceBrowser as DeviceBrowserPlugin | undefined;
  return plugin && typeof plugin.run === "function" ? plugin : null;
}

export type DeviceBridge = {
  /** 작업 서버가 보낸 것 하나(live.ts 의 onDevice) */
  handle(data: unknown): void;
  /** [멈추기] — 손님이 만진 것과 같다 */
  pause(): void;
  show(rect: DeviceRect): void;
  hide(): void;
  dispose(): void;
};

const noop = () => {};
const parse = (text: unknown): unknown => { try { return typeof text === "string" ? JSON.parse(text) as unknown : null; } catch { return null; } };

/**
 * 통로를 지나는 크기로 — 상한(DEVICE_LIMITS.replyBytes)보다 큰 답은 통로를 끊는다(작업 서버가 1009 로 닫음 → 다시 붙기 되풀이). 그런 답은 보내지 않는다:
 * 화면 그림은 빈 그림(두뇌는 그림 없이 화면 글로), 그 밖은 failed(엔진이 그 걸음을 실패로 받는다)
 */
export function fitReply(command: DeviceCommand, reply: DeviceOutgoing): DeviceOutgoing {
  if (deviceReplyBytes(reply) <= DEVICE_LIMITS.replyBytes) return reply;
  return command.op === "shot" ? { seq: command.seq, ok: true, result: { jpeg: "" } } : { seq: command.seq, ok: false, error: "failed" };
}

/*
 * 화면 그림은 화면 너비(CSS px)로 — 두뇌는 그림 좌표 = 요소 목록 좌표 = 화면 좌표로 일한다(드라이버가 그림 크기에서 화면 크기를 배운다 — driver.ts learnSize).
 * iOS 앱 부품의 shot 은 화면 배율로 찍힌다(WKWebView takeSnapshot: 그림 너비 = snapshotWidth × 화면 배율 — 390pt 화면이면 1170px). 3배 그림은
 * 두뇌 요청에서 API 가 다시 줄여 두뇌가 보는 좌표와 요소 목록 좌표가 어긋나고, 앱 부품의 1.5MB 상한에 걸리면 빈 그림이 된다(2026-12-07 운영).
 * 이 다리는 운영 사이트에서 온다(앱이 사이트를 불러 쓴다) — 새 앱 빌드 없이 예전 앱 부품에도 걸린다. Android 부품은 이미 CSS px 라 그대로 지나간다.
 * 규칙 시험: scripts/device-screen-brain.test.ts
 */
export type ShotSize = { width: number; height: number };
/** base64 JPEG → 그 크기로 줄인 base64 JPEG */
export type ShrinkShot = (jpeg: string, to: ShotSize) => Promise<string>;
export type DeviceBridgeOptions = {
  /** 그림 줄이기 — 없으면 브라우저 캔버스(canvasShrink). 시험이 바꿔 낀다 */
  shrink?: ShrinkShot | null;
  /** 빈 그림 판별 — 없으면 브라우저 캔버스(canvasBlank). 시험이 바꿔 낀다 */
  blank?: BlankCheck | null;
  /** 앱 안 브라우저의 너비(CSS px) — 없으면 놓인 자리(show) 너비, 놓인 적 없으면 이 화면 너비(앱 부품은 그때 화면 전체에 놓는다) */
  viewportWidth?: () => number;
  /** 두뇌에 보낸 화면 그림(빈 그림 아님) — 그대로 그릴 수 있는 data 주소(image/jpeg) — 손님 확인을 기다리는 카드의 미리보기가 마지막으로 찍은 화면을 쓴다(components/agent-run-card.tsx). 이 기기 메모리에서만 */
  onShot?: (src: string) => void;
};

/** 줄일 크기 — 화면 너비(최대 SHOT_MAX_WIDTH)보다 넓을 때만. 이미 맞으면 null */
export function shotTarget(size: ShotSize, viewport: number): ShotSize | null {
  const limit = viewport > 0 ? Math.min(Math.round(viewport), SHOT_MAX_WIDTH) : SHOT_MAX_WIDTH;
  if (size.width <= limit) return null;
  return { width: limit, height: Math.max(1, Math.round(size.height * limit / size.width)) };
}

/** base64 의 앞부분만 풀어 그림 머리를 읽는다(크기 판단용) */
function headInfo(base64: string) {
  try {
    const binary = atob(base64.slice(0, 65_536));
    return imageInfo(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch { return null; }
}

/** 브라우저 캔버스로 줄이기 — 그림은 이 화면 안에서만 다룬다(어디에도 남기지 않는다) */
export const canvasShrink: ShrinkShot = async (jpeg, to) => {
  const image = new Image();
  image.src = `data:image/jpeg;base64,${jpeg}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = to.width; canvas.height = to.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no_canvas");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, to.width, to.height);
  const url = canvas.toDataURL("image/jpeg", 0.7);
  const comma = url.indexOf(",");
  if (!url.startsWith("data:image/jpeg") || comma < 0) throw new Error("encode");
  return url.slice(comma + 1);
};

/*
 * 빈 그림(사실상 한 색)은 두뇌에 보내지 않는다 — 2026-12-07 운영: 호출 여섯 번 모두 jpeg 375×475 · 3,765바이트로 바이트 수까지 같았다.
 * AI 차례에는 기기 화면 카드가 닫혀 앱 안 브라우저가 숨어 있고(isHidden), iOS 의 WKWebView takeSnapshot 은 화면에 그려지지 않는 웹뷰를 빈 그림으로 찍는다(앱 부품 고침은 다음 앱 빌드).
 * 두뇌는 그 그림을 보고 '화면이 제대로 보이지 않아'라며 손님에게 넘겼다. 그림이 없으면 두뇌는 요소 목록으로 일한다(claude-brain.ts NO_SHOT_LINE).
 * 기준은 보수적으로: 모든 점의 색 차이(채널마다 가장 밝은 점 − 가장 어두운 점)가 BLANK_SPREAD 이하일 때만 — 글자 한 줄 · 1px 선 · 옅은 띠 하나라도 있으면 그림 그대로.
 * 판별에 실패하면(그림을 못 풂 · 캔버스 없음) 그림 그대로. 규칙 시험: scripts/device-blank-shot.test.ts
 */
/** JPEG 이 한 색 그림에 남기는 흔들림(±2 안팎)보다 조금 넉넉하게 — 사이트의 가장 옅은 구분선(#f0f0f0 = 15 차이)보다 훨씬 작다 */
export const BLANK_SPREAD = 6;
/** RGBA 점 묶음이 사실상 한 색인가 — 점이 없으면 false(판단하지 않는다) */
export function blankPixels(rgba: ArrayLike<number>, spread = BLANK_SPREAD): boolean {
  if (rgba.length < 4) return false;
  const low = [255, 255, 255], high = [0, 0, 0];
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    for (let channel = 0; channel < 3; channel++) {
      const value = rgba[at + channel];
      if (value < low[channel]) low[channel] = value;
      if (value > high[channel]) high[channel] = value;
      if (high[channel] - low[channel] > spread) return false;
    }
  }
  return true;
}
/** base64 JPEG 이 빈 그림인가 — 실패하면 던진다(부르는 쪽이 그림 그대로 둔다) */
export type BlankCheck = (jpeg: string) => Promise<boolean>;
/** 브라우저 캔버스로 그림(data 주소)의 모든 점을 읽어 판별 — 그림은 이 화면 안에서만 다룬다. 기록에 남길 그림 고르기(lib/agent/remote/still.ts shownStill)도 이 판정 하나를 쓴다 */
export const canvasBlankUrl = async (url: string): Promise<boolean> => {
  const image = new Image();
  // 그림이 실리기(load)를 기다린다 — image.decode() 는 화면을 그리지 않는 동안(가려진 탭 · 백그라운드) 다음 그리기 전까지 끝나지 않는다(2026-12-23 실측: 가려진 화면에서 8초 넘게, load 는 1~6ms). 손님이 자리를 비운 사이 일이 끝나도 판정은 돌아야 한다
  await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("image")); image.src = url; });
  const width = image.naturalWidth, height = image.naturalHeight;
  if (!width || !height) throw new Error("size");
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no_canvas");
  context.drawImage(image, 0, 0);
  return blankPixels(context.getImageData(0, 0, width, height).data);
};
/** 기기가 찍은 base64 JPEG 의 판정 — 같은 캔버스 판정으로 */
export const canvasBlank: BlankCheck = (jpeg) => canvasBlankUrl(`data:image/jpeg;base64,${jpeg}`);

export function createDeviceBridge(plugin: DeviceBrowserPlugin, send: (message: DeviceOutgoing) => void, options: DeviceBridgeOptions = {}): DeviceBridge {
  const shrink = options.shrink === undefined ? (typeof document === "undefined" ? null : canvasShrink) : options.shrink;
  const blank = options.blank === undefined ? (typeof document === "undefined" ? null : canvasBlank) : options.blank;
  /** 놓인 자리 너비(CSS px) — 숨겨도 앱 부품은 그 자리 크기를 그대로 둔다 */
  let placedWidth = 0;
  const viewportWidth = options.viewportWidth ?? (() => placedWidth || (typeof window === "undefined" ? 0 : window.innerWidth));
  /** 앱 부품의 그림을 화면 너비로 — 줄일 필요가 없거나 줄이기에 실패하면 받은 그대로(빈 그림이 되지 않게) */
  const fitShot = async (jpeg: string): Promise<string> => {
    if (!jpeg || !shrink) return jpeg;
    const info = headInfo(jpeg);
    const target = info ? shotTarget(info, viewportWidth()) : null;
    if (!target) return jpeg;
    try { const small = await shrink(jpeg, target); return small || jpeg; } catch { return jpeg; }
  };
  /** 화면 그림 답 — 화면 너비로 줄이고, 빈 그림이면 그림 대신 까닭(SHOT_BLANK). 판별에 실패하면 그림 그대로 */
  const shotReply = async (raw: string): Promise<{ jpeg: string; why?: string }> => {
    const jpeg = await fitShot(raw);
    if (!jpeg || !blank) return { jpeg };
    try { return await blank(jpeg) ? { jpeg: "", why: SHOT_BLANK } : { jpeg }; } catch { return { jpeg }; }
  };
  let chain: Promise<void> = Promise.resolve();
  let disposed = false;
  let removeTouched: () => void = noop;
  void Promise.resolve(plugin.addListener("touched", () => { if (!disposed) send({ event: "touched" }); })).then((handle) => {
    removeTouched = () => { void Promise.resolve(handle.remove()).catch(noop); };
    if (disposed) removeTouched();
  }).catch(noop);

  /** 걸음 하나 — 앱 부품의 답을 약속 모양으로 */
  const execute = async (command: DeviceCommand): Promise<DeviceOutgoing> => {
    const { seq, op, args = {} } = command;
    try {
      switch (op) {
        case "open": { const size = await plugin.open(typeof args.url === "string" ? { url: args.url } : {}); return { seq, ok: true, result: { width: size?.width ?? 0, height: size?.height ?? 0 } }; }
        case "goto": {
          const reply = await plugin.navigate({ url: String(args.url) });
          if (reply?.paused) return { seq, ok: false, error: "paused" };
          return { seq, ok: true, result: reply?.ok ? { ok: true } : { ok: false, why: reply?.why ?? "blocked" } };
        }
        case "shot": {
          const reply = await plugin.shot({});
          const result = await shotReply(typeof reply?.jpeg === "string" ? reply.jpeg : "");
          if (result.jpeg && !disposed) { try { options.onShot?.(`data:image/jpeg;base64,${result.jpeg}`); } catch { /* 미리보기 실패가 걸음을 바꾸지 않는다 */ } }
          return { seq, ok: true, result };
        }
        case "turn": await plugin.turn({ who: args.who === "agent" ? "agent" : "human" }); return { seq, ok: true };
        case "close": await plugin.close({}); return { seq, ok: true };
        default: {
          const reply = await plugin.run({ op, args });
          if (reply?.paused) return { seq, ok: false, error: "paused" };
          return { seq, ok: true, result: parse(reply?.result) };
        }
      }
    } catch { return { seq, ok: false, error: "failed" }; }
  };

  return {
    handle(data) {
      if (disposed) return;
      const command = cleanDeviceCommand(data);
      if (!command) {
        // 표에서 걸러진 걸음(모르는 키 · 너무 긴 글 …)도 말없이 버리지 않는다 — 번호가 있으면 곧바로 refused(작업 서버가 걸음 기다림을 다 채우지 않게. 규칙 시험 scripts/device-keys.test.ts)
        const seq = data && typeof data === "object" ? (data as { seq?: unknown }).seq : null;
        if (typeof seq === "number" && Number.isInteger(seq) && seq >= 1) chain = chain.then(() => { if (!disposed) send({ seq, ok: false, error: "refused" }); });
        return;
      }
      chain = chain.then(async () => { const reply = await execute(command); if (!disposed) send(fitReply(command, reply)); });
    },
    pause() { if (!disposed) void plugin.pause({}).catch(noop); },
    show(rect) { if (rect.width > 0) placedWidth = rect.width; if (!disposed) void plugin.show({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }).catch(noop); },
    hide() { if (!disposed) void plugin.hide({}).catch(noop); },
    dispose() {
      if (disposed) return;
      disposed = true;
      removeTouched();
      void plugin.hide({}).catch(noop);
    },
  };
}
