import { encodeFrame, FRAME_WIRE } from "../../../lib/agent/remote/frame-wire";

/*
 * 손님 기기 하나의 화면 그림 문 — 이진 그림(lib/agent/remote/frame-wire.ts)을 받는 기기에만 쓴다(예전 기기는 JSON 그대로, main.ts).
 *   보냄: 화면이 켜져 있고 · 확인 안 된 바이트 + 이 그림이 64KB 이하(또는 확인 안 된 것이 하나도 없음)
 *   못 보내면 가장 최근 한 장만 든다 — 확인이 오면 · 5초 동안 확인이 없어 창을 비우면 · 화면을 다시 켜면 그 한 장을 보낸다
 *   확인 {seq} 는 그 번호까지 한꺼번에 푼다. 보낸 적 없는 번호 · 숫자가 아닌 것은 무시한다
 * 그림 바이트 · 번호는 기록하지 않는다.
 */
export type GateFrame = { data: string; width: number; height: number };
export type GateClock = { now(): number; after(fn: () => void, ms: number): () => void };
export type FrameGate = { offer(frame: GateFrame): void; ack(seq: unknown): void; view(on: boolean): void; readonly viewing: boolean; readonly inflightBytes: number; dispose(): void };

export function createFrameGate(input: { send(bytes: Uint8Array): void; clock: GateClock; viewing: boolean }): FrameGate {
  let viewing = input.viewing, seq = 0, disposed = false;
  let latest: GateFrame | null = null, dirty = false;
  let flight: Array<{ seq: number; bytes: number; at: number }> = [];
  let timer: (() => void) | null = null;
  const inflight = () => flight.reduce((sum, item) => sum + item.bytes, 0);
  const arm = () => {
    timer?.(); timer = null;
    if (disposed || !flight.length) return;
    const wait = Math.max(flight[0].at + FRAME_WIRE.ackTimeoutMs - input.clock.now(), 0);
    timer = input.clock.after(() => { timer = null; flight = []; pump(); }, wait);
  };
  const pump = () => {
    if (disposed || !viewing || !dirty || !latest) return;
    const size = Math.floor((latest.data.length * 3) / 4);
    if (flight.length && inflight() + size > FRAME_WIRE.windowBytes) return;
    const frame = latest; dirty = false;
    seq = seq >= 0xffffffff ? 1 : seq + 1;
    const bytes = encodeFrame(Buffer.from(frame.data, "base64"), frame.width, frame.height, seq);
    flight.push({ seq, bytes: bytes.length, at: input.clock.now() });
    if (flight.length === 1) arm();
    input.send(bytes);
  };
  return {
    offer(frame) { latest = frame; dirty = true; pump(); },
    ack(raw) {
      if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > seq) return;
      const before = flight.length;
      flight = flight.filter((item) => item.seq > raw);
      if (flight.length === before) return;
      arm(); pump();
    },
    view(on) {
      if (on === viewing) return;
      viewing = on;
      if (on && latest) { dirty = true; pump(); }
    },
    get viewing() { return viewing; },
    get inflightBytes() { return inflight(); },
    dispose() { disposed = true; timer?.(); timer = null; flight = []; latest = null; },
  };
}
