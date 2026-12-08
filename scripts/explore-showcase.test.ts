import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CROWDFUND_ISSUE_LIMIT, CROWDFUND_MIN_DAYS } from "../lib/explore/crowdfund";
import {
  SHOWCASE_BUSINESSES, SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_INVEST_AMOUNTS, SHOWCASE_INVEST_NOTICE, SHOWCASE_LOSS_LINE, SHOWCASE_STAGES, SHOWCASE_TAX_LINE,
  showcaseAmounts, showcaseBackerFaces, showcaseById, showcaseCampaignOpen, showcaseList, showcasePayback, showcaseSentence, showcaseStageLine, showcaseStartHref,
  SHOWCASE_COST_RANGE, SHOWCASE_PURPOSES, showcaseDaysLeft, showcaseFundList, showcaseMonthProfit, showcaseRaisedPct, showcaseStartTotal,
  SHOWCASE_CONFIRM_TEXT, SHOWCASE_MINE_TEXT, SHOWCASE_MISSING_TEXT, SHOWCASE_RISKS, SHOWCASE_STEP_SEPARATOR, showcaseCampaignFull, showcaseCampaignState, showcaseDefaultAmount, showcaseStepHref,
} from "../lib/explore/showcase-data";
import { SHOWCASE_PAGE, parseShowcaseListState, showcaseDay } from "../lib/explore/showcase-view";
import { showcaseRealPaySlot } from "../lib/explore/showcase-config";
import { SHOWCASE_CASES, showcaseReturns } from "../lib/explore/showcase-returns";
import { createMockShowcaseRepository, memoryShowcaseStorage, parseShowcaseReactions } from "../lib/explore/showcase-store";
import { EXPLORE_TASKS, exploreSentence } from "../lib/explore/tasks";

/*
 * 사업 구경(둘러보기 아래 '이런 사업은 어때요') 규칙 — 목업 자료 · 저장소 · 화면 소스(크롬 없이 PR 마다). 눌러 보는 쪽은 scripts/ui-rules.mjs '사업 구경'.
 *   (a) 목업 자료 모양 — 필수 칸 · 범위 값 · 업종 다양 · 유명 브랜드 이름 없음 · 한 일은 '지금 되는 일'만
 *   (b) 모든 목업 사업에 '예시' 표시가 화면에 있다(목록 머리 · 카드마다 · 상세 맨 위)
 *   (c) 투자 화면: 모의 투자 안내 줄이 있고, 결제 · 계좌 · 송금 · 본인확인 · 연락처 입력칸이 없다(금액은 단추로만)
 *   (d) 카드 · 상세의 모든 단추는 동작으로 이어진다(onClick 이 있거나 href 가 있다) — 진짜로 눌러 보는 쪽은 ui-rules
 *   (e) [이 사업처럼 시작하기]는 사업 번호만 싣는다(문장은 표에서)
 *   (g) 새 칸: 하는 사람 · 어떤 사업인지 · 소식이 모든 사업에 있고 값이 말이 된다
 *   (h) 돌려받는 방식 두 가지(보상형 · 수익 나눔형)가 모두 있다. 수익 나눔형 예상 수익은 세 경우(낮게 < 보통 < 높게)이고, 낮게는 넣은 돈보다 적다 ·
 *       보통도 터무니없지 않다 · '원금을 잃을 수 있어요' · 세금 줄이 함께 보인다 · '보장 · 확정 · 무조건' 같은 말이 없다(유사수신으로 읽히지 않게)
 *   (i) 실제 결제 자리는 운영자 전용 스위치 뒤 '준비 중' 하나뿐(기본 꺼짐)
 *   (f) 저장소: 응원 · 저장 · 단골 · 모의 투자 · 협업 · 질문이 저장되고, 손댄 값은 걸러진다
 *   (j) 시작 노트(2026-12-08) — 모든 사업에 있고 숫자가 서로 맞는다: 비용 나눔 합 = 비용대 안 · 손익은 영업 중만(매출 범위 안 · 비용 < 매출) ·
 *       모집 목표 ≤ 시작 비용(준비 중) / 시작 비용 두 배(영업 중 — 늘리는 돈) · 지분형 배당 예시 ≤ 1년 남는 돈의 절반 · 첫 걸음은 '지금 되는 일'만 · 조심할 점 한 줄
 *   (k) 쓰임 세 가지 — 아이디어 얻기(모든 사업) · 펀딩 · 투자(열린 모집만, 마감 임박순 · 많이 모인 순) · 내 참여 · 저장(이 기기의 모의 투자 · 저장한 사업)
 *   (l) 눌러서 보이는 화면(2026-12-08) — 모의 투자는 확인 시트를 거친다(금액 · 돌려받는 것 · 알아 둘 것 → 바뀐 것 · 어디서 다시 보는지) ·
 *       대화로 넘길 때 사업 맥락이 초안에 실린다(주소에는 번호만) · 저장 안내가 실제 칸 이름과 같다 · 목록 상태(쓰임 · 칩 · 펼친 수 · 스크롤)는 돌아와도 그대로 ·
 *       없는 번호 · 불러오기 실패 · 끝난 모집 화면이 있다 · 44개 사업 값이 서로 맞는다(고를 금액 · 비율 · 남은 날)
 * 사업 수 기준을 30개 안팎 → 40~50개로 바꿨다(2026-12-08 — 업종을 넓히라는 사장님 말: 무인 매장 · 돌봄 · 건강 · 콘텐츠 · 대행 · 수출을 더함).
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// ── (a) 목업 자료 모양 ──
{
  assert.ok(SHOWCASE_BUSINESSES.length >= 40 && SHOWCASE_BUSINESSES.length <= 50, `사업은 40~50개(${SHOWCASE_BUSINESSES.length}개)`);
  assert.equal(new Set(SHOWCASE_BUSINESSES.map((b) => b.id)).size, SHOWCASE_BUSINESSES.length, "id 가 겹치지 않는다");
  assert.equal(new Set(SHOWCASE_BUSINESSES.map((b) => b.name)).size, SHOWCASE_BUSINESSES.length, "상호가 겹치지 않는다");
  const cats = new Set(SHOWCASE_CATEGORIES.map((c) => c.id)), stages = new Set(SHOWCASE_STAGES.map((s) => s.id)), costs = new Set(SHOWCASE_COST_BANDS.map((c) => c.id));
  const ready = new Set(EXPLORE_TASKS.filter((task) => task.status === "ready").map((task) => task.id));
  // 유명 브랜드 · 프랜차이즈 · 플랫폼 이름 금지(지어낸 상호만)
  const BRANDS = /스타벅스|맥도날드|배민|배달의민족|쿠팡|네이버|카카오|토스|당근|무신사|올리브영|이마트|다이소|파리바게뜨|뚜레쥬르|버거킹|롯데|삼성|현대|CJ|GS25|CU|세븐일레븐|애플|구글|나이키|아디다스|교촌|BBQ|bhc|메가커피|이디야|빽다방|컴포즈|마켓컬리|컬리|오늘의집|야놀자|여기어때|크몽|숨고|와디즈|텀블벅/i;
  for (const b of SHOWCASE_BUSINESSES) {
    assert.match(b.id, /^[a-z0-9-]{3,40}$/, `${b.id}: id 는 주소에 쓸 수 있는 글자만`);
    for (const key of ["name", "owner", "region", "line", "story", "postedAt"] as const) assert.ok(typeof b[key] === "string" && b[key].trim().length > 0, `${b.id}: '${key}' 칸이 있다`);
    assert.ok(b.name.length <= 16, `${b.id}: 상호는 16자까지`);
    assert.match(b.owner, /^[가-힣]{2,4}$/, `${b.id}: 대표는 한글 가명(화면에 '(가명)'을 붙인다)`);
    assert.ok(b.line.length >= 8 && b.line.length <= 30 && !b.line.includes("\n"), `${b.id}: 한 줄 소개는 30자까지 — ${b.line.length}자`);
    assert.ok(b.story.length >= 30 && b.story.length <= 160, `${b.id}: 이야기는 30~160자`);
    assert.match(b.region, /^[가-힣]+ [가-힣]+$/, `${b.id}: 지역은 '시도 시군구'`);
    assert.ok(cats.has(b.category) && stages.has(b.stage) && costs.has(b.costBand), `${b.id}: 업종 · 단계 · 비용대가 표에 있다`);
    assert.match(b.postedAt, /^2026-(09|1[0-2])-\d{2}$/, `${b.id}: 올린 날은 2026-09 ~ 12`);
    assert.ok(!Number.isNaN(Date.parse(b.postedAt)) && b.postedAt <= "2026-12-04", `${b.id}: 올린 날이 미래가 아니다`);
    assert.ok(Number.isInteger(b.cheers) && b.cheers >= 0 && b.cheers < 1000, `${b.id}: 응원 수는 0~999`);
    if (b.stage === "open") {
      assert.ok(b.revenue, `${b.id}: 영업 중이면 월 매출 범위가 있다`);
      assert.ok(Number.isInteger(b.revenue!.min) && Number.isInteger(b.revenue!.max) && b.revenue!.min > 0 && b.revenue!.min < b.revenue!.max && b.revenue!.max <= 5000, `${b.id}: 월 매출 범위 0 < 최소 < 최대 ≤ 5,000만`);
    } else assert.equal(b.revenue, null, `${b.id}: 영업 전이면 매출이 없다(지어낸 매출 금지)`);
    assert.ok(b.did.length >= 1 && b.did.length <= 5 && new Set(b.did).size === b.did.length, `${b.id}: 한 일 1~5개 · 겹치지 않는다`);
    for (const id of b.did) assert.ok(ready.has(id), `${b.id}: 한 일 '${id}' 는 둘러보기의 '지금 되는 일'이어야 한다(아직 안 되는 일을 했다고 쓰지 않는다)`);
    assert.ok(!BRANDS.test(`${b.name} ${b.line} ${b.story}`), `${b.id}: 유명 브랜드 이름이 없다`);
    assert.ok(!/피클|pickle/i.test(`${b.name} ${b.line} ${b.story}`), `${b.id}: 경쟁 제품 이름이 없다`);
    // 모의 모집
    if (b.stage === "idea") assert.equal(b.campaign, undefined, `${b.id}: 아이디어 단계는 모집하지 않는다`);
    if (b.campaign) {
      const c = b.campaign;
      assert.ok(Number.isInteger(c.goal) && c.goal >= 1_000_000 && c.goal <= CROWDFUND_ISSUE_LIMIT.total, `${b.id}: 목표는 100만 원 ~ 발행 한도(30억)`);
      assert.ok(c.goal % 1000 === 0 && c.raised % 1000 === 0, `${b.id}: 금액은 1,000원 단위`);
      assert.ok(c.raised >= 0 && c.raised <= c.goal, `${b.id}: 모은 돈 ≤ 목표`);
      assert.ok(Number.isInteger(c.backers) && c.backers > 0 && c.raised / c.backers >= 1000, `${b.id}: 참여자 1인당 1,000원 이상`);
      const days = (Date.parse(c.endsAt) - Date.parse(c.startsAt)) / 86_400_000;
      assert.ok(days >= CROWDFUND_MIN_DAYS, `${b.id}: 청약 기간 10일 이상(${days}일)`);
      assert.ok(c.feeRate > 0 && c.feeRate < 0.15, `${b.id}: 예시 수수료율 0~15%`);
      if (c.kind === "revenue") {
        assert.ok(b.revenue, `${b.id}: 수익배분형은 매출이 있는(영업 중) 사업만`);
        assert.ok(c.terms.shareRate > 0 && c.terms.shareRate <= 0.1 && c.terms.months >= 6 && c.terms.months <= 60, `${b.id}: 배분율 0~10% · 기간 6~60개월`);
        assert.ok(c.terms.capMultiple === null || (c.terms.capMultiple > 1 && c.terms.capMultiple <= 3), `${b.id}: 상환 상한 1~3배`);
        assert.ok(c.goal <= CROWDFUND_ISSUE_LIMIT.debt, `${b.id}: 채무증권 한도(15억) 안`);
      } else if (c.kind === "reward") {
        assert.match(c.deliverBy, /^2027-(0[1-9]|1[0-2])$/, `${b.id}: 보상을 보내는 달`);
        assert.ok(c.deliverBy > c.endsAt.slice(0, 7), `${b.id}: 보상은 마감한 다음 달부터 보낸다`);
        assert.ok(c.rewards.length >= 2 && c.rewards.length <= 4, `${b.id}: 보상 2~4가지`);
        c.rewards.forEach((reward, index) => {
          assert.ok(reward.amount >= 1000 && reward.amount % 1000 === 0 && reward.amount <= 300_000, `${b.id}: 보상 금액은 1,000원 단위 · 30만 원까지`);
          assert.ok(index === 0 || reward.amount > c.rewards[index - 1].amount, `${b.id}: 보상은 금액이 작은 것부터`);
          assert.ok(reward.title.length >= 2 && reward.title.length <= 16 && reward.note.length >= 2 && reward.note.length <= 24, `${b.id}: 보상 이름 · 덧말 길이`);
          assert.ok(!/원금|수익|이자|배당|현금|돈으로/.test(reward.title + reward.note), `${b.id}: 보상은 물건 · 이용권이다(돈으로 돌려준다는 말 금지)`);
        });
        assert.deepEqual(showcaseAmounts(c), c.rewards.map((reward) => reward.amount), `${b.id}: 고르는 금액 = 보상 목록 금액`);
      } else {
        assert.equal(c.terms.pricePerShare, 1000, `${b.id}: 지분형은 1주 1,000원(1,000원 단위로 살 수 있게)`);
        assert.ok(c.terms.sharesBefore > 0 && c.dividendExample >= 0, `${b.id}: 기존 주식 수 · 예시 배당`);
        if (b.stage !== "open") assert.equal(c.dividendExample, 0, `${b.id}: 영업 전 사업은 배당 예시가 없다`);
      }
    }
  }
  // (g) 새 칸 — 하는 사람 · 어떤 사업인지 · 소식
  for (const b of SHOWCASE_BUSINESSES) {
    assert.ok([...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(b.emoji)].length === 1 && !/[가-힣a-z0-9]/i.test(b.emoji), `${b.id}: 대표 그림은 그림 글자 하나`);
    assert.ok(b.ownerProfile.career.length >= 4 && b.ownerProfile.career.length <= 16, `${b.id}: 한 줄 이력 4~16자`);
    assert.ok(Number.isInteger(b.ownerProfile.ventures) && b.ownerProfile.ventures >= 1 && b.ownerProfile.ventures <= 5, `${b.id}: 지금까지 한 사업 수 1~5(이 사업 포함)`);
    for (const key of ["sells", "buyers"] as const) assert.ok(b.about[key].length >= 4 && b.about[key].length <= 20, `${b.id}: '${key}' 4~20자 — ${b.about[key]}`);
    if (b.stage === "open") {
      assert.match(b.about.since ?? "", /^202[4-6]-(0[1-9]|1[0-2])$/, `${b.id}: 영업 중이면 문 연 달이 있다`);
      assert.ok(b.about.since! <= b.postedAt.slice(0, 7), `${b.id}: 문 연 달은 올린 날보다 앞이다`);
      assert.match(showcaseStageLine(b, new Date("2026-12-10T12:00:00+09:00")), /^운영 \d+개월째$/, `${b.id}: 지금 단계 = 운영 몇 달째`);
    } else assert.equal(b.about.since, null, `${b.id}: 영업 전이면 문 연 달이 없다`);
    assert.ok(!BRANDS.test(`${b.ownerProfile.career} ${b.about.sells} ${b.about.buyers} ${b.updates.map((u) => u.text).join(" ")}`), `${b.id}: 새 칸에 유명 브랜드 이름이 없다`);
    b.updates.forEach((update, index) => {
      assert.ok(/^2026-\d{2}-\d{2}$/.test(update.at) && update.at <= "2026-12-04" && update.text.length >= 6 && update.text.length <= 30, `${b.id}: 소식 날짜 · 길이`);
      assert.ok(index === 0 || update.at < b.updates[index - 1].at, `${b.id}: 소식은 최신이 위`);
    });
    if (b.updates.length && b.campaign) assert.equal(b.updates.at(-1)!.at, b.campaign.startsAt, `${b.id}: 첫 소식은 모집을 시작한 날`);
    assert.equal(showcaseBackerFaces(b).length, 5);
  }
  assert.equal(showcaseStageLine(showcaseById("alley-lunchbox")!, new Date("2026-12-10T12:00:00+09:00")), "운영 21개월째", "2025-03 에 문 연 가게는 2026-12 에 21개월째");
  // (h) 돌려받는 방식 두 가지 · 예상 수익 세 경우
  assert.ok(SHOWCASE_BUSINESSES.some((b) => b.campaign && showcasePayback(b.campaign) === "reward"), "보상형 예시가 하나 이상 있다");
  assert.ok(SHOWCASE_BUSINESSES.some((b) => b.campaign && showcasePayback(b.campaign) === "share"), "수익 나눔형 예시가 있다");
  assert.deepEqual(SHOWCASE_CASES.map((item) => item.label), ["낮게", "보통", "높게"]);
  for (const b of SHOWCASE_BUSINESSES) {
    const c = b.campaign;
    if (!c || c.kind === "reward") { assert.equal(showcaseReturns(b, 10_000), null, `${b.id}: 보상형 · 모집 없는 사업은 예상 수익을 그리지 않는다`); continue; }
    for (const amount of [1_000, 10_000, 1_000_000]) {
      const returns = showcaseReturns(b, amount);
      if (c.kind === "equity" && c.dividendExample === 0) { assert.equal(returns, null, `${b.id}: 이익 전 사업은 예상 수익을 지어내지 않는다`); continue; }
      assert.ok(returns && returns.cases.length === 3, `${b.id}: 세 경우`);
      const [low, base, high] = returns!.cases;
      assert.ok(low.back <= base.back && base.back <= high.back && low.back < high.back, `${b.id}: 낮게 ≤ 보통 ≤ 높게(${amount}원)`);
      if (returns!.kind === "revenue" && c.kind === "revenue") {
        assert.ok(low.back < amount, `${b.id}: 낮게는 넣은 돈보다 적게 돌려받는다(${low.back} / ${amount})`);
        assert.ok(low.back >= amount * 0.4, `${b.id}: 낮게도 터무니없이 낮지 않다`);
        assert.ok(base.rate > 0 && base.rate / (returns!.months / 12) <= 0.12, `${b.id}: 보통은 1년에 12%를 넘지 않는다(${(base.rate * 100).toFixed(1)}% / ${returns!.months}개월)`);
        assert.ok(c.terms.capMultiple === null || high.back <= amount * c.terms.capMultiple, `${b.id}: 높게도 상한을 넘지 않는다`);
        // 합계가 맞는다 — 모두가 받는 돈 합 = 한 달 매출 × 배분율 × 기간(상한 안에서)
        const all: NonNullable<ReturnType<typeof showcaseReturns>> = showcaseReturns(b, c.goal)!;
        assert.equal(all.cases[1].back, Math.min(Math.floor(all.cases[1].basis * c.terms.shareRate) * c.terms.months, c.terms.capMultiple === null ? Infinity : c.goal * c.terms.capMultiple), `${b.id}: 목표 전액을 넣은 사람이 받는 돈 = 나누는 돈 전부`);
      } else {
        assert.equal(low.back, 0, `${b.id}: 지분형 낮게 = 배당 없음`);
        assert.ok(base.rate > 0 && base.rate <= 0.08 && high.rate <= 0.12, `${b.id}: 지분형 1년 배당률이 터무니없지 않다(${(base.rate * 100).toFixed(1)}%)`);
      }
    }
  }
  // (i) 실제 결제 자리 스위치 — 기본 꺼짐
  assert.equal(showcaseRealPaySlot({}), false); assert.equal(showcaseRealPaySlot({ SHOWCASE_REAL_PAY_SLOT: "true" }), false); assert.equal(showcaseRealPaySlot({ SHOWCASE_REAL_PAY_SLOT: "1" }), true);
  for (const c of cats) assert.ok(SHOWCASE_BUSINESSES.filter((b) => b.category === c).length >= 3, `${c}: 업종마다 3개 이상`);
  for (const s of stages) assert.ok(SHOWCASE_BUSINESSES.some((b) => b.stage === s), `${s}: 단계마다 사업이 있다`);
  for (const c of costs) assert.ok(SHOWCASE_BUSINESSES.some((b) => b.costBand === c), `${c}: 비용대마다 사업이 있다`);
  assert.ok(SHOWCASE_BUSINESSES.some((b) => b.campaign?.kind === "revenue") && SHOWCASE_BUSINESSES.some((b) => b.campaign?.kind === "equity"), "수익배분형 · 지분형 둘 다 있다");
  assert.ok(SHOWCASE_BUSINESSES.filter((b) => b.campaign).every((b) => showcaseCampaignOpen(b.campaign!, new Date("2026-12-10T12:00:00+09:00"))), "오픈 무렵(12월)에는 모든 모집이 열려 있다");
  assert.deepEqual(SHOWCASE_INVEST_AMOUNTS.slice(0, 2), [1000, 2000], "1,000원 · 2,000원부터 고를 수 있다");
}

// ── (j) 시작 노트 — 숫자가 서로 맞는다 ──
{
  const ready = new Set(EXPLORE_TASKS.filter((task) => task.status === "ready").map((task) => task.id));
  const PROMISE = /보장|확정|무조건|반드시 (벌|남)|대박|누구나/;
  for (const b of SHOWCASE_BUSINESSES) {
    const n = b.note, total = showcaseStartTotal(n), band = SHOWCASE_COST_RANGE[b.costBand];
    assert.ok(n.costs.length >= 3 && n.costs.length <= 5, `${b.id}: 시작 비용 나눔 3~5줄`);
    for (const item of n.costs) assert.ok(Number.isInteger(item.amount) && item.amount > 0 && item.label.length >= 2 && item.label.length <= 16, `${b.id}: 비용 줄 '${item.label}' — 만 원 정수 · 이름 2~16자`);
    assert.equal(new Set(n.costs.map((item) => item.label)).size, n.costs.length, `${b.id}: 비용 줄 이름이 겹치지 않는다`);
    assert.ok(total >= band.min && total <= band.max, `${b.id}: 시작 비용 합 ${total}만 원이 비용대(${band.min}~${band.max}만 원) 안`);
    if (b.stage === "open") {
      assert.ok(n.month, `${b.id}: 영업 중이면 한 달 손익 예시가 있다`);
      const m = n.month!, profit = showcaseMonthProfit(n)!;
      assert.ok(m.sales >= b.revenue!.min && m.sales <= b.revenue!.max, `${b.id}: 손익의 매출 ${m.sales} 이 매출 범위(${b.revenue!.min}~${b.revenue!.max}) 안`);
      assert.ok(m.costs.length >= 2 && m.costs.length <= 5 && m.costs.every((item) => Number.isInteger(item.amount) && item.amount > 0), `${b.id}: 손익 비용 2~5줄`);
      assert.ok(profit > 0 && profit <= m.sales * 0.85, `${b.id}: 남는 돈 ${profit} — 0보다 크고 매출의 85%를 넘지 않는다(혼자 하는 일도 비용이 있다)`);
      if (b.campaign?.kind === "equity") assert.ok(b.campaign.dividendExample <= profit * 10_000 * 12 * 0.5, `${b.id}: 배당 예시가 1년 남는 돈의 절반을 넘지 않는다`);
    } else assert.equal(n.month, null, `${b.id}: 영업 전이면 손익 예시가 없다(지어낸 매출 금지)`);
    if (b.campaign) {
      const cap = total * 10_000 * (b.stage === "prep" ? 1 : 2);
      assert.ok(b.campaign.goal <= cap, `${b.id}: 모집 목표 ${b.campaign.goal / 10_000}만 원 ≤ ${b.stage === "prep" ? "시작 비용" : "시작 비용 두 배"}(${cap / 10_000}만 원)`);
    }
    assert.ok(n.steps.length >= 3 && n.steps.length <= 4 && new Set(n.steps).size === n.steps.length, `${b.id}: 첫 걸음 3~4개 · 겹치지 않는다`);
    for (const id of n.steps) assert.ok(ready.has(id), `${b.id}: 첫 걸음 '${id}' 는 찾아보기의 '지금 되는 일'(눌러서 바로 맡길 수 있어야 한다)`);
    assert.ok(n.caution.length >= 10 && n.caution.length <= 40 && !n.caution.includes("\n"), `${b.id}: 조심할 점 한 줄(10~40자) — ${n.caution.length}자`);
    assert.ok(!PROMISE.test(n.caution) && !/피클|pickle/i.test(n.caution), `${b.id}: 조심할 점에 약속 · 경쟁 제품 말이 없다`);
  }
}

// ── (k) 쓰임 세 가지 — 아이디어 얻기 · 펀딩 · 투자 · 내 참여 · 저장 ──
{
  assert.deepEqual(SHOWCASE_PURPOSES.map((item) => item.label), ["아이디어 얻기", "펀딩 · 투자", "내 참여 · 저장"]);
  const now = new Date("2026-12-10T12:00:00+09:00");
  const funds = showcaseFundList({}, now);
  assert.deepEqual(funds.map((b) => b.id).sort(), SHOWCASE_BUSINESSES.filter((b) => b.campaign).map((b) => b.id).sort(), "펀딩 · 투자에는 모집 중인 사업만(12월엔 모두 열려 있다)");
  // 목표를 다 모은 모집(더 넣을 수 없다)은 정렬과 상관없이 맨 뒤 — 그 앞까지가 정렬 순서
  const full = (b: (typeof funds)[number]) => showcaseCampaignFull(b.campaign!);
  const byPct = showcaseFundList({ sort: "raised" }, now);
  for (const list of [funds, byPct]) { const firstFull = list.findIndex(full); if (firstFull >= 0) assert.ok(list.slice(firstFull).every(full), "다 모은 모집은 맨 뒤"); }
  for (let i = 1; i < funds.length; i++) if (full(funds[i - 1]) === full(funds[i])) assert.ok(showcaseDaysLeft(funds[i - 1].campaign!, now) <= showcaseDaysLeft(funds[i].campaign!, now), "마감 임박순");
  for (let i = 1; i < byPct.length; i++) if (full(byPct[i - 1]) === full(byPct[i])) assert.ok(showcaseRaisedPct(byPct[i - 1].campaign!) >= showcaseRaisedPct(byPct[i].campaign!), "많이 모인 순");
  for (const kind of ["reward", "revenue", "equity"] as const) {
    const list = showcaseFundList({ kind }, now);
    assert.ok(list.length >= 3 && list.every((b) => b.campaign!.kind === kind), `${kind}: 방식으로 거르면 그 방식만(3개 이상)`);
  }
  assert.equal(showcaseFundList({}, new Date("2027-06-01T00:00:00+09:00")).length, 0, "모집이 끝나면 목록에서 빠진다");
}

// ── (l) 눌러서 보이는 화면 — 확인 시트 · 대화 맥락 · 내 참여 · 저장 · 돌아오기 · 빈/실패/없음 화면 · 값 ──
{
  const now = new Date("2026-12-10T12:00:00+09:00");
  // 44개 사업 값 — 고를 금액 · 처음 금액 · 비율 · 남은 날 · 노트 합계
  for (const business of SHOWCASE_BUSINESSES) {
    assert.ok(showcaseSentence(business.id)!.includes(business.name) && showcaseSentence(business.id)!.includes(business.line), `${business.id}: [이 사업처럼 시작하기] 초안에 사업 이름 · 한 줄이 들어간다`);
    assert.ok(showcaseSentence(business.id)!.length <= 220, `${business.id}: 초안은 220자 안`);
    assert.match(showcaseSentence(business.id)!, /예시로/, `${business.id}: 초안의 비용은 '예시'라고 밝힌다`);
    for (const id of business.note.steps) {
      const href = showcaseStepHref(business.id, id), sentence = showcaseSentence(`${business.id}${SHOWCASE_STEP_SEPARATOR}${id}`);
      assert.equal(href, `/plan/talk?showcase=${encodeURIComponent(`${business.id}~${id}`)}`, `${business.id}/${id}: 단계 줄은 번호만 싣는 대화 주소`);
      assert.ok(sentence && sentence.includes(business.name) && sentence.endsWith(exploreSentence(id)!), `${business.id}/${id}: 단계 초안 = 사업 맥락 + 그 일감 문장`);
    }
    const campaign = business.campaign;
    if (!campaign) continue;
    const amounts = showcaseAmounts(campaign), first = showcaseDefaultAmount(campaign), remaining = campaign.goal - campaign.raised;
    // 고를 금액이 없으면(목표를 다 모음) '모집 중'으로 보이지 않고, 상세는 투자 단추 대신 [이 사업처럼 시작하기]
    if (!amounts.length) { assert.deepEqual(showcaseCampaignState(campaign, now), { open: false, label: "목표를 다 모았어요" }, `${business.id}: 고를 금액이 없으면 '목표를 다 모았어요'`); assert.equal(first, 0); continue; }
    assert.ok(amounts.includes(first), `${business.id}: 처음 고른 금액(${first})이 고를 수 있는 금액 안`);
    for (const value of amounts) assert.ok(value % 1000 === 0 && value > 0 && value <= remaining, `${business.id}: 금액 ${value} 은 천 원 단위 · 남은 모집 금액(${remaining}) 안`);
    const pct = showcaseRaisedPct(campaign);
    assert.ok(pct >= 0 && pct <= 100 && pct === Math.floor((campaign.raised / campaign.goal) * 100), `${business.id}: 모은 비율 0~100(내림) — ${pct}`);
    const length = Math.round((Date.parse(campaign.endsAt) - Date.parse(campaign.startsAt)) / 86_400_000);
    assert.ok(showcaseDaysLeft(campaign, now) <= length, `${business.id}: 남은 날 ≤ 모집 기간`);
    assert.ok(campaign.backers > 0 && campaign.raised / campaign.backers >= 1000, `${business.id}: 참여자 한 명당 천 원 이상(값이 말이 된다)`);
    assert.match(showcaseCampaignState(campaign, now).label, /^모집 중 · /, `${business.id}: 12월엔 모집 중`);
    assert.equal(showcaseCampaignState(campaign, new Date("2027-06-01T00:00:00+09:00")).label, "모집 끝남", `${business.id}: 끝난 모집은 '모집 끝남'`);
    assert.equal(showcaseCampaignState(campaign, new Date("2026-01-01T00:00:00+09:00")).label, "모집 전", `${business.id}: 시작 전은 '모집 전'`);
  }
  // 주소에 실린 아무 글은 초안이 되지 않는다
  const someone = SHOWCASE_BUSINESSES[0];
  for (const bad of [`${someone.id}~brand-search`, `${someone.id}~없는일`, `${someone.id}~${someone.note.steps[0]}~더`, `없는사업~${someone.note.steps[0]}`, "", `${someone.id}~`])
    assert.equal(showcaseSentence(bad), null, `'${bad}': 표에 없는 조합은 초안이 없다`);
  assert.equal(showcaseStepHref(someone.id, "brand-search"), null, "준비 중인 일 · 노트에 없는 일은 단계 주소가 없다");

  // 확인 시트 — 단추는 확인 시트만 연다(바로 넣지 않는다) · 시트에 금액 · 돌려받는 것 · 알아 둘 것 · 모의 안내 · 취소/확인 → 바뀐 것 · 어디서 · 내 참여 보기
  const detail = strip(read("app/plan/explore/showcase/[id]/ShowcaseDetail.tsx"));
  const confirm = strip(read("app/plan/explore/showcase/[id]/InvestConfirm.tsx"));
  const investTag = detail.match(/<button type="button"(?:(?!<button)[^\n])*?data-showcase-action="invest">/)?.[0] ?? "";
  assert.ok(investTag && /setConfirming\(true\)/.test(investTag) && !/act\(|react\(/.test(investTag), "투자 단추는 확인 시트를 연다(한 번 눌러 바로 넣지 않는다)");
  assert.match(detail, /<InvestConfirm[\s\S]*?onConfirm=\{async \(\) => \{ const result = await act\(\{ kind: "invest", amount \}/, "넣는 것은 확인 시트의 [확인]에서");
  for (const mark of ["data-showcase-confirm-amount", "data-showcase-confirm-back=\"reward\"", "data-showcase-confirm-back=\"cases\"", "data-showcase-confirm-risks", "data-showcase-confirm-notice", "data-showcase-confirm=\"cancel\"", "data-showcase-confirm=\"ok\"", "data-showcase-confirm-changed", "data-showcase-confirm-where", "data-showcase-confirm-mine", "data-showcase-confirm-error"])
    assert.ok(confirm.includes(mark), `확인 시트: ${mark}`);
  assert.match(confirm, /SHOWCASE_RISKS\[payback\]/, "알아 둘 것은 상세 '위험'과 같은 표");
  assert.ok(SHOWCASE_RISKS.share.length >= 2 && SHOWCASE_RISKS.reward.length >= 2);
  assert.match(confirm, /href=\{`\/plan\/explore\$\{EXPLORE_MINE_HASH\}`\}/, "[내 참여 보기]는 사업 구경 '내 참여 · 저장'으로");
  assert.match(SHOWCASE_CONFIRM_TEXT.where, /내 참여 · 저장/);
  assert.ok(!/<input|<textarea|<select|계좌|카드 ?번호|송금|본인 ?확인|fetch\(|\/api\//i.test(confirm), "확인 시트에 입력칸 · 결제 말 · 서버 보내기가 없다");
  assert.match(detail, /data-showcase-dock-status=""/, "취소 · 실패 안내는 아래 단추 바로 위에(보이는 곳)");
  assert.match(detail, /\{campaign && open && \(state\.invest \|\| !full\) \?/, "목표를 다 모은 모집은 새로 넣는 단추가 없다(넣은 것 취소는 된다)");
  assert.match(strip(read("app/plan/explore/showcase/[id]/InvestPanel.tsx")), /const picking = open && !pledge && !full;[\s\S]*?data-showcase-full=""/, "다 모은 모집은 금액을 고르지 않고, 예시 기준을 밝힌다");

  // 저장 안내가 실제 칸 이름과 같다 · 협업 · 질문 안내는 정직하게
  const mineLabel = SHOWCASE_PURPOSES.find((item) => item.id === "mine")!.label;
  assert.ok(detail.includes(`저장했어요 · 사업 구경 '${mineLabel}'에서 다시 볼 수 있어요`), "저장 안내가 실제 칸 이름('내 참여 · 저장')을 가리킨다");
  assert.match(detail, /예시라 실제로 전해지지는 않아요/, "협업 제안은 실제로 전해지지 않는다고 밝힌다");
  assert.match(detail, /이 기기에만 남고 답은 오지 않아요/, "질문은 답이 오지 않는다고 밝힌다");

  // 내 참여 · 저장 — 목록 · 합계 · 빈 화면 둘(가는 단추) · 실패 화면(다시 불러오기)
  const section = strip(read("app/plan/explore/ShowcaseSection.tsx"));
  for (const mark of ["data-showcase-mine=\"\"", "data-showcase-mine-sum", "data-showcase-mine-list=\"pledges\"", "data-showcase-mine-list=\"saved\"", "data-showcase-mine-empty=\"pledges\"", "data-showcase-mine-empty=\"saved\"", "data-showcase-go=\"fund\"", "data-showcase-go=\"idea\"", "data-showcase-failed", "data-showcase-retry", "data-showcase-pledge-state", "data-showcase-card-pledge"])
    assert.ok(section.includes(mark), `사업 구경 목록: ${mark}`);
  assert.match(section, /purpose === "fund" && kind === "all"[\s\S]*?data-showcase-fund-none=""/, "열린 모집이 하나도 없으면 '조건 지우기'(아무 일 없음) 대신 아이디어 얻기로");
  assert.match(section, /repo\.pledges\(\)/, "내 참여는 저장소에서(이 기기)");
  for (const text of (Object.values(SHOWCASE_MINE_TEXT) as unknown[]).filter((value): value is string => typeof value === "string")) assert.ok(text.length >= 3 && text.length <= 48, `내 참여 글 짧게 — ${text}`);
  // 돌아오기 — 목록 상태를 세션에 두고 되살린다(쓰임 · 칩 · 펼친 수 · 스크롤)
  assert.match(section, /parseShowcaseListState\(window\.sessionStorage\.getItem\(SHOWCASE_LIST_STATE_KEY\)\)/, "돌아오면 목록 상태를 되살린다");
  const state = { purpose: "fund", chip: "food", stage: "open", cost: "under5m", sort: "latest", kind: "equity", fundSort: "raised", shown: 18, scroll: 640 } as const;
  assert.deepEqual(parseShowcaseListState(JSON.stringify(state)), state, "목록 상태가 그대로 돌아온다");
  for (const bad of [null, "", "{", "[]", "null", JSON.stringify({ ...state, purpose: "x" }), JSON.stringify({ ...state, chip: "<script>" }), JSON.stringify({ ...state, kind: 3 })]) assert.equal(parseShowcaseListState(bad), null, `깨진 상태 ${bad} 는 버린다`);
  assert.equal(parseShowcaseListState(JSON.stringify({ ...state, shown: 7 }))!.shown, SHOWCASE_PAGE, "펼친 수는 한 쪽 단위로만");
  assert.equal(parseShowcaseListState(JSON.stringify({ ...state, shown: 6000 }))!.shown, SHOWCASE_PAGE, "펼친 수는 사업 수 안에서만");
  assert.equal(parseShowcaseListState(JSON.stringify({ ...state, scroll: -5 }))!.scroll, null, "스크롤은 0 이상만");
  // 없는 번호 화면 — 공통 404 대신 같은 틀 · 사업 구경으로 돌아가는 단추. 틀 값은 상세와 같다
  const missing = read("app/plan/explore/showcase/[id]/not-found.tsx");
  assert.match(missing, /title="사업 구경"/); assert.match(detail, /SHOWCASE_DETAIL_TITLE = "사업 구경"/);
  assert.match(missing, /label: "찾아보기로 돌아가기"/); assert.match(detail, /SHOWCASE_BACK = \{ href: "\/plan\/explore#showcase", label: "찾아보기로 돌아가기" \}/);
  assert.match(missing, /SHOWCASE_MISSING_TEXT\.title[\s\S]*?data-showcase-missing-back=""/, "없는 번호 화면: 제목 · 설명 · 돌아가는 단추");
  assert.ok(SHOWCASE_MISSING_TEXT.body.length <= 60);
  for (const [name, src] of [["확인 시트", confirm], ["없는 번호", missing]] as const) assert.ok(!/보장|확정|무조건|원금 ?이상|\uD53C\uD074|p[i]ckle/i.test(src), `${name}: 약속으로 읽히는 말 · 경쟁 제품 이름이 없다`);
}

// ── 손님이 보는 날짜는 한국 날짜 — 2026-12-09 00:33(한국)에 넣은 모의 투자가 '12. 08에 넣음'으로 보였다(저장한 UTC 글자를 그대로 잘랐다) ──
{
  assert.equal(showcaseDay("2026-12-08T15:33:00.000Z"), "2026. 12. 09", "한국 자정이 지나면 다음 날");
  assert.equal(showcaseDay("2026-12-08T14:59:59.000Z"), "2026. 12. 08", "한국 자정 전은 그날");
  assert.equal(showcaseDay("2026-12-31T15:00:00.000Z"), "2027. 01. 01", "해가 넘어가도");
  assert.equal(showcaseDay("깨진 값"), "", "읽지 못하는 값은 빈 글(틀린 날짜를 보이지 않는다)");
  for (const file of ["app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", "app/plan/explore/showcase/[id]/InvestPanel.tsx", "app/plan/explore/showcase/[id]/InvestConfirm.tsx"])
    assert.ok(!/\.slice\(0, ?10\)/.test(strip(read(file))), `${file}: 저장한 시각 글자를 잘라 날짜로 쓰지 않는다(showcaseDay 로)`);
  assert.match(strip(read("app/plan/explore/ShowcaseSection.tsx")), /SHOWCASE_MINE_TEXT\.at\(showcaseDay\(pledge\.at\)\)/, "내 참여의 넣은 날은 한국 날짜");
}

// ── 저장소: 내 참여 목록(최근 것이 위) ──
const pledgeChecks = (async () => {
  let clock = Date.parse("2026-12-10T09:00:00+09:00");
  const repo = createMockShowcaseRepository(memoryShowcaseStorage(), () => new Date(clock));
  const funded = SHOWCASE_BUSINESSES.filter((b) => b.campaign).slice(0, 3);
  assert.deepEqual(await repo.pledges(), [], "처음에는 비어 있다");
  for (const business of funded) { clock += 60_000; const result = await repo.react(business.id, { kind: "invest", amount: showcaseDefaultAmount(business.campaign!) }); assert.ok(result.ok, `${business.id}: 모의 투자 저장`); }
  assert.deepEqual((await repo.pledges()).map((row) => row.business.id), [...funded].reverse().map((b) => b.id), "내 참여는 최근 것이 위");
  await repo.react(funded[1].id, { kind: "invest", amount: null });
  assert.deepEqual((await repo.pledges()).map((row) => row.business.id), [funded[2].id, funded[0].id], "취소하면 목록에서 빠진다");
})();

// ── 목록 · 정렬 · 걸러 보기 ──
{
  const all = showcaseList();
  assert.equal(all.length, SHOWCASE_BUSINESSES.length);
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].cheers >= all[i].cheers, "인기순은 응원 많은 순");
  const latest = showcaseList({ sort: "latest" });
  for (let i = 1; i < latest.length; i++) assert.ok(latest[i - 1].postedAt >= latest[i].postedAt, "최신순은 올린 날 늦은 순");
  assert.ok(showcaseList({ category: "pet" }).every((b) => b.category === "pet"));
  assert.ok(showcaseList({ stage: "idea", cost: "under5m" }).every((b) => b.stage === "idea" && b.costBand === "under5m"));
}

// ── (e) 이 사업처럼 시작하기 ──
{
  for (const b of SHOWCASE_BUSINESSES) {
    const href = showcaseStartHref(b.id)!;
    const url = new URL(href, "https://oneulstart.com");
    assert.equal(url.pathname, "/plan/talk");
    assert.deepEqual([...url.searchParams.keys()], ["showcase"], `${b.id}: 주소에는 사업 번호만`);
    assert.equal(url.searchParams.get("showcase"), b.id);
    const sentence = showcaseSentence(b.id)!;
    assert.ok(sentence.includes(b.line) && !sentence.includes("\n") && sentence.length <= 200, `${b.id}: 문장은 표에서 · 한 줄`);
  }
  assert.equal(showcaseStartHref("없는-사업"), null);
  assert.equal(showcaseSentence("<script>"), null);
  assert.equal(showcaseSentence(null), null);
}

// ── (f) 저장소 ──
const storeChecks = (async () => {
  const storage = memoryShowcaseStorage();
  const now = new Date("2026-12-10T12:00:00+09:00");
  const repo = createMockShowcaseRepository(storage, () => now);
  const b = showcaseById("sodam-banchan")!;
  assert.equal((await repo.get("sodam-banchan"))?.id, "sodam-banchan");
  assert.equal(await repo.get("nope"), null);
  assert.equal(await repo.cheers(b), b.cheers);
  let r = await repo.react(b.id, { kind: "cheer" });
  assert.ok(r.ok && r.state.cheered && (await repo.cheers(b)) === b.cheers + 1, "응원하면 1 더한다");
  r = await repo.react(b.id, { kind: "cheer" });
  assert.ok(r.ok && !r.state.cheered && (await repo.cheers(b)) === b.cheers, "다시 누르면 거둔다");
  r = await repo.react(b.id, { kind: "save" });
  assert.ok(r.ok && r.state.saved);
  assert.deepEqual((await repo.marks()).saved, [b.id], "저장함 목록");
  assert.ok((await repo.react("wheel-bunsik", { kind: "regular" })).ok === false, "아이디어 단계는 단골 관심 없음");
  assert.ok((await repo.react(b.id, { kind: "regular" })).ok);
  // 모의 투자
  assert.equal((await repo.react(b.id, { kind: "invest", amount: 999 })).ok, false, "1,000원 미만 막힘");
  assert.equal((await repo.react(b.id, { kind: "invest", amount: 1500 })).ok, false, "1,000원 단위 아님 막힘");
  r = await repo.react(b.id, { kind: "invest", amount: 2000 });
  assert.ok(r.ok && r.state.invest?.amount === 2000, "2,000원 모의 투자");
  r = await repo.react(b.id, { kind: "invest", amount: 3000 });
  assert.ok(r.ok && r.state.invest?.amount === 3000, "다시 넣으면 바꾼다(한 사업 한 건)");
  const remaining = b.campaign!.goal - b.campaign!.raised;
  assert.equal((await repo.react(b.id, { kind: "invest", amount: remaining + 1000 })).ok, false, "남은 금액 초과 막힘");
  assert.equal((await repo.react("wheel-bunsik", { kind: "invest", amount: 1000 })).ok, false, "모집하지 않는 사업");
  r = await repo.react(b.id, { kind: "invest", amount: null });
  assert.ok(r.ok && r.state.invest === null, "마감 전 취소(청약 철회)");
  const late = createMockShowcaseRepository(storage, () => new Date("2027-06-01T00:00:00+09:00"));
  assert.equal((await late.react(b.id, { kind: "invest", amount: 1000 })).ok, false, "모집이 끝나면 막힘");
  // 전체 한도 1,000만 원(일반 투자자) — 다른 사업에 넣은 돈과 합쳐 본다
  const big = createMockShowcaseRepository(memoryShowcaseStorage(), () => now);
  assert.ok((await big.react("seat-left", { kind: "invest", amount: 5_000_000 })).ok, "한 사업 500만 원까지");
  assert.equal((await big.react("seat-left", { kind: "invest", amount: 5_001_000 })).ok, false, "한 사업 500만 원 초과 막힘");
  assert.ok((await big.react("paddy-stay", { kind: "invest", amount: 5_000_000 })).ok, "두 사업 합쳐 1,000만 원까지");
  const over = await big.react("scalp-pause", { kind: "invest", amount: 1000 });
  assert.ok(!over.ok && /1,000만 원/.test(over.message), "전체 1,000만 원 초과 막힘");
  // 협업 · 질문
  assert.equal((await repo.react(b.id, { kind: "collab", collab: "bogus" as never })).ok, false);
  assert.ok((await repo.react(b.id, { kind: "collab", collab: "promo-swap" })).ok);
  assert.equal((await repo.react(b.id, { kind: "question", text: "   " })).ok, false, "빈 질문 막힘");
  assert.equal((await repo.react(b.id, { kind: "question", text: "가".repeat(201) })).ok, false, "200자 초과 막힘");
  for (const n of [1, 2, 3, 4]) await repo.react(b.id, { kind: "question", text: `질문 ${n}` });
  assert.deepEqual((await repo.viewer(b.id)).questions.map((q) => q.text), ["질문 2", "질문 3", "질문 4"], "질문은 최근 3개");
  // 손댄 값 걸러내기
  const dirty = parseShowcaseReactions(JSON.stringify({ c: ["sodam-banchan", "fake", 3], s: "x", i: { "sodam-banchan": { amount: -5, at: "x" }, "wheel-bunsik": { amount: 1000, at: "x" } }, k: { "sodam-banchan": "hack" }, q: { "sodam-banchan": [{ text: 1 }] } }));
  assert.deepEqual(dirty, { c: ["sodam-banchan"], s: [], r: [], i: {}, k: {}, q: {} }, "표에 없는 사업 · 허용 안 된 값은 버린다");
  assert.deepEqual(parseShowcaseReactions("{broken"), { c: [], s: [], r: [], i: {}, k: {}, q: {} }, "깨진 값은 빈 것으로");
})();

// ── (b)(c)(d) 화면 소스 ──
{
  const section = strip(read("app/plan/explore/ShowcaseSection.tsx"));
  const detail = strip(read("app/plan/explore/showcase/[id]/ShowcaseDetail.tsx"));
  const invest = strip(read("app/plan/explore/showcase/[id]/InvestPanel.tsx"));
  const explore = read("app/plan/explore/Explore.tsx");
  assert.match(explore, /view === "showcase" \? <ShowcaseSection \/>/, "사업 구경은 맨 위 보기 전환의 한 칸(긴 목록 아래가 아니다)");
  assert.match(SHOWCASE_EXAMPLE_LABEL, /예시/);
  assert.match(section, /\{SHOWCASE_EXAMPLE_LABEL\}/, "목록 머리에 '예시로 만든 사업이에요'");
  assert.match(section, /data-showcase-card=[\s\S]*?data-showcase-example-mark="">예시<\/span>/, "카드마다 '예시'");
  // 카드 왼쪽은 사업 대표 그림(이모지 표지 — 2026-12-08 바꿈: 하는 사람 첫 글자보다 무슨 사업인지가 먼저 보이게). 사진은 쓰지 않는다
  assert.match(section, /data-showcase-card=[\s\S]*?data-showcase-cover="">\{business\.emoji\}/, "카드마다 대표 그림 표지(사진이 아니다)");
  assert.match(section, /SHOWCASE_PURPOSES\.map\(/, "맨 위에 쓰임 세 가지(아이디어 얻기 · 펀딩 · 투자 · 내 참여 · 저장)");
  assert.match(section, /showcaseFundList\(/, "펀딩 · 투자는 열린 모집만 · 정렬은 자료 함수로");
  assert.match(section, /showcaseCampaignFull\(campaign\) \? SHOWCASE_FULL_TEXT\.state : showcaseDaysLeftLabel\(/, "다 모은 모집 카드는 남은 날 대신 '목표를 다 모았어요'");
  assert.match(section, /data-showcase-bar=""[\s\S]*?showcaseRaisedPct\(campaign\)[\s\S]*?SHOWCASE_CAMPAIGN_KIND_LABEL\[campaign\.kind\][\s\S]*?showcaseDaysLeftLabel\(/, "모집 카드: 막대 · % · 방식 · 남은 날");
  assert.match(section, /showcaseCostLabel\(business\.costBand\)/, "카드마다 시작 비용대");
  assert.match(detail, /data-showcase-layer="note"[\s\S]*?business\.note\.costs\.map\([\s\S]*?business\.note\.steps[\s\S]*?business\.note\.caution/, "상세에 시작 노트(비용 나눔 · 첫 걸음 · 조심할 점)");
  assert.match(detail, /showcaseStepHref\(business\.id, id\)/, "첫 걸음은 이 사업 맥락이 이어지는 대화 주소로(표의 함수 — 번호만 싣는다)");
  assert.match(detail, /data-showcase-example=""[^>]*>\{SHOWCASE_EXAMPLE_LABEL\}/, "상세 맨 위에 '예시로 만든 사업이에요'");
  assert.match(detail, /대표 \{business\.owner\}\(가명\)/, "대표 이름에 '(가명)'");
  // 투자 화면 — 안내 줄 · 입력칸 없음
  assert.equal(SHOWCASE_INVEST_NOTICE, "모의 투자예요 · 실제 돈이 오가지 않아요");
  assert.match(invest, /data-showcase-invest-notice="">\{payback === "reward" \? SHOWCASE_REWARD_NOTICE : SHOWCASE_INVEST_NOTICE\}/, "투자 화면에 모의 안내 줄(보상형은 '모의 참여')");
  assert.match(read("lib/explore/showcase-data.ts"), /SHOWCASE_REWARD_NOTICE = "모의 참여예요 · 실제 돈이 오가지 않아요"/);
  assert.ok(!/<input|<TextField|<TextArea|<Select|<textarea|<select|contentEditable/i.test(invest), "투자 화면에 입력칸이 없다(금액은 단추로만)");
  assert.ok(!/계좌|카드 ?번호|송금하|입금|주민|본인 ?확인|휴대폰 ?번호|전화번호|이메일|연락처|비밀번호|결제하기|nicepay|\/api\/payments/i.test(invest + detail), "결제 · 계좌 · 송금 · 본인확인 · 연락처 말과 길이 없다");
  assert.ok(!/fetch\(|\/api\//.test(invest + detail + section), "사업 구경 화면은 서버로 아무것도 보내지 않는다(이 기기 저장)");
  // (h) 화면 — 세 경우 · 원금 손실 줄 · 세금 줄 · 준비 중 · 보상형, 그리고 약속으로 읽히는 말 금지
  assert.equal(SHOWCASE_LOSS_LINE, "원금을 잃을 수 있어요"); assert.match(SHOWCASE_TAX_LINE, /세금 15\.4%/);
  assert.match(invest, /returns\.cases\.map\(/, "세 경우를 나란히 그린다(한 숫자로 단정하지 않는다)");
  assert.match(invest, /data-showcase-loss="">\{SHOWCASE_LOSS_LINE\}/, "'원금을 잃을 수 있어요'");
  assert.match(invest, /data-showcase-tax="">\{SHOWCASE_TAX_LINE\}/, "세금 줄");
  assert.match(invest, /SHOWCASE_PAYBACK_LABEL\.share\} · \$\{SHOWCASE_SHARE_SOON\}/, "수익 나눔형에는 '준비 중'");
  assert.match(invest, /campaign\.rewards\.map\(/, "보상형은 보상 목록");
  assert.match(invest, /data-showcase-fee=""/, "수수료를 숨기지 않는다");
  assert.match(invest, /showcaseReturns\(/, "계산은 분배 계산 코드로(화면에서 새 공식을 짓지 않는다)"); assert.ok(!/shareRate \* [a-z.]*months|\* 12\b/.test(invest), "화면에서 수익을 새로 셈하지 않는다");
  for (const [name, src] of [["자료", strip(read("lib/explore/showcase-data.ts"))], ["계산", strip(read("lib/explore/showcase-returns.ts"))], ["목록", section], ["상세", detail], ["투자", invest], ["프로필", strip(read("app/plan/explore/showcase/[id]/OwnerSheet.tsx"))]] as const)
    assert.ok(!/보장|확정|무조건|원금 ?이상|반드시 (받|돌려)|손실 ?없/.test(src), `${name}: 돌려준다는 약속으로 읽히는 말(보장 · 확정 · 무조건 · 원금 이상)이 없다`);
  // (i) 실제 결제 자리 — 스위치 뒤 눌리지 않는 '준비 중' 하나
  assert.match(invest, /\{realSlot \? <span className=\{explore\.sheetSoon\} data-showcase-real-slot="">[^<]*준비 중<\/span> : null\}/, "실제 결제 자리는 눌리지 않는 '준비 중'");
  assert.match(read("app/plan/explore/showcase/[id]/page.tsx"), /realSlot=\{gate\.operator && showcaseRealPaySlot\(\)\}/, "운영자 + 스위치일 때만");
  // 아래 고정 단추는 하나
  assert.equal((detail.match(/data-showcase-dock=""/g) ?? []).length, 1, "아래 고정 자리는 하나");
  // 죽은 단추 없음(소스) — 모든 단추(AppButton · 칩 · 검정 알약 button)는 onClick 이 있거나 href(링크)
  for (const [name, src] of [["목록", section], ["상세", detail], ["투자", invest], ["확인 시트", strip(read("app/plan/explore/showcase/[id]/InvestConfirm.tsx"))]] as const) {
    const buttons = src.match(/<(?:AppButton|button)\b[^>]*>/g) ?? [];
    assert.ok(buttons.length > 0, `${name}: 단추가 있다`);
    for (const tag of buttons) assert.ok(/onClick=|href=/.test(tag), `${name}: 누를 데가 없는 단추 — ${tag.slice(0, 80)}`);
    assert.ok(!/href="#"|href=\{"#"\}/.test(src), `${name}: '#' 링크가 없다`);
  }
  // 경쟁 제품 이름 없음
  for (const path of ["lib/explore/showcase-data.ts", "lib/explore/showcase-store.ts", "lib/explore/crowdfund.ts", "app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", "app/plan/explore/showcase/[id]/InvestPanel.tsx", "app/plan/explore/showcase/[id]/OwnerSheet.tsx", "app/plan/explore/showcase/[id]/InvestConfirm.tsx", "app/plan/explore/showcase/[id]/not-found.tsx", "lib/explore/showcase-view.ts", "lib/explore/showcase-returns.ts", "app/plan/explore/showcase.module.css"]) assert.ok(!/피클|pickle/i.test(read(path)), `${path}: 경쟁 제품 이름이 없다`);
  const css = read("app/plan/explore/showcase.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), "색은 토큰(--app-*)만");
}

Promise.all([storeChecks, pledgeChecks]).then(() => console.log(`explore-showcase: ok (예시 사업 ${SHOWCASE_BUSINESSES.length}개 — 모의 모집 ${SHOWCASE_BUSINESSES.filter((b) => b.campaign).length}개)`)).catch((error) => { console.error(error); process.exit(1); });
