import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createReportHold, keptPlace, REPORT_HOLD_MS } from "../lib/talk/kept-place";
import { mergeTalk } from "../lib/talk/history-sync";
import type { TalkMessage } from "../lib/talk/protocol";

/*
 * 규칙: 실시간으로 그린 순서 = 저장된 것을 다시 읽어 그린 순서(2026-12-07 운영 iOS 375×812).
 *   사례: 승인 카드 [취소] → 내 말풍선 '…닫아 주세요' 자동 → AI '…닫았어요'. 실시간에는 AI 답이 승인 카드 위에 끼었고, 다시 열면 맨 아래(내 말풍선 뒤)에 있었다.
 *   원인: 답한 카드를 대화 기록에 넣는 일(onApproved)이 답의 응답 · 썸네일 옮기기(비동기) 뒤에 오는데, 그사이 서버가 일을 끝내 결과 차례(report)와 AI 답이 먼저 줄 끝에 붙었다.
 *         카드 · 말풍선은 줄 끝에 붙고(실시간: 답 → 카드), 서버에는 올리지 않아 다시 열면 이 기기 말로 시각 자리에 끼었다(다시 읽기: 카드 → 답). 다음 열기에서 올려지면 서버 번호는 또 답 뒤.
 *   고침(한 구조): ① 승인 · 선택을 누른 때부터 그 카드가 기록에 들어갈 때까지 그 일의 결과 차례를 맡아 둔다(ReportHold)
 *                  ② 기록으로 넘기는 카드 · 말풍선은 아직 떠나지 않은 결과 차례 앞에 넣고(keptPlace) 그 순간 서버에 올린다 — 서버 번호 차례 = 화면 차례.
 * 이 시험은 사건의 모든 엇갈림(일 끝남 · 카드 넘김 · 결과 차례 보냄 · 답 옴)을 흉내 내고, 매번 실시간 목록과 다시 읽은 목록(mergeTalk)이 같은지 본다.
 * 화면 쪽 이음은 소스로 본다(Talk 의 keepInTalk · 승인 · 선택 카드의 heldAnswer).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`  ✓ ${name}`); } catch (error) { failures.push(name); console.log(`  ✗ ${name}\n    ${String((error as Error)?.message ?? error).split("\n").join("\n    ")}`); }
}

type Event = "end" | "keep" | "send" | "answer";
/** 순서가 정해진 것: send 는 end(결과 차례가 생김) 뒤 · answer 는 send 뒤. end · keep 은 어느 쪽이 먼저든 */
function interleavings(): Event[][] {
  const all: Event[][] = [];
  const walk = (done: Event[], left: Event[]) => {
    if (!left.length) { all.push(done); return; }
    for (const next of left) {
      if (next === "send" && !done.includes("end")) continue;
      if (next === "answer" && !done.includes("send")) continue;
      walk([...done, next], left.filter((item) => item !== next));
    }
  };
  walk([], ["end", "keep", "send", "answer"]);
  return all;
}

/** Talk 의 흐름을 흉내 — 실시간 목록 · 서버 줄(받은 차례) · 맡아 두기. held=false 면 맡아 두기 없이(예전) */
function simulate(order: Event[], held: boolean) {
  let clock = 1000;
  const tick = () => (clock += 10);
  let live: TalkMessage[] = [{ id: "u0", role: "user", text: "주문해 줘", at: tick(), seq: 1 }, { id: "u0-a", role: "assistant", text: "", at: tick(), seq: 2, cards: [{ kind: "work", id: "w1", title: "주문", line: "", goal: "주문", runId: "r1", at: clock }] }];
  const server: TalkMessage[] = live.map((message) => ({ ...message }));
  let seq = 2;
  const push = (items: TalkMessage[]) => { for (const item of items) server.push({ ...item, seq: ++seq }); };
  const hold = createReportHold();
  const queue: string[] = [];
  let flying: string | null = null;
  const queueReport = (notice: TalkMessage) => { const report = { ...notice, at: Math.max(notice.at, tick()) }; live = [...live, report]; queue.push(report.id); };
  // 손님이 [취소]를 누른 때 — 답하는 중
  if (held) hold.hold("w1");
  for (const event of order) {
    if (event === "end") {
      const notice: TalkMessage = { id: "n1", role: "user", text: "(결과)", at: tick(), report: { runId: "r1" } };
      if (!(held && hold.stash("w1", notice))) queueReport(notice);
    }
    if (event === "keep") {
      // Talk.keepInTalk — 아직 떠나지 않은 결과 차례 앞에 넣고 그 순간 올린다 · 그다음 맡아 둔 결과 차례를 세운다
      const at = tick();
      const items: TalkMessage[] = [{ id: "k1", role: "assistant", text: "", at, cards: [{ kind: "approval", id: "ak1", title: "주문", line: "", pairs: [], verb: "주문하기", question: "주문할까요?", chosen: "decline" }] }, { id: "s1", role: "user", text: "주문하지 말고 브라우저를 닫아 주세요.", at: at + 1 }];
      const place = keptPlace(live, (message) => message.seq !== undefined || message.id === flying);
      live = [...live.slice(0, place), ...items, ...live.slice(place)];
      push(items);
      const notice = hold.release("w1");
      if (notice) queueReport(notice);
    }
    if (event === "send") {
      // pump — 줄 앞의 결과 차례가 서버로 떠난다(서버가 받은 차례로 번호) · 답 줄은 그 바로 뒤
      // 아직 맡아 둔 채면 떠날 것이 없다 — 카드가 들어간 뒤 아래에서 떠난다
      if (!queue.length) continue;
      const id = queue.shift()!;
      flying = id;
      const index = live.findIndex((message) => message.id === id);
      live = [...live.slice(0, index + 1), { id: `${id}-a`, role: "assistant", text: "", at: tick() }, ...live.slice(index + 1)];
      const said = live.find((message) => message.id === id)!;
      push([said, live.find((message) => message.id === `${id}-a`)!]);
      live = live.map((message) => (message.id === id ? { ...message, seq: server.find((row) => row.id === id)!.seq } : message));
    }
    if (event === "answer") {
      live = live.map((message) => (message.id === "n1-a" ? { ...message, text: "주문하지 않고 브라우저를 닫았어요." } : message));
      const row = server.find((message) => message.id === "n1-a");
      if (row) row.text = "주문하지 않고 브라우저를 닫았어요.";
      flying = null;
    }
  }
  // 아직 떠나지 않은 결과 차례가 남았으면(맡아 두었다 카드 뒤에 세운 것) 지금 떠난다
  while (queue.length) {
    const id = queue.shift()!;
    const index = live.findIndex((message) => message.id === id);
    live = [...live.slice(0, index + 1), { id: `${id}-a`, role: "assistant", text: "주문하지 않고 브라우저를 닫았어요.", at: tick() }, ...live.slice(index + 1)];
    push([live[index], live[index + 1]]);
  }
  const reread = mergeTalk(server, live, null).merged;
  return { live: live.map((message) => message.id), reread: reread.map((message) => message.id) };
}

async function main() {
  console.log("talk-live-order: 실시간 순서 = 다시 읽은 순서");

  await rule("1) 승인 · 선택 카드에 답한 뒤 — 일 끝남 · 카드 넘김 · 결과 차례 보냄 · 답 옴이 어떤 차례로 엇갈려도 실시간 = 다시 읽기, 카드 → 내 말풍선 → AI 답", () => {
    const orders = interleavings();
    assert.equal(orders.length, 4, `엇갈림 수가 달라요(${orders.length})`);
    for (const order of orders) {
      const { live, reread } = simulate(order, true);
      assert.deepEqual(live, reread, `${order.join(" → ")}: 실시간 ${live.join(",")} ≠ 다시 읽기 ${reread.join(",")}`);
      assert.ok(live.indexOf("k1") < live.indexOf("n1-a") && live.indexOf("s1") < live.indexOf("n1-a"), `${order.join(" → ")}: AI 답이 카드 · 내 말풍선 위에 끼었어요(${live.join(",")})`);
    }
  });

  await rule("2) (반대 사례) 맡아 두지 않으면 '일 끝남 → 결과 차례 보냄 → 카드 넘김'에서 AI 답이 카드 위로 간다 — 이 시험이 그 버그를 잡는다", () => {
    const { live } = simulate(["end", "send", "answer", "keep"], false);
    assert.ok(live.indexOf("n1-a") < live.indexOf("k1"), `맡아 두기 없이도 순서가 맞다면 시험이 버그를 못 잡아요(${live.join(",")})`);
  });

  await rule("3) keptPlace — 아직 떠나지 않은 결과 차례 앞 · 떠난 결과 차례(서버 번호 · 지금 보내는 중)는 넘지 않는다 · 손님 말을 넘지 않는다", () => {
    const m = (id: string, role: "user" | "assistant", extra: Partial<TalkMessage> = {}): TalkMessage => ({ id, role, text: id, at: 1, ...extra });
    assert.equal(keptPlace([m("u1", "user"), m("a1", "assistant"), m("n1", "user", { report: { runId: "r" } })]), 2, "떠나지 않은 결과 차례 앞");
    assert.equal(keptPlace([m("u1", "user"), m("a1", "assistant"), m("n1", "user", { report: { runId: "r" }, seq: 9 }), m("n1-a", "assistant")]), 4, "서버가 받은 결과 차례는 넘지 않는다");
    assert.equal(keptPlace([m("u1", "user"), m("n1", "user", { report: { runId: "r" } }), m("n1-a", "assistant")], (message) => message.id === "n1"), 3, "보내는 중인 결과 차례도 넘지 않는다");
    assert.equal(keptPlace([m("u1", "user"), m("a1", "assistant")]), 2);
  });

  await rule("4) 맡아 두기 — 답하는 중인 카드만 · 놓으면 맡은 결과 차례를 한 번 돌려준다 · 오래 걸리면 놓는 시간이 있다", () => {
    const hold = createReportHold(), notice: TalkMessage = { id: "n", role: "user", text: "", at: 1, report: { runId: "r" } };
    assert.equal(hold.stash("w", notice), false, "답하는 중이 아니면 맡지 않는다");
    hold.hold("w");
    assert.equal(hold.stash("w", notice), true);
    assert.equal(hold.release("w")?.id, "n");
    assert.equal(hold.release("w"), undefined, "한 번만");
    assert.equal(hold.holds("w"), false);
    assert.ok(REPORT_HOLD_MS > 0 && REPORT_HOLD_MS <= 60_000);
  });

  await rule("5) 화면 이음 — 기록으로 넘기는 카드는 한 곳(keepInTalk: keptPlace 자리 + 그 순간 서버에 올림 + 맡아 둔 결과 차례 세움), 승인 · 선택 답은 맡아 두기와 함께", () => {
    const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
    const card = readFileSync(new URL("../components/agent-run-card.tsx", import.meta.url), "utf8");
    const keep = talk.match(/const keepInTalk = useCallback\(\(items: TalkMessage\[\], from\?: string\) => \{([\s\S]*?)\n  \}, \[/)?.[1] ?? "";
    assert.match(keep, /keptPlace\(current, sentAway\)/, "자리는 keptPlace(떠난 결과 차례는 넘지 않는다)");
    assert.match(keep, /pushServerTalk\(plan\.current, \{ messages: items \}\)/, "넣는 그 순간 서버에 올린다(서버 번호 차례 = 화면 차례)");
    assert.match(keep, /releaseReport\(from\)/, "그다음 맡아 둔 결과 차례를 세운다");
    for (const name of ["approved", "kept"]) {
      const body = talk.match(new RegExp(`const ${name} = useCallback\\(\\(card: Agent\\w+, from\\?: string\\) => \\{([\\s\\S]*?)\\n  \\}, \\[`))?.[1] ?? "";
      assert.ok(body, `${name} 를 찾지 못했어요`);
      assert.doesNotMatch(body, /update\(\(current\) => \[\.\.\.current,/, `${name}: 줄 끝에 바로 붙이지 않는다(keepInTalk 로)`);
      assert.match(body, /keepInTalk\(/, `${name}: keepInTalk 로 넣는다`);
    }
    assert.match(talk, /if \(!reports\.current\.stash\(cardId, notice\)\) queueReport\(notice\);/, "결과 차례는 답하는 중이면 맡아 둔다");
    assert.match(talk, /onHold=\{\(on\) => holdReport\(card\.id, on\)\}/, "카드마다 맡아 두기를 잇는다");
    assert.match(card, /onAnswer=\{\(choice\) => \{ answeredAt\.current = [^}]*; return heldAnswer\(\{ action: choice \}\); \}\}/, "승인 카드 답은 맡아 두기와 함께");
    assert.match(card, /onChoose=\{\(optionId\) => heldAnswer\(\{ action: "choose", optionId \}\)\}/, "선택 카드 답도");
    assert.match(card, /notify\.current\.onHold\?\.\(true\);[\s\S]{0,200}if \(!result\.ok\) notify\.current\.onHold\?\.\(false\);/, "누른 때 맡고, 답이 실패하면 놓는다");
  });

  if (failures.length) { console.log(`\ntalk-live-order: ${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk-live-order: 실시간 순서 규칙 5개 통과");
}

void main();
