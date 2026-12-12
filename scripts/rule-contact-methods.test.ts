import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 연락 방법 고르기 — 2026-12-12 사장님 "전화걸기보다는 두개다 보여주는게 좋을것같애 전화 / 문자 혹은 인스타DM,메일보내기등 선택지가있을경우에 말이야!! 문자는 본인핸드폰으로 보내고"
 *   표 한 곳 data/talk/contact-methods.json · 코드 한 곳 lib/talk/contact.ts · AI 도구 하나 contact_counterpart(lib/talk/contact-tool.ts) · 카드 app/plan/talk/TalkContact.tsx
 * 칸(실제 AI · 네트워크 0):
 *   1) 표와 코드 1:1 — 표의 needs · opens 마다 코드 한 줄, 코드에만 있는 꼴 · 여는 방식 없음 · 방법 id 하나뿐
 *   2) 확인된 값의 방법이 둘 이상이면 한 카드에 모두 보인다(방법 줄마다 값)
 *   3) 값이 없거나 확인되지 않은 방법은 보이지 않는다(손님 말 · 이번 차례 검색 결과에 없는 번호 · 계정 · 주소) — 하나도 없으면 카드 없음
 *   4) 유선 · 대표 번호(02 · 031 · 070 · 15XX …)에는 문자 방법이 없다 — 휴대폰 번호(01X)에만
 *   5) 문자 · DM · 메일은 서버 발송 길을 타지 않는다 — 도구 · 카드 · 링크 코드에 서버 부르기 · 문자 업체 · 연동 발송 없음, 도구가 연동 부품을 건드리지 않는다
 *   6) 링크의 번호 · 본문 · 제목이 카드에 보인 것과 같다(인코딩 포함 · iOS · 안드로이드 · 그 밖)
 *   7) 방법이 AI 전화 하나면 예전 전화 카드(kind call) 그대로 · 다른 방법 하나면 그 방법의 확인 단계만([다른 방법] 없음)
 *   8) 전화 스위치가 꺼져 있어도 도구는 있고 문자 · DM · 메일 · 직접 전화는 보인다(AI 대신 걸기만 빠진다 — 전화 길의 스위치 뜻 그대로)
 *   9) AI 전화를 고르면 그 자리가 예전 승인 카드(통화표 그대로) · 다른 방법을 고르면 확인 단계(쓸 글 + 여는 단추 하나) · [다른 방법]으로 되돌아간다
 *  10) 카드 글 규칙 — 종류 표(data/talk/card-text.json kinds) · 집중 값(emphasis) · 상태 표(status)에 등록 · '상태' 칸 · 되풀이 도움 문장 없음 · 장면(방법 2 · 4 · 1 · 문자 고른 뒤)
 *  11) 저장 · 기록 — 대화 기록을 지나도 카드가 그대로(고른 방법 · 연 방법) · 꼴이 틀린 값의 방법은 버린다 · AI 에게 보내는 기록 줄에 번호 · 주소가 없다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const textOf = (html: string) => html.replace(/<br\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#x27;/g, "'").replace(/⁠/g, "").replace(/ /g, " ");

async function main() {
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  const req = Module.createRequire(import.meta.url);
  const TABLE = JSON.parse(read("data/talk/contact-methods.json")) as { methods: { id: string; needs: string; opens: string; agent?: string; label: string; verb: string; field: string }[] };
  const contact = await import("../lib/talk/contact");
  const { CONTACT_TOOL } = await import("../lib/talk/contact-tool");
  const { PLACE_CALL_TOOL } = await import("../lib/phone/tool");
  const { TALK_TOOLS, readyTools } = await import("../lib/talk/tools");
  const { searchPool } = await import("../lib/providers/pool");
  const cardFile = await import("../lib/talk/contact-card");
  const { TalkCardView } = req("../app/plan/talk/TalkCards") as typeof import("../app/plan/talk/TalkCards");
  type Ctx = import("../lib/talk/tools").TalkToolContext;
  type Card = import("../lib/talk/protocol").TalkCard;

  const phone = { business: async () => "가나다 카페", prepare: async () => ({ callId: "c1", ticket: `${"a".repeat(40)}.${"b".repeat(43)}`, disclosure: "오늘창업 AI 가 가나다 카페를 대신해 거는 전화예요." }) };
  const ctx = (said: string[], extra: Partial<Ctx> = {}) => {
    const cards: Card[] = [];
    const context: Ctx = { ownerHash: "h", planId: null, said, store: {} as Ctx["store"], remoteAvailable: false, now: () => new Date("2026-12-12T03:00:00Z"), emit: (event) => { if (event.type === "card") cards.push(event.card); }, turn: { say: [], question: "", cards: 0 }, ...extra };
    return { context, cards };
  };
  const ask = { purpose: "명함 견적 문의", counterpart: "한빛인쇄", questions: ["명함 200장 가격", "받는 날"], message: "안녕하세요. 명함 200장 견적 부탁드려요 & 언제 받을 수 있나요? #급함 100%" };
  const run = async (said: string[], input: Record<string, unknown>, extra: Partial<Ctx> = {}) => {
    const { context, cards } = ctx(said, extra);
    const out = await CONTACT_TOOL.run!(context, { ...ask, ...input }, "tool-1") as Record<string, unknown>;
    return { out, cards, context };
  };
  const contactCard = (cards: Card[]) => { assert.equal(cards.length, 1, `카드 하나(${cards.length})`); const card = cards[0]!; assert.equal(card.kind, "contact", `종류 ${card.kind}`); return card as Extract<Card, { kind: "contact" }>; };
  const noop = () => undefined;
  const draw = (card: Card) => renderToStaticMarkup(createElement(TalkCardView, { card, live: true, hasPlan: false, onOpen: noop, onPlanReady: noop, onWork: noop, onSay: noop, onLine: noop, onApproved: noop, onKept: noop, onCall: noop } as never));
  const rows = (html: string) => [...html.matchAll(/data-contact-method="([a-z]+)"/g)].map((match) => match[1]!);
  const SAID_ALL = "한빛인쇄 번호는 010-2345-6789 이고 인스타는 @hanbit_print, 메일은 hello@hanbit.example 이야. 명함 200장 얼마인지 물어봐 줘";

  await rule("1) 표와 코드 1:1 — needs · opens 마다 코드 한 줄, 코드에만 있는 꼴 없음 · 방법 id 하나뿐", () => {
    const ids = TABLE.methods.map((method) => method.id);
    assert.equal(new Set(ids).size, ids.length, "방법 id 하나뿐");
    assert.deepEqual(contact.CONTACT_METHODS.map((method) => method.id), ids, "코드가 읽는 방법 = 표 순서 그대로");
    assert.deepEqual(Object.keys(contact.CONTACT_NEEDS).sort(), [...new Set(TABLE.methods.map((method) => method.needs))].sort(), "값 꼴(needs) 1:1");
    assert.deepEqual(Object.keys(contact.CONTACT_OPENERS).sort(), [...new Set(TABLE.methods.map((method) => method.opens))].sort(), "여는 방식(opens) 1:1");
    for (const method of TABLE.methods) assert.ok(method.label && method.verb && method.field, `${method.id}: 글`);
    assert.deepEqual(TABLE.methods.filter((method) => method.agent).map((method) => [method.id, method.agent]), [["call", "ai_call"]], "AI 가 대신 하는 길은 전화 하나(문자는 손님 휴대폰)");
    // 카드는 표를 읽는다 — 방법 이름 · 단추 글을 화면 코드에 바로 쓰지 않는다
    const view = strip(read("app/plan/talk/TalkContact.tsx"));
    for (const method of TABLE.methods) { assert.ok(!view.includes(`"${method.label}"`), `TalkContact.tsx 에 '${method.label}' 글`); assert.ok(!view.includes(`"${method.verb}"`), `TalkContact.tsx 에 '${method.verb}' 글`); }
  });

  await rule("2) 확인된 값의 방법이 둘 이상이면 한 카드에 모두 보인다", async () => {
    const { cards, out } = await run([SAID_ALL], { number: "010-2345-6789", instagram: "@hanbit_print", email: "hello@hanbit.example" });
    const card = contactCard(cards);
    assert.deepEqual(card.methods.map((method) => method.id), ["call", "sms", "instagram", "email"], "표 순서 그대로 넷");
    assert.equal(card.call, undefined, "전화 스위치가 없으면 AI 대신 걸기 없음(직접 전화)");
    const html = draw(card);
    assert.deepEqual(rows(html), ["call", "sms", "instagram", "email"], "방법 줄 넷");
    for (const value of ["010-2345-6789", "@hanbit_print", "hello@hanbit.example"]) assert.ok(textOf(html).includes(value), `값 '${value}'이 보인다`);
    assert.match(html, /data-contact-state="pick"/);
    assert.equal(out.status, "waiting_for_choice");
    assert.equal(typeof CONTACT_TOOL.ends === "function" ? CONTACT_TOOL.ends(out) : CONTACT_TOOL.ends, true, "카드를 냈으면 차례가 끝난다");
    // 둘(전화 + 문자)
    const two = contactCard((await run(["한빛인쇄 010-2345-6789 에 물어봐 줘"], { number: "010-2345-6789" })).cards);
    assert.deepEqual(rows(draw(two)), ["call", "sms"]);
  });

  await rule("3) 값이 없거나 확인되지 않은 방법은 보이지 않는다 — 손님 말 · 이번 차례 검색 결과에 있는 값만", async () => {
    // 인스타 · 메일은 AI 가 지어냄(손님 말에 없음) → 전화 · 문자만
    const made = contactCard((await run(["한빛인쇄 010-2345-6789 에 명함 값 물어봐 줘"], { number: "010-2345-6789", instagram: "hanbit.print.official", email: "contact@hanbit.example" })).cards);
    assert.deepEqual(made.methods.map((method) => method.id), ["call", "sms"]);
    // 번호도 지어냄 → 메일만(손님이 말한 메일)
    const mailOnly = contactCard((await run(["한빛인쇄 메일 hello@hanbit.example 로 명함 값 물어봐 줘"], { number: "02-9999-0000", email: "hello@hanbit.example" })).cards);
    assert.deepEqual(mailOnly.methods.map((method) => method.id), ["email"]);
    // 아무것도 확인되지 않으면 카드 없이 오류(번호를 물어보라)
    const none = await run(["한빛인쇄에 명함 값 물어봐 줘"], { number: "02-1111-2222", instagram: "hanbit" });
    assert.equal(none.cards.length, 0); assert.ok(none.out.error, "오류로 돌려준다");
    // 이번 차례 검색 결과에 나온 값은 확인된 값(손님이 말하지 않아도) — 검색 결과의 글 · 주소
    const pool = searchPool();
    pool.add({ title: "한빛인쇄 - 명함 전문", url: "https://www.instagram.com/hanbit_print/", snippet: "문의 031-555-1234 · hanbit@print.example" });
    const found = contactCard((await run(["성수동 명함 인쇄소 찾아서 값 물어봐 줘"], { number: "031-555-1234", instagram: "hanbit_print", email: "hanbit@print.example" }, { searched: pool })).cards);
    assert.deepEqual(found.methods.map((method) => method.id), ["call", "instagram", "email"], "검색 결과의 값 · 유선이라 문자 없음");
    // 꼴이 틀린 값(짧은 번호 · 긴급 · 해외 · 계정 꼴 아님 · 주소 꼴 아님)은 확인되어도 없다
    for (const [field, value] of [["number", "119"], ["number", "+1 415 555 0100"], ["number", "060-700-1234"], ["instagram", "hanbit print!"], ["email", "hello@"]] as const) {
      const bad = await run([`한빛인쇄 ${value} 로 물어봐 줘`], { [field]: value });
      assert.equal(bad.cards.length, 0, `${field} '${value}'`);
    }
  });

  await rule("4) 유선 · 대표 번호에는 문자 방법이 없다 — 휴대폰 번호에만", async () => {
    for (const number of ["02-1234-5678", "031-555-1234", "070-1234-5678", "1588-1234", "080-123-4567", "0505-1234-5678"]) {
      const methods = contact.contactMethods(contact.verifyContacts({ phone: number }, [number])).map((method) => method.id);
      assert.deepEqual(methods, ["call"], `${number}: 전화만`);
    }
    for (const number of ["010-2345-6789", "01023456789", "+82 10-2345-6789", "011-234-5678"]) {
      const methods = contact.contactMethods(contact.verifyContacts({ phone: number }, [number])).map((method) => method.id);
      assert.deepEqual(methods, ["call", "sms"], `${number}: 전화 + 문자`);
    }
  });

  await rule("5) 문자 · DM · 메일은 서버 발송 길을 타지 않는다 — 손님 기기의 링크만", async () => {
    for (const file of ["lib/talk/contact.ts", "lib/talk/contact-card.ts", "lib/talk/contact-tool.ts", "app/plan/talk/TalkContact.tsx"]) {
      const source = strip(read(file));
      assert.doesNotMatch(source, /fetch\(|\/api\/|aligo|solapi|integrations\/|sendText|send_text|outbound|XMLHttpRequest|sendBeacon/i, `${file}: 서버 · 문자 업체 · 연동 발송`);
    }
    // 도구는 연동 부품(서버 문자)을 건드리지 않는다 — 건드리면 터진다
    const trap = new Proxy({}, { get: () => { throw new Error("연동 발송 부품을 건드렸어요"); } }) as Ctx["integrations"];
    const { cards } = await run([SAID_ALL], { number: "010-2345-6789", instagram: "@hanbit_print", email: "hello@hanbit.example" }, { integrations: trap });
    const card = contactCard(cards);
    for (const method of card.methods) {
      const href = contact.contactHref(method, { message: card.message, subject: card.title }, "ios") ?? "";
      assert.match(href, /^(tel|sms|mailto):|^https:\/\/ig\.me\/m\//, `${method.id}: 손님 기기 링크 '${href.slice(0, 30)}'`);
    }
  });

  await rule("6) 링크의 번호 · 본문 · 제목이 카드에 보인 것과 같다(인코딩 · iOS · 안드로이드 · 그 밖)", async () => {
    const { cards } = await run([SAID_ALL], { number: "010-2345-6789", instagram: "@hanbit_print", email: "hello@hanbit.example", message: "안녕하세요.\n명함 200장 & 300장 값? #급함 100% 😊 a+b=c" });
    const card = contactCard(cards);
    const shownMessage = (picked: string) => { const html = draw({ ...card, picked } as Card); const match = /data-contact-message=""[^>]*>([\s\S]*?)<\/dd>/.exec(html); assert.ok(match, `${picked}: 보낼 글 칸`); return { html, message: textOf(match![1]!) }; };
    const sms = card.methods.find((method) => method.id === "sms")!;
    const { html: smsHtml, message } = shownMessage("sms");
    assert.equal(message, card.message, "카드에 보인 글 = 카드의 글(잘라 내지 않는다)");
    for (const platform of ["ios", "android", null] as const) {
      const href = contact.contactHref(sms, { message: card.message, subject: card.title }, platform)!;
      const parsed = /^sms:(\d+)(\?&body=|&body=|\?body=)(.*)$/.exec(href);
      assert.ok(parsed, `${platform}: 문자 링크 꼴 '${href.slice(0, 40)}'`);
      assert.equal(parsed![2], platform === "ios" ? "&body=" : platform === "android" ? "?body=" : "?&body=", `${platform}: 본문 붙이는 꼴`);
      assert.equal(parsed![1], "01023456789", `${platform}: 받는 번호 숫자`);
      assert.ok(textOf(smsHtml).includes("010-2345-6789"), "카드에 보인 번호");
      assert.equal(decodeURIComponent(parsed![3]!), message, `${platform}: 본문 = 카드에 보인 글`);
      assert.doesNotMatch(parsed![3]!, /[&?#\s+]/, `${platform}: 본문 안 & ? # 빈칸이 링크를 깨지 않는다`);
    }
    // 그린 단추의 링크도 같은 함수(그 밖 기기 꼴)
    assert.ok(smsHtml.includes(`href="${contact.contactHref(sms, { message: card.message, subject: card.title }, null)!.replace(/&/g, "&amp;")}"`), "단추 링크 = contactHref");
    // 메일 — 받는 주소 · 제목 · 본문
    const mail = card.methods.find((method) => method.id === "email")!;
    const { html: mailHtml, message: mailMessage } = shownMessage("email");
    const mailHref = new URL(contact.contactHref(mail, { message: card.message, subject: card.title }, "android")!);
    assert.equal(mailHref.protocol, "mailto:"); assert.equal(mailHref.pathname, "hello@hanbit.example");
    assert.equal(mailHref.searchParams.get("subject"), card.title); assert.ok(textOf(mailHtml).includes(card.title), "제목이 카드에 보인다");
    assert.equal(decodeURIComponent(/body=([^&]*)/.exec(mailHref.search)![1]!), mailMessage, "메일 본문 = 카드에 보인 글");
    // 인스타 — 그 계정 대화 화면 · 복사할 글 = 카드에 보인 글
    const ig = card.methods.find((method) => method.id === "instagram")!;
    assert.equal(contact.contactHref(ig, { message: card.message, subject: card.title }, "ios"), "https://ig.me/m/hanbit_print");
    const { html: igHtml, message: igMessage } = shownMessage("instagram");
    assert.equal(igMessage, card.message); assert.match(igHtml, /data-contact-copy=""/, "열기 전에 글을 복사하는 단추");
    // 전화(직접) — 번호만
    const call = card.methods.find((method) => method.id === "call")!;
    assert.equal(contact.contactHref(call, { message: card.message, subject: card.title }, "ios"), "tel:01023456789");
  });

  await rule("7) 방법이 AI 전화 하나면 예전 전화 카드 그대로 · 다른 방법 하나면 그 확인 단계만", async () => {
    const said = ["한빛인쇄 02-1234-5678 에 명함 200장 얼마인지 전화해서 물어봐 줘"];
    const old = ctx(said, { phone });
    const before = await PLACE_CALL_TOOL.run!(old.context, { purpose: ask.purpose, counterpart: ask.counterpart, number: "02-1234-5678", questions: ask.questions }, "tool-1");
    const now = await run(said, { number: "02-1234-5678" }, { phone });
    assert.deepEqual(now.cards, old.cards, "같은 전화 카드(kind call · 통화표 · 물을 것 · 첫마디)");
    assert.deepEqual(now.out, before, "같은 도구 결과(걸지 않음 · 승인 기다림)");
    assert.deepEqual(now.context.turn!.say, old.context.turn!.say, "같은 앞 줄");
    // 메일 하나 → 확인 단계(쓸 글 + 여는 단추)만, [다른 방법] 없음
    const mail = contactCard((await run(["메일 hello@hanbit.example 로 물어봐 줘"], { email: "hello@hanbit.example" })).cards);
    const html = draw(mail);
    assert.match(html, /data-contact-state="confirm"/); assert.deepEqual(rows(html), [], "방법 줄 없음");
    assert.doesNotMatch(html, /data-contact-other/, "[다른 방법] 없음");
    assert.equal([...html.matchAll(/data-contact-open=""/g)].length, 1, "여는 단추 하나");
    // 유선 번호 하나 + 전화 스위치 꺼짐 → 직접 전화 확인 단계(전화 앱)
    const tel = contactCard((await run(said, { number: "02-1234-5678" })).cards);
    const telHtml = draw(tel);
    assert.match(telHtml, /data-contact-state="confirm"/); assert.match(telHtml, /href="tel:0212345678"/);
  });

  await rule("8) 전화 스위치가 꺼져 있어도 도구는 있고 문자 · DM · 메일 · 직접 전화는 보인다", async () => {
    const off = ctx(["안녕"]).context;
    assert.ok(TALK_TOOLS.some((tool) => tool.name === "contact_counterpart"), "도구 표에 contact_counterpart");
    assert.ok(readyTools(TALK_TOOLS, off).some((tool) => tool.name === "contact_counterpart"), "전화 스위치 없이도 AI 에게 준다");
    assert.ok(readyTools(TALK_TOOLS, { ...off, phone }).some((tool) => tool.name === "contact_counterpart"));
    assert.equal(readyTools(TALK_TOOLS, { ...off, phone }).filter((tool) => /call|contact/.test(tool.name)).length, 1, "AI 가 내는 연락 도구는 하나");
    assert.ok(!PLACE_CALL_TOOL.available!(off), "AI 대신 걸기는 여전히 스위치 + 업체가 있을 때만");
    // 스위치가 켜져 있고 손님이 말한 번호면 AI 대신 걸기(통화표) + 문자
    const on = contactCard((await run([SAID_ALL], { number: "010-2345-6789" }, { phone })).cards);
    assert.ok(on.call?.ticket, "통화표"); assert.deepEqual(on.methods.map((method) => method.id), ["call", "sms"]);
    // 검색 결과에서 온 번호는 AI 가 대신 걸지 않는다(손님이 말한 번호만 — 예전 규칙) → 직접 전화
    const pool = searchPool();
    pool.add({ title: "한빛인쇄", url: "https://hanbit.example/", snippet: "문의 010-2345-6789" });
    const found = contactCard((await run(["명함 인쇄소 찾아서 물어봐 줘"], { number: "010-2345-6789" }, { phone, searched: pool })).cards);
    assert.equal(found.call, undefined, "손님이 말하지 않은 번호 — 통화표 없음");
    assert.deepEqual(found.methods.map((method) => method.id), ["call", "sms"]);
  });

  await rule("9) AI 전화를 고르면 예전 승인 카드 · 다른 방법을 고르면 확인 단계 · [다른 방법]으로 되돌아간다", async () => {
    const card = contactCard((await run([SAID_ALL], { number: "010-2345-6789", email: "hello@hanbit.example" }, { phone })).cards);
    const messages = [{ id: "m1", role: "assistant" as const, text: "", at: 1, cards: [card as Card] }];
    const called = cardFile.patchContactCard(messages, card.id, { picked: "call" });
    const callCard = called[0]!.cards![0]!;
    assert.equal(callCard.kind, "call", "그 자리가 예전 전화 카드");
    if (callCard.kind === "call") { assert.equal(callCard.ticket, card.call!.ticket); assert.equal(callCard.counterpart, card.counterpart); assert.deepEqual(callCard.questions, card.questions); assert.equal(callCard.id, card.id); }
    const { cleanCallCard } = await import("../lib/talk/call-card");
    assert.ok(cleanCallCard(callCard as never), "저장 문을 지나는 전화 카드");
    assert.match(draw(callCard), /data-talk-card="call"/, "승인 카드로 그린다");
    // 문자 고름 → 확인 단계(받는 번호 · 보낼 글 · [다른 방법] · 여는 단추 하나), 표 '보내기 전'
    const { CARD_STATUS } = await import("../lib/talk/card-text");
    const sms = cardFile.patchContactCard(messages, card.id, { picked: "sms" })[0]!.cards![0]! as Extract<Card, { kind: "contact" }>;
    assert.equal(sms.picked, "sms");
    const html = draw(sms);
    assert.match(html, /data-contact-state="confirm"/); assert.match(html, /data-contact-other=""/);
    assert.equal([...html.matchAll(/data-contact-open=""/g)].length, 1);
    assert.ok(textOf(html).includes((CARD_STATUS as Record<string, Record<string, string>>).contact!.send!), "표 '보내기 전'");
    // 열었으면 표 '열어 둠'
    const opened = draw({ ...sms, opened: ["sms"] } as Card);
    assert.ok(textOf(opened).includes((CARD_STATUS as Record<string, Record<string, string>>).contact!.opened!), "연 뒤 표");
    // 되돌림
    const back = cardFile.patchContactCard([{ ...messages[0]!, cards: [sms] }], card.id, { picked: null })[0]!.cards![0]! as Extract<Card, { kind: "contact" }>;
    assert.equal(back.picked, undefined); assert.match(draw(back), /data-contact-state="pick"/);
    // 통화표가 없는 카드에서 전화를 고르면 직접 전화 확인 단계(전화 앱)
    const plain = contactCard((await run([SAID_ALL], { number: "010-2345-6789" })).cards);
    const telPick = cardFile.patchContactCard([{ ...messages[0]!, cards: [plain] }], plain.id, { picked: "call" })[0]!.cards![0]!;
    assert.equal(telPick.kind, "contact"); assert.match(draw(telPick), /href="tel:01023456789"/);
  });

  await rule("10) 카드 글 규칙 — 종류 · 집중 값 · 상태 표에 등록 · '상태' 칸 · 되풀이 도움 문장 없음 · 장면 넷", async () => {
    const table = JSON.parse(read("data/talk/card-text.json")) as { kinds: Record<string, string[]>; emphasis: Record<string, { roles?: Record<string, string>; pairs?: string[] }>; status: Record<string, Record<string, string>> };
    assert.deepEqual(table.kinds.contact, ["kind:contact-two", "kind:contact-four", "kind:contact-one", "kind:contact-sms-picked"], "장면: 방법 2 · 4 · 1 · 문자 고른 뒤");
    assert.ok(table.emphasis.contact?.roles?.pair, "집중 값: 상대 · 받는 곳");
    assert.ok(table.status.contact?.send && table.status.contact?.call && table.status.contact?.opened, "상태 표");
    const samples = JSON.parse(read("lib/talk/card-fixture-samples.json")) as { kinds: { key: string; card: Card }[] };
    const { cardHelperLine } = await import("../lib/talk/card-text");
    const want: Record<string, { state: string; methods: number }> = { "contact-two": { state: "pick", methods: 2 }, "contact-four": { state: "pick", methods: 4 }, "contact-one": { state: "confirm", methods: 0 }, "contact-sms-picked": { state: "confirm", methods: 0 } };
    for (const [key, expect] of Object.entries(want)) {
      const sample = samples.kinds.find((item) => item.key === key);
      assert.ok(sample && sample.card.kind === "contact", `장면 ${key}`);
      const cleaned = cardFile.cleanContactCard(sample!.card as never);
      assert.ok(cleaned, `${key}: 저장 문을 지나는 가짜 카드`);
      const html = draw(sample!.card);
      assert.match(html, new RegExp(`data-contact-state="${expect.state}"`), `${key}: ${expect.state}`);
      assert.equal(rows(html).length, expect.methods, `${key}: 방법 줄 ${expect.methods}`);
      assert.doesNotMatch(html, /<dt[^>]*>\s*상태\s*<\/dt>/, `${key}: '상태' 칸`);
      for (const line of html.replace(/<(b|small)[^>]*data-card-tag[^>]*>[^<]*<\/(b|small)>/g, "").replace(/<[^>]+>/g, "\n").split("\n")) assert.equal(cardHelperLine(line), "", `${key}: 글 줄 '${line.trim()}'`);
    }
    // 네 방법 장면은 AI 대신 걸기(통화표)가 있는 카드 — 고르면 예전 승인 카드
    const four = samples.kinds.find((item) => item.key === "contact-four")!.card as Extract<Card, { kind: "contact" }>;
    assert.ok(four.call?.ticket, "네 방법 장면은 통화표가 있다");
  });

  await rule("11) 저장 · 기록 — 고른 · 연 방법은 그대로, 꼴이 틀린 값의 방법은 버린다 · AI 기록 줄에 번호 · 주소 없음", async () => {
    const { cleanTalkMessages, talkHistoryOf } = await import("../lib/talk/storage") as unknown as { cleanTalkMessages: (raw: unknown) => import("../lib/talk/protocol").TalkMessage[]; talkHistoryOf?: unknown };
    void talkHistoryOf;
    const card = contactCard((await run([SAID_ALL], { number: "010-2345-6789", instagram: "@hanbit_print", email: "hello@hanbit.example" })).cards);
    const kept = cleanTalkMessages([{ id: "m1", role: "assistant", text: "", at: 1, cards: [{ ...card, picked: "sms", opened: ["sms"] }] }])[0]!.cards![0]! as Extract<Card, { kind: "contact" }>;
    assert.deepEqual(kept, { ...card, picked: "sms", opened: ["sms"] }, "기록을 지나도 그대로");
    const broken = cleanTalkMessages([{ id: "m1", role: "assistant", text: "", at: 1, cards: [{ ...card, methods: [...card.methods.slice(0, 1), { id: "sms", value: "02-123-4567" }, { id: "email", value: "x@" }, { id: "fax", value: "02-1" }] }] }])[0]!.cards![0]! as Extract<Card, { kind: "contact" }>;
    assert.deepEqual(broken.methods.map((method) => method.id), ["call"], "유선 번호 문자 · 꼴이 틀린 주소 · 표에 없는 방법은 버린다");
    const line = cardFile.contactHistory({ ...card, picked: "sms", opened: ["sms"] });
    assert.match(line, /한빛인쇄/); assert.match(line, /문자/);
    assert.doesNotMatch(line, /010|hanbit_print|hello@/, `기록 줄에 값 없음: ${line}`);
    assert.match(read("lib/talk/storage.ts"), /card\.kind === "contact"\s*\n?\s*\? contactHistory\(card\)/, "AI 에게 보내는 지난 대화에 한 줄");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nall contact-method rules passed");
}

main().catch((error) => { console.error(error); process.exit(1); });
