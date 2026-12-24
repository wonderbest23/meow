import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { voiceFeature, voiceStatus, VOICE_SWITCH, TALK_VOICE_DAILY_CALLS_ENV, voiceDailyCalls } from "../lib/voice/config";
import { FAKE_VENDORS } from "../lib/voice/providers/fake";
import { pickDictation, dictationDraft, fakeDictation, FAKE_DICTATION_SCRIPT } from "../lib/voice/dictation";
import { createBrowserSpeaker, createBrowserTranscriber } from "../lib/voice/browser";
import { voiceLinesToMessages } from "../lib/voice/talk-lines";
import { callMinutes, recordCallMinutes } from "../lib/talk/call-usage";
import { phoneFeature, phoneDailyCalls, phoneMaxSeconds, TALK_PHONE_ENABLED_ENV } from "../lib/phone/config";
import { PHONE_OUTCOMES, outcomeOf, PHONE_OUTCOME_KEYS } from "../lib/phone/outcome";
import { checkPhoneNumber } from "../lib/phone/number";
import { mergeTranscript } from "../lib/phone/transcript";
import { mv } from "../lib/measured/index.mjs";
import { ko } from "../lib/i18n/messages/ko";
import { groundedSummary, summaryText } from "../lib/phone/summary";
import { phoneDisclosure, phoneScript } from "../lib/phone/script";
import { readTicket, signTicket, type PhoneTicket } from "../lib/phone/ticket";
import { createFakePhone, type FakePhoneScenario } from "../lib/phone/providers/fake";
import { PHONE_VENDOR_LIST } from "../lib/phone/providers";
import { hangupCall, pollCall, startCall, type PhoneDeps } from "../lib/phone/service";
import { PLACE_CALL_TOOL, type TalkPhone } from "../lib/phone/tool";
import { TALK_TOOLS, type TalkToolContext } from "../lib/talk/tools";
import { parseTalkRequest } from "../lib/talk/service";
import { talkAnswerId } from "../lib/talk/history-sync";
import type { TalkEvent } from "../lib/talk/protocol";
import { approvalSaid, approvalStatusPair } from "../lib/agent/run/approval";
import { AI_CONSENT_ROUTES, AI_CONSENT_EXEMPT } from "../lib/consent/ai-routes";

/*
 * 음성 대화 · 받아쓰기 · 전화 대행의 규칙 — 가짜 업체 · 가짜 AI 로 전부 돈다(바깥 연결 · 열쇠 · 실제 AI · 실제 전화 0).
 * 근거: 저장소 밖 명세 05(전화 · 음성 — 앱 코드 사실), 10 §3-10(입력창 [실측]), 02(대화 통신).
 *   V1 음성 스위치 TALK_VOICE_ENABLED — 기본 꺼짐 · 운영자만. 예전 이름(VOICE_ENABLED)으로는 켜지지 않는다
 *   V2 받아쓰기 길 — 미리보기 시험 표시면 가짜, 아니면 브라우저 음성 인식, 없으면 업체(연결됐을 때만), 아무것도 없으면 없음
 *   V3 받아쓰기 글 — 진행 중 글은 원래 글 뒤에 보이고, 확정되면 남고, 취소하면 원래 글로 돌아간다
 *   V4 음성 대화의 말은 대화 기록에 글로 남는다(손님 말 → AI 답 번호는 talkAnswerId) · 소리는 남지 않는다
 *   V5 브라우저 말소리 — 말을 다 할 때까지 기다리고, 끼어들면 멈춘다 · 말하는 동안 들은 것은 버린다(제 목소리를 손님 말로 듣지 않게)
 *   V6 음성 차례 표시(channel: "voice") — 화면이 보낸 값 가운데 voice 만 받는다(02 사실: channel chat | voice)
 *   P1 통화 결과는 정해진 6가지 중 하나 — 값마다 제목 + 한 줄, 모르는 값은 '연결 실패'(05 1-1 사실)
 *   P2 전화 걸기 도구는 승인 카드만 낸다 — 도구가 직접 걸지 않는다(started:false · 차례 끝). 되돌릴 수 없는 일이라 언제나 승인(명세 09 승인 카드)
 *   P3 거는 번호 — 긴급 · 짧은 특수번호 · 유료(060) · 해외는 안 된다. 손님이 대화에서 직접 말한 번호만
 *   P4 통화 첫마디는 언제나 'AI 가 대신 거는 전화' 안내(약관 검토용 자리 한 곳)
 *   P5 통화표(서명) — 고친 표 · 남의 표 · 지난 표는 받지 않는다. 같은 통화는 한 번만 건다
 *   P6 끊기는 한 번만 간다(05 사실: end_phone_call(call_id) · 같은 일을 두 번 보내도 한 번)
 *   P7 받아쓰기 — 확정 줄은 순서 번호로 한 번만, 진행 줄은 덮어쓰고 확정되면 사라진다(05 1-1 사실: 확정 줄 + 진행 줄 + 덮어쓰기)
 *   P8 통화 요약은 받아쓰기에 근거가 있는 것만(인용이 상대 말에 있고, 숫자는 그 줄에 있는 숫자만)
 *   P9 소리는 저장하지 않는다 — 업체가 녹음 주소 · 소리를 보내도 돌려주는 값에 없다(05 1-2 사실: 음성은 저장하지 않음)
 *   P10 하루 상한 · 통화 분 — 하루 거는 횟수 상한, 통화 분은 받은 때부터 끝난 때까지 올림으로 한 번만 센다
 *   P11 전화 스위치 TALK_PHONE_ENABLED — 기본 꺼짐 · 운영자만
 *   P12 새 API 길 — 전화 · 음성 시작은 AI 국외 이전 동의 표에, 상태 읽기는 까닭과 함께 예외
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
let passed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); passed += 1; console.log(`  ✓ ${name}`); }
  catch (error) { console.error(`  ✗ ${name}`); throw error; }
}

const KEY = "test-only-call-signing-key";
const OWNER = "owner-a";
const NOW = 1_800_000_000_000;

function phoneRig(options: { scenario?: FakePhoneScenario; daily?: number } = {}) {
  const fake = createFakePhone({ scenario: options.scenario ?? "answered" });
  const seen = new Map<string, number>(), minutes: number[] = [];
  let now = NOW, daily = 0;
  const deps: PhoneDeps = {
    vendor: fake.vendor, key: KEY, now: () => now, maxSeconds: 300,
    firstTime: async (bucket, id) => { const key = `${bucket}:${id}`; const count = (seen.get(key) ?? 0) + 1; seen.set(key, count); return count === 1; },
    countDaily: async () => { daily += 1; return daily <= (options.daily ?? 5); },
    addMinutes: async (_owner, value) => { minutes.push(value); },
  };
  return { fake, deps, minutes, advance: (ms: number) => { now += ms; }, at: () => now };
}
const ask = (overrides: Partial<PhoneTicket> = {}): PhoneTicket => ({ v: 1, id: "call-1", owner: OWNER, stage: "ask", title: "견적 문의", counterpart: "한빛인쇄", to: "0212345678", questions: ["명함 200장 가격", "언제 받을 수 있는지"], business: "도시락 가게", exp: NOW + 30 * 60_000, ...overrides });

async function main() {
console.log("talk-voice-phone");

await rule("V1 음성 스위치 — 기본 꺼짐 · 운영자만 · 예전 이름으로는 안 켜진다", () => {
  assert.equal(VOICE_SWITCH, "TALK_VOICE_ENABLED");
  assert.equal(voiceFeature({ operator: true, env: {} }), false, "기본 꺼짐");
  assert.equal(voiceFeature({ operator: true, env: { TALK_VOICE_ENABLED: "1" } }), true);
  assert.equal(voiceFeature({ operator: false, env: { TALK_VOICE_ENABLED: "1" } }), false, "손님에게는 열지 않는다(약관 검토 뒤)");
  assert.equal(voiceFeature({ operator: true, env: { VOICE_ENABLED: "1" } }), false, "예전 이름으로는 켜지지 않는다");
  assert.equal(voiceFeature({ operator: true, env: {}, preview: true }), true, "합성 미리보기의 시험 표시로만 켤 수 있다");
  assert.equal(voiceFeature({ operator: false, env: {}, preview: true }), false);
  // 업체 묶음(서버 쪽)도 같은 스위치를 본다
  assert.equal(voiceStatus({ VOICE_ENABLED: "1" }, FAKE_VENDORS).enabled, false);
  assert.equal(voiceStatus({ TALK_VOICE_ENABLED: "1" }, FAKE_VENDORS).enabled, true);
  assert.equal(TALK_VOICE_DAILY_CALLS_ENV, "TALK_VOICE_DAILY_CALLS");
  assert.equal(voiceDailyCalls({}), 20); assert.equal(voiceDailyCalls({ TALK_VOICE_DAILY_CALLS: "3" }), 3); assert.equal(voiceDailyCalls({ TALK_VOICE_DAILY_CALLS: "x" }), 20);
});

await rule("V2 받아쓰기 길 — (미리보기 시험 표시면 가짜) → 브라우저 → 업체(연결됐을 때) → 없음", async () => {
  const Recognition = function () { /* 가짜 */ };
  assert.equal(pickDictation({ window: { SpeechRecognition: Recognition }, vendorReady: false, preview: false }), "browser");
  assert.equal(pickDictation({ window: { webkitSpeechRecognition: Recognition }, vendorReady: true, preview: false }), "browser", "브라우저가 되면 업체보다 브라우저(돈 · 열쇠 없음)");
  assert.equal(pickDictation({ window: { webkitSpeechRecognition: Recognition }, vendorReady: true, preview: true }), "fake", "미리보기 시험 표시면 마이크 없이 가짜 대본(화면 시험)");
  assert.equal(pickDictation({ window: {}, vendorReady: true, preview: false }), "vendor");
  assert.equal(pickDictation({ window: {}, vendorReady: false, preview: true }), "fake");
  assert.equal(pickDictation({ window: {}, vendorReady: false, preview: false }), null, "아무것도 없으면 단추를 그리지 않는다");
  assert.equal(pickDictation({ window: null, vendorReady: false, preview: false }), null);
  // 가짜(미리보기) — 진행 글 몇 조각 → 확정 한 줄 → 손님이 멈추면 끝 한 번
  const seen: string[] = []; let ends = 0;
  await new Promise<void>((resolve) => {
    const session = fakeDictation(async () => undefined).start({
      onText: (final, interim) => { seen.push(final || `~${interim}`); if (final) queueMicrotask(() => session.stop()); },
      onEnd: (failure) => { ends += 1; assert.equal(failure, null); resolve(); },
    });
  });
  assert.equal(seen.at(-1), FAKE_DICTATION_SCRIPT.at(-1)); assert.equal(ends, 1);
});

await rule("V3 받아쓰기 글 — 진행 중은 뒤에 보이고 · 확정은 남고 · 취소는 원래 글로", () => {
  assert.equal(dictationDraft("", "", "사업자"), "사업자");
  assert.equal(dictationDraft("안녕하세요", "", "사업자등록"), "안녕하세요 사업자등록", "원래 글 뒤에 띄어 붙는다");
  assert.equal(dictationDraft("안녕하세요 ", "사업자등록 해 줘", " 그리고"), "안녕하세요 사업자등록 해 줘 그리고");
  assert.equal(dictationDraft("안녕하세요", "", ""), "안녕하세요", "아무 말도 없으면 원래 글 그대로");
});

await rule("V4 음성 대화의 말은 대화 기록에 글로 — 손님 말 번호 → AI 답 번호(talkAnswerId) · 소리 없음", () => {
  let n = 0;
  const messages = voiceLinesToMessages([{ role: "user", text: "사업자등록 뭐가 필요해요?" }, { role: "assistant", text: "신분증이면 돼요." }, { role: "user", text: "고마워요" }, { role: "assistant", text: "천만", cut: true }], { newId: () => `v${++n}`, now: () => 100 });
  assert.deepEqual(messages.map((message) => message.role), ["user", "assistant", "user", "assistant"]);
  assert.equal(messages[1].id, talkAnswerId(messages[0].id), "AI 답은 바로 앞 손님 말의 답 번호");
  assert.equal(messages[3].id, talkAnswerId(messages[2].id));
  assert.equal(messages[3].cut, true, "말하다 끊긴 답은 끊김 표시");
  assert.ok(messages.every((message) => message.channel === "voice"), "음성으로 한 말이라는 표시(02 사실: channel voice)");
  assert.ok(!JSON.stringify(messages).includes("audio"), "소리는 남지 않는다");
  // 손님 말이 없는 AI 말(첫 인사 등)은 남기지 않는다 — 기록의 짝이 깨지지 않게
  assert.deepEqual(voiceLinesToMessages([{ role: "assistant", text: "여보세요" }], { newId: () => "x", now: () => 1 }), []);
});

await rule("V5 브라우저 말소리 — 다 말할 때까지 기다리고 · 끼어들면 멈추고 · 말하는 동안 들은 것은 버린다", async () => {
  const spoken: string[] = []; let cancelled = 0; let finish: (() => void) | null = null;
  const synth = { speaking: false, speak(utterance: { text: string; lang: string; onend: (() => void) | null }) { spoken.push(`${utterance.lang}:${utterance.text}`); synth.speaking = true; finish = () => { synth.speaking = false; utterance.onend?.(); }; }, cancel() { cancelled += 1; synth.speaking = false; finish = null; } };
  const speaker = createBrowserSpeaker({ synth, Utterance: function (this: { text: string; lang: string; onend: null }, text: string) { this.text = text; this.lang = ""; this.onend = null; } as unknown as new (text: string) => { text: string; lang: string; onend: (() => void) | null } });
  const controller = new AbortController();
  const chunks: number[] = [];
  const run = (async () => { for await (const chunk of speaker.speak("안녕하세요.", controller.signal)) chunks.push(chunk.length); })();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(spoken, ["ko-KR:안녕하세요."]); assert.equal(chunks.length, 1, "말하기 시작하면 조각 하나(상태가 '말하는 중'으로)");
  let done = false; void run.then(() => { done = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(done, false, "다 말할 때까지 기다린다");
  finish!(); await run; assert.equal(done, true);
  // 끼어들기 — signal 이 끊기면 바로 멈춘다
  const cut = new AbortController();
  const second = (async () => { for await (const chunk of speaker.speak("긴 문장입니다.", cut.signal)) void chunk; })();
  await new Promise((resolve) => setImmediate(resolve));
  cut.abort(); await second; assert.ok(cancelled >= 1, "끊으면 말소리를 멈춘다");
  // 받아쓰기 — 확정 · 진행 글을 넘기고, 말소리가 나오는 동안 들은 것은 버린다
  const heard: string[] = [];
  let recognition: { onresult: ((event: unknown) => void) | null; start(): void; stop(): void; lang: string; interimResults: boolean; continuous: boolean } | null = null;
  const transcriber = createBrowserTranscriber({ Recognition: function (this: NonNullable<typeof recognition>) { this.onresult = null; this.start = () => undefined; this.stop = () => undefined; this.lang = ""; this.interimResults = false; this.continuous = false; recognition = this; } as unknown as new () => NonNullable<typeof recognition>, busy: () => synth.speaking });
  const stream = await transcriber.open({ onTranscript: (event) => heard.push(`${event.kind}:${event.text}`), onError: () => undefined });
  assert.equal(recognition!.lang, "ko-KR"); assert.equal(recognition!.interimResults, true); assert.equal(recognition!.continuous, true);
  const result = (text: string, isFinal: boolean) => ({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] });
  recognition!.onresult!(result("사업자", false)); recognition!.onresult!(result("사업자등록 해 줘", true));
  synth.speaking = true; recognition!.onresult!(result("제 목소리", true)); synth.speaking = false;
  assert.deepEqual(heard, ["partial:사업자", "final:사업자등록 해 줘"]);
  await stream.close();
});

await rule("V6 음성 차례 표시 — channel 은 voice 만 받는다", () => {
  assert.equal(parseTalkRequest({ message: "안녕", history: [], channel: "voice" })?.channel, "voice");
  assert.equal(parseTalkRequest({ message: "안녕", history: [], channel: "chat" })?.channel, undefined);
  assert.equal(parseTalkRequest({ message: "안녕", history: [], channel: "<script>" })?.channel, undefined);
  assert.match(read("app/api/talk/route.ts"), /turn\.channel === "voice"/, "음성 차례면 상태 블록에 한 줄(말로 듣는다)");
});

await rule("P1 통화 결과 6가지 — 값마다 제목 + 한 줄 · 모르는 값은 연결 실패", () => {
  assert.deepEqual([...PHONE_OUTCOME_KEYS], ["answered", "no_answer", "declined", "busy", "canceled", "failed"]);
  for (const key of PHONE_OUTCOME_KEYS) { const row = PHONE_OUTCOMES[key]; assert.ok(row.title && row.line, `${key} 문구`); assert.ok(row.title.length <= 8); }
  assert.equal(outcomeOf("weird"), "failed"); assert.equal(outcomeOf(undefined), "failed"); assert.equal(outcomeOf("busy"), "busy");
});

await rule("P2 전화 걸기 도구 — 승인 카드만, 걸지 않는다 · 차례 끝 · 운영자+스위치일 때만 AI 에게 준다", async () => {
  const events: TalkEvent[] = [], prepared: unknown[] = [];
  const phone: TalkPhone = { business: async () => "도시락 가게", prepare: async (spec) => { prepared.push(spec); return { callId: "call-9", ticket: "signed", disclosure: phoneDisclosure("도시락 가게") }; } };
  const context = { ownerHash: OWNER, planId: null, said: ["한빛인쇄 02-1234-5678 에 명함 200장 얼마인지 전화해서 물어봐 줘"], store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date(NOW), emit: (event: TalkEvent) => events.push(event), turn: { say: [], question: "", cards: 0 }, phone } satisfies TalkToolContext;
  // 2026-12-12 연락 방법 고르기 — AI 가 내는 연락 도구는 contact_counterpart 하나(전화 · 문자 · DM · 메일). AI 대신 걸기(PLACE_CALL_TOOL)는 contact_counterpart 가 부르고, 그 길은 여전히 운영자 + 스위치 + 업체일 때만(scripts/rule-contact-methods.test.ts 7 · 8)
  assert.ok(TALK_TOOLS.some((tool) => tool.name === "contact_counterpart"), "도구 표에 연락 도구가 있다");
  assert.ok(PLACE_CALL_TOOL.available!(context), "전화 부품이 있으면 AI 대신 걸기를 쓸 수 있다");
  assert.ok(!PLACE_CALL_TOOL.available!({ ...context, phone: undefined }), "스위치 · 운영자가 아니면 AI 대신 걸기는 없다");
  const out = await PLACE_CALL_TOOL.run!(context, { purpose: "명함 견적 문의", counterpart: "한빛인쇄", number: "02-1234-5678", questions: ["명함 200장 가격", "받는 날"] }, "tool-1") as Record<string, unknown>;
  assert.equal(out.started, false, "도구는 걸지 않는다");
  assert.equal(out.status, "waiting_for_approval");
  assert.equal(typeof PLACE_CALL_TOOL.ends === "function" ? PLACE_CALL_TOOL.ends(out) : PLACE_CALL_TOOL.ends, true, "승인을 기다리면 차례가 끝난다");
  const cards = events.filter((event) => event.type === "card");
  assert.equal(cards.length, 1);
  const card = (cards[0] as Extract<TalkEvent, { type: "card" }>).card;
  assert.equal(card.kind, "call");
  if (card.kind === "call") { assert.equal(card.number, "02-1234-5678"); assert.equal(card.ticket, "signed"); assert.equal(card.counterpart, "한빛인쇄"); assert.deepEqual(card.questions, ["명함 200장 가격", "받는 날"]); assert.match(card.disclosure, /AI/); }
  assert.equal(PLACE_CALL_TOOL.activity, "명령 실행 중", "상태 줄 = 참고 앱 실측 다섯 가지(브라우저 밖 작업 — scripts/status-words.test.ts)");
  // 승인 카드의 동사 — '걸기' 한 단어(명세 09: 동사 한 단어), 답한 뒤 손님 말풍선
  assert.equal(approvalSaid("걸기", "approve"), "걸어 주세요."); assert.equal(approvalSaid("걸기", "decline"), "걸지 말고 취소해 주세요.");
  assert.deepEqual(approvalStatusPair("걸기"), { name: "상태", value: "걸기 전 대기 중 (아직 걸지 않았어요)" });
  // 손님이 말하지 않은 번호 · 막힌 번호는 카드도 내지 않는다
  events.length = 0;
  const bad = await PLACE_CALL_TOOL.run!(context, { purpose: "문의", counterpart: "어딘가", number: "02-9999-0000", questions: ["가격"] }, "tool-2") as Record<string, unknown>;
  assert.ok(bad.error); assert.equal(events.length, 0); assert.equal(prepared.length, 1);
  const none = await PLACE_CALL_TOOL.run!(context, { purpose: "문의", counterpart: "한빛인쇄", number: "02-1234-5678", questions: [] }, "tool-3") as Record<string, unknown>;
  assert.ok(none.error, "물을 것이 없으면 걸 까닭이 없다");
});

await rule("P3 거는 번호 — 긴급 · 특수 · 유료 · 해외 · 말하지 않은 번호는 안 된다", () => {
  const said = ["가게 번호는 02-1234-5678 이고 사장님 폰은 010 9876 5432, 대표번호 1588-1234, 070-1234-5678, 안심번호 0507-1234-5678"];
  for (const [raw, digits] of [["02-1234-5678", "0212345678"], ["010 9876 5432", "01098765432"], ["(02) 1234-5678", "0212345678"], ["1588-1234", "15881234"], ["070-1234-5678", "07012345678"], ["0507-1234-5678", "050712345678"], ["+82 10-9876-5432", "01098765432"]] as const) {
    const result = checkPhoneNumber(raw, said);
    assert.ok(result.ok, `${raw} 는 된다`); if (result.ok) assert.equal(result.digits, digits);
  }
  for (const raw of ["112", "119", "110", "1366", "122", "060-123-4567", "+1 212 555 0100", "001-1-212-555-0100", "12345", "02-12", "abc"]) assert.equal(checkPhoneNumber(raw, [raw]).ok, false, `${raw} 는 안 된다`);
  assert.equal(checkPhoneNumber("02-5555-6666", said).ok, false, "손님이 말하지 않은 번호");
  assert.equal(checkPhoneNumber("02-1234-5678", []).ok, false);
});

await rule("P4 통화 첫마디는 언제나 'AI 가 대신 거는 전화' 안내 — 한 곳에서", async () => {
  const script = phoneScript({ purpose: "명함 견적 문의", counterpart: "한빛인쇄", questions: ["가격"], business: "도시락 가게", maxSeconds: 300 });
  assert.equal(script.firstMessage, phoneDisclosure("도시락 가게"), "첫마디 = 안내 문장");
  assert.match(script.firstMessage, /AI/); assert.match(script.firstMessage, /기록/);
  assert.match(phoneDisclosure(), /AI/, "상호가 없어도 안내한다");
  assert.ok(script.rules.some((line) => /주민|카드|계좌|비밀번호/.test(line)), "통화 중 개인 정보를 말하지 않는다");
  assert.ok(script.rules.some((line) => /결제|계약|예약 확정/.test(line)), "통화 중 결제 · 계약을 확정하지 않는다");
  assert.equal(script.maxSeconds, 300);
  // 가짜 업체의 받아쓰기도 첫 줄이 우리 쪽 안내
  const r = phoneRig();
  const started = await startCall(OWNER, await signTicket(ask(), KEY), r.deps);
  assert.ok(started.ok);
  r.advance(60_000);
  const view = await pollCall(OWNER, started.ok ? started.ticket : "", r.deps);
  assert.ok(view.ok); if (view.ok) { assert.equal(view.view.lines[0]?.speaker, "me"); assert.equal(view.view.lines[0]?.text, phoneDisclosure("도시락 가게")); }
  assert.equal(r.fake.placed[0]?.script.firstMessage, phoneDisclosure("도시락 가게"));
  assert.match(read("lib/phone/script.ts"), /약관 · 법 검토/, "검토 전 초안이라고 밝혀 둔다");
});

await rule("P5 통화표 — 고친 표 · 남의 표 · 지난 표는 받지 않고, 같은 통화는 한 번만 건다", async () => {
  const r = phoneRig();
  const token = await signTicket(ask(), KEY);
  assert.equal((await readTicket(token, KEY, NOW))?.to, "0212345678");
  const [body, signature] = token.split(".");
  const forged = `${Buffer.from(JSON.stringify({ ...ask(), to: "01000000000" })).toString("base64url")}.${signature}`;
  assert.equal(await readTicket(forged, KEY, NOW), null, "번호를 고친 표");
  assert.equal(await readTicket(`${body}.${signature}x`, KEY, NOW), null);
  assert.equal(await readTicket(token, "other-key", NOW), null);
  assert.equal(await readTicket(token, KEY, NOW + 31 * 60_000), null, "지난 표");
  assert.equal((await startCall("owner-b", token, r.deps)).ok, false, "남의 표");
  const first = await startCall(OWNER, token, r.deps);
  assert.ok(first.ok);
  const again = await startCall(OWNER, token, r.deps);
  assert.equal(again.ok, false, "같은 통화를 두 번 걸지 않는다");
  assert.equal(r.fake.placed.length, 1);
  assert.equal((await startCall(OWNER, await signTicket(ask({ id: "call-2", stage: "live" }), KEY), r.deps)).ok, false, "이미 건 통화의 표로는 다시 못 건다");
});

await rule("P6 끊기는 한 번만 간다 — 두 번 눌러도 업체에는 한 번", async () => {
  const r = phoneRig();
  const started = await startCall(OWNER, await signTicket(ask(), KEY), r.deps);
  assert.ok(started.ok);
  r.advance(20_000);
  const live = started.ok ? started.ticket : "";
  const one = await hangupCall(OWNER, live, r.deps), two = await hangupCall(OWNER, live, r.deps);
  assert.ok(one.ok && two.ok);
  assert.equal(r.fake.hangups.length, 1, "업체에 간 끊기 요청은 하나");
  r.advance(5_000);
  const view = await pollCall(OWNER, one.ok ? one.ticket : "", r.deps);
  assert.ok(view.ok); if (view.ok) { assert.equal(view.view.live, false); assert.equal(view.view.hangupRequested, true); }
});

await rule("P7 받아쓰기 — 확정 줄은 순서 번호로 한 번만, 진행 줄은 덮어쓰고 확정되면 사라진다", () => {
  let lines = mergeTranscript([], [{ seq: 1, speaker: "me", text: "안녕하세요", final: true }, { seq: 2, speaker: "them", text: "네 한빛", final: false }]);
  assert.deepEqual(lines.map((line) => [line.seq, line.text, line.final]), [[1, "안녕하세요", true], [2, "네 한빛", false]]);
  lines = mergeTranscript(lines, [{ seq: 2, speaker: "them", text: "네 한빛인쇄", final: false }]);
  assert.deepEqual(lines.map((line) => line.text), ["안녕하세요", "네 한빛인쇄"], "진행 줄은 덮어쓴다");
  lines = mergeTranscript(lines, [{ seq: 2, speaker: "them", text: "네 한빛인쇄입니다", final: true }, { seq: 1, speaker: "me", text: "바뀐 글", final: true }, { seq: 2, speaker: "them", text: "또", final: true }]);
  assert.deepEqual(lines.map((line) => [line.seq, line.text, line.final]), [[1, "안녕하세요", true], [2, "네 한빛인쇄입니다", true]], "확정 줄은 다시 바뀌지 않고 한 번만");
  lines = mergeTranscript(lines, [{ seq: 4, speaker: "me", text: "*3 눌렀어요", final: true, keys: "3" }, { seq: 3, speaker: "them", text: "3번을 누르세요", final: true }]);
  assert.deepEqual(lines.map((line) => line.seq), [1, 2, 3, 4], "순서 번호대로");
  assert.equal(lines[3].keys, "3", "누른 전화 단추");
});

await rule("P8 통화 요약은 받아쓰기에 근거가 있는 것만", () => {
  const lines = mergeTranscript([], [{ seq: 1, speaker: "me", text: "명함 200장 얼마인가요?", final: true }, { seq: 2, speaker: "them", text: "200장이면 18,000원이고 이틀 걸려요", final: true }, { seq: 3, speaker: "them", text: "시안은 메일로 보내 주세요", final: true }]);
  const summary = groundedSummary({ found: [{ text: "명함 200장 18,000원", quote: "200장이면 18,000원" }, { text: "명함 200장 15,000원", quote: "200장이면 18,000원" }, { text: "주말에도 받아요", quote: "주말에도 받아요" }], promised: [{ text: "이틀 뒤 받기", quote: "이틀 걸려요" }], todo: [{ text: "시안 메일 보내기", quote: "시안은 메일로" }, { text: "선금 보내기", quote: "명함 200장 얼마인가요" }] }, lines);
  assert.deepEqual(summary.found.map((item) => item.text), ["명함 200장 18,000원"], "숫자가 다르거나 받아쓰기에 없는 말은 버린다");
  assert.deepEqual(summary.found[0].lines, [2]);
  assert.deepEqual(summary.promised.map((item) => item.text), ["이틀 뒤 받기"]);
  assert.deepEqual(summary.todo.map((item) => item.text), ["시안 메일 보내기"], "우리 쪽 말을 상대가 한 것처럼 쓰지 않는다");
  const text = summaryText({ counterpart: "한빛인쇄", outcome: "answered", summary });
  assert.match(text, /한빛인쇄/); assert.match(text, /18,000원/); assert.ok(!/15,000원|주말|선금/.test(text));
  assert.match(summaryText({ counterpart: "한빛인쇄", outcome: "busy", summary: null }), new RegExp(PHONE_OUTCOMES.busy.line));
});

await rule("P9 소리는 저장하지 않는다 — 녹음 주소 · 소리 조각은 돌려주는 값에 없다", async () => {
  const r = phoneRig({ scenario: "answered" });
  r.fake.leakRecording = true;
  const started = await startCall(OWNER, await signTicket(ask(), KEY), r.deps);
  r.advance(120_000);
  const view = await pollCall(OWNER, started.ok ? started.ticket : "", r.deps);
  const wire = JSON.stringify(view);
  assert.ok(!/recording|audio|\.wav|\.mp3/i.test(wire), "녹음 · 소리는 밖으로 나가지 않는다");
});

await rule("P10 하루 상한 · 통화 분 — 받은 때부터 끝난 때까지 올림, 한 번만 센다", async () => {
  assert.equal(callMinutes({ answeredAt: 1000, endedAt: 1000 + 61_000 }), 2);
  assert.equal(callMinutes({ answeredAt: 1000, endedAt: 1000 + 60_000 }), 1);
  assert.equal(callMinutes({ endedAt: 5000 }), 0, "받지 않은 전화는 0분");
  assert.equal(callMinutes({ answeredAt: 1000, endedAt: 500 }), 0);
  const r = phoneRig({ daily: 1 });
  const started = await startCall(OWNER, await signTicket(ask(), KEY), r.deps);
  assert.ok(started.ok);
  assert.equal((await startCall(OWNER, await signTicket(ask({ id: "call-3" }), KEY), r.deps)).ok, false, "하루 상한");
  r.advance(10 * 60_000);
  for (let i = 0; i < 3; i++) await pollCall(OWNER, started.ok ? started.ticket : "", r.deps);
  assert.equal(r.minutes.length, 1, "통화 분은 한 번만 적는다");
  assert.ok(r.minutes[0] >= 1);
  const busy = phoneRig({ scenario: "busy" });
  const failed = await startCall(OWNER, await signTicket(ask({ id: "call-4" }), KEY), busy.deps);
  busy.advance(60_000);
  const view = await pollCall(OWNER, failed.ok ? failed.ticket : "", busy.deps);
  assert.ok(view.ok); if (view.ok) assert.equal(view.view.outcome, "busy");
  assert.deepEqual(busy.minutes, [0], "받지 않은 전화도 끝났다는 기록은 한 번(0분)");
  // 카운터에 쌓는 길 — 분만큼 한 칸씩
  const bumps: string[] = [];
  await recordCallMinutes("user-1", "phone", 3, async (bucket, key) => { bumps.push(`${bucket}:${key}`); });
  assert.deepEqual(bumps, ["talk-phone-minutes:user-1", "talk-phone-minutes:user-1", "talk-phone-minutes:user-1"]);
  await recordCallMinutes("user-1", "voice", 0, async (bucket) => { bumps.push(bucket); });
  assert.equal(bumps.length, 3);
  assert.equal(phoneDailyCalls({}), 5); assert.equal(phoneMaxSeconds({}), 300); assert.equal(phoneMaxSeconds({ TALK_PHONE_MAX_SECONDS: "5" }), 60);
});

await rule("P11 전화 스위치 — 기본 꺼짐 · 운영자만", () => {
  assert.equal(TALK_PHONE_ENABLED_ENV, "TALK_PHONE_ENABLED");
  assert.equal(phoneFeature({ operator: true, env: {} }), false);
  assert.equal(phoneFeature({ operator: true, env: { TALK_PHONE_ENABLED: "1" } }), true);
  assert.equal(phoneFeature({ operator: false, env: { TALK_PHONE_ENABLED: "1" } }), false);
  assert.equal(phoneFeature({ operator: true, env: { TALK_PHONE_ENABLED: "1", TALK_CALL_SECRET: "" , AUTH_PROJECT_SECRET: "" }, needKey: true }), false, "서명 열쇠가 없으면 꺼짐");
  // 실제 업체는 모두 자리만(연결 코드 없음 · 가입 · 결제 없음)
  assert.ok(PHONE_VENDOR_LIST.length >= 2);
  for (const vendor of PHONE_VENDOR_LIST) { assert.equal(vendor.wired, false, `${vendor.label} 는 자리만`); assert.ok(vendor.keys.length && vendor.docs.startsWith("https://")); }
});

await rule("P12 새 API 길 — 전화 · 음성 시작은 동의 표, 상태 읽기는 까닭과 함께 예외", () => {
  assert.ok(AI_CONSENT_ROUTES.some((route) => route.path === "/api/talk/call" && route.methods.includes("POST")));
  assert.ok(AI_CONSENT_ROUTES.some((route) => route.path === "/api/talk/voice" && route.methods.includes("POST")));
  assert.ok(AI_CONSENT_EXEMPT.some((route) => route.path === "/api/talk/calls" && /AI 를 부르지 않는다/.test(route.why)));
});

await rule("입력창 — 🎤 · 📞 단추는 실측 자리 · 크기(명세 10 §3-10 + 이 작업의 uiautomator 경계)", () => {
  const measured = JSON.parse(read("lib/talk/measured-voice.json")) as Record<string, Record<string, number | string>>;
  const css = read("app/plan/talk/talk.module.css"), talk = read("app/plan/talk/Talk.tsx"), voice = read("app/plan/talk/TalkVoice.tsx");
  // 값은 실측 표(lib/measured/registry.json)에서 읽는다 — 숫자를 시험에 다시 적지 않는다
  const W = mv("voice/mic.touchWidth"), H = mv("voice/mic.touchHeight"), I = mv("voice/mic.icon"), G = mv("voice/mic.gapToCircle");
  assert.deepEqual([measured.mic.touchWidth, measured.mic.touchHeight, measured.mic.icon, measured.mic.gapToCircle, measured.phone.ink], [W, H, I, G, mv("voice/phone.ink")]);
  assert.match(css, /grid-template-areas: "plus text mic send"/, "한 줄: [+] 글 🎤 ●");
  assert.match(css, /grid-template-areas: "text text text text" "plus \. mic send"/, "여러 줄: 글은 위, [+] · 🎤 · ● 는 아래 줄");
  assert.match(css, new RegExp(`\\.mic \\{[^}]*width: ${W}px;[^}]*height: ${H}px;[^}]*margin-right: ${G}px;`));
  assert.match(css, new RegExp(`\\.mic svg \\{ width: ${I}px; height: ${I}px; \\}`));
  assert.match(voice, /className=\{styles\.mic\} aria-label=\{tr\("talk\.dictate\.mic"\)\}/); assert.equal(ko["talk.dictate.mic"], mv("voice/labels.mic"), "단추 이름(02 사실: 받아쓰기)");
  // 듣는 동안의 줄(2026-12-25 사장님: 검증된 방법 그대로) — 이름 · 파형 높이 · 간격은 measured-voice.json dictation. 상태 규칙은 rule-dictation-bar
  const bar = (JSON.parse(read("lib/talk/measured-voice.json")) as { dictation: { wave: number; gap: number; labels: { cancel: string; done: string } } }).dictation;
  for (const key of ["cancel", "done"] as const) { assert.ok(voice.includes(`aria-label={tr("talk.dictate.${key}")}`)); assert.equal(ko[`talk.dictate.${key}`], bar.labels[key], `받아쓰기 줄 단추 이름 ${bar.labels[key]}`); }
  assert.match(css, new RegExp(`\\.dictate \\{[^}]*gap: ${bar.gap}px;`)); assert.match(css, new RegExp(`\\.wave \\{[^}]*height: ${bar.wave}px;`));
  // 빈 칸의 검정 원 = 음성 대화(10 §3-10) — 음성 대화 화면 스위치(TALK_VOICE_CALL_ENABLED)가 켜진 운영자에게만, 글이 없을 때만. 화면 값은 대입(23 C-10, scripts/voice-call-screen.test.ts)
  assert.match(talk, /voiceCall && !draft\.trim\(\) && !tray\.length\s*\? <button type="button" className=\{styles\.send\} aria-label="음성 대화"/, "빈 칸 · 스위치일 때만 검정 원이 음성 대화");
  assert.match(talk, /<button type="submit" className=\{styles\.send\} aria-label="보내기"/, "그 밖에는 언제나 보내기 원");
  assert.match(talk, /<TalkMic /, "입력창에 🎤");
  // 마이크 권한(명세 10 §12-6 실측) — 앱 설명 창 없이 곧바로 권한 창 · 첫 거절은 조용히 · 막힌 뒤에는 시스템 알림창 하나
  assert.ok(!/<dialog|role="dialog"/.test(voice), "누르기 전에 앱이 따로 설명 창을 띄우지 않는다");
  assert.match(voice, /failure !== "mic"/, "방금 거절하면 아무 안내 없이 돌아온다");
  assert.match(voice, /=== "denied"\) \{ window\.alert\(MIC_OFF_ALERT\)/, "이미 막혀 있으면 시스템 알림창으로 안내");
});

console.log(`\ntalk-voice-phone: ${passed}개 규칙 통과 — 음성 스위치 · 받아쓰기 · 음성 기록 · 통화 결과 · 승인 카드 · 번호 · 첫마디 · 통화표 · 끊기 한 번 · 받아쓰기 합치기 · 근거 요약 · 소리 미저장 · 하루 상한 · 통화 분`);
}

main().catch((error) => { console.error(error); process.exit(1); });
