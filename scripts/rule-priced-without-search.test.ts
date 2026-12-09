import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 가격 찾기는 웹 검색에 매이지 않는다 — 웹 검색을 못 하는 차례(하루 검색 수를 다 씀 · 검색 꺼짐)에도 코드가 읽는 가격 페이지 길은 그대로 돈다.
 * 2026-12-09 손님 대화 점검 3차: 하루 검색 수(30번)를 다 쓴 계정에서 가격 도구 둘이 통째로 빠졌다 → 가격 질문 11건 모두
 *   "네이버에서 검색해 볼게요 … 지금은 가격을 찾아보지 못했어요"(비교 카드 0). 같은 날 코드로 직접 읽으면 대구 수성구 세무사 5곳이 나왔다.
 * 칸(실제 AI 0 · 네트워크 0):
 *   1) 검색 길 × 가격 페이지 읽기 × 음성 — 여덟 칸의 도구 표: 음성은 늘 없음 · 검색 없음 + 읽기 있음 = 찾기 도구만 · 둘 다 없음 = 없음 · 검색 있음 = 둘 다
 *   2) 검색 없는 차례, 읽은 줄이 있다 → 카드 + 글, 차례를 닫는다(검색 있는 차례와 같다)
 *   3) 검색 없는 차례, 읽은 줄이 없다 · 읽을 곳이 없는 서비스 → status none + 사실만 말하라는 안내(찾는 말 · 검색하라는 말 없음)
 *   4) /api/talk 이 읽기 함수를 늘 넘긴다(검색 길과 묶지 않는다)
 */
async function rule(name: string, run: () => void | Promise<void>) {
  try { await run(); console.log(`  ok ${name}`); } catch (error) { console.error(`  FAIL ${name}`); throw error; }
}

async function main() {
  const { pricedProviderTurn, FIND_PRICED, SHOW_PRICE_COMPARE, NO_SEARCH_NOTE } = await import("../lib/providers/tools");
  const context = (said: string, events: TalkEvent[], tail: string[]) => ({ ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-09T09:00:00Z"), emit: (event: TalkEvent) => events.push(event), turn: { say: [], tail }, store: {} } as unknown as TalkToolContext);
  const seedOf = (rows: number) => async () => ({ rows: Array.from({ length: rows }, (_, i) => ({ name: `업체 ${i + 1}`, price: `월 ${(i + 7) * 10_000}원`, unit: "월 기장료", region: "황금동", url: `https://www.findsemusa.com/user/semusa/semusaview.do?semusa_id=x${i}`, place: null })), scope: "unit" as const, label: "대구 수성구", hosts: ["findsemusa.com"], read: ["https://www.findsemusa.com/semusa/daegu-suseong"], skipped: [] });
  const SERVER = [{ type: "web_search_20250305", name: "web_search" }];

  await rule("1) 도구 표 — 검색 길 × 읽기 × 음성 여덟 칸", () => {
    for (const search of [true, false]) for (const seed of [true, false]) for (const voice of [true, false]) {
      const names = pricedProviderTurn({ serverTools: search ? SERVER : [], builtin: [], apply: true, voice, ...(seed ? { seed: seedOf(3) as never } : {}) }).tools.map((tool) => tool.name);
      const want = voice ? [] : search ? [FIND_PRICED, SHOW_PRICE_COMPARE] : seed ? [FIND_PRICED] : [];
      assert.deepEqual(names, want, `검색 ${search} · 읽기 ${seed} · 음성 ${voice}`);
    }
  });

  await rule("2) 검색 없는 차례 — 읽은 줄이 있으면 카드 + 글, 차례를 닫는다", async () => {
    for (const count of [1, 3, 5]) {
      const events: TalkEvent[] = [], tail: string[] = [];
      const [find] = pricedProviderTurn({ serverTools: [], builtin: [], apply: false, seed: seedOf(count) as never }).tools;
      const result = await find.run!(context("대구 수성구 세무사 기장료 비교해 줘", events, tail), { service: "세무사 기장료", region: "대구 수성구" }, "c1") as { status: string };
      assert.equal(result.status, "shown"); assert.equal(typeof find.ends === "function" && find.ends(result), true);
      const cards = events.flatMap((event) => (event.type === "card" && event.card.kind === "compare" ? [event.card] : []));
      assert.equal(cards.length, 1); assert.equal(cards[0].compare.items.length, count);
    }
  });

  await rule("3) 검색 없는 차례 — 못 읽었으면 사실만(찾는 말 · 검색하라는 말 없음)", async () => {
    for (const [service, region] of [["세무사 기장료", "춘천"], ["간판 제작", "청주"]] as const) {
      const events: TalkEvent[] = [], tail: string[] = [];
      const [find] = pricedProviderTurn({ serverTools: [], builtin: [], apply: true, seed: seedOf(0) as never }).tools;
      const result = await find.run!(context(`${region} ${service} 비교해 줘`, events, tail), { service, region }, "c2") as Record<string, unknown>;
      assert.equal(result.status, "none"); assert.equal(result.note, NO_SEARCH_NOTE);
      assert.equal("queries" in result, false, "찾는 말을 돌려주지 않는다"); assert.equal(events.length, 0, "카드 없음"); assert.equal(tail.length, 0);
      assert.equal(typeof find.ends === "function" && find.ends(result), false, "AI 가 한 줄로 말한다");
    }
    assert.match(NO_SEARCH_NOTE, /do not invent/); assert.match(NO_SEARCH_NOTE, /do not start a browser job/);
  });

  await rule("4) /api/talk — 읽기 함수는 검색 길과 묶이지 않고 늘 넘어간다", () => {
    const route = readFileSync("app/api/talk/route.ts", "utf8");
    assert.match(route, /pricedProviderTurn\(\{[^\n]*seed: \(row, region, said\) => seedRows\(/);
  });

  console.log("\nrule-priced-without-search: all rules passed");
}
main().catch((error) => { console.error(error); process.exit(1); });
