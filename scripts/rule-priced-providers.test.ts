import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FALLBACK_SERVICE_ID, matchService, PRICED_SERVICES, PROVIDER_QUERIES_MAX, serviceLabel, serviceQueries } from "../lib/providers/services";
import { detectRegion, regionInLine } from "../lib/providers/region";
import { cleanCompare } from "../lib/talk/compare";
import { isApplyKind } from "../lib/apply/fields";
import { APPLY_BANNED_WORDS } from "../lib/apply/copy";
import { TALK_WEB_SEARCH_MAX_USES } from "../lib/talk/web-search-server";

/*
 * 가격을 공개한 업체 찾기의 서비스 표(data/providers/services.json) 규칙 — 2026-12-09 손님 대화 점검(23건)에서 '비교'가 업체 하나 · 없음으로 끝났다.
 * 사장님: 세무사 · 사무실 · 법무사 · 변리사 · 간판 · 단말기 · 정책자금 · 통신판매업 대행은 같은 모양 — 새 서비스는 표 줄 하나여야 한다(코드가 아니라).
 *   1) 모든 줄에 찾는 말 틀(둘 이상) · 가격 단위 · 주의 줄 · 다음 길이 있다. 지역 서비스는 틀에 지역 자리가 있다. 이모지는 비교 카드가 받는 것
 *   2) 다음 길은 이미 있는 신청 종류(tax · office) 아니면 업체 페이지 — 새 신청 종류는 없다. 세무사 · 사무실 줄은 금지 낱말(소개 대가 · 추천 · 최저가 …) 없음(순서 · 픽은 모든 서비스가 같은 객관 기준 — 2026-12-10)
 *   3) 표에 없는 서비스도 같은 길 — 맨 끝 줄 하나가 받는다(창업자가 쓴 말로 찾는 말 · 이름)
 *   4) 같은 뜻 말은 자기 줄로 돌아온다(다른 줄에 뺏기지 않는다)
 *   5) 찾는 말은 한 번에 PROVIDER_QUERIES_MAX 까지 — 서버 웹 검색의 걸음당 상한과 같다(하루 검색 수 상한은 그대로)
 *   6) 지역은 손님 말에서 코드가 찾는다 — 이름 표는 행정구역 원본(lib/korea-emd.json)과 같고, 지역이 아닌 말(고양이 · 양주 가게)은 잡지 않는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  await rule("1) 줄마다 찾는 말 틀 · 가격 단위 · 주의 줄 · 다음 길 · 카드가 받는 이모지", () => {
    const ids = new Set<string>();
    for (const row of PRICED_SERVICES) {
      assert.ok(/^[a-z][a-z-]{1,30}$/.test(row.id) && !ids.has(row.id), `id 하나뿐: ${row.id}`); ids.add(row.id);
      assert.ok(row.label.trim(), `${row.id} 이름`);
      assert.ok(row.queries.length >= 2, `${row.id} 찾는 말 틀 둘 이상`);
      assert.ok(row.queries.every((query) => /[가-힣]/.test(query) && !/\{(?!region\}|service\})/.test(query)), `${row.id} 틀 자리는 {region} · {service} 뿐`);
      if (row.regional) assert.ok(row.queries.some((query) => query.includes("{region}")), `${row.id} 지역 서비스는 지역 자리`);
      assert.ok(/[가-힣]/.test(row.unit), `${row.id} 가격 단위`);
      assert.ok(row.cautions.length >= 1 && row.cautions.every((line) => /[가-힣]/.test(line) && /[.요]$/.test(line.trim())), `${row.id} 주의 줄(한국어 문장)`);
      assert.ok(row.next === "provider_page" || isApplyKind(row.next), `${row.id} 다음 길`);
      assert.equal(cleanCompare({ emoji: row.emoji, title: "t", items: [{ name: "n", url: "https://example.com/" }] })?.emoji, row.emoji, `${row.id} 이모지는 비교 카드가 받는 한 글자`);
    }
  });

  await rule("2) 다음 길은 이미 있는 신청 카드(tax · office) 아니면 업체 페이지 · 세무사 · 사무실 줄은 금지 낱말 없음 · 고른 순서 칸 없음", () => {
    const applyRows = PRICED_SERVICES.filter((row) => row.next !== "provider_page");
    assert.deepEqual([...new Set(applyRows.map((row) => row.next))].sort(), ["office", "tax"], "신청 카드로 가는 줄은 이미 있는 두 종류뿐");
    for (const row of applyRows) {
      assert.ok(!("noRank" in row), `${row.id} '고른 순서가 아니에요' 칸 없음(2026-12-10 사장님: 픽은 모든 서비스에 — scripts/rule-trusted-pick.test.ts)`);
      for (const text of [row.label, row.unit, ...row.cautions, ...row.queries]) assert.doesNotMatch(text, APPLY_BANNED_WORDS, `${row.id} 금지 낱말: ${text}`);
    }
  });

  await rule("3) 표에 없는 서비스도 같은 길 — 맨 끝 한 줄이 받는다(창업자 말로 찾는 말 · 이름)", () => {
    const last = PRICED_SERVICES.at(-1)!;
    assert.equal(last.id, FALLBACK_SERVICE_ID);
    assert.equal(PRICED_SERVICES.filter((row) => row.names.length === 0).length, 1, "같은 뜻 말이 없는 줄은 맨 끝 하나");
    assert.ok(last.label.includes("{service}") && last.queries.every((query) => query.includes("{service}")));
    const row = matchService("인테리어 업체");
    assert.equal(row.id, FALLBACK_SERVICE_ID);
    assert.equal(serviceLabel(row, "인테리어 업체"), "인테리어 업체");
    assert.ok(serviceQueries(row, "수원", "인테리어 업체").every((query) => query.includes("인테리어 업체")));
  });

  await rule("4) 같은 뜻 말은 모두 자기 줄로 돌아온다", () => {
    for (const row of PRICED_SERVICES) for (const name of row.names) assert.equal(matchService(name).id, row.id, `'${name}' → ${row.id}`);
    for (const row of PRICED_SERVICES) for (const name of row.names) assert.equal(matchService(`근처 ${name} 가격 비교해 주세요`).id, row.id, `문장 속 '${name}'`);
    // 종류 표의 같은 뜻 말도 그 말 하나로 서비스 줄에 닿는다(2026-12-20 손님 대화 점검: '주소지' · '사업자등록 주소'가 사무실이 아니라 기타로) — 그 말 하나로는 그 서비스라 볼 수 없는 말은 표의 notAlone 에 까닭과 함께
    for (const row of PRICED_SERVICES) for (const kind of row.kinds ?? []) {
      const alone = (kind as { notAlone?: { names: string[]; why: string } }).notAlone;
      if (alone) { assert.ok(alone.why.trim().length >= 8, `${row.id}/${kind.label}: notAlone 까닭`); for (const name of alone.names) assert.ok(kind.names.includes(name), `${row.id}/${kind.label}: notAlone '${name}'은 종류 이름에 있어야`); }
      for (const name of kind.names.filter((item) => !alone?.names.includes(item))) {
        assert.equal(matchService(name).id, row.id, `종류 이름 '${name}' → ${row.id}(지금 ${matchService(name).id})`);
        assert.equal(matchService(`근처 ${name} 가격 비교해 주세요`).id, row.id, `문장 속 종류 이름 '${name}'`);
      }
    }
    // 짧은 말이 긴 말을 삼키지 않는다 — '오피스텔'은 사무실 서비스가 아니다
    assert.notEqual(matchService("오피스텔 월세 가격").id, "office", "'오피스텔'이 사무실로");
  });

  await rule("5) 찾는 말은 PROVIDER_QUERIES_MAX 까지 = 걸음당 검색 상한 · 지역이 들어가고 · 지역이 없으면 빈자리 없이", () => {
    assert.equal(PROVIDER_QUERIES_MAX, TALK_WEB_SEARCH_MAX_USES);
    for (const row of PRICED_SERVICES) {
      const withRegion = serviceQueries(row, "부산 해운대", "꽃집 화환"), without = serviceQueries(row, "", "꽃집 화환");
      assert.ok(withRegion.length >= 1 && withRegion.length <= PROVIDER_QUERIES_MAX && without.length <= PROVIDER_QUERIES_MAX, `${row.id} 상한`);
      if (row.queries.some((query) => query.includes("{region}"))) assert.ok(withRegion.some((query) => query.includes("부산 해운대")), `${row.id} 지역`);
      for (const query of [...withRegion, ...without]) assert.ok(!/[{}]/.test(query) && query === query.trim() && !/\s{2}/.test(query), `${row.id} 빈자리: '${query}'`);
    }
  });

  await rule("6) 지역 이름 표는 행정구역 원본과 같다 · 손님 말에서 지역을 찾고 지역이 아닌 말은 잡지 않는다", () => {
    const table = JSON.parse(read("data/providers/regions.json")) as { sido: string[]; sigungu: string[] };
    const emd = JSON.parse(read("lib/korea-emd.json")) as Record<string, string>;
    const sido = new Set<string>(), sigungu = new Set<string>();
    for (const value of Object.values(emd)) for (const part of value.split(";")) { const [a, b] = part.split("|"); sido.add(a); for (const word of b.split(" ").filter(Boolean)) sigungu.add(word); }
    assert.deepEqual([...table.sido].sort(), [...sido].sort(), "시도");
    assert.deepEqual([...table.sigungu].sort(), [...sigungu].sort(), "시군구");
    const cases: Array<[string, string]> = [
      ["서울 마포구에서 카페를 하는데 근처 세무사 사무소 기장 비용을 비교해 주세요", "서울 마포구"],
      ["부산 해운대에서 온라인 쇼핑몰을 해요", "부산 해운대"],
      ["전주에서 미용실을 하고 있어요. 세무사 상담을 신청하고 싶어요", "전주"],
      ["강남역 근처 비상주 사무실 가격을 비교해 주세요", "강남역"],
      ["대전에서 1인 소호오피스를 구하고 있어요", "대전"],
      ["수원에 카페 간판을 달려고 하는데", "수원"],
      ["서울 성동구 기준으로 찾아 주세요", "서울 성동구"],
    ];
    for (const [line, region] of cases) assert.equal(regionInLine(line), region, line);
    for (const line of ["스마트스토어로 반려동물 고양이 간식을 팔아보려고요", "양주 가게를 열고 싶어요", "카드 단말기랑 포스기를 놓으려는데", "동네에 작은 카페를 열고 싶어요", "공주 옷 쇼핑몰"]) assert.equal(regionInLine(line), "", `지역 아님: ${line}`);
    assert.equal(detectRegion(["서울 마포구에서 카페를 해요", "전주로 옮겼어요. 전주에서 세무사 찾아 주세요"]), "전주", "가장 최근 말이 먼저");
    assert.equal(detectRegion(["서울 마포구에서 카페를 해요", "세무사 기장료 알려 주세요"]), "서울 마포구", "최근 말에 없으면 그 앞 말");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; }
  else console.log("\nall priced-provider table rules passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
