import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/*
 * 규칙: 모든 신청서(사무실 계약 · 세무사 상담)는 대화가 이미 아는 칸을 미리 채운다 — 손님이 이 대화에서 말한 지역 · 물은 서비스 종류 · 저장된 사업의 업종.
 *   한 길(lib/apply/tool.ts applyPrefill)을 apply_request 도구와 가격 비교 카드 뒤 신청 카드(lib/providers/tools.ts)가 같이 쓴다.
 * 2026-12-10 점검 13차 10 · 12(iOS 앱): 비상주 사무실을 비교한 차례에 연 사무실 신청서 — 지역은 채워졌지만 종류(비상주)는 칸조차 없었고, 저장된 사업이 있는데 업종 칸이 비었다.
 *   세무사 신청서는 업종 · 지역을 채웠다(손님이 이번 말에 업종을 말했을 때만).
 * 칸(실제 AI · 네트워크 · 운영 DB 0 — 사업은 demo-memory 저장소):
 *   신청서 {office · tax} × 길 {apply_request · 비교 카드 뒤} × 아는 칸 {지역(말) · 업종(저장된 사업) · 업종(이번 말이 저장보다 먼저) · 종류(물은 종류 · 카드가 견준 한 종류 · 둘 다 물음 → 비움)} + 저장된 사업 없음 → 지어내지 않음
 *   표: 종류가 있는 신청 서비스(services.json next = office · tax)의 종류마다 apply 칸 값이 그 신청서의 고르는 칸 · 값이다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { startBusiness, savedIndustry, loadBusiness } = await import("../lib/talk/business");
  const { APPLY_TOOL } = await import("../lib/apply/tool");
  const { fieldsFor, isApplyKind } = await import("../lib/apply/fields");
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES, rowKinds } = await import("../lib/providers/services");
  const { searchPool } = await import("../lib/providers/pool");
  type Store = Parameters<typeof startBusiness>[0];
  const store: Store = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  // 저장된 사업 — 손님 말에서 업종이 정해진 사업(업종 칸이 손님 근거)
  const ownerHash = `apply-known-${randomUUID()}`;
  const started = await startBusiness(store, ownerHash, "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요.");
  assert.ok(started.ok, "사업 만들기");
  const planId = started.ok ? started.business.planId : "";
  const saved = savedIndustry((await loadBusiness(store, ownerHash, planId))!.plan);

  const NOW = new Date("2026-12-10T08:00:00Z");
  type Card = { kind?: string; apply?: string; prefill?: Record<string, string> };
  const context = (said: string[], withBusiness: boolean, cards: Card[]) => ({
    ownerHash, planId: withBusiness ? planId : null, said, now: () => NOW, store,
    emit: (event: { type: string; card?: Card }) => { if (event.type === "card" && event.card) cards.push(event.card); },
    searched: undefined as unknown, turn: { say: [], tail: [], cards: 0, question: "" },
  });
  /** apply_request 도구 길 */
  const viaTool = async (kind: "office" | "tax", said: string[], input: Record<string, unknown>, withBusiness = true) => {
    const cards: Card[] = [];
    await APPLY_TOOL.run!(context(said, withBusiness, cards) as never, { kind, ...input }, `call-${randomUUID().slice(0, 6)}`);
    return cards.find((card) => card.kind === "apply")?.prefill ?? null;
  };
  /** 비교 카드 뒤 신청 카드 길 — AI 가 넘긴 줄(show_price_compare) */
  const viaCompare = async (service: string, said: string[], region: string, withBusiness = true, industry?: string) => {
    const cards: Card[] = [];
    const [first, second] = /세무/.test(service) ? ["월 77,000원", "월 88,000원"] : ["1년 240,000원", "1년 250,000원"];
    const rows = [{ name: `${region} 가 업체`, price: first, url: "https://a.example.kr/p" }, { name: `${region} 나 업체`, price: second, url: "https://b.example.kr/p" }];
    const pool = searchPool();
    for (const row of rows) pool.add({ url: row.url, title: row.name, snippet: row.price });
    const ctx = { ...context(said, withBusiness, cards), searched: pool };
    const [, show] = tools.pricedProviderTools({ apply: true });
    await show.run!(ctx as never, { service, rows, region, ...(industry ? { industry } : {}) }, `call-${randomUUID().slice(0, 6)}`);
    return cards.find((card) => card.kind === "apply")?.prefill ?? null;
  };

  await rule("0) 저장된 사업의 업종을 읽는다(손님 근거 칸만)", () => {
    assert.ok(saved, `저장된 업종: '${saved}'`);
  });

  await rule("1) 표 — 신청 서비스의 종류마다 apply 칸 값은 그 신청서의 고르는 칸 · 값이다 · 종류가 있는 신청 서비스는 모든 종류에 apply", () => {
    let cells = 0;
    for (const row of PRICED_SERVICES) {
      if (!isApplyKind(row.next)) continue;
      const kinds = row.kinds ?? [];
      for (const kind of kinds) {
        assert.ok(kind.apply && Object.keys(kind.apply).length, `${row.id}/${kind.label}: apply 칸 값`);
        for (const [id, value] of Object.entries(kind.apply!)) {
          const field: { fromChat: boolean; type: string; options?: readonly string[] } | undefined = fieldsFor(row.next as "office" | "tax").find((item) => item.id === id);
          assert.ok(field?.fromChat && field.type === "select" && field.options?.includes(value), `${row.id}/${kind.label}: ${id}=${value} 는 ${row.next} 신청서의 대화 칸 · 고르는 값`);
          cells++;
        }
      }
    }
    assert.ok(cells >= 2, `칸 ${cells}`);
    assert.ok(rowKinds(PRICED_SERVICES.find((row) => row.next === "office")!).length >= 2, "사무실 서비스 종류 둘 이상");
  });

  await rule("2) 사무실 신청서 × 두 길 — 지역(말) · 종류(물은 종류) · 업종(저장된 사업)", async () => {
    // 13차 10 그대로 — 동네로 물었는데 서울 전체로 넓힌 차례: 지역은 손님이 말한 곳, 종류는 비상주, 업종은 저장된 사업
    const said10 = ["서울 성수동 근처 비상주 사무실 가격을 비교해 주세요"];
    const compare10 = await viaCompare("비상주 사무실", said10, "서울 성수동");
    assert.ok(compare10, "비교 뒤 신청 카드");
    assert.equal(compare10!.officeType, "address", `종류 — ${JSON.stringify(compare10)}`);
    assert.equal(compare10!.industry, saved, `업종 — ${JSON.stringify(compare10)}`);
    assert.match(compare10!.region ?? "", /성수|성동/, `지역 — ${JSON.stringify(compare10)}`);
    // 13차 12 그대로 — '사업자등록용 주소만' = 비상주
    const said12 = ["판교에서 사업자등록용 주소만 빌리고 싶어요. 마음에 드는 곳이 있으면 계약 신청까지 하고 싶어요"];
    const compare12 = await viaCompare("비상주 사무실", said12, "판교");
    assert.equal(compare12?.officeType, "address", JSON.stringify(compare12));
    assert.equal(compare12?.industry, saved, JSON.stringify(compare12));
    assert.ok(compare12?.region, JSON.stringify(compare12));
    const tool12 = await viaTool("office", said12, {});
    assert.equal(tool12?.officeType, "address", JSON.stringify(tool12));
    assert.equal(tool12?.industry, saved, JSON.stringify(tool12));
    assert.ok(tool12?.region, JSON.stringify(tool12));
    // 소호 자리를 물었으면 seat · 둘 다 물었으면 비운다(지어내지 않는다)
    const desk = await viaTool("office", ["부산 서면에서 1인 소호 자리 계약하고 싶어요"], {});
    assert.equal(desk?.officeType, "seat", JSON.stringify(desk));
    const both = await viaTool("office", ["비상주랑 소호 둘 다 알아보고 있어요. 계약 신청하고 싶어요"], {});
    assert.equal(both?.officeType, undefined, JSON.stringify(both));
    // AI 가 넘긴 종류가 먼저(표의 값만)
    const given = await viaTool("office", ["사무실 계약하고 싶어요"], { officeType: "seat" });
    assert.equal(given?.officeType, "seat", JSON.stringify(given));
    const bad = await viaTool("office", ["사무실 계약하고 싶어요"], { officeType: "palace" });
    assert.equal(bad?.officeType, undefined, "표에 없는 값은 버린다");
  });

  await rule("3) 세무사 신청서 × 두 길 — 지역(말) · 업종(저장된 사업) · 이번 말의 업종이 저장보다 먼저 · 종류 칸 없음", async () => {
    const said = ["춘천에서 세무사 상담을 신청하고 싶어요"];
    const tool = await viaTool("tax", said, { want: "consult" });
    assert.equal(tool?.industry, saved, JSON.stringify(tool));
    assert.ok(tool?.region, JSON.stringify(tool));
    assert.equal(tool?.officeType, undefined, "세무사 신청서에 종류 칸 없음");
    const compare = await viaCompare("세무사 기장료", ["춘천 세무 기장료 비교해 주세요"], "춘천");
    assert.ok(compare, "비교 뒤 세무사 신청 카드");
    assert.equal(compare!.industry, saved, JSON.stringify(compare));
    assert.ok(compare!.region, JSON.stringify(compare));
    // 13차 9 그대로 — 손님이 이번 말에 업종을 말하면 그 말이 먼저
    const cafe = await viaTool("tax", ["춘천에서 카페를 하고 있어요. 세무사 상담을 신청하고 싶어요"], { industry: "카페", want: "consult" });
    assert.equal(cafe?.industry, "카페", JSON.stringify(cafe));
    const cafeCompare = await viaCompare("세무사 기장료", ["춘천에서 카페를 하고 있어요. 세무 기장료 비교해 주세요"], "춘천", true, "카페");
    assert.equal(cafeCompare?.industry, "카페", JSON.stringify(cafeCompare));
  });

  await rule("4) 저장된 사업이 없으면 업종은 비운다 — 손님이 말하지 않은 업종을 지어내지 않는다", async () => {
    for (const kind of ["office", "tax"] as const) {
      const prefill = await viaTool(kind, ["판교에서 신청하고 싶어요"], { industry: "카페" }, false);
      assert.equal(prefill?.industry, undefined, `${kind}: ${JSON.stringify(prefill)}`);
      assert.ok(prefill?.region, `${kind}: 지역은 말에서 — ${JSON.stringify(prefill)}`);
    }
    const compare = await viaCompare("비상주 사무실", ["판교 비상주 사무실 가격 비교해 주세요"], "판교", false);
    assert.equal(compare?.industry, undefined, JSON.stringify(compare));
    assert.equal(compare?.officeType, "address", JSON.stringify(compare));
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-apply-prefill-known: all rules passed");
}
void main();
