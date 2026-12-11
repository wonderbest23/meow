import assert from "node:assert/strict";

/*
 * 규칙: 가격 카드 뒤 글에서 같은 사실을 두 번 말하지 않는다 — 찾은 수 · 길잡이 문장이 이미 '…이 안내하는 시세'라 말했으면,
 *   같은 사실의 주의 줄(표 data/providers/services.json guideCautions — cautions 의 글 그대로)은 싣지 않는다. 서비스마다 코드가 따로 없다(표에 표시 · cautionsFor 가 거름).
 * 2026-12-11 손님 대화 점검 29차 16(카드 단말기 · 키오스크): 길잡이 말풍선 "카드 단말기 둘, 키오스크 둘, 이렇게 4가지 모두 한 곳이 안내하는 시세라, 여러 곳 값을 비교하기는 어려워요."
 *   다음 주의 말풍선이 "주의할 점: 포스커넥트 줄은 한 업체 값이 아니라 그곳이 안내하는 시세예요. …"로 시작했다.
 * 칸(실제 AI · 네트워크 0): 표 표시 검사 / 29차 16 그대로 / 모든 서비스 × 줄 수 1~5 × (한 사이트 안내 시세 줄 · 업체 줄 · 섞임) × (비교를 물음 · 값만 물음)
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools");
  const services = await import("../lib/providers/services");
  const { PRICED_SERVICES, GOING_RATE_SAID, cautionsFor } = services;
  type Row = import("../lib/providers/tools").PriceRow;
  const said = (text: string) => (text.match(new RegExp(GOING_RATE_SAID.source, "g")) ?? []).length;

  await rule("1) 표 — '안내하는 시세'를 말하는 주의 줄은 모두 guideCautions 에 표시 · 표시는 그 서비스 주의 줄 그대로", () => {
    let tagged = 0;
    for (const service of PRICED_SERVICES) {
      const all = cautionsFor(service, []);
      const tags = service.guideCautions ?? [];
      for (const tag of tags) { assert.ok(all.includes(tag), `${service.id}: 표시 '${tag}'가 주의 줄에 없다`); assert.match(tag, GOING_RATE_SAID, `${service.id}: ${tag}`); tagged++; }
      for (const line of all) if (GOING_RATE_SAID.test(line)) assert.ok(tags.includes(line), `${service.id}: '${line}' 표시 없음(guideCautions)`);
    }
    assert.ok(tagged >= 1, "표시된 줄이 하나도 없다");
  });

  await rule("2) 29차 16 그대로 — '4가지 모두 한 곳이 안내하는 시세라' 뒤 주의 줄은 같은 말을 하지 않는다 · 다른 주의는 남는다", () => {
    const pos = PRICED_SERVICES.find((service) => (service.guideCautions ?? []).length)!;
    const kinds = [...new Set(pos.sources.map((source) => source.label).filter((label): label is string => Boolean(label)))].slice(0, 2);
    const rows: Row[] = kinds.flatMap((kind, i) => [0, 1].map((j) => ({ name: `포스커넥트 ${kind} ${j ? "고급형" : "기본형"}`, price: `${(i + 2) * 10 + j * 5}만~${(i + 2) * 10 + j * 5 + 10}만 원`, url: pos.sources.find((source) => source.label === kind)?.url ?? "https://posconnect.co.kr/", kind, count: "guide" as const })));
    const tail = tools.priceTail(pos, rows, rows.map((row) => row.url), "", { kinds, said: "카드 단말기랑 키오스크를 놓으려는데 어디가 얼마인지 비교해 주세요", label: kinds.join(" · "), region: "" });
    assert.ok(tail.includes("이렇게 4가지 모두 한 곳이 안내하는 시세라, 여러 곳 값을 비교하기는 어려워요."), tail);
    assert.equal(said(tail), 1, tail);
    for (const tag of pos.guideCautions!) assert.ok(!tail.includes(tag), tail);
    assert.match(tail, /주의할 점: 아주 싼 값은/, "다른 주의는 남는다");
  });

  await rule("3) 모든 서비스 × 줄 수 × 줄 종류 × 물음 — 코드가 만든 글에 '안내하는 시세'는 많아야 한 번", () => {
    let cells = 0;
    for (const service of PRICED_SERVICES) {
      const kinds = (service.kinds ?? []).map((kind) => kind.label);
      for (let count = 1; count <= 5; count++) for (const shape of ["guide", "priced", "mixed"] as const) for (const ask of ["가격을 비교해 주세요", "가격 알려 주세요"]) {
        const rows: Row[] = Array.from({ length: count }, (_, i) => {
          const guide = shape === "guide" || (shape === "mixed" && i === 0);
          const kind = kinds.length ? kinds[i % kinds.length] : undefined;
          return { name: guide ? `안내 시세 ${i}` : `업체 ${i}`, price: `${(i + 3) * 10_000}원`, url: guide ? "https://guide.example.kr/p" : `https://p${i}.example.kr/p`, ...(kind ? { kind } : {}), ...(guide ? { count: "guide" as const } : {}) };
        });
        const tail = tools.priceTail(service, rows, rows.map((row) => row.url), "", { kinds, said: `${service.label} ${ask}`, label: service.label, region: "" });
        assert.ok(said(tail) <= 1, `${service.id} · ${count} · ${shape} · ${ask}: ${tail}`);
        cells++;
      }
    }
    assert.ok(cells >= 100, `칸 ${cells}`);
  });

  await rule("4) 걸러 내는 곳은 한 곳 — cautionsFor(said) · 서비스 id 를 코드가 따로 보지 않는다", async () => {
    const { readFileSync } = await import("node:fs");
    const code = readFileSync(new URL("../lib/providers/services.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/providers/tools.ts", import.meta.url), "utf8");
    for (const tag of PRICED_SERVICES.flatMap((service) => service.guideCautions ?? [])) assert.ok(!code.includes(tag), `주의 글은 코드가 아니라 표에: ${tag}`);
    assert.ok(!/id\s*===\s*["']pos/.test(code), "서비스 id 로 고친 코드");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-caution-not-in-guide: all rules passed");
}
void main();
