import assert from "node:assert/strict";

/*
 * 규칙: 가격 비교 카드 아래 말풍선은 카드 설명 줄(PRICE_SAY.line — '월 기장료 · 5곳 · 저렴한 순 …')이 이미 보이는 수 · 기준(곳 수 · 가지 수 · 단위)을 되풀이하지 않는다.
 *   설명 줄에 없는 것만 말한다 — 종류가 섞인 줄의 셈('4가지(카드 단말기 둘, 키오스크 둘)를 모았어요.') · 가까운 곳 문장('판교 한 곳과 가까운 성남 분당 세 곳을 모았어요.' — 홀로 선다).
 * 2026-12-11 손님 대화 점검 28 · 29차 블라인드 읽기: 카드 설명 줄 '월 기장료 · 5곳 · 저렴한 순 …' 바로 뒤 말풍선 '5곳을 월 기장료 기준으로 모았어요.' ·
 *   '2곳의 4가지를 대행 수수료 기준으로 모았어요.'
 * 칸(실제 AI · 네트워크 0): 28 · 29차 문장 그대로 / 모든 서비스 × 줄 수 3~6 × (서로 다른 곳 · 두 곳에 나뉜 줄 · 한 사이트 안내 시세) — 카드 설명 줄과 말풍선을 함께 만들어 견준다 /
 *   가까운 곳 문장은 홀로 선다
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const sentencesOf = (text: string) => text.split(/\n\n|(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean);

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  type Row = import("../lib/providers/tools").PriceRow;

  await rule("1) 28 · 29차 문장 그대로 — '5곳을 월 기장료 기준으로 모았어요.' · '2곳의 4가지를 대행 수수료 기준으로 모았어요.' 없음", () => {
    const tax = PRICED_SERVICES.find((service) => service.id === "tax")!;
    const rows: Row[] = Array.from({ length: 5 }, (_, k) => ({ name: `세무 ${k}`, price: `월 ${(8 + k) * 11},000원`, url: `https://${k}.example.kr/p`, unit: "월 기장료" }));
    const tail = tools.priceTail(tax, rows, [], "", { label: "세무 기장료", region: "대구 수성구" });
    const card = tools.priceCompareCard(tax, "세무 기장료", "대구 수성구", rows, "c")!;
    assert.match(card.compare.line, /5곳/, card.compare.line);
    assert.doesNotMatch(tail, /5곳을 월 기장료 기준으로 모았어요/, tail);
    assert.equal(tools.PRICE_SAY.enough(4, "대행 수수료", 2), "");
    assert.equal(tools.PRICE_SAY.enough(5, "월 기장료"), "");
  });

  await rule("2) 모든 서비스 × 줄 수 × 곳 나눔 — 카드 아래 어느 문장도 설명 줄의 단위와 수를 함께 말하지 않는다", () => {
    let cells = 0;
    for (const service of PRICED_SERVICES) {
      const kinds = (service.kinds ?? []).map((kind) => kind.label);
      for (let count = 3; count <= 6; count++) for (const shape of ["places", "two", "guide"] as const) {
        const rows: Row[] = Array.from({ length: count }, (_, i) => ({
          name: `줄 ${i}`, price: `${(i + 3) * 10_000}원`,
          url: shape === "guide" ? "https://guide.example.kr/p" : shape === "two" ? `https://h${i % 2}.example.kr/p${i}` : `https://p${i}.example.kr/p`,
          ...(shape === "guide" ? { count: "guide" as const } : {}),
          ...(kinds.length ? { kind: kinds[0] } : {}),
        }));
        const card = tools.priceCompareCard(service, service.label, "", rows, "c", service.unit, undefined, "", kinds.slice(0, 1));
        if (!card) continue;
        const line = card.compare.line;
        const counts = line.match(/(?:한 곳|\d+곳|\d+가지)/g) ?? [];
        const tail = tools.priceTail(service, rows, rows.map((row) => row.url), "", { kinds: kinds.slice(0, 1), said: `${service.label} 가격 알려 주세요`, label: service.label, region: "" });
        const [, ...after] = sentencesOf(tail);
        for (const sentence of after) {
          const restates = sentence.includes(service.unit) && counts.some((word) => sentence.includes(word));
          assert.ok(!restates, `${service.id} · ${count} · ${shape}: 설명 줄 '${line}' 뒤 '${sentence}'`);
          assert.doesNotMatch(sentence, /기준으로 모았어요/, `${service.id} · ${count} · ${shape}: ${sentence}`);
        }
        cells++;
      }
    }
    assert.ok(cells >= 60, `칸 ${cells}`);
  });

  await rule("3) 설명 줄에 없는 것은 남는다 — 종류가 섞인 줄의 셈 · 가까운 곳 문장(홀로 서는 문장)", () => {
    assert.equal(tools.PRICE_SAY.enough(4, "기기 값", 1, true, "카드 단말기 둘, 키오스크 둘"), "4가지(카드 단말기 둘, 키오스크 둘)를 모았어요.");
    assert.equal(tools.nearLine("판교", ["코워크시티 판교 직영점", "코워크시티 성남 분당 3호점", "코워크시티 성남 분당 2호점", "코워크시티 성남 분당 1호점"]), "판교 한 곳과 가까운 성남 분당 세 곳을 모았어요.");
    assert.equal(tools.nearLine("판교", ["코워크시티 성남 분당 2호점", "코워크시티 성남 분당 1호점"]), "판교 이름이 붙은 곳은 없고, 가까운 성남 분당 두 곳을 모았어요.");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-count-not-in-subtitle: all rules passed");
}
void main();
