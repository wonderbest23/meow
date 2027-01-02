/*
 * 규칙 시험 — 돈을 내는 상품은 손님이 필요한 순간에, 값과 함께, 한 줄로 보인다(2027-01-02 사장님 "사용자는 무료인것처럼 느끼지만 사실상 유료로 결제할수밖에 없는 구조" · "시작해").
 * 그 전에는 홈페이지 제작 99,000원이 홈페이지 화면 맨 아래 접힌 칸에만 있었고, 첫 화면 요금에는 없었다.
 *  ① 보일지는 한 곳(homepageWorkDoor)이 서버 답만 보고 정한다 — 파는 날 전 · 이미 맡긴 사업 · 앱 안 · 앱인지 모르는 동안은 없다
 *  ② 세 순간 — 계획서 끝 · 공개한 홈페이지 화면 위쪽 · 문의가 온 목록. 모두 같은 말 · 같은 값 · 같은 자리(#hk-expert)로 가고, 바로 결제로 보내지 않는다
 *  ③ 덮는 창으로 띄우지 않는다(전자상거래법 제21조의2 — 같은 권유를 되풀이해 띄우지 않기)
 *  ④ 지금 파는 상품은 모두 첫 화면 요금에 값이 있고, 안 파는 상품은 없다. 파는지는 서버가 정한다(앱 안에서는 웹 전용 상품의 값이 없다)
 *  ⑤ 파는 상품의 이름('홈페이지 제작')을 무료라고 부르지 않는다 — 손님이 직접 만드는 것은 '만들기'
 *  ⑥ 어느 순간에 보고 눌렀는지 센다. 사업 내용은 보내지 않는다
 *  ⑦ 이름 · 이름 옆 한 낱말(대행 · 30일) · 값만. 직접 만드는 홈페이지(무료)와 그 한 낱말로 갈린다
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NEW_CUSTOMER_OFFERS, paidPrices } from "../lib/marketing/new-customer-offers";
import * as price from "../lib/payments/domain";
import { homepageWorkOnSale, homepageWorkDoor } from "../lib/landing/homepage-work";
import { funnelEventNames } from "../lib/funnel/domain";
import { CATALOGS } from "../lib/i18n";

const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 4).join("\n     ") : String(error)}`); }
}
const root = new URL("../", import.meta.url).pathname, read = (path: string) => readFileSync(join(root, path), "utf8");
const walk = (dir: string): string[] => readdirSync(join(root, dir)).flatMap(name => { const path = join(dir, name); return name.startsWith(".") ? [] : statSync(join(root, path)).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : []; });

rule("① 보일지는 서버 답으로만 — 파는 날 전 · 이미 맡김 · 앱 안 · 아직 모르는 동안은 없다", () => {
  const view = (offer: boolean, careOffer: boolean) => ({ offer, careOffer });
  for (const inApp of [true, null]) for (const seen of [view(true, false), view(false, true), null]) assert.equal(homepageWorkDoor(seen, inApp), null, `앱 안이거나 모름(${inApp})`);
  assert.equal(homepageWorkDoor(null, false), null, "서버 답이 오기 전");
  assert.equal(homepageWorkDoor(view(false, false), false), null, "팔지 않거나 이미 맡긴 사업");
  assert.deepEqual(homepageWorkDoor(view(true, false), false), { kind: "make", amount: price.HOMEPAGE_MAKE_PRODUCT_AMOUNT });
  assert.deepEqual(homepageWorkDoor(view(false, true), false), { kind: "care", amount: price.HOMEPAGE_CARE_PRODUCT_AMOUNT });
});

const card = read("components/homepage-work-card.tsx"), panel = read("components/homepage-kit-panel.tsx");
const door = card.slice(card.indexOf("export function HomepageWorkDoor"), card.indexOf("export function HomepageWorkOffer"));
rule("② 세 순간에 같은 안내 — 계획서 끝 · 공개한 홈페이지 위쪽 · 문의 목록", () => {
  assert.match(read("app/plan/document/DocumentWorkspace.tsx"), /step\.id === "homepage" \? <li[^>]*><HomepageWorkDoor planId=\{planId\} place="plan"/, "계획서 끝: 홈페이지 줄 바로 아래");
  const inbox = read("app/plan/inquiries/page.tsx");
  assert.match(inbox, /<HomepageWorkDoor planId=\{[^}]+\} place="inquiry"/, "문의 목록");
  assert.match(inbox, /leads\?\.length \?/, "홈페이지 문의가 하나라도 있을 때만");
  assert.match(door, /href=\{`\$\{homepageHref\(planId\)\}#hk-expert`\}/, "값과 들어 있는 것을 보는 자리로");
  assert.doesNotMatch(door, /\/plan\/pay/, "설명 없이 바로 결제로 보내지 않는다");
  /* 공개한 화면 — 같은 접는 칸이 위로 올라온다(둘로 늘지 않는다) */
  assert.match(panel, /const workUp = Boolean\(workFold && planId && published && !asking\)/);
  assert.equal((panel.match(/\{workUp \? <div className="hk-folds">\{expert\}<\/div> : null\}/g) ?? []).length, 1); assert.equal((panel.match(/\{workUp \? null : expert\}/g) ?? []).length, 1);
  assert.match(panel, /homepageWorkDoor\(work\.view, inApp\)/, "접는 줄에도 값이 보인다");
});

rule("② 그 자리로 오면 칸이 펼쳐져 있다 — 서버 답이 늦게 와 칸이 옮겨져도, 이미 열린 화면에서 눌러도", () => {
  assert.match(panel, /addEventListener\("hashchange", /); assert.match(panel, /id === "hk-expert" && !workRead \? 1500 : 150/); assert.match(panel, /\}, \[workRead\]\);/);
  assert.match(read("app/plan/homepage/HomepageScreen.tsx"), /const cover = pick && !data\.hired && window\.location\.hash !== "#hk-expert";\s+if \(cover\) setPickStage\("loading"\);/, "맡기러 온 손님 · 이미 맡긴 손님에게 시안 고르기를 시키지 않는다");
  assert.match(read("app/api/plan/landing/route.ts"), /const photosFor = async [^\n]*hired: await hired\(site\) \}\);/, "맡겼는지는 서버 주문으로");
});

rule("② 계획서의 금액 형광펜은 우리 상품 값에 칠하지 않는다", () => {
  assert.match(read("app/plan/document/DocumentWorkspace.tsx"), /className=\{styles\.startPath\}[^>]*data-start-path=""/);
  assert.match(read("lib/client/amount-highlight.ts"), /closest\("[^"]*\[data-start-path\]/);
});

rule("③ 덮는 창으로 띄우지 않는다", () => {
  assert.ok(door.length > 200, "안내를 찾는다");
  assert.doesNotMatch(door, /dialog|Sheet|ScreenCover|setTimeout|showModal|createPortal/);
});

rule("④ 파는 상품은 모두 첫 화면 요금에 있다 · 안 파는 상품은 없다 · 파는 날은 서버가 정한다", () => {
  const amounts = (open: boolean) => paidPrices(open).map(item => item.amount), table = price as unknown as Record<string, number>;
  for (const [product, offer] of Object.entries(NEW_CUSTOMER_OFFERS)) {
    assert.equal(amounts(true).includes(table[offer.prices[0]]), offer.onSale, `${product}: 파는 날 뒤`);
    assert.equal(amounts(false).includes(table[offer.prices[0]]), offer.onSale && !offer.from, `${product}: 파는 날 전`);
  }
  for (const item of paidPrices(true)) assert.ok(item.name && item.unit && item.amount > 0, JSON.stringify(item));
  const page = read("app/page.tsx");
  assert.match(page, /homepageWorkOpen\(\) && !isAppRequest\(/, "앱 안에서는 웹 전용 상품의 값이 없다"); assert.match(page, /force-dynamic/, "파는 날이 되면 저절로 바뀐다");
  for (const path of ["components/home-prompt-sections.tsx", "components/intro-site/intro-site.tsx"]) assert.match(read(path), /paidPrices\(sells\)\.map\(/, `${path}: 요금은 한 목록에서`);
  assert.ok(!homepageWorkOnSale(Date.parse("2027-01-11T23:59:59+09:00")) && homepageWorkOnSale(Date.parse("2027-01-12T00:00:00+09:00")));
});

rule("⑤ 파는 상품의 이름을 무료라고 부르지 않는다", () => {
  const wrong = new RegExp(`${price.HOMEPAGE_MAKE_PRODUCT_NAME}(?:비(?:용)?)?[^.!?\\n"\`<]{0,16}(?:무료|공짜)|제작비(?:용)? ?(?:없이|무료|포함|0원)|무료 ${price.HOMEPAGE_MAKE_PRODUCT_NAME}`);
  for (const bad of ["홈페이지 제작비 포함", "홈페이지 제작과 무료 주소는 무료예요.", "별도 제작비 없이 무료 주소로", "무료 홈페이지 제작"]) assert.match(bad, wrong);
  for (const fine of ["홈페이지를 만들고 공개하는 것은 무료예요.", "홈페이지 제작 99,000원", "공개하면 제작비는 환불되지 않아요."]) assert.doesNotMatch(fine, wrong);
  const clean = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(),])\/\/[^\n]*/g, "$1");
  const found = [...walk("app"), ...walk("components"), ...walk("lib")].filter(path => !/^app\/(?:api|admin)\//.test(path)).flatMap(path => { const hit = clean(read(path)).match(wrong); return hit ? [`${path}: ${hit[0]}`] : []; });
  assert.deepEqual(found, [], found.join(" | "));
});

rule("⑥ 어느 순간에 보고 눌렀는지 센다 · 사업 내용은 보내지 않는다", () => {
  const calls = [...door.matchAll(/trackFunnel\("([a-z_]+)", \{([^}]*)\}/g)];
  assert.deepEqual(calls.map(call => call[1]).sort(), ["paid_offer_click", "paid_offer_view"]);
  for (const [, name, meta] of calls) { assert.ok((funnelEventNames as readonly string[]).includes(name)); assert.match(meta, /^ place, product(?:: door\.kind)? $/); }
});

rule("⑦ 이름과 값만 — 이름 밑에 설명 줄을 붙이지 않는다(2026-12-28 사장님 \"홈페이지제작이면 그냥 제작이지 뭔밑에 설명을\")", () => {
  assert.doesNotMatch(door, /<p/); assert.equal((door.match(/\bt\(/g) ?? []).length, 1, "글은 상품 이름과 이름 옆 한 낱말뿐"); assert.match(door, /<b>[^\n]* <small>\{homepageWorkTag\(door\.kind, t\)\}<\/small><\/b>/); assert.match(door, /<strong>\{won\(t, door\.amount\)\}<\/strong>/);
  assert.match(read("app/plan/document/DocumentWorkspace.module.css"), /\.startPath \.startOffer small \{ display:inline; \}/, "계획서 끝에서도 이름과 같은 줄");
  assert.match(panel, /<Fold id="hk-expert" title=\{workFold\} tag=\{workDoor \? homepageWorkTag\(workDoor\.kind, t\) : undefined\} badge=\{workDoor \? <span className="hk-fold-price">/);
  for (const item of paidPrices(true)) assert.ok(item.unit.length <= 3, `${item.name}: 기간 · 횟수만(${item.unit})`);
  for (const [locale, words] of Object.entries(CATALOGS) as Array<[string, Record<string, string>]>) for (const key of ["homepage.work.make.fold", "homepage.work.care.fold", "homepage.work.make.tag", "homepage.work.care.month"]) assert.ok(words[key], `${locale} ${key}`);
  /* '홈페이지 만들기'(무료)와 '홈페이지 제작'(99,000원)이 말만으로 갈리지 않았다(2027-01-02 화면 점검 막음) — 어느 자리든 이름 옆에 같은 낱말 */
  const [make, care] = paidPrices(true).slice(1); assert.equal(make.unit, CATALOGS.ko["homepage.work.make.tag"]); assert.equal(care.unit, CATALOGS.ko["homepage.work.care.month"]); assert.equal(make.unit, "대행");
});

if (failures.length) { console.log(`${failures.length}개 규칙이 지켜지지 않아요`); process.exit(1); }
console.log("rule-paid-offer-moments ok");
