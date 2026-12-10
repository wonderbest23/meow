import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 서버가 대화당 상한(200줄)으로 덜어 낸 줄은 어떤 올리기로도 다시 생기지 않고, 기기가 올린 줄은 그보다 새 줄 아래에 그려지지 않는다.
 * 2026-12-10 손님 대화 점검 12차: 5시간 42분 전의 덜어 낸 손님 말 · 옛 답(신청 카드까지)이 대화 맨 아래에 새 번호로 살아났다.
 *   까닭 — 서버 trim(lib/talk/history-supabase.ts)은 번호(seq)가 낮은 줄부터 지우는데 기기 사본에는 그 줄이 남아 있었고, 합치기(lib/talk/history-sync.ts mergeTalk)가
 *   기기에만 있는 줄을 모두 올리기 목록에 넣었고, 서버 올리기(lib/talk/history.ts upload)는 가장 새 줄보다 6시간 넘게 오래된 줄만 막았다.
 *   올릴 때마다 다시 200을 넘겨 또 한 줄이 덜어지고, 다음 합치기에서 그 줄이 또 살아났다(끝없이).
 * 칸(실제 AI 0 · 운영 DB 0 — 메모리 저장소):
 *   1) 상한까지 채운 뒤 몇 차례 더해 덜어 낸 다음, 덜어 내기 전 기기 사본(덜어 낸 줄 포함 · 6시간 안)을 upload 로 여러 번 → 새 줄 0 · 서버 줄의 모음 · 순서 그대로
 *   2) 같은 사본을 mergeTalk → upload 로 여러 번 → 올리기 목록에 덜어 낸 줄 없음 · 화면에도 없음 · 서버 그대로 · 기기 사본에서도 빠짐
 *   3) 옳은 경우는 그대로 — 보내지 못한 말(sendError)은 기기에 남고 올라가지 않는다 · 서버 가장 새 줄보다 새 오프라인 말은 올라가 맨 끝 · 상한 밑 대화의 몇 분 늦은 말은 올라간다
 *   4) 그리기 — 서버 번호 차례로 와도 시각이 한참 앞선 줄은 그 시각 자리에(더 새 줄 아래에 그려지지 않는다) · 몇 초 어긋남(기기 · 서버 시계)은 번호 차례 그대로
 *   5) 서버 경계는 가장 낮은 번호 줄의 시각(가장 이른 시각이 아니다) — 저장소 list 가 번호 차례로 준다(메모리 · Supabase)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const { MemoryTalkHistoryStore, TalkHistory, TALK_HISTORY_LIMITS, TALK_UPLOAD_BEHIND_MS } = await import("../lib/talk/history");
  const { mergeTalk, talkAnswerId } = await import("../lib/talk/history-sync");
  type Msg = import("../lib/talk/protocol").TalkMessage;
  type Put = Parameters<InstanceType<typeof TalkHistory>["record"]>[2];

  const CAP = TALK_HISTORY_LIMITS.perThread;
  let clock = Date.parse("2026-12-10T01:00:00Z");
  const iso = (ms: number) => new Date(ms).toISOString();
  const said = (id: string, at: number): Put => ({ clientMsgId: id, role: "user", kind: "said", status: "received", text: `질문 ${id}`, cards: null, choices: null, meta: null, at: iso(at) });
  const answer = (id: string, at: number): Put => ({ clientMsgId: talkAnswerId(id), role: "assistant", kind: "answer", status: "done", text: `답 ${id}`, cards: null, choices: null, meta: null, at: iso(at + 1) });
  /** 한 차례(손님 말 + 답) — 1분 간격. 모두 6시간 안에 든다 */
  const fresh = () => { const store = new MemoryTalkHistoryStore(() => clock); return { store, history: new TalkHistory(store, { now: () => clock, random: () => 1, log: () => undefined }) }; };
  const turn = async (history: InstanceType<typeof TalkHistory>, id: string) => { clock += 60_000; await history.record("A", "p1", said(id, clock)); await history.record("A", "p1", answer(id, clock)); };
  const ids = async (store: InstanceType<typeof MemoryTalkHistoryStore>) => (await store.list("A", "p1")).rows.map((row) => row.clientMsgId);
  const serverMessages = async (history: InstanceType<typeof TalkHistory>) => (await history.read("A", "p1"))!.messages;

  /** 상한까지 채운 대화 + 덜어 내기 전 기기 사본 + 몇 차례 더해 덜어 낸 뒤 */
  const setup = async () => {
    const { store, history } = fresh();
    for (let i = 0; i < CAP / 2; i++) await turn(history, `t${i}`);
    const device = await serverMessages(history);
    assert.equal(device.length, CAP, "상한까지 채웠다");
    for (let i = 0; i < 5; i++) await turn(history, `n${i}`);
    const after = await ids(store);
    const trimmed = device.map((message) => message.id).filter((id) => !after.includes(id));
    assert.ok(trimmed.length >= 9, `덜어 낸 줄이 있다(${trimmed.length})`);
    assert.ok(clock - device[0]!.at < TALK_UPLOAD_BEHIND_MS, "덜어 낸 줄은 모두 6시간 안 — 6시간 규칙만으로는 막지 못하는 칸");
    return { store, history, device, trimmed, after };
  };

  await rule("1) 덜어 내기 전 기기 사본을 upload 로 여러 번 → 새 줄 0 · 서버 줄의 모음 · 순서 그대로", async () => {
    const { store, history, device, after } = await setup();
    for (let round = 0; round < 4; round++) {
      const created = await history.upload("A", "p1", device);
      assert.equal(created, 0, `${round + 1}번째 올리기에서 새 줄 ${created}`);
      assert.deepEqual(await ids(store), after, `${round + 1}번째 올리기 뒤 서버 줄이 바뀌었다`);
    }
  });

  await rule("2) 같은 사본을 mergeTalk → upload 로 여러 번 → 올리기 · 화면 · 기기 사본에 덜어 낸 줄 없음 · 서버 그대로", async () => {
    const { store, history, device, trimmed, after } = await setup();
    let copy: Msg[] = device;
    for (let round = 0; round < 4; round++) {
      const server = await serverMessages(history);
      const { merged, upload } = mergeTalk(server, copy, null);
      assert.deepEqual(upload.filter((message) => trimmed.includes(message.id)).map((message) => message.id), [], `${round + 1}번째 합치기의 올리기 목록에 덜어 낸 줄`);
      assert.deepEqual(merged.filter((message) => trimmed.includes(message.id)).map((message) => message.id), [], `${round + 1}번째 합치기 화면에 덜어 낸 줄`);
      assert.equal(await history.upload("A", "p1", upload), 0);
      assert.deepEqual(await ids(store), after, `${round + 1}번째 뒤 서버 줄이 바뀌었다`);
      // 기기 사본 = 화면(Talk.tsx 가 합친 것을 적는다) — 다음 합치기에 다시 올 덜어 낸 줄이 없다
      copy = merged;
    }
    // 서버를 거치지 않고 덜어 낸 줄만 바로 올려도(옛 기기 · 다른 길) 새 줄이 없다
    assert.equal(await history.upload("A", "p1", device.filter((message) => trimmed.includes(message.id))), 0, "서버 경계가 막는다");
  });

  await rule("3) 옳은 경우는 그대로 — 보내지 못한 말은 남고 · 새 오프라인 말은 올라가 맨 끝 · 상한 밑 대화의 몇 분 늦은 말도 올라간다", async () => {
    const { store, history } = await setup();
    const server = await serverMessages(history);
    const oldest = server[0]!.at, newest = server.at(-1)!.at;
    const unsent: Msg = { id: "unsent-1", role: "user", text: "못 보낸 말", at: newest + 10_000, sendError: "보내지 못했어요." };
    const stale: Msg = { id: "stale-1", role: "user", text: "덜어 낸 줄보다 앞선 기기 말", at: oldest - 60_000 };
    const offline: Msg = { id: "offline-1", role: "user", text: "오프라인에서 쓴 말", at: newest + 30_000 };
    const { merged, upload } = mergeTalk(server, [...server, stale, unsent, offline], null);
    assert.ok(!merged.some((message) => message.id === "stale-1"), "꽉 찬 서버 창보다 앞선 기기 말은 화면 · 기기 사본에서 빠진다");
    assert.ok(merged.some((message) => message.id === "unsent-1"), "보내지 못한 말은 화면 · 기기에 남는다(다시 보낼 수 있게)");
    assert.deepEqual(upload.map((message) => message.id), ["offline-1"], "올리기는 새 오프라인 말 하나");
    assert.equal(await history.upload("A", "p1", upload), 1);
    assert.equal((await ids(store)).at(-1), "offline-1", "새 말은 맨 끝");
    // 상한 밑 대화 — 몇 분 늦은 기기 말은 그대로 올라간다(서버 경계는 상한에 닿은 대화에서만)
    const small = fresh();
    for (let i = 0; i < 3; i++) await turn(small.history, `s${i}`);
    const late: Msg = { id: "late-1", role: "user", text: "조금 늦게 올라온 말", at: clock - 5 * 60_000 };
    assert.equal(await small.history.upload("A", "p1", [late]), 1, "상한 밑 대화의 늦은 말은 올라간다");
    // 상한 밑 대화는 서버가 덜어 낸 적이 없다 — 화면에서 빠지는 기기 말도 없다
    const under = mergeTalk((await serverMessages(small.history)).slice(0, 2), [{ id: "older-1", role: "user", text: "앞서 한 말", at: clock - 3_600_000 }], null);
    assert.ok(under.merged.some((message) => message.id === "older-1"), "꽉 차지 않은 서버 창이면 기기 말을 버리지 않는다");
  });

  await rule("4) 그리기 — 시각이 한참 앞선 줄은 그 시각 자리에 · 몇 초 어긋남은 번호 차례 그대로", async () => {
    const base = Date.parse("2026-12-10T05:00:00Z");
    const line = (id: string, at: number, seq: number): Msg => ({ id, role: "user", text: id, at, seq });
    // 서버 번호 차례: a(5:00) · b(5:10) · late(4:55 — 늦게 올라와 새 번호) · c(5:20)
    const server = [line("a", base, 1), line("b", base + 600_000, 2), line("late", base - 300_000, 3), line("c", base + 1_200_000, 4)];
    const shown = mergeTalk(server, [], null).merged.map((message) => message.id);
    assert.deepEqual(shown, ["late", "a", "b", "c"], `늦게 올라온 옛 줄이 더 새 줄 아래에 있다: ${shown.join(",")}`);
    for (let i = 1; i < shown.length; i++) {
      const prev = server.find((message) => message.id === shown[i - 1])!, cur = server.find((message) => message.id === shown[i])!;
      assert.ok(prev.at <= cur.at, "시각 차례");
    }
    // 기기 · 서버 시계가 몇 초 어긋난 것은 번호 차례 그대로(답이 질문 위로 올라가지 않게)
    const skew = [line("q", base + 5_000, 1), line("q-a", base + 2_000, 2)];
    assert.deepEqual(mergeTalk(skew, [], null).merged.map((message) => message.id), ["q", "q-a"]);
  });

  await rule("5) 서버 경계는 가장 낮은 번호 줄의 시각 — 저장소 list 가 번호 차례로 준다(메모리 · Supabase)", async () => {
    const history = read("lib/talk/history.ts"), supabase = read("lib/talk/history-supabase.ts");
    assert.match(supabase, /async list\([\s\S]{0,400}\.order\("seq", \{ ascending: true \}\)/, "Supabase list 는 번호 차례");
    assert.match(history, /rows: this\.rows\.filter\([^)]*\)[^\n]*\.sort\(\(a, b\) => a\.seq - b\.seq\)/, "메모리 list 는 번호 차례");
    assert.match(history, /TALK_UPLOAD_BEHIND_MS/, "6시간 규칙은 남는다");
    // 가장 낮은 번호 줄이 가장 이른 시각이 아닐 때 — 경계는 번호로 정한다(그 줄 시각보다 앞선 새 줄만 막는다)
    const { store, history: h } = fresh();
    for (let i = 0; i < CAP / 2; i++) await turn(h, `b${i}`);
    const rows = (await store.list("A", "p1")).rows;
    const floor = Date.parse(rows[0]!.at);
    // 경계 바로 뒤 시각의 새 줄은 막지 않는다(덜어 낸 줄이 아니다 — 상한에 닿아도 늦은 말은 올라간다)
    assert.equal(await h.upload("A", "p1", [{ id: "after-floor", role: "user", text: "경계 뒤", at: floor + 1 }]), 1, "경계 뒤 늦은 말은 올라간다");
    assert.equal(await h.upload("A", "p1", [{ id: "before-floor", role: "user", text: "경계 앞", at: floor - 1 }]), 0, "경계 앞 줄은 막는다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-trimmed-lines-stay-gone: all rules passed");
}
void main();
