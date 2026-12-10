import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 한 비교 카드의 줄이 둘 이상의 종류(서비스 표 data/providers/services.json 의 kinds · products)에 걸치면, 카드가 종류를 눈에 보이게 말한다.
 *   (1) 줄마다 그 종류 이름(표의 kind label)을 자료에 싣고(item.kind), 화면은 무리 첫 줄 위에 작은 종류 이름 한 줄(kindHeadAt) — 대화 카드 · 모두 보기 모두.
 *       종류끼리 붙여 세우는 것은 scripts/rule-price-kind-order.test.ts(20차 16 · lib/providers/rank.ts)가 지킨다 — 그래서 종류 이름 줄 아래의 줄은 모두 그 종류다.
 *   (2) 설명 줄은 종류가 섞이면 '저렴한 순'을 말하지 않는다(종류를 건너 값으로 세운 목록이 아니다). 한 종류뿐인 카드는 예전 그대로(scripts/rule-trusted-pick.test.ts 6).
 *   (3) 한 종류뿐인 카드는 종류 이름 줄 없음(item.kind 없음).
 * 2026-12-11 손님 대화 점검 21차 13(iOS 앱): "법인을 세우려는데 법무사 비용이 얼마나 들어요? 인천 연수구 기준으로 비교해 주세요" — '법인 설립 대행 비용' 카드에
 *   주식회사 설립 / 법인등기 단독 / 유한회사 설립 / 설립 + 주소 넷이 값 순서로 섰다. 길잡이 말풍선은 견주기 어렵다고 했지만, 블라인드 판정은 '다른 것이 값 순서로 섞였다'로 읽었다.
 *   까닭: 카드 줄 자료(lib/talk/compare.ts TalkCompareItem)에 종류가 없어 화면이 종류를 보일 수 없었다.
 * 칸(실제 AI · 네트워크 0): 종류가 둘 이상인 모든 서비스 × {업체 값 · 한 곳의 안내 시세} × {종류 둘 · 모든 종류} + 한 종류 카드 + 21차 13 · 20차 16 줄 그대로 + 화면 두 곳
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const tools = await import("../lib/providers/tools");
  const compare = await import("../lib/talk/compare");
  const { PRICED_SERVICES, rowKinds } = await import("../lib/providers/services");
  const { PICK_TEXT } = await import("../lib/providers/rank");
  type Row = import("../lib/providers/tools").PriceRow;
  type Item = import("../lib/talk/compare").TalkCompareItem & { kind?: string };
  const kindHeadAt = (compare as { kindHeadAt?: (items: readonly Item[], index: number) => string | null }).kindHeadAt;
  const multi = PRICED_SERVICES.filter((service) => rowKinds(service).length >= 2);
  const won = (n: number) => `${n.toLocaleString("en-US")}원`;

  /** 카드 자료 — 모든 줄에 그 종류 이름 · 무리 첫 줄만 머리 · 머리 아래 줄은 모두 그 종류 · 설명 줄에 '저렴한 순' 없음 */
  const checkMixed = (items: readonly Item[], line: string, labels: readonly string[], label: string) => {
    assert.ok(typeof kindHeadAt === "function", "lib/talk/compare.ts kindHeadAt");
    assert.ok(items.every((item) => item.kind && labels.includes(item.kind)), `${label}: 줄마다 표의 종류 이름 — ${items.map((item) => item.kind).join(" / ")}`);
    let current = "";
    items.forEach((item, index) => {
      const head = kindHeadAt!(items, index);
      if (head) current = head;
      assert.equal(head !== null, index === 0 || items[index - 1]!.kind !== item.kind, `${label}: ${index + 1}번 줄 머리`);
      assert.equal(item.kind, current, `${label}: ${index + 1}번 줄 '${item.name}'이 '${current}' 머리 아래`);
    });
    assert.ok(new Set(items.map((item) => item.kind)).size >= 2, `${label}: 종류 둘 이상`);
    assert.ok(!line.includes(PICK_TEXT.order.price), `${label}: 섞인 카드 설명 줄에 '${PICK_TEXT.order.price}' — ${line}`);
  };

  await rule("1) 종류가 섞인 카드 — 모든 종류 서비스 × {업체 값 · 안내 시세} × {종류 둘 · 모든 종류}: 줄마다 종류 이름 · 무리 머리 · '저렴한 순' 없음", () => {
    let cells = 0;
    for (const service of multi) {
      const labels = rowKinds(service).map((kind) => kind.label);
      for (const some of [labels.slice(0, 2), labels]) for (const guide of [false, true]) {
        const rows: Row[] = some.flatMap((kind, i) => [0, 1].map((j) => ({ name: `${guide ? "안내 시세 · " : ""}${kind} ${j ? "큰 것" : "작은 것"}`, price: guide ? `${(i + 1) * 10 + j * 5}만~${(i + 1) * 10 + j * 5 + 3}만 원` : won((i + 1) * 10_000 + j * 3_000), url: guide ? "https://guide.example.kr/p" : `https://k${i}${j}.example.kr/p`, kind, ...(guide ? { count: "guide" as const } : {}) })));
        const card = tools.priceCompareCard(service, service.label, "", rows, "c", service.unit, undefined, "", some)!;
        const cleaned = compare.cleanCompare(card.compare)!;
        checkMixed(cleaned.items as Item[], cleaned.line, labels, `${service.id}(${some.length}종류 · ${guide ? "안내 시세" : "업체 값"})`);
        cells++;
      }
    }
    assert.ok(cells >= 12, `칸 ${cells}`);
  });

  await rule("2) 한 종류뿐인 카드 — 종류 이름 줄 없음 · 설명 줄은 예전 그대로('저렴한 순')", () => {
    for (const service of PRICED_SERVICES) {
      const rows: Row[] = [{ name: "가", price: "30,000원", url: "https://a.example.kr/p" }, { name: "나", price: "40,000원", url: "https://b.example.kr/p" }];
      const card = tools.priceCompareCard(service, service.label, "", rows, "c")!;
      assert.ok(card.compare.items.every((item) => !(item as Item).kind), `${service.id}: 종류 이름 없음 — ${JSON.stringify(card.compare.items)}`);
      assert.ok(card.compare.line.includes(PICK_TEXT.order.price), `${service.id}: ${card.compare.line}`);
      if (typeof kindHeadAt === "function") assert.ok(card.compare.items.every((_, index) => kindHeadAt(card.compare.items, index) === null));
    }
    // 종류 표가 있는 서비스라도 줄이 모두 한 종류면 없음
    for (const service of multi) {
      const kind = rowKinds(service)[0]!.label;
      const rows: Row[] = [{ name: `${kind} 가`, price: "30,000원", url: "https://a.example.kr/p", kind }, { name: `${kind} 나`, price: "40,000원", url: "https://b.example.kr/p", kind }];
      const card = tools.priceCompareCard(service, service.label, "", rows, "c", service.unit, undefined, "", [kind])!;
      assert.ok(card.compare.items.every((item) => !(item as Item).kind), `${service.id}: 한 종류 — ${JSON.stringify(card.compare.items.map((item) => (item as Item).kind))}`);
      assert.ok(card.compare.line.includes(PICK_TEXT.order.price), `${service.id}: ${card.compare.line}`);
    }
  });

  await rule("3) 21차 13 · 20차 16 줄 그대로", () => {
    const corp = PRICED_SERVICES.find((item) => item.id === "corp-registration")!;
    const rows13: Row[] = [
      { name: "헬프미 주식회사 법인설립 (일반 업종)", price: "수수료 240,900원(부가세 포함, 공과금 155,000원 별도)", url: "https://reg.help-me.kr/a" },
      { name: "코워크시티 법인설립지원센터 법인등기 단독", price: "건당 300,000원(부가세 별도)", url: "https://k-incorp.org/a" },
      { name: "헬프미 유한회사 법인설립", price: "수수료 383,900원(부가세 포함, 공과금 155,000원 별도)", url: "https://reg.help-me.kr/b" },
      { name: "코워크시티 법인설립지원센터 설립 + 주소", price: "건당 600,000원(부가세 별도)", url: "https://k-incorp.org/b" },
    ];
    const card13 = compare.cleanCompare(tools.priceCompareCard(corp, "법인 설립 대행 비용", "", rows13, "c13")!.compare)!;
    checkMixed(card13.items as Item[], card13.line, rowKinds(corp).map((kind) => kind.label), "21차 13");
    assert.deepEqual(card13.items.map((item) => (item as Item).kind), ["주식회사 설립", "법인 등기만", "유한회사 설립", "설립 + 주소 묶음"]);
    const terminal = PRICED_SERVICES.find((item) => item.id === "card-terminal")!;
    const rows16: Row[] = ["카드 단말기 유선|기기값 3만~10만 원|카드 단말기", "카드 단말기 무선|기기값 4.3만~16.5만 원|카드 단말기", "키오스크 탁상형|구매가 100만~150만 원|키오스크", "키오스크 스탠드형|구매가 250만~350만 원|키오스크"].map((line) => {
      const [name, price, kind] = line.split("|") as [string, string, string];
      return { name: `포스커넥트 안내 시세 · ${name}`, price, url: "https://posconnect.co.kr/device/", kind, count: "guide" as const, unit: "기기 값" };
    });
    const card16 = compare.cleanCompare(tools.priceCompareCard(terminal, "카드 단말기 · 키오스크", "", rows16, "c16", "기기 값", undefined, "", ["카드 단말기", "키오스크"])!.compare)!;
    checkMixed(card16.items as Item[], card16.line, rowKinds(terminal).map((kind) => kind.label), "20차 16");
    assert.deepEqual(card16.items.map((item, index) => kindHeadAt!(card16.items, index)), ["카드 단말기", null, "키오스크", null]);
  });

  await rule("3-2) 종류를 모르는 줄(표시 말이 둘 · 없음)도 앞 무리 이름 아래에 숨지 않는다 — 제 무리 이름 줄", () => {
    for (const service of multi) {
      const labels = rowKinds(service).map((kind) => kind.label);
      const rows: Row[] = [
        { name: `${labels[0]} 가`, price: won(10_000), url: "https://a.example.kr/p", kind: labels[0]! },
        { name: `${labels[1]} 나`, price: won(20_000), url: "https://b.example.kr/p", kind: labels[1]! },
        { name: "이름만 있는 줄", price: won(15_000), url: "https://c.example.kr/p", kind: undefined },
      ];
      const card = compare.cleanCompare(tools.priceCompareCard(service, service.label, "", rows, "c", service.unit, undefined, "", labels.slice(0, 2))!.compare)!;
      const items = card.items as Item[];
      const lone = items.find((item) => item.name === "이름만 있는 줄");
      if (!lone) continue;
      checkMixed(items, card.line, [...labels, tools.PRICE_SAY.otherKind], `${service.id}(종류 모름 줄)`);
      assert.ok(lone.kind === tools.PRICE_SAY.otherKind || labels.includes(lone.kind!), `${service.id}: ${lone.kind}`);
    }
  });

  await rule("4) 받은 자료 거르기 — 종류 이름은 글로만 · 길이 상한 · 없으면 없음", () => {
    const base = { title: "t", line: "l", columns: ["", ""], rows: [], items: [{ name: "가", sub: "1원", url: "https://a.kr/", kind: "  주식회사\n설립 " }, { name: "나", sub: "2원", url: "https://b.kr/", kind: 3 }, { name: "다", sub: "3원", url: "https://c.kr/", kind: "가".repeat(200) }] };
    const out = compare.cleanCompare(base)!.items as Item[];
    assert.equal(out[0]!.kind, "주식회사 설립");
    assert.equal(out[1]!.kind, undefined);
    assert.ok(out[2]!.kind!.length <= 30, `길이 ${out[2]!.kind!.length}`);
  });

  await rule("5) 화면 — 대화 카드 · 모두 보기(글 목록 · 그림 격자) 모두 무리 첫 줄 위에 종류 이름 줄", () => {
    for (const path of ["components/talk-compare-card.tsx", "components/talk-compare-all.tsx"]) {
      const source = read(path);
      assert.match(source, /kindHeadAt\(/, `${path}: kindHeadAt`);
      assert.match(source, /data-talk-compare-kind=""/, `${path}: 종류 이름 줄 표시`);
    }
    const all = read("components/talk-compare-all.tsx");
    assert.equal((all.match(/kindHeadAt\(/g) ?? []).length, 2, "모두 보기 — 글 목록 · 그림 격자 두 곳");
    for (const path of ["components/talk-compare-card.module.css", "components/talk-compare-all.module.css"]) assert.match(read(path), /\.kind\b/, `${path}: .kind 모양`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-kind-label: all rules passed");
}
void main();
