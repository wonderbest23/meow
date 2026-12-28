import assert from "node:assert/strict";

/*
 * 규칙: 종류가 섞인 가격 카드 뒤 길잡이에서 '다른 종류 줄은 왜 그대로 비교할 수 없는지'는 짧은 한 문장 — 다른 종류 이름을 늘어놓지 않는다(카드가 이미 종류 이름 줄로 보여 준다).
 * 2026-12-11 손님 대화 점검 26차 C(법인 설립): "주식회사 설립 값을 올린 곳은 맨 위 줄의 헬프미 한 곳(…)이에요. 함께 보이는 등기만 맡기는 값, 유한회사 설립 값과 주소까지 묶은 값은
 *   맡기는 일이 달라 그대로 비교하기는 어려워요." — 둘째 문장이 다른 종류를 모두 늘어놓아 읽기 어려웠다. 글은 표 한 곳(data/providers/trusted-pick.json guide.singleOthers).
 * 알약(믿을 수 있는 픽)은 달지 않는다 — 견줄 종류 줄이 하나뿐인 카드(single)는 값 · 후기로 고른 줄이 아니고(표 about: 이유는 값 · 후기 수라는 사실만),
 *   손님이 종류를 말하지 않으면 견줄 종류는 표의 기본 종류라 '물으신 …'이라 할 수 없다. 알약은 픽 문장과 함께만(scripts/rule-pick-always-guides.test.ts).
 * 칸(실제 AI 0): 종류 · 상품이 둘 이상인 모든 서비스 × 견줄 종류(물은 종류 하나씩 · 묻지 않음) × (견줄 줄 하나 · 둘)
 *   1) 둘째 문장은 표의 짧은 문장 그대로 · 다른 종류의 '… 값' 말 · 이름을 늘어놓지 않는다 · 쉼표 없음
 *   2) 견줄 줄 하나(single) — 맨 위 줄 문장 + 짧은 문장, 알약 없음 / 견줄 줄 둘(pick) — 픽 문장 + 같은 짧은 문장, 알약은 픽 문장이 말한 그 줄
 *   3) 26차 실제 줄(헬프미 · 코워크시티)의 글
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const SHORT = "종류가 다른 줄은 맡기는 일이 달라서 값을 바로 비교하기는 어려워요.";
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES, rowKinds } = await import("../lib/providers/services");
  const { PICK_TEXT } = await import("../lib/providers/rank");

  await rule("0) 표 — 다른 종류 줄 문장은 짧은 한 문장(다른 종류 자리표시 없음)", () => {
    assert.equal(PICK_TEXT.guide.singleOthers, SHORT);
    assert.doesNotMatch(PICK_TEXT.guide.singleOthers, /\{/);
  });

  await rule("1 · 2) 종류가 섞인 모든 서비스 × 견줄 종류 × 견줄 줄 하나 · 둘 — 짧은 문장 하나, 다른 종류 이름 없음 · 알약은 픽 문장의 줄", () => {
    let cells = 0;
    for (const service of PRICED_SERVICES.filter((row) => rowKinds(row).length > 1)) {
      const kinds = rowKinds(service);
      for (const target of kinds) for (const asked of [true, false]) for (const same of [1, 2]) {
        if (!asked && !target.default) continue;
        const at = (host: string) => `https://${host}.example.kr/p`;
        const rows = [
          ...Array.from({ length: same }, (_, k) => ({ name: `가${k} 업체 ${target.names[0]}`, price: `건당 ${(200 + k * 30) * 1000}원(부가세 포함)`, url: at(`t${k}`) })),
          ...kinds.filter((kind) => kind !== target).map((kind, k) => ({ name: `나${k} 업체 ${kind.names[0]}`, price: `건당 ${(150 + k * 10) * 1000}원(부가세 포함)`, url: at(`o${k}`) })),
        ];
        const label = `${service.id}/${target.label}/${asked ? "물음" : "기본"}/${same}`;
        const askedKinds = asked ? [target.label] : [];
        // 종류(kinds)를 물으면 그 종류 줄만 카드에 든다 — 섞인 카드는 상품(products) 또는 묻지 않은 차례
        if (asked && (service.kinds ?? []).some((kind) => kind.label === target.label)) continue;
        const card = tools.priceCompareCard(service, service.label, "", rows, "c", undefined, undefined, "", askedKinds)!;
        const tail = tools.priceTail(service, rows, [], "", { label: service.label, kinds: askedKinds });
        const others = kinds.filter((kind) => kind !== target);
        if (!card.compare.items.some((item) => item.kind && item.kind !== target.label)) continue;
        cells++;
        const guide = sentences(tail).filter((sentence) => sentence === SHORT || /맡기는 일이 달라|비교하기는 어려워요/.test(sentence));
        assert.deepEqual(guide, [SHORT], `${label}: ${tail}`);
        for (const kind of others) {
          assert.ok(!tail.includes(kind.value ?? `${kind.label} 값`), `${label}: 다른 종류를 늘어놓았다 — ${tail}`);
        }
        const badge = card.compare.items.filter((item) => item.pick);
        if (same === 1) assert.equal(badge.length, 0, `${label}: 견줄 줄 하나 — 알약 없음`);
        else {
          assert.equal(badge.length, 1, `${label}: 견줄 줄 둘 — 알약 하나`);
          assert.ok(tail.includes(badge[0]!.name), `${label}: 알약 줄과 말풍선이 같은 줄 — ${tail}`);
        }
      }
    }
    assert.ok(cells >= 8, `칸 ${cells}`);
  });

  await rule("3) 26차 실제 줄 — 맨 위 줄 문장 + 짧은 문장", () => {
    const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")!;
    const rows = [
      { name: "헬프미 주식회사 법인설립 (일반 업종)", price: "수수료 240,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/a", unit: "대행 수수료" },
      { name: "코워크시티 법인설립지원센터 법인등기 단독", price: "건당 300,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
      { name: "헬프미 유한회사 법인설립", price: "수수료 383,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/b", unit: "대행 수수료" },
      { name: "코워크시티 법인설립지원센터 설립 + 주소", price: "건당 600,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
    ];
    const tail = tools.priceTail(corp, rows, [], "", { label: corp.label });
    assert.ok(tail.includes(`주식회사 설립 값을 공개한 곳은 맨 위 줄의 헬프미 한 곳(수수료 240,900원, 부가세 포함, 공과금 155,000원 별도)이에요. ${SHORT}`), tail);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-mixed-kind-plain: all rules passed");
}
void main();
