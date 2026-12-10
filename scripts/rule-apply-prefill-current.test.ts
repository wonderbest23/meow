import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/*
 * 규칙: 신청서(사무실 계약 · 세무사 상담)에 미리 채우는 칸은 (1) 손님의 이번 말 → (2) 이 대화에서 분명한 값(손님이 지금 이야기하는 사업 — 사업으로 잇는 한 줄과 같은 판단
 *   lib/talk/business-line.ts businessIsCurrent) 에서만 온다. 둘 다 아니면 비워 둔다(손님이 채운다).
 *   저장된 사업이 대화의 사업과 다르면 채우지 않고, 앞 차례의 값은 뒤에 다른 사업 · 지역을 말했으면 채우지 않는다.
 *   사무실 칸: 신청서가 픽(믿을 수 있는 픽)이 하나인 비교 카드 뒤에 오면 그 업체를 골라 둔다. 값이 같고 픽이 없으면 손님이 고른다.
 * 2026-12-11 손님 대화 점검 20차 10 · 12(iOS 앱): 꽃집 · 중고 명품 가방 · 네일숍 · 영어 스터디룸 · 쿠키 · 대구 음식점 · 광주 온라인 쇼핑몰 · 춘천 카페를 차례로 말한 대화에서
 *   "서울 성수동 근처 비상주 사무실 가격을 비교해 주세요" · "판교에서 사업자등록용 주소만 …" 뒤 사무실 계약 신청서의 업종이 '유통 · 온라인 판매'(저장된 사업 — 이번 말에도, 마지막 사업에도 없음).
 *   판교 카드는 '코워크시티 판교 직영점'이 픽이었는데 신청서 사무실 칸은 '골라 주세요'.
 *   까닭: lib/apply/tool.ts savedApplyFacts 가 대화를 보지 않고 저장된 사업의 업종을 넣었고, applyPrefill 의 글 칸은 대화 어느 차례에든 있으면 받았다 ·
 *   lib/providers/tools.ts showPriceRows 가 카드의 픽을 신청서에 넘기지 않았다.
 * 칸(실제 AI · 네트워크 · 운영 DB 0 — 사업은 demo-memory 저장소) × 두 길(apply_request 도구 · 비교 카드 뒤 신청 카드):
 *   1) 값이 이번 말에 / 2) 대화의 사업 하나 = 저장된 사업 / 3) 저장된 사업 ≠ 대화의 사업 / 4) 여러 사업 · 마지막 사업이 다름(20차 대화 그대로) / 5) 사업 이야기 없음(저장 있음 · 없음)
 *   6) 지역도 같은 규칙(이번 말 → 대화에 하나뿐인 지역)
 *   7) 픽이 있는 비교 카드 → 그 업체 / 8) 값이 같고 픽 없음 → 비움 · 표에 없는 업체가 픽 → 비움
 *   9) 맡기려는 서비스 이름(세무사 · 법무사 · 사무실 …)은 사업으로 읽지 않는다 — 모든 서비스 × 모든 이름
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/** 20차 대화 그대로(손님 말) — 사업 여럿, 마지막 사업은 카페 */
const ROUND20 = [
  "동네에서 작은 꽃집을 해 보고 싶어요",
  "중고 명품 가방을 온라인으로 팔아 보고 싶어요",
  "네일숍 상가 월세는 얼마쯤 해요?",
  "영어 스터디룸을 열면 어떨까요",
  "수제 쿠키를 만들어 팔고 싶어요",
  "대구 수성구에서 음식점을 하는데 근처 세무사 사무소 기장 비용을 비교해 주세요",
  "광주 서구에서 온라인 쇼핑몰을 하는데 세무사 기장료를 비교해 주세요",
  "춘천에서 카페를 하고 있어요. 세무사 상담을 신청하고 싶어요",
];

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { startBusiness, savedIndustry, loadBusiness } = await import("../lib/talk/business");
  const { APPLY_TOOL } = await import("../lib/apply/tool");
  const tools = await import("../lib/providers/tools");
  const { searchPool } = await import("../lib/providers/pool");
  type Store = Parameters<typeof startBusiness>[0];
  const store: Store = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  // 저장된 사업 — 도시락 가게(업종 칸이 손님 근거)
  const ownerHash = `apply-current-${randomUUID()}`;
  const started = await startBusiness(store, ownerHash, "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요.");
  assert.ok(started.ok, "사업 만들기");
  const planId = started.ok ? started.business.planId : "";
  const saved = savedIndustry((await loadBusiness(store, ownerHash, planId))!.plan);

  const NOW = new Date("2026-12-11T08:00:00Z");
  type Card = { kind?: string; apply?: string; prefill?: Record<string, string>; compare?: { items?: Array<{ name: string; pick?: string }> } };
  const context = (said: string[], withBusiness: boolean, cards: Card[]) => ({
    ownerHash, planId: withBusiness ? planId : null, said, now: () => NOW, store,
    emit: (event: { type: string; card?: Card }) => { if (event.type === "card" && event.card) cards.push(event.card); },
    searched: undefined as unknown, turn: { say: [], tail: [], cards: 0, question: "" },
  });
  const viaTool = async (kind: "office" | "tax", said: string[], input: Record<string, unknown>, withBusiness = true) => {
    const cards: Card[] = [];
    await APPLY_TOOL.run!(context(said, withBusiness, cards) as never, { kind, ...input }, `call-${randomUUID().slice(0, 6)}`);
    return cards.find((card) => card.kind === "apply")?.prefill ?? null;
  };
  type Row = { name: string; price: string; url: string; reviews?: number };
  const viaCompare = async (service: string, said: string[], region: string, opts: { withBusiness?: boolean; industry?: string; rows?: Row[] } = {}) => {
    const cards: Card[] = [];
    const [first, second] = /세무/.test(service) ? ["월 77,000원", "월 88,000원"] : ["1년 240,000원", "1년 250,000원"];
    const rows = opts.rows ?? [{ name: `${region} 가 업체`, price: first, url: "https://a.example.kr/p" }, { name: `${region} 나 업체`, price: second, url: "https://b.example.kr/p" }];
    const pool = searchPool();
    for (const row of rows) pool.add({ url: row.url, title: row.name, snippet: `${row.price}${row.reviews !== undefined ? ` 후기 ${row.reviews}개` : ""}` });
    const ctx = { ...context(said, opts.withBusiness ?? true, cards), searched: pool };
    const [, show] = tools.pricedProviderTools({ apply: true });
    await show.run!(ctx as never, { service, rows, region, ...(opts.industry ? { industry: opts.industry } : {}) }, `call-${randomUUID().slice(0, 6)}`);
    return { prefill: cards.find((card) => card.kind === "apply")?.prefill ?? null, compare: cards.find((card) => card.kind === "compare")?.compare ?? null };
  };

  await rule("0) 저장된 업종을 읽는다", () => { assert.ok(saved, `저장된 업종: '${saved}'`); });

  await rule("1) 값이 이번 말에 있으면 그 값 — 앞 차례에 다른 사업이 많아도", async () => {
    const said = [...ROUND20.slice(0, -1), "춘천에서 카페를 하고 있어요. 세무사 상담을 신청하고 싶어요"];
    const tool = await viaTool("tax", said, { industry: "카페", want: "consult" });
    assert.equal(tool?.industry, "카페", JSON.stringify(tool));
    assert.match(tool?.region ?? "", /춘천/, `지역은 이번 말 — ${JSON.stringify(tool)}`);
    const compare = await viaCompare("세무사 기장료", [...ROUND20.slice(0, 5), "대구 수성구에서 음식점을 하는데 근처 세무사 사무소 기장 비용을 비교해 주세요"], "대구 수성구", { industry: "음식점" });
    assert.equal(compare.prefill?.industry, "음식점", JSON.stringify(compare.prefill));
  });

  await rule("2) 대화의 사업이 하나이고 저장된 사업과 같으면 저장된 업종", async () => {
    const said = ["아파트 상가에서 도시락 가게를 하려고 해요", "판교에서 사업자등록용 주소만 빌리고 싶어요. 계약 신청까지 하고 싶어요"];
    assert.equal((await viaTool("office", said, {}))?.industry, saved);
    assert.equal((await viaCompare("비상주 사무실", said, "판교")).prefill?.industry, saved);
  });

  await rule("3) 저장된 사업이 대화의 사업과 다르면 저장된 업종을 넣지 않는다 — 대화의 사업 하나는 분명한 값", async () => {
    const said = ["강남에서 꽃집을 하고 있어요", "서울 성수동 근처 비상주 사무실 가격을 비교해 주세요"];
    assert.equal((await viaTool("office", said, {}))?.industry, undefined, "저장된 도시락 업종 없음");
    assert.equal((await viaCompare("비상주 사무실", said, "서울 성수동")).prefill?.industry, undefined, "비교 뒤: 저장된 도시락 업종 없음");
    // AI 가 앞 차례의 사업을 넘겨도 대화에 그 사업 하나뿐이면 분명한 값
    assert.equal((await viaTool("office", said, { industry: "꽃집" }))?.industry, "꽃집");
    assert.equal((await viaCompare("비상주 사무실", said, "서울 성수동", { industry: "꽃집" })).prefill?.industry, "꽃집");
  });

  await rule("4) 여러 사업을 말했고 마지막 사업이 다르면 비운다 — 20차 10 · 12 대화 그대로", async () => {
    const said10 = [...ROUND20, "서울 성수동 근처 비상주 사무실 가격을 비교해 주세요"];
    const said12 = [...ROUND20, "판교에서 사업자등록용 주소만 빌리고 싶어요. 마음에 드는 곳이 있으면 계약 신청까지 하고 싶어요"];
    for (const [name, said, region] of [["10", said10, "서울 성수동"], ["12", said12, "판교"]] as const) {
      const compare = await viaCompare("비상주 사무실", [...said], region);
      assert.ok(compare.prefill, `${name}: 신청 카드`);
      assert.equal(compare.prefill!.industry, undefined, `${name}: 업종 — ${JSON.stringify(compare.prefill)}`);
      assert.equal(compare.prefill!.officeType, "address", `${name}: 물은 종류는 그대로`);
      assert.ok(compare.prefill!.region, `${name}: 지역은 이번 말`);
      // AI 가 마지막 사업(카페) · 옛 사업(유통 · 쇼핑몰)을 넘겨도 비운다 — 이번 말에 없고 대화에서 분명하지 않다
      for (const industry of ["카페", "온라인 쇼핑몰", "꽃집"]) {
        assert.equal((await viaCompare("비상주 사무실", [...said], region, { industry })).prefill?.industry, undefined, `${name}: AI 값 '${industry}'`);
        assert.equal((await viaTool("office", [...said], { industry }))?.industry, undefined, `${name} 도구: AI 값 '${industry}'`);
      }
      assert.equal((await viaTool("office", [...said], {}))?.industry, undefined, `${name} 도구: 저장된 업종 없음`);
    }
  });

  await rule("5) 사업 이야기가 없으면 — 저장된 사업이 있으면 그 업종, 없으면 비움", async () => {
    const said = ["판교 비상주 사무실 가격 비교해 주세요"];
    assert.equal((await viaCompare("비상주 사무실", said, "판교")).prefill?.industry, saved);
    assert.equal((await viaCompare("비상주 사무실", said, "판교", { withBusiness: false })).prefill?.industry, undefined);
    assert.equal((await viaTool("tax", ["세무사 상담을 신청하고 싶어요"], {}, false))?.industry, undefined);
  });

  await rule("6) 지역도 같은 규칙 — 이번 말 → 대화에 하나뿐인 지역, 여러 지역이면 비움", async () => {
    // 이번 말에 지역이 없고 앞 차례에 지역이 여럿 — 비운다(AI 가 옛 지역을 넘겨도)
    const many = [...ROUND20, "세무사 상담을 신청하고 싶어요"];
    assert.equal((await viaTool("tax", many, { want: "consult" }))?.region, undefined, "여러 지역 — 코드가 옛 지역을 넣지 않음");
    assert.equal((await viaTool("tax", many, { want: "consult", region: "대구 수성구" }))?.region, undefined, "여러 지역 — AI 가 넘긴 옛 지역도");
    // 앞 차례의 지역이 하나뿐이면 분명한 값
    const one = ["춘천에서 카페를 하고 있어요", "세무사 상담을 신청하고 싶어요"];
    assert.match((await viaTool("tax", one, { want: "consult" }))?.region ?? "", /춘천/);
    // 이번 말의 지역이 먼저
    assert.match((await viaTool("tax", [...ROUND20, "전주에서 세무사 상담 신청하고 싶어요"], { want: "consult" }))?.region ?? "", /전주/);
  });

  await rule("7) 픽(믿을 수 있는 픽)이 하나인 비교 카드 뒤 신청서 — 사무실 칸에 그 업체", async () => {
    const said = ["판교에서 사업자등록용 주소만 빌리고 싶어요. 마음에 드는 곳이 있으면 계약 신청까지 하고 싶어요"];
    const rows: Row[] = [
      { name: "작심스페이스 분당점", price: "1년 250,000원", url: "https://zaksimspace.co.kr/branch/1" },
      { name: "코워크시티 판교 직영점", price: "1년 240,000원", url: "https://www.coworkcity.co.kr/pricing" },
    ];
    const out = await viaCompare("비상주 사무실", said, "판교", { rows });
    assert.ok(out.compare?.items?.[0]?.pick, `카드에 픽 — ${JSON.stringify(out.compare?.items)}`);
    assert.equal(out.prefill?.officePick, "coworkcity", JSON.stringify(out.prefill));
    // 같은 값 중 물은 곳에 있어 고른 픽(20차 12 그대로의 이유)
    const tie: Row[] = [
      { name: "작심스페이스 분당점", price: "1년 240,000원", url: "https://zaksimspace.co.kr/branch/1" },
      { name: "코워크시티 판교 직영점", price: "1년 240,000원", url: "https://www.coworkcity.co.kr/pricing" },
    ];
    const area = await viaCompare("비상주 사무실", said, "판교", { rows: tie });
    assert.ok(area.compare?.items?.[0]?.pick && area.compare.items[0].name.includes("판교"), `물은 곳 픽 — ${JSON.stringify(area.compare?.items)}`);
    assert.equal(area.prefill?.officePick, "coworkcity", JSON.stringify(area.prefill));
  });

  await rule("8) 값이 같고 픽이 없으면 · 픽 업체가 신청 표에 없으면 사무실 칸은 비움", async () => {
    const said = ["서울 성수동 근처 비상주 사무실 가격을 비교해 주세요"];
    const tie: Row[] = [
      { name: "코워크시티 서울 강남구청 직영점", price: "1년 240,000원", url: "https://www.coworkcity.co.kr/pricing" },
      { name: "작심스페이스 신설동 1호점", price: "1년 240,000원", url: "https://zaksimspace.co.kr/branch/1" },
    ];
    const out = await viaCompare("비상주 사무실", said, "서울 성수동", { rows: tie });
    assert.ok(out.compare && !out.compare.items?.some((item) => item.pick), `픽 없음 — ${JSON.stringify(out.compare?.items)}`);
    assert.equal(out.prefill?.officePick, undefined, JSON.stringify(out.prefill));
    const unknown: Row[] = [
      { name: "어느 비상주 센터", price: "1년 200,000원", url: "https://unknown-office.example.kr/p" },
      { name: "작심스페이스 신설동 1호점", price: "1년 250,000원", url: "https://zaksimspace.co.kr/branch/1" },
    ];
    const other = await viaCompare("비상주 사무실", said, "서울 성수동", { rows: unknown });
    assert.ok(other.compare?.items?.[0]?.pick, "표에 없는 업체가 픽");
    assert.equal(other.prefill?.officePick, undefined, JSON.stringify(other.prefill));
  });

  await rule("9) 맡기려는 서비스 이름(서비스 표 label · names)은 손님의 사업이 아니다 — 모든 서비스 × 모든 이름 · 두 길", async () => {
    const { businessIsCurrent } = await import("../lib/talk/business-line");
    const { PRICED_SERVICES: services } = await import("../lib/providers/services");
    let cells = 0;
    for (const service of services) for (const name of [service.label, ...(service.names ?? [])]) {
      if (/[{}]/.test(name)) continue;
      const said = [`${name} 알아보고 싶어요`];
      assert.ok(businessIsCurrent("수제 도시락 가게", said), `${service.id}: '${name}'을 사업으로 읽었다`);
      // 사업을 함께 말하면 그 사업만 본다
      assert.ok(!businessIsCurrent("수제 도시락 가게", [`꽃집을 하는데 ${name} 알아보고 싶어요`]), `${service.id}: '${name}' + 꽃집`);
      cells++;
    }
    assert.ok(cells >= 40, `칸 ${cells}`);
    // 20차 그대로 — 사업 이야기 없이 세무사 상담 신청: 저장된 업종(도구 · 비교 뒤 두 길)
    assert.equal((await viaTool("tax", ["춘천에서 세무사 상담을 신청하고 싶어요"], { want: "consult" }))?.industry, saved);
    assert.equal((await viaCompare("세무사 기장료", ["춘천 세무 기장료 비교해 주세요"], "춘천")).prefill?.industry, saved);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-apply-prefill-current: all rules passed");
}
void main();
