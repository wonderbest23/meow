import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  SHOWCASE_BUSINESSES, SHOWCASE_EXAMPLE_NOTICE, SHOWCASE_FAIL_LINE, SHOWCASE_MIN_DAYS, SHOWCASE_REWARD_TYPES, SHOWCASE_SCREEN_TEXT_TABLES,
  showcaseAmounts, showcaseCampaignState, showcaseCheckPledge, showcaseDeliverLabel, showcaseInvestWord, showcaseMoneyBackWord, showcaseRewardFor, showcaseSettle,
} from "../lib/explore/showcase-data";
import { parseShowcaseListState } from "../lib/explore/showcase-view";
import { createMockShowcaseRepository, memoryShowcaseStorage, parseShowcaseReactions } from "../lib/explore/showcase-store";

/*
 * 사업 구경 펀딩 = 보상형 하나(2026-12-09 사장님 "과감하게 포기하자, 다른 방향으로 가자") — 돈을 넣고 이익 · 지분을 받는 투자형은 완전히 포기했다.
 * 앱은 돈을 내고 물건 · 서비스 · 이용권 · 멤버십을 받는 후원 · 선주문 펀딩 하나로 간다. 이 시험이 지키는 규칙
 *   (1) 종류 하나 — 모집에 종류 칸이 없고, 모든 모집이 보상 목록을 가진다(수익배분형 · 지분형 갈래 · 계산 파일 · 결제 자리 스위치가 없다)
 *   (2) 금지 낱말 한 표 — 돈으로 돌려주는 약속(수익 · 이자 · 배당 · 원금 · 지분 · 몇 % 돌려드림 · 캐시백 …)이 보상 글 · 펀딩 화면 글 · 화면 파일에 한 글자도 없다
 *   (3) 보상이 말이 된다 — 1,000원 단위 · 작은 것부터 · 종류 표에 있음 · 이용권은 몇 회/얼마 동안을 밝힘 · 평균 참여 금액이 보상 금액 사이 · 보내는 때는 마감 다음 달부터 몇 달 안
 *   (4) 옛 저장값 — 투자형 시절의 모의 참여(저장소 i 칸) · 보상 금액이 아닌 참여 · 목록의 '방식' 칩 값은 읽을 때 조용히 버리고, 응원 · 저장은 그대로
 *   (5) 화면에 투자 낱말 없음 — 찾아보기 · 맡길 일 · 시작 노트 · 직원 연결 아이디어 · i18n 다섯 나라 표(주석 빼고)
 *   (6) 지운 계산 시험(explore-crowdfund)이 지키던 규칙 중 보상형에도 맞는 것 — 원 단위 · 날짜(모집 기간) · 남은 금액 · 마감 · 가득 참 · 목표 미달이면 모두 취소(100%)
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const strip = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const walk = (dir: string): string[] => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir)).flatMap((name) => { const path = `${dir}/${name}`; return statSync(join(ROOT, path)).isDirectory() ? walk(path) : [path]; }) : []);
const funded = SHOWCASE_BUSINESSES.filter((b) => b.campaign);
const NOW = new Date("2026-12-10T12:00:00+09:00");

// ── (1) 종류 하나 ──
{
  assert.ok(funded.length >= 30, `예시 모집이 30곳 안팎(${funded.length}곳)`);
  for (const b of funded) {
    const c = b.campaign!;
    assert.ok(!("kind" in c), `${b.id}: 모집에 종류 칸이 없다(보상형 하나)`);
    assert.ok(!("terms" in c) && !("dividendExample" in c), `${b.id}: 수익 배분 · 지분 조건이 없다`);
    assert.ok(Array.isArray(c.rewards) && c.rewards.length >= 2, `${b.id}: 보상 목록이 있다`);
  }
  for (const gone of ["lib/explore/crowdfund.ts", "lib/explore/showcase-returns.ts", "lib/explore/showcase-config.ts", "scripts/explore-crowdfund.test.ts", "app/plan/explore/showcase/[id]/InvestPanel.tsx", "app/plan/explore/showcase/[id]/InvestConfirm.tsx"])
    assert.ok(!existsSync(join(ROOT, gone)), `${gone}: 투자형 계산 · 화면은 기능과 함께 지웠다`);
  assert.ok(!/SHOWCASE_REAL_PAY_SLOT/.test(read("ops/feature-switches.ts")), "투자 시절 '실제 결제 자리' 스위치가 없다(실제 결제는 새 펀딩 부품이 잇는다)");
  const section = strip(read("app/plan/explore/ShowcaseSection.tsx"));
  assert.ok(!/data-showcase-kind|SHOWCASE_FUND_KINDS/.test(section), "종류가 하나라 종류 칩(보상형 · 수익배분형 · 지분형)이 없다");
}

// ── (2) 금지 낱말 한 표 ──
{
  // 표가 실제로 잡는지 — 떨어뜨려 보기
  for (const bad of ["수익 나눔", "연 5% 이자", "배당 예정", "원금 보장", "지분 1%", "구매액 10% 돌려드려요", "캐시백 3천 원", "적립금 5%", "주식으로 드려요", "투자 상품", "현금으로 돌려드려요"]) assert.ok(showcaseMoneyBackWord(bad), `금지 낱말 표가 '${bad}' 를 잡는다`);
  for (const ok of ["귤 5kg 한 상자", "반찬 꾸러미 4회", "1년 이용권 · 얼리버드", "이름 새긴 나무패", "석 달 안에 써요"]) assert.equal(showcaseMoneyBackWord(ok), null, `'${ok}' 는 보상 글로 괜찮다`);
  for (const b of funded) for (const reward of b.campaign!.rewards) {
    const word = showcaseMoneyBackWord(`${reward.title} ${reward.note}`);
    assert.equal(word, null, `${b.id}: 보상 '${reward.title} · ${reward.note}' 에 돈으로 돌려주는 말 '${word}'`);
  }
  // 펀딩 화면 글(표) — 숫자 % 는 수수료 · 목표(100%) 같은 사실 글이라 낱말만 본다
  for (const [name, table] of Object.entries(SHOWCASE_SCREEN_TEXT_TABLES)) {
    for (const text of Object.values(table as Record<string, unknown>).flatMap((value) => (typeof value === "function" ? [(value as (...a: string[]) => string)("1만 원", "2027년 2월", "7")] : typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [])))
      assert.equal(showcaseMoneyBackWord(text, { percent: false }), null, `${name}: '${text}' 에 돈으로 돌려주는 말`);
  }
  for (const file of ["app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", "app/plan/explore/showcase/[id]/RewardPanel.tsx", "app/plan/explore/showcase/[id]/RewardConfirm.tsx", "app/plan/explore/showcase/[id]/OwnerSheet.tsx", "app/plan/explore/showcase/[id]/not-found.tsx"]) {
    const word = showcaseMoneyBackWord(strip(read(file)), { percent: false });
    assert.equal(word, null, `${file}: 화면 파일에 돈으로 돌려주는 말 '${word}'`);
  }
  assert.equal(SHOWCASE_EXAMPLE_NOTICE, "예시 모집이에요 · 실제 결제는 되지 않아요");
  assert.equal(SHOWCASE_FAIL_LINE, "목표(100%)에 못 미치면 모두 취소돼요", "보상형에는 법정 80% 기준이 없다 — 목표에 못 미치면 모두 취소");
}

// ── (3) 보상이 말이 된다 ──
{
  const types = new Set(SHOWCASE_REWARD_TYPES.map((item) => item.id));
  const COUNT = /\d+ ?(회|개월|개|장|봉|병|벌|명|kg|g|주|인)|시간|반나절|한 달|두 달|석 달|반년|1년|하룻밤|한 기|한 번|하나|둘|셋|넷/;
  const month = (ym: string) => { const [y, m] = ym.split("-").map(Number); return y * 12 + m; };
  for (const b of funded) {
    const c = b.campaign!;
    assert.ok(c.rewards.length >= 2 && c.rewards.length <= 4, `${b.id}: 보상 2~4단계`);
    c.rewards.forEach((reward, index) => {
      assert.ok(types.has(reward.type), `${b.id}: 보상 종류 '${reward.type}' 가 표에 있다`);
      assert.ok(Number.isInteger(reward.amount) && reward.amount >= 1000 && reward.amount % 1000 === 0 && reward.amount <= 300_000, `${b.id}: 보상 금액은 1,000원 단위 · 30만 원까지(${reward.amount})`);
      assert.ok(index === 0 || reward.amount > c.rewards[index - 1].amount, `${b.id}: 보상은 금액이 작은 것부터`);
      assert.ok(reward.title.length >= 2 && reward.title.length <= 16 && reward.note.length >= 2 && reward.note.length <= 24, `${b.id}: 보상 이름 2~16자 · 덧말 2~24자 — ${reward.title} / ${reward.note}`);
      if (reward.type === "pass" || reward.type === "class" || reward.type === "membership") assert.match(`${reward.title} ${reward.note}`, COUNT, `${b.id}: 이용권 · 수업 · 멤버십 '${reward.title}' 은 몇 회 · 얼마 동안인지 밝힌다`);
    });
    assert.equal(new Set(c.rewards.map((reward) => reward.title)).size, c.rewards.length, `${b.id}: 보상 이름이 겹치지 않는다`);
    // 많이 살수록 한 번 값이 비싸지지 않는다 — 이름이 같은 'N회' 이용권끼리(2026-12-09 표를 읽다 찾음: 도시락 3회가 10회보다 한 번 값이 쌌다)
    const groups = new Map<string, Array<{ n: number; each: number; title: string }>>();
    for (const reward of c.rewards) { const n = Number(reward.title.match(/(\d+)회/)?.[1] ?? 0); if (!n) continue; const key = reward.title.replace(/\d+회/, "#"); groups.set(key, [...(groups.get(key) ?? []), { n, each: reward.amount / n, title: reward.title }]); }
    for (const list of groups.values()) { const perUse = [...list].sort((x, y) => x.n - y.n); perUse.slice(1).forEach((item, index) => assert.ok(item.each <= perUse[index].each, `${b.id}: '${item.title}' 한 번 값 ${Math.round(item.each)}원이 '${perUse[index].title}'(${Math.round(perUse[index].each)}원)보다 비싸다`)); }
    // 수량이 말이 된다 — 참여한 사람 한 명 평균 금액이 가장 싼 보상과 가장 비싼 보상 사이
    const avg = c.raised / c.backers;
    assert.ok(avg >= c.rewards[0].amount && avg <= c.rewards.at(-1)!.amount, `${b.id}: 평균 참여 ${Math.round(avg).toLocaleString("ko-KR")}원이 보상 금액(${c.rewards[0].amount.toLocaleString("ko-KR")}~${c.rewards.at(-1)!.amount.toLocaleString("ko-KR")}원) 사이`);
    // 보내는 때 — 마감한 다음 달부터, 영업 중은 석 달 · 준비 중은 넉 달 안(가게를 열 시간)
    assert.match(c.deliverBy, /^20\d{2}-(0[1-9]|1[0-2])$/, `${b.id}: 보내는 달 형식`);
    const gap = month(c.deliverBy) - month(c.endsAt.slice(0, 7));
    assert.ok(gap >= 1 && gap <= (b.stage === "open" ? 3 : 4), `${b.id}: 보내는 때(${c.deliverBy})는 마감(${c.endsAt}) 다음 달부터 ${b.stage === "open" ? 3 : 4}달 안`);
    assert.match(showcaseDeliverLabel(c.deliverBy), /^20\d{2}년 (1[0-2]|[1-9])월$/, `${b.id}: 보내는 달 글`);
  }
  assert.equal(showcaseDeliverLabel("2027-02"), "2027년 2월");
  assert.equal(showcaseDeliverLabel("2027-11"), "2027년 11월");
}

// ── (6) 옮긴 규칙 — 원 단위 · 날짜 · 남은 금액 · 마감 · 가득 참 · 목표 미달 취소 ──
{
  for (const b of funded) {
    const c = b.campaign!;
    assert.ok(c.goal % 1000 === 0 && c.raised % 1000 === 0 && c.raised <= c.goal, `${b.id}: 금액은 1,000원 단위 · 모은 돈 ≤ 목표`);
    const days = (Date.parse(c.endsAt) - Date.parse(c.startsAt)) / 86_400_000;
    assert.ok(days >= SHOWCASE_MIN_DAYS, `${b.id}: 모집 기간 ${SHOWCASE_MIN_DAYS}일 이상(${days}일)`);
    const remaining = c.goal - c.raised;
    assert.deepEqual(showcaseAmounts(c), c.rewards.map((reward) => reward.amount).filter((amount) => amount <= remaining), `${b.id}: 고를 금액 = 남은 금액 안의 보상 금액`);
    for (const reward of c.rewards) {
      const check = showcaseCheckPledge(c, reward.amount, NOW);
      assert.equal(check.ok, reward.amount <= remaining, `${b.id}: ${reward.amount}원 보상 — 남은 금액(${remaining}) 안이면 된다`);
      assert.equal(showcaseRewardFor(c, reward.amount)?.title, reward.title);
    }
    assert.equal(showcaseCheckPledge(c, c.rewards[0].amount + 500, NOW).ok, false, `${b.id}: 보상 금액이 아니면 막힌다`);
    assert.equal(showcaseCheckPledge(c, c.rewards[0].amount, new Date("2027-06-01T00:00:00+09:00")).ok, false, `${b.id}: 마감 뒤엔 막힌다`);
    assert.equal(showcaseCheckPledge(c, c.rewards[0].amount, new Date("2026-01-01T00:00:00+09:00")).ok, false, `${b.id}: 시작 전엔 막힌다`);
    assert.equal(showcaseCheckPledge({ ...c, raised: c.goal }, c.rewards[0].amount, NOW).ok, false, `${b.id}: 가득 차면 막힌다`);
    assert.equal(showcaseCampaignState({ ...c, raised: c.goal }, NOW).label, "목표를 다 모았어요", `${b.id}: 가득 차면 '목표를 다 모았어요'`);
  }
  // 목표 미달 = 모두 취소(100%), 다 모으면 수수료는 사업자 쪽에서만(원 단위 버림)
  const failed = showcaseSettle({ goal: 1_000_000, pledges: [300_000, 699_000], feeRate: 0.07 });
  assert.deepEqual(failed, { status: "failed", raised: 999_000, refunds: [300_000, 699_000], fee: 0, ownerReceives: 0 }, "999,000원 / 목표 100만 원 → 모두 취소 · 모두 돌려줌(80%가 아니라 100%)");
  const done = showcaseSettle({ goal: 1_000_000, pledges: [333_333, 666_667, 1_001], feeRate: 0.07 });
  assert.equal(done.status, "success");
  assert.equal(done.fee, Math.floor(1_001_001 * 0.07), "수수료는 원 단위 버림");
  assert.equal(done.fee + done.ownerReceives, done.raised, "수수료 + 사업자가 받는 돈 = 모은 돈");
  assert.deepEqual(done.refunds, [0, 0, 0]);
  assert.equal(showcaseSettle({ goal: 1_000_000, pledges: [1_000_000], feeRate: 0.05 }).status, "success", "딱 목표면 성공");
}

// ── (4) 옛 저장값 ──
const storeChecks = (async () => {
  const sodam = SHOWCASE_BUSINESSES.find((b) => b.id === "sodam-banchan")!;
  const reward = sodam.campaign!.rewards[0].amount;
  // 투자형 시절 저장(i 칸 = 모의 투자 · 참여) — 읽을 때 조용히 버리고, 응원 · 저장은 그대로
  const legacy = JSON.stringify({ c: ["sodam-banchan"], s: ["alley-lunchbox"], r: [], i: { "sodam-banchan": { amount: 5000, at: "2026-12-08T03:00:00.000Z" }, "turns-on-again": { amount: 10000, at: "2026-12-08T04:00:00.000Z" } }, k: {}, q: {} });
  const parsed = parseShowcaseReactions(legacy);
  assert.deepEqual(parsed.c, ["sodam-banchan"], "옛 저장의 응원은 남는다");
  assert.deepEqual(parsed.s, ["alley-lunchbox"], "옛 저장의 관심 저장은 남는다");
  assert.deepEqual(parsed.p, {}, "투자형 시절 모의 참여(i 칸)는 버린다");
  assert.ok(!("i" in parsed), "옛 i 칸을 다시 쓰지 않는다");
  // 보상 금액이 아닌 참여 · 모집 없는 사업의 참여도 버린다
  const odd = parseShowcaseReactions(JSON.stringify({ p: { "sodam-banchan": { amount: reward + 1000, at: "2026-12-08T03:00:00.000Z" }, "wheel-bunsik": { amount: 10000, at: "x" }, "alley-lunchbox": { amount: SHOWCASE_BUSINESSES.find((b) => b.id === "alley-lunchbox")!.campaign!.rewards[1].amount, at: "2026-12-08T03:00:00.000Z" } } }));
  assert.deepEqual(Object.keys(odd.p), ["alley-lunchbox"], "보상 금액과 같은 참여만 남는다");
  // 화면이 깨지지 않는다 — 저장소가 옛 값으로도 목록 · 상세 상태를 돌려준다
  const repo = createMockShowcaseRepository(memoryShowcaseStorage(legacy), () => NOW);
  assert.deepEqual(await repo.pledges(), [], "내 참여 목록은 비어 있다(깨지지 않는다)");
  const viewer = await repo.viewer("sodam-banchan");
  assert.ok(viewer.cheered && viewer.pledge === null, "상세: 응원은 남고 참여는 없다");
  const joined = await repo.react("sodam-banchan", { kind: "pledge", amount: reward });
  assert.ok(joined.ok && joined.state.pledge?.amount === reward, "옛 값 위에서도 새로 참여할 수 있다");
  assert.equal((await repo.react("sodam-banchan", { kind: "pledge", amount: reward + 1000 })).ok, false, "보상 금액이 아니면 막힌다");
  // 목록 상태 — 옛 '방식' 칩 값(kind)은 버리고 나머지는 되살린다
  const old = { purpose: "fund", chip: "food", stage: "open", cost: "under5m", sort: "latest", kind: "equity", fundSort: "raised", shown: 12, scroll: 300 };
  const state = parseShowcaseListState(JSON.stringify(old));
  assert.ok(state && state.purpose === "fund" && state.fundSort === "raised" && state.shown === 12, "옛 목록 상태도 되살아난다");
  assert.ok(state && !("kind" in state), "옛 방식 칩 값은 버린다");
})();

// ── (5) 화면에 투자 낱말 없음 ──
{
  for (const bad of ["조각투자", "모의 투자", "수익 배분", "수익배분형", "지분형", "배당"]) assert.ok(showcaseInvestWord(bad), `투자 낱말 표가 '${bad}' 를 잡는다`);
  /*
   * 남겨도 되는 줄 — 손님이 자기 사업을 위해 하는 서류 일(우리가 투자를 모으는 것이 아니다). 줄 글 그대로 적는다(지금은 없음).
   */
  const ALLOWED: readonly string[] = [];
  const files = [...walk("lib/explore"), ...walk("app/plan/explore"), ...walk("lib/people"), ...["ko", "en", "ja", "zh", "vi"].map((lang) => `lib/i18n/messages/${lang}.ts`)].filter((file) => /\.(ts|tsx|css)$/.test(file));
  assert.ok(files.length > 20, `검사할 파일이 있다(${files.length}개)`);
  const hits: string[] = [];
  for (const file of files) for (const line of strip(read(file)).split("\n")) {
    const word = showcaseInvestWord(line);
    if (word && !ALLOWED.some((allowed) => line.includes(allowed))) hits.push(`${file}: '${word}' — ${line.trim().slice(0, 80)}`);
  }
  assert.deepEqual(hits, [], "손님에게 보이는 글에 투자 낱말이 없다");
  assert.ok(!/펀딩 · 투자/.test(read("lib/explore/showcase-data.ts")), "칩 '펀딩 · 투자' → '펀딩'");
}

storeChecks.then(() => console.log(`explore-reward-only: ok (예시 모집 ${funded.length}곳 — 모두 보상형)`)).catch((error) => { console.error(error); process.exit(1); });
