import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askedKinds, FALLBACK_SERVICE_ID, isPriceAsk, matchService, PRICED_SERVICES, PROVIDER_QUERIES_MAX, serviceLabel, serviceQueries } from "../lib/providers/services";
import { detectRegion, regionInLine } from "../lib/providers/region";
import { cleanCompare } from "../lib/talk/compare";
import { isApplyKind } from "../lib/apply/fields";
import { applyAsked } from "../lib/apply/asked";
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
      const groups = (kind as { notAlone?: Array<{ names: string[]; why: string }> }).notAlone ?? [];
      for (const alone of groups) { assert.ok(alone.why.trim().length >= 8, `${row.id}/${kind.label}: notAlone 까닭`); for (const name of alone.names) assert.ok(kind.names.includes(name), `${row.id}/${kind.label}: notAlone '${name}'은 종류 이름에 있어야`); }
      for (const name of kind.names.filter((item) => !groups.some((alone) => alone.names.includes(item)))) {
        assert.equal(matchService(name).id, row.id, `종류 이름 '${name}' → ${row.id}(지금 ${matchService(name).id})`);
        assert.equal(matchService(`근처 ${name} 가격 비교해 주세요`).id, row.id, `문장 속 종류 이름 '${name}'`);
      }
    }
    // 서비스의 notAlone(어느 종류인지 말하지 않는 곳 이름 — 코워킹 · 렌탈 오피스)은 서비스 이름도 종류 이름도 아니다(종류 이름이면 그 이름의 업체 줄이 다른 종류를 물은 차례에 빠진다)
    for (const row of PRICED_SERVICES) for (const alone of (row as { notAlone?: Array<{ names: string[]; why: string }> }).notAlone ?? []) {
      assert.ok(alone.why.trim().length >= 8, `${row.id}: notAlone 까닭`);
      for (const name of alone.names) assert.ok(!row.names.includes(name) && !(row.kinds ?? []).some((kind) => kind.names.includes(name) || (kind.marks ?? []).includes(name)), `${row.id}: 서비스 notAlone '${name}'은 서비스 · 종류 이름이 아니어야`);
    }
    // 짧은 말이 긴 말을 삼키지 않는다 — '오피스텔'은 사무실 서비스가 아니다
    assert.notEqual(matchService("오피스텔 월세 가격").id, "office", "'오피스텔'이 사무실로");
  });

  await rule("4-2) 그 말 하나로는 서비스라 볼 수 없는 이름(표 notAlone)은 서비스를 가리키는 말(표 notAlone.with)이 바로 뒤에 서고 그 뒤가 찾는 말 · 끝일 때만 — 다른 일 문장에서 오탐 0", async () => {
    // 2026-12-20 PR #961 독립 대조 2차: 이름 '주소지'를 서비스 이름에 더하자 '법인 본점 주소지 이전 등기 비용' · '주소지 이전 세무 신고' · '배송 주소지 변경' · '주민등록 주소지'가
    //   옛 코드의 기타에서 비상주 사무실로 갔다(1인실 · 좌석 · 책상에만 notAlone 을 걸었다)
    // 3차 깨 보기(2026-12-20): 이 PR 이 서비스 이름에 더한 '사업자등록 주소'가 홀로 맞아 '사업자등록 주소 변경 · 정정 · 이전'이 사무실 계약 신청 카드로 갔고,
    //   with 말 '임대 · 렌탈'이 '임대차' · '렌탈 정수기' 안에서도 맞았다 — with 말은 이름 바로 곁(토씨만 사이)에 설 때만 서비스를 가리킨다(notAlone.except 는 with 말이 아닌 낱말)
    // 3차 깨 보기 둘째: with 말을 앞머리로만 맞춰 '임대인' · '임대료' · '얼마나' · '가격 변동'이 서비스를 가리켰고, 이 PR 이 서비스 이름에 더한 코워킹 · 공용 오피스 · 렌탈 오피스 · 주소 대여가
    //   '코워킹 행사 대관 비용' · '공용 오피스 프린터 렌탈' · '주소 대여 사기 신고'를 사무실 가격 찾기 · 신청 카드로 보냈다(옛 코드는 기타) — with 말 뒤가 찾는 말(표 pointedThen) · 끝일 때만
    const OTHER_WORK = ["법인 본점 {n} 이전 등기 비용", "{n} 이전 세무 신고", "배송 {n} 변경", "주민등록 {n}", "{n} 이전 비용", "{n} 변경 신고는 어떻게 해요", "{n} 옮기면 무엇을 해야 해요", "독서실 {n} 가격", "고시원 {n} 월세", "{n} 가구 사려고요", "{n} 확인 방법", "{n} 대신 바꿔 주는 곳", "책상 대여 {n}", "스터디카페 {n} 이용권",
      "{n} 변경 신청하고 싶어요", "{n} 정정 신청하고 싶어요", "{n} 이전 비용 알아봐 주세요", "{n} 임대차 확정일자 신청하고 싶어요", "사업장 {n} 임대차계약 확정일자", "{n} 변경 렌탈 정수기", "{n} 이전하면 세무서에 뭘 내요",
      "{n} 임대인 동의서 신청하고 싶어요", "{n} 임대인 동의서 양식", "{n} 임대인 연락처 찾아 주세요", "{n} 임대료 인상 통지", "{n} 임대료 얼마인지 찾아 주세요", "{n} 얼마나 걸리는지 알아봐 주세요", "{n} 가격 변동 신고",
      "{n} 렌탈 정수기 가격 알아봐 주세요", "{n} 사기 신고", "{n} 행사 대관 비용 알아봐 주세요", "{n} 프린터 렌탈 가격 비교해 주세요", "{n} 가구 구매", "{n} 대여 사기 신고", "{n} 가격 하락 소식",
      // 3차 깨 보기 셋째: 찾는 말의 한 글자 말(해 · 하 · 할 · 주 · 수 …)이 뒤 낱말 첫 글자(해지 · 하자 · 할인 · 주택 · 수익)와 맞았다
      "{n} 임대 해지 통보 비용 알아봐 주세요", "{n} 가격 할인 쿠폰 찾아 주세요", "{n} 임대 하자 보수 비용 알아봐", "{n} 임대 주택 세금 비교해 주세요", "{n} 임대 수익 세금 얼마예요", "{n} 렌탈 해지 위약금 얼마예요",
      "{n} 가격 하락했어요 세금 얼마예요", "{n} 렌탈 받는 정수기 가격", "{n} 임대 한도 얼마예요", "{n} 렌탈 연락처 찾아 주세요", "{n} 가격 월말 정산 알려 주세요", "{n} 대여 주차 요금 알려 주세요", "{n} 임대 수수료율 신고",
      // 3차 독립 대조: 찾는 말(words)을 앞머리로만 맞춰 뒤에 다른 글자가 붙은 낱말(수수료율 · 계약서 · 계약 해지 · 서비스업 · 인가증 · 후기 쓰기)도 서비스를 가리켰다
      "{n} 임대 계약서 양식", "{n} 임대 계약 해지 비용", "{n} 대여 서비스업 등록", "{n} 대여 인가증", "{n} 대여 후기 쓰고 싶어요", "{n} 임대 수수료율 신고 신청하고 싶어요", "{n} 임대 인가 신청하고 싶어요", "{n} 임대 서비스 해지 신청하고 싶어요", "{n} 대여 서비스업 등록 상담 신청하고 싶어요"];
    /** 다른 일 문장이 아니라 '그 곳의 값'일 수도 있는 틀 — 이름에 따라 서비스를 가리킬 수 있어 칸에서 뺀다(시험 쪽 표 · 코드 판정으로 건너뛰지 않는다 — 3차 독립 대조 (f)) */
    const EITHER = new Set(["독서실 {n} 가격", "고시원 {n} 월세", "책상 대여 {n}", "스터디카페 {n} 이용권"]);
    const squashed = (text: string) => text.toLowerCase().replace(/[\s.,!?~·"'“”‘’()/-]/g, "");
    let cells = 0;
    type Group = { names: string[]; why: string; with?: string[]; except?: string[] };
    for (const row of PRICED_SERVICES) for (const kind of [...(row.kinds ?? []), { label: "", names: [], notAlone: (row as { notAlone?: Group[] }).notAlone }]) {
      const groups = (kind as { notAlone?: Group[] }).notAlone ?? [];
      for (const alone of groups) for (const name of alone.names) {
        assert.ok(!row.names.includes(name), `${row.id}: '${name}'은 서비스 이름(names)이 아니라 종류의 notAlone 에만`);
        assert.notEqual(matchService(name).id, row.id, `'${name}' 하나로 ${row.id}`);
        for (const template of OTHER_WORK) {
          const said = template.replace("{n}", name);
          // 서비스 이름(names)이 든 문장 · 이름에 따라 값일 수도 있는 틀만 이 칸이 아니다 — 코드의 판정(pointedName)으로는 건너뛰지 않는다
          if (EITHER.has(template) || row.names.some((strong) => squashed(said).includes(squashed(strong)))) continue;
          assert.notEqual(matchService(said).id, row.id, `다른 일 '${said}' → ${row.id}`);
          if (said.includes("신청")) assert.equal(applyAsked(said), null, `다른 일 '${said}' → 신청 카드 ${applyAsked(said)}`);
          // 그 이름이 가격 찾기 여부를 바꾸지 않는다(이름 대신 '그것'을 넣은 문장과 같다)
          if (/비용|가격|얼마/.test(said)) assert.equal(isPriceAsk(said), isPriceAsk(said.replace(name, "그것")), `다른 일 '${said}' → 가격 찾기`);
          cells++;
        }
        for (const word of alone.with ?? []) {
          assert.equal(matchService(`${name} ${word} 가격 알려 주세요`).id, row.id, `'${name} ${word}' → ${row.id}`);
          if (kind.label) assert.deepEqual(askedKinds(row, [`${name} ${word}`]).includes(kind.label), true, `'${name} ${word}'의 종류`);
        }
      }
    }
    for (const said of ["법인 본점 주소지 이전 등기 비용", "주소지 이전 세무 신고", "배송 주소지 변경", "주민등록 주소지", "1인실 고시원", "책상 대여", "사업자등록 주소 변경 신청하고 싶어요", "사업자등록 주소 정정", "사업자등록 주소 이전 비용", "사업장 주소지 임대차계약 확정일자", "주소지 임대차 신고", "주소지 변경 렌탈 정수기",
      "본점 주소지 임대인 동의서 양식", "주소지 가격 변동 신고", "주소 대여 사기 신고", "공용 오피스 프린터 렌탈", "렌탈 오피스 가구 구매", "코워킹 행사 대관 비용", "주소지 임대료 인상 통지", "주민등록 주소지 얼마나 걸려요",
      "본점 주소지 임대 해지 통보 비용 알아봐 주세요", "배송 주소지 가격 할인 쿠폰 찾아 주세요", "주소지 임대 하자 보수 비용 알아봐", "주소지 임대 주택 세금 비교해 주세요", "주소지 임대 수익 세금 얼마예요",
      "주소지 렌탈 해지 위약금 얼마예요", "주소지 가격 하락했어요 세금 얼마예요", "주민등록 주소지 렌탈 받는 정수기 가격", "주소지 임대 한도 얼마예요", "코워킹 연락처 찾아 주세요",
      "주소지 임대 수수료율 신고", "주소지 임대 계약서 양식", "주소지 임대 계약 해지 비용", "주소지 대여 서비스업 등록", "주소지 대여 인가증", "주소지 대여 후기 쓰고 싶어요", "코워킹 임대 수수료율 신고", "렌탈 오피스 임대 수수료율 신고"]) assert.notEqual(matchService(said).id, "office", `'${said}' → 사무실`);
    for (const said of ["사업자등록 주소 변경 신청하고 싶어요", "사업자등록 주소 정정 신청하고 싶어요", "주소지 임대차 확정일자 신청하고 싶어요", "본점 주소지 임대인 동의서 신청하고 싶어요", "주소지 임대인 동의서 받으려고 신청할게요", "사업자등록 주소 임대인 동의서 신청할게요",
      "주소지 임대 수수료율 신고 신청하고 싶어요", "주소지 임대 인가 신청하고 싶어요", "주소지 임대 서비스 해지 신청하고 싶어요", "주소지 대여 서비스업 등록 상담 신청하고 싶어요"]) assert.equal(applyAsked(said), null, `'${said}' → 신청 카드`);
    for (const said of ["사업자등록 주소 이전 비용 알아봐 주세요", "주민등록 주소지 얼마나 걸리는지 알아봐 주세요", "주소지 임대료 얼마인지 찾아 주세요", "사업장 주소지 렌탈 정수기 가격 알아봐 주세요", "코워킹 행사 대관 비용 알아봐 주세요",
      "본점 주소지 임대 해지 통보 비용 알아봐 주세요", "배송 주소지 가격 할인 쿠폰 찾아 주세요", "주소지 임대 하자 보수 비용 알아봐"]) assert.equal(isPriceAsk(said), false, `'${said}' → 가격 찾기`);
    for (const said of ["주소지 대여 가격", "사업자 주소지 빌리는 곳", "주소지 임대 월 얼마예요", "비상주 주소지 가격", "사업자등록 주소 빌려 주는 곳", "사업자등록 주소 대여 가격", "사업자등록 주소 가격 알려 주세요",
      "코워킹 찾아 주세요", "강남 코워킹 스페이스 추천해 주세요", "공용 오피스 가격 비교해 주세요", "렌탈 오피스 월 얼마예요", "주소 대여 업체 찾아 주세요", "주소 대여 가격 알려 주세요", "서비스드 오피스 알아봐 주세요",
      "주소지 대여 해 주는 곳", "주소지 임대 하는 곳 알려 주세요", "주소지 대여 받을 수 있는 데", "주소지 렌탈 되나요", "주소지 임대 월 3만 원이면 돼요", "주소지 대여 할 수 있는 곳 있나요",
      // 찾는 말 뒤는 끝 · 토씨 · 끝말(어미) · 다시 찾는 말이어야 한다 — 그 꼴의 가격 말은 그대로 서비스
      "주소지 임대 수수료는 얼마예요", "주소지 대여 가능한가요", "주소지 빌리고 싶어요", "주소지 임대 비용이 궁금해요", "주소지 대여 저렴한 곳", "주소지 대여 업체 추천해 주세요", "주소지 임대 가격이 얼마인가요", "주소지 대여 후기 좀 알려 줘", "주소지 임대 계약하려고요", "주소지 대여 서비스 찾고 있어요"]) assert.equal(matchService(said).id, "office", `'${said}'`);
    assert.ok(cells >= 100, `칸 ${cells}`);
  });

  await rule("4-3) 찾는 말 판정은 글 꼴에 상관없이 빠르다 — 끝말 · 찾는 말이 수십 번 이어지고 끝에서 깨지는 글도 한 번에 50ms 안(가격 찾기 · 신청 판정은 손님 말마다 여러 번 돈다)", () => {
    // 2026-12-20 PR #961 독립 대조 4차: 찾는 말 뒤를 끝말 되풀이로 읽게 하자 '주소지 대여가해나요나요나요…ㅋ'(71자)에서 모든 쪼개기를 다 시도해 matchService 한 번이 0.8~1초(main 0ms) —
    //   한 손님 말에 isPriceAsk · applyAsked 가 여러 번 돌아 서버가 동기로 몇 초를 쓴다. 같은 남은 글은 한 번만 본다
    const table = JSON.parse(read("data/providers/services.json")).pointedThen as { words: string[]; stems: string[]; endings: string[]; josa: string[] };
    const leads = ["주소지 대여", "주소지 임대", "주소 대여", "코워킹", "공유오피스 ", "비상주 사무실 ", "사업자 주소지 렌탈"];
    const pieces = [...table.endings, ...table.stems.flatMap((stem) => table.endings.slice(0, 6).map((ending) => `${stem}${ending}`)), ...table.words.slice(0, 12), ...table.josa];
    const fills: string[] = ["가해나요나요나요돼나요나요나요나요나요나요나요나요나요나요나요나요나요나요나요나요나요나요나나는예요나요요나서요냐월알아던려고받"];
    for (let at = 0; at < pieces.length; at++) {
      fills.push(pieces[at]!.repeat(30));
      fills.push(Array.from({ length: 30 }, (_, step) => pieces[(at + step * 7) % pieces.length]).join(""));
    }
    let cells = 0, worst = 0, worstText = "";
    const timed = (text: string) => {
      for (const read of [() => matchService(text), () => isPriceAsk(text), () => applyAsked(text)]) {
        const start = performance.now();
        read();
        const took = performance.now() - start;
        if (took > worst) { worst = took; worstText = text; }
      }
      cells++;
    };
    timed("주소지 대여 가격"); worst = 0;
    for (const lead of leads) for (const fill of fills) for (const end of ["ㅋ", "", " 알려 주세요"]) {
      timed(`${lead}${fill}${end}`);
      timed(`${lead}${fill}${end}${" 가".repeat(1950)}`);
    }
    assert.ok(worst < 50, `가장 느린 글 ${worst.toFixed(1)}ms — ${JSON.stringify(worstText.slice(0, 90))}`);
    assert.ok(cells >= 2000, `칸 ${cells}`);
    // 끝말이 이어진 진짜 가격 말은 그대로 찾는다
    for (const said of ["주소 대여 비용이 얼마나 들어요", "코워킹 비용이 얼마나 들어요", "주소지 대여 비용이 얼마나 드나요", "주소지 임대 해 주는 곳 있나요"]) assert.equal(matchService(said).id, "office", said);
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
