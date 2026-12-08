import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { browserMic } from "../lib/client/voice-mic";
import { CALL_END_LINES, callEndReason, serverLine, type CallEnd } from "../lib/voice/call-end-reason";
import { autoCloseMs, CALL_IDLE, callScreenStep, followSession, phaseOf, type CallPhase, type CallScreen } from "../lib/voice/call-screen";
import { createFakeSink, createFakeVoice } from "../lib/voice/providers/fake";
import { createVoiceSession, VOICE_LINES, type VoiceView } from "../lib/voice/session";
import type { VoiceFailure } from "../lib/voice/types";
import { vendorVoiceProviders } from "../lib/voice/vendor-browser";

/*
 * 규칙: 통화가 손님이 끊지 않았는데 끝나면 까닭 한 줄이 손님에게 보인다. 끝난 화면은 그 줄을 읽도록 손님이 닫을 때까지 남는다.
 * 2026-12-07 운영 iOS 시뮬레이터: 검정 원(음성 대화) → '연결 중…' → 서버 start · listen · end 는 모두 200 인데,
 *   마이크를 못 잡아(시뮬레이터 = 마이크 없음) 통화가 끝나고 까닭 없이 화면이 닫혔다.
 * 칸:
 *   A  끝난 까닭 전부(손님 끊음 · 서버 답 번호 11 · 상태 기계 실패 5 × 통화 중이었나 2 · 기기에 음성 없음) → 손님이 끊은 칸만 빈 줄, 나머지는 표의 쉬운 한국어 한 줄
 *   B  표는 하나 — 상태 기계의 실패 글(VOICE_LINES.failure)도 이 표에서 읽는다
 *   C  끝난 화면: 손님이 끊음('통화 종료')만 저절로 닫히고, 실패는 남는다(autoCloseMs)
 *   D  기기 마이크 실패 네 가지(마이크 없음 · 권한 거절 · 소리 틀 실패 · 받아쓰기 연결 실패 · 열리기 전 닫힘)를 진짜 업체 길(vendorVoiceProviders)로 돌려
 *      화면 단계 = failed · 까닭 줄 = 표의 그 줄 · 화면이 남는다 · 잡은 마이크를 놓는다
 *   E  통화 중 끊김 → '연결이 끊겼어요' · 손님이 끊으면 까닭 줄 없음
 *   F  화면 부품(TalkVoiceCall.tsx)이 이 표 · 함수만 거친다 — 서버가 준 문장 · 다른 'failed' 길 · 실패에 닫는 시계가 없다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const FAILURES: VoiceFailure[] = ["off", "unreachable", "starting", "mic", "refused", "timeout"];
const STATUSES = [0, 400, 401, 403, 404, 409, 429, 500, 502, 503, 504];
const LINES = new Set<string>(Object.values(CALL_END_LINES));
const plain = (line: string, cell: string) => {
  assert.ok(LINES.has(line), `${cell}: 표에 있는 줄이어야 해요(${line})`);
  assert.ok(/[가-힣]/.test(line) && !/[A-Za-z_{}<>0-9]|\n/.test(line) && line.length <= 40, `${cell}: 쉬운 한국어 한 줄 · 40자 안(${line})`);
  assert.doesNotMatch(line, /오류|에러|서버|네트워크|토큰|세션|코드/, `${cell}: 어려운 말 없이(${line})`);
};

async function main() {
  await rule("A 손님이 끊지 않은 끝 — 모든 칸이 까닭 한 줄, 손님이 끊은 칸만 빈 줄", () => {
    assert.equal(callEndReason({ by: "customer" }), "", "손님이 끊었으면 까닭 줄 없음('통화 종료'만)");
    const ends: [string, CallEnd][] = [
      ...STATUSES.map((status): [string, CallEnd] => [`서버 ${status}`, { by: "server", status }]),
      ...FAILURES.flatMap((failure) => [false, true].map((wasLive): [string, CallEnd] => [`${failure}${wasLive ? "(통화 중)" : "(연결 중)"}`, { by: "failure", failure, wasLive }])),
      ["기기에 음성 없음", { by: "no_voice" }],
    ];
    for (const [cell, end] of ends) plain(callEndReason(end), cell);
    assert.equal(callEndReason({ by: "server", status: 404 }), CALL_END_LINES.off, "404 = 꺼짐");
    assert.equal(callEndReason({ by: "server", status: 429 }), CALL_END_LINES.limit, "429 = 하루 한도");
    assert.match(callEndReason({ by: "failure", failure: "mic", wasLive: false }), /마이크/, "마이크 실패는 마이크라고");
    assert.equal(serverLine(0), "unreachable", "답이 오지 않음 = 연결이 잘 안 돼요");
  });

  await rule("B 표는 하나 — 상태 기계 실패 글도 같은 표", () => {
    for (const failure of FAILURES) assert.equal(VOICE_LINES.failure[failure], callEndReason({ by: "failure", failure, wasLive: false }), failure);
    assert.doesNotMatch(read("lib/voice/session.ts"), /failure:\s*\{\s*\n\s*off:\s*"/, "session.ts 에 실패 글을 따로 적지 않는다");
  });

  await rule("C 실패 화면은 저절로 닫히지 않는다 · '통화 종료'만 잠깐 보이고 닫힌다", () => {
    for (const phase of ["idle", "connecting", "live", "failed"] as CallPhase[]) assert.equal(autoCloseMs(phase), null, `${phase} 는 저절로 닫히지 않는다`);
    assert.ok((autoCloseMs("ended") ?? 0) > 0, "손님이 끊은 '통화 종료'는 잠깐 보이고 닫힌다");
    // 실패 화면 → [끊기] = 닫기
    const failed: CallScreen = { ...callScreenStep(CALL_IDLE, { kind: "enter_voice_call" }), phase: "failed" };
    assert.equal(callScreenStep(failed, { kind: "hang_up_call" }).open, false, "실패 화면은 손님이 닫는다");
  });

  // 화면이 하는 일을 그대로 — 상태 기계 → followSession · 끝나면 까닭 줄(TalkVoiceCall.tsx 의 onChange 와 같은 길)
  async function drive(providers: Parameters<typeof createVoiceSession>[0]["providers"], during?: (session: ReturnType<typeof createVoiceSession>) => Promise<void>) {
    let screen = callScreenStep(CALL_IDLE, { kind: "enter_voice_call" }), why = "", last: VoiceView | null = null;
    const session = createVoiceSession({
      providers, sink: createFakeSink(), enabled: true, callId: "c1", identity: "me",
      reply: async function* () { yield "네"; }, sleep: async () => undefined, now: () => 0,
      onChange: (next) => {
        last = next;
        if (next.state === "ended" && next.failure) why = callEndReason({ by: "failure", failure: next.failure, wasLive: screen.phase === "live" });
        screen = followSession(screen, phaseOf(next.state, next.failure), 0);
      },
    });
    await session.start();
    if (during) await during(session);
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
    return { screen, why, view: last as VoiceView | null };
  }

  await rule("D 기기 마이크 · 받아쓰기 실패 — 진짜 업체 길로 돌려도 까닭 줄 · 화면이 남는다 · 마이크를 놓는다", async () => {
    const stopped: string[] = [];
    const stream = { getTracks: () => [{ stop: () => { stopped.push("track"); } }] };
    class GoodContext { sampleRate = 16000; destination = {}; state = "running"; async close() {} createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createScriptProcessor() { return { onaudioprocess: null, connect() {}, disconnect() {} }; } }
    class BadContext { constructor() { throw new Error("AudioContext not allowed"); } }
    const mics: [string, Parameters<typeof browserMic>[0], VoiceFailure][] = [
      ["마이크 없음(시뮬레이터)", { AudioContext: GoodContext }, "mic"],
      ["권한 거절", { navigator: { mediaDevices: { getUserMedia: async () => { throw new Error("NotAllowedError"); } } }, AudioContext: GoodContext }, "mic"],
      ["소리 틀 실패", { navigator: { mediaDevices: { getUserMedia: async () => stream } }, AudioContext: BadContext }, "mic"],
    ];
    type Sock = { onopen: (() => void) | null; onmessage: null; onerror: (() => void) | null; onclose: (() => void) | null; readyState: number; send(): void; close(): void; binaryType?: string };
    const sockets = {
      "열림": class { onopen: (() => void) | null = null; onmessage = null; onerror: (() => void) | null = null; onclose: (() => void) | null = null; readyState = 1; send() {} close() {} constructor() { setTimeout(() => this.onopen?.(), 0); } },
      "오류": class { onopen = null; onmessage = null; onerror: (() => void) | null = null; onclose: (() => void) | null = null; readyState = 0; send() {} close() {} constructor() { setTimeout(() => this.onerror?.(), 0); } },
      "열리기 전 닫힘": class { onopen = null; onmessage = null; onerror: (() => void) | null = null; onclose: (() => void) | null = null; readyState = 3; send() {} close() {} constructor() { setTimeout(() => this.onclose?.(), 0); } },
    } as Record<string, new (url: string, protocols: string[]) => Sock>;
    const okApi = async () => new Response(JSON.stringify({ key: "temp" }), { status: 200 });
    const vendor = (mic: ReturnType<typeof browserMic>, Socket: new (url: string, protocols: string[]) => Sock, api = okApi) => vendorVoiceProviders({
      api, ticket: () => "t", Socket, mic, Audio: class { volume = 1; onended = null; onerror = null; play() {} pause() {} } as never,
      objectUrl: { create: () => "blob:x", revoke() {} },
    }).providers;
    const cells: [string, ReturnType<typeof vendor>, VoiceFailure][] = [
      ...mics.map(([name, win, failure]): [string, ReturnType<typeof vendor>, VoiceFailure] => [name, vendor(browserMic(win), sockets["열림"]), failure]),
      ["받아쓰기 연결 오류", vendor(browserMic({ navigator: { mediaDevices: { getUserMedia: async () => stream } }, AudioContext: GoodContext }), sockets["오류"]), "unreachable"],
      ["받아쓰기 열리기 전 닫힘", vendor(browserMic({ navigator: { mediaDevices: { getUserMedia: async () => stream } }, AudioContext: GoodContext }), sockets["열리기 전 닫힘"]), "unreachable"],
      ["받아쓰기 꺼짐(404)", vendor(browserMic({ AudioContext: GoodContext }), sockets["열림"], async () => new Response("{}", { status: 404 })), "off"],
    ];
    for (const [cell, providers, failure] of cells) {
      const out = await Promise.race([drive(providers), new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))]);
      assert.ok(out, `${cell}: '연결 중…'에 멈춰 있으면 안 돼요`);
      assert.equal(out!.view?.failure, failure, `${cell}: 실패 종류`);
      assert.equal(out!.screen.phase, "failed", `${cell}: 화면 = 실패`);
      assert.equal(autoCloseMs(out!.screen.phase), null, `${cell}: 화면이 저절로 닫히지 않는다`);
      assert.equal(out!.why, callEndReason({ by: "failure", failure, wasLive: false }), `${cell}: 까닭 한 줄`);
      plain(out!.why, cell);
    }
    assert.ok(stopped.length >= 1, "소리 틀을 못 만들면 잡은 마이크를 놓는다");
  });

  await rule("E 통화 중 끊김 → '연결이 끊겼어요' · 손님이 끊으면 까닭 줄 없음", async () => {
    const fake = createFakeVoice();
    const dropped = await drive(fake.providers, async () => { fake.drop("unreachable"); });
    assert.equal(dropped.screen.phase, "failed"); assert.equal(dropped.why, CALL_END_LINES.dropped);
    const mine = createFakeVoice();
    let screenAfter: CallScreen | null = null;
    const hung = await drive(mine.providers, async (session) => { await session.end(); });
    screenAfter = callScreenStep(hung.screen, { kind: "hang_up_call" });
    assert.equal(hung.why, "", "손님이 끊으면 까닭 줄 없음");
    assert.notEqual(hung.screen.phase, "failed");
    assert.ok(screenAfter.phase === "ended" || !screenAfter.open);
  });

  await rule("F 화면 부품은 표 · 함수만 거친다", () => {
    const ui = read("app/plan/talk/TalkVoiceCall.tsx");
    assert.doesNotMatch(ui, /error\?\.message|\.error\.message/, "서버 · 업체가 준 문장을 그대로 보이지 않는다");
    assert.equal((ui.match(/phase: "failed"/g) ?? []).length, 1, "실패 화면으로 가는 길은 failWith 하나");
    assert.match(ui, /const failWith = \(why: CallEnd\) => \{\s*setWhy\(callEndReason\(why\)\);/, "failWith = 까닭 줄 + 실패 화면");
    for (const call of ui.match(/setWhy\([^)]*\)?/g) ?? []) assert.match(call, /setWhy\(""|setWhy\(callEndReason\(/, `까닭 줄은 빈 줄이거나 표에서만(${call})`);
    assert.match(ui, /next\.state === "ended" && next\.failure\) setWhy\(callEndReason\(\{ by: "failure"/, "상태 기계가 실패로 끝나면 까닭 줄");
    assert.match(ui, /failWith\(\{ by: "server", status:/, "시작 길 실패(404 · 429 …)도 같은 표");
    assert.match(ui, /failWith\(\{ by: "no_voice" \}\)/, "이 기기에 음성이 없을 때도 까닭 줄");
    assert.match(ui, /autoCloseMs\(screen\.phase\)/, "닫는 시계는 autoCloseMs 로만");
    assert.doesNotMatch(ui, /ENDED_MS \* 2|phase === "failed" \?/, "실패에 닫는 시계 없음");
    assert.match(ui, /\{why && screen\.phase === "failed" && <p [^>]*role="alert"/, "까닭 줄은 실패 화면에 읽히는 한 줄로");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\n통화 끝 까닭 줄 규칙 모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });

