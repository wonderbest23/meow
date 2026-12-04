import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALL_BUTTONS, CALL_IDLE, CALL_SCREEN_ACTIONS, CALL_STATUS, callScreenStep, callStatusText, elapsedLabel, followSession, phaseOf, speakerVolume, voiceCallEnabled, VOICE_CALL_ENV, type CallScreen, type CallScreenAction } from "../lib/voice/call-screen";
import { createBrowserSpeaker } from "../lib/voice/browser";

/*
 * 음성 대화 화면의 동작 여섯(명세 04 166줄) — 화면 상태는 표 하나로만 바뀐다. 규칙:
 *   (a) 동작 이름은 참고 앱 동작 그대로 여섯, 하나도 빠지지 않고 화면에 단추(data-call-action)가 있다
 *   (b) 어떤 순서로 눌러도 화면은 말이 되는 상태다(끝난 통화에 음소거 · 접힌 채로 끝남 · 통화 전 접기 없음)
 *   (c) 상태 글은 앱 코드 문자열 그대로(23 C-10) — 음소거면 '음소거됨'
 *   (d) 스위치 기본 꺼짐 · 운영자 + 음성 스위치 위에서만, 들어가는 자리는 빈 칸의 검정 원
 *   (e) 손님이 끊은 화면을 상태 기계가 되살리지 않는다
 */
let passed = 0;
const rule = async (name: string, body: () => void | Promise<void>) => { await body(); passed += 1; console.log(`  ✓ ${name}`); };
const read = (path: string) => readFileSync(path, "utf8");

async function main() {
  await rule("(a) 동작 여섯 — 이름 그대로 · 화면에 하나씩", () => {
    assert.deepEqual([...CALL_SCREEN_ACTIONS], ["enter_voice_call", "hang_up_call", "toggle_call_mute", "toggle_call_speaker", "minimize_call", "expand_call"]);
    const ui = read("app/plan/talk/TalkVoiceCall.tsx") + read("app/plan/talk/Talk.tsx");
    for (const action of CALL_SCREEN_ACTIONS) assert.ok(ui.includes(`data-call-action="${action}"`), `${action} 단추`);
  });

  await rule("(b) 아무 순서로 눌러도 말이 되는 상태(무작위 2,000번)", () => {
    const acts: CallScreenAction[] = [{ kind: "enter_voice_call" }, { kind: "enter_voice_call", with_video: true }, ...CALL_SCREEN_ACTIONS.slice(1).map((kind) => ({ kind } as CallScreenAction))];
    let seed = 7;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    let screen: CallScreen = CALL_IDLE;
    for (let i = 0; i < 2000; i++) {
      const before = screen;
      screen = random() < 0.15 ? followSession(screen, "live", i) : callScreenStep(screen, acts[Math.floor(random() * acts.length)]);
      const inCall = screen.phase === "connecting" || screen.phase === "live";
      assert.ok(!screen.minimized || inCall, "접힌 것은 통화 중일 때만");
      assert.ok(screen.open || screen.phase === "idle", "닫힌 화면은 통화 전");
      if (!inCall && before.phase !== "connecting" && before.phase !== "live") assert.ok(screen.muted === before.muted || !screen.muted, "통화 밖에서는 음소거가 켜지지 않는다(닫으면 처음으로)");
    if (screen.phase === "connecting" && before.phase !== "connecting" && before.phase !== "live") assert.equal(screen.muted, false, "새 통화는 음소거 없이 시작");
    }
    const live = followSession(callScreenStep(CALL_IDLE, { kind: "enter_voice_call" }), "live", 1000);
    assert.equal(live.phase, "live"); assert.equal(live.liveAt, 1000);
    const small = callScreenStep(live, { kind: "minimize_call" });
    assert.equal(small.minimized, true);
    assert.equal(callScreenStep(small, { kind: "expand_call" }).minimized, false);
    assert.equal(callScreenStep(small, { kind: "enter_voice_call" }).minimized, false, "통화 중에 다시 들어가면 펼친다(새 통화 아님)");
    const hung = callScreenStep(small, { kind: "hang_up_call" });
    assert.equal(hung.phase, "ended"); assert.equal(hung.minimized, false, "끝나면 펼쳐서 '통화 종료'를 보인다");
    assert.equal(callScreenStep(hung, { kind: "toggle_call_mute" }), hung, "끝난 통화에서 음소거 없음");
    assert.equal(callScreenStep(CALL_IDLE, { kind: "minimize_call" }), CALL_IDLE, "통화 전 접기 없음");
    assert.equal(callScreenStep(CALL_IDLE, { kind: "enter_voice_call", with_video: true }).video, true, "with_video 칸을 받는다");
  });

  await rule("(c) 상태 글 — 앱 코드 문자열 그대로", () => {
    assert.deepEqual(CALL_STATUS, { connecting: "연결 중…", live: "통화 중", muted: "음소거됨", ended: "통화 종료", failed: "통화를 연결할 수 없어요" });
    const live = followSession(callScreenStep(CALL_IDLE, { kind: "enter_voice_call" }), "live", 0);
    assert.equal(callStatusText(callScreenStep(CALL_IDLE, { kind: "enter_voice_call" })), "연결 중…");
    assert.equal(callStatusText(live), "통화 중");
    assert.equal(callStatusText(callScreenStep(live, { kind: "toggle_call_mute" })), "음소거됨");
    assert.equal(phaseOf("thinking", null), "live"); assert.equal(phaseOf("speaking", null), "live"); assert.equal(phaseOf("ended", "unreachable"), "failed"); assert.equal(phaseOf("ended", null), "ended");
    assert.equal(elapsedLabel(5_000), "0:05"); assert.equal(elapsedLabel(723_000), "12:03"); assert.equal(elapsedLabel(3_723_000), "1:02:03");
    assert.equal(CALL_BUTTONS.mute(true), "음소거 해제"); assert.equal(CALL_BUTTONS.speaker(false), "스피커 켜기");
  });

  await rule("(d) 스위치 기본 꺼짐 · 운영자 + 음성 위 · 들어가는 자리는 빈 칸의 검정 원", () => {
    assert.equal(voiceCallEnabled({}), false); assert.equal(voiceCallEnabled({ [VOICE_CALL_ENV]: "true" }), false); assert.equal(voiceCallEnabled({ [VOICE_CALL_ENV]: "1" }), true);
    const server = read("lib/talk/calls-server.ts");
    assert.match(server, /voiceCall: voice && \(preview \|\| voiceCallEnabled\(process\.env\)\)/, "음성(운영자 + TALK_VOICE_ENABLED) 위에서만");
    assert.match(read("app/api/talk/calls/route.ts"), /voiceCall: features\.voiceCall/);
    assert.match(read("app/plan/talk/Talk.tsx"), /\{voiceCall && <TalkVoiceCall /, "스위치가 꺼져 있으면 화면 부품도 없다");
  });

  await rule("(e) 손님이 끊은 화면은 되살리지 않는다 · 스피커 끔은 작은 소리(대입)", () => {
    const hung = callScreenStep(followSession(callScreenStep(CALL_IDLE, { kind: "enter_voice_call" }), "live", 0), { kind: "hang_up_call" });
    assert.equal(followSession(hung, "live", 5), hung);
    assert.equal(followSession(CALL_IDLE, "live", 5), CALL_IDLE, "닫힌 화면은 열리지 않는다");
    assert.equal(speakerVolume(true), 1); assert.ok(speakerVolume(false) < 1 && speakerVolume(false) > 0);
    const spoken: Array<{ volume?: number }> = [];
    class Utter { text: string; lang = ""; volume?: number; onend: (() => void) | null = null; constructor(text: string) { this.text = text; } }
    const speaker = createBrowserSpeaker({ synth: { speaking: false, speak(u) { spoken.push(u); u.onend?.(); }, cancel() {} }, Utterance: Utter, volume: () => speakerVolume(false) });
    const it = speaker.speak("안녕하세요", new AbortController().signal)[Symbol.asyncIterator]();
    return it.next().then(() => it.next()).then(() => assert.equal(spoken[0]?.volume, speakerVolume(false), "스피커를 끄면 말소리가 작아진다"));
  });

  console.log(`\nvoice-call-screen: ${passed}개 규칙 통과`);
}
main().catch((error) => { console.error(error); process.exit(1); });
