import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CoachState } from "../lib/plan-builder/coach";
import type { IntakeState, IntakeValue } from "../lib/plan-builder/intake-types";
import type { ServerPlan } from "../lib/plan-builder/plan-server-store";
import { krPlanOutputs } from "./overseas-kr-fixtures";

/*
 * 해외 사업 일반 규칙 시험(2026-12-05 사장님: "해외에서 하는 사업도 열 수 있게, 다 품는 플랫폼") — PR 마다 돈다(scripts/reliability-tests.mts).
 *  1) 나라 자료표: 모든 나라 줄과 모든 사실 칸에 정부 공식 출처 주소(https)와 확인한 날이 있다. 확인 못 한 칸은 숫자 없이 'unknown'.
 *  2) 통화: 계획서에 보이는 금액의 통화는 사업 프로필의 나라 통화와 같다(다른 나라 통화 · 원이 섞이지 않는다).
 *  3) 한국: 나라 칸이 없는(=한국) 사업의 계획서 길은 스위치를 켜도 꺼도, 'KR' 을 억지로 넣어도 나라 칸을 넣기 전 main 과 글자까지 같다
 *     (기준: scripts/fixtures/overseas-kr-baseline.json — 손익표 · 돈 참고 문장 · 업종 자료 · 장마다 시스템/사용자 지시문).
 *  4) 나라 읽기 뼈대: AI 는 나라 코드와 근거 구절만, 코드는 근거 구절이 그 나라 지명이고 '~에서 가게를 연다'처럼 사업하는 곳으로 쓰였는지 본다.
 *     한국 지명 · 한국 판매 경로가 사업하는 곳이면 한국 그대로. 스위치 + 운영자만.
 *  5) 공개 저장 길(POST /api/plan/chat)은 나라를 받지 않는다 — 서버 안 읽기만 넣고, 저장 쪽 · 계획서 쓰는 쪽이 스위치 · 운영자 · 근거를 다시 본다.
 * 실제 AI 는 부르지 않는다(가짜 응답만).
 */
const AT = "2026-12-05T00:00:00.000Z";
const ENV = "OVERSEAS_BUSINESS";

async function main() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("overseas tests must not fetch"); };
  const originalEnv = process.env[ENV];
  try {
    const { COUNTRIES, COUNTRY_CODES, OFFICIAL_HOSTS, isOfficialUrl, LICENCE_TYPE_LABEL } = await import("../lib/overseas/countries");
    const { formatMoney, parseLocalAmount } = await import("../lib/overseas/money");
    const { overseasEnabled, overseasReaderAllowed } = await import("../lib/overseas/switch");
    const { cleanCountry, readCountry } = await import("../lib/overseas/country-reader");
    const access = await import("../lib/overseas/access");
    const plan = await import("../lib/overseas/plan");

    // ── 1) 나라 자료표: 출처와 확인한 날 ──
    const isDate = (value: string | undefined) => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
    // 확인한 날은 미래일 수 없다(시간대 차이로 하루 여유)
    const latest = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const checked = (value: string | undefined) => isDate(value) && value! <= latest;
    // 확인 못 한 칸에는 숫자 · 세율 · 금액을 적지 않는다(숫자가 보이면 확인한 값처럼 읽힌다)
    const noNumbers = (value: string | undefined) => !/[\d%$£¥₫₩€]/.test(value ?? "") && !/[일이삼사오육칠팔구십백천만억]\s*(?:원|달러|엔|위안|파운드)/.test(value ?? "");
    const unsure = /확인하지 못|확인 못/;
    assert.deepEqual([...COUNTRY_CODES].sort(), ["CN", "GB", "JP", "KR", "SG", "US", "VN"], "최소 지원 나라");
    const currencies = new Set<string>();
    for (const code of COUNTRY_CODES) {
      const row = COUNTRIES[code];
      assert.equal(row.code, code);
      assert.ok(isOfficialUrl(row.sourceUrl), `${code} 나라 줄 출처는 공식 https: ${row.sourceUrl}`);
      assert.ok(checked(row.asOf) && isDate(row.recheckBy) && row.recheckBy > row.asOf, `${code} 확인한 날(미래 아님) · 다시 확인할 날`);
      assert.ok(row.checkedBy.trim(), `${code} 누가 확인했는지`);
      assert.ok(!currencies.has(row.currency.code), `${code} 통화가 다른 나라와 겹치지 않는다`); currencies.add(row.currency.code);
      assert.ok(isOfficialUrl(row.registration.url), `${code} 등록 기관 공식 주소: ${row.registration.url}`);
      assert.ok(row.registration.authority.trim());
      const facts = [...row.registration.steps, ...Object.values(row.licences)];
      for (const fact of facts) {
        assert.ok(checked(fact.asOf), `${code} 사실 칸 확인한 날(미래 아님): ${fact.text}`);
        if (fact.status === "known") {
          assert.ok(isOfficialUrl(fact.sourceUrl) && fact.sourceName.trim(), `${code} known 칸은 공식 출처: ${fact.text}`);
          assert.ok(!unsure.test(fact.text), `${code} known 칸에 '확인하지 못했어요'가 없다(그 부분은 unknown 칸으로): ${fact.text}`);
        } else assert.ok(noNumbers(fact.text), `${code} 확인 못 한 칸에 숫자 · 세율 · 금액을 적지 않는다: ${fact.text}`);
      }
      assert.deepEqual(Object.keys(row.licences).sort(), Object.keys(LICENCE_TYPE_LABEL).sort(), `${code} 인허가 갈래가 모두 있다(모르면 unknown)`);
      assert.ok(row.taxes.length >= 1, `${code} 세금이 하나 이상`);
      for (const tax of row.taxes) {
        assert.ok(checked(tax.asOf), `${code} ${tax.id} 확인한 날(미래 아님)`);
        if (tax.status === "known") {
          assert.ok(typeof tax.rate === "number" && tax.rate > 0 && tax.rate < 100, `${code} ${tax.id} 표준 세율 숫자`);
          assert.ok(isOfficialUrl(tax.sourceUrl) && tax.sourceName?.trim(), `${code} ${tax.id} 공식 출처: ${tax.sourceUrl}`);
          assert.ok(!unsure.test(tax.note ?? ""), `${code} ${tax.id} known 세금 단서에 '확인하지 못했어요'가 없다: ${tax.note}`);
        } else {
          assert.equal(tax.rate, undefined, `${code} ${tax.id} 확인 못 한 세금은 세율이 없다`);
          assert.ok(noNumbers(tax.note), `${code} ${tax.id} 확인 못 한 세금 단서에 숫자 · 세율이 없다: ${tax.note}`);
        }
      }
    }
    assert.equal(isOfficialUrl("http://www.gov.uk/vat-rates"), false, "https 만");
    assert.equal(isOfficialUrl("https://www.thuvienphapluat.vn/x"), false, "상업 법령 사이트는 공식 출처가 아니다");
    assert.equal(isOfficialUrl("https://evilgov.uk/x"), false, "끝 글자만 같은 주소는 아니다");
    assert.ok(OFFICIAL_HOSTS.every(host => !host.includes("/")));
    // 사람이 읽은 값 몇 개 — 원문 숫자와 다르게 바뀌면 떨어진다(다시 확인하면 asOf 와 함께 고친다)
    const rates = Object.fromEntries(COUNTRY_CODES.flatMap(code => COUNTRIES[code].taxes.map(tax => [tax.id, tax.status === "known" ? tax.rate : "unknown"])));
    assert.deepEqual(rates, {
      "kr-vat": 10, "us-cit": 21, "us-sales": "unknown", "jp-consumption": 10, "jp-corp": 23.2, "cn-vat": 13, "cn-eit": 25,
      "vn-vat": 10, "vn-cit": 20, "sg-gst": 9, "sg-cit": 17, "gb-vat": 20, "gb-ct": 25,
    }, "표의 모든 세금 · 세율(새 세금을 넣거나 바꾸면 원문 확인 뒤 여기도 고친다)");
    // 낮춘 세율 단서 — 일본 중소법인처럼 영국 소규모 이익 세율도 적는다(원문: GOV.UK Corporation Tax rates)
    assert.match(COUNTRIES.GB.taxes.find(tax => tax.id === "gb-ct")!.note ?? "", /£50,000 이하.*19%/);
    assert.match(COUNTRIES.JP.taxes.find(tax => tax.id === "jp-corp")!.note ?? "", /15%/);
    // 줄여 쓴 주소(넘겨주기)가 아니라 최종 주소 — 2026-12-05 확인
    const allUrls = COUNTRY_CODES.flatMap(code => { const row = COUNTRIES[code]; return [row.sourceUrl, row.registration.url, ...row.registration.steps.map(step => step.status === "known" ? step.sourceUrl : ""), ...row.taxes.map(tax => tax.sourceUrl ?? ""), ...Object.values(row.licences).map(fact => fact.status === "known" ? fact.sourceUrl : "")]; }).filter(Boolean);
    for (const old of ["sba.gov/business-guide/", "acra.gov.sg/how-to-guides/setting-up-a-local-company"]) assert.ok(!allUrls.some(url => url.includes(old)), `넘겨주기 되는 옛 주소를 쓰지 않는다: ${old}`);

    // ── 2) 통화 쓰기 · 읽기 ──
    assert.equal(formatMoney(12500, "KRW"), "12,500원");
    assert.equal(formatMoney(-5000, "KRW"), "-5,000원");
    assert.equal(formatMoney(1234.5, "USD"), "$1,234.50");
    assert.equal(formatMoney(-4.5, "GBP"), "-£4.50");
    assert.equal(formatMoney(1500, "JPY"), "¥1,500");
    assert.equal(formatMoney(25000.5, "CNY"), "CN¥25,000.50");
    assert.equal(formatMoney(45000, "VND"), "45.000 ₫");
    assert.equal(formatMoney(7, "SGD"), "S$7.00");
    assert.equal(parseLocalAmount("5달러", "USD"), 5);
    assert.equal(parseLocalAmount("$4.50", "USD"), 4.5);
    assert.equal(parseLocalAmount("3천 달러", "USD"), 3000);
    assert.equal(parseLocalAmount("5만 동", "VND"), 50000);
    assert.equal(parseLocalAmount("1.250.000₫", "VND"), 1_250_000);
    assert.equal(parseLocalAmount("1,500円", "JPY"), 1500);
    assert.equal(parseLocalAmount("£2,000", "GBP"), 2000);
    // 원 금액은 다른 나라 통화로 읽지 않는다 — '9,000원'이 $9,000.00 이 되면 안 된다(확인 필요로 남는다)
    for (const code of ["USD", "JPY", "CNY", "VND", "SGD", "GBP"] as const) {
      for (const won of ["5만원", "9,000원", "12,000원", "5천 원", "₩8,400", "￦8,400", "KRW 5,000", "5000 KRW", "약 1만 원", "10000 won"]) assert.equal(parseLocalAmount(won, code), undefined, `${code}: '${won}' 은 원 금액`);
    }
    assert.equal(parseLocalAmount("12,000원", "KRW"), 12000, "한국 사업은 그대로");
    assert.equal(parseLocalAmount("1,5", "USD"), undefined, "쉼표는 세 자리 나눔일 때만");
    assert.equal(parseLocalAmount("1,50", "GBP"), undefined);
    assert.equal(parseLocalAmount("12,34,567", "USD"), undefined);
    assert.equal(parseLocalAmount("1,500", "USD"), 1500);
    assert.equal(parseLocalAmount("1,234.56", "USD"), 1234.56);
    assert.equal(parseLocalAmount("5달러", "JPY"), undefined, "다른 나라 통화는 읽지 않는다");
    assert.equal(parseLocalAmount("S$5", "USD"), undefined);
    assert.equal(parseLocalAmount("¥500", "CNY"), 500, "CN¥ 의 ¥ 는 위안으로");
    assert.equal(parseLocalAmount("CN¥500", "JPY"), undefined);
    assert.equal(parseLocalAmount("5~7달러", "USD"), 5, "범위는 적은 쪽");
    assert.equal(parseLocalAmount("모름", "USD"), undefined);

    // 나라 사업 고정 자료 — 손님이 그 나라 돈으로 직접 답한 값
    const { emptyCoach } = await import("../lib/plan-builder/coach-job");
    const { COACH_KEY, COACH_TYPES, coachContext } = await import("../lib/plan-builder/coach");
    const { INTAKE_KEY } = await import("../lib/plan-builder/intake-types");
    const { createIntake, applyIntakeAnswer, planFinancialReference } = await import("../lib/plan-builder/intake-core");
    const { intakeFinancialTable } = await import("../lib/plan-builder/section-service");
    const { chaptersForType, financialTableOwner } = await import("../lib/plan-builder/blueprint");
    const { buildUserPrompt, sectionSystemPrompt } = await import("../lib/plan-builder/section-generator");
    const { intakeCommandSchema } = await import("../lib/plan-builder/intake-command");
    let serial = 0;
    const make = (country: string, industry: string, business: string, fields: Array<[string, string, ("user" | "proposal")?]>) => {
      const coach: CoachState = emptyCoach();
      coach.stage = "startup"; coach.business.stage = "사업 기획";
      const intake: IntakeState = createIntake(coach, "startup", AT);
      const p: ServerPlan = { id: `ov-${country}`, title: business, planType: COACH_TYPES.startup, createdAt: AT, updatedAt: AT, sections: {}, answers: { [COACH_KEY]: { state: coach }, [INTAKE_KEY]: { state: intake } } };
      for (const [questionId, value] of [["industry", industry], ["business", business]] as Array<[string, IntakeValue]>) {
        applyIntakeAnswer(p, coach, intake, { action: "answer", revision: coach.revision, requestId: `00000000-0000-4000-9000-${String(++serial).padStart(12, "0")}`, questionId, value }, AT);
      }
      coach.fields = coach.fields.filter(field => !fields.some(([key]) => key === field.key));
      for (const [key, value, basis = "user"] of fields) coach.fields.push({ key, value, basis, quote: value, messageId: "m-test" } as CoachState["fields"][number]);
      Object.assign(intake, { country, countryQuote: business, countryBy: "fixture-operator" });
      return { plan: p, coach, intake };
    };
    const samples = {
      US: make("US", "food_beverage", "뉴욕에서 1인 베이글 가게", [["price", "$6.50"], ["unitCost", "$2"], ["cost", "$4,500"], ["capacity", "대표자 혼자 / 하루 80개"]]),
      JP: make("JP", "retail_commerce", "도쿄에서 한국 화장품 온라인 쇼핑몰", [["price", "2,800円"], ["unitCost", "1,200円"], ["cost", "80,000円"], ["capacity", "대표자 혼자 / 하루 20개"]]),
      CN: make("CN", "local_service", "상하이 한국어 과외", [["price", "300위안"], ["unitCost", "20위안"], ["cost", "3,000위안"], ["capacity", "대표자 혼자 / 일주일 15명"]]),
      VN: make("VN", "food_beverage", "호치민에서 카페", [["price", "45,000동"], ["unitCost", "15,000동"], ["cost", "25,000,000동"], ["capacity", "대표자 혼자 / 하루 60잔"]]),
      SG: make("SG", "local_service", "싱가포르 네일샵", [["price", "S$55"], ["unitCost", "S$8"], ["cost", "S$3,200"], ["capacity", "대표자 혼자 / 하루 6명"]]),
      GB: make("GB", "food_beverage", "런던 김밥 도시락", [["price", "£7.50"], ["unitCost", "£2.40"], ["cost", "£2,800"], ["capacity", "대표자 혼자 / 하루 50개"]]),
    } as const;
    const symbols: Record<string, RegExp> = { USD: /(?<![A-Z])\$\d|US\$/, JPY: /(?<!CN)¥\d/, CNY: /CN¥\d/, VND: /\d ₫/, SGD: /S\$\d/, GBP: /£\d/ };
    // 원 금액 찾기 — '9,000원' · '(약 1만 원)' · '₩8,400 ($6.00)' · 'KRW 5,000' 모두
    const wonAmount = /₩|￦|KRW\s*\d|\d[\d,.]*\s*KRW|\d[\d,.]*\s*(?:[천만억]\s*)?원|[일이삼사오육칠팔구십백천만억]\s*원(?![가-힣])/;
    for (const sample of ["9,000원", "(약 1만 원)", "₩8,400 ($6.00)", "KRW 5,000", "월 300만원", "삼만 원"]) assert.ok(wonAmount.test(sample), `원 금액 찾기: ${sample}`);
    for (const sample of ["$6.00", "원문", "공식 원문으로 확인", "45.000 ₫", "원(KRW)으로 바꾸지 않습니다"]) assert.ok(!wonAmount.test(sample), `원 금액이 아님: ${sample}`);

    process.env[ENV] = "1";
    for (const [code, sample] of Object.entries(samples)) {
      const row = COUNTRIES[code as keyof typeof COUNTRIES];
      const owner = financialTableOwner(sample.plan.planType)!;
      const table = intakeFinancialTable(sample.plan, sample.coach, owner)!;
      const reference = planFinancialReference(sample.coach, sample.plan.answers);
      const licenceType = plan.licenceTypeFor(sample.intake.sector, sample.coach);
      for (const [what, text] of [["돈 표", table], ["돈 참고", reference], ["장 지시 자료", plan.countryContextBlock(row, licenceType)], ["실행 장 표", plan.countryRegulationMarkdown(row, licenceType, "2026-12-05")]] as const) {
        assert.ok(!wonAmount.test(text), `${code} ${what}에 원 금액이 없다:\n${text}`);
        if (what === "장 지시 자료" || what === "실행 장 표") continue;
        assert.ok(symbols[row.currency.code]!.test(text), `${code} ${what}에 ${row.currency.code} 금액이 있다:\n${text}`);
        assert.ok(!wonAmount.test(text), `${code} ${what}에 원 금액이 없다:\n${text}`);
        for (const [other, pattern] of Object.entries(symbols)) if (other !== row.currency.code) assert.ok(!pattern.test(text), `${code} ${what}에 다른 통화(${other})가 없다:\n${text}`);
        assert.ok(!/부가세|간이과세|홈택스/.test(text), `${code} ${what}에 한국 세금 말이 없다`);
        assert.ok(text.includes(`(${row.currency.code})`), `${code} ${what}에 통화 이름`);
      }
      assert.ok(!table.includes("```"), `${code} 원 단위 그래프는 붙이지 않는다`);
      // 계산은 코드 — 본전 판매량이 식과 같다
      const money = plan.overseasMoney(sample.coach, row);
      const breakEven = Math.ceil(money.cost! / (money.price! - money.unitCost!));
      assert.ok(table.includes(`월 ${breakEven.toLocaleString("ko-KR")}건`), `${code} 본전 ${breakEven}건`);
    }
    // 업종 기준값 · AI 짐작(proposal)은 원 단위라 해외 계산에 쓰지 않는다 — 숫자 없이 '확인 필요'
    const drafted = make("US", "food_beverage", "LA 도시락", [["price", "9,000원", "proposal"], ["unitCost", "$3"], ["cost", "$2,000"]]);
    const draftedTable = intakeFinancialTable(drafted.plan, drafted.coach, financialTableOwner(drafted.plan.planType)!)!;
    assert.match(draftedTable, /판매가\(확인 필요\)/);
    assert.ok(!wonAmount.test(draftedTable) && !/\$\d/.test(draftedTable), "값이 모자라면 금액을 만들지 않는다");
    // 손님이 원으로 답한 값도 그 나라 돈으로 읽지 않는다 — '9,000원'이 $9,000.00 이 되지 않고 확인 필요
    const wonAnswered = make("US", "food_beverage", "LA 도시락", [["price", "9,000원"], ["unitCost", "₩3,000"], ["cost", "200만원"]]);
    const wonTable = intakeFinancialTable(wonAnswered.plan, wonAnswered.coach, financialTableOwner(wonAnswered.plan.planType)!)!;
    assert.match(wonTable, /판매가, 한 건당 비용, 월 고정비\(확인 필요\)/);
    assert.ok(!/\$\d/.test(wonTable) && !/\$\d/.test(planFinancialReference(wonAnswered.coach, wonAnswered.plan.answers)), "원 금액으로 달러 계산을 만들지 않는다");

    // 장 지시문 · 실행 장 표 — 나라 자료표에서만
    const vn = samples.VN, vnRow = COUNTRIES.VN;
    const licence = plan.licenceTypeFor(vn.intake.sector, vn.coach);
    assert.equal(licence, "food");
    assert.equal(plan.licenceTypeFor("retail_commerce", samples.JP.coach), "online-sales");
    const context = plan.countryContextBlock(vnRow, licence);
    for (const tax of vnRow.taxes.filter(item => item.status === "known")) assert.ok(context.includes(`${tax.rate}%`) && context.includes(tax.sourceUrl!), `지시 자료에 ${tax.id} 세율 · 출처`);
    assert.match(context, /한국의 부가세 · 간이과세 · 사업자등록 · 홈택스/);
    assert.match(context, /확인 필요 — 식품 안전/, "확인 못 한 인허가는 '확인 필요'");
    const keys = new Set(chaptersForType(vn.plan.planType).flatMap(c => c.sections.map(s => `${c.id}/${s.id}`)));
    const owner = plan.regulationOwner(keys);
    assert.ok(owner === "summary/roadmap" || owner === "summary/executive");
    const regulation = plan.countryRegulationMarkdown(vnRow, licence, "2026-12-05");
    for (const tax of vnRow.taxes) if (tax.status === "known") assert.ok(regulation.includes(tax.sourceUrl!) && regulation.includes(`${tax.rate}%`));
    for (const step of vnRow.registration.steps) if (step.status === "known") assert.ok(regulation.includes(step.sourceUrl));
    assert.ok(!/홈택스|간이과세|시 · 군 · 구청/.test(regulation), "베트남 표에 한국 절차가 없다");
    assert.match(regulation, /대신 눌러 신청하지 않습니다/, "실행은 안내만(외국 정부 누리집 자동화 없음)");
    assert.match(plan.countryRegulationMarkdown(COUNTRIES.GB, "food", "2026-12-05"), /사무실 주소 찾기/, "해외 법인 설립 대행 비교로 연결");
    assert.match(plan.countryRegulationMarkdown(vnRow, licence, "2027-02-01"), /다시 확인 필요/, "다시 확인할 날이 지나면 표시");
    const section = chaptersForType(vn.plan.planType).flatMap(chapter => chapter.sections.map(s => ({ chapter, section: s }))).find(item => `${item.chapter.id}/${item.section.id}` === "strategy/price")!;
    const prompt = buildUserPrompt({ ...section, answers: {}, planType: vn.plan.planType, business: vn.coach.business, coachContext: coachContext(vn.coach, planFinancialReference(vn.coach, vn.plan.answers)), countryContext: context });
    assert.match(prompt, /<country role="사업하는 나라[^"]*">\n이 사업은 베트남에서 합니다/);
    assert.equal(plan.withCountryBlock("본문", undefined), "본문");
    assert.equal(plan.withCountryBlock("본문", "## 표"), "본문\n\n## 표");

    // 스위치를 끄면 나라 칸이 있어도 예전 길(한국 돈 장)
    delete process.env[ENV];
    assert.equal(plan.planCountry(vn.plan.answers), null);
    assert.ok(/\d원/.test(planFinancialReference(vn.coach, vn.plan.answers)) || !/₫/.test(planFinancialReference(vn.coach, vn.plan.answers)), "스위치가 꺼지면 해외 계산을 쓰지 않는다");

    // ── 3) 한국 사업: 나라 칸을 넣기 전 main 과 글자까지 같다 ──
    const baseline = JSON.parse(readFileSync(new URL("./fixtures/overseas-kr-baseline.json", import.meta.url), "utf8"));
    for (const [label, env, stored] of [["스위치 꺼짐", undefined, undefined], ["스위치 켜짐", "1", undefined], ["스위치 켜짐 + 'KR' 저장", "1", "KR"]] as const) {
      if (env) process.env[ENV] = env; else delete process.env[ENV];
      const now = await krPlanOutputs({ storedCountry: stored, countryContext: (p) => { const row = plan.planCountry(p.answers); return row ? plan.countryContextBlock(row, "other") : undefined; } });
      assert.deepEqual(now, baseline, `한국 계획서 길이 main 과 같다(${label})`);
    }
    // 반대로 나라를 넣으면(운영자 확인 표시 포함 · 스위치 켜짐) 같은 사업의 돈 표 · 돈 참고 · 장마다 지시문이 모두 달라진다 — 나라 칸이 실제로 쓰인다
    process.env[ENV] = "1";
    const withCountry = await krPlanOutputs({ storedCountry: "VN", countryContext: (p) => { const row = plan.planCountry(p.answers); return row ? plan.countryContextBlock(row, "other") : undefined; } });
    for (const name of ["nail", "candle", "lunch"] as const) {
      assert.notEqual(withCountry[name].table, baseline[name].table, `${name}: 나라를 넣으면 돈 표가 바뀐다`);
      assert.notEqual(withCountry[name].reference, baseline[name].reference, `${name}: 돈 참고가 바뀐다`);
      for (const key of Object.keys(baseline[name].prompts)) assert.notEqual(withCountry[name].prompts[key], baseline[name].prompts[key], `${name} ${key}: 장 지시문이 바뀐다`);
      assert.ok(withCountry[name].table.includes("(VND)"), `${name}: 동으로 계산`);
    }
    // 운영자 확인 표시(countryBy)가 없는 나라 칸은 쓰지 않는다 — 저장 길을 거치지 않은 값
    const unverified = structuredClone(samples.VN.plan.answers);
    delete ((unverified[INTAKE_KEY] as { state: { countryBy?: string } }).state).countryBy;
    assert.equal(plan.planCountry(unverified), null, "운영자 확인 표시가 없으면 한국 길");

    // ── 4) 나라 읽기 뼈대 ──
    const text = "호치민에서 한국식 카페를 열고 싶어요";
    assert.deepEqual(cleanCountry({ country: "VN", countryQuote: "호치민에서" }, text), { code: "VN", quote: "호치민에서" });
    assert.equal(cleanCountry({ country: "VN", countryQuote: "하노이에서" }, text), null, "근거 구절이 원문에 없으면 버린다");
    assert.equal(cleanCountry({ country: "TH", countryQuote: "호치민에서" }, text), null, "지원 안 하는 나라");
    assert.equal(cleanCountry({ country: "KR", countryQuote: "호치민에서" }, text), null, "한국은 저장하지 않는다(기본값)");
    assert.equal(cleanCountry({ country: "none", countryQuote: "" }, "망원동 도시락"), null);
    assert.equal(cleanCountry(null, text), null);
    // 근거 구절이 원문에 있다는 것만으로는 안 된다 — 그 나라 지명이 '사업하는 곳'으로 쓰였어야 한다. 한국 지명 · 한국 판매 경로가 있으면 한국 그대로
    const spoofed: Array<[string, string, string]> = [
      ["서울 망원동에서 카페를 열고 싶어요", "VN", "카페"],
      ["서울 망원동에서 카페를 열고 싶어요", "VN", "서울"],
      ["서울 망원동에서 카페를 열고 싶어요", "VN", "망원동에서"],
      ["베트남 쌀국수 가게 in 서울", "VN", "베트남"],
      ["베트남 쌀국수 가게 in 서울", "VN", "베트남 쌀국수"],
      ["미국식 버거 가게를 홍대에 열 거예요", "US", "미국"],
      ["미국식 버거 가게를 홍대에 열 거예요", "US", "미국식"],
      ["일본에서 수입한 그릇을 스마트스토어에서 팔아요", "JP", "일본에서"],
      ["일본에서 직구한 그릇을 팔아요", "JP", "일본에서"],
      ["런던베이글 같은 빵집을 성수동에", "GB", "런던"],
      ["도쿄에서 배운 라멘으로 홍대에 가게를 열어요", "JP", "도쿄에서"],
      ["중국에서 들여온 원단으로 옷을 만들어 쿠팡에서 팔아요", "CN", "중국에서"],
      ["하노이에 여행 갔다가 먹은 반미를 망원동에서 팔고 싶어요", "VN", "하노이에"],
      ["뉴욕에서 온 친구와 연남동에 카페를 열어요", "US", "뉴욕에서"],
      ["싱가포르에 수출하는 김치를 스마트스토어에서 팔아요", "SG", "싱가포르에"],
      ["호치민에서 카페를 열고 싶어요", "JP", "호치민에서"],
    ];
    for (const [sentence, code, quote] of spoofed) assert.equal(cleanCountry({ country: code, countryQuote: quote }, sentence), null, `한국 사업으로 둔다: ${sentence} / ${code} '${quote}'`);
    const truePositives: Array<[string, string, string]> = [
      ["호치민에서 카페를 열고 싶어요", "VN", "호치민에서"],
      [text, "VN", "호치민에서"],
      ["하노이에 한식당을 차리려고요", "VN", "하노이에"],
      ["도쿄에서 라멘 가게를 창업할 거예요", "JP", "도쿄에서"],
      ["뉴욕에서 1인 베이글 가게", "US", "뉴욕에서"],
      ["상하이에서 한국어 과외 사업을 해요", "CN", "상하이에서"],
      ["싱가포르에 네일샵을 열 거예요", "SG", "싱가포르에"],
      ["런던에서 김밥 도시락 가게를 하고 싶어요", "GB", "런던에서"],
      ["서울에서 일하다가 하노이에서 한식당을 열려고 해요", "VN", "하노이에서"],
      ["I want to open a cafe in Hanoi", "VN", "in Hanoi"],
    ];
    for (const [sentence, code, quote] of truePositives) assert.deepEqual(cleanCountry({ country: code, countryQuote: quote }, sentence), { code, quote }, `해외 사업으로 읽는다: ${sentence}`);
    const fake = (answer: Record<string, unknown> | null) => async (_config: unknown, params: { system: string; user: string }) => { assert.match(params.system, /사업을 어느 나라에서 하는지만/); assert.ok(params.user.includes(text)); return answer; };
    const config = { provider: "anthropic", apiKey: "fixture-not-a-key", model: "fixture" } as const;
    assert.deepEqual(await readCountry(config, text, { run: fake({ country: "VN", countryQuote: "호치민에서" }) }), { code: "VN", quote: "호치민에서" });
    assert.equal(await readCountry(config, text, { run: fake(null) }), null, "AI 실패면 나라 칸 없음(한국)");
    assert.equal(await readCountry(config, text, { run: async () => { throw new Error("boom"); } }), null);
    // 스위치 + 운영자만
    assert.equal(overseasEnabled({}), false, "기본 꺼짐");
    assert.equal(overseasEnabled({ [ENV]: "1" }), true);
    assert.equal(overseasReaderAllowed({ operator: true }, {}), false);
    assert.equal(overseasReaderAllowed({ operator: false }, { [ENV]: "1" }), false, "운영자만");
    assert.equal(overseasReaderAllowed({ operator: true }, { [ENV]: "1" }), true);
    // ── 5) public command cannot set country — 공개 저장 길은 나라를 받지 않는다(어떤 나라든) ──
    const base = { action: "understand", requestId: "00000000-0000-4000-8000-000000000001", revision: 0 };
    for (const country of [{ code: "US", quote: "anything" }, { code: "VN", quote: "호치민에서" }, { code: "KR", quote: "서울" }]) {
      assert.equal(intakeCommandSchema.safeParse({ ...base, country }).success, false, `공개 명령에 country(${country.code})를 실을 수 없다`);
    }
    for (const field of ["countryBy", "countryQuote"]) assert.equal(intakeCommandSchema.safeParse({ ...base, [field]: "x" }).success, false);
    // 실제 저장 함수 — 명령에 실어 보내면 거절, 서버 안 읽기(options.country)는 스위치 · 운영자 · 계정 짝 · 근거를 저장 쪽이 다시 본다
    process.env.AUTH_PROJECT_SECRET ??= "fixture-project-secret-for-overseas-tests";
    const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
    const { hashIdentityToken, userProjectToken } = await import("../lib/identity-tokens");
    const operatorEmail = "rena35200@gmail.com";
    const sentence = "호치민에서 한국식 카페를 열고 싶어요";
    const freshPlan = async (owner: string) => {
      let result = await saveIntakeCommand(owner, { action: "start", mode: "startup", revision: 0, requestId: crypto.randomUUID() });
      result = await saveIntakeCommand(owner, { action: "answer", planId: result.plan.id, revision: result.snapshot.coach.revision, requestId: crypto.randomUUID(), questionId: "business", value: sentence });
      return result;
    };
    const understand = (owner: string, result: Awaited<ReturnType<typeof freshPlan>>, extra: Record<string, unknown> = {}, options: Parameters<typeof saveIntakeCommand>[2] = {}) =>
      saveIntakeCommand(owner, { action: "understand", planId: result.plan.id, revision: result.snapshot.coach.revision, requestId: crypto.randomUUID(), understood: [], guessed: [], ...extra } as never, options);
    const storedCountry = (result: { snapshot: { intake: unknown } }) => (result.snapshot.intake as { country?: string }).country;
    const userId = "00000000-0000-4000-8000-0000000000aa";
    const operatorOwner = hashIdentityToken(userProjectToken(userId));
    const read = { code: "VN" as const, quote: "호치민에서" };
    for (const [label, env, claim, owner] of [
      ["스위치 꺼짐", undefined, { read, userId, email: operatorEmail }, operatorOwner],
      ["운영자 아님", "1", { read, userId, email: "someone@example.com" }, operatorOwner],
      ["다른 계정의 사업", "1", { read, userId, email: operatorEmail }, `other-${crypto.randomUUID()}`],
      ["근거가 지명이 아님", "1", { read: { code: "VN" as const, quote: "카페" }, userId, email: operatorEmail }, operatorOwner],
      ["다른 나라 지명", "1", { read: { code: "JP" as const, quote: "호치민에서" }, userId, email: operatorEmail }, operatorOwner],
    ] as const) {
      if (env) process.env[ENV] = env; else delete process.env[ENV];
      const result = await freshPlan(owner);
      await assert.rejects(understand(owner, result, { country: { code: "US", quote: "anything" } }), "명령에 실은 country 는 거절");
      const saved = await understand(owner, result, {}, { country: claim });
      assert.equal(storedCountry(saved), undefined, `저장하지 않는다(${label})`);
    }
    process.env[ENV] = "1";
    const okResult = await understand(operatorOwner, await freshPlan(operatorOwner), {}, { country: { read, userId, email: operatorEmail } });
    assert.equal(storedCountry(okResult), "VN", "스위치 + 운영자 + 자기 계정 + 지명 근거면 저장");
    assert.equal((okResult.snapshot.intake as { countryBy?: string }).countryBy, userId, "누가 확인했는지(계정 번호) — 계획서 쓰는 쪽이 다시 본다");
    // 계획서 쓰는 쪽 다시 검사 — 운영자 계정 · 계정 짝 · 스위치가 맞을 때만 나라 칸을 쓴다(아니면 나라 칸을 뺀 한국 길)
    const storedAnswers = okResult.plan.answers;
    assert.equal(access.verifiedCountryAnswers(storedAnswers, operatorOwner, operatorEmail), storedAnswers, "운영자 확인됨 — 그대로");
    for (const [label, owner, email] of [["운영자 아님", operatorOwner, "someone@example.com"], ["메일 없음", operatorOwner, null], ["다른 계정", "other-owner", operatorEmail]] as const) {
      const view = access.verifiedCountryAnswers(storedAnswers, owner, email);
      assert.equal(plan.planCountry(view), null, `계획서에 나라를 쓰지 않는다(${label})`);
      assert.equal(plan.planCountry(storedAnswers)?.code, "VN", "저장된 값은 건드리지 않는다");
    }
    delete process.env[ENV];
    assert.equal(plan.planCountry(access.verifiedCountryAnswers(storedAnswers, operatorOwner, operatorEmail)), null, "스위치가 꺼지면 한국 길");
    process.env[ENV] = "1";
    const krAnswers = (await freshPlan(`kr-${crypto.randomUUID()}`)).plan.answers;
    assert.equal(access.verifiedCountryAnswers(krAnswers, "x", null), krAnswers, "나라 칸이 없는 한국 사업은 그대로(같은 객체)");
    // 연결(소스 확인) — 읽는 쪽은 운영자 + 스위치일 때만 읽고 options 로 넘기며, 저장 쪽 · 계획서 쓰는 쪽은 다시 검사한다
    const route = readFileSync(new URL("../app/api/plan/chat/understand/route.ts", import.meta.url), "utf8");
    assert.match(route, /overseasReaderAllowed\(\{ operator: isEditorPreviewAccount\(identity\.email\) \}\)[^\n]*\n[^\n]*readCountry\(/);
    assert.match(route, /const guessed = guessedAll\.filter\(item => !wonMoney\.has\(item\.questionId\)\);/);
    assert.match(route, /\{ country: \{ read: country, userId: identity\.userId, email: identity\.email \} \}/);
    const service = readFileSync(new URL("../lib/plan-builder/intake-service.ts", import.meta.url), "utf8");
    assert.ok(!/command\.country/.test(service), "저장 쪽은 명령의 country 를 읽지 않는다");
    assert.match(service, /acceptCountry\(options\.country, \{ ownerHash, businessText: /);
    const sectionService = readFileSync(new URL("../lib/plan-builder/section-service.ts", import.meta.url), "utf8");
    assert.match(sectionService, /const genAnswers = await overseasAnswersFor\(plan\.answers, job\.ownerHash\);/);
    assert.match(sectionService, /const country = coach \? planCountry\(genAnswers\) : null;/);
    const writers = sectionService.slice(sectionService.indexOf("export async function generatePlanOutline"));
    assert.ok(writers.length > 1000 && !/planCountry\(plan\.answers\)|planFinancialReference\(coach, plan\.answers\)|intakeFinancialTable\(plan, /.test(writers), "계획서 쓰는 쪽(설계도 · 장 쓰기)은 다시 검사한 답(genAnswers)만 쓴다");
    for (const file of ["../app/api/plan/generate/route.ts", "../app/api/plan/deck/route.ts"]) assert.match(readFileSync(new URL(file, import.meta.url), "utf8"), /planFinancialReference\(coach, verifiedCountryAnswers\(/, `${file}: 운영자 다시 확인`);
    // 해외 사업 장 지시문은 한국 사업 지시문과 다르다(나라 자료가 실제로 들어간다)
    process.env[ENV] = "1";
    const ownerKey = financialTableOwner(vn.plan.planType)!;
    const ownerSection = chaptersForType(vn.plan.planType).flatMap(chapter => chapter.sections.map(s => ({ chapter, section: s }))).find(item => `${item.chapter.id}/${item.section.id}` === ownerKey)!;
    const vnInput = { ...ownerSection, answers: {}, planType: vn.plan.planType, business: vn.coach.business, financialsMarkdown: intakeFinancialTable(vn.plan, vn.coach, ownerKey), countryContext: context };
    assert.ok(buildUserPrompt(vnInput).includes("₫") && !/\d원/.test(vnInput.financialsMarkdown ?? ""));
    assert.ok(sectionSystemPrompt(vnInput).length > 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalEnv === undefined) delete process.env[ENV]; else process.env[ENV] = originalEnv;
  }
  console.log("overseas-business: ok");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
