/*
 * 화면 그림 한 장의 이진 모양 — 작업 서버 → 손님 기기, 웹소켓 이진 메시지(JSON + base64 보다 1/4 작고 풀 일이 없다).
 *   [0] 종류 1 = JPEG · [1..2] 폭 · [3..4] 높이(u16, 큰 끝) · [5..8] 차례 번호(u32, 1부터) · [9..] JPEG 바이트
 * 흐름 조절(작업 서버 scripts/agent-runner/remote/frame-gate.ts):
 *   기기는 받은 그림마다 {type:"ack", seq} 를 돌려준다. 확인 안 된 바이트가 64KB 를 넘으면 작업 서버는 새 그림을 보내지 않고
 *   가장 최근 한 장만 들고 있다가 확인이 오면 그것을 보낸다(중간 그림은 버림) — 느린 통신에서 화면이 몇 초씩 밀려 쌓이지 않는다.
 *   확인이 5초 안 오면 창을 비운다(확인 하나가 사라져도 멈추지 않게).
 * 화면이 안 보이면 기기가 {type:"view", on:false} — 그동안 0장. 다시 보이면 {type:"view", on:true} 와 함께 가장 최근 한 장부터.
 * 기기는 blob 주소를 최근 2개만 살려 둔다(지금 그림 · 바로 앞 그림 — 새 그림이 다 읽히기 전까지 앞 그림이 보인다).
 * 그림 바이트 · 번호는 어디에도 기록하지 않는다.
 */
export const FRAME_WIRE = { kind: 1, header: 9, windowBytes: 64 * 1024, ackTimeoutMs: 5000, maxSide: 8192, keepUrls: 2 } as const;
export type WireFrame = { width: number; height: number; seq: number; jpeg: Uint8Array };

export function encodeFrame(jpeg: Uint8Array, width: number, height: number, seq: number): Uint8Array {
  const out = new Uint8Array(FRAME_WIRE.header + jpeg.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, FRAME_WIRE.kind);
  view.setUint16(1, width);
  view.setUint16(3, height);
  view.setUint32(5, seq >>> 0);
  out.set(jpeg, FRAME_WIRE.header);
  return out;
}

/** 이진 메시지 한 개 → 그림. 모양이 틀리면(종류 · 크기 · 빈 JPEG) null */
export function readFrame(data: unknown): WireFrame | null {
  const bytes = data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : null;
  if (!bytes || bytes.length <= FRAME_WIRE.header) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== FRAME_WIRE.kind) return null;
  const width = view.getUint16(1), height = view.getUint16(3), seq = view.getUint32(5);
  if (!width || !height || width > FRAME_WIRE.maxSide || height > FRAME_WIRE.maxSide || !seq) return null;
  return { width, height, seq, jpeg: bytes.subarray(FRAME_WIRE.header) };
}
