import assert from "node:assert/strict";

/*
 * 규칙: 가격 찾기에서 손님에게 보이는 '찾아본 곳' · '출처'는 그 서비스의 가격 페이지 후보였던 사이트만 — 백과사전 · 블로그 · 글쓰기 플랫폼 · 영상 · 쇼핑몰 만들기 도구는 빠지고,
 * 한글 주소(xn--)는 한글로 보이며(풀리지 않으면 뺀다), 남는 곳이 없으면 그 줄을 통째로 뺀다.
 * 2026-12-09 손님 대화 점검 4차 13~19: '찾아본 곳: en.wikipedia.org · brunch.co.kr · shopify.com · tilnote.io · xn--5y2b15cbufe5hwua75q.kr'.
 * 표 한 곳: data/providers/not-price-sources.json (읽는 곳 lib/providers/tools.ts lookedHosts). 실제 AI 0 · 네트워크 0.
 *   1) 표 — 호스트 모양(소문자 · 점 있음 · 스킴/경로 없음) · 같은 이름 두 번 없음
 *   2) 표의 사이트와 그 하위 호스트(blog.naver.com · m.blog.naver.com · ko.wikipedia.org)는 빠진다 · 가격 페이지 사이트는 남는다
 *   3) 한글 주소는 한글로 · 풀리지 않는 xn-- 는 뺀다
 *   4) 남는 곳이 없으면 '찾아본 곳:' 줄 없이 '찾지 못했어요' 한 줄 — 4차 점검의 실제 목록 넷 모두
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const { matchService } = await import("../lib/providers/services");
  const lookedHosts = tools.lookedHosts as ((urls: readonly string[]) => string) | undefined;
  const NOT = (tools.NOT_PRICE_SOURCES ?? []) as readonly string[];

  await rule("1) 표 — 호스트 모양 · 같은 이름 두 번 없음", () => {
    assert.ok(NOT.length >= 10, "표가 있다");
    for (const host of NOT) assert.match(host, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, host);
    assert.equal(new Set(NOT).size, NOT.length, "같은 이름 두 번");
  });

  await rule("2) 백과사전 · 블로그 · 플랫폼은 빠지고 가격 페이지 사이트는 남는다", () => {
    assert.equal(typeof lookedHosts, "function", "lookedHosts");
    const urls = ["https://en.wikipedia.org/wiki/Sign", "https://ko.wikipedia.org/x", "https://brunch.co.kr/@a/1", "https://m.blog.naver.com/a/1", "https://www.shopify.com/kr/blog/x", "https://tilnote.io/pages/x", "https://www.youtube.com/watch?v=1", "https://mark-up.kr/cost-guide.php", "https://thr-law.co.kr/x"];
    assert.equal(lookedHosts!(urls), "mark-up.kr, thr-law.co.kr");
  });

  await rule("3) 한글 주소는 한글로 · 풀리지 않는 xn-- 는 뺀다", () => {
    const shown = lookedHosts!(["https://xn--5y2b15cbufe5hwua75q.kr/price", "https://reg.help-me.kr/pricing"]);
    assert.doesNotMatch(shown, /xn--/, shown);
    assert.match(shown, /[가-힣]+\.kr/, `한글 주소: ${shown}`);
    assert.ok(shown.endsWith("reg.help-me.kr"));
    assert.equal(lookedHosts!(["https://xn--zz-broken.kr/"]), "", "풀리지 않으면 뺀다");
  });

  await rule("4) 남는 곳이 없으면 '찾아본 곳:' 줄이 없다 — 4차 점검의 실제 목록", () => {
    const seen = [
      ["https://shopify.com/a", "https://tilnote.io/b", "https://en.wikipedia.org/c"],
      ["https://en.wikipedia.org/a", "https://brunch.co.kr/b"],
    ];
    for (const urls of seen) {
      const text = tools.priceTail(matchService("로고 제작"), [], urls, "");
      assert.doesNotMatch(text, /찾아본 곳:/, text);
      assert.match(text, /가격을 올려 둔 곳이 없었어요/); // 2026-12-10 점검 7차: 못 찾은 말 문장이 바뀜(PRICE_SAY.none)
    }
    // 2026-12-09 점검 5차 D: 못 찾은 답의 '찾아본 곳'은 등록된 가격 페이지만(허락 표) — 간판은 등록된 곳이 없어 줄이 없고, 세무는 등록된 곳(findsemusa.com)만 남는다
    const mixed = tools.priceTail(matchService("간판 제작"), [], ["https://miso.kr/a", "https://soomgo.com/b", "https://en.wikipedia.org/c"], "");
    assert.doesNotMatch(mixed, /찾아본 곳(:|은)/, mixed);
    const tax = tools.priceTail(matchService("세무사 기장료"), [], ["https://www.findsemusa.com/hub/x", "https://soomgo.com/b"], "");
    // 2026-12-10 점검 7차 11: 찾아본 곳은 주소가 아니라 표의 이름으로 한 문장(lookedNames — scripts/rule-price-zero-clean.test.ts)
    assert.match(tax, /^찾아줘세무사에서 찾아봤지만, 가격을 올려 둔 곳은 없었어요\.(\n|$)/, tax);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-looked-hosts: all rules passed");
}
void main();
