import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemoryConnectStore } from "../lib/connect/store";
import { cleanOutboundCard, outboundHistory, patchOutboundCard, type TalkOutboundCard } from "../lib/integrations/card";
import { TEXT_MAX_RECIPIENTS } from "../lib/integrations/config";
import { modusignPort } from "../lib/integrations/esign/modusign";
import { fakeVendors } from "../lib/integrations/fake-vendors";
import { connectIntegration, type IntegrationDeps } from "../lib/integrations/service";
import { checkSignature, requestSignature, type SignDeps } from "../lib/integrations/sign";
import { solapiPort } from "../lib/integrations/sms/solapi";
import { ALIGO_RELAY_PATH, aligoPort, aligoRelayConfig } from "../lib/integrations/sms/aligo";
import { buildTalkIntegrations } from "../lib/integrations/talk-parts";
import { sendText, type TextDeps } from "../lib/integrations/text";
import { isAdText, quietHours, textBytes, textEstimate, textKind } from "../lib/integrations/text-rules";
import { signTextTicket } from "../lib/integrations/ticket";
import { REQUEST_SIGNATURE_TOOL, SEND_TEXT_TOOL } from "../lib/integrations/tools";
import { findIntegration } from "../lib/integrations/catalog";
import { cleanTalkCard, talkHistory } from "../lib/talk/storage";
import { readyTools, TALK_TOOLS, type TalkToolContext } from "../lib/talk/tools";

/*
 * 문자 · 알림톡 · 서명 요청 보내기(설계 6-3 · 6-4) — 실제 업체 0 · 실제 AI 0. 가짜 업체 fetch 로 도구 → 카드 → [보내기] → 업체까지 끝까지.
 *   1) 도구는 카드만 낸다(업체 보내기 호출 0) · 받는 번호는 손님이 이 대화에서 말한 휴대폰만 · 20명까지 · 같은 번호 한 번
 *   2) 광고 · 밤(21~8시 한국 시각) 거절 — 카드를 낼 때와 누를 때 모두
 *   3) 종류는 바이트로(SMS 90 · LMS 2000) · 어림 요금 = 표 단가 × 사람 수 · '어림'
 *   4) 알림톡: 업체에서 읽은 검수 템플릿만 · 변수는 코드가 채운다
 *   5) 보내는 길: 카드(표) 없이는 보내지 않는다 · 고친 표 · 남의 표 · 기한 지난 표 · 두 번 누름 거절
 *   6) 하루 상한 · '보냄' 기록을 못 적으면 보내지 않는다
 *   7) 기록에는 시각 · 업체 · 행동 · 결과만(번호 · 글 · 서명자 없음) · AI 에게 다시 가는 지난 대화에도 번호 · 글 없음
 *   8) 열쇠는 카드 · 도구 결과 · 응답 · 기록 · AI 입력 어디에도 없다(끝까지 돌려 글자 찾기)
 *   9) 연결이 없으면 연결 화면 카드(mode need) — 우리 주소만
 *  10) 서명: 문서는 서버가 보관함에서 읽는다 · 서명자는 말한 이름 · 연락처만 · 상태 다시 읽기 · 끝나면 서명본을 한 번만 보관함에
 *  11) 스위치: 보내기 꺼짐 → 도구가 AI 에게 가지 않는다(context.integrations 없음) · 길은 404
 *  12) 카드 저장 · 화면: 저장 정리(cleanTalkCard) · 답한 카드 · 화면은 표만 보낸다
 *  13) 알리고(중계 서버 통과): 연결이 둘이면 문자는 알리고 먼저 · 알림톡은 솔라피 · 카드(보내는 번호 = 손님이 적은 번호, 요금 줄 없음) → [보내기] → 중계 한 번
 *      밤 · 광고 · 말하지 않은 번호 · 21명 규칙 그대로 · 중계에 가는 것은 서명한 요청뿐(알리고 직접 호출 0)
 */
const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const SOLAPI_KEY = "NCSFAKEKEY0123456789", SOLAPI_SECRET = "FAKESECRETVALUEABCDEFGHIJKLMNOPQRS";
const MODU_KEY = "modu_FAKE_KEY_0123456789abcdef", MODU_MAIL = "owner@example.invalid";
const ALIGO_KEY = "aligoFAKEkey0123456789abcdef", ALIGO_USER = "fake-shop";
const KEYS = [SOLAPI_KEY, SOLAPI_SECRET, MODU_KEY, ALIGO_KEY];
const RELAY_SECRET = "relayFakeSecret_" + "x".repeat(40);
const RELAY_ENV = { OWNER_SMS_RELAY_URL: "https://relay.example.invalid/_oneulstart/support-owner-sms", OWNER_SMS_RELAY_SECRET: RELAY_SECRET, OWNER_SMS_MODE: "live", INTEGRATIONS_RELAY_IP: "203.0.113.7" };
const TICKET_KEY = "integrations-test-ticket-key-0123456789";
const OWNER = "owner-a";
const DAY = Date.UTC(2026, 11, 8, 5, 0, 0); // 한국 오후 2시
const NIGHT = Date.UTC(2026, 11, 8, 13, 30, 0); // 한국 밤 10시 30분
const NUMBER = "010-2345-6789", DIGITS = "01023456789";
const MESSAGE = "안녕하세요. 내일 오후 2시 예약 확인드려요.";

async function world(opts: { daily?: number; now?: number; connect?: boolean; aligo?: boolean } = {}) {
  const vendors = fakeVendors({ relaySecret: RELAY_SECRET });
  const relay = opts.aligo ? aligoRelayConfig(RELAY_ENV) : null;
  const store = new MemoryConnectStore();
  const ring = await ephemeralKeyRing();
  let now = opts.now ?? DAY;
  const sms = (id: string) => (id === "solapi" ? solapiPort(vendors.fetch) : id === "aligo" && relay ? aligoPort(vendors.fetch, relay, { now: () => now }) : null);
  const sign = (id: string) => (id === "modusign" ? modusignPort(vendors.fetch) : null);
  const deps: IntegrationDeps = { env: { INTEGRATIONS_CONNECT_ENABLED: "1", ...(opts.aligo ? RELAY_ENV : {}) }, store: () => store, keyRing: async () => ring, sms, sign };
  if (opts.aligo) await connectIntegration({ userId: "u", email: null, ownerHash: OWNER }, { provider: "aligo", fields: { apiKey: ALIGO_KEY, userId: ALIGO_USER, sender: "02-1234-5678" } }, deps);
  if (opts.connect !== false) {
    await connectIntegration({ userId: "u", email: null, ownerHash: OWNER }, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, deps);
    await connectIntegration({ userId: "u", email: null, ownerHash: OWNER }, { provider: "modusign", fields: { email: MODU_MAIL, apiKey: MODU_KEY } }, deps);
  }
  const once = new Set<string>();
  const counts = new Map<string, number>();
  const firstTime = async (bucket: string, id: string) => { const key = `${bucket}:${id}`; if (once.has(key)) return false; once.add(key); return true; };
  const countDaily = async (owner: string) => { const n = (counts.get(owner) ?? 0) + 1; counts.set(owner, n); return n <= (opts.daily ?? 50); };
  const text: TextDeps = { key: TICKET_KEY, now: () => now, store, ring, sms, firstTime, countDaily };
  const saved: Array<{ owner: string; title: string; bytes: Uint8Array }> = [];
  const pdfReads: string[] = [];
  const signing: SignDeps = {
    key: TICKET_KEY, now: () => now, store, ring, sign, firstTime, countDaily,
    readPdf: async (owner, artifactId) => { pdfReads.push(`${owner}:${artifactId}`); return owner === OWNER && artifactId === "doc-1" ? { bytes: new TextEncoder().encode("%PDF-1.4 test"), pages: 2 } : null; },
    saveSigned: async (owner, title, bytes) => { saved.push({ owner, title, bytes }); return "saved-1"; },
  };
  const parts = buildTalkIntegrations({ owner: OWNER, key: TICKET_KEY, store, ring, sms, sign, now: () => now, env: opts.aligo ? RELAY_ENV : {}, documents: async () => [{ id: "doc-1", kind: "document", version: 1, title: "근로계약서", updatedAt: "2026-12-08T00:00:00Z" }] });
  const cards: TalkOutboundCard[] = [];
  const context = (said: string[], over: Partial<TalkToolContext> = {}): TalkToolContext => ({
    ownerHash: OWNER, planId: null, said, store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date(now),
    emit: (event) => { if (event.type === "card" && event.card.kind === "outbound") cards.push(event.card); },
    turn: { say: [], question: "", cards: 0 }, integrations: parts, ...over,
  });
  return { vendors, store, ring, text, signing, parts, cards, context, saved, pdfReads, setNow: (value: number) => { now = value; } };
}
const sends = (w: Awaited<ReturnType<typeof world>>) => w.vendors.calls.filter((call) => call.url.endsWith("/messages/v4/send-many/detail") || (call.url.endsWith("/documents") && call.method === "POST"));
const noKeys = (label: string, value: unknown) => { const text = JSON.stringify(value); for (const key of KEYS) assert.ok(!text.includes(key), `${label}: 열쇠 평문`); };

(async () => {
await rule("1) 도구는 카드만 — 업체 보내기 0 · 말한 휴대폰만 · 20명까지 · 같은 번호 한 번", async () => {
  const w = await world();
  const out = await SEND_TEXT_TOOL.run!(w.context([`${NUMBER} 로 예약 확인 문자 보내 줘`]), { to: [NUMBER, DIGITS], text: MESSAGE }, "call-1") as Record<string, unknown>;
  assert.equal(out.status, "waiting_for_approval"); assert.equal(out.recipients, 1, "같은 번호는 한 번");
  assert.equal(sends(w).length, 0, "도구는 보내지 않는다");
  const card = w.cards[0];
  assert.equal(card.mode, "text"); assert.equal(card.verb, "보내기"); assert.equal(card.site, "솔라피", "업체 이름(주소 줄 자리)");
  assert.deepEqual(card.rows.map((row) => row.name), ["보내는 번호", "받는 사람", "글", "종류", "요금"]);
  assert.equal(card.rows[0].value, "010-9999-0000", "보내는 번호 = 업체에 등록된 발신번호");
  assert.equal(card.rows.find((row) => row.name === "글")?.value, MESSAGE, "글 전문");
  const notSaid = await SEND_TEXT_TOOL.run!(w.context(["문자 보내 줘"]), { to: ["010-1111-2222"], text: MESSAGE }, "call-2") as Record<string, unknown>;
  assert.ok(notSaid.error, "말하지 않은 번호는 거절");
  const landline = await SEND_TEXT_TOOL.run!(w.context(["02-345-6789 로 문자"]), { to: ["02-345-6789"], text: MESSAGE }, "call-3") as Record<string, unknown>;
  assert.ok(landline.error, "휴대폰만");
  const many = Array.from({ length: TEXT_MAX_RECIPIENTS + 1 }, (_, i) => `010-5555-${String(1000 + i)}`);
  const tooMany = await SEND_TEXT_TOOL.run!(w.context([many.join(" ")]), { to: many, text: MESSAGE }, "call-4") as Record<string, unknown>;
  assert.ok(tooMany.error, `${TEXT_MAX_RECIPIENTS}명 넘으면 거절`);
  assert.equal(w.cards.length, 1, "거절이면 카드도 없다");
});

await rule("2) 광고 · 밤 거절 — 카드를 낼 때와 누를 때 모두", async () => {
  const w = await world();
  const ad = await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: "(광고) 이번 주 할인!" }, "ad") as Record<string, unknown>;
  assert.equal(ad.status, "refused"); assert.ok(isAdText(" ( 광고 ) 할인")); assert.ok(!isAdText("광고 문의 감사합니다"));
  w.setNow(NIGHT);
  const night = await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: MESSAGE }, "night") as Record<string, unknown>;
  assert.equal(night.status, "refused"); assert.equal(w.cards.length, 0);
  assert.ok(quietHours(new Date(Date.UTC(2026, 11, 8, 12, 0))), "한국 21시"); assert.ok(quietHours(new Date(Date.UTC(2026, 11, 8, 22, 59))), "한국 7시 59분"); assert.ok(!quietHours(new Date(Date.UTC(2026, 11, 8, 23, 0))), "한국 8시");
  // 저녁에 만든 카드를 밤 9시 넘어 눌러도 보내지 않는다(표 기한 30분 안)
  w.setNow(Date.UTC(2026, 11, 8, 11, 45)); // 한국 20:45
  await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: MESSAGE }, "day");
  w.setNow(Date.UTC(2026, 11, 8, 12, 1)); // 한국 21:01
  assert.deepEqual(await sendText(OWNER, w.cards[0].ticket, w.text), { ok: false, error: "night" });
  // 표에 광고 글을 넣어 서명해도 보내는 길이 다시 본다
  w.setNow(DAY);
  const forged = await signTextTicket({ v: 1, kind: "text", id: "x", owner: OWNER, provider: "solapi", from: "01099990000", to: [DIGITS], type: "SMS", text: "(광고) 할인", exp: DAY + 60_000 }, TICKET_KEY);
  assert.equal((await sendText(OWNER, forged, w.text)).ok, false);
  assert.equal(sends(w).length, 0);
});

await rule("3) 종류는 바이트로 · 어림 요금 = 단가 × 사람 수", () => {
  assert.equal(textBytes("가a"), 3);
  assert.equal(textKind("가".repeat(45)), "SMS"); assert.equal(textKind("가".repeat(46)), "LMS"); assert.equal(textKind("가".repeat(1000)), "LMS"); assert.equal(textKind("가".repeat(1001)), null);
  const solapi = findIntegration("solapi")!;
  const sms = textEstimate(solapi, "SMS", 3)!, lms = textEstimate(solapi, "LMS", 2)!;
  assert.equal(sms.total, solapi.prices!.sms * 3); assert.equal(lms.total, solapi.prices!.lms * 2);
  assert.match(sms.line, /^어림 /); assert.match(sms.line, /부가세 별도/);
});

await rule("4) 알림톡 — 업체에서 읽은 검수 템플릿만 · 변수는 코드가 채운다", async () => {
  const w = await world();
  const bad = await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], template: "없는 템플릿" }, "t0") as Record<string, unknown>;
  assert.match(String(bad.error), /예약 확인/, "있는 템플릿 이름을 알려 준다");
  const missing = await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], template: "예약 확인", variables: { 이름: "민수" } }, "t1") as Record<string, unknown>;
  assert.ok(missing.error, "변수가 빠지면 거절");
  const ok = await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], template: "예약 확인", variables: { 이름: "민수", 날짜: "12월 9일" } }, "t2") as Record<string, unknown>;
  assert.equal(ok.status, "waiting_for_approval");
  const card = w.cards.at(-1)!;
  assert.equal(card.rows.find((row) => row.name === "글")?.value, "민수님, 12월 9일 예약이 확인됐어요.");
  const sent = await sendText(OWNER, card.ticket, w.text);
  assert.ok(sent.ok);
  const body = JSON.parse(sends(w)[0].body) as { messages: Array<Record<string, unknown>> };
  assert.equal(body.messages[0].type, "ATA");
  assert.deepEqual((body.messages[0].kakaoOptions as Record<string, unknown>).variables, { "#{이름}": "민수", "#{날짜}": "12월 9일" });
});

await rule("5) 보내는 길 — 표 없이 · 고친 표 · 남의 표 · 기한 지남 · 두 번 누름 거절", async () => {
  const w = await world();
  assert.deepEqual(await sendText(OWNER, undefined, w.text), { ok: false, error: "bad_ticket" }, "카드 없이");
  await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: MESSAGE }, "c1");
  const ticket = w.cards[0].ticket!;
  const [payload, mac] = ticket.split(".");
  const tampered = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), to: ["01000000000"] })).toString("base64url")}.${mac}`;
  assert.equal((await sendText(OWNER, tampered, w.text)).ok, false, "고친 표");
  assert.equal((await sendText("owner-b", ticket, w.text)).ok, false, "남의 표");
  w.setNow(DAY + 31 * 60_000);
  assert.equal((await sendText(OWNER, ticket, w.text)).ok, false, "기한 지난 표(30분)");
  w.setNow(DAY);
  assert.equal(sends(w).length, 0);
  const first = await sendText(OWNER, ticket, w.text);
  assert.ok(first.ok && first.accepted === 1);
  assert.deepEqual(await sendText(OWNER, ticket, w.text), { ok: false, error: "already" }, "두 번 누름");
  assert.equal(sends(w).length, 1, "업체에는 한 번만");
  const sent = JSON.parse(sends(w)[0].body) as { messages: Array<{ to: string; from: string; text: string; type: string }> };
  assert.deepEqual(sent.messages[0], { to: DIGITS, from: "01099990000", text: MESSAGE, type: "SMS", autoTypeDetect: false } as never);
});

await rule("6) 하루 상한 · '보냄' 기록을 못 적으면 보내지 않는다", async () => {
  const w = await world({ daily: 1 });
  await SEND_TEXT_TOOL.run!(w.context([`${NUMBER} 010-3456-7890`]), { to: [NUMBER, "010-3456-7890"], text: MESSAGE }, "d1");
  assert.deepEqual(await sendText(OWNER, w.cards[0].ticket, w.text), { ok: false, error: "daily_limit" }, "2명 > 하루 1건");
  const v = await world();
  await SEND_TEXT_TOOL.run!(v.context([NUMBER]), { to: [NUMBER], text: MESSAGE }, "l1");
  v.store.failLog = true;
  assert.deepEqual(await sendText(OWNER, v.cards[0].ticket, v.text), { ok: false, error: "log_failed" });
  assert.equal(sends(v).length, 0, "기록을 못 적으면 보내지 않는다");
  const s = await world({ daily: 0 });
  await REQUEST_SIGNATURE_TOOL.run!(s.context([`김민수님 ${NUMBER}`]), { document: "latest", signer_name: "김민수", signer_contact: NUMBER }, "s1");
  assert.deepEqual(await requestSignature(OWNER, s.cards[0].ticket, s.signing), { ok: false, error: "daily_limit" });
  assert.equal(sends(s).length, 0);
});

await rule("7) 기록 · 지난 대화에 번호 · 글 · 서명자 없음", async () => {
  const w = await world();
  await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: MESSAGE }, "h1");
  await sendText(OWNER, w.cards[0].ticket, w.text);
  await REQUEST_SIGNATURE_TOOL.run!(w.context([`김민수님 ${NUMBER}`]), { document: "latest", signer_name: "김민수", signer_contact: NUMBER }, "h2");
  const live = await requestSignature(OWNER, w.cards[1].ticket, w.signing);
  assert.ok(live.ok);
  const log = JSON.stringify(w.store.events);
  for (const bad of [DIGITS, "01099990000", MESSAGE, "김민수", "근로계약서", "doc_fake"]) assert.ok(!log.includes(bad), `기록에 ${bad}`);
  for (const event of w.store.events) assert.deepEqual(Object.keys(event).filter((key) => !["ownerHash", "connectionId", "provider", "action", "tool", "result", "at", "context"].includes(key)), [], "기록 칸");
  for (const card of w.cards) {
    const line = outboundHistory({ ...card, chosen: "approve", result: "문자 1건을 보냈어요." });
    for (const bad of [DIGITS, "2345", MESSAGE, "김민수"]) assert.ok(!line.includes(bad), `지난 대화 줄에 ${bad}: ${line}`);
    assert.ok(!JSON.stringify(talkHistory([{ id: "m", role: "assistant", text: "", at: 0, cards: [card] }] as never)).includes(DIGITS), "AI 에게 다시 가는 지난 대화");
  }
});

await rule("8) 열쇠는 카드 · 도구 결과 · 응답 · 기록 · AI 입력 어디에도 없다", async () => {
  const w = await world();
  const outs: unknown[] = [];
  outs.push(await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: MESSAGE }, "k1"));
  outs.push(await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], template: "예약 확인", variables: { 이름: "민수", 날짜: "내일" } }, "k2"));
  outs.push(await REQUEST_SIGNATURE_TOOL.run!(w.context([`김민수님 ${NUMBER}`]), { document: "latest", signer_name: "김민수", signer_contact: NUMBER }, "k3"));
  outs.push(await sendText(OWNER, w.cards[0].ticket, w.text));
  const live = await requestSignature(OWNER, w.cards[2].ticket, w.signing);
  outs.push(live);
  w.vendors.setDocStatus("COMPLETED");
  outs.push(await checkSignature(OWNER, live.ok ? live.live : "", w.signing));
  noKeys("도구 결과 · 응답", outs);
  noKeys("카드", w.cards);
  for (const card of w.cards) { noKeys("표 속", Buffer.from(card.ticket!.split(".")[0], "base64url").toString()); noKeys("지난 대화", outboundHistory(card)); }
  noKeys("기록", w.store.events);
  noKeys("AI 에게 가는 도구 설명", [SEND_TEXT_TOOL, REQUEST_SIGNATURE_TOOL].map(({ name, description, input_schema }) => ({ name, description, input_schema })));
  noKeys("서명본", new TextDecoder().decode(w.saved[0]?.bytes ?? new Uint8Array()));
});

await rule("9) 연결이 없으면 연결 화면 카드(우리 주소만)", async () => {
  const w = await world({ connect: false });
  const out = await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: MESSAGE }, "n1") as Record<string, unknown>;
  assert.equal(out.status, "needs_connection");
  const sig = await REQUEST_SIGNATURE_TOOL.run!(w.context([`김민수님 ${NUMBER}`]), { document: "latest", signer_name: "김민수", signer_contact: NUMBER }, "n2") as Record<string, unknown>;
  assert.equal(sig.status, "needs_connection");
  assert.deepEqual(w.cards.map((card) => [card.mode, card.href]), [["need", "/plan/my/apps?integration=solapi"], ["need", "/plan/my/apps?integration=modusign"]]);
  assert.equal(cleanOutboundCard({ ...w.cards[0], href: "https://evil.example/plan/my/apps" }), null, "남의 주소는 버린다");
  assert.equal(cleanOutboundCard({ ...w.cards[0], href: "/plan/my/apps?integration=solapi&x=1" }), null);
  assert.deepEqual(await sendText(OWNER, await signTextTicket({ v: 1, kind: "text", id: "z", owner: OWNER, provider: "solapi", from: "01099990000", to: [DIGITS], type: "SMS", text: MESSAGE, exp: DAY + 60_000 }, TICKET_KEY), w.text), { ok: false, error: "not_connected" });
});

await rule("10) 서명 — 서버가 보관함에서 · 말한 서명자만 · 상태 다시 읽기 · 서명본은 한 번만", async () => {
  const w = await world();
  const notSaid = await REQUEST_SIGNATURE_TOOL.run!(w.context([NUMBER]), { document: "latest", signer_name: "박영희", signer_contact: NUMBER }, "x1") as Record<string, unknown>;
  assert.ok(notSaid.error, "말하지 않은 이름");
  const noNumber = await REQUEST_SIGNATURE_TOOL.run!(w.context(["김민수님"]), { document: "latest", signer_name: "김민수", signer_contact: NUMBER }, "x2") as Record<string, unknown>;
  assert.ok(noNumber.error, "말하지 않은 번호");
  const mail = await REQUEST_SIGNATURE_TOOL.run!(w.context(["김민수님 kim@example.invalid"]), { document: "latest", signer_name: "김민수", signer_contact: "kim@example.invalid" }, "x3") as Record<string, unknown>;
  assert.equal(mail.status, "waiting_for_approval");
  const ok = await REQUEST_SIGNATURE_TOOL.run!(w.context([`김민수님 ${NUMBER}`]), { document: "latest", signer_name: "김민수", signer_contact: NUMBER, days: 30 }, "x4") as Record<string, unknown>;
  assert.equal(ok.status, "waiting_for_approval");
  const card = w.cards.at(-1)!;
  assert.equal(card.mode, "sign"); assert.equal(card.verb, "서명 요청 보내기"); assert.equal(card.site, "모두싸인");
  assert.deepEqual(card.rows.map((row) => [row.name, row.value]), [["문서", "근로계약서"], ["서명할 사람", "김민수"], ["받을 곳", "카카오톡 010-2345-6789"], ["기한", "14일"]], "기한은 14일까지");
  assert.equal(sends(w).length, 0, "도구는 보내지 않는다");
  const route = read("app/api/talk/outbound/route.ts");
  assert.doesNotMatch(route, /base64|bytes|file/i, "화면이 보낸 파일을 받지 않는다(표만)");
  const live = await requestSignature(OWNER, card.ticket, w.signing);
  assert.ok(live.ok); assert.deepEqual(w.pdfReads, [`${OWNER}:doc-1`], "문서는 서버가 이 계정 보관함에서");
  const created = JSON.parse(sends(w)[0].body) as { participants: Array<{ name: string; signingMethod: { type: string; value: string }; signingDuration: number }> };
  assert.deepEqual([created.participants[0].name, created.participants[0].signingMethod, created.participants[0].signingDuration], ["김민수", { type: "KAKAO", value: DIGITS }, 14 * 24 * 60]);
  assert.deepEqual(await requestSignature(OWNER, card.ticket, w.signing), { ok: false, error: "already" }, "두 번 누름");
  assert.equal((await requestSignature(OWNER, live.ok ? live.live : "", w.signing)).ok, false, "보낸 뒤 표로 다시 보내지 못한다");
  const liveTicket = live.ok ? live.live : "";
  assert.equal((await checkSignature("owner-b", liveTicket, w.signing)).ok, false, "남의 표");
  assert.equal((await checkSignature(OWNER, card.ticket, w.signing)).ok, false, "보내기 전 표로는 상태를 읽지 않는다");
  const waiting = await checkSignature(OWNER, liveTicket, w.signing);
  assert.ok(waiting.ok && waiting.state === "waiting"); assert.equal(w.saved.length, 0);
  w.vendors.setDocStatus("COMPLETED");
  const done = await checkSignature(OWNER, liveTicket, w.signing);
  assert.ok(done.ok && done.state === "done" && done.artifactId === "saved-1");
  assert.equal(w.saved.length, 1); assert.match(w.saved[0].title, /서명본/); assert.equal(new TextDecoder().decode(w.saved[0].bytes.slice(0, 4)), "%PDF");
  await checkSignature(OWNER, liveTicket, w.signing);
  assert.equal(w.saved.length, 1, "서명본은 한 번만");
  const missing = await world();
  await REQUEST_SIGNATURE_TOOL.run!(missing.context([`김민수님 ${NUMBER}`]), { document: "doc-404", signer_name: "김민수", signer_contact: NUMBER }, "x5");
  assert.equal(missing.cards.length, 0, "보관함에 없는 문서는 카드도 없다");
});

await rule("11) 스위치 — 보내기 꺼짐 → 도구가 AI 에게 가지 않는다 · 길은 404", async () => {
  const w = await world();
  const names = (context: TalkToolContext) => readyTools(TALK_TOOLS, context).map((tool) => tool.name);
  assert.ok(TALK_TOOLS.includes(SEND_TEXT_TOOL) && TALK_TOOLS.includes(REQUEST_SIGNATURE_TOOL), "대화 도구 표에 있다");
  const off = w.context([], { integrations: undefined });
  assert.ok(!names(off).includes("send_text") && !names(off).includes("request_signature"), "부품이 없으면 AI 에게 가지 않는다");
  assert.ok(names(w.context([])).includes("send_text") && names(w.context([])).includes("request_signature"));
  const server = read("lib/integrations/server.ts");
  assert.match(server, /if \(!identity \|\| !integrationsSendEnabled\(process\.env\)\) return null;/, "보내기 스위치가 꺼지면 부품 · 길 deps 모두 없음");
  assert.match(server, /async function vendorIntegrations[\s\S]*?const ready = await base\(identity\);\s*if \(!ready \|\| !identity\) return undefined;/);
  // 자체 서명 링크(lib/sign-link)는 따로 켜는 스위치 — 꺼져 있으면 업체 부품만(아래 실제 호출이 undefined 를 확인)
  assert.match(server, /export async function talkIntegrations[\s\S]*?ownSignIntegrations\(identity\.ownerHash\)[\s\S]*?await vendorIntegrations\(identity\)/);
  assert.match(read("app/api/talk/route.ts"), /talkIntegrations\(identity\)/);
  const route = read("app/api/talk/outbound/route.ts");
  assert.match(route, /if \(!deps\) return notFound\(\);[\s\S]*if \(!deps\) return notFound\(\);/, "deps 가 없으면 404");
  assert.match(route, /if \(!identity\) return notFound\(\);/);
  assert.match(route, /crossSiteBlocked/);
  const { textDeps, signDeps, talkIntegrations } = await import("../lib/integrations/server");
  const saved = process.env.INTEGRATIONS_SEND_ENABLED;
  delete process.env.INTEGRATIONS_SEND_ENABLED;
  assert.equal(process.env.SIGN_LINK_ENABLED, undefined, "서명 링크 스위치도 꺼진 채");
  assert.equal(await textDeps({ ownerHash: OWNER }), null); assert.equal(await signDeps({ ownerHash: OWNER }, "http://localhost"), null); assert.equal(await talkIntegrations({ ownerHash: OWNER }), undefined);
  if (saved !== undefined) process.env.INTEGRATIONS_SEND_ENABLED = saved;
});

await rule("12) 카드 저장 · 화면 — 저장 정리 · 답한 카드 · 화면은 표만 보낸다", async () => {
  const w = await world();
  await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: `${MESSAGE}\n변경은 답장 주세요.` }, "s1");
  const card = w.cards[0];
  assert.deepEqual(cleanTalkCard(card as never), card, "저장 정리 뒤 그대로(글 전문 · 줄바꿈 포함)");
  assert.equal(cleanTalkCard({ ...card, ticket: "not a ticket" } as never), null, "표 모양이 틀리면 버린다");
  const patched = patchOutboundCard([{ id: "m", cards: [card] }], card.id, { chosen: "approve", result: "문자 1건을 보냈어요." });
  assert.equal((patched[0].cards[0] as TalkOutboundCard).chosen, "approve");
  const view = read("app/plan/talk/TalkOutbound.tsx");
  assert.match(view, /JSON\.stringify\(\{ action, ticket \}\)/, "화면은 표만 보낸다(번호 · 글을 다시 보내지 않는다)");
  assert.match(view, /if \(pressed\.current \|\| card\.chosen/, "두 번 누름은 화면에서도 막는다");
  assert.match(view, /disabled=\{Boolean\(chosen\)\}/, "답한 카드는 단추가 다시 살아나지 않는다");
  assert.match(read("app/plan/talk/TalkCards.tsx"), /card\.kind === "outbound"/);
  assert.match(read("app/plan/talk/Talk.tsx"), /onOutbound=\{saveOutbound\}/);
});

await rule("13) 알리고 — 문자는 알리고 먼저 · 알림톡은 솔라피 · 카드 → [보내기] → 중계 한 번 · 규칙 그대로", async () => {
  const w = await world({ aligo: true });
  const relaySends = () => w.vendors.calls.filter((call) => call.url.endsWith(ALIGO_RELAY_PATH) && JSON.parse(call.body).op === "send");
  const out = await SEND_TEXT_TOOL.run!(w.context([`${NUMBER} 로 문자`]), { to: [NUMBER], text: MESSAGE }, "a1") as Record<string, unknown>;
  assert.equal(out.status, "waiting_for_approval");
  const card = w.cards[0];
  assert.equal(card.site, "알리고", "연결이 둘이면 문자는 알리고 먼저");
  assert.deepEqual(card.rows.map((row) => row.name), ["보내는 번호", "받는 사람", "글", "종류"], "알리고 요금은 확인 못 해 요금 줄 없음");
  assert.equal(card.rows[0].value, "02-1234-5678", "보내는 번호 = 손님이 적은 번호");
  assert.equal(relaySends().length, 0, "도구는 보내지 않는다");
  const sent = await sendText(OWNER, card.ticket, w.text);
  assert.ok(sent.ok && sent.accepted === 1, JSON.stringify(sent));
  assert.equal(relaySends().length, 1, "중계에 한 번");
  const body = JSON.parse(relaySends()[0].body) as Record<string, unknown>;
  assert.deepEqual([body.version, body.kind, body.op, body.sender, body.receivers, body.msg, body.msgType], [5, "customer-key", "send", "0212345678", [DIGITS], MESSAGE, "SMS"]);
  assert.equal(w.vendors.relayRejected, 0, "서명이 맞다");
  assert.ok(w.vendors.calls.every((call) => !call.url.includes("aligo.in")), "알리고 직접 호출 0");
  assert.deepEqual(await sendText(OWNER, card.ticket, w.text), { ok: false, error: "already" });
  // 알림톡은 솔라피로
  await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], template: "예약 확인", variables: { 이름: "민수", 날짜: "내일" } }, "a2");
  assert.equal(w.cards.at(-1)!.site, "솔라피", "알림톡은 솔라피");
  // 규칙 그대로 — 말하지 않은 번호 · 21명 · 광고 · 밤
  assert.ok(((await SEND_TEXT_TOOL.run!(w.context(["문자"]), { to: ["010-1111-2222"], text: MESSAGE }, "a3")) as Record<string, unknown>).error);
  const many = Array.from({ length: TEXT_MAX_RECIPIENTS + 1 }, (_, i) => `010-5555-${String(1000 + i)}`);
  assert.ok(((await SEND_TEXT_TOOL.run!(w.context([many.join(" ")]), { to: many, text: MESSAGE }, "a4")) as Record<string, unknown>).error);
  assert.equal(((await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: "(광고) 할인" }, "a5")) as Record<string, unknown>).status, "refused");
  w.setNow(Date.UTC(2026, 11, 8, 11, 45)); // 한국 20:45 에 카드
  await SEND_TEXT_TOOL.run!(w.context([NUMBER]), { to: [NUMBER], text: MESSAGE }, "a6");
  w.setNow(Date.UTC(2026, 11, 8, 12, 1)); // 한국 21:01 에 누름
  assert.deepEqual(await sendText(OWNER, w.cards.at(-1)!.ticket, w.text), { ok: false, error: "night" });
  assert.equal(relaySends().length, 1, "거절이면 중계에 가지 않는다");
  noKeys("카드 · 결과", [w.cards, sent]);
  const log = JSON.stringify(w.store.events);
  for (const bad of [DIGITS, "0212345678", MESSAGE, ALIGO_KEY, ALIGO_USER]) assert.ok(!log.includes(bad), `기록에 ${bad}`);
});

if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\nintegrations-send: all rules passed");
})().catch((error) => { console.error(error); process.exit(1); });
