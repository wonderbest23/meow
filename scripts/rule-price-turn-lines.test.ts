import assert from "node:assert/strict";

/*
 * 규칙: 가격 비교 차례의 고정 글은 서로 어긋나지 않고, 생각 덩어리 줄은 실제로 하는 일만 말한다.
 * 2026-12-09 손님 대화 점검 4차:
 *   7 · 8 · 10 · 11  첫 줄 '보기만 하고, 상담 신청이나 문의는 보내지 않을게요' → 같은 차례 끝에 '신청서를 준비했어요. … 신청해 주세요' + 신청 카드
 *   12               '마음에 드는 곳이 정해지면 계약 신청서를 띄워 드릴게요' → 고르기도 전에 신청 카드
 *   18               첫 줄 없이 '찾아본 곳에서는 …'로 시작
 *   13~16 · 18 · 19  생각 줄 '가격 비교표 만드는 중' — 표는 나오지 않았다
 * 칸(실제 AI 0):
 *   1) 첫 줄은 코드가 쓴다 — 카드가 있든 없든 차례 글의 첫 줄이 찾은 일을 말하고(무엇을 하지 않겠다는 약속 없음), 찾기 도구 설명은 '앞에 아무것도 쓰지 말라'고 한다
 *   2) 신청 카드가 붙는 차례의 글 — '보내지 않을게요' · '정해지면 띄워' 같은 약속이 없고, 신청 카드 한 줄은 '원하시면 이어서' + '직접 보내기 전에는 아무 데도 가지 않는다'
 *   3) 생각 줄 — 표 · 카드를 못 낼 수도 있는 도구(가격 찾기 · 정리)의 줄은 표 · 카드를 약속하지 않는다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 비교 차례 고정 글에 있으면 안 되는 약속 — 같은 차례에 신청 카드가 뜰 수 있다 */
const BROKEN_PROMISE = /보내지 않을게요|신청(?:이나|은|도)?\s*(?:문의는?\s*)?(?:하지|보내지)\s*않|정해지면[^.]*띄워|고르시면[^.]*띄워/;

async function main() {
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const copy = await import("../lib/apply/copy") as typeof import("../lib/apply/copy") & Record<string, unknown>;
  const { THINKING_TOOL_WORDS } = await import("../lib/talk/thinking");
  const { searchPool } = await import("../lib/providers/pool");
  const PRICE_SAY = tools.PRICE_SAY as Record<string, unknown>;

  const run = async (opts: { apply: boolean; service: string; region: string; said: string; rows: number }) => {
    const events: Array<{ type: string; card?: { kind: string } }> = [], tail: string[] = [];
    const seedRows = Array.from({ length: opts.rows }, (_, i) => ({ name: `업체 ${i + 1}`, price: `월 ${(i + 7) * 10_000}원`, unit: "월 기장료", region: "", url: `https://p${i}.example.kr/price`, place: null }));
    const seed = async () => ({ rows: seedRows, scope: opts.rows ? "unit" : "none", label: opts.region, hosts: ["p0.example.kr"], read: ["https://p0.example.kr/list"], skipped: [] });
    const pool = searchPool();
    const [find, show] = tools.pricedProviderTools({ apply: opts.apply, seed: seed as never });
    const ctx = { ownerHash: "o", planId: null, said: [opts.said], now: () => new Date("2026-12-09T08:00:00Z"), emit: (event: never) => events.push(event), searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    if (opts.rows) await find.run!(ctx, { service: opts.service, region: opts.region }, "call-1");
    else await show.run!(ctx, { service: opts.service, region: opts.region, rows: [] }, "call-2");
    return { text: tail.join("\n\n"), kinds: events.flatMap((event) => (event.type === "card" && event.card ? [event.card.kind] : [])) };
  };

  await rule("1) 첫 줄은 코드가 — 카드가 있든 없든 찾은 일을 말하고 약속이 없다 · 도구 설명은 '앞에 쓰지 말 것'", async () => {
    const intro = PRICE_SAY.intro as ((region: string, label: string) => string) | undefined;
    assert.equal(typeof intro, "function", "PRICE_SAY.intro");
    for (const item of [
      { service: "세무사 기장료", region: "대구 수성구", said: "대구 수성구에서 음식점을 하는데 근처 세무사 사무소 기장 비용을 비교해 주세요", rows: 5, apply: true },
      { service: "비상주 사무실", region: "부산 서면", said: "부산 서면에서 1인 소호오피스를 구하고 있어요", rows: 1, apply: true },
      { service: "통신판매업 신고 대행", region: "", said: "통신판매업 신고를 대신 해 주는 곳과 비용을 알려 주세요", rows: 0, apply: true },
      { service: "로고 제작", region: "", said: "가게 홍보용 로고를 만들어 주는 곳이 얼마인지 비교해 주세요", rows: 0, apply: false },
    ]) {
      const out = await run(item);
      const first = out.text.split("\n\n")[0] ?? "";
      // 2026-12-09 점검 5차 B: 못 찾은 차례는 '찾아봤어요' 다음 줄에 '찾지 못했어요'가 따로 오지 않게 한 문장('찾아봤지만, … 찾지 못했어요.')
      // 2026-12-10 점검 7차: 끝말 '없었어요' · 찾아본 곳은 표의 이름으로 한 문장 · 목적어는 하나('가격을 공개한 곳에서 X를' — scripts/rule-price-intro-order.test.ts)
      assert.match(first, item.rows ? /찾아봤어요\.$/ : /찾아봤지만, 가격을 공개한 곳은 없었어요\.( 찾아본 곳은 [^.]+\.)?$/, `첫 줄(${item.service}): ${first}`);
      assert.doesNotMatch(first, BROKEN_PROMISE, first);
      assert.match(first, item.rows ? /^가격을 공개한 곳에서 .+[을를] 찾아봤/ : /^[^,]+[을를] 찾아봤지만, 가격을 공개한 곳은 없었어요/, `조사: ${first}`); // 28차 B: 못 찾은 첫 줄은 '가격을 공개한 곳'을 두 번 말하지 않는다
      assert.doesNotMatch(first, /[을를] 가격을/, `목적어 하나: ${first}`);
    }
    const find = tools.pricedProviderTools({ apply: true }).find((tool) => tool.name === tools.FIND_PRICED)!;
    assert.match(find.description, /write nothing before it/i, "찾기 도구 설명 — 앞에 아무것도 쓰지 않는다");
  });

  await rule("2) 신청 카드가 붙는 차례 — 어긋난 약속 없음 · 신청 카드 한 줄은 '직접 보내기 전에는 가지 않음' 한 문장(밀어붙이지 않음)", async () => {
    const after = copy.APPLY_AFTER_COMPARE as Record<string, string> | undefined;
    assert.ok(after && after.tax && after.office, "APPLY_AFTER_COMPARE");
    for (const [service, region, said] of [["세무사 기장료", "광주 서구", "광주 서구에서 온라인 쇼핑몰을 해요. 세무사 기장료가 가격이 공개된 곳으로 얼마인지 찾아 주세요"], ["비상주 사무실", "판교", "판교에서 사업자등록용 주소만 빌리고 싶어요. 마음에 드는 곳이 있으면 계약 신청까지 하고 싶어요"]] as const) {
      const out = await run({ apply: true, service, region, said, rows: 4 });
      assert.deepEqual(out.kinds, ["compare", "apply"], service);
      assert.doesNotMatch(out.text, BROKEN_PROMISE, out.text);
      const kind = service.startsWith("세무사") ? "tax" : "office";
      assert.ok(out.text.includes(after![kind]), `신청 카드 한 줄: ${out.text}`);
      assert.doesNotMatch(out.text, /준비했어요\. 카드에서 내용을 확인하고 신청해 주세요/, "비교만 부탁했을 수 있는데 '신청해 주세요'");
    }
    for (const line of Object.values(after!)) {
      // 2026-12-11 사장님 '쓸데없는 문구는 없어졌으면'으로 일부러 바꿈 — 예전에는 '원하시면 · 있으면 · 싶으시면 … 신청서로 이어서 신청하실 수 있어요'를 요구했다.
      // 그 말은 바로 아래 신청 카드 제목 · 단추를 되풀이해서 뺐고, 남는 줄은 안전 약속 한 문장. 밀어붙이는 말(신청해 주세요)이 없는 것은 그대로 본다
      assert.doesNotMatch(line, /주세요|신청서|아래/, `밀어붙이거나 카드를 되풀이하지 않는다: ${line}`);
      assert.match(line, /직접 보내기 전에는 아무 데도 가지 않아요/, line);
      assert.doesNotMatch(line, copy.APPLY_BANNED_WORDS, line);
    }
  });

  await rule("3) 생각 줄 — 가격 찾기 · 정리 줄은 표 · 카드를 약속하지 않는다", () => {
    for (const name of [tools.FIND_PRICED, tools.SHOW_PRICE_COMPARE]) {
      const word = THINKING_TOOL_WORDS[name];
      assert.ok(word, `${name} 줄`);
      assert.doesNotMatch(word, /표|카드|만드는/, `${name}: ${word}`);
    }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-turn-lines: all rules passed");
}
void main();
