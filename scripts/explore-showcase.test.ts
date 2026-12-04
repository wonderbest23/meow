import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CROWDFUND_ISSUE_LIMIT, CROWDFUND_MIN_DAYS } from "../lib/explore/crowdfund";
import {
  SHOWCASE_BUSINESSES, SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_INVEST_AMOUNTS, SHOWCASE_INVEST_NOTICE, SHOWCASE_STAGES,
  showcaseById, showcaseCampaignOpen, showcaseList, showcaseSentence, showcaseStartHref,
} from "../lib/explore/showcase-data";
import { createMockShowcaseRepository, memoryShowcaseStorage, parseShowcaseReactions } from "../lib/explore/showcase-store";
import { EXPLORE_TASKS } from "../lib/explore/tasks";

/*
 * 사업 구경(둘러보기 아래 '이런 사업은 어때요') 규칙 — 목업 자료 · 저장소 · 화면 소스(크롬 없이 PR 마다). 눌러 보는 쪽은 scripts/ui-rules.mjs '사업 구경'.
 *   (a) 목업 자료 모양 — 필수 칸 · 범위 값 · 업종 다양 · 유명 브랜드 이름 없음 · 한 일은 '지금 되는 일'만
 *   (b) 모든 목업 사업에 '예시' 표시가 화면에 있다(목록 머리 · 카드마다 · 상세 맨 위)
 *   (c) 투자 화면: 모의 투자 안내 줄이 있고, 결제 · 계좌 · 송금 · 본인확인 · 연락처 입력칸이 없다(금액은 단추로만)
 *   (d) 카드 · 상세의 모든 단추는 동작으로 이어진다(onClick 이 있거나 href 가 있다) — 진짜로 눌러 보는 쪽은 ui-rules
 *   (e) [이 사업처럼 시작하기]는 사업 번호만 싣는다(문장은 표에서)
 *   (f) 저장소: 응원 · 저장 · 단골 · 모의 투자 · 협업 · 질문이 저장되고, 손댄 값은 걸러진다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// ── (a) 목업 자료 모양 ──
{
  assert.ok(SHOWCASE_BUSINESSES.length >= 28 && SHOWCASE_BUSINESSES.length <= 40, `사업은 30개 안팎(${SHOWCASE_BUSINESSES.length}개)`);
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
      } else {
        assert.equal(c.terms.pricePerShare, 1000, `${b.id}: 지분형은 1주 1,000원(1,000원 단위로 살 수 있게)`);
        assert.ok(c.terms.sharesBefore > 0 && c.dividendExample >= 0, `${b.id}: 기존 주식 수 · 예시 배당`);
        if (b.stage !== "open") assert.equal(c.dividendExample, 0, `${b.id}: 영업 전 사업은 배당 예시가 없다`);
      }
    }
  }
  for (const c of cats) assert.ok(SHOWCASE_BUSINESSES.filter((b) => b.category === c).length >= 3, `${c}: 업종마다 3개 이상`);
  for (const s of stages) assert.ok(SHOWCASE_BUSINESSES.some((b) => b.stage === s), `${s}: 단계마다 사업이 있다`);
  for (const c of costs) assert.ok(SHOWCASE_BUSINESSES.some((b) => b.costBand === c), `${c}: 비용대마다 사업이 있다`);
  assert.ok(SHOWCASE_BUSINESSES.some((b) => b.campaign?.kind === "revenue") && SHOWCASE_BUSINESSES.some((b) => b.campaign?.kind === "equity"), "수익배분형 · 지분형 둘 다 있다");
  assert.ok(SHOWCASE_BUSINESSES.filter((b) => b.campaign).every((b) => showcaseCampaignOpen(b.campaign!, new Date("2026-12-10T12:00:00+09:00"))), "오픈 무렵(12월)에는 모든 모집이 열려 있다");
  assert.deepEqual(SHOWCASE_INVEST_AMOUNTS.slice(0, 2), [1000, 2000], "1,000원 · 2,000원부터 고를 수 있다");
}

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
  assert.match(explore, /<ShowcaseSection \/>/, "둘러보기 맨 아래에 사업 구경");
  assert.match(SHOWCASE_EXAMPLE_LABEL, /예시/);
  assert.match(section, /\{SHOWCASE_EXAMPLE_LABEL\}/, "목록 머리에 '예시로 만든 사업이에요'");
  assert.match(section, /data-showcase-card=[\s\S]*?<StatusBadge tone="neutral">예시<\/StatusBadge>/, "카드마다 '예시'");
  assert.match(detail, /data-showcase-example=""[^>]*>\{SHOWCASE_EXAMPLE_LABEL\}/, "상세 맨 위에 '예시로 만든 사업이에요'");
  assert.match(detail, /대표 \{business\.owner\}\(가명\)/, "대표 이름에 '(가명)'");
  // 투자 화면 — 안내 줄 · 입력칸 없음
  assert.equal(SHOWCASE_INVEST_NOTICE, "모의 투자예요 · 실제 돈이 오가지 않아요");
  assert.match(invest, /\{SHOWCASE_INVEST_NOTICE\}/, "투자 화면에 모의 투자 안내 줄");
  assert.ok(!/<input|<TextField|<TextArea|<Select|<textarea|<select|contentEditable/i.test(invest), "투자 화면에 입력칸이 없다(금액은 단추로만)");
  assert.ok(!/계좌|카드 ?번호|송금하|입금|주민|본인 ?확인|휴대폰 ?번호|전화번호|이메일|연락처|비밀번호|결제하기|nicepay|\/api\/payments/i.test(invest + detail), "결제 · 계좌 · 송금 · 본인확인 · 연락처 말과 길이 없다");
  assert.ok(!/fetch\(|\/api\//.test(invest + detail + section), "사업 구경 화면은 서버로 아무것도 보내지 않는다(이 기기 저장)");
  // 죽은 단추 없음(소스) — 모든 단추(AppButton · 칩 · 검정 알약 button)는 onClick 이 있거나 href(링크)
  for (const [name, src] of [["목록", section], ["상세", detail], ["투자", invest]] as const) {
    const buttons = src.match(/<(?:AppButton|button)\b[^>]*>/g) ?? [];
    assert.ok(buttons.length > 0, `${name}: 단추가 있다`);
    for (const tag of buttons) assert.ok(/onClick=|href=/.test(tag), `${name}: 누를 데가 없는 단추 — ${tag.slice(0, 80)}`);
    assert.ok(!/href="#"|href=\{"#"\}/.test(src), `${name}: '#' 링크가 없다`);
  }
  // 경쟁 제품 이름 없음
  for (const path of ["lib/explore/showcase-data.ts", "lib/explore/showcase-store.ts", "lib/explore/crowdfund.ts", "app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", "app/plan/explore/showcase/[id]/InvestPanel.tsx", "app/plan/explore/showcase.module.css"]) assert.ok(!/피클|pickle/i.test(read(path)), `${path}: 경쟁 제품 이름이 없다`);
  const css = read("app/plan/explore/showcase.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), "색은 토큰(--app-*)만");
}

storeChecks.then(() => console.log(`explore-showcase: ok (예시 사업 ${SHOWCASE_BUSINESSES.length}개 — 모의 모집 ${SHOWCASE_BUSINESSES.filter((b) => b.campaign).length}개)`)).catch((error) => { console.error(error); process.exit(1); });
