/*
 * 받아쓰기(입력창 🎤) — 말하면 입력창에 글로 들어간다. 보내는 것은 손님(보내기 원)이다.
 * 어느 길로 받아쓸지(pickDictation): 합성 미리보기의 시험 표시면 가짜(대본 한 문장 — 마이크 없는 화면 시험) → 브라우저 음성 인식이 되면 그것(돈 · 열쇠 없음)
 *   → 없으면 업체(lib/voice/providers 의 받아쓰기 업체가 연결됐을 때만) → 아무것도 없으면 단추를 그리지 않는다.
 * 받아쓰는 동안의 화면은 설치된 Claude 앱의 받아쓰기 줄을 따른다(lib/talk/measured-voice.json dictation, 2026-12-25 사장님: "검증된 방법을 그대로 넣자") — 상태와 보일 말은 dictationView 한 곳.
 * 글 합치기(dictationDraft): 받아쓰기를 시작할 때 입력창에 있던 글 뒤에 확정 글 · 진행 중 글을 띄어 붙인다. 취소하면 시작할 때의 글로 돌아간다.
 * 소리는 어디에도 남지 않는다 — 브라우저 인식은 기기(브라우저)가 처리하고, 이 파일은 글만 받는다.
 * 규칙 시험: scripts/rule-dictation-bar.test.ts · scripts/talk-voice-phone.test.ts V2 · V3
 */
export type DictationKind = "browser" | "vendor" | "fake";
/** mic = 손님이 권한 창에서 거절(조용히 닫는다) · service = 기기의 음성 인식이 꺼짐 · capture = 마이크가 소리를 못 줌 · unreachable = 끊김 · off = 준비 중 */
export type DictationFailure = "mic" | "service" | "capture" | "unreachable" | "off";
/** onStart = 마이크가 열려 듣기 시작(한 번) · onHeard = 말소리가 들림(파형이 움직일 때마다) */
export type DictationHandlers = { onStart?(): void; onHeard?(): void; onText(final: string, interim: string): void; onEnd(failure: DictationFailure | null): void };
export type DictationSession = { stop(): void; cancel(): void };
export type DictationEngine = { kind: DictationKind; start(handlers: DictationHandlers): DictationSession };

/** ✓ 를 누른 뒤 마지막 말이 확정되기를 기다리는 가장 긴 시간 */
export const DICTATION_FINISH_MS = 1500;
/** 듣기 시작하고 이만큼 말소리가 없으면 '말소리가 안 들려요' */
export const DICTATION_QUIET_MS = 5000;
/** 이만큼 새 말이 없으면 스스로 멈춘다(들은 말은 남는다) — Claude Code 공식 문서의 받아쓰기 자동 멈춤 60초와 같다 */
export const DICTATION_IDLE_MS = 60_000;
export type DictationPhase = "opening" | "listening" | "finishing";
/** 받아쓰기 줄에 보일 것 — wave = 파형을 그림(아니면 line 을 글로) · line = 화면 읽기에도 읽히는 상태 한 줄 */
export function dictationView(phase: DictationPhase, sound: { hearing: boolean; quiet: boolean }): { line: string; wave: boolean } {
  if (phase === "opening") return { line: "마이크 여는 중", wave: false };
  if (phase === "finishing") return { line: "글로 옮기는 중", wave: false };
  return sound.quiet && !sound.hearing ? { line: "말소리가 안 들려요", wave: false } : { line: "듣고 있어요", wave: true };
}

type RecognitionResult = ArrayLike<{ transcript?: unknown; confidence?: unknown }> & { isFinal?: boolean };
type RecognitionEvent = { resultIndex?: number; results?: ArrayLike<RecognitionResult> };
type Recognition = { lang: string; interimResults: boolean; continuous: boolean; onresult: ((event: RecognitionEvent) => void) | null; onerror: ((event: { error?: string }) => void) | null; onend: (() => void) | null; onstart?: (() => void) | null; onaudiostart?: (() => void) | null; onspeechstart?: (() => void) | null; start(): void; stop(): void; abort?(): void };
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

const REFUSED: Record<string, DictationFailure> = { "not-allowed": "mic", "service-not-allowed": "service", "audio-capture": "capture" };
type DictationClock = { set(run: () => void, ms: number): number; clear(id: number): void };
const realClock: DictationClock = { set: (run, ms) => setTimeout(run, ms) as unknown as number, clear: (id) => clearTimeout(id) };

/**
 * 브라우저 음성 인식(한국어 · 진행 중 글 포함 · 계속 듣기). 손님이 멈출 때까지 듣고, 브라우저가 스스로 끊으면 이어서 듣는다.
 * stop 은 마지막 말이 확정되기를 기다렸다가(DICTATION_FINISH_MS 안) 끝내고, cancel 은 곧바로 끝낸다. onEnd 는 언제나 한 번.
 */
export function browserDictation(Recognition: RecognitionConstructor, clock: DictationClock = realClock): DictationEngine {
  return {
    kind: "browser",
    start(handlers) {
      const recognition = new Recognition();
      recognition.lang = "ko-KR"; recognition.interimResults = true; recognition.continuous = true;
      const finals: { text: string; growing: boolean }[] = [];
      let started = false, stopping = false, closed = false, failed: DictationFailure | null = null, idle = 0, finish = 0;
      const said = () => finals.map((part) => part.text).join(" ");
      const end = (failure: DictationFailure | null) => { if (closed) return; closed = true; clock.clear(idle); clock.clear(finish); handlers.onEnd(failure); };
      const stop = () => { if (closed || stopping) return; stopping = true; clock.clear(idle); finish = clock.set(() => end(null), DICTATION_FINISH_MS); try { recognition.stop(); } catch { end(null); } };
      const wait = () => { clock.clear(idle); if (!stopping) idle = clock.set(stop, DICTATION_IDLE_MS); };
      const begun = () => { if (closed || started) return; started = true; wait(); handlers.onStart?.(); };
      recognition.onstart = begun; recognition.onaudiostart = begun;
      recognition.onspeechstart = () => { if (!closed) handlers.onHeard?.(); };
      recognition.onresult = (event) => {
        if (closed) return;
        begun(); wait(); handlers.onHeard?.();
        let interim = "";
        const results = event.results ?? [];
        for (let index = event.resultIndex ?? 0; index < results.length; index++) {
          const text = spoken(results[index]);
          if (!results[index]?.isFinal) { interim += text; continue; }
          // 안드로이드 크롬은 자라는 말을 확신도 0 으로 거듭 '확정'한다 — 앞 조각을 품은 새 조각은 바꿔 넣는다(이어 붙이면 말이 겹쳐 쌓인다)
          const growing = results[index]?.[0]?.confidence === 0, last = finals.at(-1), part = text.trim();
          if (!part) continue;
          if (growing && last?.growing && part.startsWith(last.text)) finals.pop();
          finals.push({ text: part, growing });
        }
        handlers.onText(said(), interim);
      };
      recognition.onerror = (event) => { if (event?.error === "no-speech" || event?.error === "aborted") return; failed = REFUSED[event?.error ?? ""] ?? "unreachable"; };
      recognition.onend = () => { if (closed) return; if (!stopping && !failed) { try { recognition.start(); return; } catch { /* 다시 듣지 못함 */ } } end(stopping ? null : failed); };
      try { recognition.start(); } catch { queueMicrotask(() => end("capture")); }
      return { stop, cancel: () => { if (closed) return; end(null); try { (recognition.abort ?? recognition.stop).call(recognition); } catch { /* 이미 멈춤 */ } } };
    },
  };
}

/** 가짜 받아쓰기 — 합성 미리보기에서만. 마이크를 쓰지 않고 대본 한 문장을 몇 조각으로 흘린다. 진짜처럼 손님이 ✓ · ✕ 를 누를 때까지 듣는다 */
export const FAKE_DICTATION_SCRIPT = ["사업자등록", "사업자등록 하려면", "사업자등록 하려면 뭐가 필요해요?"];
export function fakeDictation(wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): DictationEngine {
  return {
    kind: "fake",
    start(handlers) {
      let closed = false;
      void (async () => {
        await wait(150);
        if (closed) return;
        handlers.onStart?.();
        for (const [index, part] of FAKE_DICTATION_SCRIPT.entries()) {
          await wait(450);
          if (closed) return;
          const last = index === FAKE_DICTATION_SCRIPT.length - 1;
          handlers.onHeard?.();
          handlers.onText(last ? part : "", last ? "" : part);
        }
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
  service: "받아쓰기가 꺼져 있어요. 휴대폰 설정에서 음성 인식과 받아쓰기를 켜 주세요.",
  capture: "마이크 소리가 안 들어와요. 마이크를 쓰는 다른 앱을 닫고 다시 눌러 주세요.",
  unreachable: "받아쓰기가 끊겼어요. 다시 눌러 주세요.",
  off: "받아쓰기는 아직 준비 중이에요.",
};
