import { cleanDeviceCommand, DEVICE_LIMITS, deviceReplyBytes, type DeviceCommand, type DeviceError, type DeviceTurn } from "./protocol";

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

export function createDeviceBridge(plugin: DeviceBrowserPlugin, send: (message: DeviceOutgoing) => void): DeviceBridge {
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
        case "shot": { const reply = await plugin.shot({}); return { seq, ok: true, result: { jpeg: typeof reply?.jpeg === "string" ? reply.jpeg : "" } }; }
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
    show(rect) { if (!disposed) void plugin.show({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }).catch(noop); },
    hide() { if (!disposed) void plugin.hide({}).catch(noop); },
    dispose() {
      if (disposed) return;
      disposed = true;
      removeTouched();
      void plugin.hide({}).catch(noop);
    },
  };
}
