import type { RequestStatus } from "../run/requests";

/*
 * 넘겨받기(손님이 서버 브라우저를 직접 만지는 동안)의 규칙 — 참고 앱 코드 실측(저장소 밖 명세 02 문서 6-1)을 수치 그대로 옮긴 상태 기계.
 * DOM · 네트워크를 직접 쓰지 않는다(시계 · 보내기 · 통로 검사를 끼운다) — 규칙 시험 scripts/agent-handover.test.ts 가 가짜 시계로 돌린다.
 *
 *   1) 감시 고리(startWatch)   통로(화면)가 없으면 5초, 있으면 60초마다 — ① 입장권 새로 받기 ② 통로가 살아 있는지 검사(죽었으면 새 입장권으로 다시 붙기) ③ 못 보낸 답 보내기
 *                               살아 있음: JPEG = 소켓 OPEN + 마지막 메시지 60초 안(작업 서버가 20초마다 tick 을 보낸다 — hello 로 알린 서버만 이 시간을 본다)
 *                                          영상 = srcObject && readyState >= 2 && !paused
 *                               앱으로 돌아오면 1초 뒤 한 번 검사한다(곧바로가 아니다)
 *   2) 요청 하나(RequestHandover)
 *        [다 했어요]            answer{action:"done"} — 통신 실패(던짐 · 5xx)면 '다시 보내는 중' + 5초마다 다시, 4xx 면 멈추고 까닭, 2xx 면 곧바로 닫힘
 *                               (끊긴 뒤 409 가 오면 앞 시도가 이미 닿은 것 — 성공으로 본다. 같은 답이 두 번 실행되지는 않는다: 작업 서버는 대기 중인 그 요청에만 먹인다)
 *        대기에서 바뀜          answered + 내가 누름 → 곧바로 닫힘 · answered + 안 누름 → '다 됐어요' 안내 1.4초 뒤 닫힘 · 그 밖(dismissed · superseded · expired) → '끝났어요' 1.4초 뒤 닫힘
 *        열 때 대기 중이 아님   '끝났어요' 1.4초 뒤 닫힘
 *        서버 브라우저가 닫힘   (작업 서버가 4410 browser_gone 으로 끊음) '서버 브라우저가 닫혔어요' 1.4초 뒤 닫힘 — 다시 붙지 않는다(lib/agent/remote/live.ts)
 * 문구는 우리 말이다(참고 앱의 글 · 이름을 옮기지 않는다). 손님이 넣은 글자는 이 파일을 지나지 않는다.
 */
export const HANDOVER_TIMING = {
  /** 감시 간격 — 통로가 없으면 5초, 있으면 60초 */
  watchNoChannelMs: 5_000,
  watchChannelMs: 60_000,
  /** JPEG 통로가 살아 있다고 보는 시간 — 마지막 메시지 뒤 60초 */
  aliveWindowMs: 60_000,
  /** 작업 서버가 보내는 살아 있음 신호(tick) 간격 */
  heartbeatMs: 20_000,
  /** [다 했어요]가 통신 실패로 안 갔을 때 다시 보내는 간격 */
  answerRetryMs: 5_000,
  /** 끝 안내를 보인 뒤 닫히기까지 */
  closeAfterMs: 1_400,
  /** 앱으로 돌아온 뒤 다시 확인하기까지 */
  resumeCheckMs: 1_000,
} as const;

/** 작업 서버가 통로를 끊는 번호 · 까닭 — 4410 은 '다시 붙지 않는다'(작업이 끝남 · 서버 브라우저가 닫힘). 작업 서버(scripts/agent-runner/remote/core.ts)도 이 값을 쓴다 */
export const CLOSE_RUN_ENDED = 4410;
export const CLOSE_TOKEN_EXPIRED = 4401;
export const BROWSER_GONE = "browser_gone";

export const HANDOVER_TEXT = {
  notPending: "이 요청은 이제 끝났어요",
  answeredElsewhere: "다 됐어요. 이어서 진행할게요",
  expired: "이 요청은 이제 끝났어요",
  browserGone: "서버 브라우저가 닫혔어요",
  retrying: "다시 보내는 중",
  stopped: "답을 전하지 못했어요. 잠시 뒤 다시 눌러 주세요.",
} as const;

export type Cancel = () => void;
export type HandoverClock = { now(): number; after(fn: () => void, ms: number): Cancel };
export const realClock: HandoverClock = { now: () => Date.now(), after: (fn, ms) => { const timer = setTimeout(fn, ms); return () => clearTimeout(timer); } };

/** 통로 검사 — 지금 보이는 화면이 어디서 오는지 */
export type ChannelProbe =
  | { kind: "none" }
  /** heartbeat: 작업 서버가 hello 로 tick 을 보낸다고 알렸는가(예전 작업 서버는 tick 이 없다 — 그때는 OPEN 만 본다) */
  | { kind: "jpeg"; open: boolean; lastMessageAt: number; heartbeat: boolean }
  | { kind: "video"; hasStream: boolean; readyState: number; paused: boolean };

export function channelAlive(probe: ChannelProbe, now: number): boolean {
  if (probe.kind === "none") return false;
  if (probe.kind === "video") return probe.hasStream && probe.readyState >= 2 && !probe.paused;
  return probe.open && (!probe.heartbeat || now - probe.lastMessageAt < HANDOVER_TIMING.aliveWindowMs);
}

export type Watch = { /** 지금 한 번 검사(감시 고리의 한 바퀴와 같다) */ check(): void; /** 앱으로 돌아옴 — 1초 뒤 검사 */ visible(): void; stop(): void };

/** 감시 고리 — 시작하면 바로 한 바퀴를 예약한다(통로가 없으면 5초 뒤) */
export function startWatch(opts: { clock: HandoverClock; probe(): ChannelProbe; refresh(): void; reconnect(): void; flush(): void }): Watch {
  const { clock } = opts;
  let loop: Cancel | null = null, resume: Cancel | null = null, stopped = false;
  const next = () => {
    if (stopped) return;
    loop?.();
    const probe = opts.probe();
    loop = clock.after(turn, probe.kind !== "none" && channelAlive(probe, clock.now()) ? HANDOVER_TIMING.watchChannelMs : HANDOVER_TIMING.watchNoChannelMs);
  };
  const look = () => {
    if (!channelAlive(opts.probe(), clock.now())) opts.reconnect();
    opts.flush();
  };
  function turn() {
    loop = null;
    if (stopped) return;
    opts.refresh();
    look();
    next();
  }
  next();
  return {
    check() { if (stopped) return; look(); next(); },
    visible() { if (stopped) return; resume?.(); resume = clock.after(() => { resume = null; if (!stopped) { look(); next(); } }, HANDOVER_TIMING.resumeCheckMs); },
    stop() { stopped = true; loop?.(); resume?.(); loop = resume = null; },
  };
}

/** 답 한 번 보내기 — 서버 답(상태 번호 · 까닭 한 줄) 또는 null(통신 실패 — 던짐) */
export type AnswerSend = () => Promise<{ status: number; message?: string } | null>;
export type HandoverPhase = "open" | "sending" | "retrying" | "stopped" | "closing" | "closed";
export type HandoverView = { phase: HandoverPhase; /** 닫히기 전 안내 한 줄 */ notice: string; /** 멈춘 까닭 */ why: string };
export type HandoverResult = { ok: true } | { ok: false; why: string };

/** 요청 하나를 넘겨받는 동안 — 닫힘(onClose)은 한 번만 부른다 */
export class RequestHandover {
  private view: HandoverView = { phase: "open", notice: "", why: "" };
  private pressed = false;
  private cut = false;
  private send: AnswerSend | null = null;
  private retry: Cancel | null = null;
  private closer: Cancel | null = null;
  private settle: ((result: HandoverResult) => void) | null = null;
  private finished = false;

  constructor(readonly requestId: string, private readonly opts: { clock: HandoverClock; onView?(view: HandoverView): void; onClose(): void }) {}

  get state(): HandoverView { return this.view; }
  get didPress() { return this.pressed; }

  private set(next: Partial<HandoverView>) { this.view = { ...this.view, ...next }; this.opts.onView?.(this.view); }
  private resolve(result: HandoverResult) { const done = this.settle; this.settle = null; done?.(result); }
  private close(notice: string) {
    if (this.finished) return;
    this.finished = true;
    this.retry?.(); this.retry = null;
    if (!notice) { this.set({ phase: "closed", notice: "" }); this.resolve({ ok: true }); this.opts.onClose(); return; }
    this.set({ phase: "closing", notice });
    this.resolve({ ok: true });
    this.closer = this.opts.clock.after(() => { this.closer = null; this.set({ phase: "closed" }); this.opts.onClose(); }, HANDOVER_TIMING.closeAfterMs);
  }

  /** 열 때 — 지금 대기 중인 요청이 이것이 아니면 안내 뒤 닫는다 */
  open(pendingId: string | null): void { if (pendingId !== this.requestId) this.close(HANDOVER_TEXT.notPending); }

  /** [다 했어요] — 끝나면(2xx · 4xx) 돌아온다. 통신 실패는 돌아오지 않고 5초마다 다시 보낸다 */
  done(send: AnswerSend): Promise<HandoverResult> {
    if (this.finished) return Promise.resolve({ ok: true });
    this.pressed = true;
    this.send = send;
    this.retry?.(); this.retry = null;
    const promise = new Promise<HandoverResult>((resolve) => { const before = this.settle; this.settle = (result) => { before?.(result); resolve(result); }; });
    void this.attempt();
    return promise;
  }

  private async attempt() {
    const send = this.send;
    if (!send || this.finished) return;
    this.set({ phase: this.cut ? "retrying" : "sending", why: "" });
    const res = await send().catch(() => null);
    if (this.finished) return;
    if (res && res.status >= 200 && res.status < 300) { this.close(""); return; }
    if (res && res.status === 409 && this.cut) { this.close(""); return; }
    if (res && res.status < 500) {
      // 서버가 거절(4xx) — 멈추고 까닭을 보인다. 다시 보내지 않는다
      this.send = null;
      this.set({ phase: "stopped", why: res.message || HANDOVER_TEXT.stopped });
      this.resolve({ ok: false, why: res.message || HANDOVER_TEXT.stopped });
      return;
    }
    // 통신 실패(던짐 · 5xx) — '다시 보내는 중' + 5초 뒤 다시
    this.cut = true;
    this.set({ phase: "retrying" });
    this.retry = this.opts.clock.after(() => { this.retry = null; void this.attempt(); }, HANDOVER_TIMING.answerRetryMs);
  }

  /** 감시 고리가 부른다 — 다시 보낼 답이 있으면 기다리지 않고 지금 */
  flush(): void { if (this.view.phase === "retrying" && this.retry) { this.retry(); this.retry = null; void this.attempt(); } }

  /**
   * 작업 상태가 왔을 때 — 이 요청이 아직 대기 중인지, 아니면 어떻게 끝났는지(state.requests 의 그 요청 상태).
   * 요청 장부를 모르는 예전 작업 서버는 status 를 주지 못한다 — 대기가 끝났으면 answered 로 본다(손님이 눌렀거나 에이전트가 이어 갔다)
   */
  update(input: { pendingId: string | null; status?: RequestStatus | null }): void {
    if (this.finished || input.pendingId === this.requestId) return;
    const status = input.status ?? "answered";
    if (status === "pending") return;
    if (status === "answered") this.close(this.pressed ? "" : HANDOVER_TEXT.answeredElsewhere);
    else this.close(HANDOVER_TEXT.expired);
  }

  /** 작업 서버가 4410 browser_gone 으로 끊었다 */
  browserGone(): void { this.close(HANDOVER_TEXT.browserGone); }

  /** 화면이 사라질 때 — 걸린 시계를 모두 끈다(닫힘은 부르지 않는다) */
  dispose(): void {
    this.retry?.(); this.closer?.(); this.retry = this.closer = null;
    if (!this.finished) { this.finished = true; this.resolve({ ok: false, why: HANDOVER_TEXT.stopped }); }
  }
}
