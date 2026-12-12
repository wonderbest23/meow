import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";
import type { TalkCallCard, TalkMessage } from "../lib/talk/protocol";

/*
 * 전화한 일은 ☰ 서랍에 따로 한 칸 → 그 통화의 방 — 참고 앱 실측(2026-12-06, 저장소 밖 측정 폴더 act2/20-outside · screens 135~137. 값은 lib/measured/registry.json call-room/*).
 * 일반 규칙(실제 AI 0 · 전화 업체 0):
 *   1) 꺼짐 = 변화 없음 — 이 기기에 건 전화가 없으면 서랍은 묻지도 그리지도 않는다 · 있어도 전화 기능이 꺼진 계정이면 그리지 않는다 · 방 주소는 없는 화면(404)
 *   2) 서랍 줄 = 손님이 [걸기]를 누른 전화 카드만(기다림 · 취소는 없음) · 최근 것 먼저 · 같은 카드 한 번 · 상한
 *   3) 받아쓰기는 끝날 때 카드에 남는다(확정 줄만 · 줄 수 · 글 길이 상한) · 저장 왕복에서 다시 거른다 · AI 에게 다시 보내는 지난 대화에는 없다
 *   4) 주소 · 화면 글에 번호 · 받아쓰기가 실리지 않는다(주소 = 카드 번호 · 사업 번호) · 이상한 주소는 방을 열지 않는다
 *   5) 모양 = 실측(서랍 줄 제목 · 회색 줄 · 가는 줄 · 방: 상대 왼쪽 회색 / 우리 AI 오른쪽 · 때 회색 · 입력줄 · 탭 없음) — 숫자 · 색은 표에서 읽는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const block = (css: string, selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `CSS 에 ${selector} 가 없어요`);
  return css.slice(at, css.indexOf("}", at));
};
const prop = (css: string, selector: string, name: string) => block(css, selector).match(new RegExp(`[;{\\s]${name}:\\s*([^;]+);`))?.[1].trim() ?? "";
// 글자 크기 · 줄 높이는 rem 으로 쓴다(큰 글씨 200% 따라감, 2026-12-07 A-61) — 1rem = 16px 로 읽는다
const pxOf = (value: string) => { const m = value.match(/^(-?\d*(?:\.\d+)?)(px|rem)$/); return m ? Number(m[1]) * (m[2] === "rem" ? 16 : 1) : NaN; };

const TICKET = `${"a".repeat(24)}.${"b".repeat(43)}`;
const card = (id: string, extra: Partial<TalkCallCard> = {}): TalkCallCard => ({ kind: "call", id, title: `견적 문의 ${id}`, line: "가게에 전화해서 물어볼게요.", counterpart: "한빛인쇄", number: "02-1234-5678", questions: ["명함 100장 값"], disclosure: "오늘창업 AI 가 대신 거는 전화예요.", ticket: TICKET, ...extra });
const said = (id: string, at: number, cards: TalkCallCard[]): TalkMessage => ({ id, role: "assistant", text: "", at, cards });

async function main() {
  const { callRooms, callRoomHref, readCallRoomQuery, deviceThreadIds, CALL_ROOM_TEXT, CALL_ROOM_LIMIT } = await import("../lib/talk/call-rooms");
  const { cleanCallCard, callEndedLines, callCardHistory, CALL_LINE_LIMITS } = await import("../lib/talk/call-card");
  const { cleanTalkMessages, talkHistory } = await import("../lib/talk/storage");
  const drawer = read("app/plan/talk/DrawerCalls.tsx"), page = read("app/plan/talk/call/page.tsx"), screen = read("app/plan/talk/call/CallRoomScreen.tsx");
  const frame = read("app/plan/talk/TalkFrame.tsx"), frameCss = read("app/plan/talk/frame.module.css"), talkCss = read("app/plan/talk/talk.module.css");

  await rule("1) 꺼짐 = 변화 없음 — 건 전화가 없으면 묻지도 그리지도 않고, 전화 기능이 꺼진 계정이면 그리지 않는다 · 방은 404", () => {
    const effect = drawer.slice(drawer.indexOf("useEffect("), drawer.indexOf("}, []);"));
    assert.ok(effect.indexOf("if (!found.length) return;") >= 0 && effect.indexOf("if (!found.length) return;") < effect.indexOf("fetch("), "건 전화가 없으면 서버에 묻기 전에 끝");
    assert.match(effect, /fetch\("\/api\/talk\/calls"/, "켜짐 여부는 대화 화면과 같은 곳(GET /api/talk\/calls)");
    assert.match(effect, /body\?\.phone === true\) setRooms\(found\)/, "phone 이 true 일 때만 줄을 그린다");
    assert.match(drawer, /if \(!rooms\?\.length\) return null;/, "그 밖에는 아무것도 그리지 않는다");
    assert.equal((read("app/plan/talk/TalkNav.tsx").match(/<DrawerCalls \/>/g) ?? []).length, 1, "서랍에 한 번");
    assert.match(page, /if \(!\(await talkCallFeatures\(gate\.identity\)\)\.phone\) notFound\(\);/, "전화 기능이 꺼진 계정은 방 주소가 없는 화면");
    assert.match(page, /if \(!gate\.ok\) \{ if \(gate\.why === "login"\) return <TalkLogin \/>; notFound\(\); \}/, "문은 대화 화면과 같다");
    assert.match(read("lib/talk/calls-server.ts"), /const phone = preview \? phoneFeature\(\{ operator(?:: \w+)?, preview: true \}\) : phoneFeature\(\{ operator(?:: \w+)?, env: process\.env, needKey: true \}\) && Boolean\(livePhoneVendor\(\)\);/, "운영은 업체가 없으면 꺼짐(그대로)");
  });

  await rule("2) 서랍 줄 = [걸기]를 누른 카드만 · 최근 것 먼저 · 같은 카드 한 번 · 상한", () => {
    const rooms = callRooms([
      { planId: null, messages: [said("m1", 100, [card("c1", { chosen: "approve", ended: { outcome: "answered", at: 500 } })]), said("m2", 200, [card("c2")]), said("m3", 300, [card("c3", { chosen: "decline" })])] },
      { planId: "p1", messages: [said("m4", 400, [card("c4", { chosen: "approve", live: TICKET })]), said("m5", 450, [card("c1", { chosen: "approve" })])] },
    ]);
    assert.deepEqual(rooms.map((room) => room.id), ["c1", "c4"], "걸린 것만 · 끝난 때 / 건 때 최근 먼저 · 같은 카드 한 번");
    assert.equal(rooms[1].planId, "p1", "그 카드가 든 대화의 사업");
    const many = callRooms([{ planId: null, messages: Array.from({ length: CALL_ROOM_LIMIT + 5 }, (_, i) => said(`m${i}`, i, [card(`k${i}`, { chosen: "approve" })])) }]);
    assert.equal(many.length, CALL_ROOM_LIMIT, "서랍 줄 상한");
    assert.equal(many[0].id, `k${CALL_ROOM_LIMIT + 4}`, "가장 최근 것이 맨 위");
    assert.deepEqual(callRooms([{ planId: null, messages: [said("x", 1, [card("bad id!", { chosen: "approve" })])] }]), [], "번호 모양이 아니면 줄 없음");
    assert.deepEqual(deviceThreadIds(["oneulstart.talk.new", "oneulstart.talk.p1", "oneulstart.talk.last", "oneulstart.talk.connectDraft", "oneulstart.talk.p1:hidden-backup", "other.key"]), [null, "p1"], "이 기기의 대화 열쇠만(사업 전 = null)");
  });

  await rule("3) 받아쓰기 — 끝날 때 확정 줄만 · 상한 · 저장 왕복에서 다시 거름 · AI 에게는 없음", () => {
    const lines = callEndedLines([
      { id: "l0", seq: 0, speaker: "them", text: "여보세요?", final: true },
      { id: "l1", seq: 1, speaker: "me", text: "  안녕하세요,\n견적 여쭤보려고요 ", final: true },
      { id: "l2", seq: 2, speaker: "them", text: "잠깐만", final: false },
    ]);
    assert.deepEqual(lines, [{ side: "them", text: "여보세요?" }, { side: "me", text: "안녕하세요, 견적 여쭤보려고요" }], "확정 줄만 · 한 줄로");
    const long = callEndedLines(Array.from({ length: CALL_LINE_LIMITS.lines + 9 }, (_, i) => ({ id: `l${i}`, seq: i, speaker: "me" as const, text: "가".repeat(CALL_LINE_LIMITS.text + 50), final: true })));
    assert.equal(long.length, CALL_LINE_LIMITS.lines); assert.ok(long.every((line) => line.text.length === CALL_LINE_LIMITS.text), "글 길이 상한");
    const stored = cleanCallCard({ ...card("c9", { chosen: "approve" }), ended: { outcome: "answered", at: 2000, from: 1000, lines: [...lines, { side: "boss", text: "x" }, { side: "me", text: 5 }, { side: "them", text: "   " }] } } as unknown as Record<string, unknown>);
    assert.deepEqual(stored?.ended, { outcome: "answered", at: 2000, from: 1000, lines }, "저장 왕복 — 모양이 아닌 줄은 버림");
    assert.equal(cleanCallCard({ ...card("c9"), ended: { outcome: "answered", at: 2000, from: 3000 } } as unknown as Record<string, unknown>)?.ended?.from, undefined, "받은 때가 끝난 때보다 늦으면 버림");
    const [message] = cleanTalkMessages([said("m9", 1, [stored!])]);
    assert.deepEqual((message.cards?.[0] as TalkCallCard).ended?.lines, lines, "기기 저장본에서도 남는다(cleanTalkCard → cleanCallCard)");
    const history = JSON.stringify(talkHistory([message]));
    assert.ok(!history.includes("여보세요") && !history.includes("견적 여쭤보려고요"), "AI 에게 다시 보내는 지난 대화에 받아쓰기가 없다");
    assert.ok(!callCardHistory(stored!).includes("여보세요"));
    assert.match(read("app/plan/talk/TalkCall.tsx"), /const from = now\.answeredAt \?\? now\.startedAt, lines = callEndedLines\(now\.lines\);/, "끝날 때 카드에 남긴다(통화표는 30분 뒤 읽을 수 없다)");
  });

  await rule("4) 주소 · 글에 번호 · 받아쓰기가 실리지 않는다 · 이상한 주소는 방을 열지 않는다", () => {
    const [room] = callRooms([{ planId: "p1", messages: [said("m1", 1, [card("c1", { chosen: "approve", ended: { outcome: "answered", at: 2, lines: [{ side: "them", text: "비밀 이야기" }] } })])] }]);
    const href = callRoomHref(room);
    assert.equal(href, "/plan/talk/call?id=c1&planId=p1");
    assert.ok(!href.includes("1234") && !href.includes("비밀"), "번호 · 받아쓰기는 주소에 없다");
    assert.deepEqual(readCallRoomQuery("?id=c1&planId=p1"), { id: "c1", planId: "p1" });
    assert.deepEqual(readCallRoomQuery("?id=c1"), { id: "c1", planId: null });
    for (const bad of ["", "?id=", "?id=../x", "?id=c1&planId=a%20b", `?id=${"x".repeat(200)}`]) assert.equal(readCallRoomQuery(bad), null, bad);
    assert.ok(!CALL_ROOM_TEXT.sub("오늘창업").includes(room.number) && !CALL_ROOM_TEXT.head("오늘창업", room).includes(room.number), "서랍 · 머리줄 글에 번호 없음");
    assert.match(drawer, /CALL_ROOM_TEXT\.sub\(TALK_PARTNER\)/, "서랍 회색 줄 = 우리 말");
    assert.doesNotMatch(screen + drawer, /fetch\("\/api\/talk\/(?:call"|history)/, "방 · 서랍이 통화표 · 서버 기록을 읽지 않는다(이 기기 기록만)");
  });

  await rule("5) 모양 = 실측(서랍 줄 · 방 말풍선 쪽 · 때 회색 · 입력줄 · 탭 없음)", () => {
    assert.equal(pxOf(prop(frameCss, ".drawerCallTitle", "font-size")), mv("call-room/drawer.titleFont"), "서랍 통화 줄 제목 = 서랍 줄 글과 같은 크기(실측)");
    assert.equal(prop(frameCss, ".drawerCallSub", "color").toUpperCase(), mv("call-room/drawer.subColor"), "회색 한 줄 색(실측)");
    assert.equal(pxOf(prop(frameCss, ".drawerCallSub", "font-size")), mv("call-room/drawer.subFont"), "회색 한 줄 글(추정 — 표의 unmeasured 줄)");
    const title = pxOf(prop(frameCss, ".drawerCallTitle", "line-height")), gap = pxOf(prop(frameCss, ".drawerCall", "gap"));
    assert.ok(Math.abs(title + gap - mv("call-room/drawer.titleToSub")) <= 1, `제목 → 회색 줄 ${title + gap} ≈ 실측`);
    assert.equal(prop(frameCss, ".drawerRule", "background").toUpperCase(), mv("call-room/drawer.ruleColor"), "가는 줄 색(실측)");
    assert.deepEqual(mv("call-room/room.sides"), ["them:left", "me:right"]);
    assert.match(screen, /line\.side === "me"\s*\? <div key=\{index\} className=\{talk\.mine\} data-call-line="me"><p className=\{talk\.me\}>/, "우리 AI 말 = 오른쪽(대화 화면 손님 말풍선 자리)");
    assert.match(screen, /: <div key=\{index\} className=\{talk\.turn\} data-call-line="them"><p className=\{talk\.ai\}>/, "상대 말 = 왼쪽 회색");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 말풍선은 토스식 표 --tl-bubble(회색 바탕 위 흰색) — 표가 없을 때 실측 색
    assert.equal(prop(talkCss, ".ai", "background").toUpperCase(), `VAR(--TL-BUBBLE, ${mv("call-room/room.themBackground")})`, "상대 말풍선 색 = 토스식 표(표가 없으면 실측 — 대화 화면 AI 말풍선과 같다)");
    assert.equal(prop(talkCss, ".when", "color").toUpperCase(), mv("call-room/room.timeColor"), "받은 때 · 끝 줄 회색(실측)");
    assert.match(screen, /data-call-room-start="">\{whenLine\(/); assert.match(screen, /data-call-room-end="">\{CALL_ROOM_TEXT\.end\(/);
    assert.equal(mv("call-room/room.noInput"), "none");
    assert.doesNotMatch(screen, /textarea|<input|<form/, "방에는 입력줄이 없다");
    assert.match(screen, /variant="room"/); assert.match(frame, /const noTabs = mini \|\| room;/); assert.match(frame, /\{!noTabs && <TalkTabBar current=\{current\} \/>\}/, "방에는 아래 탭이 없다");
    assert.match(frame, /room && heading \? <div className=\{`\$\{styles\.who\} \$\{styles\.whoPlain\}`\} data-talk-room-head="">/, "머리줄 가운데 제목 두 줄(글만 — 단추 모양 아님)");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("talk-call-rooms: 전화한 일 서랍 한 칸 · 통화 방 규칙 통과");
}
void main();
