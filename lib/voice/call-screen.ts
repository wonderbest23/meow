import type { VoiceState } from "./session";
import type { VoiceFailure } from "./types";

/*
 * 음성 대화 화면의 동작 여섯 — 참고 앱 코드 사실(명세 04 166줄, vocabulary.json): enter_voice_call(with_video) · hang_up_call · toggle_call_mute ·
 * toggle_call_speaker · minimize_call · expand_call. 화면 상태는 이 표 하나(callScreenStep)로만 바뀐다 — 통화 상태 기계(lib/voice/session.ts)는 그대로 쓰고,
 * 화면은 그 상태를 phaseOf 로 옮겨 그린다.
 * 상태 글은 앱 코드 문자열 그대로(23-앱코드값 C-10, J/uhd.java · J/px1.java): "연결 중…" · "통화 중" · "음소거됨" · "통화 종료" · "통화를 연결할 수 없어요".
 * 스위치 TALK_VOICE_CALL_ENABLED="1"(기본 꺼짐) + 음성 스위치(TALK_VOICE_ENABLED) + 운영자. 규칙 시험: scripts/voice-call-screen.test.ts
 */
export const VOICE_CALL_ENV = "TALK_VOICE_CALL_ENABLED";
export const voiceCallEnabled = (env: Record<string, string | undefined> = process.env) => env[VOICE_CALL_ENV] === "1";

export const CALL_SCREEN_ACTIONS = ["enter_voice_call", "hang_up_call", "toggle_call_mute", "toggle_call_speaker", "minimize_call", "expand_call"] as const;
export type CallScreenActionKind = (typeof CALL_SCREEN_ACTIONS)[number];
export type CallScreenAction = { kind: "enter_voice_call"; with_video?: boolean } | { kind: Exclude<CallScreenActionKind, "enter_voice_call"> };

export type CallPhase = "idle" | "connecting" | "live" | "ended" | "failed";
export type CallScreen = {
  /** 화면이 떠 있는지(통화 중이거나 끝난 글을 잠깐 보이는 동안) */ open: boolean;
  /** 작게 접어 위 막대(callBar)로 — 대화 화면이 다시 보인다 */ minimized: boolean;
  muted: boolean;
  /** 스피커 — 켜면 크게, 끄면 귀에 대고 듣는 크기(웹은 수화기 전환이 없어 소리 크기로 대입) */ speaker: boolean;
  /** 영상으로 시작했는지 — 칸은 받되 영상 전송은 업체(#598) 연결 뒤. 지금은 소리만 */ video: boolean;
  phase: CallPhase;
  /** 통화가 이어진 시각(경과 시간 초시계) */ liveAt: number | null;
};
export const CALL_IDLE: CallScreen = { open: false, minimized: false, muted: false, speaker: true, video: false, phase: "idle", liveAt: null };

/** 동작 하나 → 다음 화면. 할 수 없는 때의 동작은 그대로 둔다(끝난 통화에서 음소거 · 통화 전 접기 등) */
export function callScreenStep(screen: CallScreen, action: CallScreenAction): CallScreen {
  const inCall = screen.phase === "connecting" || screen.phase === "live";
  switch (action.kind) {
    case "enter_voice_call": return inCall ? (screen.minimized ? { ...screen, minimized: false } : screen) : { ...CALL_IDLE, open: true, phase: "connecting", video: action.with_video === true };
    case "hang_up_call": return inCall ? { ...screen, phase: "ended", minimized: false } : screen.open ? { ...CALL_IDLE } : screen;
    case "toggle_call_mute": return inCall ? { ...screen, muted: !screen.muted } : screen;
    case "toggle_call_speaker": return inCall ? { ...screen, speaker: !screen.speaker } : screen;
    case "minimize_call": return inCall && !screen.minimized ? { ...screen, minimized: true } : screen;
    case "expand_call": return screen.minimized ? { ...screen, minimized: false } : screen;
  }
}

/** 통화 상태 기계의 상태 → 화면 단계. 듣기 · 생각 · 말하기는 모두 '통화 중' */
export function phaseOf(state: VoiceState, failure: VoiceFailure | null): CallPhase {
  if (state === "ready") return "idle";
  if (state === "connecting") return "connecting";
  if (state === "ended") return failure ? "failed" : "ended";
  return "live";
}
/** 상태 기계가 바뀌었을 때 화면에 옮긴다 — 손님이 이미 끊은 화면(ended)은 되살리지 않는다 */
export function followSession(screen: CallScreen, phase: CallPhase, now: number): CallScreen {
  if (!screen.open || screen.phase === phase || phase === "idle") return screen;
  if (screen.phase === "ended" || screen.phase === "failed") return screen;
  return { ...screen, phase, minimized: phase === "live" ? screen.minimized : false, liveAt: phase === "live" ? screen.liveAt ?? now : screen.liveAt };
}

/** 끝난 화면을 저절로 닫는 시간 — 손님이 끊은 '통화 종료'만 잠깐 보이고 닫는다. 실패(failed)는 까닭 한 줄을 읽도록 손님이 닫을 때까지 둔다(scripts/rule-call-end-says-why.test.ts) */
export const CALL_ENDED_CLOSE_MS = 1500;
export function autoCloseMs(phase: CallPhase): number | null {
  return phase === "ended" ? CALL_ENDED_CLOSE_MS : null;
}

/** 대입: 23-앱코드값 C-10 '통화 알림 · 상태 글' [코드 그대로] */
export const CALL_STATUS = { connecting: "연결 중…", live: "통화 중", muted: "음소거됨", ended: "통화 종료", failed: "통화를 연결할 수 없어요" } as const;
export function callStatusText(screen: CallScreen): string {
  if (screen.phase === "idle") return "";
  if (screen.phase === "live" && screen.muted) return CALL_STATUS.muted;
  return CALL_STATUS[screen.phase];
}
/** 통화 시간 초시계(명세 04 165줄 — 연결되면 경과 시간) — 0:05 · 12:03 · 1:02:03 */
export function elapsedLabel(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
/** 단추 이름(낭독) — 상태를 반영한다 */
export const CALL_BUTTONS = {
  enter: "음성 대화", hangUp: "통화 끊기", minimize: "작게 보기", expand: "통화 화면 열기",
  mute: (muted: boolean) => (muted ? "음소거 해제" : "음소거"), speaker: (on: boolean) => (on ? "스피커 끄기" : "스피커 켜기"),
} as const;
/** 스피커 끔 = 귀에 대고 듣는 크기 — 웹에는 수화기 전환이 없다(대입) */
export const speakerVolume = (speaker: boolean) => (speaker ? 1 : 0.35);
