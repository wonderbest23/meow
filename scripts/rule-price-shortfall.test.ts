import assert from "node:assert/strict";

/*
 * 규칙: 물은 만큼 못 찾았으면 그렇다고 한 문장 — 이번 말이 N곳(두 곳 · 세 곳 · 3곳 · 네 군데 …)을 물었거나 비교를 물었는데(비교 · 어디가 얼마)
 *   카드의 서로 다른 곳 P 가 max(N, 2)보다 적으면 코드가 쓰는 찾은 수 문장이 모자람을 말한다. 한 곳뿐이면 '비교는 어려워요' + 표의 다음 길(zero) 한 줄.
 *   P ≥ max(N, 2) 이거나 N · 비교를 묻지 않았으면 그런 문장이 없다. N 은 이번 손님 말에서 코드가 읽는다.
 * 2026-12-10 손님 대화 점검 7차 14 "변리사 비용을 세 곳 정도 비교해 주세요" → 2곳, 모자람 말 없음. 16 "어디가 얼마인지 비교해 주세요" → 한 곳의 안내 시세뿐.
 *   19 "로고 … 얼마인지 비교해 주세요" → 1곳, '업체 줄을 누르면…'으로 끝남.
 * 칸(실제 AI · 네트워크 0): 1) 물은 수 말 × 찾은 곳 1~5  2) 비교만 물음 × 1~3  3) 묻지 않음 × 1  4) 한 곳 — 끝줄은 표의 다음 길  5) 수 읽기
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const SHORT = /뿐이었어요|뿐이라 비교는 어려워요|비교하기는 어려워요/;

async function main() {
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const services = await import("../lib/providers/services") as typeof import("../lib/providers/services") & Record<string, unknown>;
  const { searchPool } = await import("../lib/providers/pool");
  const turn = async (service: string, said: string, places: number, opts: { apply?: boolean } = {}) => {
    const tail: string[] = [];
    const pool = searchPool();
    const rows = Array.from({ length: places }, (_, index) => ({ name: `업체${index + 1}`, price: `${(index + 1) * 10}만 원`, url: `https://shop${index + 1}.example.kr/price` }));
    for (const item of rows) pool.add({ url: item.url, title: item.name, snippet: item.price });
    const [, show] = tools.pricedProviderTools({ apply: opts.apply ?? false });
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-10T08:00:00Z"), emit: () => undefined, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    await show.run!(ctx, { service, rows }, "call-s");
    return tail.join("\n\n");
  };

  await rule("5) 이번 말에서 물은 수 · 비교를 읽는다", () => {
    const ask = services.compareAsk as ((text: string) => { n: number | null; compare: boolean }) | undefined;
    assert.equal(typeof ask, "function", "lib/providers/services.ts compareAsk");
    for (const [text, n] of [["세 곳 정도 비교해 주세요", 3], ["두 곳만 알려 주세요", 2], ["3곳 뽑아 주세요", 3], ["네 군데 비교", 4], ["다섯 곳", 5], ["업체 3개 비교해 주세요", 3], ["비교해 주세요", null]] as const) assert.equal(ask!(text).n, n, text);
    for (const text of ["어디가 얼마인지 비교해 주세요", "어디가 더 싼지 알려 주세요", "가격 비교해 주세요"]) assert.equal(ask!(text).compare, true, text);
    assert.equal(ask!("상표 출원 비용 알려 주세요").compare, false);
  });

  await rule("1) 물은 수 × 찾은 곳 — P < max(N,2) 면 모자람 한 문장, 아니면 없음", async () => {
    for (const [word, n] of [["두 곳", 2], ["세 곳", 3], ["3곳", 3], ["네 군데", 4], ["다섯 곳", 5]] as const) for (let places = 1; places <= 5; places++) {
      const text = await turn("상표 출원", `변리사 비용을 ${word} 정도 알려 주세요`, places);
      if (places < Math.max(n, 2)) assert.match(text, SHORT, `${word} · ${places}곳: ${text}`);
      else assert.doesNotMatch(text, SHORT, `${word} · ${places}곳: ${text}`);
    }
    assert.match(await turn("상표 출원", "브랜드 이름을 상표로 등록하고 싶어요. 변리사 비용을 세 곳 정도 비교해 주세요", 2), /값을 올려 둔 곳은 두 곳뿐이었어요\./);
  });

  await rule("2) 비교만 물음 — 한 곳이면 모자람, 두 곳 이상이면 없음", async () => {
    for (let places = 1; places <= 3; places++) {
      const text = await turn("카드 단말기", "카드 단말기랑 키오스크를 놓으려는데 어디가 얼마인지 비교해 주세요", places);
      if (places < 2) assert.match(text, SHORT, text); else assert.doesNotMatch(text, SHORT, text);
    }
  });

  await rule("3) 수도 비교도 묻지 않았으면 한 곳이어도 모자람 말 없음", async () => {
    assert.doesNotMatch(await turn("상표 출원", "상표 출원 비용 알려 주세요", 1), SHORT);
  });

  await rule("4) 한 곳 — '비교는 어려워요' + 끝줄은 표의 다음 길(업체 줄 안내로만 끝나지 않음)", async () => {
    for (const row of services.PRICED_SERVICES.filter((item) => item.next === "provider_page")) {
      const service = row.id === "other" ? "꽃 배달 대행" : row.names[0]!;
      const text = await turn(service, `${service} 하는 곳이 얼마인지 비교해 주세요`, 1);
      assert.match(text, /값을 공개한 곳은 한 곳뿐이라 비교는 어려워요\./, `${row.id}: ${text}`);
      const last = text.split("\n\n").at(-1) ?? "";
      assert.equal(last, tools.zeroNextLine(row, { apply: false, image: false }), `${row.id}: 끝줄 ${last}`);
    }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-shortfall: all rules passed");
}
void main();
