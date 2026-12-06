import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { approvalLink } from "../lib/agent/run/approval";
import { answerApproval, APPROVAL_SEND_FAILED, type ApprovalAnswer, type ApprovalChoice } from "../lib/agent/run/approval-answer";

/*
 * 승인 카드 단추를 누른 뒤의 순서(뼈대 2 · 승인 카드) — 화면 부품(components/agent-approval-card.tsx)이 부르는 answerApproval 하나를 돈다. 가짜 서버(실제 AI 0).
 *   1) 누르는 순간 '답함'(서버 답 전) · 서버가 받으면 대화 기록으로 한 번
 *   2) 서버가 받지 못함 · 연결 끊김 — '아직 답하지 않음'으로 되돌리고 까닭 한 줄 · 저절로 다시 보내지 않는다(손님이 다시 누르면 그때 한 번)
 *   3) 이미 답한 카드 · 답할 곳이 없는 카드(대화 기록) · 기다리는 동안 두 번째 누름은 서버로 가지 않는다
 *   4) 원본 링크 줄 — 웹 주소일 때만 https 링크 · 전화번호 · 주소 아닌 글 · 물음표 뒤가 붙은 글은 링크가 없다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 카드 하나 — 화면 상태(shown · why)와 서버로 간 답 · 대화 기록으로 넘긴 답을 적는다 */
function card(server: (choice: ApprovalChoice) => Promise<ApprovalAnswer>, given: ApprovalChoice | null = null) {
  const seen = { shown: [] as Array<ApprovalChoice | null>, why: "", sent: [] as ApprovalChoice[], done: [] as ApprovalChoice[], live: null as ApprovalChoice | null };
  const press = (choice: ApprovalChoice) => answerApproval(choice, {
    chosen: given ?? seen.live,
    send: (c) => { seen.sent.push(c); return server(c); },
    show: (c) => { seen.live = c; seen.shown.push(c); },
    why: (text) => { seen.why = text; },
    done: (c) => { seen.done.push(c); },
  });
  return { seen, press };
}

async function main() {
  await rule("1) 누르는 순간 답함 모양 — 서버 답을 기다리지 않는다 · 받으면 대화 기록으로 한 번", async () => {
    for (const choice of ["approve", "decline"] as const) {
      let release!: (answer: ApprovalAnswer) => void;
      const { seen, press } = card(() => new Promise((resolve) => { release = resolve; }));
      const pending = press(choice);
      assert.deepEqual(seen.shown, [choice], `서버 답 전에 이미 '답함': ${choice}`);
      assert.deepEqual(seen.done, [], "서버가 받기 전에는 기록으로 넘기지 않는다");
      release({ ok: true });
      await pending;
      assert.deepEqual(seen.done, [choice], choice);
      assert.equal(seen.why, "");
      assert.deepEqual(seen.shown, [choice], "되돌리지 않는다");
    }
  });

  await rule("2) 서버가 받지 못하면 되돌리고 까닭 한 줄 · 저절로 다시 보내지 않는다", async () => {
    const refused = card(async () => ({ ok: false, why: "이미 끝난 일이에요." }));
    await refused.press("approve");
    assert.deepEqual(refused.seen.shown, ["approve", null], "누른 뒤 되돌린다");
    assert.equal(refused.seen.why, "이미 끝난 일이에요.", "서버가 준 까닭");
    assert.equal(refused.seen.sent.length, 1, "한 번만 보냈다");
    assert.deepEqual(refused.seen.done, []);

    const offline = card(async () => { throw new Error("network"); });
    await offline.press("decline");
    assert.deepEqual(offline.seen.shown, ["decline", null]);
    assert.equal(offline.seen.why, APPROVAL_SEND_FAILED, "연결이 끊기면 다시 눌러 달라는 한 줄");
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(offline.seen.sent.length, 1, "기다려도 저절로 다시 보내지 않는다");

    // 손님이 다시 누르면 그때 한 번 — 이번엔 받았다
    let tries = 0;
    const again = card(async () => (++tries === 1 ? { ok: false, why: "" } : { ok: true }));
    await again.press("approve");
    assert.equal(again.seen.why, APPROVAL_SEND_FAILED, "까닭이 비어 오면 기본 한 줄");
    await again.press("approve");
    assert.deepEqual(again.seen.sent, ["approve", "approve"]);
    assert.deepEqual(again.seen.done, ["approve"]);
    assert.equal(again.seen.why, "", "다시 누르면 까닭 줄을 지운다");
  });

  await rule("3) 이미 답한 카드 · 답할 곳 없는 카드 · 기다리는 동안 두 번째 누름은 서버로 가지 않는다", async () => {
    const answered = card(async () => ({ ok: true }), "approve");
    assert.equal(await answered.press("decline"), null);
    assert.deepEqual(answered.seen.sent, [], "이미 답한 카드");

    const history = await answerApproval("approve", { chosen: null, show: () => assert.fail("기록 카드는 모양을 바꾸지 않는다"), why: () => {} });
    assert.equal(history, null, "답할 곳이 없는 카드(대화 기록)");

    let release!: (answer: ApprovalAnswer) => void;
    const twice = card(() => new Promise((resolve) => { release = resolve; }));
    const first = twice.press("approve");
    assert.equal(await twice.press("decline"), null, "기다리는 동안 다른 단추");
    assert.equal(await twice.press("approve"), null, "기다리는 동안 같은 단추");
    release({ ok: true });
    await first;
    assert.deepEqual(twice.seen.sent, ["approve"], "서버로는 한 번");
  });

  await rule("3) 화면 부품은 이 순서 하나로 답한다(다른 길로 서버에 보내지 않는다)", async () => {
    const source = readFileSync(new URL("../components/agent-approval-card.tsx", import.meta.url), "utf8");
    assert.match(source, /answerApproval\(/, "부품이 answerApproval 을 부른다");
    assert.equal((source.match(/onAnswer\(/g) ?? []).length, 0, "부품이 onAnswer 를 직접 부르지 않는다");
  });

  await rule("4) 원본 링크 줄 — 웹 주소일 때만 https 링크", async () => {
    assert.equal(approvalLink("www.yes24.com/product/goods/99308021"), "https://www.yes24.com/product/goods/99308021");
    assert.equal(approvalLink("shop.example"), "https://shop.example");
    for (const bad of ["02-1234-5678", "0212345678", "localhost/x", "shop.example/form?name=김", "shop.example/a#b", "javascript:alert(1)", "", undefined, 3, "가게 이름", "shop.example/긴…"]) assert.equal(approvalLink(bad), undefined, `링크 없음: ${String(bad)}`);
  });

  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n승인 카드 답 순서 — 모두 통과");
}
void main();
