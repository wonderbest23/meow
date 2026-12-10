import assert from "node:assert/strict";

/*
 * 규칙: 아무 곳도 못 찾은 가격 차례 — (1) 가격 주의 줄이 없다(보인 값이 없으니) (2) 문장에 사이트 주소가 날것으로 없다 — 찾아본 곳은 표의 이름(sources.name)으로 말하거나 뺀다
 *      서비스 자체의 주의(구청 신고 · 사업자등록 주소 · 원본 파일)는 남는다
 *   (3) 다음 길은 물은 것에 맞는다 — 물은 종류에 가격 페이지가 없으면 그 종류의 zero 한 문장(표 kinds[].zero)이 끝줄. 주의 줄은 지역 이름을 쓰지 않는다(손님 지역과 어긋나지 않게).
 * 2026-12-10 손님 대화 점검 7차 11 "부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 …": "…찾지 못했어요. 찾아본 곳: coworkcity.co.kr" →
 *   부가세 · 계약 기간 주의 말풍선(보인 값이 없는데) → 사무실 계약 신청서. 13: 인천 연수구를 물었는데 주의 줄이 '서울 같은 과밀억제권역'.
 * 칸(실제 AI · 네트워크 0): 1) 표의 모든 서비스 × (종류 없음 + 종류마다) × 신청 카드 켜짐/꺼짐 × 검색에 등록 페이지 · 아무 사이트가 섞임
 *   2) 표 — 가격 페이지가 없는 종류에는 제 zero 한 문장 · 주의 줄에 시도 이름 없음  3) 7차 11 그대로의 말
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 돈 이야기 — 이 시험이 따로 적는다(코드의 PRICE_CAUTION 과 같은 뜻이 맞는지 이 시험이 잰다) */
const MONEY = /값|가격|금액|수수료|부가세|관납료|공과금|금리|비용|원\b/;
const HOST = /(?<![\w@])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|kr|net|org|io|cc|co)(?![\w])/i;
const SIDO = /서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주/;

async function main() {
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const { PRICED_SERVICES, askedKinds, cautionsFor } = await import("../lib/providers/services");
  const { searchPool } = await import("../lib/providers/pool");
  type Kind = { label: string; names: string[]; zero?: { say: string; needs?: string; else?: string } };
  const zeroTurn = async (service: string, said: string, apply: boolean, searched: string[], region?: string) => {
    const tail: string[] = [];
    const pool = searchPool();
    for (const url of searched) pool.add({ url, title: "t", snippet: "s" });
    const [, show] = tools.pricedProviderTools({ apply });
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-10T08:00:00Z"), emit: () => undefined, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    await show.run!(ctx, { service, rows: [], ...(region ? { region } : {}) }, "call-z");
    return tail.join("\n\n");
  };

  await rule("1) 모든 서비스 × 종류 — 가격 주의 줄 없음 · 주소 날것 없음 · 끝줄은 물은 종류의 다음 길", async () => {
    for (const row of PRICED_SERVICES) {
      const service = row.id === "other" ? "꽃 배달 대행" : row.names[0] ?? row.label;
      const kinds: Array<Kind | null> = [null, ...((row.kinds ?? []) as Kind[])];
      const registered = row.sources.map((source) => source.url.replace(/\{[^}]*\}/g, "seoul"));
      for (const kind of kinds) for (const apply of [true, false]) {
        const words = kind ? kind.names[0]! : service;
        const text = await zeroTurn(words, `부산 서면에서 ${words} 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요`, apply, [...registered, "https://soomgo.com/x", "https://www.daangn.com/y"]);
        // 보인 값이 없으니 돈 이야기 주의 줄은 없다 — 서비스 자체의 주의(구청 신고 · 사업자등록 주소)만 남는다
        const caution = text.split("\n\n").find((line) => line.startsWith("주의할 점")) ?? "";
        // 서비스 주의 + 손님 말이 고른 종류의 주의(종류를 고르지 않았으면 모든 종류 — 2026-12-11 점검 22차 11 · scripts/rule-price-zero-kind-cautions.test.ts)
        const own = cautionsFor(row, askedKinds(row, [words, `부산 서면에서 ${words} 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요`]));
        for (const line of own) if (caution.includes(line)) assert.doesNotMatch(line, MONEY, `${row.id}/${kind?.label ?? "-"}: 보인 값이 없는데 가격 주의 줄 — ${line}`);
        assert.equal(caution, own.filter((line) => !MONEY.test(line)).length ? `주의할 점: ${own.filter((line) => !MONEY.test(line)).join(" ")}` : "", `${row.id}/${kind?.label ?? "-"}: 서비스 주의만 — ${text}`);
        assert.doesNotMatch(text, HOST, `${row.id}/${kind?.label ?? "-"}: 주소 날것 — ${text}`);
        const last = text.split("\n\n").at(-1) ?? "";
        // 못 찾은 차례 · 신청하겠다는 말 없음 → 신청 카드 없음(2026-12-10 점검 11차 11 · scripts/rule-apply-card-needs-rows.test.ts) — 끝줄은 카드 없는 길(else)
        const want = (tools.zeroNextLine as (r: unknown, have: unknown, kinds?: readonly string[]) => string)(row, { apply: false }, kind ? [kind.label] : []);
        assert.equal(last, want, `${row.id}/${kind?.label ?? "-"}: 끝줄 ${last}`);
        const scopedSources = row.sources.filter((source) => !kind || !source.label || source.label === kind.label);
        if (scopedSources.length) assert.ok(scopedSources.some((source) => text.includes(source.name)), `${row.id}/${kind?.label ?? "-"}: 찾아본 곳은 표의 이름으로 — ${text}`);
        else assert.doesNotMatch(text, /찾아본 곳/, `${row.id}/${kind?.label ?? "-"}: 그 종류 페이지가 없는데 찾아본 곳 — ${text}`);
      }
    }
  });

  await rule("2) 표 — 가격 페이지가 없는 종류는 제 zero 한 문장 · 주의 줄에 시도 이름 없음", () => {
    for (const row of PRICED_SERVICES) {
      for (const kind of (row.kinds ?? []) as Kind[]) {
        if (row.sources.some((source) => !source.label || source.label === kind.label)) continue;
        assert.ok(kind.zero?.say, `${row.id}/${kind.label}: 가격 페이지가 없는 종류인데 zero 가 없다`);
        for (const line of [kind.zero!.say, kind.zero!.else ?? ""].filter(Boolean)) assert.equal(line.split(/(?<=[.!?])\s+/).length, 1, `${row.id}/${kind.label}: 한 문장 — ${line}`);
        if (kind.zero!.needs) assert.ok(kind.zero!.else, `${row.id}/${kind.label}: needs 가 있으면 else`);
      }
      for (const line of row.cautions) assert.doesNotMatch(line, SIDO, `${row.id}: 주의 줄에 지역 이름 — ${line}`);
    }
  });

  await rule("3) 7차 11 그대로 — 1인 소호는 비상주 값이 공개돼 있다는 제안 + 문의 글 · 비상주에만 맞는 주의 없음(22차 11) · 주소 없음", async () => {
    const office = PRICED_SERVICES.find((row) => row.id === "office")!;
    const desk = ((office.kinds ?? []) as Kind[]).find((kind) => kind.label.includes("소호"))!;
    const said = "부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요";
    const text = await zeroTurn("1인 소호오피스", said, true, ["https://www.coworkcity.co.kr/offices"], "부산 서면");
    // 신청하겠다는 말이 없는 못 찾은 차례 — 신청 카드 없이 가장 가까운 길(비상주 값을 보여 드릴지) 한 문장(2026-12-10 점검 11차 11)
    // 22차 11: '사업자등록 주소로 쓸 수 있는지' 주의는 비상주 종류의 줄이라 소호 자리 차례에는 없고, 끝줄은 비상주 제안 + 소호 · 공유오피스 문의 글(scripts/rule-price-zero-kind-cautions.test.ts)
    assert.equal(text, [tools.PRICE_SAY.noneIntro("부산 서면", desk.label, ""), tools.zeroNextLine(office, { apply: false }, [desk.label])].join("\n\n"), text);
    assert.ok(tools.zeroNextLine(office, { apply: false }, [desk.label]).startsWith(desk.zero!.else!), "비상주 제안 한 문장이 먼저");
    assert.doesNotMatch(text, /부가세|월 값/, "7차 11 의 가격 주의 줄(부가세 · 계약 기간 월 값)이 없다");
    assert.match(desk.zero!.say, /비상주/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-zero-clean: all rules passed");
}
void main();
