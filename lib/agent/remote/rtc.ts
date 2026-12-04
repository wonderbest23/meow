import { channelAlive, realClock, type Cancel, type HandoverClock } from "./handover";

/*
 * 손님 기기의 실시간 영상(WebRTC) — 작업 서버가 hello 에 rtc:true 를 실었을 때만, 그림 칸(<video>)이 붙어 있을 때만 시작한다.
 *   start → (작업 서버의 제안 offer) → 답(answer) → 트랙을 <video playsinline muted autoplay> 에 → readyState ≥ 2 면 playing(작업 서버가 이 기기에 JPEG 를 그만 보냄)
 *   5초 안에 영상이 서지 않으면 stop — JPEG 길 그대로, 이 통로에서는 다시 시도하지 않는다(통로가 새로 붙으면 reset 후 한 번 더)
 *   60초마다 영상이 살아 있는지(srcObject · readyState ≥ 2 · 재생 중 — handover.ts channelAlive) — 죽었으면 stop → JPEG
 * 신호는 기존 입장권 통로로만(live.ts link.rtc). TURN 없음. 화면 그림 · SDP 는 어디에도 남기지 않는다.
 */
export const RTC_TIMING = { playWithinMs: 5_000, aliveCheckMs: 60_000, pollMs: 250, gatherMs: 1_000 } as const;
export type RtcClientMessage = { op: "start" | "answer" | "playing" | "stop"; sdp?: string };
export type RtcState = "idle" | "connecting" | "playing" | "off";
/** 브라우저 RTCPeerConnection 중 쓰는 것만 — 시험이 가짜로 갈아 끼운다 */
export type PeerLike = {
  ontrack: ((event: { streams: readonly unknown[]; track: unknown }) => void) | null;
  onicegatheringstatechange: (() => void) | null;
  iceGatheringState: string;
  localDescription: { sdp: string } | null;
  setRemoteDescription(desc: { type: "offer"; sdp: string }): Promise<void>;
  createAnswer(): Promise<{ type: string; sdp?: string }>;
  setLocalDescription(desc: unknown): Promise<void>;
  close(): void;
};
export type VideoLike = { srcObject: unknown; readyState: number; paused: boolean; play(): Promise<void> | void };
export type RtcEnv = { clock: HandoverClock; peer(): PeerLike; stream(track: unknown): unknown };
export type RtcClient = {
  /** 시작 — 그림 칸이 없거나 · 이미 했거나 · 이 연결에서 실패했으면 false */
  start(): boolean;
  offer(sdp: string): Promise<void>;
  /** 작업 서버가 닫음 — 꺼짐 · 상한 · 세션이 죽음이면 이 통로에서 다시 시도하지 않는다. turn: 사람 차례가 끝나서 닫음(다음 차례에 다시 시작할 수 있다) */
  closed(turn?: boolean): void;
  stop(): void;
  /** 그림 칸이 붙고 떨어질 때(펼친 카드 ↔ 전체 화면) — 같은 영상을 새 칸에 붙인다 */
  attach(video: VideoLike | null): void;
  /** 통로가 새로 붙음 — 서버 쪽 세션은 이미 닫혔다. 새 통로에서 한 번 더 시작할 수 있다 */
  reset(): void;
  /** 사람 차례가 끝남 — 작업 서버의 세션을 닫고(ffmpeg 를 놀리지 않게) 다음 차례에 다시 시작할 수 있게 둔다 */
  end(): void;
  dispose(): void;
  readonly state: RtcState;
};

const browserEnv = (): RtcEnv => ({
  clock: realClock,
  peer: () => new RTCPeerConnection({ iceServers: [] }) as unknown as PeerLike,
  stream: (track) => new MediaStream([track as MediaStreamTrack]),
});

export function createRtcClient(opts: { send(message: RtcClientMessage): void; onState(state: RtcState): void; env?: Partial<RtcEnv> }): RtcClient {
  const env = { ...(typeof window === "undefined" ? {} : browserEnv()), ...opts.env } as RtcEnv;
  let state: RtcState = "idle", failed = false, peer: PeerLike | null = null, stream: unknown = null, video: VideoLike | null = null;
  let poll: Cancel | null = null, deadline: Cancel | null = null, alive: Cancel | null = null;
  const set = (next: RtcState) => { if (state === next) return; state = next; opts.onState(next); };
  const clear = () => { poll?.(); poll = null; deadline?.(); deadline = null; alive?.(); alive = null; };
  const drop = () => { clear(); try { peer?.close(); } catch { /* 이미 닫힘 */ } peer = null; stream = null; if (video) video.srcObject = null; };
  const show = () => { if (!video || !stream) return; if (video.srcObject !== stream) video.srcObject = stream; void Promise.resolve(video.play()).catch(() => {}); };
  const fail = () => { if (state === "off" || state === "idle") return; opts.send({ op: "stop" }); failed = true; drop(); set("off"); };
  const watchAlive = () => {
    alive = env.clock.after(() => {
      alive = null;
      if (state !== "playing") return;
      // 그림 칸이 없으면(화면이 안 보임) 검사하지 않는다 — 다시 보일 때 붙인다
      if (video && !channelAlive({ kind: "video", hasStream: Boolean(video.srcObject), readyState: video.readyState, paused: video.paused }, env.clock.now())) { fail(); return; }
      watchAlive();
    }, RTC_TIMING.aliveCheckMs);
  };
  const check = () => {
    poll = env.clock.after(() => {
      poll = null;
      if (state !== "connecting") return;
      if (video && video.srcObject && video.readyState >= 2) { deadline?.(); deadline = null; opts.send({ op: "playing" }); set("playing"); watchAlive(); return; }
      check();
    }, RTC_TIMING.pollMs);
  };
  return {
    get state() { return state; },
    start() {
      if (failed || state !== "idle" || !video) return false;
      set("connecting");
      opts.send({ op: "start" });
      check();
      deadline = env.clock.after(() => { deadline = null; if (state === "connecting") fail(); }, RTC_TIMING.playWithinMs);
      return true;
    },
    async offer(sdp) {
      if (state !== "connecting" || peer) return;
      const pc = env.peer();
      peer = pc;
      pc.ontrack = (event) => { if (peer !== pc) return; stream = event.streams[0] ?? env.stream(event.track); show(); };
      try {
        await pc.setRemoteDescription({ type: "offer", sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        if (pc.iceGatheringState !== "complete") {
          await new Promise<void>((resolve) => { const stop = env.clock.after(resolve, RTC_TIMING.gatherMs); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === "complete") { stop(); resolve(); } }; });
        }
        if (peer !== pc || !pc.localDescription) return;
        opts.send({ op: "answer", sdp: pc.localDescription.sdp });
      } catch { if (peer === pc) fail(); }
    },
    closed(turn = false) { if (state === "idle" || state === "off") return; drop(); if (turn) { set("idle"); return; } failed = true; set("off"); },
    stop() { fail(); },
    attach(next) { video = next; show(); },
    reset() { drop(); failed = false; set("idle"); },
    end() { if (state === "connecting" || state === "playing") opts.send({ op: "stop" }); drop(); if (!failed) set("idle"); },
    dispose() { drop(); video = null; },
  };
}
