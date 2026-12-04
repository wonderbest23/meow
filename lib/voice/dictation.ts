/*
 * 받아쓰기(입력창 🎤) — 말하면 입력창에 글로 들어간다. 보내는 것은 손님(보내기 원)이다.
 * 어느 길로 받아쓸지(pickDictation): 합성 미리보기의 시험 표시면 가짜(대본 한 문장 — 마이크 없는 화면 시험) → 브라우저 음성 인식이 되면 그것(돈 · 열쇠 없음)
 *   → 없으면 업체(lib/voice/providers 의 받아쓰기 업체가 연결됐을 때만) → 아무것도 없으면 단추를 그리지 않는다.
 * 단추 이름은 참고 앱 코드의 문자열 역할(명세 01 §2-5 사실: 받아쓰기 · 받아쓰기 중지 · 받아쓰기 취소)대로 — 받아쓰는 동안의 화면 모양은 '실측 대기'(명세 10 §12).
 * 글 합치기(dictationDraft): 받아쓰기를 시작할 때 입력창에 있던 글 뒤에 확정 글 · 진행 중 글을 띄어 붙인다. 취소하면 시작할 때의 글로 돌아간다.
 * 소리는 어디에도 남지 않는다 — 브라우저 인식은 기기(브라우저)가 처리하고, 이 파일은 글만 받는다.
 * 규칙 시험: scripts/talk-voice-phone.test.ts V2 · V3
 */
export type DictationKind = "browser" | "vendor" | "fake";
export type DictationFailure = "mic" | "unreachable" | "off";
export type DictationHandlers = { onText(final: string, interim: string): void; onEnd(failure: DictationFailure | null): void };
export type DictationSession = { stop(): void; cancel(): void };
export type DictationEngine = { kind: DictationKind; start(handlers: DictationHandlers): DictationSession };

type RecognitionResult = ArrayLike<{ transcript?: unknown }> & { isFinal?: boolean };
type RecognitionEvent = { resultIndex?: number; results?: ArrayLike<RecognitionResult> };
type Recognition = { lang: string; interimResults: boolean; continuous: boolean; onresult: ((event: RecognitionEvent) => void) | null; onerror: ((event: { error?: string }) => void) | null; onend: (() => void) | null; start(): void; stop(): void; abort?(): void };
export type RecognitionConstructor = new () => Recognition;
type DictationWindow = { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown } | null | undefined;

/** 브라우저 음성 인식 생성자 — 없으면 null */
export function recognitionOf(win: DictationWindow): RecognitionConstructor | null {
  const found = win?.SpeechRecognition ?? win?.webkitSpeechRecognition;
  return typeof found === "function" ? found as RecognitionConstructor : null;
}

export function pickDictation(input: { window: DictationWindow; vendorReady: boolean; preview: boolean }): DictationKind | null {
  if (input.preview) return "fake";
  if (recognitionOf(input.window)) return "browser";
  if (input.vendorReady) return "vendor";
  return null;
}

/** 입력창에 보일 글 — 시작할 때의 글 + 확정 글 + 진행 중 글(띄어 붙임) */
export function dictationDraft(base: string, final: string, interim: string): string {
  const said = [final, interim].map((part) => part.trim()).filter(Boolean).join(" ");
  if (!said) return base;
  const head = base.replace(/\s+$/, "");
  return head ? `${head} ${said}` : said;
}

const spoken = (result: RecognitionResult) => (typeof result?.[0]?.transcript === "string" ? String(result[0].transcript) : "");

/** 브라우저 음성 인식(한국어 · 진행 중 글 포함 · 계속 듣기). 손님이 멈출 때까지 듣고, 브라우저가 스스로 끊으면 다시 듣는다 */
export function browserDictation(Recognition: RecognitionConstructor): DictationEngine {
  return {
    kind: "browser",
    start(handlers) {
      const recognition = new Recognition();
      recognition.lang = "ko-KR"; recognition.interimResults = true; recognition.continuous = true;
      let finals = "", closed = false, failed: DictationFailure | null = null;
      recognition.onresult = (event) => {
        if (closed) return;
        let interim = "";
        const results = event.results ?? [];
        for (let index = event.resultIndex ?? 0; index < results.length; index++) {
          const text = spoken(results[index]);
          if (results[index]?.isFinal) finals = [finals, text.trim()].filter(Boolean).join(" ");
          else interim += text;
        }
        handlers.onText(finals, interim);
      };
      recognition.onerror = (event) => { if (event?.error === "no-speech" || event?.error === "aborted") return; failed = event?.error === "not-allowed" || event?.error === "service-not-allowed" || event?.error === "audio-capture" ? "mic" : "unreachable"; };
      recognition.onend = () => { if (!closed && !failed) { try { recognition.start(); return; } catch { /* 다시 듣지 못함 */ } } if (!closed) { closed = true; handlers.onEnd(failed); } };
      try { recognition.start(); } catch { closed = true; queueMicrotask(() => handlers.onEnd("mic")); }
      const close = (keep: boolean) => { if (closed) return; closed = true; try { if (keep) recognition.stop(); else (recognition.abort ?? recognition.stop).call(recognition); } catch { /* 이미 멈춤 */ } handlers.onEnd(null); };
      return { stop: () => close(true), cancel: () => close(false) };
    },
  };
}

/** 가짜 받아쓰기 — 합성 미리보기에서만. 마이크를 쓰지 않고 대본 한 문장을 몇 조각으로 흘린 뒤 끝난다 */
export const FAKE_DICTATION_SCRIPT = ["사업자등록", "사업자등록 하려면", "사업자등록 하려면 뭐가 필요해요?"];
export function fakeDictation(wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): DictationEngine {
  return {
    kind: "fake",
    start(handlers) {
      let closed = false;
      void (async () => {
        for (const [index, part] of FAKE_DICTATION_SCRIPT.entries()) {
          await wait(450);
          if (closed) return;
          const last = index === FAKE_DICTATION_SCRIPT.length - 1;
          handlers.onText(last ? part : "", last ? "" : part);
        }
        // 대본이 끝나면 손님이 멈춘 것처럼 끝낸다(화면 시험이 '받아쓰기'로 돌아온 것을 볼 수 있게)
        if (!closed) { closed = true; handlers.onEnd(null); }
      })();
      const close = () => { if (closed) return; closed = true; handlers.onEnd(null); };
      return { stop: close, cancel: close };
    },
  };
}

/** 업체 받아쓰기 — 자리만(lib/voice/providers/soniox.ts 가 연결되면 여기서 짧은 열쇠를 받아 웹소켓을 연다). 지금은 언제나 '꺼짐' */
export function vendorDictation(): DictationEngine {
  return { kind: "vendor", start(handlers) { queueMicrotask(() => handlers.onEnd("off")); return { stop() { /* 없음 */ }, cancel() { /* 없음 */ } }; } };
}

/*
 * 마이크 권한 — 참고 앱 실측(명세 10 §12-6): 🎤 를 누르면 앱 설명 없이 곧바로 기기의 마이크 권한 창, 처음 거절하면 아무 안내 없이 대화로 돌아오고,
 * '다시 묻지 않음'이 된 뒤에 누르면 시스템 대화창 모양의 안내(마이크가 꺼져 있다 · 설정에서 허용해 달라). 웹은 설정 화면을 열 수 없어 브라우저의 알림창(확인 하나)으로 같은 말을 한다.
 */
export const MIC_OFF_ALERT = "마이크가 꺼져 있어요\n\n받아쓰기를 쓰려면 설정에서 이 사이트의 마이크 사용을 허용해 주세요.";
export const DICTATION_LINES: Record<DictationFailure, string> = {
  mic: "마이크를 쓸 수 없어요. 설정에서 마이크 사용을 켜 주세요.",
  unreachable: "받아쓰기가 끊겼어요. 다시 눌러 주세요.",
  off: "받아쓰기는 아직 준비 중이에요.",
};
