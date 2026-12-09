import assert from "node:assert/strict";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 비교 다음은 신청 — 2026-12-09 손님 대화 점검: 세무사 비교 뒤 AI 가 "신청할까요?"만 묻고 카드를 내지 않았다(07 · 08), "전주에서 …"라고 했는데 신청서 지역 칸이 비었다(09).
 *   1) 다음 길이 tax · office 인 서비스 줄은 비교 카드 바로 뒤에 이미 있는 신청 카드(그 종류)를 같은 도구 부름에서 낸다 — 묻는 걸음이 없다. 지역 칸은 손님 말에서 채운다
 *   2) 그 밖의 줄은 신청 카드가 없고, 다음 길은 업체 줄(출처 페이지) — 덧붙는 글이 그렇게 말한다
 *   3) 신청 스위치가 꺼져 있으면(APPLY_REQUEST_ENABLED) 신청 카드를 내지 않는다
 *   4) apply_request 도 AI 가 지역을 빠뜨리거나 손님이 하지 않은 지역을 넣으면 손님 말의 지역으로 채운다 · 손님이 지역을 말하지 않았으면 비워 둔다
 *   5) 신청 카드에 이름 · 휴대폰 · 이메일은 미리 채우지 않는다(손님이 시트에 직접)
 * 가짜 AI · 메모리만(실제 AI · 운영 DB 0)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const { pricedProviderTools, PRICE_SAY, SHOW_PRICE_COMPARE } = await import("../lib/providers/tools");
  const { searchPool } = await import("../lib/providers/pool");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const { APPLY_TOOL } = await import("../lib/apply/tool");
  const { APPLY_AFTER_COMPARE } = await import("../lib/apply/copy");

  function context(said: string[]) {
    const events: TalkEvent[] = [];
    const pool = searchPool();
    pool.add({ url: "https://provider-1.example.kr/price", title: "업체 1" });
    pool.add({ url: "https://provider-2.example.kr/price", title: "업체 2" });
    const ctx = { ownerHash: "rule-apply", planId: null, said, store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-09T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), searched: pool, turn: { say: [], question: "", cards: 0, tail: [] as string[] } } as TalkToolContext;
    const cards = () => events.flatMap((event) => (event.type === "card" ? [event.card] : [])) as TalkCard[];
    return { ctx, cards };
  }
  const rows = [{ name: "업체 1", price: "월 5만 5천 원", url: "https://provider-1.example.kr/price" }, { name: "업체 2", price: "월 7만 7천 원", url: "https://provider-2.example.kr/price" }];
  const SAID = "서울 마포구에서 미용실을 하는데 근처 가격 비교하고 바로 연결해 주세요";

  await rule("1) tax · office 줄은 비교 카드 바로 뒤 그 종류의 신청 카드 — 같은 부름 · 지역은 손님 말에서", async () => {
    for (const row of PRICED_SERVICES.filter((item) => item.next === "tax" || item.next === "office")) {
      const { ctx, cards } = context([SAID]);
      const show = pricedProviderTools({ apply: true }).find((tool) => tool.name === SHOW_PRICE_COMPARE)!;
      const out = await show.run!(ctx, { service: row.names[0], rows }, "toolu_apply_1") as { status: string };
      assert.equal(out.status, "shown");
      const kinds = cards().map((card) => card.kind);
      assert.deepEqual(kinds, ["compare", "apply"], `${row.id}: 비교 → 신청`);
      const apply = cards()[1];
      assert.ok(apply.kind === "apply" && apply.apply === row.next, `${row.id}: 신청 종류 ${row.next}`);
      assert.equal(apply.kind === "apply" ? apply.prefill.region : "", "서울 마포구", `${row.id}: 지역 칸`);
      assert.ok(ctx.turn!.tail!.join(" ").includes(APPLY_AFTER_COMPARE[row.next as "tax" | "office"]), "덧붙는 글이 신청서를 말한다(비교 뒤 한 줄 — 2026-12-09 점검 4차)");
      assert.ok(!/신청할까요/.test(ctx.turn!.tail!.join(" ")), "묻지 않는다");
      assert.equal(typeof show.ends === "function" ? show.ends(out) : show.ends, true, "차례가 끝난다(묻는 걸음 없음)");
    }
  });

  await rule("2) 그 밖의 줄은 신청 카드 없음 · 다음 길은 업체 줄(출처 페이지)", async () => {
    for (const row of PRICED_SERVICES.filter((item) => item.next === "provider_page")) {
      const { ctx, cards } = context([SAID]);
      const show = pricedProviderTools({ apply: true }).find((tool) => tool.name === SHOW_PRICE_COMPARE)!;
      await show.run!(ctx, { service: row.names[0] ?? "꽃 배달", rows }, "toolu_page_1");
      assert.deepEqual(cards().map((card) => card.kind), ["compare"], `${row.id}`);
      assert.ok(ctx.turn!.tail!.join(" ").includes(PRICE_SAY.page), `${row.id}: 다음 길 글`);
      const compare = cards()[0];
      assert.ok(compare.kind === "compare" && compare.compare.items.every((item) => item.url.startsWith("https://provider-")), "업체 줄은 출처 페이지로");
    }
  });

  await rule("3) 신청 스위치가 꺼져 있으면 신청 카드 없음", async () => {
    const { ctx, cards } = context([SAID]);
    const show = pricedProviderTools({ apply: false }).find((tool) => tool.name === SHOW_PRICE_COMPARE)!;
    await show.run!(ctx, { service: "세무사 기장", rows }, "toolu_off_1");
    assert.deepEqual(cards().map((card) => card.kind), ["compare"]);
  });

  await rule("4) apply_request — AI 가 지역을 빠뜨리거나 지어내면 손님 말의 지역 · 말하지 않았으면 비움", async () => {
    const cases: Array<{ said: string; region?: string; expect: string | undefined }> = [
      { said: "전주에서 미용실을 하고 있어요. 세무사 상담을 신청하고 싶어요", expect: "전주" },
      { said: "전주에서 미용실을 하고 있어요. 세무사 상담을 신청하고 싶어요", region: "서울 강남구", expect: "전주" },
      { said: "부산 해운대에서 쇼핑몰을 해요. 세무사 연결해 주세요", region: "해운대", expect: "해운대" },
      { said: "세무사 상담을 신청하고 싶어요", expect: undefined },
    ];
    for (const item of cases) {
      const { ctx, cards } = context([item.said]);
      await APPLY_TOOL.run!(ctx, { kind: "tax", industry: "미용실", ...(item.region ? { region: item.region } : {}) }, "toolu_tax_1");
      const card = cards()[0];
      assert.ok(card?.kind === "apply");
      assert.equal(card.kind === "apply" ? card.prefill.region : "", item.expect, `${item.said} / AI 지역 ${item.region ?? "없음"}`);
    }
  });

  await rule("5) 신청 카드에 이름 · 휴대폰 · 이메일은 미리 채우지 않는다", async () => {
    const { ctx, cards } = context(["홍길동이고 010-1234-5678, a@b.kr 이에요. 서울 마포구 세무사 기장료 비교해 주세요"]);
    const show = pricedProviderTools({ apply: true }).find((tool) => tool.name === SHOW_PRICE_COMPARE)!;
    await show.run!(ctx, { service: "세무사 기장", rows, name: "홍길동", phone: "01012345678" }, "toolu_pii_1");
    const apply = cards().find((card) => card.kind === "apply");
    assert.ok(apply && apply.kind === "apply");
    for (const key of ["name", "phone", "email"]) assert.equal(apply.prefill[key], undefined, key);
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; }
  else console.log("\nall priced-apply-card rules passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
