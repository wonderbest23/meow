import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 자율 채팅 대화 기록(서버 저장) 규칙 — 실제 AI 0 · 운영 DB 0(메모리 저장소 · 가짜 DB).
 *   a) 같은 말 번호      clientMsgId 를 두 번 받아도 한 줄(손님 말 · AI 답 · 올리기 모두)
 *   b) 순서              서버 순서 번호대로 돌려준다 · 합칠 때 서버 순서를 지키고 기기에만 있는 말은 시각 자리에 끼운다
 *   c) 끊긴 답           끊긴 AI 답은 '끊김'으로 적히고 화면에서 [이어서 해 줘] · 오래 '보내는 중'인 답도 끊김
 *   d) 남의 대화         다른 계정은 읽지도 · 바꾸지도 · 되돌리지도 못한다 · API 는 로그인한 계정만 쓴다
 *   e) 탈퇴              그 계정의 말 · 대화를 지운다(표가 없으면 0줄 · 그 밖의 오류는 던진다) · 탈퇴 코드가 부른다
 *   f) 표가 없으면       던지지 않고 null — 대화는 계속, 화면은 기기 기록만 · 5분 동안 다시 묻지 않는다 · 운영 상태는 '선택'
 *   g) 가리기            주민등록번호 · 카드 번호 · 비밀번호 모양은 적히지 않는다(손님 말 · 답장 · 카드 · 올리기)
 *   h) 스위치            TALK_HISTORY_ENABLED 가 "1" 이 아니면 서버에 아무것도 쓰지 않는다
 *   i) 상한              말 글 12,000자 · 대화당 200개 · 한 번에 올리기 200개 · 카드 64KB · 보기 칩 5개 · 오래된 대화 지우기
 *   j) 차례 기록         /api/talk 한 차례 = 손님 말(받음) + AI 답(보내는 중 → 완료) · 사업이 생기면 'new' 대화가 그 사업으로
 *   k) SQL               반복 실행 안전 · RLS 켬 · 서비스 열쇠만 · 말 번호 유일 · 크기 제약
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const { MemoryTalkHistoryStore, TalkHistory, talkTurnRecorder, rowToMessage, talkHistoryEnabled, TALK_HISTORY_LIMITS } = await import("../lib/talk/history");
  const { mergeTalk, talkAnswerId, fetchServerTalk } = await import("../lib/talk/history-sync");
  const { removeTalkHistoryRows } = await import("../lib/talk/history-supabase");
  const { talkHistoryServer } = await import("../lib/talk/history-server");
  const { MIGRATION_CHECKS, evaluateMigrations, lookupFromOpenApi } = await import("../lib/schema-readiness");
  type Put = Parameters<InstanceType<typeof TalkHistory>["record"]>[2];
  type Msg = import("../lib/talk/protocol").TalkMessage;

  let clock = Date.parse("2026-12-05T01:00:00Z");
  const now = () => clock;
  const fresh = (random = () => 1) => { const store = new MemoryTalkHistoryStore(now); return { store, history: new TalkHistory(store, { now, random, log: () => undefined }) }; };
  const said = (id: string, text: string, extra: Partial<Put> = {}): Put => ({ clientMsgId: id, role: "user", kind: "said", status: "received", text, cards: null, choices: null, meta: null, at: new Date(clock).toISOString(), ...extra });
  const answer = (id: string, text: string, extra: Partial<Put> = {}): Put => ({ clientMsgId: talkAnswerId(id), role: "assistant", kind: "answer", status: "done", text, cards: null, choices: null, meta: null, at: new Date(clock + 1).toISOString(), ...extra });
  const RESIDENT = "900101-1234567", CARD = "4111 1111 1111 1111";

  await rule("a) 같은 말 번호를 두 번 받아도 한 줄 — 두 번째는 첫 줄을 그대로 돌려준다", async () => {
    const { store, history } = fresh();
    const first = await history.record("A", "p1", said("m1", "반찬가게 할래요"));
    const second = await history.record("A", "p1", said("m1", "다른 글로 다시"));
    assert.equal(store.dump().length, 1);
    assert.equal(second?.created, false);
    assert.equal(second?.row.seq, first?.row.seq);
    assert.equal(store.dump()[0].text, "반찬가게 할래요", "처음 받은 글 그대로");
    const recorder = talkTurnRecorder(history, "A", { planId: "p1", clientMsgId: "m2", message: "안녕" }, "안녕", now)!;
    await recorder.begin(); await recorder.begin(); await recorder.finish(false);
    const again = talkTurnRecorder(history, "A", { planId: "p1", clientMsgId: "m2", message: "안녕" }, "안녕", now)!;
    await again.begin(); await again.finish(false);
    assert.equal(store.dump().filter((row) => row.clientMsgId.startsWith("m2")).length, 2, "m2 손님 말 하나 + 답 하나");
    await history.upload("A", "p1", [{ id: "m1", role: "user", text: "반찬가게 할래요", at: clock }]);
    assert.equal(store.dump().filter((row) => row.clientMsgId === "m1").length, 1, "올리기도 같은 번호면 한 줄");
  });

  await rule("b) 순서 — 서버 순서 번호대로 · 합치면 서버 순서를 지키고 기기에만 있는 말은 시각 자리에", async () => {
    const { history } = fresh();
    for (const [i, text] of ["하나", "둘", "셋"].entries()) { clock += 1000; await history.record("A", "p1", said(`u${i}`, text)); await history.record("A", "p1", answer(`u${i}`, `${text} 답`)); }
    const got = await history.read("A", "p1");
    assert.deepEqual(got?.messages.map((message) => message.text), ["하나", "하나 답", "둘", "둘 답", "셋", "셋 답"]);
    const server = got!.messages;
    const deviceOnly: Msg = { id: "d1", role: "user", text: "기기에서만", at: server[2].at - 1 };
    const unsent: Msg = { id: "d2", role: "user", text: "못 보낸 말", at: clock + 10_000, sendError: "보내지 못했어요." };
    const { merged, upload } = mergeTalk(server, [server[0], deviceOnly, unsent]);
    assert.deepEqual(merged.map((message) => message.id), ["u0", talkAnswerId("u0"), "d1", "u1", talkAnswerId("u1"), "u2", talkAnswerId("u2"), "d2"]);
    assert.deepEqual(upload.map((message) => message.id), ["d1"], "기기에만 있는 말은 올리고, 보내지 못한 말은 올리지 않는다");
  });

  await rule("b-2) 합치기 — 같은 번호는 서버 글이 기준, 일 카드는 더 나아간 쪽(기기)을 쓰고 올린다", async () => {
    const work = { kind: "work" as const, id: "c1", title: "사업자등록", line: "하는 중", goal: "사업자등록", runId: "run1", at: 10 };
    const server: Msg[] = [{ id: "x-a", role: "assistant", text: "서버 글", at: 1, cards: [work] }];
    const device: Msg[] = [{ id: "x-a", role: "assistant", text: "기기 글", at: 1, cards: [{ ...work, at: 20, outcome: { status: "done", line: "끝났어요" } }] }];
    const { merged, upload } = mergeTalk(server, device);
    assert.equal(merged[0].text, "서버 글");
    assert.equal(merged[0].cards?.[0].kind === "work" && merged[0].cards[0].outcome?.line, "끝났어요");
    assert.equal(upload.length, 1);
    const { store, history } = fresh();
    await history.record("A", "p1", answer("x", "서버 글", { cards: [work] }));
    await history.upload("A", "p1", upload);
    const row = store.dump()[0];
    assert.equal(row.text, "서버 글", "올리기는 이미 있는 말의 글을 바꾸지 않는다");
    assert.equal(row.cards?.[0].kind === "work" && row.cards[0].outcome?.status, "done", "카드만 바꾼다");
  });

  await rule("c) 끊긴 답 — '끊김'으로 적히고 화면은 [이어서 해 줘] · 글 없이 끊기면 실패 한 줄 · 오래 '보내는 중'도 끊김", async () => {
    const { store, history } = fresh();
    const recorder = talkTurnRecorder(history, "A", { planId: "p1", clientMsgId: "m1", message: "계획서 만들어 줘" }, "계획서 만들어 줘", now)!;
    void recorder.begin();
    recorder.see({ type: "text", text: "먼저 사업을" });
    await recorder.finish(true);
    const row = store.dump().find((item) => item.clientMsgId === talkAnswerId("m1"))!;
    assert.equal(row.status, "cut");
    assert.equal(row.text, "먼저 사업을", "나온 데까지 남긴다");
    const shown = rowToMessage(row, clock);
    assert.equal(shown.cut, true);
    const empty = rowToMessage({ ...row, text: "" }, clock);
    assert.equal(empty.failed, true); assert.ok(empty.text.trim(), "빈 말풍선이 아니라 실패 한 줄");
    const stale = rowToMessage({ ...row, status: "sending", at: new Date(clock - TALK_HISTORY_LIMITS.staleSendingMs - 1).toISOString() }, clock);
    assert.equal(stale.cut, true, "3분 넘게 '보내는 중'이면 서버가 멈춘 것");
    assert.equal(rowToMessage({ ...row, status: "sending", at: new Date(clock).toISOString() }, clock).cut, undefined, "막 시작한 답은 끊김이 아니다");
    const talk = read("app/plan/talk/Talk.tsx");
    const { talkFailChips } = await import("../lib/talk/fail-table");
    // 칩은 실패 표의 다음 행동으로(lib/talk/fail-table.ts — AI 회사 거절만 칩 없음). 끊긴 · 실패한 답은 여전히 [이어서 해 줘]
    assert.match(talk, /talkFailChips\(last, CONTINUE\)/, "답 아래 칩은 실패 표가 고른다");
    assert.deepEqual(talkFailChips({ text: "조금 쓰다가", cut: true }, "이어서 해 줘"), ["이어서 해 줘"], "끊긴 답 끝에 [이어서 해 줘]");
    const { cleanTalkMessages } = await import("../lib/talk/storage");
    assert.equal(cleanTalkMessages([shown])[0].cut, true, "기기 기록도 끊김 표시를 지킨다");
  });

  await rule("d) 남의 대화 — 다른 계정은 읽기 · 바꾸기 · 되돌리기 · 지우기가 안 되고, 같은 번호를 써도 자기 줄이 따로 생긴다", async () => {
    const { store, history } = fresh();
    await history.record("A", "p1", said("m1", "내 비밀 사업"));
    await history.record("A", "p1", answer("m1", "좋아요"));
    assert.deepEqual((await history.read("B", "p1"))?.messages, []);
    assert.equal(await history.change("B", "m1", "user", { text: "바꿈" }), null);
    assert.equal(await history.rewind("B", "p1", "m1"), 0);
    assert.equal(await history.clear("B", "p1"), 0);
    await history.record("B", "p1", said("m1", "B 의 말"));
    const mine = store.dump().filter((row) => row.ownerHash === "A");
    assert.deepEqual(mine.map((row) => row.text), ["내 비밀 사업", "좋아요"], "A 의 줄은 그대로");
    const route = read("app/api/talk/history/route.ts");
    assert.match(route, /talkGate\(await talkIdentity\(\)/, "문은 /api/talk 와 같은 talkGate");
    assert.doesNotMatch(route, /body\.ownerHash|owner_hash/, "계정은 몸통에서 받지 않는다(로그인한 계정만)");
    const supa = read("lib/talk/history-supabase.ts");
    for (const method of ["async list", "async put", "async update", "async rewind", "async clear", "async trim"]) {
      const start = supa.indexOf(method), body = supa.slice(start, supa.indexOf("\n  async ", start + 5));
      assert.match(body, /owner_hash", ownerHash|threadId\(ownerHash|threadOf\(ownerHash/, `${method} 는 계정을 건다`);
    }
  });

  await rule("e) 탈퇴 — 그 계정의 말 · 대화를 지우고 남의 줄은 남긴다 · 표가 없으면 0줄 · 그 밖의 오류는 던진다", async () => {
    const { store, history } = fresh();
    await history.record("A", "p1", said("m1", "a")); await history.record("B", "p1", said("m2", "b"));
    await store.removeOwner("A");
    assert.deepEqual(store.dump().map((row) => row.ownerHash), ["B"]);
    const calls: string[] = [];
    const fakeDb = (error: { code: string } | null) => ({ from(table: string) { return { delete() { return { async eq(column: string, value: string) { calls.push(`${table}.${column}=${value}`); return { error, count: error ? null : 2 }; } }; } }; } });
    assert.equal(await removeTalkHistoryRows(fakeDb(null) as never, "hashA"), 4);
    assert.deepEqual(calls, ["talk_messages.owner_hash=hashA", "talk_threads.owner_hash=hashA"]);
    assert.equal(await removeTalkHistoryRows(fakeDb({ code: "PGRST205" }) as never, "hashA"), 0, "적용 전(표 없음)은 0줄");
    await assert.rejects(removeTalkHistoryRows(fakeDb({ code: "PGRST301" }) as never, "hashA"), /ACCOUNT_DELETE_FAILED:talk_messages/);
    assert.match(read("lib/account-delete.ts"), /await removeTalkHistoryRows\(supabase, ownerHash\)/, "회원 탈퇴가 부른다");
  });

  await rule("f) 표가 없으면 — 던지지 않고 null(대화는 계속) · 5분 동안 다시 묻지 않는다 · 화면은 기기 기록만 · 운영 상태는 '선택'", async () => {
    let asked = 0;
    const missing = new Proxy({}, { get: () => async () => { asked += 1; throw Object.assign(new Error("no table"), { code: "PGRST205" }); } });
    const history = new TalkHistory(missing as never, { now, log: () => undefined });
    assert.equal(await history.read("A", "p1"), null);
    assert.equal(await history.record("A", "p1", said("m1", "x")), null);
    assert.equal(asked, 1, "두 번째는 묻지 않는다");
    clock += 5 * 60_000 + 1;
    await history.read("A", "p1");
    assert.equal(asked, 2, "5분 뒤 다시 묻는다(그 사이 적용했을 수 있다)");
    const recorder = talkTurnRecorder(history, "A", { clientMsgId: "m9", message: "x" }, "x", now)!;
    await recorder.begin(); recorder.see({ type: "text", text: "답" }); await recorder.finish(false);
    const route = read("app/api/talk/history/route.ts");
    assert.match(route, /return read \? NextResponse\.json\(\{ enabled: true, \.\.\.read(?:, \.\.\.\(talkFinishOnServerEnabled\(\) \? \{\} : \{ sending: \[\] \}\))? \}[^)]*\) : OFF\(\)/, "못 읽으면 { enabled: false }(만드는 중 목록은 끝까지 스위치일 때만 — scripts/talk-finish.test.ts)");
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ enabled: false }), { status: 200 })) as typeof fetch;
    try { assert.deepEqual(await fetchServerTalk("p1"), { enabled: false }); } finally { globalThis.fetch = realFetch; }
    assert.match(read("app/plan/talk/Talk.tsx"), /if \(!server\.enabled \|\| plan\.current !== key\) return;/, "꺼져 있으면 화면 기록을 바꾸지 않는다");
    const check = MIGRATION_CHECKS.find((item) => item.file === "20261205130000_talk_history.sql")!;
    assert.equal(check.onlyWhen?.env, "TALK_HISTORY_ENABLED");
    const none = evaluateMigrations(lookupFromOpenApi({ paths: {}, definitions: {} }), {}).find((item) => item.file === check.file)!;
    assert.equal(none.status, "optional", "켜지 않았으면 표가 없어도 운영 상태가 깨지지 않는다");
    assert.equal(evaluateMigrations(lookupFromOpenApi({ paths: {}, definitions: {} }), { TALK_HISTORY_ENABLED: "1" }).find((item) => item.file === check.file)!.status, "missing", "켰는데 표가 없으면 '없음'");
  });

  await rule("g) 가리기 — 주민등록번호 · 카드 번호 · 비밀번호 모양은 서버에 적히지 않는다", async () => {
    const { store, history } = fresh();
    await history.record("A", "p1", said("m1", `제 번호는 ${RESIDENT} 이고 카드는 ${CARD}, 비밀번호는 abcd1234 예요`, { meta: { replyTo: { text: `주민번호 ${RESIDENT}`, role: "assistant" } } }));
    const work = { kind: "work" as const, id: "c1", title: "등록", line: `카드 ${CARD}`, goal: `주민 ${RESIDENT} 로 등록`, runId: "run1" };
    await history.record("A", "p1", answer("m1", `비밀번호는 저에게 알려 주지 마세요. ${RESIDENT} 는 가렸어요`, { cards: [work], choices: [`${CARD}`] }));
    await history.upload("A", "p1", [{ id: "m2", role: "user", text: `다시 ${RESIDENT}`, at: clock }]);
    const all = JSON.stringify(store.dump());
    for (const secret of [RESIDENT, CARD, "4111111111111111", "abcd1234"]) assert.ok(!all.includes(secret), `${secret} 이 적혔다`);
    assert.match(store.dump()[1].text, /^비밀번호는 저에게 알려 주지 마세요/, "오늘창업의 안내 글은 그대로(번호 모양만 가린다)");
    const kept = store.dump()[1].cards?.[0];
    assert.equal(kept?.kind === "work" ? kept.runId : null, "run1", "작업 번호는 가리지 않는다");
  });

  await rule("h) 스위치 — TALK_HISTORY_ENABLED 가 '1' 이 아니면 서버에 쓰지 않는다", async () => {
    assert.equal(talkHistoryServer({}), null);
    assert.equal(talkHistoryServer({ TALK_HISTORY_ENABLED: "0" }), null);
    assert.equal(talkHistoryServer({ TALK_HISTORY_ENABLED: "true" }), null);
    assert.ok(talkHistoryServer({ TALK_HISTORY_ENABLED: "1" }), "켜면 저장소가 있다(DB 가 없으면 메모리)");
    assert.equal(talkHistoryEnabled({ TALK_HISTORY_ENABLED: " 1 " }), true);
    assert.equal(talkTurnRecorder(null, "A", { clientMsgId: "m1", message: "x" }, "x"), null, "꺼져 있으면 차례 기록도 없다");
    const talkRoute = read("app/api/talk/route.ts");
    assert.match(talkRoute, /talkTurnRecorder\(talkHistoryServer\(\), identity\.ownerHash/, "/api/talk 는 스위치를 거친 기록만 쓴다");
    assert.match(talkRoute, /recorder\?\.see\(event\)/);
    assert.match(talkRoute, /await recorder\?\.finish\(cut \|\| abort\.signal\.aborted\)\.catch\(\(\) => undefined\)/, "기록 실패가 차례를 깨지 않는다");
  });

  await rule("i) 상한 — 글 12,000자 · 대화당 200개 · 올리기 200개 · 카드 64KB · 보기 칩 5개 · 180일 지난 대화 지우기", async () => {
    const { store, history } = fresh();
    await history.record("A", "p1", said("long", "가".repeat(13_000)));
    assert.equal(store.dump()[0].text.length, 12_000);
    for (let i = 0; i < 205; i++) await history.record("A", "p1", said(`n${i}`, `말 ${i}`));
    const rows = (await history.read("A", "p1"))!.messages;
    assert.equal(rows.length, 200);
    assert.equal(rows[0].text, "말 5", "오래된 것부터 지운다");
    const big = { kind: "documents" as const, id: "d", title: "서류", line: "목록", card: { boardId: "b", title: "서류", line: "목록", rows: Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, name: "가".repeat(200), status: "waiting" as const, statusLabel: "준비", tone: "info" as const, source: "세무사", reason: "나".repeat(1000), due: null, where: null, condition: null, files: [], blanks: [] })), unread: [], transcribed: false, ready: 0, total: 60, makeable: 0 } };
    await history.record("A", "p2", answer("big", "서류예요", { cards: [big], choices: ["1", "2", "3", "4", "5", "6", "7"] }));
    const saved = store.dump().find((row) => row.clientMsgId === talkAnswerId("big"))!;
    assert.equal(saved.cards, null, "64KB 를 넘는 카드는 글만 남긴다");
    assert.equal(saved.choices?.length, 5);
    const many: Msg[] = Array.from({ length: 250 }, (_, i) => ({ id: `up${i}`, role: "user", text: `올림 ${i}`, at: clock + i }));
    assert.equal(await history.upload("A", "p3", many), 200, "한 번에 200개까지");
    const old = fresh(() => 0);
    await old.history.record("A", "old", said("o1", "옛 대화"));
    clock += 181 * 86_400_000;
    await old.history.record("B", "p1", said("o2", "새 대화"));
    assert.deepEqual(old.store.dump().map((row) => row.clientMsgId), ["o2"], "180일 지난 대화는 지운다");
    assert.match(read("app/api/talk/history/route.ts"), /readBoundedJson\(request, \d+/, "올리는 몸통 크기에 상한");
  });

  await rule("j) 차례 기록 — 손님 말(받음) + AI 답(보내는 중 → 완료) · 카드 · 보기 칩 · 사업이 생기면 'new' 대화가 그 사업으로 · 다시 보내면 답을 새로", async () => {
    const { store, history } = fresh();
    const recorder = talkTurnRecorder(history, "A", { clientMsgId: "m1", message: "반찬가게", replyTo: { text: "무엇을 하고 싶으세요?", role: "assistant" } }, "반찬가게", now)!;
    await recorder.begin();
    assert.deepEqual(store.dump().map((row) => [row.kind, row.status]), [["said", "received"], ["answer", "sending"]]);
    recorder.see({ type: "text", text: "좋아요. " }); recorder.see({ type: "text", text: "이름을 정할까요?" });
    recorder.see({ type: "choices", options: ["네", "나중에"] }); recorder.see({ type: "plan", planId: "plan-9", title: "반찬가게" });
    await recorder.finish(false);
    assert.deepEqual((await history.read("A", null))?.messages, [], "'new' 대화는 비었다");
    const moved = (await history.read("A", "plan-9"))!.messages;
    assert.deepEqual(moved.map((message) => message.text), ["반찬가게", "좋아요. 이름을 정할까요?"]);
    assert.deepEqual(moved[1].choices, ["네", "나중에"]);
    assert.equal(moved[0].replyTo?.text, "무엇을 하고 싶으세요?");
    const report = talkTurnRecorder(history, "A", { planId: "plan-9", clientMsgId: "r1", message: "x", report: { runId: "run7" } }, "(작업 결과)", now)!;
    await report.begin(); await report.finish(false);
    assert.deepEqual((await history.read("A", "plan-9"))!.messages.find((message) => message.id === "r1")?.report, { runId: "run7" }, "결과 차례는 숨은 차례로 돌아온다");
    const retry = talkTurnRecorder(history, "A", { planId: "plan-9", clientMsgId: "r1", message: "x", report: { runId: "run7" } }, "(작업 결과)", now)!;
    await retry.begin();
    assert.equal(store.dump().find((row) => row.clientMsgId === talkAnswerId("r1"))?.status, "sending", "같은 말을 다시 보내면 답 줄을 다시 '보내는 중'으로");
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /id: talkAnswerId\(said\.id\)/, "화면의 답 번호도 같은 규칙(두 기록이 한 줄로 맞는다)");
    assert.match(talk, /pushServerTalk\(plan\.current, \{ rewind: id \}\)/, "되돌리기는 서버 기록에서도");
    assert.match(talk, /clearServerNewTalk\(\)/, "새 대화는 서버의 '사업 전' 대화도 비운다");
  });

  await rule("k) SQL — 반복 실행 안전 · RLS 켬 · 서비스 열쇠만 · 말 번호 유일 · 크기 제약 · 지우면 말도 함께", () => {
    const sql = read("supabase/migrations/20261205130000_talk_history.sql").toLowerCase();
    assert.ok(!/create table (?!if not exists)/.test(sql), "create table if not exists");
    assert.ok(!/create index (?!if not exists)/.test(sql), "create index if not exists");
    for (const table of ["talk_threads", "talk_messages"]) {
      assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
    }
    assert.match(sql, /revoke all on public\.talk_threads, public\.talk_messages from public, anon, authenticated/);
    assert.match(sql, /grant all on public\.talk_threads, public\.talk_messages to service_role/);
    assert.match(sql, /unique \(owner_hash, client_msg_id\)/);
    assert.match(sql, /unique \(owner_hash, plan_key\)/);
    assert.match(sql, /references public\.talk_threads \(id\) on delete cascade/);
    assert.match(sql, /char_length\(text\) <= 12000/);
    assert.match(sql, /status in \('sending','received','cut','done'\)/);
    assert.match(sql, /kind in \('said','answer','report','server'\)/);
    assert.ok(!/create policy/.test(sql), "손님 열쇠로 여는 규칙(policy)이 없다");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall talk-history rules passed");
}
void main();
