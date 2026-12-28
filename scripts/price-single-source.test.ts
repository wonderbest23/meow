/*
 * 규칙 시험 — 손님에게 보이는 가격은 가격표 한 곳(lib/payments/domain.ts)에서만 온다 · 정가 줄긋기·할인 표시는 없다.
 *
 * 2026-12-05 가격 개편(대표 결정 "가격 추천대로 해") 때 옛 가격(49,000 · 19,000 · 59,000 · 79,000 · 199,000)이 화면 · 약관 · FAQ ·
 * 주석 · 시험 곳곳에 흩어져 있어 한 군데만 바꾸면 다른 곳이 옛 값을 말할 수 있었다. 그래서 사례가 아니라 규칙을 건다:
 *  a) 가격을 보이는 파일(가격표를 불러오는 파일 + 약관 · FAQ · 결제 · 홈페이지 · 첫 화면)의 코드(주석 제외)에 원화 금액을 글자로 적지 않는다
 *  b) 그 파일들에 정가 · 종전가 · 할인 · '따로 사면' · 줄긋기(<s>, <del>) 표시가 없다(표시광고법상 허위 할인 방지)
 *  c) 실제로 그려지는 약관 · 사업자 정보 · 환불 기준 · FAQ 글의 모든 'N원'은 가격표 값(또는 가격표로 계산한 예시)이다
 *  d) 가격표 모양 — 정가(LIST) 상수 없음, 묶음 · 홈페이지 단독은 팔지 않음, 홈페이지 AI 채우기 하루 상한이 한 상수, 도메인 구매 = 연결 + 실제 등록비
 * 검사기가 진짜로 잡는지 일부러 나쁜 글을 넣어 스스로 확인한다.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as table from "../lib/payments/domain";
import { SELLABLE_PRODUCTS, productAmount } from "../lib/payments/plan-orders";
import * as iapProducts from "../lib/payments/iap-products";
import { createLegalDocument, defaultPlatformLegalSettings, type LegalDocumentType } from "../lib/platform-legal/domain";
import { faqAnswer, supportFaqCategories, supportKnowledgeText } from "../lib/support-chat/faq";
import { kstDayStartIso } from "../lib/landing/ai-fill-usage";

const root = process.cwd();
let checks = 0;
function rule(name: string, run: () => void) { run(); checks += 1; console.log(`ok - ${name}`); }

/* ── 코드에서 주석을 걷는다(줄 주석은 줄 앞 · 빈칸 뒤의 // 만 — 주소 https:// 는 남긴다) ── */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(),])\/\/[^\n]*/g, "$1");
}
/* 우리 상품 값 — 지금 가격표 값과 옛 가격. 사업 예시 숫자(빵 5,000원 등)는 상품 값이 아니라 그냥 둔다 */
const productPrices = new Set<number>([table.PACKAGE_AMOUNT, table.DOMAIN_PRODUCT_AMOUNT, table.DOMAIN_PURCHASE_PRODUCT_AMOUNT, table.DOMAIN_PURCHASE_REGISTRATION_AMOUNT, table.CUSTOM_HOMEPAGE_FROM_AMOUNT, table.HOMEPAGE_MAKE_PRODUCT_AMOUNT, table.HOMEPAGE_CARE_PRODUCT_AMOUNT]);
const OLD_PRICES = [49_000, 19_000, 59_000, 79_000, 199_000, 68_000, 14_900, 149_000];
const isProductPrice = (value: number) => productPrices.has(value) || OLD_PRICES.includes(value);
function koreanWon(text: string): number {
  const m = text.match(/(\d+)\s*만\s*(?:(\d+)\s*천)?/);
  return m ? Number(m[1]) * 10_000 + Number(m[2] ?? 0) * 1_000 : Number(text.replace(/[^\d]/g, ""));
}
function priceLiterals(code: string): string[] {
  const found: string[] = [];
  for (const match of code.matchAll(/\d{1,3}(?:,\d{3})+\s*원|(?<![\d,])\d{4,6}\s*원|\d+\s*만\s*(?:\d+\s*천)?\s*원/g)) if (isProductPrice(koreanWon(match[0]))) found.push(`금액 글자 '${match[0]}'`);
  /* 숫자 상수는 등록비(20,000)와 같은 값인 시간(20_000ms)이 흔해 판매 가격 · 옛 가격만 본다 */
  for (const match of code.matchAll(/(?<![\w.])\d{1,3}(?:_\d{3})+(?![\w.])|(?<![\w.,])\d{4,6}(?![\w.,])/g)) if (isProductPrice(Number(match[0].replaceAll("_", ""))) && Number(match[0].replaceAll("_", "")) !== table.DOMAIN_PURCHASE_REGISTRATION_AMOUNT) found.push(`가격 숫자 '${match[0]}'`);
  return found;
}
const LIST_PRICE = /<s>|<del\b|정가|종전가|정상가|할인가|할인율|원래 가격|출시 기념가|따로 사면|LIST_AMOUNT|listPrice/;

function priceProblems(code: string): string[] {
  const body = stripComments(code);
  return [...priceLiterals(body), ...(LIST_PRICE.test(body) ? [`정가·할인 표시 '${body.match(LIST_PRICE)![0]}'`] : [])];
}

/* ── 가격을 보이는 파일 ── */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}
const FIXED_SURFACES = [
  /^lib\/platform-legal\//, /^lib\/support-chat\/faq\.ts$/, /^lib\/payments\//, /^app\/(terms|refund|business-info|privacy|ai-notice)\//,
  /^app\/plan\/pay\//, /^app\/plan\/homepage\//, /^components\/home-/, /^components\/intro-site\//, /^components\/landing-(quick-editor|domain-connector)\.tsx$/,
  /^app\/plan\/talk\/TalkCards\.tsx$/, /^lib\/talk\/plan-optional\.ts$/, /^app\/api\/payments\//, /^app\/api\/plan\/landing\//,
];
const files = ["app", "components", "lib"].flatMap(dir => walk(join(root, dir))).map(path => relative(root, path));
/* 사업 예시 글이 상품 값과 우연히 같은 파일 — 예전 작업실의 예시 보고서('비상 연락망 등록 월 19,000원')는 손님 사업의 값이다 */
const EXEMPT = new Set(["lib/payments/domain.ts", "app/legacy-project-workspace.tsx"]);
const surfaces = files.filter(path => !EXEMPT.has(path) && (FIXED_SURFACES.some(pattern => pattern.test(path)) || /from\s+["'][./]*(?:lib\/)?payments\/domain["']/.test(readFileSync(join(root, path), "utf8"))));

rule("검사기 스스로 확인 — 나쁜 글은 잡고, 주석 · 가격표 상수는 그냥 둔다", () => {
  assert.deepEqual(priceProblems(`const a = "사업계획서 49,000원";`), ["금액 글자 '49,000원'"]);
  assert.ok(priceProblems(`<p>홈페이지 1만 9천원</p>`).length === 1);
  assert.ok(priceProblems(`const price = 59_000;`).some(item => item.includes("59_000")));
  assert.ok(priceProblems(`<p>정가 <s>{won(LIST)}</s></p>`).some(item => item.includes("정가")));
  assert.ok(priceProblems(`<p>따로 사면 {won(A + B)}</p>`).length === 1);
  assert.deepEqual(priceProblems(`/* 예전 가격 49,000원 */\n// 59,000원은 판매 종료\nconst a = won(PACKAGE_AMOUNT); const url = "https://x.kr/a";`), []);
  assert.deepEqual(priceProblems(`const limit = 2_000; const chars = "2~1,000자";`), []);
});

rule(`a·b) 가격을 보이는 파일 ${surfaces.length}개 — 코드에 원화 금액 글자 · 정가 · 할인 표시가 없다(값은 lib/payments/domain.ts 상수로)`, () => {
  assert.ok(surfaces.length >= 20, `가격 화면 파일을 너무 적게 찾았다(${surfaces.length})`);
  for (const must of ["lib/platform-legal/domain.ts", "lib/support-chat/faq.ts", "app/plan/pay/PlanCheckout.tsx", "components/home-prompt-sections.tsx", "components/intro-site/intro-site.tsx", "app/plan/homepage/HomepageScreen.tsx"]) assert.ok(surfaces.includes(must), `${must} 가 검사 대상에 없다`);
  const problems = surfaces.flatMap(path => priceProblems(readFileSync(join(root, path), "utf8")).map(problem => `${path}: ${problem}`));
  assert.deepEqual(problems, [], "가격은 lib/payments/domain.ts 상수로만 보인다");
});

/*
 * a-2) 가격표를 불러오지 않는 화면도 — app · components · lib 모든 파일의 코드(주석 제외)에 우리 상품 값을 '원' 글자로 적지 않는다.
 * (독립 검토 2026-12-05: app/plan/PlanGate.tsx 에 '사업계획서 49,000원'을 넣어도 통과했다.)
 * 손님 사업의 예시 숫자가 우연히 같은 파일만 아래 작은 허용 목록에 둔다(값마다 까닭).
 */
const SAMPLE_DATA_ALLOWLIST = new Map<string, string>([
  ["lib/payments/domain.ts", "가격표 자체"],
  ["app/legacy-project-workspace.tsx", "예전 작업실 예시 보고서('비상 연락망 등록 월 19,000원')"],
  ["app/dev/kits/page.tsx", "개발용 업종 키트 예시('기본 출장 49,000원')"],
  ["lib/plan-builder/questions.ts", "질문 입력칸 예시('예: 49,000원') — 손님 상품 가격 예"],
  ["lib/plan-builder/analyzer/packs.ts", "업종 질문 입력칸 예시('예: 4만9천원') — 손님 상품 가격 예"],
]);
const isSampleData = (path: string) => SAMPLE_DATA_ALLOWLIST.has(path) || /^lib\/plan-builder\/samples\/|^lib\/delivery\/demo-|industry-playbooks|^lib\/landing\/brainwave/.test(path);
const everyFile = files.filter(path => !isSampleData(path));
function wonTextProblems(code: string): string[] {
  const body = stripComments(code);
  return [...body.matchAll(/\d{1,3}(?:,\d{3})+\s*원|(?<![\d,])\d{4,6}\s*원|\d+\s*만\s*(?:\d+\s*천)?\s*원/g)].filter(match => isProductPrice(koreanWon(match[0])) && koreanWon(match[0]) !== table.DOMAIN_PURCHASE_REGISTRATION_AMOUNT) /* 2만 원은 손님 사업 예시에 흔해 판매 가격만 */.map(match => `금액 글자 '${match[0]}'`);
}
rule("a-2) 검사기 스스로 확인 — 가격표를 안 불러오는 화면에 넣은 '사업계획서 49,000원'도 잡는다", () => {
  assert.deepEqual(wonTextProblems(`export function PlanGate() { return <p>사업계획서 49,000원</p>; }`), ["금액 글자 '49,000원'"]);
  assert.deepEqual(wonTextProblems(`const a = "사업계획서 9900원"; const b = '49000 원';`), ["금액 글자 '9900원'", "금액 글자 '49000 원'"], "쉼표 없는 금액도");
  assert.ok(everyFile.includes("app/plan/PlanGate.tsx"), "PlanGate 가 검사 대상");
});
/*
 * 다른 회사 · 손님 가게의 값이 우리 상품 값과 우연히 같은 자리 — 그 파일의 그 값 하나만 뺀다(그 파일의 나머지 상품 값은 그대로 걸린다).
 */
const OTHER_COMPANY_PRICES = new Map<string, { value: number; why: string }>([
  ["lib/agent/offices.ts", { value: 99_000, why: "제휴 사무실의 공개 요금" }],
  ["app/dev/talk-cards/TalkCardsFixture.tsx", { value: 99_000, why: "개발용 비교 카드 견본(세무사 · 법무 · 상표 업체 요금)" }],
  ["lib/explore/showcase-data.ts", { value: 99_000, why: "찾아보기에 보이는 예시 가게의 상품 값" }],
]);
const otherCompany = (path: string, problem: string) => { const value = OTHER_COMPANY_PRICES.get(path)?.value.toLocaleString("ko-KR"); return Boolean(value) && (problem === `금액 글자 '${value}원'` || problem === `가격 숫자 '${value!.replaceAll(",", "_")}'`); };
rule(`a-2) 모든 화면 · 서버 파일 ${everyFile.length}개 — 우리 상품 값을 '원' 글자로 적지 않는다(허용 목록 ${SAMPLE_DATA_ALLOWLIST.size}개)`, () => {
  assert.ok(everyFile.length > 500, `파일을 너무 적게 찾았다(${everyFile.length})`);
  for (const [path, why] of SAMPLE_DATA_ALLOWLIST) if (path !== "lib/payments/domain.ts") assert.ok(wonTextProblems(readFileSync(join(root, path), "utf8")).length > 0, `${path}(${why}): 허용 목록에 둘 까닭이 없다(걸리는 금액 없음)`);
  const problems = everyFile.flatMap(path => wonTextProblems(readFileSync(join(root, path), "utf8")).filter(problem => !otherCompany(path, problem)).map(problem => `${path}: ${problem}`));
  assert.deepEqual(problems, [], "상품 값은 lib/payments/domain.ts 상수로");
});


/*
 * a-3) 가격표를 안 불러오는 손님 화면도 — 우리 상품 값과 같은 숫자 상수(49000 · 9900 · 9_900 …)를 적지 않는다(독립 검토 2026-12-05 3차).
 * 손님 사업 예시 숫자가 우연히 같은 파일은 아래 허용 목록에만(파일마다 까닭).
 */
const NUMERIC_SAMPLE_ALLOWLIST = new Map<string, string>([
  ["lib/plan-builder/business-kinds.ts", "업종 기본값(구독 콘텐츠 · 인디 게임 월 9,900원) — 손님 사업 가정값"],
  ["lib/direct-idea-planner.ts", "아이디어 가격 가정값(priceHypothesisWon 49,000) — 손님 사업 값"],
]);
const numericProductPrices = [...productPrices, ...OLD_PRICES].filter(value => value !== table.DOMAIN_PURCHASE_REGISTRATION_AMOUNT);
function numericPriceProblems(code: string): string[] {
  /* "…" · '…' 글자 속 숫자는 a-2('원' 글자)가 본다. 템플릿 글자(`…${(49000).toLocaleString()}원`)는 식이 들어 있어 그대로 본다 */
  const body = stripComments(code).replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (text) => text.replace(/\d/g, "0"));
  return [...body.matchAll(/(?<![\w.])\d{1,3}(?:_\d{3})+(?![\w.])|(?<![\w.,])\d{4,6}(?![\w.,])/g)].filter(match => numericProductPrices.includes(Number(match[0].replaceAll("_", "")))).map(match => `가격 숫자 '${match[0]}'`);
}
rule("a-3) 검사기 스스로 확인 — 가격표를 안 불러오는 화면의 숫자 상수 49000 · 9_900 을 잡고, 시간 20_000 은 그냥 둔다", () => {
  assert.deepEqual(numericPriceProblems(`const price = 49000; const p2 = 9_900; const timeout = 20_000;`), ["가격 숫자 '49000'", "가격 숫자 '9_900'"]);
  assert.deepEqual(numericPriceProblems(`// 예전 49000\nconst a = 1;`), []);
  assert.deepEqual(numericPriceProblems("const t = `사업계획서 ${(49000).toLocaleString()}원`;"), ["가격 숫자 '49000'"], "템플릿 식 안의 숫자도");
});
rule("a-2 · a-3) 검사기 스스로 확인 — 다른 회사 요금으로 뺀 파일도 그 값 말고는 그대로 잡는다", () => {
  for (const [path, { value, why }] of OTHER_COMPANY_PRICES) {
    assert.ok([...wonTextProblems(readFileSync(join(root, path), "utf8")), ...numericPriceProblems(readFileSync(join(root, path), "utf8"))].some(problem => otherCompany(path, problem)), `${path}(${why}): 뺄 까닭이 없다`);
    assert.equal(otherCompany(path, `금액 글자 '${table.DOMAIN_PRODUCT_AMOUNT.toLocaleString("ko-KR")}원'`), false, "다른 상품 값은 빼지 않는다");
    assert.equal(value, table.HOMEPAGE_MAKE_PRODUCT_AMOUNT, `${path}: 우리 값이 바뀌었으면 이 줄을 지운다`);
  }
  assert.equal(otherCompany("app/plan/PlanGate.tsx", "금액 글자 '99,000원'"), false, "목록에 없는 화면은 그대로 잡는다");
});
rule("a-3) app · components · lib 모든 폴더(lib/plan-builder 포함) — 우리 상품 값과 같은 숫자 상수가 없다(값은 가격표 상수로)", () => {
  const targets = files.filter(path => path !== "lib/payments/domain.ts" && !NUMERIC_SAMPLE_ALLOWLIST.has(path) && !isSampleData(path));
  assert.ok(targets.length > 1000 && targets.includes("app/plan/PlanGate.tsx") && targets.includes("lib/plan-builder/financials.ts"), `대상 ${targets.length}`);
  /* 허용 목록은 실제로 걸리는 파일만 — 안 걸리는 파일을 두면 뜻 없는 예외가 쌓인다 */
  for (const [path] of NUMERIC_SAMPLE_ALLOWLIST) assert.ok(numericPriceProblems(readFileSync(join(root, path), "utf8")).length > 0, `${path}: 허용 목록에 둘 까닭이 없다(걸리는 숫자 없음)`);
  const problems = targets.flatMap(path => numericPriceProblems(readFileSync(join(root, path), "utf8")).filter(problem => !otherCompany(path, problem)).map(problem => `${path}: ${problem}`));
  assert.deepEqual(problems, [], "상품 값 숫자는 lib/payments/domain.ts 상수로");
});

/*
 * f-2) 화면 파일(app · components)은 변수 이름과 상관없이 — 금액을 그리는 자리(won(…) · …toLocaleString(…)) 바로 뒤에 조사를 글자로 붙이지 않는다.
 * '…toLocaleString()}원' 다음의 조사는 '원'에 맞는 것(을 · 이 · 은 · 으로)만.
 */
const SCREEN_PARTICLE = /\{[^{}]*(?:\bwon|Won|toLocaleString)\([^{}]*\)[^{}]*\}(으로|를|을|가|이|는|은|로)|toLocaleString\([^)]*\)\}?원(를|가|는|로(?!그))/g;
rule("f-2) 검사기 스스로 확인 — 이름이 무엇이든 금액 뒤 조사 글자를 잡는다", () => {
  assert.equal([..."<p>{won(price)}를 더해</p>".matchAll(SCREEN_PARTICLE)].length, 1);
  assert.equal([..."<p>{fee.toLocaleString(\"ko-KR\")}원를 더해</p>".matchAll(SCREEN_PARTICLE)].length, 1);
  assert.equal([..."<p>{withEul(won(price))} 더해 · {fee.toLocaleString(\"ko-KR\")}원을 · {n.toLocaleString()}원으로</p>".matchAll(SCREEN_PARTICLE)].length, 0);
});
rule("f-2) 화면 파일 — 금액 바로 뒤 조사 글자 없음", () => {
  const problems = files.filter(path => /^(app|components)\//.test(path)).flatMap(path => [...stripComments(readFileSync(join(root, path), "utf8")).matchAll(SCREEN_PARTICLE)].map(match => `${path}: '${match[0]}'`));
  assert.deepEqual(problems, [], "lib/josa.ts 받침 함수로 붙인다");
});

/* ── 실제로 그려지는 글 ── */
const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
const tableValues = Object.values(table).filter((value): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1000);
const allowedAmounts = new Set<number>([
  ...tableValues,
  Math.floor((table.DOMAIN_PRODUCT_AMOUNT * 9) / 12), // 도메인 환불 예시(3개월 사용 → 9개월분)
  Math.floor((table.TOKEN_PACK_AMOUNT * 120_000) / table.TOKEN_PACK_TOKENS), // 토큰 환불 예시(20만 중 12만 남음)
]);
function amountsIn(text: string): number[] {
  return [...text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)\s*원/g)].map(match => Number(match[1].replaceAll(",", ""))).filter(value => value >= 1000);
}
const LEGAL_TYPES: LegalDocumentType[] = ["business", "terms", "refund", "privacy", "ai"];
const rendered: Array<[string, string]> = [
  ...LEGAL_TYPES.flatMap(type => [false, true].map(inApp => {
    const doc = createLegalDocument(type, defaultPlatformLegalSettings, { inApp });
    return [`법적 문서 ${type}${inApp ? "(앱)" : ""}`, [doc.summary ?? "", ...doc.sections.flatMap(section => [section.title, ...(section.paragraphs ?? []), ...(section.items ?? [])])].join("\n")] as [string, string];
  })),
  ...supportFaqCategories.flatMap(category => category.items.flatMap(item => [false, true].flatMap(inApp => [false, true].map(onSale => [`FAQ ${item.id}${inApp ? "(앱)" : ""}${onSale ? "(제작 · 관리 판매 뒤)" : ""}`, `${item.question}\n${faqAnswer(item, inApp, onSale)}`] as [string, string])))),
  ["상담 지식", supportKnowledgeText("", { onSale: false })],
  ["상담 지식(제작 · 관리 판매 뒤)", supportKnowledgeText("", { onSale: true })],
];

rule(`c) 그려지는 약관 · 사업자 정보 · 환불 기준 · FAQ ${rendered.length}개 — 모든 'N원'이 가격표 값이고, 정가 · 할인 · 묶음 표시가 없다`, () => {
  const strays = rendered.flatMap(([label, text]) => amountsIn(text).filter(value => !allowedAmounts.has(value)).map(value => `${label}: ${won(value)}`));
  assert.deepEqual(strays, [], "가격표에 없는 금액");
  for (const [label, text] of rendered) assert.ok(!LIST_PRICE.test(text), `${label}: 정가·할인 표시 '${text.match(LIST_PRICE)?.[0]}'`);
  for (const [label, text] of rendered) assert.ok(!/묶음으로|홈페이지 상품|홈페이지만 [0-9]/.test(text), `${label}: 판매를 마친 묶음 · 홈페이지 상품을 말한다`);
  const terms = rendered.find(([label]) => label === "법적 문서 terms")![1];
  assert.ok(terms.includes(`하루 ${table.PLAN_FREE_DAILY_LIMIT}편까지`), "약관에 사업계획서 무료 · 하루 편수");
  assert.ok(terms.includes(won(table.DOMAIN_PRODUCT_AMOUNT)) && terms.includes(won(table.DOMAIN_PURCHASE_PRODUCT_AMOUNT)), "약관에 도메인 가격");
  assert.ok(terms.includes(`하루 ${table.HOMEPAGE_AI_FILL_DAILY_LIMIT}회`), "약관에 홈페이지 무료 · AI 채우기 하루 상한");
  const price = rendered.find(([label]) => label === "FAQ pay-price")![1];
  assert.ok(price.includes(won(table.DOMAIN_PRODUCT_AMOUNT)) && price.includes(`하루 ${table.PLAN_FREE_DAILY_LIMIT}편`) && price.includes("무료"), "FAQ 가격 답");
  /* 옛 홈페이지 값과 같은 19,000원은 홈페이지 관리(2026-12-28)의 값으로만 — 상품 이름이 바로 앞에 붙은 그 줄을 빼면 옛 값은 하나도 없다 */
  const carePrice = `${table.HOMEPAGE_CARE_PRODUCT_NAME}: ${won(table.HOMEPAGE_CARE_PRODUCT_AMOUNT)}`, careLine = carePrice.replace(":", "");
  assert.ok(terms.includes(carePrice) && terms.includes(`${table.HOMEPAGE_MAKE_PRODUCT_NAME}: ${won(table.HOMEPAGE_MAKE_PRODUCT_AMOUNT)}`), "약관에 홈페이지 제작 · 홈페이지 관리 가격");
  for (const [label, text] of rendered) for (const old of OLD_PRICES) assert.ok(!text.replaceAll(carePrice, "").replaceAll(careLine, "").includes(won(old)), `${label}: 옛 가격 ${won(old)}`);
});

rule("d) 가격표 모양 — 정가 상수 없음 · 묶음/홈페이지 단독은 팔지 않음 · 하루 상한 한 상수 · 도메인 구매 = 연결 + 첫해 등록비", () => {
  assert.ok(!Object.keys(table).some(key => /LIST|ORIGINAL|REGULAR|DISCOUNT/.test(key)), "정가·할인 상수를 두지 않는다");
  assert.ok(!("HOMEPAGE_PRODUCT_AMOUNT" in table) && !("BUNDLE_PRODUCT_AMOUNT" in table), "홈페이지 · 묶음 가격 상수는 없다(홈페이지 무료)");
  assert.deepEqual([...SELLABLE_PRODUCTS].sort(), ["domain", "domain-purchase", "homepage-care", "homepage-make"], "사업계획서는 팔지 않는다(2026-12-27 무료)");
  assert.ok(!("IAP_PRODUCT_IDS" in iapProducts), "앱에서 새로 파는 상품이 없다");
  for (const key of ["PLAN_FREE_DAILY_LIMIT", "PLAN_FREE_DAILY_TOTAL", "PLAN_EXTRA_DAILY_LIMIT", "PLAN_EXTRA_DAILY_TOTAL"] as const) assert.ok(Number.isInteger(table[key]) && table[key] > 0, key);
  assert.ok(Number.isInteger(table.HOMEPAGE_AI_FILL_DAILY_LIMIT) && table.HOMEPAGE_AI_FILL_DAILY_LIMIT > 0);
  assert.equal(table.DOMAIN_PURCHASE_PRODUCT_AMOUNT, table.DOMAIN_PRODUCT_AMOUNT + table.DOMAIN_PURCHASE_REGISTRATION_AMOUNT);
  assert.equal(productAmount("homepage-make"), table.HOMEPAGE_MAKE_PRODUCT_AMOUNT);
  assert.equal(productAmount("homepage-care"), table.HOMEPAGE_CARE_PRODUCT_AMOUNT);
  assert.equal(table.HOMEPAGE_MAKE_ADDRESS_AMOUNT, table.DOMAIN_PURCHASE_PRODUCT_AMOUNT, "주소 1년 몫 = 2년째 갱신 값");
  assert.equal(productAmount("domain"), table.DOMAIN_PRODUCT_AMOUNT);
  assert.equal(productAmount("domain-purchase"), table.DOMAIN_PURCHASE_PRODUCT_AMOUNT);
});

rule("e) 홈페이지 AI 채우기는 가격표의 하루 상한으로 센다 — 라우트가 상수를 쓰고, 한국 날짜 0시부터 센다", () => {
  const route = readFileSync(join(root, "app/api/projects/[projectId]/landing/ai-fill/route.ts"), "utf8");
  assert.ok(route.includes("HOMEPAGE_AI_FILL_DAILY_LIMIT") && route.includes('reserveDailyUsage("landing-ai-fill", identity.hash, limit)'), "하루 상한 · 손님 단위 · AI 전에 자리 잡기");
  assert.ok(route.indexOf("reserveDailyUsage(") < route.indexOf("completeJson("), "AI 를 부르기 전에 자리를 잡는다");
  assert.match(route, /withDailySlot\(slot, async \(markSpent\)/, "AI 를 부르기 전에 끝날 때만 자리를 돌려준다");
  assert.ok(!/FILLS_FOR_(EDITORS|PREVIEW)\s*=/.test(route), "예전 홈페이지마다 평생 횟수는 없앴다");
});

rule("e-2) 한국 날짜 0시 — 한국 23:30 이면 그날 0시, 0:10 이면 새 날", () => {
  assert.equal(kstDayStartIso(Date.parse("2026-12-05T14:30:00Z")), "2026-12-04T15:00:00.000Z"); // 한국 12-05 23:30
  assert.equal(kstDayStartIso(Date.parse("2026-12-05T15:10:00Z")), "2026-12-05T15:00:00.000Z"); // 한국 12-06 00:10
});

/*
 * f) 가격 값 뒤 조사는 받침 함수로 — '20,000원를'처럼 값 뒤에 조사를 글자로 붙이지 않는다(독립 검토 2026-12-05).
 * 값이 바뀌어 끝 글자가 달라져도 맞게, lib/josa.ts(withEul · withIeyo · withRo …)로 붙인다.
 */
const PARTICLE_AFTER_PRICE = /\$?\{[^{}]*_AMOUNT[^{}]*\}(으로|를|을|가|이|는|은|로)/g;
rule("f) 검사기 스스로 확인 — 가격 값 뒤 조사 글자를 잡는다", () => {
  assert.equal([..."첫해 등록비 ${won(DOMAIN_PURCHASE_REGISTRATION_AMOUNT)}를 더해".matchAll(PARTICLE_AFTER_PRICE)].length, 1);
  assert.equal([..."<p>{won(PACKAGE_AMOUNT)}이에요</p>".matchAll(PARTICLE_AFTER_PRICE)].length, 1);
  assert.equal([..."${withEul(won(DOMAIN_PURCHASE_REGISTRATION_AMOUNT))} 더해 · {won(PACKAGE_AMOUNT)}(부가세 포함)".matchAll(PARTICLE_AFTER_PRICE)].length, 0);
});
rule("f) 모든 파일 — 가격 값 뒤에 조사를 글자로 붙이지 않는다", () => {
  const problems = files.flatMap(path => [...stripComments(readFileSync(join(root, path), "utf8")).matchAll(PARTICLE_AFTER_PRICE)].map(match => `${path}: '${match[0]}'`));
  assert.deepEqual(problems, [], "lib/josa.ts 받침 함수로 붙인다");
  /* 등록비는 정해 둔 값(DOMAIN_PURCHASE_REGISTRATION_AMOUNT)이라 '실제'라고 부르지 않는다 — '주소 첫해 등록비' */
  const sayReal = files.filter(path => /실제\s*(첫해\s*)?등록비/.test(stripComments(readFileSync(join(root, path), "utf8"))));
  assert.deepEqual(sayReal, [], "'실제 등록비' 표현");
  for (const [label, text] of rendered) assert.ok(!/\d원(를|가|는|로)(?![가-힣]*원)/.test(text), `${label}: 받침 틀린 조사 '${text.match(/\d원(를|가|는|로)/)?.[0]}'`);
});


/* g) 홈페이지는 무료 — 막힘 안내 · 단계 잠금이 계획서 완성(결제)을 요구하지 않고, 약관도 '결제한 홈페이지'라 말하지 않는다(독립 검토 2026-12-05 3차) */
rule("g) 홈페이지 무료 — 계획서가 안 끝나도 대화를 마치면 홈페이지 칸이 열리고, 안내 · 약관이 결제를 암시하지 않는다", () => {
  const rail = readFileSync(join(root, "app/plan/BusinessRailTree.tsx"), "utf8");
  const homepageGuide = rail.match(/\n\s*homepage: \{ message: "([^"]+)"/)?.[1] ?? "";
  assert.ok(homepageGuide.includes("무료") && !/결제|계획서를 (완성|마쳐|끝)/.test(homepageGuide), `홈페이지 막힘 안내: ${homepageGuide}`);
  assert.match(rail, /step\.id === "care" \|\| step\.id === "launch" \|\| step\.id === "homepage" \? workspaceOpen/, "왼쪽 목차도 대화를 마치면 홈페이지를 연다");
  const studio = readFileSync(join(root, "lib/plan-builder/studio.ts"), "utf8");
  assert.match(studio, /if \(step === "homepage"\) return workspaceOpen \? null : step;/);
  const terms = rendered.filter(([label]) => label.startsWith("법적 문서")).map(([, text]) => text).join("\n");
  assert.ok(!terms.includes("결제한 홈페이지"), "약관이 '결제한 홈페이지'라 말한다");
});

/*
 * h) 홈페이지는 무료 — 손님이 읽는 글(코드의 문자열 · 화면 글)에 홈페이지를 결제와 묶는 말이 없다(독립 검토 2026-12-05 3차:
 *    소개 화면 휴대폰 속 예시 대화가 "고치고 공개하는 건 결제한 뒤에 해요"라고 말했다). 같은 문장 안에서 '홈페이지 · 고치고 공개'와
 *    '결제한 뒤 · 결제 후 · 결제해야 · 결제하면 열려 · 결제가 필요'가 함께 나오면 실패. 판매를 마친 예전 주문을 설명하는 서버 주석은 대상이 아니다(주석 제외).
 */
const HOMEPAGE_WORD = /홈페이지|고치고 공개|공개하는 건|편집·공개|수정·공개/;
const PAY_GATE = /결제한 뒤|결제 후|결제해야|결제하면 열려|결제가 필요|결제하고 (공개|고치)|결제 전에는 (공개|고칠)/;
function customerSentences(code: string): string[] {
  const body = stripComments(code);
  const texts = [...body.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`|>([^<>{}]*[가-힣][^<>{}]*)</g)].map(match => match[1] ?? match[2] ?? match[3] ?? match[4] ?? "");
  return texts.flatMap(text => text.split(/(?<=[.!?。])\s+|\n/)).filter(sentence => /[가-힣]/.test(sentence));
}
function homepagePayGate(code: string): string[] {
  return customerSentences(code).filter(sentence => HOMEPAGE_WORD.test(sentence) && PAY_GATE.test(sentence)).map(sentence => sentence.trim().slice(0, 90));
}
/* 홈페이지가 아닌 결제 상품(도메인 연결) 안내는 '결제가 끝나면 홈페이지 화면에서…'처럼 홈페이지 낱말이 같이 나와도 된다 — 문장에 도메인 낱말이 있으면 뺀다 */
const isDomainSentence = (sentence: string) => /도메인|www|CNAME|등록기관/.test(sentence);
rule("h) 검사기 스스로 확인 — 홈페이지를 결제와 묶는 문장을 잡는다", () => {
  assert.equal(homepagePayGate(`{ ai: ["초안은 먼저 무료로 보고, 고치고 공개하는 건 결제한 뒤에 해요."] }`).length, 1);
  assert.equal(homepagePayGate(`<p>홈페이지 편집·공개는 결제하면 열려요</p>`).length, 1);
  assert.equal(homepagePayGate(`const a = "홈페이지는 무료예요. 사업계획서는 결제 후 시작해요";`).length, 0, "다른 문장의 결제는 괜찮다");
});
rule("h) app · components · lib 손님 글 — 홈페이지를 결제와 묶지 않는다", () => {
  const problems = files.filter(path => !isSampleData(path)).flatMap(path => homepagePayGate(readFileSync(join(root, path), "utf8")).filter(sentence => !isDomainSentence(sentence)).map(sentence => `${path}: ${sentence}`));
  assert.deepEqual(problems, [], "홈페이지는 무료(2026-12-05)");
  for (const [label, text] of rendered) for (const sentence of text.split(/(?<=[.!?])\s+/)) assert.ok(!(HOMEPAGE_WORD.test(sentence) && PAY_GATE.test(sentence) && !isDomainSentence(sentence)), `${label}: ${sentence}`);
  const fileFaq = rendered.find(([label]) => label === "FAQ files-homepage")![1];
  assert.ok(/대화/.test(fileFaq) && !/사업계획서가 완성되면/.test(fileFaq), "홈페이지는 대화를 마치면(계획서 완성 전에도)");
});
console.log(`price-single-source: ${checks} rules ok`);
