/*
 * 규칙 시험 — 운영자 계정은 홈페이지 AI(글 채우기 · 시안 그림 · 사진)의 '계정마다 하루 한도'에 막히지 않는다
 * (2026-12-18 사장님: 운영 확인 중 운영자 계정이 하루 3번에 막혀 옛 시안이 나옴 — "운영진 계정인데..?").
 *  a) 한 곳 판정(lib/landing/homepage-ai-limits.ts homepageAiAccountLimit): 손님 · 이메일 없는 계정은 가격표 값 그대로, 운영자 계정만 운영자 값
 *  b) 손님은 가격표 값에서 그대로 막히고, 운영자는 그 값을 넘어도 통과한다
 *  c) 하루 전체 합계(모든 손님 — 값이 드는 호출의 안전판)는 운영자도 막는다 — 계정 한도만 푼다
 *  e) 한도 풀기 스위치(HOMEPAGE_AI_LIMIT_OPEN) — 정확히 "1" 일 때만 로그인한 계정도 운영자 값 · 값이 없거나 다른 값이면 손님은 가격표 값 ·
 *     로그인하지 않은 손님은 켜져도 가격표 값 · 가격표 값이 0 이면 켜져도 0 · 운영 설정(wrangler.jsonc)에 켜져 있다(2026-12-24 사장님 "한도풀어")
 *  f) 글 채우기에도 하루 전체 합계(HOMEPAGE_AI_FILL_DAILY_TOTAL) — 계정 한도를 풀어도 하루에 나가는 값에 끝이 있다: 계정 자리 뒤에 합계 자리를 잡고,
 *     합계가 찼으면 계정 자리를 돌려주고 한도 거절(AI_FILL_LIMIT)로 끝난다. 합계는 운영자 값 여러 계정분보다 크고 하루 값이 2만 원을 넘지 않는다
 *  d) 세 길(ai-fill · ai-drafts · ai-photos)이 모두 그 한 곳을 지나 계정 한도를 정한다(가격표 값을 그대로 넘기지 않는다)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { memoryDailyUsageStore, reserveDailyUsage, type DailyUsageKind } from "../lib/daily-usage";
import { HOMEPAGE_AI_DRAFTS_DAILY_LIMIT, HOMEPAGE_AI_DRAFTS_DAILY_TOTAL, HOMEPAGE_AI_FILL_DAILY_LIMIT, HOMEPAGE_AI_FILL_DAILY_TOTAL, HOMEPAGE_AI_PHOTOS_DAILY_LIMIT } from "../lib/payments/domain";
import { homepageAiAccountLimit, HOMEPAGE_AI_LIMIT_OPEN_ENV, HOMEPAGE_AI_OPERATOR_DAILY_LIMIT } from "../lib/landing/homepage-ai-limits";
import { HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_DEFAULT } from "../lib/landing/ai-photos-config";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ENV = { HOMEPAGE_EDITOR_PREVIEW_EMAILS: "operator@example.test" };
const operator = { email: "Operator@example.test" };
const customers = [{ email: "customer@example.test" }, { email: null }, {}, null, undefined];
const KINDS: Array<{ kind: DailyUsageKind; base: number }> = [
  { kind: "landing-ai-fill", base: HOMEPAGE_AI_FILL_DAILY_LIMIT },
  { kind: "landing-ai-drafts", base: HOMEPAGE_AI_DRAFTS_DAILY_LIMIT },
  { kind: "landing-ai-photos", base: HOMEPAGE_AI_PHOTOS_DAILY_LIMIT },
];

async function main() {
  const saved = process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS;
  const savedOpen = process.env[HOMEPAGE_AI_LIMIT_OPEN_ENV];
  process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS = ENV.HOMEPAGE_EDITOR_PREVIEW_EMAILS;
  delete process.env[HOMEPAGE_AI_LIMIT_OPEN_ENV];
  try {
    // e) 한도 풀기 스위치
    {
      const signedIn = { email: "customer@example.test", userId: "user-1" };
      const guest = { email: null, userId: null };
      for (const { kind, base } of KINDS) {
        for (const value of [undefined, "", "0", "true", "on", "2"]) assert.equal(homepageAiAccountLimit(base, signedIn, { [HOMEPAGE_AI_LIMIT_OPEN_ENV]: value }), base, `${kind}: 스위치가 ${String(value)} 이면 로그인한 손님도 가격표 값`);
        assert.equal(homepageAiAccountLimit(base, signedIn, { [HOMEPAGE_AI_LIMIT_OPEN_ENV]: "1" }), HOMEPAGE_AI_OPERATOR_DAILY_LIMIT, `${kind}: 스위치가 1 이면 로그인한 계정은 운영자 값`);
        assert.equal(homepageAiAccountLimit(base, signedIn, { [HOMEPAGE_AI_LIMIT_OPEN_ENV]: " 1 " }), HOMEPAGE_AI_OPERATOR_DAILY_LIMIT, `${kind}: 앞뒤 빈칸은 본다`);
        for (const who of [guest, { email: "customer@example.test" }, {}, null, undefined]) assert.equal(homepageAiAccountLimit(base, who, { [HOMEPAGE_AI_LIMIT_OPEN_ENV]: "1" }), base, `${kind}: 로그인하지 않은 손님은 켜져도 가격표 값`);
        assert.equal(homepageAiAccountLimit(0, signedIn, { [HOMEPAGE_AI_LIMIT_OPEN_ENV]: "1" }), 0, `${kind}: 가격표 값이 0(닫힘)이면 켜져도 0`);
      }
      const vars = (JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;
      assert.equal(vars[HOMEPAGE_AI_LIMIT_OPEN_ENV], "1", "운영 설정에 한도 풀기가 켜져 있다(손님을 받기 시작하면 이 줄과 이 확인을 함께 바꾼다)");
    }

    // a) 한 곳 판정
    for (const { kind, base } of KINDS) {
      for (const who of customers) assert.equal(homepageAiAccountLimit(base, who), base, `${kind}: 손님 · 이메일 없는 계정은 가격표 값 그대로`);
      assert.equal(homepageAiAccountLimit(base, operator), HOMEPAGE_AI_OPERATOR_DAILY_LIMIT, `${kind}: 운영자 계정은 운영자 값`);
      assert.ok(HOMEPAGE_AI_OPERATOR_DAILY_LIMIT > base * 5, `${kind}: 운영자 값은 손님 값보다 넉넉하다`);
      assert.equal(homepageAiAccountLimit(0, operator), 0, `${kind}: 가격표 값이 0(닫힘)이면 운영자도 0`);
    }
    assert.ok(Number.isInteger(HOMEPAGE_AI_OPERATOR_DAILY_LIMIT), "운영자 값도 끝이 있는 숫자(무한이 아님)");
    assert.ok(HOMEPAGE_AI_OPERATOR_DAILY_LIMIT * 2 <= HOMEPAGE_AI_DRAFTS_DAILY_TOTAL, "운영자 값은 시안 하루 전체 합계의 절반 이하 — 운영자 시험이 손님 몫을 다 쓰지 않는다");
    assert.ok(HOMEPAGE_AI_OPERATOR_DAILY_LIMIT * 2 <= HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_DEFAULT, "운영자 값은 사진 하루 전체 합계의 절반 이하");

    // b) 손님은 그대로 막히고 운영자는 넘어도 통과
    for (const { kind, base } of KINDS) {
      const store = memoryDailyUsageStore();
      const tries = base + 3;
      let customerOk = 0; let operatorOk = 0;
      for (let i = 0; i < tries; i += 1) {
        if ((await reserveDailyUsage(kind, "customer-hash", homepageAiAccountLimit(base, customers[0]), { store })).ok) customerOk += 1;
        if ((await reserveDailyUsage(kind, "operator-hash", homepageAiAccountLimit(base, operator), { store })).ok) operatorOk += 1;
      }
      assert.equal(customerOk, base, `${kind}: 손님은 하루 ${base}번에서 막힌다`);
      assert.equal(operatorOk, tries, `${kind}: 운영자는 손님 한도를 넘어도 통과한다`);
    }

    // c) 전체 합계 안전판은 운영자도 막는다
    {
      const store = memoryDailyUsageStore();
      for (let i = 0; i < HOMEPAGE_AI_DRAFTS_DAILY_TOTAL; i += 1) assert.ok((await reserveDailyUsage("landing-ai-drafts-all", "all", HOMEPAGE_AI_DRAFTS_DAILY_TOTAL, { store })).ok);
      assert.equal((await reserveDailyUsage("landing-ai-drafts-all", "all", HOMEPAGE_AI_DRAFTS_DAILY_TOTAL, { store })).ok, false, "전체 합계가 차면 더 못 잡는다");
      const limits = read("lib/landing/homepage-ai-limits.ts");
      assert.ok(!/TOTAL/.test(limits.replace(/\/\*[\s\S]*?\*\//g, "")), "한 곳 판정은 전체 합계 값을 건드리지 않는다");
    }

    // f) 글 채우기 하루 전체 합계
    {
      assert.ok(Number.isInteger(HOMEPAGE_AI_FILL_DAILY_TOTAL) && HOMEPAGE_AI_FILL_DAILY_TOTAL >= HOMEPAGE_AI_OPERATOR_DAILY_LIMIT * 5, "합계는 운영자 값 다섯 계정분 이상 — 예시 사업을 만드는 계정 하나가 손님 몫을 다 쓰지 않는다");
      assert.ok(HOMEPAGE_AI_FILL_DAILY_TOTAL * 120 <= 20_000, "하루에 나가는 글 채우기 값은 많아야 2만 원(1회 약 120원)");
      const store = memoryDailyUsageStore();
      for (let i = 0; i < HOMEPAGE_AI_FILL_DAILY_TOTAL; i += 1) assert.ok((await reserveDailyUsage("landing-ai-fill-all", "all", HOMEPAGE_AI_FILL_DAILY_TOTAL, { store })).ok);
      assert.equal((await reserveDailyUsage("landing-ai-fill-all", "all", HOMEPAGE_AI_FILL_DAILY_TOTAL, { store })).ok, false, "합계가 차면 더 못 잡는다");
      const route = read("app/api/projects/[projectId]/landing/ai-fill/route.ts");
      const mineAt = route.indexOf('reserveDailyUsage("landing-ai-fill", identity.hash, limit)');
      const allAt = route.indexOf('reserveDailyUsage("landing-ai-fill-all", AI_FILL_TOTAL_OWNER, HOMEPAGE_AI_FILL_DAILY_TOTAL)');
      const aiAt = route.indexOf("completeJson(");
      assert.ok(mineAt > 0 && allAt > mineAt && aiAt > allAt, "계정 자리 → 합계 자리 → AI 호출 차례");
      assert.ok(route.includes("if (mine.ok && all && !all.ok) await mine.release();"), "합계가 찼으면 계정 자리를 돌려준다");
      assert.ok(route.includes("release: async () => { await all.release(); await mine.release(); }"), "AI 를 부르기 전에 끝나면 두 자리를 함께 돌려준다");
      assert.match(route, /mine\.ok \? "오늘은 AI 채우기가 모두 찼어요[^"]+" : `AI 채우기는 하루 \$\{limit\}번까지/, "합계가 찬 거절은 계정 횟수를 말하지 않는다(내 횟수가 남았는데 '하루 N번까지'는 틀린 말)");
    }

    // d) 세 길이 모두 한 곳을 지난다
    const fill = read("app/api/projects/[projectId]/landing/ai-fill/route.ts");
    const drafts = read("app/api/projects/[projectId]/landing/ai-drafts/route.ts");
    const photos = read("app/api/projects/[projectId]/landing/ai-photos/route.ts");
    assert.ok(fill.includes("const limit = homepageAiAccountLimit(HOMEPAGE_AI_FILL_DAILY_LIMIT, identity);"), "글 채우기: 계정 한도는 한 곳 판정으로");
    assert.ok(drafts.includes("account: homepageAiAccountLimit(HOMEPAGE_AI_DRAFTS_DAILY_LIMIT, identity)"), "시안: 계정 한도는 한 곳 판정으로");
    assert.ok(photos.includes("account: homepageAiAccountLimit(HOMEPAGE_AI_PHOTOS_DAILY_LIMIT, identity)"), "사진: 계정 한도는 한 곳 판정으로");
    for (const [name, source] of [["ai-fill", fill], ["ai-drafts", drafts], ["ai-photos", photos]] as const) {
      const raw = source.replace(/homepageAiAccountLimit\(HOMEPAGE_AI_(FILL|DRAFTS|PHOTOS)_DAILY_LIMIT, identity\)/g, "").replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => !line.startsWith("import "));
      assert.ok(!raw.some((line) => /HOMEPAGE_AI_(FILL|DRAFTS|PHOTOS)_DAILY_LIMIT/.test(line)), `${name}: 가격표 값을 한 곳 판정 없이 쓰지 않는다`);
    }
    console.log("homepage-ai-operator-limit: 운영자 계정은 홈페이지 AI 계정 한도에 안 막힘 · 손님은 그대로 · 전체 합계는 운영자도 막음 — 통과");
  } finally {
    if (saved === undefined) delete process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS; else process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS = saved;
    if (savedOpen === undefined) delete process.env[HOMEPAGE_AI_LIMIT_OPEN_ENV]; else process.env[HOMEPAGE_AI_LIMIT_OPEN_ENV] = savedOpen;
  }
}
main().catch((error) => { console.error(error); process.exit(1); });
