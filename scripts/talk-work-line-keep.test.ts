import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkMessage } from "../lib/talk/protocol";
import { againTurns, dueAsks } from "../lib/talk/queued-asks";
import { cleanTalkMessages } from "../lib/talk/storage";
import { mergeTalk } from "../lib/talk/history-sync";
import { MemoryTalkHistoryStore, messageToRow, rowToMessage, safeTalkRow, TalkHistory, talkTurnRecorder, type TalkHistoryRow } from "../lib/talk/history";
import { parseTalkRequest } from "../lib/talk/service";
import { recoverTalkTurn } from "../lib/talk/finish-turn";
import { QUEUED_GOAL_CHARS, QUEUED_PER_TURN } from "../lib/talk/work-line";
import { againKey, cleanQueued, keptAsks, newAsks, QUEUED_KEEP_MS, withQueued } from "../lib/talk/work-line-keep";

/*
 * 줄 선 부탁은 대화 기록에서 나온다 — 화면 메모리에만 있으면 앱을 닫는 순간 사라진다(뼈대 4 '기다렸다 깨어나기', lib/talk/work-line-keep.ts).
 * 실제 AI 0 · 작업 서버 0 · DB 0(메모리 저장소).
 *   1 줄 항목 · 다시 보낸 열쇠는 저장하는 모든 길에서 그대로 남는다(기기 저장본 · 서버 줄 · 서버 → 화면 · 화면 → 서버 요청 · 합치기)
 *   2 서버가 끝까지 한 차례(화면이 끊김)의 queued 도 손님 말 줄 meta 에 남는다 — 다른 meta(답장)는 지우지 않고, 글은 가린다
 *   3 서버 meta 칸 상한(2048바이트, jsonb 글 모양 기준)을 어떤 입력에서도 넘지 않는다
 *   4 닫았다 열기: 아직 안 간 항목만 다시 서고 → 한 번 다시 가면 다음에 열어도 다시 서지 않는다(두 번 가지 않음)
 *   5 열쇠 없는 예전 차례는 글로 견주고, 하루 지난 부탁 · 다시 보낼 글이 없는 부탁은 다시 세우지 않는다
 *   6 화면은 줄을 기록에서 세운다(소스 검사 — queued 흐름에 withQueued, 다시 열 때 keptAsks)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-06T12:00:00Z");
const user = (id: string, text: string, extra: Partial<TalkMessage> = {}): TalkMessage => ({ id, role: "user", text, at: NOW - 60_000, ...extra });
const workCard = (runId: string, ended: boolean): TalkCard => ({ kind: "work", id: `card-${runId}`, title: "맡긴 일", line: "", runId, ...(ended ? { outcome: { status: "done", line: "끝났어요." } } : {}) } as unknown as TalkCard);
/** jsonb 가 글로 바뀔 때의 모양 — 쌍점 · 쉼표 뒤에 빈칸 하나(Postgres jsonb 출력) */
function jsonbText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(jsonbText).join(", ")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${jsonbText(item)}`).join(", ")}}`;
  return JSON.stringify(value);
}
const octets = (text: string) => new TextEncoder().encode(text).length;

const goals = ["가게 리뷰 열 개 모아 줘", "근처 꽃집 가격 비교해 줘"];
const holder = () => goals.reduce((message, goal, index) => withQueued(message, { runId: "run-1", goal, order: index + 1 }), user("m1", `${goals.join(" 그리고 ")} 그리고 예약도`));

async function main() {

await rule("1 줄 항목 · 다시 보낸 열쇠는 저장하는 모든 길에서 그대로 남는다", () => {
  const message = holder();
  assert.equal(message.queued?.length, 2);
  // 기기 저장본
  assert.deepEqual(cleanTalkMessages([message])[0].queued, message.queued);
  // 서버 줄 → 화면
  const put = safeTalkRow(messageToRow(message)!)!;
  const back = rowToMessage({ ...put, seq: 1 } as TalkHistoryRow, NOW);
  assert.deepEqual(back.queued, message.queued);
  // 다시 보낸 차례의 열쇠 — 기기 · 서버 · 요청 셋 다
  const [again] = againTurns([{ runId: "run-1", id: "m1", goal: goals[0], order: 1 }], [message], () => "m2", NOW);
  assert.equal(again.again?.key, againKey("m1", 1));
  assert.deepEqual(cleanTalkMessages([again])[0].again, again.again);
  assert.deepEqual(rowToMessage({ ...safeTalkRow(messageToRow(again)!)!, seq: 2 } as TalkHistoryRow, NOW).again, again.again);
  assert.deepEqual(parseTalkRequest({ message: again.text, history: [], clientMsgId: "m2", again: again.again })?.again, again.again);
  // 합치기 — 서버 줄에 아직 없으면 기기 것을 남긴다
  const { merged } = mergeTalk([{ ...message, queued: undefined }], [message], null);
  assert.deepEqual(merged[0].queued, message.queued);
});

await rule("1-1 모양이 틀린 항목 · 넘치는 순서 · 겹치는 순서는 버린다", () => {
  const cleaned = cleanQueued([{ runId: "run 1", order: 1 }, { runId: "run-1", order: 0 }, { runId: "run-1", order: QUEUED_PER_TURN + 1 }, { runId: "run-1", order: 2, goal: "가" }, { runId: "run-2", order: 2, goal: "나" }, { runId: "run-1", order: 1, goal: "x".repeat(500) }]);
  assert.deepEqual(cleaned.map((item) => item.order), [1, 2]);
  assert.equal(cleaned[0].goal?.length, QUEUED_GOAL_CHARS);
  assert.equal(cleaned[1].goal, "가");
});

await rule("2 서버가 끝까지 한 차례의 queued 도 손님 말 줄 meta 에 남는다(답장 meta 그대로 · 글은 가림)", async () => {
  const store = new MemoryTalkHistoryStore(() => NOW);
  const history = new TalkHistory(store, { now: () => NOW, random: () => 1, log: () => undefined });
  const recorder = talkTurnRecorder(history, "owner", { clientMsgId: "m1", message: "둘 다 해 줘", replyTo: { text: "앞 답", role: "assistant" } }, "둘 다 해 줘", () => NOW)!;
  await recorder.begin();
  recorder.see({ type: "queued", runId: "run-1", goal: "900101-1234567 번호로 회원 가입해 줘", order: 1 });
  // 화면은 이 흐름을 못 받았다(끊김) — 서버가 끝까지
  await recorder.finish(true);
  const got = await history.read("owner", null);
  const said = got?.messages.find((message) => message.id === "m1");
  assert.equal(said?.queued?.length, 1);
  assert.equal(said?.queued?.[0].runId, "run-1");
  assert.ok(!said?.queued?.[0].goal?.includes("1234567"), "goal 의 주민등록번호 모양을 가려 적는다(손님 글과 같은 가리기)");
  assert.equal(said?.replyTo?.text, "앞 답");
  // 다시 연 화면은 이 기록에서 줄을 세운다
  assert.equal(keptAsks(got?.messages ?? [], NOW).length, 1);
});

await rule("2-1 끊긴 차례를 서버 기록에서 받을 때 그 차례의 줄도 함께 받는다(끊긴 화면 · 껐다 연 화면 둘 다)", async () => {
  const said = holder(), answer: TalkMessage = { id: "m1-a", role: "assistant", text: "먼저 첫 일부터 할게요.", at: NOW };
  const got = await recoverTalkTurn({ answerId: "m1-a", saidId: "m1", read: async () => ({ enabled: true, messages: [said, answer], readSeq: 0, lastSeq: 2, sending: [] }), sleep: async () => undefined, now: () => NOW });
  assert.deepEqual(got?.queued, said.queued);
  const talk = read("app/plan/talk/Talk.tsx");
  assert.equal((talk.match(/recoverTalkTurn\(/g) ?? []).length, 2, "끊긴 화면 · 껐다 연 화면 두 곳 모두 줄과 함께 받는다");
  assert.ok(!/recoverTalkAnswer\(/.test(talk), "답만 받는 길이 남아 있지 않다");
});

await rule("3 서버 meta 칸 상한(2048바이트)을 넘지 않는다 — 긴 답장 + 한 차례 상한만큼의 긴 목표", () => {
  for (const reply of ["", "답".repeat(200), "x".repeat(200)]) for (const goal of ["가".repeat(400), "😀".repeat(200), "a".repeat(400)]) {
    const message = Array.from({ length: QUEUED_PER_TURN }, (_, i) => i + 1).reduce((m, order) => ({ ...m, queued: [...(m.queued ?? []), { runId: `run-${"9".repeat(70)}${order}`, goal, order }] }), user("m-long", "부탁", { ...(reply ? { replyTo: { text: reply, role: "assistant" as const } } : {}), again: { of: "o".repeat(80), key: `${"k".repeat(80)}:1` } }));
    const row = safeTalkRow(messageToRow(message)!)!;
    assert.ok(octets(jsonbText(row.meta)) <= 2048, `${octets(jsonbText(row.meta))} 바이트`);
    assert.ok((row.meta?.queued?.length ?? 0) >= 1, "자리가 모자라도 첫 항목은 남는다");
  }
});

await rule("4 닫았다 열기 — 안 간 항목만 다시 서고, 한 번 다시 가면 다음에 열어도 다시 서지 않는다", () => {
  // 닫기 전: 앞 일(run-1)이 돌고, 그 뒤에 두 부탁이 줄 섰다
  const before = [{ ...user("m0", "첫 일"), at: NOW - 120_000 }, { id: "m0-a", role: "assistant" as const, text: "할게요.", at: NOW - 119_000, cards: [workCard("run-1", false)] }, holder()];
  // 기기 저장본으로 다시 연다 — 화면 메모리 줄은 비어 있다
  const reopened = cleanTalkMessages(JSON.parse(JSON.stringify(before)));
  const kept = keptAsks(reopened, NOW);
  assert.deepEqual(kept.map((ask) => [ask.id, ask.order, ask.goal]), [["m1", 1, goals[0]], ["m1", 2, goals[1]]]);
  assert.deepEqual(newAsks(kept, [kept[0]]), [kept[1]], "이미 줄에 있는 항목은 다시 더하지 않는다");
  // 앞 일이 아직 안 끝났으면 기다린다
  assert.equal(dueAsks(kept, reopened, []).length, 0);
  // 앞 일이 끝났다 → 다시 보낸다
  const ended = reopened.map((message) => (message.id === "m0-a" ? { ...message, cards: [workCard("run-1", true)] } : message));
  const due = dueAsks(kept, ended, []);
  assert.equal(due.length, 2);
  let n = 0;
  const after = [...ended, ...againTurns(due, ended, () => `again-${++n}`, NOW)];
  assert.deepEqual(after.slice(-2).map((message) => message.text), goals);
  // 서버를 거쳐(글 가림) 또 열어도 다시 서지 않는다
  const viaServer = after.map((message) => rowToMessage({ ...safeTalkRow(messageToRow(message)!)!, seq: 1 } as TalkHistoryRow, NOW));
  assert.equal(keptAsks(cleanTalkMessages(after), NOW).length, 0);
  assert.equal(keptAsks(viaServer, NOW).length, 0);
});

await rule("4-1 다시 보낸 차례가 또 줄 서면 그 차례의 항목으로 이어진다(처음 말 번호 그대로)", () => {
  const again = withQueued(user("again-1", goals[0], { again: { of: "m1", key: againKey("m1", 1) } }), { runId: "run-2", goal: goals[0], order: 1 });
  const messages = [holder(), again];
  const kept = keptAsks(messages, NOW);
  // m1 의 1번은 이미 갔고, 2번과 again-1 의 1번이 남는다
  assert.deepEqual(kept.map((ask) => [ask.id, ask.order]), [["m1", 2], ["again-1", 1]]);
  const [turn] = againTurns([kept[1]], messages, () => "again-2", NOW);
  assert.deepEqual(turn.again, { of: "m1", key: againKey("again-1", 1) });
});

await rule("5 열쇠 없는 예전 차례는 글로 견주고, 하루 지난 부탁 · 글 없는 부탁은 다시 세우지 않는다", () => {
  const old = [holder(), user("again-old", goals[0], { again: { of: "m1" } })];
  assert.deepEqual(keptAsks(old, NOW).map((ask) => ask.order), [2]);
  assert.equal(keptAsks([{ ...holder(), at: NOW - QUEUED_KEEP_MS - 1 }], NOW).length, 0);
  assert.equal(keptAsks([withQueued(user("m-empty", "", { files: [{ kind: "image", name: "a.png", size: 1 }] }), { runId: "run-1", order: 1 })], NOW).length, 0);
  // 줄 항목은 손님 말에만
  assert.equal(withQueued({ id: "a", role: "assistant", text: "답", at: NOW }, { runId: "run-1", order: 1 }).queued, undefined);
});

await rule("6 화면은 줄을 대화 기록에서 세운다(queued 흐름 → withQueued · 다시 열 때 keptAsks)", () => {
  const talk = read("app/plan/talk/Talk.tsx");
  const handler = talk.slice(talk.indexOf('event.type === "queued"'), talk.indexOf('event.type === "queued"') + 600);
  assert.match(handler, /withQueued\(/, "queued 흐름을 받으면 손님 말에 적는다");
  assert.match(talk, /newAsks\(keptAsks\(all\.current/, "다시 열면 기록에서 줄을 세운다");
  // again 모양은 한 곳(cleanAgain)에서만 거른다 — 길마다 따로 거르면 열쇠가 한 길에서 사라진다
  for (const path of ["lib/talk/storage.ts", "lib/talk/history.ts", "lib/talk/service.ts"]) assert.match(read(path), /cleanAgain\(/, path);
  assert.match(read("lib/talk/history.ts"), /event\.type === "queued"/, "서버 기록도 queued 흐름을 본다");
});

if (failures.length) { console.log(`\n${failures.length} failed: ${failures.join(", ")}`); process.exit(1); }
console.log("\ntalk-work-line-keep: all rules passed");
}

void main();
