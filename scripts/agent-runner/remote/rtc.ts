import { spawn, type ChildProcess } from "node:child_process";
import dgram from "node:dgram";

/*
 * 실시간 영상(WebRTC) 세션 — 손님 기기 하나에 하나. 기본 꺼짐(AGENT_LIVE_WEBRTC=1 일 때만), 안 서면 기기가 JPEG 길(frame-gate.ts)을 그대로 쓴다.
 *   서버 크롬의 화면 중계 JPEG → ffmpeg(표준 입력, x264 baseline · ultrafast · zerolatency · B 0 · 2초마다 키프레임) → RTP(127.0.0.1 UDP)
 *   → werift(순수 JS WebRTC — 작업 서버 한 파일에 묶인다) H.264 트랙 → 손님 기기 <video>
 * 신호(offer · answer)는 기존 입장권 통로(웹소켓)로만 오간다(core.ts). TURN 없음 — 손님 기기가 작업 서버의 UDP 포트(AGENT_RTC_PORTS, 기본 50000-50019)로 직접 붙는다.
 * Lightsail 은 공인 IP 가 1:1 NAT 라 AGENT_RTC_PUBLIC_IP 를 후보에 더한다(포트는 컨테이너와 같은 번호로 열어 둔다 — compose.yml).
 * CPU: 초당 30장 상한 · 그림은 바뀔 때만(크롬이 바뀔 때만 준다) + 1초 동안 없으면 마지막 그림을 한 번 더(키프레임이 끊기지 않게) · 화면이 안 보이면 쉼.
 * 기록 0: SDP · 후보 · 그림 · ffmpeg 출력은 어디에도 쓰지 않는다(ffmpeg 출력은 버린다).
 * 왜 werift 인가(2026-12-04 같은 조건 비교 — ffmpeg 412×640 30fps → RTP → 라이브러리 → 창 없는 크롬): node-datachannel 0.32 는 영상까지 276~1199ms · CPU 1.5%,
 *   werift 0.22 는 543~763ms · CPU 2.5~2.9% 로 둘 다 30fps. 차이는 ffmpeg 에 비해 작고, werift 는 순수 JS 라 작업 서버 한 파일에 묶여(이미지에 네이티브 모듈 없음 ·
 *   사이트 CI 설치 걱정 없음) 포트 범위(icePortRange) · 공인 IP 후보(iceAdditionalHostAddresses)를 SDP 를 고치지 않고 정할 수 있다.
 */
export const RTC_LIMITS = { maxFps: 30, keyframeSec: 2, idleRefeedMs: 1000, answerMax: 7_000, maxPorts: 100, gatherMs: 3000, stdinMaxBytes: 512 * 1024 } as const;
export type RtcConfig = { enabled: boolean; publicIp: string | null; ports: [number, number]; /** 꺼진 까닭 — 칸 이름만(값은 싣지 않는다) */ why?: "AGENT_RTC_PUBLIC_IP" | "AGENT_RTC_PORTS" };
export type RtcSession = { push(frame: { data: string }): void; answer(sdp: string): Promise<void>; /** 화면이 보이는가 — 안 보이면 그림을 넣지 않는다 */ active(on: boolean): void; close(): void };
/** onClose: 세션이 스스로 끝남(ffmpeg 끝 · 연결 실패) 또는 close() — core 가 기기에 알리고 JPEG 로 돌린다 */
export type RtcFactory = (input: { onOffer(sdp: string): void; onClose(): void }) => RtcSession;

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
export function readRtcConfig(env: Record<string, string | undefined>): RtcConfig {
  const config: RtcConfig = { enabled: env.AGENT_LIVE_WEBRTC === "1", publicIp: null, ports: [50000, 50019] };
  const ip = env.AGENT_RTC_PUBLIC_IP?.trim();
  if (ip) { if (!IPV4.test(ip)) return { ...config, enabled: false, why: "AGENT_RTC_PUBLIC_IP" }; config.publicIp = ip; }
  const range = env.AGENT_RTC_PORTS?.trim();
  if (range) {
    const match = /^(\d{4,5})-(\d{4,5})$/.exec(range);
    const low = match ? Number(match[1]) : NaN, high = match ? Number(match[2]) : NaN;
    if (!match || low < 1024 || high > 65535 || high < low || high - low + 1 > RTC_LIMITS.maxPorts) return { ...config, enabled: false, why: "AGENT_RTC_PORTS" };
    config.ports = [low, high];
  }
  return config;
}

/** ffmpeg 에 넣는 한 장 — 여러 장 MIME 한 칸(길이를 적어 ffmpeg 가 다음 장을 기다리지 않는다) */
export function mjpegPart(jpeg: Buffer): Buffer {
  return Buffer.concat([Buffer.from(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`), jpeg, Buffer.from("\r\n")]);
}

/** ffmpeg 실행 인자 — 표준 입력의 JPEG(여러 장 MIME) → H.264(baseline) RTP → 127.0.0.1:<port> */
export function ffmpegArgs(rtpPort: number): string[] {
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin",
    // 입력을 미리 재 보지 않는다 — 기본값이면 몇 초 모아 잰 뒤에야 내보낸다(첫 화면 4초, 2026-12-04 이 Mac 실측)
    "-fflags", "nobuffer", "-analyzeduration", "0", "-probesize", "32",
    // 입력은 여러 장 MIME(장마다 길이를 적는다 — mjpegPart). JPEG 를 그냥 이어 붙이면 ffmpeg 가 한 장의 끝을 다음 장들을 보고서야 알아
    // 늘 2장 늦게 내보낸다(가만한 화면에서 바뀐 한 장이 다음 변화까지 묶임 — 실측 1,507ms). 길이를 적으면 0장
    "-f", "mpjpeg", "-c:v", "mjpeg", "-threads", "1", "-use_wallclock_as_timestamps", "1", "-i", "-",
    "-an", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
    "-c:v", "libx264", "-profile:v", "baseline", "-preset", "ultrafast", "-tune", "zerolatency", "-bf", "0", "-pix_fmt", "yuv420p",
    "-fps_mode", "passthrough", "-force_key_frames", `expr:gte(t,n_forced*${RTC_LIMITS.keyframeSec})`,
    // 키프레임마다 SPS · PPS 를 함께 — RTP 로 내보내면 이 머리가 영상 밖(SDP)으로만 가서, 기기가 첫 키프레임을 못 푼다
    "-bsf:v", "dump_extra=freq=keyframe",
    "-f", "rtp", "-payload_type", "96", `rtp://127.0.0.1:${rtpPort}?pkt_size=1200`,
  ];
}

/**
 * werift 는 STUN 서버를 비워 두어도 구글 STUN(stun.l.google.com)에 대신 묻는다(werift 0.22.9 ice.js — 끄는 설정이 없다).
 * 후보를 모으기 전(setLocalDescription 전)에 ICE 연결의 STUN 주소를 지워 밖으로 묻지 않게 한다 — 2026-12-04 컨테이너에서 확인: 지우기 전에는 이 Mac 공인 IP 후보가 섞였다
 */
export function noOutsideStun(peer: unknown): number {
  let cleared = 0;
  for (const transport of (peer as { iceTransports?: Array<{ connection?: { stunServer?: unknown } }> }).iceTransports ?? []) {
    if (transport.connection) { transport.connection.stunServer = undefined; cleared++; }
  }
  return cleared;
}

export function createRtcFactory(config: RtcConfig, opts: { ffmpeg?: string } = {}): RtcFactory | null {
  if (!config.enabled) return null;
  return ({ onOffer, onClose }) => {
    let closed = false, active = true, last: Buffer | null = null, lastAt = 0;
    let ffmpeg: ChildProcess | null = null, udp: dgram.Socket | null = null, pc: { close(): Promise<void> | void; setRemoteDescription(desc: { type: "answer"; sdp: string }): Promise<unknown> } | null = null;
    let flush: ReturnType<typeof setTimeout> | null = null;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(idle); if (flush) clearTimeout(flush);
      try { ffmpeg?.kill("SIGKILL"); } catch { /* 이미 끝남 */ }
      try { udp?.close(); } catch { /* 이미 닫힘 */ }
      void Promise.resolve(pc?.close()).catch(() => {});
      onClose();
    };
    const write = (jpeg: Buffer) => {
      const input = ffmpeg?.stdin;
      if (closed || !input?.writable) return;
      lastAt = Date.now();
      if (input.writableLength > RTC_LIMITS.stdinMaxBytes) return; // ffmpeg 가 밀리면 버린다(다음 그림이 곧 온다)
      input.write(mjpegPart(jpeg));
    };
    // 1초 동안 그림이 없으면 마지막 그림을 한 번 더 — 2초 키프레임이 끊기지 않게(늦게 붙은 기기 · 잃은 조각)
    const idle = setInterval(() => { if (active && last && Date.now() - lastAt >= RTC_LIMITS.idleRefeedMs) write(last); }, RTC_LIMITS.idleRefeedMs);
    idle.unref?.();
    void (async () => {
      const { RTCPeerConnection, MediaStreamTrack, RTCRtpCodecParameters } = await import("werift");
      if (closed) return; // 불러오는 사이에 닫힘 — 아무것도 만들지 않는다
      const socket = dgram.createSocket("udp4");
      udp = socket;
      await new Promise<void>((resolve, reject) => { socket.once("error", reject); socket.bind(0, "127.0.0.1", () => resolve()); });
      const peer = new RTCPeerConnection({
        codecs: { audio: [], video: [new RTCRtpCodecParameters({ mimeType: "video/H264", clockRate: 90000, rtcpFeedback: [{ type: "nack" }, { type: "nack", parameter: "pli" }], parameters: "profile-level-id=42e01f;packetization-mode=1;level-asymmetry-allowed=1" })] },
        // STUN · TURN 없음 — 작업 서버는 밖으로 묻지 않고, 공인 IP 는 AGENT_RTC_PUBLIC_IP 로 직접 알린다(아래 noOutsideStun)
        iceServers: [], icePortRange: config.ports, iceUseIpv6: false,
        ...(config.publicIp ? { iceAdditionalHostAddresses: [config.publicIp] } : {}),
      });
      pc = peer;
      if (closed) { void peer.close(); try { socket.close(); } catch { /* 이미 닫힘 */ } return; }
      const track = new MediaStreamTrack({ kind: "video" });
      peer.addTransceiver(track, { direction: "sendonly" });
      noOutsideStun(peer);
      socket.on("message", (rtp) => { if (!closed) track.writeRtp(rtp); });
      // ffmpeg 는 기기와 이어진 뒤에 띄운다 — 첫 그림이 곧 키프레임이라 기기가 바로 푼다(먼저 띄우면 다음 키프레임까지 기다린다)
      const encode = () => {
        if (closed || ffmpeg) return;
        const child = spawn(opts.ffmpeg ?? "ffmpeg", ffmpegArgs(socket.address().port), { stdio: ["pipe", "ignore", "ignore"] });
        ffmpeg = child;
        child.on("exit", close); child.on("error", close); child.stdin?.on("error", close);
        // 첫 장은 ffmpeg 가 입력을 알아보는 데 쓰고 내보내지 않는다(실측) — 마지막 화면을 두 번 넣는다
        if (last && active) { write(last); write(last); }
      };
      peer.connectionStateChange.subscribe((state) => { if (state === "connected") encode(); else if (state === "failed" || state === "closed") close(); });
      await peer.setLocalDescription(await peer.createOffer());
      if (peer.iceGatheringState !== "complete") {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, RTC_LIMITS.gatherMs);
          peer.iceGatheringStateChange.subscribe((state) => { if (state === "complete") { clearTimeout(timer); resolve(); } });
        });
      }
      if (closed || !peer.localDescription) return;
      onOffer(peer.localDescription.sdp);
    })().catch(close);
    return {
      push(frame) {
        if (closed) return;
        last = Buffer.from(frame.data, "base64");
        if (!active) return;
        const gap = 1000 / RTC_LIMITS.maxFps, wait = lastAt + gap - Date.now();
        if (wait <= 0) { write(last); return; }
        if (!flush) flush = setTimeout(() => { flush = null; if (last && active) write(last); }, wait); // 초당 30장 — 사이에 온 그림은 가장 최근 것만
      },
      async answer(sdp) { if (!closed && pc) await pc.setRemoteDescription({ type: "answer", sdp }); },
      active(on) { active = on; if (on && last) write(last); },
      close,
    };
  };
}
