import { ko } from "../lib/i18n/messages/ko";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { browserDictation, DICTATION_FINISH_MS, DICTATION_IDLE_MS, DICTATION_LINES, dictationView, fakeDictation, type DictationFailure, type RecognitionConstructor } from "../lib/voice/dictation";

/*
 * 규칙: 받아쓰기는 누른 순간부터 끝날 때까지 '듣고 있는지'가 화면에 보이고, 그동안 다른 것은 쉰다.
 * 2026-12-25 사장님: "지금은 눌러도 이게 들어가는지, 기존 대화 채팅방도 계속 활성화되어 있고 해서 헷갈려. 검증된 방법을 그대로 넣자"
 * 근거(lib/talk/measured-voice.json dictation): 설치된 Claude 앱의 받아쓰기 줄 — 파형이 남는 칸을 채우고 오른쪽에 ✕(취소) ✓(완료), 다른 단추는 숨김, 말은 듣는 동안 입력창에 찍힌다.
 *   1 상태는 넷뿐 — 여는 중 → 듣는 중(소리 있음 · 없음) → 마무리 → 끝. 여는 중을 듣는 중이라고 하지 않는다
 *   2 ✓ 는 마지막 말이 확정될 때까지 잠깐 기다린다(끝말이 잘리지 않게) · ✕ 는 곧바로 끝낸다 · 끝은 언제나 한 번
 *   3 브라우저가 스스로 끊으면 이어서 듣는다 — 앞서 들은 말은 남는다
 *   4 같은 말이 자라며 거듭 확정되는 기기(안드로이드 크롬 — 확신도 0)에서도 말이 겹쳐 쌓이지 않는다
 *   5 오래 아무 말이 없으면 스스로 멈춘다(마이크를 켜 둔 채 잊지 않게) — 들은 말은 남는다
 *   6 못 듣는 까닭은 말로 보인다 — 조용히 닫는 것은 손님이 방금 권한 창에서 거절했을 때뿐
 *   7 화면 — 듣는 동안 입력창에는 글 · 파형 · ✕ · ✓ 만, 대화 칸은 쉰다(inert)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
let passed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); passed += 1; console.log(`  ✓ ${name}`); }
  catch (error) { console.error(`  ✗ ${name}`); throw error; }
}

type Heard = [text: string, final: boolean, confidence?: number];
/** 가짜 음성 인식 + 가짜 시계 — 마이크 없이 브라우저가 부르는 순서를 그대로 흉내 낸다 */
function rig() {
  const log: string[] = [], texts: string[] = []; let at = 0, starts = 0;
  const timers = new Map<number, { due: number; run: () => void }>(); let ids = 0;
  const clock = { set: (run: () => void, ms: number) => { timers.set(++ids, { due: at + ms, run }); return ids; }, clear: (id: number) => { timers.delete(id); } };
  const advance = (ms: number) => { at += ms; for (const [id, timer] of [...timers]) if (timer.due <= at && timers.delete(id)) timer.run(); };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let live: any = null;
  const Recognition = function (this: Record<string, unknown>) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    live = this;
    this.start = () => { starts += 1; }; this.stop = () => { log.push("stop"); }; this.abort = () => { log.push("abort"); };
  } as unknown as RecognitionConstructor;
  const session = browserDictation(Recognition, clock).start({
    onStart: () => log.push("start"), onHeard: () => log.push("heard"),
    onText: (final, interim) => texts.push(interim ? `${final}~${interim}` : final),
    onEnd: (failure: DictationFailure | null) => log.push(`end:${failure ?? "ok"}`),
  });
  const hear = (...items: Heard[]) => live.onresult({ resultIndex: 0, results: items.map(([transcript, isFinal, confidence = 0.9]) => Object.assign([{ transcript, confidence }], { isFinal })) });
  return { session, log, texts, hear, advance, get live() { return live; }, get starts() { return starts; }, ends: () => log.filter((line) => line.startsWith("end:")) };
}

async function main() {
console.log("rule-dictation-bar");

await rule("1 여는 중 → 듣는 중 → 마무리 — 마이크가 열리기 전에는 듣는 중이라고 하지 않는다", () => {
  const r = rig();
  assert.equal(r.log.length, 0, "누른 것만으로 '듣는 중'이 되지 않는다");
  r.live.onaudiostart?.(); r.live.onstart?.();
  assert.equal(r.log.join(), "start", "마이크가 열리면 한 번만 알린다");
  r.live.onspeechstart?.();
  assert.ok(r.log.includes("heard"), "소리가 들리면 알린다(파형이 움직인다)");
  assert.deepEqual(["opening", "listening", "finishing"].map((phase) => dictationView(phase as "opening", { hearing: false, quiet: false }).wave), [false, true, false], "파형은 듣는 중에만");
  assert.equal(dictationView("listening", { hearing: false, quiet: true }).wave, false, "소리가 안 들리면 파형 대신 말로");
  const lines = [dictationView("opening", { hearing: false, quiet: false }), dictationView("listening", { hearing: true, quiet: false }), dictationView("listening", { hearing: false, quiet: true }), dictationView("finishing", { hearing: false, quiet: false })].map((view) => view.line);
  assert.equal(new Set(lines).size, 4, "상태마다 다른 말"); assert.ok(lines.every((line) => line.length > 0 && line.length <= 16), "375px 한 줄에 들어가는 길이");
});

await rule("2 ✓ 는 마지막 말을 기다리고 · ✕ 는 곧바로 · 끝은 한 번", () => {
  const r = rig(); r.live.onstart?.();
  r.hear(["사업자등록 하려", false]);
  r.session.stop();
  assert.deepEqual(r.ends(), [], "✓ 를 눌러도 마지막 말이 확정될 때까지 기다린다");
  r.hear(["사업자등록 하려면 뭐가 필요해요?", true]); r.live.onend?.();
  assert.equal(r.texts.at(-1), "사업자등록 하려면 뭐가 필요해요?", "멈춘 뒤 온 확정 글이 들어간다");
  assert.deepEqual(r.ends(), ["end:ok"]); r.session.stop(); r.session.cancel(); r.live.onend?.(); r.advance(DICTATION_FINISH_MS * 2);
  assert.deepEqual(r.ends(), ["end:ok"], "끝은 한 번");
  assert.equal(r.starts, 1, "끝낸 뒤 다시 듣지 않는다");
  // 브라우저가 끝을 알리지 않아도 기다림에는 끝이 있다
  const slow = rig(); slow.live.onstart?.(); slow.hear(["네", false]); slow.session.stop(); slow.advance(DICTATION_FINISH_MS);
  assert.deepEqual(slow.ends(), ["end:ok"]); assert.ok(DICTATION_FINISH_MS <= 2000, "기다림은 2초 안");
  const gone = rig(); gone.live.onstart?.(); gone.hear(["네", false]); gone.session.cancel();
  assert.deepEqual(gone.ends(), ["end:ok"], "✕ 는 곧바로"); const before = gone.texts.length; gone.hear(["늦은 말", true]);
  assert.equal(gone.texts.length, before, "취소한 뒤 온 말은 버린다");
});

await rule("3 브라우저가 스스로 끊으면 이어서 듣는다 — 들은 말은 남는다", () => {
  const r = rig(); r.live.onstart?.(); r.hear(["안녕하세요", true]); const opened = r.starts;
  r.live.onerror?.({ error: "no-speech" }); r.live.onend?.();
  assert.equal(r.starts, opened + 1, "한 번 더 연다"); assert.deepEqual(r.ends(), []);
  r.hear(["사업자등록이요", true]);
  assert.equal(r.texts.at(-1), "안녕하세요 사업자등록이요");
});

await rule("4 자라며 거듭 확정되는 말(확신도 0)은 겹쳐 쌓이지 않는다 — 보통 기기의 되풀이 말은 남는다", () => {
  const android = rig(); android.live.onstart?.();
  android.hear(["작동해", true, 0]); android.hear(["작동해 내가", true, 0]); android.hear(["작동해 내가 할 수 있는 말을", true, 0]);
  assert.equal(android.texts.at(-1), "작동해 내가 할 수 있는 말을");
  const usual = rig(); usual.live.onstart?.(); usual.hear(["네", true]); usual.hear(["네 알겠어요", true]);
  assert.equal(usual.texts.at(-1), "네 네 알겠어요", "확신도가 있는 확정 글은 손님이 정말 두 번 말한 것");
});

await rule("5 오래 아무 말이 없으면 스스로 멈춘다 — 말하는 동안은 멈추지 않는다", () => {
  const r = rig(); r.live.onstart?.(); r.advance(DICTATION_IDLE_MS - 1000); r.hear(["아직 말하는 중", true]); r.advance(DICTATION_IDLE_MS - 1000);
  assert.deepEqual(r.ends(), [], "말이 들어올 때마다 다시 센다");
  r.advance(1000); r.live.onend?.();
  assert.deepEqual(r.ends(), ["end:ok"]); assert.equal(r.texts.at(-1), "아직 말하는 중");
});

await rule("6 못 듣는 까닭은 말로 — 조용한 것은 권한 창 거절뿐", () => {
  const failure = (error: string) => { const r = rig(); r.live.onerror?.({ error }); r.live.onend?.(); return r.ends().at(-1)!.slice(4) as DictationFailure; };
  assert.equal(failure("not-allowed"), "mic");
  assert.equal(failure("service-not-allowed"), "service", "기기의 받아쓰기가 꺼진 것은 권한 거절이 아니다 — 조용히 닫으면 '눌러도 안 되는 단추'가 된다");
  assert.equal(failure("audio-capture"), "capture"); assert.equal(failure("network"), "unreachable");
  for (const key of ["service", "capture", "unreachable", "off", "mic"] as DictationFailure[]) assert.match(DICTATION_LINES[key], /요\.$/, `${key}: 손님 말 한 줄`);
  const mic = read("app/plan/talk/TalkVoice.tsx");
  assert.match(mic, /failure !== "mic"/, "화면이 말없이 닫는 것은 mic 하나");
});

await rule("미리보기 가짜도 진짜처럼 — 손님이 누를 때까지 듣는다", async () => {
  const log: string[] = [];
  const session = fakeDictation(async () => undefined).start({ onStart: () => log.push("start"), onHeard: () => undefined, onText: (final, interim) => log.push(final || `~${interim}`), onEnd: () => log.push("end") });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(log[0], "start"); assert.ok(!log.includes("end"), "대본이 끝나도 스스로 닫지 않는다");
  session.stop(); assert.equal(log.at(-1), "end");
});

await rule("7 화면 — 듣는 동안 입력창에는 글 · 파형 · ✕ · ✓ 만, 대화 칸은 쉰다", () => {
  const talk = read("app/plan/talk/Talk.tsx"), css = read("app/plan/talk/talk.module.css"), facts = JSON.parse(read("lib/talk/measured-voice.json")).dictation;
  assert.match(talk, /className=\{styles\.room\}[^>]*inert=\{dictating/, "듣는 동안 대화 칸은 눌리지 않는다");
  assert.match(talk, /readOnly=\{dictating\}/, "듣는 동안 글 칸은 받아쓰기만 쓴다(손으로 친 글이 덮여 사라지지 않게)");
  assert.match(talk, /\{!dictating && <button type="button" className=\{styles\.plus\}/, "[+] 는 숨긴다");
  assert.match(talk, /dictating \? null : voiceCall/, "보내기 · 음성 대화 원은 숨긴다");
  assert.match(css, /\.composer\[data-dictating\]/); assert.match(css, /\.room\[inert\]/);
  assert.match(talk, /if \(event\.key === "Enter" && event\.repeat\) \{[^}]*return; \}/, "누르고 있는 Enter 는 보내지 않는다 — 받아쓰기를 Enter 로 끝낸 손이 남아 있어도 방금 쓴 글이 보내지지 않게");
  assert.match(read("app/plan/talk/TalkVoice.tsx"), /if \(phase !== "listening" \|\| heard\) return;/, "'안 들려요'는 한 번도 못 들었을 때만 — 말을 마치고 쉬는 것은 고장이 아니다");
  for (const key of ["cancel", "done"] as const) { assert.ok(read("app/plan/talk/TalkVoice.tsx").includes(`tr("talk.dictate.${key}")`)); assert.equal(ko[`talk.dictate.${key}`], facts.labels[key], `단추 이름 ${facts.labels[key]}`); }
});

console.log(`rule-dictation-bar: ${passed}/${passed} 통과`);
}
void main().catch((error) => { console.error(error); process.exit(1); });
