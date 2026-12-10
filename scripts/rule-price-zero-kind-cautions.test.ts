import assert from "node:assert/strict";

/*
 * 규칙 — 아무 곳도 못 찾은 가격 차례(모든 서비스 × 종류):
 *   (i)  주의 줄은 손님이 물은 종류의 것만 — 서비스 표의 주의(cautions)는 모든 종류에 맞는 줄, 한 종류에만 맞는 줄은 그 종류의 cautions(data/providers/services.json kinds[].cautions).
 *        다른 종류의 주의 줄은 싣지 않는다(종류를 말하지 않았으면 모든 종류의 줄)
 *   (ii) 끝줄은 손님이 지금 할 수 있는 일 하나 이상 — 견적 · 문의 글을 써 드림 · 정리 · 골라 드림 · 그려 드림 · 신청서. 옆 종류 제안('비상주 값은 공개돼 있는데, 보여 드릴까요?')만으로 끝나면
 *        그 종류 표의 ask(문의 글을 써 드리는 줄 + 넣을 것)를 덧붙인다. 값 · 업체 이름은 지어내지 않는다
 *   말풍선은 셋 이하.
 * 2026-12-11 손님 대화 점검 22차 11(iOS 앱): "부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요" →
 *   "…가격을 올려 둔 곳은 없었어요." / "주의할 점: 사업자등록 주소로 쓸 수 있는지 계약 전에 꼭 물어보세요." / "비상주(주소만 쓰는) 사무실 값은 공개돼 있는데, 보여 드릴까요?"
 *   — 손님이 말하지 않은 쓰임(주소만 빌리기 · 비상주)의 주의 줄이고, 손님에게 남은 것은 다른 종류를 보여 줄지 묻는 말뿐이었다(눈가림 판정).
 * 칸(실제 AI · 네트워크 0): 1) 표 — 한 종류에만 맞는 주의는 그 종류 줄에  2) 모든 서비스 × (종류 없음 · 종류마다 · 모든 종류) × 신청 카드 · 그림 도구 켜짐/꺼짐
 *   3) 22차 11 그대로의 말  4) 찾은 차례(줄 있음)도 같은 주의 줄 고르기
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 손님이 지금 할 수 있는 일을 주는 문장 — 이 앱이 해 드리는 일(써 · 정리해 · 골라 · 그려 드릴게요) 또는 신청서 */
const ACTIONABLE = /(?:써|정리해|골라|그려) 드릴게요|신청서로 (?:바로 |이어서 )?신청하실 수 있어요/;
const DESK_SAID = "부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요";
const ADDRESS_CAUTION = "사업자등록 주소로 쓸 수 있는지 계약 전에 꼭 물어보세요.";

async function main() {
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const { PRICED_SERVICES, askedKinds } = await import("../lib/providers/services");
  const { searchPool } = await import("../lib/providers/pool");
  type Kind = { label: string; names: string[]; cautions?: string[]; zero?: { say: string; needs?: string; else?: string; ask?: string } };
  const zeroNext = tools.zeroNextLine as (row: unknown, have: { apply?: boolean; image?: boolean }, kinds?: readonly string[]) => string;
  const zeroTurn = async (service: string, said: string, apply: boolean, region?: string) => {
    const tail: string[] = [];
    const [, show] = tools.pricedProviderTools({ apply });
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-11T08:00:00Z"), emit: () => undefined, searched: searchPool(), turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    await show.run!(ctx, { service, rows: [], ...(region ? { region } : {}) }, "call-z");
    return tail.join("\n\n");
  };
  const office = PRICED_SERVICES.find((row) => row.id === "office")!;
  const officeKinds = (office.kinds ?? []) as Kind[];
  const desk = officeKinds.find((kind) => kind.label.includes("소호"))!;
  const virtual = officeKinds.find((kind) => kind.label.includes("비상주"))!;

  await rule("1) 표 — 한 종류에만 맞는 주의(사업자등록 주소)는 비상주 종류 줄에 · 서비스 주의에는 없음", () => {
    assert.ok(virtual.cautions?.includes(ADDRESS_CAUTION), `비상주 종류의 주의: ${JSON.stringify(virtual.cautions)}`);
    assert.ok(!office.cautions.includes(ADDRESS_CAUTION), "서비스 주의(모든 종류)에는 없다");
    for (const row of PRICED_SERVICES) for (const kind of (row.kinds ?? []) as Kind[]) for (const line of kind.cautions ?? []) {
      assert.ok(/[가-힣]/.test(line) && /[.요]$/.test(line.trim()), `${row.id}/${kind.label} 주의 줄: ${line}`);
      assert.ok(!row.cautions.includes(line), `${row.id}/${kind.label}: 서비스 주의와 겹침 — ${line}`);
    }
  });

  await rule("2) 모든 서비스 × 종류 — 다른 종류 주의 없음 · 할 수 있는 일 한 문장 이상 · 말풍선 셋 이하", async () => {
    let cells = 0;
    for (const row of PRICED_SERVICES) {
      const kinds = (row.kinds ?? []) as Kind[];
      const asks: Array<Kind[]> = [[], ...kinds.map((kind) => [kind]), ...(kinds.length >= 2 ? [kinds] : [])];
      const service = row.id === "other" ? "꽃 배달 대행" : row.names[0] ?? row.label;
      for (const asked of asks) {
        const labels = asked.map((kind) => kind.label);
        const where = `${row.id}/${labels.join("+") || "-"}`;
        // 끝줄(신청 카드 · 그림 도구 켜짐/꺼짐 모두)
        for (const have of [{}, { apply: true }, { image: true }, { apply: true, image: true }]) {
          const next = zeroNext(row, have, labels);
          assert.ok(ACTIONABLE.test(next), `${where} ${JSON.stringify(have)}: 지금 할 수 있는 일이 없다 — ${next}`);
          cells++;
        }
        // 실제 못 찾은 차례의 글(신청하겠다는 말 없음 → 신청 카드 없음)
        const words = asked.length === 1 ? asked[0]!.names[0]! : asked.length ? asked.map((kind) => kind.names[0]).join(" · ") : service;
        const said = `부산 서면에서 ${words} 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요`;
        // 손님 말이 실제로 고른 종류(서비스 말에 종류 이름이 들 수 있다 — '비상주') — 그 밖의 종류에만 맞는 주의는 없어야 한다(종류를 고르지 않았으면 모든 종류의 주의가 맞다)
        const picked = askedKinds(row, [words, said]);
        const strangers = picked.length ? kinds.filter((kind) => !picked.includes(kind.label)).flatMap((kind) => kind.cautions ?? []) : [];
        for (const apply of [true, false]) {
          const text = await zeroTurn(words, said, apply);
          const bubbles = text.split("\n\n");
          assert.ok(bubbles.length <= 3, `${where}: 말풍선 ${bubbles.length}개 — ${text}`);
          for (const line of strangers) assert.ok(!text.includes(line), `${where}: 다른 종류의 주의 — ${line}`);
          assert.ok(ACTIONABLE.test(bubbles.at(-1)!), `${where}: 끝줄에 할 수 있는 일 — ${bubbles.at(-1)}`);
          assert.doesNotMatch(text, /\d[\d,]*\s?원/, `${where}: 값을 지어내지 않는다 — ${text}`);
          cells++;
        }
      }
    }
    assert.ok(cells >= 60, `칸 ${cells}개`);
  });

  await rule("3) 22차 11 그대로 — 사업자등록 주소 주의 없음 · 비상주 제안 + 소호 · 공유오피스 문의 글(월 이용료 · 보증금 · 관리비 · 계약 기간 · 사업자등록 주소)", async () => {
    const text = await zeroTurn("1인 소호오피스", DESK_SAID, true, "부산 서면");
    assert.ok(!text.includes(ADDRESS_CAUTION) && !text.includes("주의할 점"), text);
    const bubbles = text.split("\n\n");
    assert.equal(bubbles.length, 2, text);
    assert.equal(bubbles[0], tools.PRICE_SAY.noneIntro("부산 서면", desk.label, ""));
    assert.ok(desk.zero?.ask, "1인 소호 종류의 ask");
    assert.equal(bubbles[1], `${desk.zero!.else} ${desk.zero!.ask}`);
    for (const item of ["월 이용료", "보증금", "관리비", "계약 기간", "사업자등록 주소"]) assert.ok(desk.zero!.ask!.includes(item), `넣을 것: ${item}`);
    assert.match(desk.zero!.ask!, /^원하시면 [^.]+ 문의 글을 써 드릴게요\. [^.]+ 넣으면 돼요\.$/, "15번 같은 꼴(써 드릴게요 + 넣을 것)");
    // 비상주를 물었으면 그 주의는 그대로
    const asked = await zeroTurn("비상주 사무실", "판교에서 비상주 사무실 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요", false, "판교");
    assert.ok(asked.includes(ADDRESS_CAUTION), asked);
  });

  await rule("4) 찾은 차례 — 같은 주의 줄 고르기(소호 줄만 보이면 비상주 주의 없음 · 종류를 말하지 않으면 모든 종류)", () => {
    const rows = [{ name: "서면 공유오피스", price: "월 300,000원", url: "https://example.com/a" }, { name: "전포 소호", price: "월 350,000원", url: "https://example.com/b" }];
    const deskText = tools.priceTail(office, rows, [], "", { kinds: [desk.label], label: desk.label, region: "부산 서면" });
    assert.ok(!deskText.includes(ADDRESS_CAUTION), deskText);
    const anyText = tools.priceTail(office, rows, [], "", { label: office.label, region: "부산 서면" });
    assert.ok(anyText.includes(ADDRESS_CAUTION), anyText);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-zero-kind-cautions: all rules passed");
}
void main();
