/*
 * 음성 대화의 세 가지 끼우는 자리 — 업체를 바꿔 끼워도 통화 상태 기계(lib/voice/session.ts)는 그대로다.
 *   전송(transport)      방을 만들고 입장 표를 발급한다. 소리가 오가는 길
 *   받아쓰기(transcriber) 소리 → 진행 중 글(partial) / 확정 글(final)
 *   말소리(speaker)       글 → 소리 조각
 * 자리마다 업체 이름표(VoiceVendor)가 붙는다. 열쇠(환경 변수)가 하나라도 없거나 연결 코드가 아직 없으면 그 자리는 '꺼짐'이고,
 * 한 자리라도 꺼져 있으면 음성 단추가 꺼진 것으로 나온다(lib/voice/config.ts — 오류를 내지 않는다).
 * 소리는 이 자리들 사이로만 흐른다. 저장 · 기록으로는 글만 나간다(session.ts 의 textOnly · scripts/voice-core.test.ts).
 */
export type VoiceSlot = "transport" | "transcriber" | "speaker";

/** 업체 이름표 — 무엇을 하는 업체인지, 어떤 열쇠 이름이 필요한지, 연결 코드가 들어 있는지 */
export type VoiceVendor = {
  id: string;
  slot: VoiceSlot;
  /** 화면 · 보고서에 적는 이름 */
  label: string;
  /** 필요한 환경 변수 이름(값은 다루지 않는다) */
  keys: readonly string[];
  /** 연결 코드가 들어 있는지 — false 면 열쇠가 있어도 꺼짐(자리만 있다) */
  wired: boolean;
  /** 공식 문서 주소(연결 방식을 확인한 곳) */
  docs: string;
};

/** 소리 조각. 길이만 볼 수 있고, 글 · 기록으로 바꾸지 않는다 */
export type VoiceAudio = Uint8Array;

/** 입장 표 — 손님 기기가 방에 들어갈 때 쓴다. 짧게 살고 저장하지 않는다 */
export type VoiceTicket = { url: string; room: string; identity: string; token: string; expiresAt: number };

/** 연결 실패의 종류 — 손님에게 보이는 말은 call-end-reason.ts 의 표(CALL_END_LINES)가 정한다(업체가 준 문장은 보이지 않는다) */
/** timeout — 기기 쪽 연결이 시간 제한(lib/voice/session.ts VOICE_CONNECT_LIMIT_MS) 안에 끝나지 않았다(마이크 권한 창에 답하지 않음 등). 서버는 이 값을 내지 않는다 */
export type VoiceFailure = "off" | "unreachable" | "starting" | "mic" | "refused" | "timeout";
export class VoiceError extends Error {
  constructor(readonly failure: VoiceFailure) { super(failure); }
}

export type VoiceTransport = {
  vendor: VoiceVendor;
  /** 방을 만들고(없으면) 입장 표를 준다. 실패는 VoiceError 로 */
  join(input: { callId: string; identity: string }): Promise<VoiceTicket>;
  /** 방에서 나간다. 여러 번 불러도 된다 */
  leave(callId: string): Promise<void>;
};

export type VoiceTranscript = { kind: "partial" | "final"; text: string };
export type VoiceTranscriberStream = {
  /** 마이크에서 온 소리 조각 */
  push(audio: VoiceAudio): void;
  close(): Promise<void>;
};
export type VoiceTranscriber = {
  vendor: VoiceVendor;
  open(handlers: { onTranscript(event: VoiceTranscript): void; onError(error: VoiceError): void }): Promise<VoiceTranscriberStream>;
};

export type VoiceSpeaker = {
  vendor: VoiceVendor;
  /** 문장 하나를 소리 조각으로. signal 이 끊기면 멈춘다 */
  speak(text: string, signal: AbortSignal): AsyncIterable<VoiceAudio>;
};

/** 소리가 나가는 곳(스피커 · 방). flush 는 아직 나오지 않은 조각을 버린다(끼어들기) */
export type VoiceSink = { play(audio: VoiceAudio): void; flush(): void };

export type VoiceProviders = { transport: VoiceTransport; transcriber: VoiceTranscriber; speaker: VoiceSpeaker };
