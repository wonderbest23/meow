import type { BrowserDriver, HumanInput, ScreenRead } from "../run/types";
import { imageInfo } from "../run/image-size";
import { KeyUnavailableError } from "../run/key-unavailable";
import { DeviceGoneError } from "../run/device-gone";
import { cleanDeviceCardLogin, cleanDeviceKeys, cleanDeviceRead, cleanDeviceUrl, DEVICE_BASE_KEYS, DEVICE_LIMITS, DEVICE_MUTATING, deviceKeyStep, parseDeviceMessage, SHOT_BLANK, SHOT_MAX_WIDTH, type DeviceCommand, type DeviceOp, type DeviceTurn } from "./protocol";

/*
 * 기기 안 브라우저 드라이버 — 서버 브라우저 드라이버(scripts/agent-runner/local-chrome-driver.ts)와 같은 BrowserDriver 모양이다.
 * 엔진이 부르는 걸음(goto · click · type · read …)을 손님 기기로 보내고 답을 기다린다(lib/agent/device/protocol.ts 의 약속). 엔진은 이 드라이버가 어디에 붙었는지 모른다.
 *
 *   기기 붙이기     link(send) — 기기 통로가 붙으면 보낼 길을, 떨어지면 null. 기기가 없으면 걸음은 connectMs 동안 기다리고, 넘으면 실패(엔진이 멈춘다)
 *   다시 붙으면     차례를 알리고, 마지막으로 연 주소를 open{url} 로 알린다 — 앱이 다시 켜져 페이지를 잃었으면 앱 부품이 그 주소를 다시 연다(페이지가 있으면 그대로)
 *   끊겼다 다시     화면을 바꾸지 않는 걸음(read · where · shot …)은 다시 보내고, 화면을 바꾸는 걸음은 다시 보내지 않는다(두 번 누르지 않게) — 엔진이 다음 걸음에서 화면을 다시 읽는다
 *   차례          작업 서버가 상태가 바뀔 때 setTurn 으로 알린다. 화면을 바꾸는 걸음 직전에도 turnNow 로 한 번 더 맞춘다(승인 직후 누르기가 상태 알림보다 먼저 온다)
 *   손님이 만짐     기기가 { event: "touched" } 를 보내면 onTouched — 작업 서버가 엔진을 멈추고(손님 차례) 기기에 turn:"human" 을 보낸다.
 *                   그 사이 기기가 paused 로 거절한 걸음은 실패가 아니라 '하지 않음'으로 돌아온다(엔진은 손님 차례라 다음 걸음을 하지 않는다)
 *   하지 않는 것    넘겨받기 입력(human — 손님은 기기 화면을 직접 만진다) · 로그인 상태 내보내기 · 되돌리기(로그인은 손님 휴대폰에 남고 오늘창업 금고로 오지 않는다)
 * 이 드라이버는 화면 요약 · 그림을 들고 있지 않는다(받은 것을 엔진에 넘기고 버린다). 넣은 글도 남기지 않는다.
 */
export type DeviceDriverOptions = {
  /** 기기 화면 크기(CSS px) — 두뇌에게 알리는 화면 크기 */
  size?: { width: number; height: number };
  now?: () => number;
  /** 나중에 한 번 부르기 — 시험이 시간을 직접 넘긴다 */
  schedule?: (fn: () => void, ms: number) => () => void;
  limits?: { stepMs?: number; gotoMs?: number; connectMs?: number };
  /** 엔진의 지금 차례(작업 서버가 준다) — 엔진은 상태 알림보다 먼저 걸음을 할 때가 있다(승인 직후 그 버튼 누르기). 화면을 바꾸는 걸음 직전에 맞춘다 */
  turnNow?: () => DeviceTurn;
};
/** deadline: 처음 보낸 때 + 그 걸음의 기다림 — 다시 붙어 다시 보내도 늘지 않는다(2026-12-07 운영: 1.2초마다 다시 붙어 기다림이 처음부터 돌아 6분 넘게 running) */
type Pending = { command: DeviceCommand; resolve(value: unknown): void; reject(error: Error): void; cancel: (() => void) | null; sent: boolean; deadline: number | null };

/** 앱 부품의 shot 이 줄이기 시작하는 너비(CSS px) — 한 곳(protocol.ts)에서 */
export { SHOT_MAX_WIDTH };

/** 앱이 닫힘 · 통로 끊김 — 엔진이 알아보는 같은 오류(lib/agent/run/device-gone.ts) */
export { DeviceGoneError };
/** 기기가 키를 하지 않았다는 답(다리의 refused · 화면 스크립트의 비밀 칸 · 읽기 전용 칸) — 아무것도 바뀌지 않았다 */
const KEY_REFUSALS: ReadonlySet<string> = new Set(["refused", "secret", "readonly"]);

export class DeviceBrowserDriver implements BrowserDriver {
  readonly size: { width: number; height: number };
  /** 서버 브라우저 화면 중계(lastFrame)는 없다 — 손님 기기가 진짜 화면을 보여 준다 */
  readonly lastFrame = null;
  /** 손님이 에이전트 차례에 화면을 만졌다 */
  onTouched: (() => void) | null = null;
  private send: ((command: DeviceCommand) => void) | null = null;
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private waitingForDevice: (() => void) | null = null;
  private turn: DeviceTurn = "agent";
  private closed = false;
  /** 한 번이라도 붙었나 · 마지막으로 연 주소(메모리에만 — 화면 글 · 값은 들지 않는다) */
  private everLinked = false;
  private lastUrl = "";
  private readonly schedule: (fn: () => void, ms: number) => () => void;
  private readonly now: () => number;
  private readonly limits: { stepMs: number; gotoMs: number; connectMs: number };

  constructor(private readonly opts: DeviceDriverOptions = {}) {
    this.size = { ...(opts.size ?? { width: 412, height: 640 }) };
    this.schedule = opts.schedule ?? ((fn, ms) => { const timer = setTimeout(fn, ms); (timer as { unref?: () => void }).unref?.(); return () => clearTimeout(timer); });
    this.now = opts.now ?? Date.now;
    this.limits = { stepMs: opts.limits?.stepMs ?? DEVICE_LIMITS.stepMs, gotoMs: opts.limits?.gotoMs ?? DEVICE_LIMITS.gotoMs, connectMs: opts.limits?.connectMs ?? DEVICE_LIMITS.connectMs };
  }

  get linked() { return this.send !== null; }

  /** 기기 통로가 붙거나(보낼 길) 떨어졌다(null) */
  link(send: ((command: DeviceCommand) => void) | null) {
    this.send = send;
    if (!send) { this.armDeviceWait(); return; }
    this.waitingForDevice?.(); this.waitingForDevice = null;
    // 지금 차례부터 알린다 — 다시 붙은 기기가 손님 차례인지 에이전트 차례인지 안다
    this.post({ seq: ++this.seq, op: "turn", args: { who: this.turn } });
    // 다시 붙은 기기 — 앱이 다시 켜졌으면 페이지가 없다. 마지막 주소를 알린다(답은 기다리지 않는다)
    if (this.everLinked && this.lastUrl) this.post({ seq: ++this.seq, op: "open", args: { url: this.lastUrl } });
    this.everLinked = true;
    for (const item of [...this.pending.values()]) {
      if (!item.sent) { this.dispatch(item); continue; }
      // 보냈는데 답을 못 받은 걸음 — 화면을 바꾸는 것은 다시 하지 않는다(했는지 모른다 · 엔진이 화면을 다시 읽는다)
      if (DEVICE_MUTATING.has(item.command.op)) this.settle(item, { ok: true, unknown: true });
      else this.dispatch(item);
    }
  }

  /** 기기가 보낸 말 하나 */
  receive(raw: unknown) {
    const message = parseDeviceMessage(raw);
    if (!message) return;
    if ("event" in message) { if (this.turn === "agent") this.onTouched?.(); return; }
    const item = this.pending.get(message.seq);
    if (!item) return;
    if (message.ok) { this.settle(item, message.result ?? null); return; }
    // 손님이 만져서 멈춘 동안의 걸음은 '하지 않음' — 엔진은 곧 손님 차례가 된다
    if (message.error === "paused") { this.settle(item, { ok: false, paused: true }); return; }
    this.pending.delete(message.seq); item.cancel?.();
    item.reject(new Error(message.error));
  }

  /** 지금 누구 차례인가 — 작업 서버가 상태가 바뀔 때마다 알린다 */
  setTurn(who: DeviceTurn) {
    if (this.turn === who) return;
    this.turn = who;
    if (this.send) this.post({ seq: ++this.seq, op: "turn", args: { who } });
  }

  private post(command: DeviceCommand) { try { this.send?.(command); } catch { /* 끊긴 통로 — link(null) 이 곧 온다 */ } }
  private settle(item: Pending, value: unknown) { this.pending.delete(item.command.seq); item.cancel?.(); item.resolve(value); }
  /**
   * 걸음 보내기 — 기다림은 처음 보낸 때부터 한 번만 잰다. 끊겼다 다시 붙어 다시 보내면 남은 시간만 기다린다(시계를 처음부터 다시 돌리지 않는다).
   * 그래서 통로가 붙었다 끊기기를 되풀이해도(답이 통로를 못 지나는 경우 포함) 걸음은 한도 안에 실패하고 엔진이 멈춘다 — 영영 running 이 없다
   */
  private dispatch(item: Pending) {
    if (!this.send) return;
    item.sent = true;
    item.cancel?.();
    item.deadline ??= this.now() + (item.command.op === "goto" ? this.limits.gotoMs : this.limits.stepMs);
    item.cancel = this.schedule(() => { if (this.pending.delete(item.command.seq)) item.reject(new Error("timeout")); }, Math.max(item.deadline - this.now(), 0));
    this.post(item.command);
  }
  /** 기기가 없으면 다시 붙기를 기다린다 — 넘으면 기다리던 걸음을 모두 실패로(엔진이 멈춘다) */
  private armDeviceWait() {
    if (this.waitingForDevice || this.closed) return;
    this.waitingForDevice = this.schedule(() => {
      this.waitingForDevice = null;
      if (this.send) return;
      for (const item of [...this.pending.values()]) { this.pending.delete(item.command.seq); item.cancel?.(); item.reject(new DeviceGoneError()); }
    }, this.limits.connectMs);
  }

  private call(op: DeviceOp, args?: Record<string, unknown>): Promise<unknown> {
    if (this.closed && op !== "close") return Promise.reject(new Error("closed"));
    // 엔진이 하는 걸음이면 엔진 차례다 — 기기에 알린 차례가 늦었으면(손님 차례로 남아 있으면) 먼저 알린다. 만져서 멈춘 것(에이전트 차례 중)은 그대로 둔다
    if (DEVICE_MUTATING.has(op) && this.turn === "human" && this.opts.turnNow?.() === "agent") this.setTurn("agent");
    return new Promise((resolve, reject) => {
      const item: Pending = { command: { seq: ++this.seq, op, ...(args ? { args } : {}) }, resolve, reject, cancel: null, sent: false, deadline: null };
      this.pending.set(item.command.seq, item);
      if (this.send) this.dispatch(item); else this.armDeviceWait();
    });
  }
  /** 화면 스크립트의 답 { ok, why } — 비밀 칸 · 칸 없음이면 실패(엔진이 멈춘다. guard 가 먼저 막아 여기까지 오지 않는다) */
  private async act(op: DeviceOp, args: Record<string, unknown>) {
    const result = await this.call(op, args) as { ok?: boolean; paused?: boolean; unknown?: boolean; why?: string } | null;
    if (result && result.ok === false && !result.paused) throw new Error(result.why ?? "refused");
  }

  async open() { await this.call("open"); }
  async goto(url: string) { await this.act("goto", { url }); this.remember(url); }
  private remember(url: unknown) { const clean = cleanDeviceUrl(url); if (clean && clean !== "about:blank") this.lastUrl = clean; }
  /** 바로 앞 screenshot 이 빈 그림이라 기기가 그림 대신 까닭을 보냈는가(SHOT_BLANK) — 엔진이 두뇌가 보는 화면에 싣는다(호출 기록의 까닭 blank) */
  lastShotWhy: typeof SHOT_BLANK | null = null;
  async screenshot(): Promise<Uint8Array> {
    this.lastShotWhy = null;
    const result = await this.call("shot") as { jpeg?: unknown; why?: unknown } | null;
    const data = typeof result?.jpeg === "string" && result.jpeg.length <= DEVICE_LIMITS.shot ? result.jpeg : "";
    if (!data && result?.why === SHOT_BLANK) this.lastShotWhy = SHOT_BLANK;
    const bytes = Uint8Array.from(Buffer.from(data, "base64"));
    this.learnSize(bytes);
    return bytes;
  }
  /**
   * 기기 화면의 진짜 크기(CSS px)를 그림에서 배운다 — 그림은 너비 SHOT_MAX_WIDTH 까지는 CSS px 그대로,
   * 넘으면 그 너비로 줄여 온다(Android 부품은 그렇게 찍고, iOS 부품은 화면 배율로 찍어 웹 다리가 줄인다 — bridge.ts shotTarget). 손님이 보낸 viewport 는 앱 안 브라우저 자리와 다를 수 있다 — 두뇌는 이 size 로 그림 좌표를 화면 좌표로 바꾼다(같은 물체를 들고 있다).
   * 그래서 size 는 바꾸지 않는 물체가 아니라 칸을 고쳐 쓴다. 규칙 시험: scripts/run-finish-words.test.ts
   */
  private learnSize(bytes: Uint8Array) {
    const info = imageInfo(bytes);
    if (!info) return;
    if (info.width < SHOT_MAX_WIDTH) { this.size.width = info.width; this.size.height = info.height; return; }
    this.size.height = Math.round(this.size.width * info.height / info.width);
  }
  async click(x: number, y: number) { await this.act("click", { x: Math.round(x), y: Math.round(y) }); }
  async type(text: string) { for (let at = 0; at < text.length; at += DEVICE_LIMITS.typeText) await this.act("type", { text: text.slice(at, at + DEVICE_LIMITS.typeText) }); }
  /**
   * 키 — 이 기기가 하는 키면 그대로, 웹 걸음으로 되면 바꿔서(PageUp/PageDown = 넘기기 · Space = 글자 ' '), 아니면 기기에 보내지 않고 곧바로 KeyUnavailableError(protocol.ts deviceKeyStep).
   * 기기가 거절한 키(예전 다리가 모르는 키 · 비밀 칸)도 같은 '못 씀'으로 — 엔진은 일을 잇는다. 시간 초과 · 끊김은 그대로 실패
   */
  async key(key: string) {
    const step = deviceKeyStep(key, this.keys, this.size.height);
    if (!step) throw new KeyUnavailableError(key);
    try {
      if (step.op === "scroll") await this.act("scroll", { dy: step.dy });
      else await this.act("key", { key: step.key });
    } catch (error) {
      if (error instanceof Error && KEY_REFUSALS.has(error.message)) throw new KeyUnavailableError(key, "refused");
      throw error;
    }
  }
  /** 이 기기가 하는 키 — 처음엔 모든 앱 버전이 하는 키, 기기가 where · read 답에 keys 를 실어 알리면 더한다(화면 스크립트 2판 — 다음 앱 빌드) */
  private readonly keys = new Set<string>(DEVICE_BASE_KEYS);
  private learnKeys(raw: unknown) { for (const key of cleanDeviceKeys(raw)) this.keys.add(key); if (cleanDeviceCardLogin(raw)) this.canCardLogin = true; }
  /**
   * 이 기기가 대화 안 로그인 카드의 값을 휴대폰 안 화면에 넣을 수 있는가(화면 스크립트 3판이 where · read 답에 cardLogin 을 싣는다 — 다음 앱 빌드).
   * 엔진(runner.ts pause)은 이것이 true 일 때만 기기 일의 로그인 화면에 카드를 연다. 이 드라이버는 그 걸음(card_login)을 보내지 않는다 — 앱 안 카드가 앱 부품을 직접 부른다(card-login.ts)
   */
  private canCardLogin = false;
  get cardLogin() { return this.canCardLogin; }
  async scroll(dy: number) { await this.act("scroll", { dy: Math.round(dy) }); }
  async select(x: number, y: number, option: string): Promise<boolean> {
    const result = await this.call("select", { x: Math.round(x), y: Math.round(y), option }) as { ok?: boolean } | null;
    return result?.ok === true;
  }
  private async where(): Promise<{ url: string; title: string }> {
    const result = await this.call("where") as { url?: unknown; title?: unknown } | null;
    this.remember(result?.url);
    this.learnKeys(result);
    return { url: cleanDeviceUrl(result?.url) || "about:blank", title: typeof result?.title === "string" ? result.title.slice(0, DEVICE_LIMITS.title) : "" };
  }
  async url() { return (await this.where()).url; }
  async title() { return (await this.where()).title; }
  async read(): Promise<ScreenRead> {
    const raw = await this.call("read");
    this.learnKeys(raw);
    const { url, text, elements, focused } = cleanDeviceRead(raw);
    this.remember(url);
    return { text, elements, focused };
  }
  /** 손님은 기기 화면을 직접 만진다 — 넘겨받기 입력 통로를 쓰지 않는다 */
  async human(input: HumanInput): Promise<void> { void input; }
  /** 로그인 상태는 손님 휴대폰에 남는다 — 금고로 가져오지 않는다 */
  async exportSession(): Promise<string> { throw new Error("device_browser_keeps_session_on_phone"); }
  async restoreSession(): Promise<void> { throw new Error("device_browser_keeps_session_on_phone"); }
  async close() {
    if (this.closed) return;
    this.closed = true;
    this.waitingForDevice?.(); this.waitingForDevice = null;
    if (this.send) { const seq = ++this.seq; this.post({ seq, op: "close" }); }
    for (const item of [...this.pending.values()]) { this.pending.delete(item.command.seq); item.cancel?.(); item.reject(new Error("closed")); }
  }
}
