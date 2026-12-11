import assert from "node:assert/strict";

/*
 * 규칙 — 가격 비교 카드 둘레의 글은 손님이 바로 알아듣고, 카드 줄과 어긋나지 않고, 앞 말풍선을 되풀이하지 않는다.
 *   (가) 부가세를 더한 줄의 괄호 말은 한 곳(data/providers/trusted-pick.json guide.vatAdded)에서 — '올린 값'(손님이 모르는 말) 없이 '부가세 전 N원'. 줄 · 말풍선 어디에도 '올린 값 N원' 없음
 *   (나) '부가세가 따로인지' 묻는 주의 줄은 표에서 표시(data/providers/services.json vatCautions)한 줄만이고, 보이는 줄 가운데 부가세 기준을 모르는 줄이 하나라도 있을 때만 싣는다
 *        (모든 줄이 '부가세 포함' · '부가세 별도'를 스스로 말하면 빠진다 — 코드가 줄에서 정한다, 서비스마다 따로 고치지 않는다). 부가세를 말하는 주의 줄은 모두 표시돼 있어야 한다
 *   (다) 카드 뒤 찾은 수 문장은 카드 앞 첫 줄('가격을 공개한 곳에서 …를 찾아봤어요.')의 '가격이 공개된 곳'을 되풀이하지 않는다 — '5곳을 월 기장료 기준으로 모았어요.' · '2곳의 4가지를 …'.
 *        '… 한 곳만 찾았어요'는 그대로(적다는 새 말)
 * 2026-12-11 손님 대화 점검 25차: 줄 '건당 330,000원(부가세 포함 · 올린 값 300,000원)' · 13(모든 줄이 부가세 포함인데 주의 끝 '부가세가 따로인지 확인하세요.') ·
 *   대구 수성구 세무 기장료 '가격을 공개한 곳에서 … 찾아봤어요.' 다음 말풍선 '가격이 공개된 곳 5곳을 월 기장료 기준으로 모았어요.'
 * 칸(실제 AI · 네트워크 0): 모든 서비스 × (모든 줄 포함 · 모든 줄 별도 · 한 줄 모름) · 포함 + 별도가 섞인 카드 · 찾은 수 문장 꼴 넷
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const rank = await import("../lib/providers/rank");
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  type Row = import("../lib/providers/tools").PriceRow;
  type Tagged = { cautions: string[]; vatCautions?: string[] };
  const VAT_ASK = /부가세|VAT/;

  await rule("가) 부가세를 더한 줄 — '부가세 전 N원' 한 말 · '올린 값' 없음", () => {
    assert.doesNotMatch(rank.PICK_TEXT.guide.vatAdded, /올린 값/);
    assert.equal(rank.includedPrice("건당 300,000원(부가세 별도)"), "건당 330,000원(부가세 포함 · 부가세 전 300,000원)");
    assert.equal(rank.includedPrice("약 11만 2,500원(부가세 별도)"), "약 123,750원(부가세 포함 · 부가세 전 112,500원)");
    const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")!;
    const rows: Row[] = [
      { name: "갑 주식회사 설립", price: "수수료 240,900원(부가세 포함)", url: "https://a.example.kr/p", unit: "건당 대행 수수료" },
      { name: "을 주식회사 설립", price: "건당 300,000원(부가세 별도)", url: "https://b.example.kr/p", unit: "건당 대행 수수료" },
    ];
    const card = tools.priceCompareCard(corp, corp.label, "", rows, "c")!;
    const tail = tools.priceTail(corp, rows, [], "", { label: corp.label });
    assert.ok(card.compare.items.some((item) => item.sub === "건당 330,000원(부가세 포함 · 부가세 전 300,000원)"), card.compare.items.map((item) => item.sub).join(" | "));
    for (const text of [tail, ...card.compare.items.map((item) => item.sub)]) assert.doesNotMatch(text, /올린 값/, text);
  });

  await rule("나-1) 표 — 부가세를 말하는 주의 줄은 모두 vatCautions 에 표시 · 표시는 그 서비스 주의 줄 그대로", () => {
    for (const service of PRICED_SERVICES as unknown as Array<Tagged & { id: string; kinds?: Array<{ label: string; cautions?: string[] }> }>) {
      const tags = service.vatCautions ?? [];
      const all = [...service.cautions, ...(service.kinds ?? []).flatMap((kind) => kind.cautions ?? [])];
      for (const tag of tags) assert.ok(all.includes(tag), `${service.id}: 표시가 주의 줄에 없음 — ${tag}`);
      for (const line of all) if (VAT_ASK.test(line)) assert.ok(tags.includes(line), `${service.id}: 부가세 주의 줄에 표시 없음 — ${line}`);
      // 한 줄에 부가세 말과 다른 말이 함께면 따로 뺄 수 없다 — 부가세 줄은 부가세만
      for (const tag of tags) assert.doesNotMatch(tag.replace(/부가세가?|포함된|값인지|따로인지는?|확인하세요|곳마다|달라요|[ .]/g, ""), /[가-힣]{2,}/, `${service.id}: 부가세 주의 줄에 다른 말 — ${tag}`);
    }
  });

  await rule("나-2) 모든 서비스 × 줄 — 모든 줄이 부가세 기준을 말하면 부가세 주의 없음, 모르는 줄이 하나라도 있으면 있음", () => {
    let cells = 0;
    for (const service of PRICED_SERVICES as unknown as Array<typeof PRICED_SERVICES[number] & Tagged>) {
      const tags = service.vatCautions ?? [];
      if (!tags.length) continue;
      const r = (name: string, price: string, host: string): Row => ({ name, price, url: `https://${host}/p`, unit: service.unit });
      const sets: Array<[string, Row[], boolean]> = [
        ["모두 포함", [r("가", "50,000원(부가세 포함)", "a.example.kr"), r("나", "60,000원(VAT 포함)", "b.example.kr"), r("다", "70,000원(부가세 포함)", "c.example.kr")], false],
        ["모두 별도", [r("가", "50,000원(부가세 별도)", "a.example.kr"), r("나", "60,000원(부가세 별도)", "b.example.kr")], false],
        ["한 줄 모름", [r("가", "50,000원(부가세 포함)", "a.example.kr"), r("나", "60,000원", "b.example.kr")], true],
      ];
      for (const [label, rows, shown] of sets) {
        const tail = tools.priceTail(service, rows, [], "", { label: service.label });
        for (const tag of tags) assert.equal(tail.includes(tag), shown, `${service.id} · ${label}: '${tag}' — ${tail}`);
        // 부가세가 아닌 주의 줄은 그대로
        for (const line of service.cautions.filter((line) => !tags.includes(line))) assert.ok(tail.includes(line), `${service.id} · ${label}: 다른 주의 줄 빠짐 — ${line}`);
        cells++;
      }
    }
    assert.ok(cells >= 9, `칸 ${cells}`);
  });

  await rule("나-3) 13 — 법인 설립 줄이 모두 '부가세 포함'이면 주의 끝에 '부가세가 따로인지 확인하세요.' 없음", () => {
    const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")!;
    const rows: Row[] = [
      { name: "헬프미 주식회사 설립", price: "수수료 240,900원(부가세 포함, 공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/a", unit: "건당 대행 수수료" },
      { name: "갑 법무사 주식회사 설립", price: "건당 330,000원(부가세 포함)", url: "https://a.example.kr/p", unit: "건당 대행 수수료" },
      { name: "을 법무사 주식회사 설립", price: "건당 440,000원(부가세 포함)", url: "https://b.example.kr/p", unit: "건당 대행 수수료" },
    ];
    const tail = tools.priceTail(corp, rows, [], "", { label: corp.label });
    assert.doesNotMatch(tail, /부가세가 따로인지/, tail);
    assert.match(tail, /주의할 점: 등록면허세 같은 공과금은 대행 수수료와 따로예요\./, tail);
  });

  await rule("다) 찾은 수 문장 — '가격이 공개된 곳'을 되풀이하지 않음(곳 · 곳의 가지), '한 곳만 찾았어요'는 그대로", () => {
    const { PRICE_SAY } = tools;
    assert.equal(PRICE_SAY.enough(5, "월 기장료"), ""); // 29차: 카드 설명 줄이 이미 '월 기장료 · 5곳'(scripts/rule-count-not-in-subtitle.test.ts)
    assert.equal(PRICE_SAY.enough(4, "월 이용료", 2), "");
    assert.equal(PRICE_SAY.few(1), "가격이 공개된 곳은 한 곳만 찾았어요.");
    const tax = PRICED_SERVICES.find((service) => service.id === "tax")!;
    const rows: Row[] = Array.from({ length: 5 }, (_, k) => ({ name: `세무 ${k}`, price: `월 ${(8 + k) * 11},000원`, url: `https://${k}.example.kr/p`, unit: "월 기장료" }));
    const tail = tools.priceTail(tax, rows, [], "", { label: "세무 기장료", region: "대구 수성구" });
    const [intro, count] = tail.split("\n\n");
    assert.equal(intro, "가격을 공개한 곳에서 대구 수성구 세무 기장료를 찾아봤어요.");
    assert.doesNotMatch(count!, /5곳을 월 기장료 기준으로 모았어요/, tail); // 29차: 찾은 수 · 기준은 카드 설명 줄에만
    assert.doesNotMatch(count!, /가격이 공개된 곳|가격을 공개한 곳/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-tail-plain: all rules passed");
}
void main();
