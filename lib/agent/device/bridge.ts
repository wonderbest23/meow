import { imageInfo } from "../run/image-size";
import { cleanDeviceCommand, DEVICE_LIMITS, deviceReplyBytes, SHOT_MAX_WIDTH, type DeviceCommand, type DeviceError, type DeviceTurn } from "./protocol";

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
  /** 앱 안 브라우저의 너비(CSS px) — 없으면 놓인 자리(show) 너비, 놓인 적 없으면 이 화면 너비(앱 부품은 그때 화면 전체에 놓는다) */
  viewportWidth?: () => number;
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

export function createDeviceBridge(plugin: DeviceBrowserPlugin, send: (message: DeviceOutgoing) => void, options: DeviceBridgeOptions = {}): DeviceBridge {
  const shrink = options.shrink === undefined ? (typeof document === "undefined" ? null : canvasShrink) : options.shrink;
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
        case "shot": { const reply = await plugin.shot({}); return { seq, ok: true, result: { jpeg: await fitShot(typeof reply?.jpeg === "string" ? reply.jpeg : "") } }; }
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
      if (!command) return;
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
