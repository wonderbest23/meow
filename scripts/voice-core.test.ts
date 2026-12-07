import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VoiceButton } from "../app/dev/voice/VoiceButton";
import { VOICE_OFF_LINE, voiceStatus } from "../lib/voice/config";
import { liveVoiceStatus, VOICE_VENDOR_LIST, VOICE_VENDORS } from "../lib/voice/providers";
import { deepgramRead, deepgramTranscriber, deepgramUrl } from "../lib/voice/providers/deepgram";
import { elevenLabsRequest, elevenLabsSpeaker } from "../lib/voice/providers/elevenlabs";
import { createFakeVoice, FAKE_AUDIO_MARK, FAKE_VENDORS, fakeAudio, type FakeVoiceOptions } from "../lib/voice/providers/fake";
import { livekitToken, livekitTransport } from "../lib/voice/providers/livekit";
import { sonioxRead, sonioxStart, sonioxTranscriber } from "../lib/voice/providers/soniox";
import { ndjsonReply } from "../lib/voice/reply";
import { createVoiceSession, plainLog, textOnly, VOICE_LINES, VOICE_PATHS, VOICE_RETRY_MS, type VoiceLine, type VoiceLogEvent, type VoiceReply, type VoiceState, type VoiceView } from "../lib/voice/session";
import { hideNumbers, SPOKEN_INSTEAD_OF_NUMBER, speakable, speakableSentences, createSpeechCutter } from "../lib/voice/speakable";
import { VoiceError, type VoiceFailure, type VoiceSink } from "../lib/voice/types";

/*
 * 음성 대화 뼈대의 규칙 — 가짜 업체로 전부 돈다(바깥 연결 · 열쇠 · 실제 AI 없음).
 *   (a) 상태는 표(VOICE_PATHS)에 있는 길로만 바뀐다
 *   (b) 연결 실패는 1 · 2 · 4초 뒤 다시 해 보고 멈춘다. 사유 문구는 쉬운 한국어 한 줄
 *   (c) 소리 데이터는 어떤 저장 함수 · 기록에도 넘어가지 않는다(글만)
 *   (d) 확정되지 않은 받아쓰기는 대화에 들어가지 않는다
 *   (e) 끼어들면 남은 말소리 조각이 버려진다
 *   (f) 읽는 말에는 서식 · 링크 · 식별번호 모양이 없다
 *   (g) 열쇠가 없으면 음성 단추가 꺼진 것으로 나오고 오류를 내지 않는다
 *   (h) 시연 화면은 운영에서 404 — 운영 빌드에서는 '없는 화면'으로 그려지고 음성 화면 코드는 하나도 나가지 않는다
 *       (다른 /dev 화면과 같은 방식. 맨 위 loading.tsx 가 먼저 흘러나가서 응답 번호는 200 으로 찍힌다 — 2026-12-04 운영 빌드로 확인)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const ticks = async (count: number) => { for (let i = 0; i < count; i++) await tick(); };
const until = async (what: string, probe: () => boolean) => { for (let i = 0; i < 2000; i++) { if (probe()) return; await tick(); } assert.fail(`기다리다 멈춤: ${what}`); };

/** 소리 조각이 섞여 있는지 — 이진 값이거나, 글로 바뀐 가짜 소리 표식 */
function hasSound(value: unknown, depth = 0): boolean {
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return true;
  if (typeof value === "string") return value.includes(`${FAKE_AUDIO_MARK},${FAKE_AUDIO_MARK}`) || value.includes("¥¥");
  if (value && typeof value === "object" && depth < 6) return Object.values(value).some((item) => hasSound(item, depth + 1));
  return false;
}

type Rig = ReturnType<typeof rig>;
function rig(options: FakeVoiceOptions & { reply?: VoiceReply; enabled?: boolean } = {}) {
  const fake = createFakeVoice(options);
  const out = { views: [] as VoiceView[], moves: [] as [VoiceState, VoiceState][], lines: [] as VoiceLine[], logs: [] as VoiceLogEvent[], asked: [] as unknown[], sleeps: [] as number[], playedIn: [] as VoiceState[], flushed: 0, bad: [] as string[] };
  let last: VoiceState = "ready";
  const sink: VoiceSink = { play() { out.playedIn.push(last); }, flush() { out.flushed += 1; } };
  const reply: VoiceReply = options.reply ?? (async function* (text) { yield `"${text}"라고 하셨네요. `; yield "알겠어요."; });
  const session = createVoiceSession({
    providers: fake.providers, sink, enabled: options.enabled ?? true, callId: "t", identity: "u", now: () => 0,
    reply: (text, signal) => { out.asked.push(text); return reply(text, signal); },
    sleep: async (ms) => { out.sleeps.push(ms); await tick(); },
    onChange: (view) => { out.views.push(view); if (view.state !== last) { out.moves.push([last, view.state]); if (!VOICE_PATHS[last].includes(view.state)) out.bad.push(`${last}→${view.state}`); last = view.state; } },
    onLine: (line) => out.lines.push(line),
    log: (event) => out.logs.push(event),
  });
  return { fake, session, out, state: () => session.view().state };
}
const settled = async (r: Rig) => { await ticks(40); };

async function main() {
// ── (a) 상태는 표에 있는 길로만 ──
{
  // 보통 통화: 준비 → 연결 중 → 듣는 중 → 생각 중 → 말하는 중 → 듣는 중 → 끝
  const r = rig();
  await r.session.start();
  r.fake.hear("final", "안녕하세요");
  await until("답을 다 말한다", () => r.out.moves.some(([from, to]) => from === "speaking" && to === "listening"));
  await r.session.end();
  assert.deepEqual(r.out.moves.map(([, to]) => to), ["connecting", "listening", "thinking", "speaking", "listening", "ended"]);
  assert.deepEqual(r.out.bad, []);

  // 아무 순서로 눌러도(무작위 300판) 표 밖의 길은 없고, 끝난 뒤에는 바뀌지 않는다
  let seed = 7;
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let round = 0; round < 300; round++) {
    const fuzz = rig({ joinFailures: (["unreachable", "starting", "mic"] as VoiceFailure[]).slice(0, random(3)).filter(() => random(2) === 0), ignoreAbort: random(2) === 0, enabled: random(12) !== 0 });
    const acts: (() => unknown)[] = [
      () => { void fuzz.session.start(); }, () => fuzz.fake.hear("partial", "음"), () => fuzz.fake.hear("final", "이거 해 주세요"), () => fuzz.session.sendText("글로 보냄"),
      () => fuzz.session.setMuted(random(2) === 0), () => { void fuzz.session.end(); }, () => fuzz.fake.drop("unreachable"), () => fuzz.session.pushAudio(fakeAudio()), () => tick(), () => ticks(5),
    ];
    for (let step = 0; step < 24; step++) await acts[random(step < 3 ? 4 : acts.length)]();
    await settled(fuzz);
    assert.deepEqual(fuzz.out.bad, [], `표 밖의 길(${round}판): ${fuzz.out.bad.join(" ")}`);
    const endedAt = fuzz.out.moves.findIndex(([, to]) => to === "ended");
    if (endedAt >= 0) assert.equal(endedAt, fuzz.out.moves.length - 1, "끝난 뒤에는 상태가 바뀌지 않는다");
    assert.ok(!hasSound(fuzz.out.lines) && !hasSound(fuzz.out.logs) && !hasSound(fuzz.out.asked) && !hasSound(fuzz.out.views), "소리가 글 자리로 새지 않는다");
  }
  // 끝난 뒤에 늦게 온 받아쓰기 · 글 · 음소거는 아무것도 바꾸지 않는다
  const late = rig();
  await late.session.start(); await late.session.end();
  const before = late.out.views.length;
  late.fake.hear("final", "늦은 말"); assert.equal(late.session.sendText("늦은 글"), false); late.session.setMuted(true); await late.session.start(); await settled(late);
  assert.equal(late.state(), "ended"); assert.equal(late.out.views.length, before); assert.deepEqual(late.out.asked, []);
  // 상태를 바꾸는 곳은 go() 하나
  const source = read("lib/voice/session.ts");
  assert.equal(source.split(/[^.\w]state = /).length - 1, 1, "상태를 적는 곳은 go() 하나");
  assert.ok(/if \(!VOICE_PATHS\[state\]\.includes\(next\)\) return false;\s*state = next;/.test(source), "go() 는 표를 본 뒤에만 바꾼다");
  for (const [from, list] of Object.entries(VOICE_PATHS)) for (const to of list) assert.ok(to in VOICE_PATHS && to !== from, `${from}→${to}`);
  assert.deepEqual(VOICE_PATHS.ended, [], "끝에서는 나가는 길이 없다");
}

// ── (b) 1 · 2 · 4초 뒤 다시, 그 뒤 멈춤 · 사유는 쉬운 한국어 한 줄 ──
{
  assert.deepEqual([...VOICE_RETRY_MS], [1000, 2000, 4000]);
  const dead = rig({ joinFailures: ["unreachable", "unreachable", "starting", "unreachable", "unreachable", "unreachable"] });
  await dead.session.start();
  assert.deepEqual(dead.out.sleeps, [1000, 2000, 4000], "1 · 2 · 4초 기다린다");
  assert.equal(dead.fake.counts.joins, 4, "처음 + 세 번 다시, 그 뒤에는 멈춘다");
  assert.equal(dead.state(), "ended");
  assert.equal(dead.session.view().line, VOICE_LINES.failure.unreachable);
  const waits = dead.out.views.filter((view) => view.state === "connecting" && view.attempt > 0).map((view) => view.line);
  assert.deepEqual(waits, [1, 2, 4].map((seconds) => VOICE_LINES.retry(seconds)), "기다리는 동안 몇 초 뒤인지 보인다");
  assert.deepEqual(dead.out.logs.find((event) => event.event === "call_connect"), { event: "call_connect", outcome: "failed", attempts: 4, elapsed_ms: 0, failure: "unreachable" });

  const slow = rig({ joinFailures: ["starting", "unreachable"] });
  await slow.session.start();
  assert.deepEqual(slow.out.sleeps, [1000, 2000]); assert.equal(slow.state(), "listening"); assert.equal(slow.session.view().attempt, 0);

  // 다시 해도 같은 실패(마이크 · 거절 · 꺼짐)는 기다리지 않고 바로 멈춘다
  for (const failure of ["mic", "refused", "off"] as const) {
    const stop = rig({ joinFailures: [failure] });
    await stop.session.start();
    assert.deepEqual(stop.out.sleeps, []); assert.equal(stop.fake.counts.joins, 1); assert.equal(stop.session.view().line, VOICE_LINES.failure[failure]);
  }
  // 업체가 준 문장(영어 · 코드)은 보이지 않는다 — 모르는 오류는 '연결이 잘 안 돼요'
  const odd = rig();
  odd.fake.providers.transport.join = async () => { throw new Error("ECONNRESET upstream 503 {vendor_code: 17}"); };
  await odd.session.start();
  assert.equal(odd.session.view().line, VOICE_LINES.failure.unreachable); assert.deepEqual(odd.out.sleeps, [1000, 2000, 4000]);
  assert.ok(!JSON.stringify(odd.out.views).includes("ECONNRESET") && !JSON.stringify(odd.out.logs).includes("ECONNRESET"));
  // 기다리는 중에 끊으면 더 해 보지 않는다
  const quit = rig({ joinFailures: ["unreachable", "unreachable", "unreachable"] });
  const starting = quit.session.start(); await tick(); await quit.session.end(); await starting; await settled(quit);
  assert.equal(quit.state(), "ended"); assert.ok(quit.fake.counts.joins <= 2, "끊은 뒤에는 다시 연결하지 않는다"); assert.equal(quit.session.view().failure, null);
  // 통화 중에 받아쓰기가 끊기면 쉬운 말 한 줄로 끝난다
  const cut = rig(); await cut.session.start(); cut.fake.drop("unreachable"); await settled(cut);
  assert.equal(cut.state(), "ended"); assert.equal(cut.session.view().line, VOICE_LINES.failure.unreachable); assert.equal(cut.fake.counts.leaves, 1);

  // 손님에게 보이는 모든 문구: 한글 한 줄 · 영어 낱말 · 코드 · 밑줄 없음 · 40자 안
  const lines = [...Object.values(VOICE_LINES.failure), ...Object.values(VOICE_LINES.state).filter(Boolean), VOICE_LINES.retry(1), VOICE_LINES.retry(4), VOICE_LINES.muted, VOICE_LINES.replyFailed, VOICE_OFF_LINE];
  for (const line of lines) assert.ok(/[가-힣]/.test(line) && !/[A-Za-z_{}<>]|\n/.test(line) && line.length <= 40 && !/오류|에러|실패 코드|서버|네트워크|토큰|세션/.test(line), `쉬운 한국어 한 줄: ${line}`);
  assert.equal(new Set(Object.values(VOICE_LINES.failure)).size >= 4, true);
}

// ── (c) 소리는 저장 · 기록으로 넘어가지 않는다(글만) ──
{
  // 업체가 글 자리에 소리를 넣어 보내도(모양이 틀린 조각) 밖으로 나가지 않는다
  const sound = fakeAudio(3);
  const r = rig({ reply: async function* () { yield "네, "; yield sound as unknown as string; yield { audio: sound } as unknown as string; yield "알겠어요."; } });
  await r.session.start();
  for (let i = 0; i < 20; i++) r.session.pushAudio(fakeAudio(i));
  assert.equal(r.fake.counts.pushed, 20, "소리는 받아쓰기로만 간다");
  r.fake.hearRaw({ kind: "final", text: sound });
  r.fake.hearRaw({ kind: "partial", text: [sound] });
  r.fake.hearRaw({ kind: "final", text: { text: "x", audio: sound } });
  r.fake.hearRaw(null);
  await settled(r);
  assert.deepEqual(r.out.asked, [], "글이 아닌 받아쓰기는 대화에 들어가지 않는다");
  r.fake.hearRaw({ kind: "final", text: "가게 이름 정했어요", audio: sound, raw: [sound] });
  await until("답이 끝난다", () => r.out.lines.some((line) => line.role === "assistant"));
  await r.session.end();
  assert.deepEqual(r.out.asked, ["가게 이름 정했어요"]);
  assert.deepEqual(r.out.lines, [{ role: "user", text: "가게 이름 정했어요" }, { role: "assistant", text: "네, 알겠어요." }]);
  for (const [name, value] of Object.entries({ lines: r.out.lines, logs: r.out.logs, asked: r.out.asked, views: r.out.views })) assert.ok(!hasSound(value), `${name} 에 소리가 없다`);
  // 기록에는 숫자와 짧은 낱말만 — 받아쓴 글도 남기지 않는다
  for (const event of r.out.logs) for (const value of Object.values(event)) assert.ok(["number", "boolean"].includes(typeof value) || (typeof value === "string" && /^[a-z_]{1,20}$/.test(value)), `기록 값: ${String(value)}`);
  assert.ok(!JSON.stringify(r.out.logs).includes("가게"), "기록에 받아쓴 글이 없다");
  assert.deepEqual(plainLog({ n: 1, ok: true, word: "ok", audio: sound, list: [sound], long: "가".repeat(41), nan: Number.NaN, nested: { audio: sound } }), { n: 1, ok: true, word: "ok" });
  assert.equal(textOnly(sound), ""); assert.equal(textOnly({ text: "x" }), ""); assert.equal(textOnly("글"), "글");
  // 음소거 중이거나 통화 밖이면 소리 조각을 받지도 않는다
  const quiet = rig(); quiet.session.pushAudio(fakeAudio()); await quiet.session.start(); quiet.session.setMuted(true); quiet.session.pushAudio(fakeAudio()); quiet.session.setMuted(false); quiet.session.pushAudio(fakeAudio()); await quiet.session.end(); quiet.session.pushAudio(fakeAudio());
  assert.equal(quiet.fake.counts.pushed, 1);

  // 소스 규칙 — 음성 폴더에는 저장 · 녹음 · 기록 함수가 없다. 밖으로 나가는 문은 textOnly · plainLog 를 거친다
  const files = [...readdirSync(new URL("../lib/voice/", import.meta.url)).filter((name) => name.endsWith(".ts")).map((name) => `lib/voice/${name}`),
    ...readdirSync(new URL("../lib/voice/providers/", import.meta.url)).map((name) => `lib/voice/providers/${name}`), ...readdirSync(new URL("../app/dev/voice/", import.meta.url)).map((name) => `app/dev/voice/${name}`)];
  assert.ok(files.length >= 12);
  for (const file of files) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    const hit = code.match(/console\.|localStorage|sessionStorage|indexedDB|MediaRecorder|new Blob|createObjectURL|sendBeacon|writeFile|\.insert\(|\.upsert\(|supabase|getUserMedia|audio\/[a-z]/i);
    assert.equal(hit, null, `${file}: 저장 · 녹음 · 기록 · 마이크 요청 함수가 없다(${hit?.[0]})`);
  }
  const session = read("lib/voice/session.ts");
  assert.equal(session.split("deps.log").length - 1, 1, "기록은 한 곳에서만 나간다"); assert.ok(session.includes("deps.log?.(plainLog(fields))"));
  assert.ok(/const text = textOnly\(event\?\.text\)\.trim\(\);/.test(session) && /const piece = textOnly\(chunk\);/.test(session) && /const said = textOnly\(text\)\.trim\(\);/.test(session), "받아쓰기 · 답 · 보낸 글은 textOnly 를 거친다");
}

// ── (d) 확정되지 않은 받아쓰기는 대화에 들어가지 않는다 ──
{
  const r = rig();
  await r.session.start();
  for (const text of ["사업", "사업자", "사업자등록 하려"]) r.fake.hear("partial", text);
  await settled(r);
  assert.deepEqual(r.out.asked, []); assert.deepEqual(r.out.lines, []); assert.equal(r.state(), "listening");
  assert.equal(r.session.view().partial, "사업자등록 하려", "진행 중 받아쓰기는 화면에만 보인다");
  r.fake.hear("final", "사업자등록 하려면 뭐가 필요해요?");
  await until("답", () => r.out.lines.length === 2);
  assert.deepEqual(r.out.asked, ["사업자등록 하려면 뭐가 필요해요?"]); assert.equal(r.session.view().partial, "");
  // 음소거 중에는 확정 글도 들어가지 않는다. 글로 보낸 말은 들어간다
  r.session.setMuted(true);
  r.fake.hear("partial", "혼잣말"); r.fake.hear("final", "혼잣말이에요");
  await settled(r);
  assert.equal(r.out.asked.length, 1); assert.equal(r.session.view().partial, ""); assert.equal(r.session.view().line, VOICE_LINES.muted);
  assert.equal(r.session.sendText("  글로 물어봐요  "), true);
  await until("글 답", () => r.out.lines.length === 4);
  assert.deepEqual(r.out.asked, ["사업자등록 하려면 뭐가 필요해요?", "글로 물어봐요"]);
  assert.equal(r.session.sendText("   "), false);
  await r.session.end();
}

// ── (e) 끼어들면 남은 말소리 조각이 버려진다 ──
{
  const long: VoiceReply = async function* () { yield "첫 문장은 아주 길어서 소리 조각이 여러 개로 나뉘어 나와요. "; yield "둘째 문장도 말해요. 셋째 문장도 있어요."; };
  // 말소리 업체가 끊으라는 신호를 무시해도(ignoreAbort) 상태 기계가 지난 조각을 버린다
  for (const how of ["말로", "글로"] as const) {
    const r = rig({ reply: long, ignoreAbort: true, pause: tick, charsPerChunk: 2 });
    await r.session.start();
    r.fake.hear("final", "길게 말해 줘");
    await until("말하는 중", () => r.out.playedIn.length >= 3);
    assert.equal(r.state(), "speaking");
    const played = r.out.playedIn.length, flushed = r.out.flushed;
    if (how === "말로") r.fake.hear("partial", "잠깐"); else r.out.asked.length = 0, r.session.sendText("잠깐만요");
    const after = r.out.playedIn.length;
    assert.equal(after, played); assert.ok(r.out.flushed > flushed, "아직 나오지 않은 소리를 버린다");
    assert.equal(r.session.view().reply, "", "끊긴 답은 '쓰는 중' 자리에 남지 않는다(끊긴 줄로 한 번만 남는다)");
    if (how === "말로") {
      assert.equal(r.state(), "listening");
      await ticks(200);
      assert.equal(r.out.playedIn.length, played, "끼어든 뒤에는 지난 답의 소리 조각이 하나도 나오지 않는다");
      assert.equal(r.fake.counts.spoken.length, 1, "남은 문장은 말소리로 만들지도 않는다");
      assert.deepEqual(r.out.lines.at(-1), { role: "assistant", text: "첫 문장은 아주 길어서 소리 조각이 여러 개로 나뉘어 나와요. ", cut: true });
    } else {
      await until("새 답", () => r.out.lines.filter((line) => line.role === "assistant" && !line.cut).length === 1);
      assert.deepEqual(r.out.asked, ["잠깐만요"]);
      assert.equal(r.out.lines.filter((line) => line.cut).length, 1);
    }
    assert.ok(r.out.playedIn.every((state) => state === "speaking"), "소리는 말하는 중에만 나온다");
    await r.session.end();
  }
  // 생각 중에 끼어들어도 그 답은 말하지 않는다. 끊으면 남은 소리도 버린다
  const slow = rig({ reply: async function* () { await ticks(20); yield "늦게 온 답이에요."; }, pause: tick });
  await slow.session.start(); slow.fake.hear("final", "질문"); await ticks(3);
  assert.equal(slow.state(), "thinking"); slow.fake.hear("partial", "아니"); await ticks(100);
  assert.equal(slow.out.playedIn.length, 0); assert.equal(slow.state(), "listening"); assert.deepEqual(slow.fake.counts.spoken, []);
  const hang = rig({ reply: long, ignoreAbort: true, pause: tick, charsPerChunk: 2 });
  await hang.session.start(); hang.fake.hear("final", "말해 줘"); await until("말하는 중", () => hang.out.playedIn.length >= 2);
  await hang.session.end(); const played = hang.out.playedIn.length; await ticks(200);
  assert.equal(hang.out.playedIn.length, played); assert.equal(hang.fake.counts.closes, 1); assert.equal(hang.fake.counts.leaves, 1);
  // 답을 못 받으면 쉬운 말 한 줄을 보이고 다시 듣는다
  const broken = rig({ reply: async function* () { yield "여기까지 "; throw new Error("upstream 500"); } });
  await broken.session.start(); broken.fake.hear("final", "질문"); await settled(broken);
  assert.equal(broken.state(), "listening"); assert.equal(broken.session.view().line, VOICE_LINES.replyFailed);
}

// ── (f) 읽는 말: 서식 · 링크 · 표 · 식별번호 모양을 읽지 않는다 ──
{
  const answer = [
    "## 사업자등록 준비물", "", "**사업자등록**은 `홈택스`에서 20분이면 끝나요! 준비할 것은 _신분증_과 임대차계약서예요.", "",
    "1. 홈택스에 들어가요.", "2. [신청서 쓰기](https://hometax.go.kr/apply?x=1&y=2)를 눌러요.", "- 자세한 안내는 https://www.nts.go.kr/guide 에 있어요.", "",
    "| 항목 | 값 |", "|---|---|", "| 수수료 | 0원 |", "", "```js", "const secret = 'abc';", "```", "", "> 참고: 도시락 하나 8,000원, 3.5% 수수료예요.", "---",
    "연락처는 010-1234-5678 이고 주민번호는 900101-1234567 이에요. 카드는 4111 1111 1111 1111 로 냈어요?", "![그림](https://x.test/a.png)", "<b>끝</b>이에요.",
  ].join("\n");
  const whole = speakableSentences(answer), spoken = whole.join(" ");
  assert.deepEqual(whole, [
    "사업자등록 준비물", "사업자등록은 홈택스에서 20분이면 끝나요!", "준비할 것은 신분증과 임대차계약서예요.", "홈택스에 들어가요.", "신청서 쓰기를 눌러요.", "자세한 안내는 에 있어요.",
    "참고: 도시락 하나 8,000원, 3.5% 수수료예요.", `연락처는 ${SPOKEN_INSTEAD_OF_NUMBER} 이고 주민번호는 ${SPOKEN_INSTEAD_OF_NUMBER} 이에요.`, `카드는 ${SPOKEN_INSTEAD_OF_NUMBER} 로 냈어요?`, "끝이에요.",
  ]);
  assert.ok(!/[#*_`~|<>\[\]]|https?:|www\.|hometax|nts\.go|secret|항목|수수료 \| |\.png/.test(spoken), `서식 · 링크 · 표 · 코드가 없다: ${spoken}`);
  assert.ok(!/\d{3,4}[- ]\d{4}|\d{6}/.test(spoken), "번호 모양이 없다");
  assert.ok(spoken.includes("8,000원") && spoken.includes("3.5%") && spoken.includes("20분"), "금액 · 비율 · 시간은 읽는다");
  // 조각이 어떻게 잘려 와도(1 · 3 · 7글자씩) 같은 문장이 나온다 — 번호 · 링크가 조각 사이에 걸쳐도 새지 않는다
  for (const size of [1, 3, 7, 50]) {
    const cutter = createSpeechCutter(), got: string[] = [];
    for (let i = 0; i < answer.length; i += size) got.push(...cutter.push(answer.slice(i, i + size)));
    got.push(...cutter.flush());
    assert.deepEqual(got, whole, `${size}글자씩`);
  }
  // 문장이 끝나면 답이 다 오기 전에 내보낸다
  const cutter = createSpeechCutter();
  assert.deepEqual(cutter.push("네, 알겠어요. 지금 바로"), ["네, 알겠어요."]); assert.deepEqual(cutter.push(" 해 볼게요"), []); assert.deepEqual(cutter.flush(), ["지금 바로 해 볼게요"]);
  // 번호 모양
  for (const text of ["010-1234-5678", "01012345678", "010 1234 5678", "010.1234.5678", "02-123-4567", "031-1234-5678", "+82 10-1234-5678", "+82-10-1234-5678", "1588-1234", "900101-1234567", "9001011234567", "900101 - 2234567", "4111-1111-1111-1111", "4111111111111111", "3782 822463 10005"])
    assert.equal(hideNumbers(`번호는 ${text} 예요`), `번호는 ${SPOKEN_INSTEAD_OF_NUMBER} 예요`, text);
  for (const text of ["8,000원", "2026-12-03", "2026년 12월 3일", "월 1,200,000원", "3.5%", "20분", "126번", "1인 가게", "오후 3시 30분", "12-03"]) assert.equal(hideNumbers(text), text, `사업 숫자는 그대로: ${text}`);
  assert.equal(speakable("**  **"), ""); assert.equal(speakable("https://a.test/b"), ""); assert.equal(speakable("---"), "");
  // 끝이 없는 긴 글도 끊어서 내보낸다(숫자 사이에서는 끊지 않는다)
  const longText = speakableSentences(`${"가나다라 ".repeat(60)}`);
  assert.ok(longText.length >= 2 && longText.every((part) => part.length <= 170));
}

// ── (g) 열쇠가 없으면 음성 단추는 꺼진 것으로 — 오류 없이 ──
{
  const keyed = { transport: { ...FAKE_VENDORS.transport, keys: ["T_URL", "T_KEY"] }, transcriber: { ...FAKE_VENDORS.transcriber, keys: ["S_KEY"] }, speaker: { ...FAKE_VENDORS.speaker, keys: ["V_KEY"] } };
  const all = { TALK_VOICE_ENABLED: "1", T_URL: "x", T_KEY: "x", S_KEY: "x", V_KEY: "x" };
  assert.equal(voiceStatus(all, keyed).enabled, true);
  for (const missing of Object.keys(all)) {
    const status = voiceStatus({ ...all, [missing]: missing === "T_KEY" ? "  " : undefined }, keyed);
    assert.equal(status.enabled, false, `${missing} 가 없으면 꺼짐`); assert.equal(status.line, VOICE_OFF_LINE);
    if (missing !== "TALK_VOICE_ENABLED") assert.deepEqual(status.slots.flatMap((slot) => slot.missing), [missing], "빠진 열쇠는 이름만 알려 준다");
  }
  assert.equal(voiceStatus({ ...all, TALK_VOICE_ENABLED: "0" }, keyed).enabled, false);
  assert.equal(voiceStatus(all, { ...keyed, speaker: { ...keyed.speaker, wired: false } }).enabled, false, "연결 코드가 없는 업체면 꺼짐");
  assert.equal(voiceStatus(all, { transport: keyed.transport }).enabled, false, "자리가 비어 있으면 꺼짐");
  // 어떤 입력에도 오류를 내지 않는다. 열쇠 값은 결과에 없다
  for (const bad of [undefined, null, {}, { TALK_VOICE_ENABLED: "1" }] as const) for (const vendors of [undefined, null, {}, keyed, { transport: null }] as const)
    assert.doesNotThrow(() => assert.equal(voiceStatus(bad, vendors as never).enabled, false));
  assert.ok(!JSON.stringify(voiceStatus({ ...all, T_KEY: "secret-value-1" }, keyed)).includes("secret-value-1"));
  // 지금의 실제 업체: 열쇠가 없으면 꺼짐. 고른 업체(기기 안 · Soniox · ElevenLabs)의 열쇠가 다 있고 스위치가 켜져야 켜짐 — 열쇠 하나라도 빠지면 꺼짐
  assert.equal(liveVoiceStatus({}).enabled, false); assert.equal(liveVoiceStatus(undefined).enabled, false);
  const everyKey = Object.fromEntries([["TALK_VOICE_ENABLED", "1"], ...VOICE_VENDOR_LIST.flatMap((vendor) => vendor.keys.map((key) => [key, "x"]))]);
  assert.equal(liveVoiceStatus(everyKey).enabled, true);
  assert.equal(liveVoiceStatus({ ...everyKey, TALK_VOICE_ENABLED: undefined }).enabled, false, "스위치가 없으면 열쇠가 다 있어도 꺼짐");
  for (const vendor of Object.values(VOICE_VENDORS)) for (const key of vendor.keys) assert.equal(liveVoiceStatus({ ...everyKey, [key]: undefined }).enabled, false, `${key} 가 없으면 꺼짐`);
  assert.deepEqual(Object.values(VOICE_VENDORS).map((vendor) => vendor.slot), ["transport", "transcriber", "speaker"]);
  // 연결 코드가 들어 있는 업체(wired)는 LiveKit · Soniox · ElevenLabs, Deepgram 은 예비 자리
  for (const vendor of VOICE_VENDOR_LIST) assert.ok(vendor.keys.length > 0 && vendor.keys.every((key) => /^[A-Z_]+$/.test(key)) && vendor.docs.startsWith("https://") && vendor.wired === (vendor.id !== "deepgram"), vendor.id);
  // 단추: 꺼져 있으면 눌리지 않는 단추 + 한 줄. 켜져 있으면 줄이 없다
  const off = renderToStaticMarkup(createElement(VoiceButton, { status: liveVoiceStatus({}), onStart: () => assert.fail("꺼진 단추는 시작하지 않는다") }));
  assert.ok(/<button[^>]* disabled=""[^>]*data-voice-button="off"/.test(off) && off.includes(VOICE_OFF_LINE), off);
  const on = renderToStaticMarkup(createElement(VoiceButton, { status: voiceStatus(all, keyed), onStart: () => undefined }));
  assert.ok(/data-voice-button="on"/.test(on) && !/disabled/.test(on) && !on.includes("data-voice-off-line"));
  assert.doesNotThrow(() => renderToStaticMarkup(createElement(VoiceButton, { status: {} as never, onStart: () => undefined })));
  // 꺼진 채로 걸어도 업체를 부르지 않고 한 줄로 끝난다
  const r = rig({ enabled: false });
  await r.session.start();
  assert.equal(r.state(), "ended"); assert.equal(r.session.view().line, VOICE_LINES.failure.off); assert.equal(r.fake.counts.joins, 0); assert.deepEqual(r.out.bad, []);
  // 실제 업체 자리: 열쇠가 없으면 '꺼짐'으로 답한다(바깥을 부르지 않는다 — 이 시험은 fetch 가 막혀 있다)
  await assert.rejects(livekitTransport({}).join({ callId: "c", identity: "u" }), (error) => error instanceof VoiceError && error.failure === "off");
  await assert.rejects(sonioxTranscriber.open({ onTranscript() {}, onError() {} }), VoiceError); await assert.rejects(deepgramTranscriber.open({ onTranscript() {}, onError() {} }), VoiceError);
  await assert.rejects((async () => { for await (const audio of elevenLabsSpeaker.speak("안녕", new AbortController().signal)) void audio; })(), VoiceError);
}

// ── (h) 시연 화면은 운영에서 404 ──
{
  const page = read("app/dev/voice/page.tsx");
  const body = page.slice(page.indexOf("export default function"));
  assert.ok(/^export default function \w+\(\) \{\s*if \(process\.env\.NODE_ENV !== "development"\) notFound\(\);/.test(body), "첫 줄에서 개발이 아니면 404");
  assert.ok(page.includes('import { notFound } from "next/navigation"') && !page.includes('"use client"'), "서버에서 막는다");
  assert.deepEqual(readdirSync(new URL("../app/dev/voice/", import.meta.url)).filter((name) => /^(page|route|layout)\./.test(name)), ["page.tsx"], "문은 page.tsx 하나");
  // 시연 화면: 입력칸은 통화 중에 막히지 않고, 마이크 권한을 요청하지 않는다
  const demo = read("app/dev/voice/VoiceDemo.tsx"), form = demo.slice(demo.indexOf("<form"), demo.indexOf("</form>"));
  assert.ok(form.includes("<input") && !/\b(disabled|readOnly|inert)\b/.test(form), "통화 중 글 입력칸은 막히지 않는다");
  assert.ok(demo.includes("data-voice-status") && demo.includes("data-voice-partial") && demo.includes("data-voice-mute") && demo.includes("data-voice-end"));
}

// ── 끼우는 자리의 모양(공식 문서에서 확인한 값) · 대화 엔진 연결 ──
{
  // 입장 표: HS256 서명이 맞고, 그 방 하나에 들어가는 권한만 담는다
  const token = await livekitToken({ apiKey: "APIkey", apiSecret: "secret-for-test", room: "voice-c1", identity: "user-1", nowSeconds: 1_800_000_000 });
  const [head, payload, signature] = token.split(".");
  assert.equal(createHmac("sha256", "secret-for-test").update(`${head}.${payload}`).digest("base64url"), signature);
  assert.deepEqual(JSON.parse(Buffer.from(head, "base64url").toString()), { alg: "HS256", typ: "JWT" });
  assert.deepEqual(JSON.parse(Buffer.from(payload, "base64url").toString()), { iss: "APIkey", sub: "user-1", nbf: 1_800_000_000, exp: 1_800_000_600, video: { room: "voice-c1", roomJoin: true, canPublish: true, canSubscribe: true } });
  const ticket = await livekitTransport({ LIVEKIT_URL: "wss://example.test", LIVEKIT_API_KEY: "APIkey", LIVEKIT_API_SECRET: "s" }, () => 1_800_000_000_000).join({ callId: "c1", identity: "user-1" });
  assert.equal(ticket.room, "voice-c1"); assert.equal(ticket.expiresAt, 1_800_000_600_000); assert.ok(!ticket.token.includes("APIkey") && !JSON.stringify(ticket).includes('"s"'));
  assert.deepEqual(sonioxStart("stt-rt-v6"), { model: "stt-rt-v6", audio_format: "auto", language_hints: ["ko"], enable_endpoint_detection: true });
  assert.deepEqual(sonioxRead({ tokens: [{ text: "안녕", is_final: true, start_ms: 1 }, { text: "하세", is_final: false }, { text: 7 }], final_audio_proc_ms: 760 }), { settled: "안녕", moving: "하세", ended: false, finished: false, failed: false });
  assert.deepEqual(sonioxRead({ tokens: [{ text: "안녕하세요", is_final: true }, { text: "<end>", is_final: true }] }), { settled: "안녕하세요", moving: "", ended: true, finished: false, failed: false });
  assert.deepEqual(sonioxRead({ tokens: [], finished: true }), { settled: "", moving: "", ended: false, finished: true, failed: false }); assert.equal(sonioxRead({ tokens: [], error_code: 503 }).failed, true); assert.doesNotThrow(() => sonioxRead(null));
  assert.equal(deepgramUrl(), "wss://api.deepgram.com/v1/listen?model=nova-3&language=ko&interim_results=true&smart_format=true");
  assert.deepEqual(deepgramRead({ type: "Results", channel: { alternatives: [{ transcript: "안녕하세요" }] }, is_final: true, speech_final: true }), { kind: "final", text: "안녕하세요" });
  assert.deepEqual(deepgramRead({ type: "Results", channel: { alternatives: [{ transcript: "안녕" }] }, is_final: true, speech_final: false }), { kind: "partial", text: "안녕" });
  assert.equal(deepgramRead({ type: "Metadata" }), null); assert.equal(deepgramRead({ type: "Results", channel: { alternatives: [{ transcript: " " }] } }), null); assert.equal(deepgramRead(undefined), null);
  const request = elevenLabsRequest("voice/1", "안녕하세요.");
  assert.equal(request.url, "https://api.elevenlabs.io/v1/text-to-speech/voice%2F1/stream?output_format=mp3_44100_128"); assert.deepEqual(request.body, { text: "안녕하세요.", model_id: "eleven_flash_v2_5", language_code: "ko" });

  // 대화 엔진 연결: 한 줄에 JSON 하나씩 오는 답에서 글 조각만 말한다. 카드 · 보기 칩은 화면으로 넘긴다
  const encoder = new TextEncoder();
  const rows = [{ type: "text", text: "사업자등록을 " }, { type: "card", card: { kind: "task", title: "사업자등록" } }, { type: "text", text: "대신 해 드릴게요." }, { type: "choices", options: ["네", "아니요"] }, { type: "done", reason: "end", steps: 2 }];
  const wire = rows.map((row) => `${JSON.stringify(row)}\n`).join("");
  const respond = (text: string, size: number) => new Response(new ReadableStream({ start(controller) { const bytes = encoder.encode(text); for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size)); controller.close(); } }));
  for (const size of [1, 5, 1000]) {
    const seen: string[] = [], got: string[] = [], sent: string[] = [];
    for await (const piece of ndjsonReply(async (text) => { sent.push(text); return respond(wire, size); }, (event) => seen.push(event.type))("해 주세요", new AbortController().signal)) got.push(piece);
    assert.deepEqual(got, ["사업자등록을 ", "대신 해 드릴게요."]); assert.deepEqual(seen, ["card", "choices", "done"]); assert.deepEqual(sent, ["해 주세요"]);
  }
  const drain = async (response: Response) => { for await (const piece of ndjsonReply(async () => response)("x", new AbortController().signal)) void piece; };
  await assert.rejects(drain(new Response("no", { status: 503 }))); await assert.rejects(drain(respond(`${JSON.stringify({ type: "error", code: "failed", message: "x" })}\n`, 100)));
  // 통화에 꽂으면: 확정 글이 그대로 보내지고 답의 글만 읽는다
  const bridged = rig({ reply: ndjsonReply(async () => respond(wire, 9)) });
  await bridged.session.start(); bridged.fake.hear("final", "사업자등록 해 주세요"); await until("답", () => bridged.out.lines.length === 2);
  assert.deepEqual(bridged.out.lines[1], { role: "assistant", text: "사업자등록을 대신 해 드릴게요." }); assert.deepEqual(bridged.fake.counts.spoken, ["사업자등록을 대신 해 드릴게요."]);
  await bridged.session.end();
}

console.log("voice-core: 상태 길 · 다시 연결 · 소리 저장 없음 · 확정 글만 · 끼어들기 · 읽는 말 · 꺼진 단추 · 운영 404 · 업체 자리 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
