import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { liveVoiceStatus, VOICE_VENDORS } from "../lib/voice/providers";
import { DEVICE_TRANSPORT_VENDOR } from "../lib/voice/providers/device";
import { ELEVENLABS_MAX_CHARS, ELEVENLABS_MODEL, ELEVENLABS_VENDOR, elevenLabsStream } from "../lib/voice/providers/elevenlabs";
import { LIVEKIT_TICKET_SECONDS, LIVEKIT_VENDOR, livekitTransport } from "../lib/voice/providers/livekit";
import { createSonioxTranscriber, SONIOX_KEY_SECONDS, SONIOX_MODEL, SONIOX_SOCKET, SONIOX_TEMPORARY_KEY, SONIOX_VENDOR, sonioxTemporaryKey } from "../lib/voice/providers/soniox";
import { createVendorSpeaker, vendorVoiceProviders } from "../lib/voice/vendor-browser";
import { VOICE_VENDOR_CAPS, VOICE_VENDOR_LINES, voiceVendorAction, voiceVendorsReady, type VoiceVendorDeps } from "../lib/voice/vendor-server";
import { pcm16 } from "../lib/client/voice-mic";
import { VoiceError, type VoiceTranscript } from "../lib/voice/types";

/*
 * 규칙: 음성 업체 연결(받아쓰기 Soniox · 말소리 ElevenLabs · 예비 전송 LiveKit) — 실제 업체를 부르지 않는다(가짜 fetch · 가짜 소켓 · 가짜 마이크).
 *   W1 요청 모양은 공식 문서 그대로 — 주소 · 머리줄 이름 · 몸통 칸(문서 주소는 각 provider 파일 머리글)
 *   W2 진짜 열쇠는 손님에게 가지 않는다 — 서버 답 · 오류 · 기록 어디에도 열쇠 값이 없다. 손님 기기는 짧은 열쇠(Soniox)와 소리(mp3)만 받는다
 *   W3 LiveKit 입장 표 = HS256 JWT(WebCrypto) — 서명 검증 · 수명 LIVEKIT_TICKET_SECONDS · Node 전용 SDK 없음
 *   W4 켜지는 조건은 그대로 '세 자리 모두 준비' — 전송 자리는 기기 안(열쇠 없음)이라 켜는 데 LiveKit 열쇠가 필요 없다
 *   W5 업체 길(listen · speak)은 시작 표가 있는 통화에서만 · 통화 하나에 정해진 수만 · 꺼져 있으면 업체를 부르지 않는다
 *   W6 스위치가 꺼져 있으면 응답 · 화면이 이 작업 전과 같다(문 · 404 문장 · 시작 답 칸 · 화면 길)
 *   W7 손님 기기 받아쓰기 — 짧은 열쇠는 프로토콜 목록으로 · 시작 글에 열쇠 없음 · 음소거면 소리를 보내지 않음 · 말하는 동안 들은 것은 버림 · 말 끝에 확정 글 하나
 *   W8 기기 마이크 부품(lib/client/voice-mic.ts)은 녹음 · 저장 · 기록하지 않는다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
let passed = 0;
async function rule(name: string, body: () => void | Promise<void>) { await body(); passed += 1; console.log(`  ✓ ${name}`); }

type Seen = { url: string; method?: string; headers: Record<string, string>; body: unknown };
function fakeFetch(answer: (seen: Seen) => Response | Promise<Response>) {
  const calls: Seen[] = [];
  const fetcher = (async (url: string | URL, init?: RequestInit) => {
    const seen: Seen = { url: String(url), method: init?.method, headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(seen);
    return answer(seen);
  }) as typeof fetch;
  return { fetcher, calls };
}
const SECRET = { SONIOX_API_KEY: "sonx-real-secret-123", ELEVENLABS_API_KEY: "el-real-secret-456", ELEVENLABS_VOICE_ID: "voice/abc", LIVEKIT_URL: "wss://lk.example.test", LIVEKIT_API_KEY: "APIlk", LIVEKIT_API_SECRET: "lk-real-secret-789" };
const ON = { TALK_VOICE_ENABLED: "1", SONIOX_API_KEY: SECRET.SONIOX_API_KEY, ELEVENLABS_API_KEY: SECRET.ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID: SECRET.ELEVENLABS_VOICE_ID };
// 비밀값(진짜 열쇠 · LiveKit 비밀값)만 — LiveKit 주소와 API key 이름(iss)은 표에 들어가는 공개 값
const noSecret = (text: string) => { for (const value of Object.values(SECRET).filter((item) => item.includes("real-secret"))) assert.ok(!text.includes(value), `열쇠 값이 새지 않는다: ${value.slice(0, 6)}…`); };

// 맨 위 await 를 쓰지 않는다(이 파일은 CJS 로 읽힐 수 있다) — 실패하면 종료 번호 1
async function main() {
  await rule("W1 Soniox 짧은 열쇠 요청 — POST · Bearer · usage_type · expires_in_seconds · single_use · max_session_duration_seconds", async () => {
    const { fetcher, calls } = fakeFetch(() => Response.json({ api_key: "snx_temp_abc", expires_at: "2026-12-07T00:01:00Z" }, { status: 201 }));
    const got = await sonioxTemporaryKey({ SONIOX_API_KEY: SECRET.SONIOX_API_KEY }, { callId: "v123", maxSessionSeconds: 3599.7 }, fetcher);
    assert.deepEqual(got, { apiKey: "snx_temp_abc", expiresAt: "2026-12-07T00:01:00Z" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.soniox.com/v1/auth/temporary-api-key"); assert.equal(SONIOX_TEMPORARY_KEY, calls[0].url);
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].headers.Authorization, `Bearer ${SECRET.SONIOX_API_KEY}`); assert.equal(calls[0].headers["Content-Type"], "application/json");
    assert.deepEqual(calls[0].body, { usage_type: "transcribe_websocket", expires_in_seconds: SONIOX_KEY_SECONDS, client_reference_id: "v123", single_use: true, max_session_duration_seconds: 3599 });
    assert.ok(SONIOX_KEY_SECONDS >= 1 && SONIOX_KEY_SECONDS <= 3600, "문서 범위 1~3600");
    // 실패는 종류만 — 업체 문장 · 열쇠 값 없음
    for (const [status, failure] of [[401, "refused"], [403, "refused"], [429, "starting"], [500, "unreachable"]] as const) {
      const bad = fakeFetch(() => Response.json({ error_message: `bad ${SECRET.SONIOX_API_KEY}` }, { status }));
      await assert.rejects(sonioxTemporaryKey({ SONIOX_API_KEY: SECRET.SONIOX_API_KEY }, { callId: "v", maxSessionSeconds: 10 }, bad.fetcher), (error) => error instanceof VoiceError && error.failure === failure && !String(error.message).includes(SECRET.SONIOX_API_KEY));
    }
    await assert.rejects(sonioxTemporaryKey({ SONIOX_API_KEY: "x" }, { callId: "v", maxSessionSeconds: 10 }, (async () => { throw new Error(SECRET.SONIOX_API_KEY); }) as typeof fetch), (error) => error instanceof VoiceError && error.failure === "unreachable");
    const none = fakeFetch(() => Response.json({}));
    await assert.rejects(sonioxTemporaryKey({}, { callId: "v", maxSessionSeconds: 10 }, none.fetcher), (error) => error instanceof VoiceError && error.failure === "off");
    assert.equal(none.calls.length, 0, "열쇠가 없으면 부르지 않는다");
  });

  await rule("W1 ElevenLabs 말소리 요청 — /v1/text-to-speech/{voice_id}/stream · xi-api-key · { text, model_id, language_code }", async () => {
    const { fetcher, calls } = fakeFetch(() => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const stream = await elevenLabsStream(ON, "  안녕하세요.  ", undefined, fetcher);
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    assert.deepEqual([...bytes], [1, 2, 3], "소리 흐름을 그대로 넘긴다");
    assert.equal(calls[0].url, "https://api.elevenlabs.io/v1/text-to-speech/voice%2Fabc/stream?output_format=mp3_44100_128");
    assert.equal(calls[0].method, "POST"); assert.equal(calls[0].headers["xi-api-key"], SECRET.ELEVENLABS_API_KEY); assert.equal(calls[0].headers["Content-Type"], "application/json");
    assert.deepEqual(calls[0].body, { text: "안녕하세요.", model_id: ELEVENLABS_MODEL, language_code: "ko" });
    assert.equal(ELEVENLABS_MODEL, "eleven_flash_v2_5", "language_code 를 받는 모델(multilingual_v2 는 안 받는다)");
    const quiet = fakeFetch(() => new Response("x"));
    await assert.rejects(elevenLabsStream(ON, "가".repeat(ELEVENLABS_MAX_CHARS + 1), undefined, quiet.fetcher), (error) => error instanceof VoiceError && error.failure === "refused");
    await assert.rejects(elevenLabsStream(ON, "   ", undefined, quiet.fetcher), VoiceError);
    await assert.rejects(elevenLabsStream({ ELEVENLABS_API_KEY: "x" }, "안녕", undefined, quiet.fetcher), (error) => error instanceof VoiceError && error.failure === "off");
    assert.equal(quiet.calls.length, 0, "길이 초과 · 빈 글 · 목소리 번호 없음은 부르지 않는다");
    for (const [status, failure] of [[401, "refused"], [429, "starting"], [422, "unreachable"]] as const) {
      const bad = fakeFetch(() => new Response(JSON.stringify({ detail: SECRET.ELEVENLABS_API_KEY }), { status }));
      await assert.rejects(elevenLabsStream(ON, "안녕", undefined, bad.fetcher), (error) => error instanceof VoiceError && error.failure === failure);
    }
  });

  await rule("W3 LiveKit 입장 표 — HS256 서명 검증 · 수명 LIVEKIT_TICKET_SECONDS · WebCrypto 만", async () => {
    const ticket = await livekitTransport(SECRET, () => 1_800_000_000_000).join({ callId: "c9", identity: "owner-1" });
    const [head, payload, signature] = ticket.token.split(".");
    assert.equal(createHmac("sha256", SECRET.LIVEKIT_API_SECRET).update(`${head}.${payload}`).digest("base64url"), signature, "비밀값으로 서명이 맞는다");
    assert.notEqual(createHmac("sha256", "other").update(`${head}.${payload}`).digest("base64url"), signature);
    assert.deepEqual(JSON.parse(Buffer.from(head, "base64url").toString()), { alg: "HS256", typ: "JWT" });
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    assert.equal(claims.iss, SECRET.LIVEKIT_API_KEY); assert.equal(claims.sub, "owner-1"); assert.equal(claims.exp - claims.nbf, LIVEKIT_TICKET_SECONDS);
    assert.deepEqual(claims.video, { room: "voice-c9", roomJoin: true, canPublish: true, canSubscribe: true });
    noSecret(JSON.stringify({ ...ticket, token: payload }));
    assert.equal(ticket.url, SECRET.LIVEKIT_URL); assert.equal(ticket.expiresAt, (1_800_000_000 + LIVEKIT_TICKET_SECONDS) * 1000);
    const source = code("lib/voice/providers/livekit.ts");
    assert.ok(source.includes("crypto.subtle") && !/livekit-server-sdk|from "node:|jsonwebtoken|\brequ[i]re\s*\(/.test(source), "Workers 에서 도는 WebCrypto 만");
  });

  await rule("W4 켜지는 조건 — 세 자리 모두 준비(규칙 그대로) · 전송은 기기 안 · LiveKit 열쇠 없이도 켜진다", () => {
    assert.equal(VOICE_VENDORS.transport, DEVICE_TRANSPORT_VENDOR); assert.equal(VOICE_VENDORS.transcriber, SONIOX_VENDOR); assert.equal(VOICE_VENDORS.speaker, ELEVENLABS_VENDOR);
    assert.deepEqual(DEVICE_TRANSPORT_VENDOR.keys, []); assert.ok(DEVICE_TRANSPORT_VENDOR.wired);
    for (const vendor of [SONIOX_VENDOR, ELEVENLABS_VENDOR, LIVEKIT_VENDOR]) assert.equal(vendor.wired, true, vendor.id);
    assert.equal(liveVoiceStatus(ON).enabled, true, "Soniox · ElevenLabs 열쇠 + 스위치면 켜짐(LiveKit 열쇠 없이)");
    for (const key of Object.keys(ON)) assert.equal(liveVoiceStatus({ ...ON, [key]: undefined }).enabled, false, `${key} 가 빠지면 꺼짐`);
    assert.equal(voiceVendorsReady({ ...ON, TALK_VOICE_ENABLED: "0" }), false);
    noSecret(JSON.stringify(liveVoiceStatus(ON)));
  });

  function deps(env: Record<string, string | undefined>, fetcher: typeof fetch, used: Record<string, number> = {}): VoiceVendorDeps {
    return { env, fetch: fetcher, now: () => 1_000_000, allow: async (action, key, limit) => { used[`${action}:${key}`] = (used[`${action}:${key}`] ?? 0) + 1; return used[`${action}:${key}`] <= limit; } };
  }
  const call = { callId: "v1", owner: "owner-1", expiresAt: 1_000_000 + 30 * 60_000 };

  await rule("W5 업체 길 — 짧은 열쇠만 내려간다 · 연결 시간 = 시작 표의 남은 시간 · 통화 하나에 정해진 수 · 꺼지면 부르지 않음", async () => {
    const soniox = fakeFetch(() => Response.json({ api_key: "snx_temp_1", expires_at: "x" }, { status: 201 }));
    const listen = await voiceVendorAction("listen", call, deps(ON, soniox.fetcher));
    assert.ok(listen instanceof Response && listen.status === 200);
    const text = await (listen as Response).text();
    assert.deepEqual(JSON.parse(text), { key: "snx_temp_1" }); noSecret(text);
    assert.match((listen as Response).headers.get("Cache-Control") ?? "", /no-store/);
    assert.equal((soniox.calls[0].body as { max_session_duration_seconds: number }).max_session_duration_seconds, 30 * 60);
    // 말소리: 흐름 그대로 · 길이 초과는 부르지 않음
    const eleven = fakeFetch(() => new Response(new Uint8Array([9])));
    const speak = await voiceVendorAction("speak", { ...call, text: "네, 알겠어요." }, deps(ON, eleven.fetcher));
    assert.ok(speak instanceof ReadableStream); assert.equal(eleven.calls.length, 1);
    const long = await voiceVendorAction("speak", { ...call, text: "가".repeat(ELEVENLABS_MAX_CHARS + 1) }, deps(ON, eleven.fetcher));
    assert.ok(long instanceof Response && long.status === 400); assert.equal(eleven.calls.length, 1);
    // 통화 하나에 정해진 수 — 넘으면 업체를 부르지 않는다
    const used: Record<string, number> = {}, counted = fakeFetch(() => Response.json({ api_key: "snx_temp_2" }, { status: 201 }));
    for (let i = 0; i < VOICE_VENDOR_CAPS.listen; i++) assert.equal((await voiceVendorAction("listen", call, deps(ON, counted.fetcher, used)) as Response).status, 200);
    const over = await voiceVendorAction("listen", call, deps(ON, counted.fetcher, used)) as Response;
    assert.equal(over.status, 429); assert.equal(counted.calls.length, VOICE_VENDOR_CAPS.listen);
    assert.ok(VOICE_VENDOR_CAPS.speak * ELEVENLABS_MAX_CHARS <= 60_000, "통화 하나의 말소리 글자 수 끝(비용 끝)");
    // 꺼져 있으면(스위치 · 열쇠) 업체를 부르지 않고 404
    for (const env of [{ ...ON, TALK_VOICE_ENABLED: undefined }, { ...ON, SONIOX_API_KEY: undefined }, {}]) {
      const silent = fakeFetch(() => assert.fail("꺼져 있으면 부르지 않는다"));
      for (const action of ["listen", "speak"] as const) {
        const off = await voiceVendorAction(action, { ...call, text: "안녕" }, deps(env, silent.fetcher)) as Response;
        assert.equal(off.status, 404); assert.deepEqual(await off.json(), { error: { code: "voice_off", message: VOICE_VENDOR_LINES.off.message } });
      }
    }
    // 업체 실패: 정해진 쉬운 말 한 줄(업체 문장 · 열쇠 값 없음)
    const broken = fakeFetch(() => new Response(`detail ${SECRET.ELEVENLABS_API_KEY}`, { status: 401 }));
    const refused = await voiceVendorAction("speak", { ...call, text: "안녕" }, deps(ON, broken.fetcher)) as Response;
    assert.equal(refused.status, 502); const said = await refused.text(); noSecret(said); assert.ok(said.includes(VOICE_VENDOR_LINES.refused.message));
  });

  await rule("W5 · W6 길의 문 — 모든 action 이 같은 문(로그인 · 운영자 · 스위치 · 서명 열쇠)을 먼저 지나고, 업체 길은 시작 표 · 주인 확인 뒤", () => {
    const route = code("app/api/talk/voice/route.ts");
    const gate = route.indexOf("if (!identity || !features.voice || !key) return NextResponse.json({ error: { code: \"NOT_FOUND\", message: \"찾을 수 없어요.\" } }, { status: 404, headers: NO_STORE });");
    assert.ok(gate > 0, "꺼져 있을 때의 404 문장 · 모양은 그대로");
    for (const branch of ['body?.action === "start"', 'body?.action === "listen"', 'body?.action === "speak"', "voiceVendorAction("]) assert.ok(route.lastIndexOf(branch) > gate, `${branch} 는 문 뒤`);
    // 문 앞에서 action 을 보는 곳은 1분 한도 통 고르기 한 곳뿐(말소리만 따로 센다)
    assert.equal(route.slice(0, gate).split("body?.action").length - 1, 1, "문 앞에서는 한도 통만 고른다");
    const ticketAt = route.indexOf("readVoiceTicket(body.ticket"), ownerAt = route.indexOf("ticket.owner !== identity.ownerHash");
    assert.ok(ticketAt > gate && ownerAt > ticketAt && route.indexOf("voiceVendorAction(") > ownerAt, "업체 길은 시작 표(하루 통화 수 한 칸을 쓴 통화) · 주인 확인 뒤");
    assert.ok(route.indexOf("countVoiceCall(identity.ownerHash)") > route.indexOf('body?.action === "start"'), "하루 통화 수는 시작에서 센다");
    assert.match(route, /talkIdentity\(\)/); assert.match(route, /enforceRateLimit\("talk-voice"/); assert.match(route, /enforceRateLimit\("talk-voice-speak"/);
    // 시작 답: 업체 길이 꺼져 있으면 칸이 그대로(callId · ticket) — vendor 칸은 켜졌을 때만 붙는다. 미리보기는 업체 길을 쓰지 않는다
    assert.match(route, /const vendor = !features\.preview && voiceVendorsReady\(process\.env\);/);
    assert.match(route, /\.\.\.\(vendor \? \{ vendor: true \} : \{\}\)/);
    // 상태 길(/api/talk/calls)은 바뀌지 않았다 — 칸 넷 그대로
    assert.match(read("app/api/talk/calls/route.ts"), /NextResponse\.json\(\{ phone: features\.phone, voice: features\.voice, voiceCall: features\.voiceCall, preview: features\.preview \}/);
    // 열쇠 · 짧은 열쇠 · 토큰을 기록에 남기지 않는다
    for (const file of ["app/api/talk/voice/route.ts", "lib/voice/vendor-server.ts", "lib/voice/vendor-browser.ts", "lib/voice/providers/soniox.ts", "lib/voice/providers/elevenlabs.ts", "lib/voice/providers/livekit.ts", "lib/client/voice-mic.ts"])
      assert.equal(code(file).match(/console\.|logEvent|reportError|captureException/), null, `${file}: 기록 함수 없음`);
  });

  await rule("W6 화면 — 시작 답에 vendor: true 가 없으면 지금처럼 브라우저 음성(미리보기는 가짜)", () => {
    const screen = code("app/plan/talk/TalkVoiceCall.tsx");
    assert.match(screen, /const vendor = !fake && reply\.body\.vendor === true \? vendorVoiceProviders\(/);
    assert.match(screen, /const providers = fake\?\.providers \?\? vendor\?\.providers \?\? browserVoiceProviders\(window as never, \(\) => speakerVolume\(speaker\.current\)\);/);
    assert.match(screen, /sink: fake \? createFakeSink\(\) : vendor \? vendor\.sink : browserSink\(window as never\)/);
    assert.match(screen, /muted: \(\) => current\.current\.muted/, "음소거는 화면 상태 그대로");
  });

  class FakeSocket {
    static last: FakeSocket | null = null;
    binaryType = ""; readyState = 0; sent: unknown[] = []; closed = false;
    onopen: (() => void) | null = null; onmessage: ((event: { data: unknown }) => void) | null = null; onerror: (() => void) | null = null; onclose: (() => void) | null = null;
    constructor(readonly url: string, readonly protocols: string[]) { FakeSocket.last = this; queueMicrotask(() => { this.readyState = 1; this.onopen?.(); }); }
    send(data: unknown) { this.sent.push(data); }
    close() { this.closed = true; this.readyState = 3; }
    say(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  }
  function fakeMic() {
    const state = { stopped: false, push: (_pcm: Uint8Array) => undefined as void };
    return { state, mic: async (onChunk: (pcm: Uint8Array) => void) => { state.push = onChunk; return { sampleRate: 48000, stop() { state.stopped = true; } }; } };
  }

  await rule("W7 손님 기기 받아쓰기 — 프로토콜 목록의 짧은 열쇠 · 시작 글(PCM) · 음소거 · 제 목소리 버림 · 말 끝 확정 · 오류 · 닫기", async () => {
    const asked: Record<string, unknown>[] = [];
    let muted = false, busy = false;
    const { state, mic } = fakeMic();
    const voice = vendorVoiceProviders({
      api: async (body) => { asked.push(body); return Response.json({ key: "snx_temp_9" }); },
      ticket: () => "signed-ticket", Socket: FakeSocket as never, mic, Audio: class { volume = 1; onended = null; onerror = null; play() {} pause() {} } as never,
      objectUrl: { create: () => "blob:x", revoke() {} }, muted: () => muted,
    });
    const heard: VoiceTranscript[] = [], errors: VoiceError[] = [];
    // 말하는 중(busy)은 말소리 쪽이 알려 준다 — 여기서는 받아쓰기만 따로 만들어 busy 를 흉내낸다
    const transcriber = createSonioxTranscriber({ getKey: async () => "snx_temp_9", Socket: FakeSocket as never, mic, busy: () => busy, muted: () => muted });
    const stream = await transcriber.open({ onTranscript: (event) => heard.push(event), onError: (error) => errors.push(error) });
    const socket = FakeSocket.last!;
    assert.equal(socket.url, SONIOX_SOCKET); assert.deepEqual(socket.protocols, ["soniox-api-key", "snx_temp_9"]);
    const start = JSON.parse(String(socket.sent[0]));
    assert.deepEqual(start, { model: SONIOX_MODEL, audio_format: "pcm_s16le", sample_rate: 48000, num_channels: 1, language_hints: ["ko"], enable_endpoint_detection: true });
    assert.ok(!("api_key" in start), "시작 글에 열쇠를 넣지 않는다(폐기 예정)");
    state.push(new Uint8Array([1, 2])); assert.ok(socket.sent[1] instanceof Uint8Array, "소리는 이진 조각");
    muted = true; state.push(new Uint8Array([3])); stream.push(new Uint8Array([4])); assert.equal(socket.sent.length, 2, "음소거면 소리를 보내지 않는다"); muted = false;
    socket.say({ tokens: [{ text: "안녕", is_final: true }, { text: "하세", is_final: false }] });
    socket.say({ tokens: [{ text: "하세요", is_final: true }, { text: "<end>", is_final: true }] });
    assert.deepEqual(heard, [{ kind: "partial", text: "안녕하세" }, { kind: "final", text: "안녕하세요" }]);
    busy = true; socket.say({ tokens: [{ text: "제 목소리", is_final: true }, { text: "<end>", is_final: true }] }); busy = false;
    socket.say({ tokens: [{ text: "<end>", is_final: true }] });
    assert.equal(heard.length, 2, "말소리가 나오는 동안 들은 글은 버린다");
    await stream.close();
    assert.equal(socket.sent.at(-1), "", "끝낼 때는 빈 글 조각"); assert.ok(socket.closed && state.stopped, "소켓 · 마이크를 닫는다");
    // 오류 글(401) → 거절, 업체 문장은 넘기지 않는다
    const second = await createSonioxTranscriber({ getKey: async () => "k", Socket: FakeSocket as never, mic }).open({ onTranscript() {}, onError: (error) => errors.push(error) });
    FakeSocket.last!.say({ error_code: 401, error_type: "unauthenticated", error_message: "Invalid key snx_temp_x" });
    assert.equal(errors.at(-1)?.failure, "refused"); assert.ok(!errors.at(-1)?.message.includes("snx_temp")); await second.close();
    // 짧은 열쇠는 서버 길에서 시작 표로만 받는다
    const keyStream = await voice.providers.transcriber.open({ onTranscript() {}, onError() {} });
    assert.deepEqual(asked, [{ action: "listen", ticket: "signed-ticket" }]); await keyStream.close();
    // 마이크를 못 쓰면 '마이크' 실패
    await assert.rejects(createSonioxTranscriber({ getKey: async () => "k", Socket: FakeSocket as never, mic: async () => { throw new Error("denied"); } }).open({ onTranscript() {}, onError() {} }), (error) => error instanceof VoiceError && error.failure === "mic");
    // 서버 길이 꺼져 있으면 '꺼짐'
    const offVoice = vendorVoiceProviders({ api: async () => new Response("{}", { status: 404 }), ticket: () => "t", Socket: FakeSocket as never, mic, Audio: Object as never, objectUrl: { create: () => "", revoke() {} } });
    await assert.rejects(offVoice.providers.transcriber.open({ onTranscript() {}, onError() {} }), (error) => error instanceof VoiceError && error.failure === "off");
    assert.equal(voice.providers.transport.vendor, DEVICE_TRANSPORT_VENDOR);
  });

  await rule("W7 손님 기기 말소리 — 서버 길로 문장 하나 · 다 말할 때까지 기다림 · 끼어들면(flush) 멈춤", async () => {
    const asked: Record<string, unknown>[] = [], revoked: string[] = [];
    const played: { paused: boolean; volume: number; onended: (() => void) | null }[] = [];
    class FakeAudio { volume = 1; paused = false; onended: (() => void) | null = null; onerror: (() => void) | null = null; constructor(readonly src: string) { played.push(this); } play() {} pause() { this.paused = true; } }
    const voice = createVendorSpeaker({ api: async (body) => { asked.push(body); return new Response(new Uint8Array([1])); }, ticket: () => "signed-ticket", Audio: FakeAudio as never, objectUrl: { create: () => "blob:1", revoke: (url) => revoked.push(url) }, volume: () => 0.35 });
    const signal = new AbortController().signal;
    const iterator = voice.speaker.speak("네, 알겠어요.", signal)[Symbol.asyncIterator]();
    const first = await iterator.next();
    assert.equal(first.done, false); assert.equal(voice.busy(), true);
    assert.deepEqual(asked, [{ action: "speak", ticket: "signed-ticket", text: "네, 알겠어요." }]);
    assert.equal(played[0].volume, 0.35, "스피커 끔 = 작은 소리");
    voice.sink.flush();
    assert.equal(played[0].paused, true); assert.equal((await iterator.next()).done, true); assert.equal(voice.busy(), false); assert.deepEqual(revoked, ["blob:1"]);
    // 서버 길 실패는 VoiceError(통화 상태 기계가 '다시 말씀해 주세요'로 넘어간다)
    const failing = createVendorSpeaker({ api: async () => new Response("", { status: 502 }), ticket: () => "t", Audio: FakeAudio as never, objectUrl: { create: () => "", revoke() {} } });
    await assert.rejects((async () => { for await (const chunk of failing.speaker.speak("안녕", signal)) void chunk; })(), VoiceError);
  });

  await rule("W8 기기 마이크 부품 — 녹음 · 저장 · 기록 · 바깥 전송 없음, 조각은 받은 함수로만", () => {
    const mic = code("lib/client/voice-mic.ts");
    assert.equal(mic.match(/console\.|localStorage|sessionStorage|indexedDB|MediaRecorder|new Blob|createObjectURL|sendBeacon|fetch\(|WebSocket|supabase|\.push\(/), null);
    assert.match(mic, /onChunk\(pcm16\(/); assert.match(mic, /track\.stop\(\)/);
    assert.deepEqual([...pcm16(new Float32Array([0, 1, -1]))], [0, 0, 0xff, 0x7f, 0x00, 0x80], "PCM s16le");
  });

  console.log(`\nrule-voice-vendors-wired: ${passed}개 규칙 통과 — 요청 모양(문서) · 열쇠 안 샘 · JWT 서명 · 세 자리 규칙 · 업체 길 문 · 꺼짐 그대로 · 기기 받아쓰기 · 말소리 · 마이크`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
