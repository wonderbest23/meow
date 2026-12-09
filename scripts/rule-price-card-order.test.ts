import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkCard } from "../lib/talk/protocol";

/*
 * 규칙: 가격 비교 차례의 순서는 첫 줄 → 비교 카드 → 찾은 수 · 주의 · 신청 한 줄 → 신청 카드.
 * 2026-12-09 손님 대화 점검 5차(8 · 10~14 · 16): 모든 비교 차례에서 비교 카드가 'N초 동안 생각함' 바로 아래, 첫 줄보다 위에 떴다.
 * 까닭: 화면은 비교 카드를 늘 말 앞에 그린다(lib/talk/result-cards.ts turnCards — 맡긴 일의 결과 표: 참고 앱 실측 '표 → 말'). 그 실측은 결과 표 차례의 것이라 그대로 두고,
 *   가격 비교 카드만 놓을 말풍선(compare.after = 코드가 쓴 첫 줄)을 갖는다. 칸(실제 AI 0):
 *   1) 가격 비교 카드는 첫 줄을 놓을 자리로 갖고(카드 자료 · 저장해도 남는다), 차례의 첫 말풍선이 그 줄이다
 *   2) turnCards — 그 말풍선 바로 아래(at) · 그 말풍선이 아직 없으면(흐르는 중) 말 뒤 · 맡긴 일의 결과 표(after 없음)는 예전처럼 말 앞
 *   3) 화면(Talk.tsx)이 at 자리 카드를 그 말풍선 바로 뒤에 그린다 · 신청 카드는 말 뒤
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const tools = await import("../lib/providers/tools");
  const { turnCards } = await import("../lib/talk/result-cards");
  const { talkBubbles } = await import("../lib/talk/stream-events");
  const { cleanTalkMessages } = await import("../lib/talk/storage");

  // 코드가 읽은 줄 넷 + 신청 카드 — 실제 도구 길
  const events: Array<{ type: string; card?: TalkCard }> = [], tail: string[] = [];
  const rows = Array.from({ length: 4 }, (_, i) => ({ name: `세무회계 ${i + 1}`, price: `월 ${(i + 8) * 10_000}원`, unit: "월 기장료", region: "", url: `https://www.findsemusa.com/semusa/${i}`, place: null }));
  const seed = async () => ({ rows, scope: "unit", label: "광주 서구", hosts: ["findsemusa.com"], read: [], skipped: [] });
  const [find] = tools.pricedProviderTools({ apply: true, seed: seed as never });
  const said = "광주 서구에서 온라인 쇼핑몰을 해요. 세무사 기장료가 가격이 공개된 곳으로 얼마인지 찾아 주세요";
  await find.run!({ ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-09T08:00:00Z"), emit: (event: never) => events.push(event), turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never, { service: "세무사 기장료", region: "광주 서구" }, "call-1");
  const cards = events.flatMap((event) => (event.card ? [event.card] : []));
  const compare = cards.find((card) => card.kind === "compare") as Extract<TalkCard, { kind: "compare" }> | undefined;
  const text = tail.join("\n\n"), bubbles = talkBubbles(text, undefined);

  await rule("1) 가격 비교 카드는 첫 줄을 놓을 자리로 갖고(저장해도 남는다), 차례의 첫 말풍선이 그 줄이다", () => {
    assert.ok(compare, "비교 카드");
    const after = (compare!.compare as { after?: string }).after;
    assert.ok(after, "compare.after(놓을 말풍선)가 없어요");
    assert.ok(bubbles[0]?.startsWith(after!), `첫 말풍선 '${bubbles[0]}' ≠ '${after}'`);
    const stored = cleanTalkMessages([{ id: "m", role: "assistant", text, at: 1, cards }])[0]!.cards!.find((card) => card.kind === "compare") as Extract<TalkCard, { kind: "compare" }>;
    assert.equal((stored.compare as { after?: string }).after, after, "이 기기 기록에 다시 읽어도 자리가 남는다");
  });

  await rule("2) turnCards — 첫 줄 바로 아래 · 흐르는 중(첫 줄 없음)엔 말 뒤 · 결과 표는 예전처럼 말 앞", () => {
    const split = turnCards(cards, bubbles);
    assert.deepEqual(split.before.map((card) => card.kind), [], `말 앞에 카드가 없다: ${split.before.map((card) => card.kind)}`);
    assert.deepEqual((split.at.get(0) ?? []).map((card) => card.kind), ["compare"], "첫 말풍선 아래 비교 카드");
    assert.deepEqual(split.after.map((card) => card.kind), ["apply"], "신청 카드는 말 뒤");
    const streaming = turnCards(cards, []);
    assert.deepEqual(streaming.before.map((card) => card.kind), [], "흐르는 중에도 말 앞에 뜨지 않는다");
    assert.deepEqual(streaming.after.map((card) => card.kind), ["compare", "apply"]);
    const table: TalkCard = { kind: "compare", id: "t", title: "찾은 결과", line: "", compare: { title: "찾은 결과", line: "", columns: ["항목", "값"], rows: [{ name: "a", value: "1원" }, { name: "b", value: "2원" }], items: [] } };
    assert.deepEqual(turnCards([table], ["맺음 글"]).before.map((card) => card.id), ["t"], "맡긴 일의 결과 표는 말 앞(참고 앱 실측 그대로)");
  });

  await rule("3) 화면이 at 자리 카드를 그 말풍선 바로 뒤에 그린다", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /const split = turnCards\(message\.cards \?\? \[\], bubbles\)/, "차례마다 말풍선과 함께 나눈다");
    assert.match(talk, /linkAfter\(text, message\), \.\.\.\(split\.at\.get\(n\) \?\? \[\]\)/, "말풍선 n 바로 뒤에 그 자리 카드");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-card-order: all rules passed");
}
void main();
