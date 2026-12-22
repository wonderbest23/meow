import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 사업을 유리하게 여는 사실(세금 감면 · 공제 · 면제 · 수수료)은 확인된 표 한 곳에서만 나오고, 손님이 있는 길(서비스 · 지역 · 물은 말)에 코드가 붙인다.
 * 2026-12-22 사장님: "사업자를 어디에 내야에 따라 정부정책 … 소득세 무료 이런 거 … 디테일하게 우리가 알려줘야 … 최신화된 정보를 매번 업데이트해서"
 *                    "모든 사업에 관련된 부분들도 저렇게 세금감면, 정책이나 도움이 되는 게 있으면 다 자동으로 붙여주거나 알려주거나 선택할 수 있게"
 *   같은 날 확인한 사실: 창업 감면 조문(조세특례제한법 제6조)이 그날 개정 공포돼 2027-01-01부터 비율 · 지역 구분이 바뀐다 — 날짜 없는 표는 열흘 뒤 틀린 말이 된다.
 * 사례(소호 사무실 · 서울 마포구)가 아니라 규칙을 본다 — 표의 모든 줄 × 지역 나무의 모든 시도 · 시군구 × 서비스 표의 모든 서비스:
 *   1) 표 — 줄마다 공식 출처(공식 호스트) · 확인 날짜 · 조문 · 다시 읽을 주소와 그 글에 꼭 있어야 하는 구절. 붙는 서비스는 서비스 표에 있는 것만
 *   2) 구역 — 수도권 구역 표의 이름은 지역 나무에 있는 이름뿐이고, 나무의 모든 시도 · 시군구가 구역 하나로 판정된다(빠지는 곳 없음)
 *   3) 값은 한 곳 — 지역마다 달라지는 비율은 글 틀에 숫자로 적지 않는다(값 칸에서 코드가 채운다 — 글과 값이 어긋날 수 없다)
 *   4) 줄 — 붙는 서비스 × 모든 지역: 그 지역 이름과 그 구역의 비율이 들어가고, 갈리는 곳(동마다 다른 시 · 구, 시도 전체)은 한 값으로 단정하지 않는다
 *   5) 날짜 — 시행 전 · 끝난 판은 보이지 않는다. 다음 판에서 값이 달라지는 곳에만 그 날짜와 새 값을 함께 말한다(바뀌는 날 뒤에는 새 판만)
 *   6) 숨김 — 공식 글이 바뀐 것으로 판정된 줄(held)은 줄 · 꼬리표 · 배경 자료 어디에도 나오지 않는다
 *   7) 서비스 — 줄이 없는 서비스의 가격 답은 한 글자도 달라지지 않고, 한 차례에 붙는 혜택은 한 단락(주의 줄 뒤 · 다음 길 앞 · 견줄 줄을 보인 차례에만). 같은 말을 두 번 하지 않는다
 *   8) 배경 자료 — 물은 말과 맞는 줄만 실리고(출처 이름 · 확인 날짜 · 숫자를 더하지 말라는 지침), 맞는 줄이 없으면 아무것도 붙지 않는다
 *   9) 지역 고르기 — 사업장 주소를 고르는 서비스의 카드만 혜택을 싣고, 카드가 고를 수 있는 모든 줄의 꼬리표가 표 값에서 나온다. 화면 묶음에는 구역 표만 들어간다
 *  10) 다시 읽기 판정 — 있어야 할 구절이 없으면 '바뀜', 나오길 기다리던 구절이 나오면 '알림', 띄어쓰기 차이는 무시, 못 읽은 것은 '바뀜'이 아니다
 *  11) 다시 읽기 실행 — 표의 모든 줄을 읽어 바뀐 줄만 숨긴다. 못 읽은 줄 · 기다리는 글 · robots.txt 가 막은 주소는 숨기지 않는다
 *  12) 운영 서버 — 미리보기 · 시험에서는 바깥을 읽지 않고, 판정은 6시간 믿으며, 나눠 쓰는 판정이 있으면 다시 읽지 않는다. 하나도 못 읽으면 판정을 바꾸지 않는다
 *  13) 이어 붙임 — 대화 길 · 가격 길 · 지역 카드가 모두 같은 '오늘 · 숨긴 줄'을 쓴다(코드 자리)
 *  14) 조건을 일부만 말하지 않는다 — 줄마다 '빼면 더 약속하게 되는 조건'(core)이 표에 있고, 가격 답에 붙는 글은 그 조건을 하나도 빼지 않는다. 자리가 좁은 글(지역 카드 한 줄 · 시트 설명)은 다 말하거나, 하나도 말하지 않고 조건부라고만 말한다
 *      (2026-12-22 다른 모델 대조: 창업 감면 줄이 '새로 여는 사업' 조건을 빼서, 닫았다 다시 여는 사람 · 법인으로 바꾸는 사람 · 사업을 넘겨받는 사람에게 받을 수 없는 감면을 약속했다)
 *      (2026-12-22 2차 대조: 최저한세를 빼서 50% · 75% 감면을 실제보다 크게 약속했다 — 조세특례제한법 제132조는 100%가 아닌 감면에 최저한세를 건다)
 *        값에 걸린 조건(when: below100)은 100%가 아닌 비율이 나오는 글마다 말하고, 100%뿐인 글에는 붙이지 않는다. 자리가 좁은 글은 깎이는 몫을 단정하지 않는 말(narrow — '까지' · '감면율')로 쓴다
 *        조건 낱말이 있어도 그 문장이 조건을 뒤집으면('34세가 넘어도') 빠진 것으로 본다 · 배경 자료는 그 줄의 덩어리 안에서만 찾는다(다른 줄의 낱말로 통과하지 않는다)
 *  15) 값은 공식 구절에 묶인다 — 판마다 모든 비율 값(0 빼고)이 그 판에서 지켜보는 구절의 '100분의 N'으로 있다(값만 잘못 고치면 시험이 먼저 떨어진다)
 *  16) 구역 표는 지켜보는 구절에 묶인다 — 경기는 구절에 이름이 나온 시 = 표의 시, 인천은 모든 구 · 군이 구역 하나로 적혀 있다, 인구감소지역 이름도 구절에 있다.
 *      갈리는 곳의 조문 이름(units.law)과 지구 이름(area)은 모두 구절에 있다(나머지 낱말은 22)
 *  17) 날마다 확인의 빨강 — 사람이 표를 고쳐야 끝나는 일(바뀜 · 못 읽음 · 기다리던 글이 나옴 · 바탕 글의 판이 바뀜 · 조문이 개정됨)은 모두 빨강. 판정은 한 곳(lib/facts/watch.ts dailyKind)
 *  18) 다음 판 예고는 같은 비율 글을 되풀이하지 않는다 — 시도 전체처럼 글로는 같은 범위인 곳은 '달라질 수 있다'고만 말한다
 *  19) 판 번호로 고정된 주소는 혼자 두지 않는다 — '지금 시행 중인 판'을 알려 주는 주소를 함께 지켜보고, 구역 표는 바탕 시행령의 판을 지켜본다
 *      날짜로 고정한 주소(efYd)는 지금 주소(urls)에 섞지 않는다 — 구절은 어느 한 글에만 있어도 통과하므로, 고정한 글에 구절이 남아 있으면 지금 글이 바뀌어도 '바뀜'이 뜨지 않는다.
 *      시행 전인 글은 previewUrls + from(시행일) 짝으로만 읽고, 시행일부터는 지금 주소만 읽는다(2026-12-22 2차 대조: 카드 매출 세액공제 줄)
 *  20) 기다리는 글이 먼저 공포되면 그날 안다 — 시행 전이라 지금 글에는 없어도, 앞으로 시행될 판에 기다리던 구절이 나오면 날마다 확인이 빨강(줄은 숨기지 않는다)
 *  21) 아직 정해지지 않은 판 — 그 판이 시행되는 동안에는 값이 한 가지인 곳에서도 손님 글이 '확정 전'이라고 말하고(lineNote), 배경 자료에도 무엇이 정해지지 않았는지가 있다.
 *      앞 판의 날에는 다음 판을 예고하는 글에만, 그 예고 뒤에 '그때의 …'(nextNote)로 한 번 붙는다(2026-12-22 3차 대조: 예고에 그 판의 청년 기준이 정해지지 않았다는 말이 없었다)
 *  22) 동 이름으로 갈리는 곳은 지금의 이름으로 가른다 — 조문이 적은 동 이름(units.law)을 지금 고를 수 있는 동 이름(lib/korea-emd.json)으로 옮겨 적는다: 안(in) · 걸침(split — 까닭과 함께) · 밖(out) · 없어진 이름(gone).
 *      모든 지금 이름이 셋 가운데 하나이고, 손님 글(part)의 낱말은 모두 그 칸에서 나온다. 동이 새로 생기거나 이름이 바뀌면 시험이 먼저 떨어진다
 *      (2026-12-22 3차 대조: 남양주 '가운동'은 2017년에 없어져 다산동이 됐는데, 손님 글은 2017년 조문 이름 그대로라 다산동 손님에게 75%를 약속했다 — 50%다)
 *  23) 날짜를 말하지 않는 글(지역 고르기의 꼬리표 · 카드 한 줄)은 예고된 다음 판의 값까지 담는다 — 다음 판에서 값이 달라지는 동안에는 두 판의 값을 합친 범위, 시트 설명은 바뀌는 날을 말한다(sheet.legendNext)
 *      (2026-12-22 3차 대조: 12월 말에 '100%' 꼬리표를 보고 1월에 창업하면 75%일 수 있다)
 *  24) 조문이 개정되면 구절이 그대로여도 안다 — 조문 주소를 지켜보는 줄은 모두 개정 지문(watch.amended — 표에 반영한 가장 늦은 개정 표시 날짜)을 갖고, 그보다 늦은 표시가 보이면 날마다 확인이 빨강(줄은 숨기지 않는다).
 *      공포된 가장 뒤 판까지 읽어 공포된 날 안다. 읽었다고 적은 조문(sources)은 모두 지켜본다
 *      (2026-12-22 3차 대조: 지켜보는 것이 '적어 둔 구절이 있느냐'뿐이라, 조문에 새 항이 더해지거나 적어 두지 않은 말이 고쳐져도 초록이었다)
 * 실제 AI 0 · 네트워크 0.
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 동네마다 갈리는 시 · 구의 한 줄(구역 표 mixed) — area: 지구 이름으로 가르는 곳 · units: 동 이름으로 가르는 곳(조문이 적은 이름 law → 지금 이름으로: 안 in · 걸침 split · 밖 out · 없어진 이름 gone) */
type MixedSplit = { part: string; is: "crowded" | "metro"; area?: string[]; units?: { law: string[]; in: string[]; split?: Record<string, string>; out?: string[]; gone?: Record<string, string[]>; why?: string } };

async function main() {
  const B = await import("../lib/facts/benefits");
  const Z = await import("../lib/facts/zones");
  const W = await import("../lib/facts/watch");
  const F = await import("../lib/facts/fresh");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const tools = await import("../lib/providers/tools");
  const card = await import("../lib/providers/region-card");
  const { searchPool } = await import("../lib/providers/pool");
  const { placeOf, placeLabel } = await import("../lib/providers/place");
  const tree = (await import("../data/providers/region-tree.json")).default as { tree: Record<string, string[]> };
  const zones = (await import("../data/facts/place-zones.json")).default as unknown as { metro: string[]; crowded: Record<string, "*" | string[]>; mixed: Record<string, Record<string, MixedSplit>>; decline: Record<string, string[]>; sources: Array<{ url: string }>; watch: Array<{ urls: string[]; must: string[] }>; recheck?: Array<{ urls: string[]; must: string[] }>; checked: string };
  const samples = (await import("../lib/talk/card-fixture-samples.json")).default as unknown as { kinds: Array<{ key: string; card: Record<string, unknown> }> };

  const rows = B.BENEFITS;
  const zoned = rows.filter((row) => row.versions?.length);
  const day = (date: string, plus: number) => new Date(Date.parse(`${date}T00:00:00Z`) + plus * 86400000).toISOString().slice(0, 10);
  /** 판이 살아 있는 날 하나씩 — 줄마다 판마다(판이 없는 줄은 확인 날짜) */
  const liveDays = (row: (typeof rows)[number]) => (row.versions?.length ? row.versions.map((version) => version.from) : [row.checked]);
  const picks = card.regionPicks();
  const host = (url: string) => new URL(url).host;
  /** 글 안의 비율 — '50%' · '75% 또는 100%' · '25~70%'(범위는 양 끝 둘 다) */
  const percents = (text: string) => [...text.matchAll(/(\d+)(?:\s*~\s*(\d+))?\s*%/g)].flatMap((hit) => [hit[1], hit[2]].filter(Boolean).map(Number));
  const firstSentence = (text: string) => text.split(/(?<=요\.|요\)\.)\s/)[0] ?? text;
  const office = PRICED_SERVICES.find((service) => service.id === "office")!;
  const BASES = ["crowded", "metro", "decline", "outside"] as const;
  /** 날짜를 말하지 않는 글(지역 고르기의 꼬리표 · 카드 한 줄 · 창의 설명)이 그날 담아야 하는 것 — 그날의 판에, 값이 달라지는 다음 판을 합친 것(규칙 23). 시험이 표에서 따로 계산한다 */
  const sheetOn = (row: (typeof rows)[number], today: string) => {
    const at = row.versions!.findIndex((version) => version.from <= today && today <= version.through), version = row.versions![at]!, after = row.versions![at + 1];
    const next = after && BASES.some((zone) => JSON.stringify(version.values[zone].main) !== JSON.stringify(after.values[zone].main)) ? after : undefined;
    const both = next ? [version, next] : [version];
    const main = Object.fromEntries(BASES.map((zone) => [zone, [...new Set(both.flatMap((each) => each.values[zone].main))].sort((a, b) => a - b)]));
    const legend = next ? (row.sheet?.legendNext ?? "").replace("{from}", B.koreanDate(next.from)) : row.sheet?.legend ?? "";
    return { version, next, both, main, legend };
  };
  type Valued = { values: Record<(typeof BASES)[number], { main: number[] }> };
  /** 그 곳에 걸친 구역 가운데 다음 판에서 '조건을 채울 때의 값'이 달라지는 것이 있는가 — 시험이 표에서 따로 판정한다(갈리는 곳은 걸친 구역마다 — 모은 값이 같아도 한 구역이라도 달라지면 달라지는 것) */
  const movesAt = (version: Valued, next: Valued | undefined, place: { sido: string }, zone: string): boolean => Boolean(next) && (zone === "mixed" || zone === "span" ? BASES.filter((base) => (zone === "mixed" ? base === "crowded" || base === "metro" : base !== "outside" && (base !== "decline" || Boolean(zones.decline[place.sido]?.length)))) : [zone as (typeof BASES)[number]]).some((base) => JSON.stringify(version.values[base].main) !== JSON.stringify(next!.values[base].main));
  /** 다음 판의 '확정 전' 말을, 값이 그대로라 예고가 없는 곳에서 날짜와 함께 혼자 말하는 문장(nextAlone — 규칙 21). 값 예고(nextChanged · nextSpan)가 아니므로, 예고를 보는 규칙(5 · 18)은 이 문장 하나만 걷어 낸 글에서 본다 */
  const aloneOf = (row: (typeof rows)[number], next?: { from: string; lineNote?: string }): string => (row.nextAlone && next?.lineNote ? row.nextAlone.replace("{from}", B.koreanDate(next.from)).replace("{note}", next.lineNote) : "");
  const sansAlone = (row: (typeof rows)[number], next: { from: string; lineNote?: string } | undefined, text: string): string => { const alone = aloneOf(row, next); return alone ? text.split(alone).join("") : text; };

  await rule("1 표 — 줄마다 공식 출처 · 확인 날짜 · 조문 · 다시 읽을 주소와 구절, 붙는 서비스는 서비스 표에 있는 것만", () => {
    assert.ok(rows.length > 0, "줄이 하나도 없다");
    const ids = new Set(PRICED_SERVICES.map((service) => service.id));
    const seen = new Set<string>();
    for (const row of rows) {
      assert.ok(/^[a-z0-9-]{3,60}$/.test(row.id) && !seen.has(row.id), `${row.id}: 이름이 겹치거나 꼴이 다르다`);
      seen.add(row.id);
      assert.ok(row.name.trim() && row.law.trim() && row.line.trim(), `${row.id}: 이름 · 조문 · 한 줄이 빈칸`);
      assert.match(row.checked, /^\d{4}-\d{2}-\d{2}$/, `${row.id}: 확인 날짜`);
      assert.ok(row.sources.length > 0, `${row.id}: 출처가 없다`);
      for (const source of row.sources) assert.ok(source.name.trim() && B.OFFICIAL_BENEFIT_HOSTS.includes(host(source.url)), `${row.id}: 공식 출처가 아닌 주소 ${source.url}`);
      for (const service of row.services ?? []) assert.ok(ids.has(service), `${row.id}: 서비스 표에 없는 서비스 ${service}`);
      assert.ok((row.services?.length ?? 0) > 0 || row.match.length > 0, `${row.id}: 붙을 곳(서비스 · 물은 말)이 없다`);
      for (const words of row.match) assert.ok(words.length > 0 && words.every((word) => word.trim().length > 0), `${row.id}: 빈 낱말 묶음`);
      const watches = [...(row.watch ?? []), ...(row.versions ?? []).flatMap((version) => version.watch ?? []), ...(row.waiting ?? [])];
      assert.ok((row.watch?.length ?? 0) + (row.versions ?? []).flatMap((version) => version.watch ?? []).length > 0, `${row.id}: 다시 읽을 주소가 없다`);
      for (const watch of watches) {
        assert.ok(watch.urls.length > 0 && [...watch.urls, ...(watch.previewUrls ?? [])].every((url) => url.startsWith("https://") && B.OFFICIAL_BENEFIT_HOSTS.includes(host(url))), `${row.id}: 다시 읽을 주소가 공식 호스트가 아니다`);
        assert.ok(watch.must.length > 0 && watch.must.every((phrase) => phrase.replace(/\s+/g, "").length >= 6), `${row.id}: 있어야 하는 구절이 없거나 너무 짧다`);
      }
      // 판 — 날짜가 맞고 겹치지 않는다(앞 판이 끝난 다음 날부터 다음 판)
      const versions = row.versions ?? [];
      versions.forEach((version, at) => {
        assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(version.from) && /^\d{4}-\d{2}-\d{2}$/.test(version.through) && version.from <= version.through, `${row.id}/${version.id}: 판의 날짜`);
        if (at > 0) assert.equal(version.from, day(versions[at - 1]!.through, 1), `${row.id}/${version.id}: 앞 판이 끝난 다음 날에 시작하지 않는다`);
      });
      // 손님에게 보이는 한 줄 — 내부 말 · 영어 · 조문 번호를 쓰지 않는다(조문은 배경 자료가 싣는다)
      for (const text of [row.line, row.nextChanged ?? "", row.sheet?.legend ?? "", row.sheet?.legendNext ?? "", row.sheet?.summary ?? "", ...(row.versions ?? []).map((version) => version.lineNote ?? ""), ...(row.cautions ?? []).map((item) => item.text)]) {
        const plain = text.replace(/\{[a-z]+\}/g, "").trim();
        assert.ok(!/[A-Za-z]{3,}|제\d+조/.test(plain), `${row.id}: 손님 줄에 영어 · 조문 번호 — "${text.slice(0, 50)}"`);
        // 해요체 한 문장으로 끝난다(끝의 괄호 덧말은 괜찮다) — 표의 메모 같은 글이 손님에게 그대로 나가지 않게
        assert.ok(!plain || /요(?:\([^()]*\))?\.$/.test(plain), `${row.id}: 손님 줄이 '~요.'로 끝나지 않는다 — "${text.slice(-30)}"`);
      }
      // covers — 이 줄이 더 정확히 말하는 서비스 주의 줄이 실제로 있다(없는 낱말을 적어 두지 않는다)
      for (const word of row.covers ?? []) assert.ok((row.services ?? []).some((id) => PRICED_SERVICES.find((service) => service.id === id)?.cautions.some((line) => line.includes(word))), `${row.id}: covers '${word}'가 든 서비스 주의 줄이 없다`);
    }
    for (const source of zones.sources) assert.ok(B.OFFICIAL_BENEFIT_HOSTS.includes(host(source.url)), `구역 표: 공식 출처가 아닌 주소 ${source.url}`);
    assert.ok(zones.watch.length > 0 && zones.watch.every((watch) => watch.urls.length > 0 && watch.must.length > 0 && watch.urls.every((url) => B.OFFICIAL_BENEFIT_HOSTS.includes(host(url)))), "구역 표: 다시 읽을 주소 · 구절");
  });

  await rule("2 구역 — 구역 표의 이름은 지역 나무의 이름뿐이고, 나무의 모든 시도 · 시군구가 구역 하나로 판정된다", () => {
    for (const sido of zones.metro) assert.ok(tree.tree[sido], `수도권 시도 ${sido}가 지역 나무에 없다`);
    const named: Array<[string, string]> = [];
    for (const [sido, units] of Object.entries(zones.crowded)) if (units !== "*") for (const unit of units) named.push([sido, unit]);
    for (const [sido, units] of Object.entries(zones.mixed)) for (const [unit, split] of Object.entries(units)) {
      named.push([sido, unit]);
      assert.ok(split.part.trim().length >= 3 && (split.is === "crowded" || split.is === "metro"), `${sido} ${unit}: 갈리는 곳의 이름 · 구역`);
      assert.deepEqual(B.zoneSplit({ sido, unit }), split, `${sido} ${unit}: 갈리는 곳을 그대로 읽는다`);
    }
    for (const [sido, units] of Object.entries(zones.decline)) for (const unit of units) named.push([sido, unit]);
    const once = new Set<string>();
    for (const [sido, unit] of named) {
      assert.ok(zones.metro.includes(sido) && tree.tree[sido]?.includes(unit), `구역 표의 ${sido} ${unit}가 지역 나무에 없다`);
      assert.ok(!once.has(`${sido} ${unit}`), `구역 표에 ${sido} ${unit}가 두 번 있다`);
      once.add(`${sido} ${unit}`);
    }
    for (const [sido, units] of Object.entries(tree.tree)) {
      const whole = B.zoneOf({ sido });
      assert.ok(whole, `${sido}: 시도 전체의 구역이 없다`);
      if (!zones.metro.includes(sido)) assert.equal(whole, "outside", `${sido}: 수도권 밖`);
      for (const unit of units) {
        const zone = B.zoneOf({ sido, unit });
        assert.ok(zone && zone !== "span", `${sido} ${unit}: 구역이 없다`);
        if (!zones.metro.includes(sido)) assert.equal(zone, "outside", `${sido} ${unit}: 수도권 밖`);
        else assert.notEqual(zone, "outside", `${sido} ${unit}: 수도권인데 수도권 밖으로 판정`);
        if (zones.crowded[sido] === "*") assert.equal(zone, "crowded", `${sido} ${unit}: 시도 전체가 과밀억제권역`);
        assert.equal(zone === "mixed", Boolean(B.zoneSplit({ sido, unit })), `${sido} ${unit}: 갈리는 곳 표와 판정이 어긋난다`);
      }
    }
    // 시도 전체 — 구역이 하나뿐인 시도(서울)는 그 구역, 여럿인 시도는 '갈림'
    assert.equal(B.zoneOf({ sido: "서울" }), "crowded");
    for (const sido of zones.metro.filter((name) => zones.crowded[name] !== "*")) assert.equal(B.zoneOf({ sido }), "span", `${sido} 전체는 구역이 갈린다`);
    assert.equal(B.zoneOf(null), null, "지역을 모르면 구역도 없다");
  });

  await rule("3 값은 한 곳 — 지역마다 달라지는 비율은 글 틀에 숫자로 적지 않는다", () => {
    assert.ok(zoned.length > 0, "지역마다 달라지는 줄이 하나도 없다");
    for (const row of zoned) {
      const frames = [row.line, row.nextChanged ?? "", row.nextNote ?? "", row.sheet?.legend ?? "", row.sheet?.legendNext ?? "", row.sheet?.summary ?? "", row.stateLine ?? "", row.spanNote ?? ""];
      for (const frame of frames) assert.deepEqual(percents(frame), [], `${row.id}: 글 틀에 비율 숫자가 적혀 있다 — "${frame.slice(0, 40)}"`);
      assert.ok(row.line.includes("{main}") && row.line.includes("{place}") && row.line.includes("{note}"), `${row.id}: 줄 틀에 {place} · {main} · {note} 자리가 없다`);
      if (row.versions!.length > 1) assert.ok(row.nextChanged?.includes("{from}") && row.nextChanged.includes("{main}"), `${row.id}: 판이 여럿인데 다음 판 문장 틀이 없다`);
      if (row.sheet) assert.ok(row.sheet.summary.includes("{groups}") && row.sheet.legend.trim() && row.sheet.others.trim(), `${row.id}: 지역 고르기 글 틀`);
      // 판이 여럿이면 — 다음 판의 값까지 담는 동안의 창 설명(바뀌는 날 {from})이 표에 있다(규칙 23) · 설명에 날짜를 숫자로 적지 않는다(판의 from 에서 코드가 채운다)
      if (row.sheet && row.versions!.length > 1) assert.ok(row.sheet.legendNext?.includes("{from}") && !/\d{4}년/.test(row.sheet.legendNext), `${row.id}: 판이 여럿인데 다음 판을 예고하는 창 설명(sheet.legendNext · {from})이 없다`);
      for (const version of row.versions ?? []) for (const zone of BASES) {
        const value = version.values[zone];
        assert.ok(value && value.main.length > 0 && value.rest.length > 0 && [...value.main, ...value.rest].every((rate) => Number.isInteger(rate) && rate >= 0 && rate <= 100), `${row.id}/${version.id}: ${zone} 값`);
        assert.deepEqual(value.main, [...new Set(value.main)].sort((a, b) => a - b), `${row.id}/${version.id}: ${zone} 값은 작은 것부터 · 겹치지 않게`);
        if (value.main.length > 1) assert.ok(version.pendingShort && version.pending, `${row.id}/${version.id}: 값이 여럿인데 그 까닭(pending)이 없다`);
      }
    }
  });

  await rule("4 줄 — 붙는 서비스 × 모든 지역: 그 지역 이름과 그 구역의 비율이 들어가고, 갈리는 곳은 한 값으로 단정하지 않는다", () => {
    let seen = 0;
    for (const row of zoned) for (const version of row.versions ?? []) for (const service of row.services ?? []) for (const pick of picks) {
      const place = placeOf(pick.said);
      assert.ok(place, `${pick.said}: 지역으로 읽히지 않는다`);
      const today = version.from;
      const line = B.benefitLine({ service, place: pick.said, today });
      assert.ok(line, `${row.id}/${version.id} ${service} ${pick.said}: 줄이 없다`);
      assert.ok(!/[{}]/.test(line), `${pick.said}: 채워지지 않은 자리가 남았다 — ${line.slice(0, 60)}`);
      assert.ok(line.startsWith(placeLabel(place)), `${pick.said}: 줄이 지역 이름으로 시작하지 않는다 — ${line.slice(0, 30)}`);
      const zone = B.zoneOf(place)!;
      const want = B.ratesFor(version, zone, place.sido).main;
      const first = firstSentence(line);
      const shown = percents(first);
      for (const rate of shown) assert.ok(want.includes(rate), `${pick.said}: 줄의 ${rate}%가 그 구역 값(${want.join(" · ")})이 아니다 — ${first}`);
      assert.ok(shown.includes(Math.min(...want)) && shown.includes(Math.max(...want)), `${pick.said}: 줄에 그 구역 값(${want.join(" · ")})이 빠졌다 — ${first}`);
      const split = B.zoneSplit(place);
      if (zone === "mixed") {
        // 동네마다 갈리는 시 · 구 — 어디가 얼마인지 이름으로 말한다('○○ 안은 A, 그 밖은 B')
        assert.ok(split && first.includes(`${split.part} 안은 `) && first.includes(", 그 밖은 "), `${pick.said}: 갈리는 곳을 이름으로 말하지 않는다 — ${first}`);
        const inside = percents(first.slice(first.indexOf(" 안은 "), first.indexOf(", 그 밖은 "))), outside = percents(first.slice(first.indexOf(", 그 밖은 ")));
        assert.deepEqual([...new Set(inside)], version.values[split.is].main, `${pick.said}: '${split.part} 안'의 값`);
        assert.deepEqual([...new Set(outside)], version.values[split.is === "crowded" ? "metro" : "crowded"].main, `${pick.said}: '그 밖'의 값`);
      } else if (zone === "span") {
        assert.ok(row.spanNote && first.includes(row.spanNote) && first.includes("~"), `${pick.said}: 시도 전체인데 범위로 말하지 않는다 — ${first}`);
      } else if (want.length > 1) {
        assert.ok(/또는|~/.test(first) && version.pendingShort && first.includes(version.pendingShort), `${pick.said}: 아직 정해지지 않은 값을 한 값처럼 말하거나 까닭이 없다 — ${first}`);
      } else assert.ok(!/또는|~/.test(first), `${pick.said}: 값이 하나인데 갈리는 것처럼 말한다 — ${first}`);
      seen++;
    }
    assert.ok(seen >= picks.length, "한 줄도 보지 못했다");
    // 지역을 모르거나(전국) 지역으로 읽히지 않는 글에는 지역 줄을 붙이지 않는다
    for (const row of zoned) for (const service of row.services ?? []) for (const text of ["", "전국", "어디든 괜찮아요"]) assert.equal(B.benefitLine({ service, place: text, today: row.versions![0]!.from }), "", `지역 없음("${text}")인데 줄이 붙었다`);
  });

  await rule("5 날짜 — 시행 전 · 끝난 판은 보이지 않고, 다음 판에서 값이 달라지는 곳에만 그 날짜와 새 값을 말한다", () => {
    for (const row of zoned) {
      const versions = row.versions!, first = versions[0]!, last = versions.at(-1)!;
      const service = row.services?.[0];
      const ask = row.match[0]!.join(" ");
      for (const today of [day(first.from, -1), day(last.through, 1)]) {
        if (service) assert.equal(B.benefitLine({ service, place: "서울 마포구", today }), "", `${row.id}: 판이 없는 날(${today})인데 줄이 나온다`);
        assert.equal(B.benefitTag(row.id, "서울", "마포구", today), "", `${row.id}: 판이 없는 날인데 꼬리표가 나온다`);
        assert.equal(B.regionBenefit(office, card.REGION_SIDOS, today), undefined, `${row.id}: 판이 없는 날인데 지역 카드에 실린다`);
        assert.ok(!B.benefitState(ask, [], today).includes(row.name), `${row.id}: 판이 없는 날인데 배경 자료에 실린다`);
      }
      if (!service) continue;
      versions.forEach((version, at) => {
        const next = versions[at + 1];
        for (const pick of picks) {
          const place = placeOf(pick.said)!, zone = B.zoneOf(place)!;
          const line = B.benefitLine({ service, place: pick.said, today: version.through });
          // 예고 = 다음 판의 값을 말하는 문장. 값이 그대로인 곳에서 다음 판의 '확정 전' 말을 혼자 말하는 문장(nextAlone — 규칙 21이 본다)은 값 예고가 아니다 — 그 한 문장만 걷어 내고 본다
          const body = sansAlone(row, next, line);
          const told = next ? body.includes(`${B.koreanDate(next.from)}부터`) : false;
          const changes = Boolean(next) && JSON.stringify(B.ratesFor(version, zone, place.sido).main) !== JSON.stringify(B.ratesFor(next!, zone, place.sido).main);
          // 갈리는 곳은 걸친 구역마다 본다 — 모은 값이 같아도 한 구역이라도 달라지면 말한다
          const anyBase = movesAt(version, next, place, zone);
          assert.equal(told, anyBase, `${row.id}/${version.id} ${pick.said}: 다음 판 예고(${told})가 값 달라짐(${anyBase})과 어긋난다 — ${line.slice(0, 120)}`);
          if (changes) assert.ok(told, `${pick.said}: 값이 달라지는데 예고가 없다`);
          if (told) {
            const after = body.slice(body.indexOf(`${B.koreanDate(next!.from)}부터`));
            const sentence = firstSentence(after);
            const split = zone === "mixed" ? B.zoneSplit(place)! : null;
            if (split) {
              // 동네마다 갈리는 곳 — 달라지는 쪽만 말한다(그 쪽의 이름과 새 값). 달라지지 않는 쪽은 다시 말하지 않는다
              const other = split.is === "crowded" ? "metro" : "crowded";
              const sides = [{ base: split.is, label: `${split.part} 안은 ` }, { base: other, label: "그 밖은 " }] as const;
              const moved = sides.filter((side) => JSON.stringify(version.values[side.base].main) !== JSON.stringify(next!.values[side.base].main));
              for (const side of sides) assert.equal(sentence.includes(side.label), moved.includes(side), `${pick.said}: 예고가 달라지는 쪽만 말하지 않는다 — ${sentence}`);
              const wantSides = [...new Set(moved.flatMap((side) => next!.values[side.base].main))];
              assert.deepEqual([...new Set(percents(sentence))].sort((a, b) => a - b), wantSides.sort((a, b) => a - b), `${pick.said}: 예고의 값이 달라지는 쪽의 다음 판 값(${wantSides.join(" · ")})이 아니다 — ${sentence}`);
              if (moved.length === 1) assert.ok(sentence.length < 90 + moved[0]!.label.length, `${pick.said}: 예고 문장이 길다(${sentence.length}자) — ${sentence}`);
            } else {
              const wantNext = B.ratesFor(next!, zone, place.sido).main, wantNow = B.ratesFor(version, zone, place.sido).main;
              // 시도 전체 — 속 값은 달라지는데 글로는 지금과 같은 범위면, 같은 범위를 되풀이하지 않고 '달라질 수 있다'고만 말한다(비율 없음 · 까닭은 붙인다 — 규칙 18)
              const sameRange = zone === "span" && Math.min(...wantNext) === Math.min(...wantNow) && Math.max(...wantNext) === Math.max(...wantNow);
              if (sameRange) {
                assert.deepEqual(percents(sentence), [], `${pick.said}: 지금과 같은 범위를 예고에서 되풀이한다 — ${sentence}`);
                assert.ok(row.nextSpan && sentence === row.nextSpan.replace("{from}", B.koreanDate(next!.from)).replace("{note}", next!.pendingShort ? `(${next!.pendingShort})` : ""), `${pick.said}: 같은 범위일 때의 예고 문장이 표의 글(nextSpan)이 아니다 — ${sentence}`);
              } else assert.ok(percents(sentence).includes(Math.min(...wantNext)) && percents(sentence).includes(Math.max(...wantNext)) && percents(sentence).every((rate) => wantNext.includes(rate)), `${pick.said}: 예고의 값이 다음 판 값(${wantNext.join(" · ")})이 아니다 — ${sentence}`);
            }
          }
          if (next) assert.ok(!B.benefitLine({ service, place: pick.said, today: next.from }).includes(`${B.koreanDate(next.from)}부터`), `${row.id} ${pick.said}: 바뀐 날 뒤에도 '그날부터'라고 말한다`);
        }
      });
      // 판이 바뀌는 날 — 그날부터 줄의 값은 새 판의 값이다
      for (let at = 1; at < versions.length; at++) {
        const before = B.benefitLine({ service, place: "부산", today: versions[at - 1]!.through }), after = B.benefitLine({ service, place: "부산", today: versions[at]!.from });
        assert.deepEqual([...new Set(percents(firstSentence(after)))], versions[at]!.values.outside.main, `${row.id}: 바뀐 날의 줄이 새 판 값이 아니다`);
        assert.deepEqual([...new Set(percents(firstSentence(before)))], versions[at - 1]!.values.outside.main, `${row.id}: 바뀌기 전날의 줄이 앞 판 값이 아니다`);
      }
    }
    // 판이 없는 줄 — 끝나는 날(through)이 적혀 있으면 그날 뒤에는 보이지 않는다
    const ending = rows.filter((item) => !item.versions?.length && item.through);
    assert.ok(ending.length > 0, "끝나는 날이 적힌 줄이 하나도 없다");
    for (const row of ending) {
      const service = row.services?.[0];
      if (service) { assert.ok(B.benefitLine({ service, today: row.through! }), `${row.id}: 끝나는 날까지는 보인다`); assert.equal(B.benefitLine({ service, today: day(row.through!, 1) }), "", `${row.id}: 끝난 줄이 나온다`); }
      assert.ok(B.benefitState(row.match[0]!.join(" "), [], row.through!).includes(row.name), `${row.id}: 끝나는 날까지는 배경 자료에 실린다`);
      assert.ok(!B.benefitState(row.match[0]!.join(" "), [], day(row.through!, 1)).includes(row.name), `${row.id}: 끝난 줄이 배경 자료에 실린다`);
    }
  });

  await rule("6 숨김 — 공식 글이 바뀐 것으로 판정된 줄은 줄 · 꼬리표 · 지역 카드 · 배경 자료 어디에도 나오지 않는다", () => {
    for (const row of rows) {
      const held = new Set([row.id]);
      for (const today of liveDays(row)) {
        for (const service of row.services ?? []) {
          const other = B.benefitFor({ service, place: "서울 마포구", today });
          assert.ok(other, `${row.id}: 숨기지 않았을 때 ${service} 단락이 없다`);
          assert.notEqual(B.benefitFor({ service, place: "서울 마포구", today, held })?.id, row.id, `${row.id}: 숨겼는데 ${service} 단락이 그대로다`);
        }
        if (row.versions?.length) {
          assert.equal(B.benefitTag(row.id, "서울", "마포구", today, held), "", `${row.id}: 숨겼는데 꼬리표가 나온다`);
          assert.notEqual(B.regionBenefit(office, card.REGION_SIDOS, today, held)?.id, row.id, `${row.id}: 숨겼는데 지역 카드에 실린다`);
        }
        assert.ok(B.benefitState(row.match[0]?.join(" ") ?? row.name, [], today).includes(row.name), `${row.id}: 물은 말과 맞는데 배경 자료에 없다`);
        assert.ok(!B.benefitState(row.match[0]?.join(" ") ?? row.name, [], today, held).includes(row.name), `${row.id}: 숨겼는데 배경 자료에 실린다`);
      }
    }
    // 구역 표가 숨겨지면(표 이름 PLACE_ZONES_ID) 지역으로 판정하는 줄 · 꼬리표 · 지역 카드는 모두 나오지 않는다
    const zonesHeld = new Set([B.PLACE_ZONES_ID]);
    for (const row of zoned) {
      const today = row.versions![0]!.from;
      for (const service of row.services ?? []) assert.equal(B.benefitLine({ service, place: "경기 김포시", today, held: zonesHeld }), "", `${row.id}: 구역 표가 숨겨졌는데 지역 줄이 나온다`);
      assert.equal(B.benefitTag(row.id, "경기", "김포시", today, zonesHeld), "", `${row.id}: 구역 표가 숨겨졌는데 꼬리표가 나온다`);
      assert.equal(B.regionBenefit(office, card.REGION_SIDOS, today, zonesHeld), undefined, `${row.id}: 구역 표가 숨겨졌는데 지역 카드에 실린다`);
      const state = B.benefitState(`${row.match[0]!.join(" ")} 경기 김포시`, [], today, zonesHeld);
      assert.ok(state.includes(row.name) && !state.includes("이 손님 지역") && !/조건을 채울 때 —/.test(state), `${row.id}: 구역 표가 숨겨졌는데 지역 판정 · 구역별 값이 배경 자료에 실린다`);
    }
  });

  await rule("7 서비스 — 줄이 없는 서비스의 가격 답은 그대로, 혜택은 한 단락(주의 뒤 · 다음 길 앞 · 견줄 줄을 보인 차례에만), 같은 말 두 번 없음", async () => {
    const today = "2026-12-22";
    const attached = new Set(rows.flatMap((row) => row.services ?? []));
    assert.ok(attached.size >= 5, `혜택이 붙는 서비스가 ${attached.size}개뿐이다`);
    for (const service of PRICED_SERVICES) {
      const found = B.benefitFor({ service: service.id, place: "서울 마포구", today });
      if (!attached.has(service.id)) assert.equal(found, null, `${service.id}: 붙을 줄이 없는 서비스인데 단락이 나온다`);
      else assert.ok(found && found.text.trim() && !found.text.includes("\n"), `${service.id}: 혜택은 줄바꿈 없는 한 단락`);
    }
    // 가격 답 끝말 — 혜택을 주지 않으면 예전과 같은 글(붙임은 주어진 한 단락을 주의 줄 뒤 · 다음 길 앞에)
    const sample = [{ name: "가 비상주 사무실", price: "월 30,000원", url: "https://example.com/a", region: "서울 마포구", kind: "비상주 사무실" }] as never;
    const plain = tools.priceTail(office, sample, [], "다음 길", { region: "서울 마포구", label: "비상주 사무실" });
    const withLine = tools.priceTail(office, sample, [], "다음 길", { region: "서울 마포구", label: "비상주 사무실", benefit: { text: "혜택 한 단락", covers: [] } });
    assert.equal(withLine.replace("\n\n혜택 한 단락", ""), plain, "혜택은 한 단락으로만 더해진다(다른 글은 그대로)");
    assert.ok(withLine.indexOf("혜택 한 단락") < withLine.lastIndexOf("다음 길"), "혜택은 다음 길 앞에 온다");
    // 못 찾은 차례에는 붙이지 않는다
    assert.ok(!tools.priceTail(office, [] as never, [], "", { region: "서울 마포구", label: "비상주 사무실", benefit: { text: "혜택 한 단락", covers: [] } }).includes("혜택 한 단락"), "못 찾은 차례에 혜택이 붙는다");
    // 같은 말 두 번 없음 — 혜택 단락이 더 정확히 말하는 서비스 주의 줄(covers)은 그 답에서 빠지고, 혜택이 없으면(숨김 · 끝남) 그대로 남는다
    for (const row of rows.filter((item) => item.covers?.length)) for (const id of row.services ?? []) {
      const service = PRICED_SERVICES.find((item) => item.id === id)!;
      const benefit = B.benefitFor({ service: id, place: "서울 마포구", today })!;
      const rowsOf = [{ name: "가 업체", price: "300,000원", url: "https://example.com/a" }] as never;
      const without = tools.priceTail(service, rowsOf, [], "", { label: service.label });
      const withBenefit = tools.priceTail(service, rowsOf, [], "", { label: service.label, benefit });
      for (const word of row.covers!) {
        const covered = service.cautions.filter((line) => line.includes(word));
        assert.ok(covered.length > 0 && covered.every((line) => without.includes(line)), `${id}: 혜택이 없을 때는 '${word}' 주의 줄이 남는다`);
        assert.ok(covered.every((line) => !withBenefit.includes(line)), `${id}: 혜택 단락이 붙었는데 같은 사실의 주의 줄('${word}')이 또 나온다`);
        assert.ok(benefit.text.includes(word), `${id}: 혜택 단락이 '${word}'를 말하지 않는데 그 주의 줄을 뺀다`);
      }
      for (const line of service.cautions.filter((item) => !row.covers!.some((word) => item.includes(word)))) assert.equal(without.includes(line), withBenefit.includes(line), `${id}: covers 밖의 주의 줄이 달라졌다 — ${line}`);
    }
    // 종류에 매인 주의 — 그 종류를 물었거나 종류를 말하지 않았을 때만
    for (const row of rows) for (const caution of (row.cautions ?? []).filter((item) => item.kinds?.length)) for (const id of row.services ?? []) {
      const service = PRICED_SERVICES.find((item) => item.id === id)!;
      const others = (service.kinds ?? []).map((kind) => kind.label).filter((label) => !caution.kinds!.includes(label));
      for (const kind of caution.kinds!) assert.ok(service.kinds?.some((item) => item.label === kind), `${row.id}: 주의 줄의 종류 '${kind}'가 서비스 표에 없다`);
      assert.ok(B.benefitLine({ service: id, kinds: caution.kinds, place: "서울 마포구", today }).includes(caution.text), `${row.id}: 그 종류를 물었는데 주의가 없다`);
      assert.ok(B.benefitLine({ service: id, kinds: [], place: "서울 마포구", today }).includes(caution.text), `${row.id}: 종류를 말하지 않았는데 주의가 없다`);
      assert.ok(others.length > 0, `${row.id}: 견줄 다른 종류가 없다`);
      assert.ok(!B.benefitLine({ service: id, kinds: others, place: "서울 마포구", today }).includes(caution.text), `${row.id}: 다른 종류만 물었는데 그 종류의 주의가 붙는다`);
    }
    // 끝까지 — 보여 주기 도구가 비교 카드를 낸 차례의 답에 그 서비스의 혜택 단락이 들어 있고, 카드를 못 낸 차례에는 없다
    const turn = async (service: string, said: string, region: string, found: Array<{ name: string; price: string; url: string }>) => {
      const tail: string[] = [], cards: Array<{ kind?: string }> = [];
      const pool = searchPool();
      for (const item of found) pool.add({ url: item.url, title: item.name, snippet: item.price });
      const [, show] = tools.pricedProviderTools({ apply: false });
      const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-22T03:00:00Z"), emit: (event: { type: string; card?: { kind?: string } }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
      await show.run!(ctx, { service, rows: found, region }, "call-a");
      return { text: tail.join("\n\n"), compare: cards.some((item) => item.kind === "compare") };
    };
    for (const service of PRICED_SERVICES.filter((item) => attached.has(item.id))) {
      const word = service.kinds?.[0]?.names[0] ?? service.names[0]!;
      const kinds = service.kinds?.[0] ? [service.kinds[0].label] : [];
      const want = B.benefitFor({ service: service.id, kinds, place: "서울 마포구", today })!;
      const shown = await turn(word, `서울 마포구 ${word} 찾아 줘`, "서울 마포구", [{ name: `가 ${word}`, price: "월 30,000원", url: "https://a.example.kr/price" }, { name: `나 ${word}`, price: "월 40,000원", url: "https://b.example.kr/price" }]);
      if (shown.compare) assert.ok(shown.text.includes(want.text), `${service.id}: 비교 카드를 낸 차례에 혜택 단락이 없다 — ${shown.text.slice(-160)}`);
      else assert.ok(!shown.text.includes(want.text), `${service.id}: 카드를 못 낸 차례에 혜택 단락이 붙었다`);
      const none = await turn(word, `서울 마포구 ${word} 찾아 줘`, "서울 마포구", []);
      assert.ok(!none.compare && !none.text.includes(firstSentence(want.text)), `${service.id}: 못 찾은 차례에 혜택 단락이 붙었다`);
    }
    const officeTurn = await turn("비상주 사무실", "서울 마포구 비상주 사무실 찾아 줘", "서울 마포구", [{ name: "가 비상주 사무실", price: "월 30,000원", url: "https://a.example.kr/price" }, { name: "나 비상주 사무실", price: "월 40,000원", url: "https://b.example.kr/price" }]);
    assert.ok(officeTurn.compare, "사무실 줄 둘이면 비교 카드가 나온다(이 시험의 전제)");
    assert.ok(officeTurn.text.includes("서울 마포구에서 창업하면") && officeTurn.text.includes("50%"), `사무실 답에 주소지 혜택이 없다 — ${officeTurn.text.slice(-200)}`);
  });

  await rule("8 배경 자료 — 물은 말과 맞는 줄만(출처 이름 · 확인 날짜 · 지침), 맞는 줄이 없으면 아무것도 붙지 않는다", () => {
    for (const row of rows) for (const today of liveDays(row)) {
      const state = B.benefitState(row.match[0]!.join(" 그리고 "), [], today);
      assert.ok(state.startsWith(B.BENEFIT_HEAD), `${row.id}: 머리말이 없다`);
      assert.ok(state.includes(B.BENEFIT_RULE), `${row.id}: 지침이 없다`);
      assert.ok(state.includes(row.name) && state.includes(row.sources[0]!.name) && state.includes(row.checked) && state.includes(row.law), `${row.id}: 이름 · 출처 · 확인 날짜 · 조문`);
      assert.ok(state.split("\n- 혜택:").length - 1 <= B.BENEFITS_PER_TURN, `${row.id}: 한 차례에 너무 많은 줄`);
      assert.ok(!/[{}]/.test(state), `${row.id}: 배경 자료에 채워지지 않은 자리가 남았다`);
      for (const fact of row.detail) assert.ok(state.includes(fact), `${row.id}: 자세한 사실이 빠졌다`);
    }
    for (const text of ["", "로고 만들어 줘", "안녕하세요", "오늘 날씨 어때", "소호 오피스 찾아 줘"]) assert.equal(B.benefitState(text, [], "2026-12-22"), "", `"${text}": 맞는 줄이 없는데 붙는다`);
    // 넓은 물음(묶음) — 그 묶음의 줄이 모두 한 줄씩 실린다(수 제한으로 말없이 버리지 않는다). 자세한 글은 싣지 않는다
    const topics = Object.entries(B.BENEFIT_TOPICS);
    assert.ok(topics.length > 0, "넓은 물음의 묶음이 하나도 없다");
    for (const row of rows) for (const id of row.topics ?? []) assert.ok(B.BENEFIT_TOPICS[id], `${row.id}: 표에 없는 묶음 ${id}`);
    for (const [id, topic] of topics) {
      const members = rows.filter((row) => row.topics?.includes(id));
      assert.ok(topic.about.trim() && topic.match.length > 0 && topic.match.every((words) => words.length > 0 && words.every((word) => word.trim().length > 0)), `${id}: 묶음의 낱말`);
      assert.ok(members.length >= 2, `${id}: 줄이 하나뿐인 묶음은 묶음이 아니다`);
      for (const words of topic.match) {
        const ask = `${words.join(" ")} 방법 알려 줘`;
        const state = B.benefitState(ask, [], "2026-12-22");
        const live = members.filter((row) => !row.through || row.through >= "2026-12-22");
        const detailed = live.filter((row) => row.match.some((own) => own.every((word) => ask.replace(/\s+/g, "").includes(word.replace(/\s+/g, ""))))).slice(0, B.BENEFITS_PER_TURN);
        for (const row of live) assert.ok(state.includes(detailed.includes(row) ? `- 혜택: ${row.name}` : `- 혜택(한 줄): ${row.name} — `), `"${ask}": ${row.id} 가 실리지 않는다`);
        assert.ok(state.split("\n- 혜택(한 줄):").length - 1 <= B.BENEFIT_BRIEFS_PER_TURN && live.length <= B.BENEFITS_PER_TURN + B.BENEFIT_BRIEFS_PER_TURN, `"${ask}": 한 줄 수`);
        for (const line of state.split("\n").filter((item) => item.startsWith("- 혜택(한 줄):"))) {
          assert.ok(!line.includes("자세히:") && !/[{}]/.test(line) && / \/ 출처: \S.* \/ 확인: \d{4}-\d{2}-\d{2}$/.test(line), `"${ask}": 한 줄의 꼴 — ${line.slice(0, 80)}`);
          assert.ok(line.length < 900, `"${ask}": 한 줄이 길다(${line.length}자)`);
        }
        // 숨긴 줄은 한 줄로도 실리지 않는다
        for (const row of live) assert.ok(!B.benefitState(ask, [], "2026-12-22", new Set([row.id])).includes(row.name), `"${ask}": 숨긴 ${row.id} 가 실린다`);
      }
      // 한 줄 — 지역 줄은 손님 지역을 알면 그 지역의 값, 모르면 구역별 값. 구역 표가 숨겨지면 값 없이
      const word = topic.match.find((words) => !members.some((row) => row.versions?.length && row.match.some((own) => own.join() === words.join())))!.join(" ");
      for (const row of members.filter((item) => item.versions?.length)) {
        const version = row.versions!.find((item) => item.from <= "2026-12-22" && "2026-12-22" <= item.through)!;
        const brief = (state: string) => state.split("\n").find((line) => line.startsWith(`- 혜택(한 줄): ${row.name}`)) ?? "";
        const here = brief(B.benefitState(`${word} 경기 김포시`, [], "2026-12-22"));
        assert.ok(here.includes("경기 김포시에서") && percents(here.split(" / 출처")[0]!).includes(version.values.metro.main[0]!), `${row.id}: 지역을 아는데 그 지역의 값이 아니다 — ${here.slice(0, 120)}`);
        const anywhere = brief(B.benefitState(word, [], "2026-12-22"));
        for (const zone of BASES) for (const rate of version.values[zone].main) assert.ok(anywhere.includes(`${rate}%`), `${row.id}: 지역을 모를 때 ${zone} 값 ${rate}%가 없다`);
        assert.ok(row.condition && anywhere.includes(row.condition), `${row.id}: 한 줄에 조건이 없다`);
        // 다음 판에서 값이 달라지면 그 날짜와 값도 한 줄에 — 언제 창업하느냐로 갈린다
        const upcoming = row.versions!.find((item) => item.from > "2026-12-22");
        if (upcoming && BASES.some((zone) => JSON.stringify(version.values[zone].main) !== JSON.stringify(upcoming.values[zone].main))) {
          assert.ok(anywhere.includes(`${B.koreanDate(upcoming.from)}부터 창업하면`), `${row.id}: 한 줄에 다음 판 예고가 없다`);
          for (const zone of BASES) for (const rate of upcoming.values[zone].main) assert.ok(anywhere.slice(anywhere.indexOf(`${B.koreanDate(upcoming.from)}부터`)).includes(`${rate}%`), `${row.id}: 한 줄의 다음 판에 ${zone} 값 ${rate}%가 없다`);
        }
        assert.deepEqual(percents(brief(B.benefitState(word, [], "2026-12-22", new Set([B.PLACE_ZONES_ID])))), [], `${row.id}: 구역 표가 숨겨졌는데 값이 실린다`);
      }
    }
    // 한 가지를 물으면(그 줄의 낱말) 그 줄은 자세히 — 한 줄 목록과 겹치지 않는다
    for (const row of rows) { const state = B.benefitState(row.match[0]!.join(" "), [], liveDays(row)[0]!); assert.ok(state.includes(`- 혜택: ${row.name}`) && !state.includes(`- 혜택(한 줄): ${row.name}`), `${row.id}: 자세히 실린 줄이 한 줄 목록에도 있다`); }
    // 사장님 말 그대로 — 물으면 그 줄이 실린다
    for (const text of ["사업자를 어디에 내야 세금이 유리해?", "소득세 무료인 지역이 있어?", "창업하면 세금 감면 받을 수 있어?"]) assert.ok(B.benefitState(text, [], "2026-12-22").includes(`- 혜택: ${zoned[0]!.name}`), `"${text}": 창업 감면 줄이 자세히 실리지 않는다`);
    for (const text of ["세금 아끼는 방법 있어?", "절세 팁 알려 줘", "세금 줄일 수 있는 거 다 알려 줘"]) assert.ok(B.benefitState(text, [], "2026-12-22").split("\n- 혜택(한 줄):").length - 1 >= 4, `"${text}": 넓게 물었는데 혜택이 한 줄씩 모두 실리지 않는다`);
    // 지역으로 갈리는 줄 — 대화에서 말한 지역이 있으면 그 지역의 구역 판정이 실린다(이번 말 먼저, 없으면 앞 말). 판마다 값이 실린다
    for (const row of zoned) {
      const today = row.versions![0]!.from, ask = row.match[0]!.join(" ");
      assert.ok(B.benefitState(`${ask} 경기 김포시`, [], today).includes("이 손님 지역: 경기 김포시"), `${row.id}: 이번 말의 지역이 실리지 않는다`);
      assert.ok(B.benefitState(ask, ["소호 사무실 찾아 줘", "인천 강화군"], today).includes("이 손님 지역: 인천 강화군"), `${row.id}: 앞 말의 지역이 실리지 않는다`);
      assert.ok(!B.benefitState(ask, [], today).includes("이 손님 지역"), `${row.id}: 지역을 모르는데 지역 판정이 실린다`);
      const state = B.benefitState(ask, [], today);
      assert.ok(state.includes("지금 판(") && (row.versions!.length < 2 || state.includes("다음 판(")), `${row.id}: 판 이름이 없다`);
      for (const version of row.versions!) for (const zone of BASES) for (const rate of version.values[zone].main) assert.ok(state.includes(`${rate}%`), `${row.id}/${version.id}: ${zone} 값 ${rate}%가 배경 자료에 없다`);
      for (const version of row.versions!) if (version.pending) assert.ok(state.includes(version.pending), `${row.id}/${version.id}: 아직 정해지지 않았다는 말이 없다`);
    }
  });

  await rule("9 지역 고르기 — 사업장 주소를 고르는 서비스의 카드만 혜택을 싣고, 모든 줄의 꼬리표가 표 값에서 나온다(화면 묶음에는 구역 표만)", async () => {
    const address = PRICED_SERVICES.filter((service) => service.address);
    assert.ok(address.some((service) => service.id === "office"), "사무실은 사업장 주소를 고르는 서비스다");
    for (const row of zoned) for (const version of row.versions!) {
      const today = version.from;
      for (const service of PRICED_SERVICES) {
        const payload = B.regionBenefit(service, card.REGION_SIDOS, today);
        if (!service.address) { assert.equal(B.sheetBenefit(service, today), "", `${service.id}: 주소를 고르는 서비스가 아닌데 꼬리표 줄이 있다`); assert.equal(payload, undefined, `${service.id}: 주소를 고르는 서비스가 아닌데 카드에 혜택이 실린다`); continue; }
        if (!row.services?.includes(service.id)) continue;
        assert.ok(payload && payload.id === row.id, `${service.id}: 카드에 실을 혜택이 없다`);
        const sheet = sheetOn(row, today);
        assert.equal(payload.legend, sheet.legend, `${service.id} ${today}: 창의 설명이 표의 글(다음 판에서 값이 달라지면 legendNext)이 아니다`);
        assert.ok(!/[{}]/.test(payload.summary) && payload.summary.includes("서울") && payload.summary.includes(row.sheet!.others), `${service.id}: 카드 한 줄 — ${payload.summary}`);
        assert.deepEqual(payload.main, sheet.main, `${service.id} ${today}: 카드의 값이 그날의 판(+ 값이 달라지는 다음 판)의 값이 아니다`);
        // 카드 한 줄의 묶음 — 시도마다 그 시도 전체의 값과 같다
        for (const sido of card.REGION_SIDOS) {
          const tag: string = Z.zoneTag(payload.main, sido);
          const part: string = payload.summary.split(", ").find((piece) => piece.includes(sido)) ?? payload.summary.split(", ").find((piece) => piece.includes(row.sheet!.others))!;
          assert.ok(part.includes(tag), `${sido}: 카드 한 줄의 값(${part})이 꼬리표(${tag})와 다르다`);
        }
        // 화면이 만드는 꼬리표(zoneTag) = 서버가 아는 값(benefitTag · ratesFor) — 카드가 고를 수 있는 모든 줄
        for (const pick of picks) {
          const tag = Z.zoneTag(payload.main, pick.sido, pick.unit);
          const zone = B.zoneOf({ sido: pick.sido, ...(pick.unit ? { unit: pick.unit } : {}) })!;
          const want = [...new Set(sheet.both.flatMap((each) => B.ratesFor(each, zone, pick.sido).main))].sort((a, b) => a - b);
          assert.ok(tag, `${row.id} ${pick.said}: 꼬리표가 없다`);
          assert.equal(tag, B.benefitTag(row.id, pick.sido, pick.unit, today), `${pick.said}: 화면 꼬리표와 서버 꼬리표가 다르다`);
          assert.deepEqual([Math.min(...percents(tag)), Math.max(...percents(tag))], [Math.min(...want), Math.max(...want)], `${pick.said}: 꼬리표 ${tag}가 값(${want.join(" · ")})과 다르다`);
          assert.equal(percents(tag).length > 1, want.length > 1, `${pick.said}: 값이 ${want.length}개인데 꼬리표가 ${tag}`);
        }
      }
    }
    // 카드 — 혜택은 모양이 맞을 때만 남고(틀리면 혜택 없이 그린다), 저장 · 다시 열기에도 그대로
    const payload = B.regionBenefit(office, card.REGION_SIDOS, "2026-12-22")!;
    assert.deepEqual(card.regionCard("abcdef12", payload).benefit, payload);
    assert.equal("benefit" in card.regionCard("abcdef12"), false, "혜택이 없으면 칸도 없다");
    assert.deepEqual(card.cleanRegionCard({ kind: "region", id: "abcdef12", benefit: payload }), card.regionCard("abcdef12", payload), "다시 열어도 혜택이 그대로다");
    assert.deepEqual(card.cleanRegionCard(JSON.parse(JSON.stringify(card.regionCard("abcdef12", payload)))), card.regionCard("abcdef12", payload), "저장했다 읽어도 그대로다");
    const broken: unknown[] = ["startup-tax-cut", { ...payload, id: "없는 줄" }, { ...payload, legend: "<b>굵게</b>" }, { ...payload, summary: "" }, { ...payload, summary: "가".repeat(121) }, { ...payload, main: { ...payload.main, outside: undefined } }, { ...payload, main: { ...payload.main, metro: [75.5] } }, { ...payload, main: { ...payload.main, metro: [101] } }, { ...payload, main: { ...payload.main, metro: [] } }, { ...payload, main: "50%" }, null, 7];
    for (const value of broken) assert.deepEqual(card.cleanRegionCard({ kind: "region", id: "abcdef12", benefit: value }), card.regionCard("abcdef12"), `틀린 모양의 혜택이 남았다 — ${JSON.stringify(value)?.slice(0, 60)}`);
    // 견본 화면의 카드(/dev/talk-cards — 화면 규칙이 재는 것)는 표에서 계산한 값 그대로다
    const sample = samples.kinds.find((item) => item.key === "region-pick-benefit");
    assert.ok(sample, "견본 화면에 혜택이 실린 지역 카드 장면이 없다");
    assert.deepEqual(sample.card.benefit, payload, "견본 카드의 혜택이 표(2026-12-22)에서 계산한 것과 다르다");
    assert.deepEqual(card.cleanRegionCard(sample.card), sample.card, "견본 카드가 거르기를 그대로 지난다");
    // 찾기 도구 — 지역을 묻는 차례의 카드: 주소를 고르는 서비스만 혜택을 싣는다
    const asked = async (service: string) => {
      const cards: Array<{ kind?: string; benefit?: unknown }> = [], tail: string[] = [];
      const [find] = tools.pricedProviderTools({ apply: false });
      const ctx = { ownerHash: "o", planId: null, said: [`${service} 찾아 줘`], history: [], now: () => new Date("2026-12-22T03:00:00Z"), emit: (event: { type: string; card?: { kind?: string } }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: searchPool(), turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
      await find.run!(ctx, { service }, "call-find");
      return cards.filter((item) => item.kind === "region");
    };
    const officeCards = await asked("소호 오피스");
    assert.equal(officeCards.length, 1, "소호 오피스를 지역 없이 물으면 지역 카드 한 장");
    assert.deepEqual(officeCards[0]!.benefit, payload, "사무실의 지역 카드에 주소지별 혜택이 실린다");
    const taxCards = await asked("세무사");
    assert.ok(taxCards.every((item) => item.benefit === undefined), "주소를 고르는 일이 아닌 서비스의 지역 카드에는 혜택이 없다");
    // 화면 묶음 — 화면이 읽는 파일은 구역 표만 들인다(세금 표 34KB · 동 이름 표 152KB 는 서버에만)
    for (const path of ["lib/facts/zones.ts", "lib/providers/region-card.ts", "components/talk-region-card.tsx"]) {
      const code = read(path);
      const imports = [...code.matchAll(/^import\s+(type\s+)?[^;]*?from\s+"([^"]+)";/gm)].filter((hit) => !hit[1]).map((hit) => hit[2]!);
      for (const from of imports) assert.ok(!/facts\/benefits|facts\/fresh|benefits\.json|korea-emd|providers\/place|providers\/seed|providers\/tools/.test(from), `${path}: 화면 묶음에 서버 쪽 파일(${from})을 들인다`);
    }
    assert.match(read("components/talk-region-card.tsx"), /data-region-pick=\{regionPickSaid\(open(?:, unit)?\)\}/, "꼬리표가 붙어도 보내는 글은 그대로(data-region-pick)");
  });

  await rule("10 다시 읽기 판정 — 있어야 할 구절이 없으면 '바뀜', 기다리던 구절이 나오면 '알림', 띄어쓰기 차이는 무시, 못 읽은 것은 '바뀜'이 아니다", () => {
    const page = "<p>제6조(창업중소기업 등에 대한 세액감면) ① 수도권과밀억제권역:&nbsp;100분의 50</p>\n<p>1억4백만원 이하인 경우</p><script>var x = '지방우대권역';</script>";
    assert.equal(W.verdict([page], { urls: ["u"], must: ["수도권과밀억제권역: 100분의 50", "1억4백만원  이하인 경우"] }).state, "ok");
    const changed = W.verdict([page], { urls: ["u"], must: ["수도권과밀억제권역: 100분의 60", "1억4백만원 이하인 경우"] });
    assert.equal(changed.state, "changed");
    assert.deepEqual(changed.missing, ["수도권과밀억제권역: 100분의 60"]);
    assert.equal(W.verdict([page], { urls: ["u"], must: ["1억4백만원 이하인 경우"], absent: ["지방우대권역"] }).state, "ok", "스크립트 안의 글은 본문이 아니다");
    const arrived = W.verdict([`${page}<p>지방우대권역 중 1권역</p>`], { urls: ["u"], must: ["1억4백만원 이하인 경우"], absent: ["지방우대권역"] });
    assert.equal(arrived.state, "notice");
    assert.deepEqual(arrived.arrived, ["지방우대권역"]);
    // 여러 주소 — 구절은 어느 한 글에만 있어도 된다(현행 판 · 곧 시행될 판)
    assert.equal(W.verdict(["2026년 12월 31일까지", "2027년 12월 31일까지"], { urls: ["a", "b"], must: ["2027년 12월 31일까지"] }).state, "ok");
    // 글을 읽지 못했으면 '바뀜'이 아니라 '못 읽음' — 숨기지 않는다. 한 주소만 못 읽었고 구절이 안 보여도 '못 읽음'(못 읽은 글에 있을 수 있다)
    assert.equal(W.verdict([null], { urls: ["u"], must: ["1억4백만원 이하인 경우"] }).state, "unread");
    assert.equal(W.verdict(["", "   "], { urls: ["a", "b"], must: ["1억4백만원 이하인 경우"] }).state, "unread");
    assert.equal(W.verdict(["다른 글이다 다른 글이다", null], { urls: ["a", "b"], must: ["1억4백만원 이하인 경우"] }).state, "unread");
    assert.equal(W.verdict(["다른 글이다 다른 글이다", "또 다른 글이다"], { urls: ["a", "b"], must: ["1억4백만원 이하인 경우"] }).state, "changed");
    // 오늘 읽을 주소 — 시행 전인 판은 미리보기 주소로, 시행된 판은 현행 주소로
    const watch = { urls: ["now"], previewUrls: ["soon"], must: ["x-x-x-x"] };
    assert.deepEqual(W.urlsFor(watch, "2026-12-22", "2027-01-01"), ["soon"]);
    assert.deepEqual(W.urlsFor(watch, "2027-01-01", "2027-01-01"), ["now"]);
    assert.deepEqual(W.urlsFor({ urls: ["now"], must: ["x-x-x-x"] }, "2026-12-22", "2027-01-01"), ["now"]);
    // 앞날 판 주소 — 법령정보센터 조문 주소에만, 이미 날짜가 박힌 주소는 그대로
    const law = "https://www.law.go.kr/LSW/lsLinkProc.do?lsClsCd=L&lsNm=x&joNo=000600&mode=11";
    assert.equal(W.aheadUrl(law, "20281222"), `${law}&efYd=20281222`);
    assert.equal(W.aheadUrl(`${law}&efYd=20261231`, "20281222"), null);
    assert.equal(W.aheadUrl("https://www.nts.go.kr/x", "20281222"), null);
  });

  /** 표의 구절이 모두 들어 있는 가짜 공식 글 — 주소마다(같은 주소를 여러 줄이 읽으면 구절을 모은다) */
  const officialPages = (today: string) => {
    const pages = new Map<string, string>();
    for (const item of B.watchItems(today)) for (const url of W.urlsFor(item.watch, today, item.from)) pages.set(url, `${pages.get(url) ?? ""}<p>${item.watch.must.join("</p><p>")}</p>`);
    return pages;
  };
  type Item = { id: string; label: string; watch: { urls: string[]; must: string[] } };
  const sameItem = (a: Item, b: Item) => a.id === b.id && a.label === b.label && a.watch.urls.join("|") === b.watch.urls.join("|") && a.watch.must.join("|") === b.watch.must.join("|");
  const fakeReader = (pages: Map<string, string | null>, robots: Record<string, string> = {}) => {
    const asked: string[] = [];
    const read = async (url: string) => { asked.push(url); return url.endsWith("/robots.txt") ? robots[new URL(url).origin] ?? null : pages.get(url) ?? null; };
    return { read, asked };
  };

  await rule("11 다시 읽기 실행 — 바뀐 줄만 숨긴다. 못 읽은 줄 · 기다리는 글 · robots.txt 가 막은 주소는 숨기지 않는다", async () => {
    for (const today of ["2026-12-22", "2027-01-01"]) {
      const pages = officialPages(today);
      const all = await F.checkFacts(today, fakeReader(pages).read);
      assert.ok(all.length >= rows.length, `견준 줄 ${all.length}`);
      assert.deepEqual(all.filter((entry) => entry.verdict.state !== "ok").map((entry) => `${entry.item.label}:${entry.verdict.state}`), [], `${today}: 표 그대로인 글인데 같음이 아닌 줄`);
      assert.equal(F.heldFrom(all).size, 0);
      for (const id of new Set(all.map((entry) => entry.item.id))) assert.ok(id === B.PLACE_ZONES_ID || rows.some((row) => row.id === id), `모르는 줄 ${id}`);
      for (const row of rows.filter((item) => !item.through || item.through >= today)) assert.ok(all.some((entry) => entry.item.id === row.id), `${row.id}: 다시 읽는 줄에 없다`);
    }
    const today = "2026-12-22";
    // 한 줄의 구절 하나가 공식 글에서 없어지면 그 줄만 숨는다(구역 표도 한 줄)
    for (const item of B.watchItems(today).filter((entry) => !entry.waiting && !entry.recheck)) {
      const pages = officialPages(today), url = W.urlsFor(item.watch, today, item.from)[0]!, gone = item.watch.must[0]!;
      for (const key of W.urlsFor(item.watch, today, item.from)) pages.set(key, (pages.get(key) ?? "").split(gone).join("바뀐 글"));
      const held = F.heldFrom(await F.checkFacts(today, fakeReader(pages).read));
      assert.ok(held.has(item.id), `${item.label}: 구절('${gone.slice(0, 20)}')이 없어졌는데 숨지 않는다 — ${url.slice(-40)}`);
      // 같은 주소를 읽는 다른 줄은 함께 숨을 수 있다(같은 조문) — 그 밖의 줄은 숨지 않는다
      const sharing = new Set(B.watchItems(today).filter((other) => W.urlsFor(other.watch, today, other.from).some((key) => W.urlsFor(item.watch, today, item.from).includes(key))).map((other) => other.id));
      for (const id of held) assert.ok(sharing.has(id), `${item.label}의 글만 바뀌었는데 ${id}가 숨었다`);
    }
    // 못 읽은 글 — 숨기지 않고, 앞서 숨긴 줄은 그대로 숨겨 둔다
    const one = B.watchItems(today).find((entry) => !entry.waiting && !entry.recheck && entry.id !== B.PLACE_ZONES_ID)!;
    const down = officialPages(today);
    for (const key of W.urlsFor(one.watch, today, one.from)) down.set(key, null as never);
    const unread = await F.checkFacts(today, fakeReader(down as never).read);
    assert.ok(unread.some((entry) => sameItem(entry.item, one) && entry.verdict.state === "unread"));
    assert.equal(F.heldFrom(unread).has(one.id), false, "못 읽은 줄을 숨겼다");
    assert.equal(F.heldFrom(unread, new Set([one.id])).has(one.id), true, "못 읽었는데 앞서 숨긴 줄을 다시 보였다");
    assert.equal(F.heldFrom(await F.checkFacts(today, fakeReader(officialPages(today)).read), new Set([one.id])).has(one.id), false, "다시 같아졌는데 계속 숨긴다");
    // 기다리는 글 — 기다리던 구절이 나오면 알림만(숨기지 않는다)
    const waiting = B.watchItems(today).filter((entry) => entry.waiting);
    assert.ok(waiting.length > 0, "기다리는 글이 하나도 없다");
    for (const item of waiting) {
      const pages = officialPages(today);
      for (const key of W.urlsFor(item.watch, today, item.from)) pages.set(key, `${pages.get(key)}<p>${(item.watch.absent ?? []).join(" ")}</p>`);
      const checked = await F.checkFacts(today, fakeReader(pages).read);
      assert.equal(checked.find((entry) => sameItem(entry.item, item))!.verdict.state, "notice", `${item.label}: 기다리던 구절이 나왔는데 알림이 아니다`);
      assert.equal(F.heldFrom(checked).size, 0, `${item.label}: 기다리던 글이 나왔다고 줄을 숨겼다`);
      const hit = checked.find((entry) => sameItem(entry.item, item))!;
      assert.equal(W.dailyKind(hit.item, hit.verdict), "arrived", `${item.label}: 기다리던 구절이 나왔는데 날마다 확인이 '나옴'이 아니다`);
    }
    // 바탕 글의 판(구역 표의 시행령) — 판이 바뀌어도 줄은 숨기지 않고(별표 본문은 그대로일 수 있다), 날마다 확인이 '다시 읽기'(빨강)로 알린다
    const rechecks = B.watchItems(today).filter((entry) => entry.recheck);
    assert.ok(rechecks.length > 0, "구역 표가 바탕 시행령의 판을 지켜보지 않는다");
    for (const item of rechecks) {
      const pages = officialPages(today);
      for (const key of W.urlsFor(item.watch, today, item.from)) pages.set(key, (pages.get(key) ?? "").split(item.watch.must[0]!).join("새 판"));
      const checked = await F.checkFacts(today, fakeReader(pages).read);
      const hit = checked.find((entry) => sameItem(entry.item, item))!;
      assert.equal(hit.verdict.state, "changed", `${item.label}: 판 머리가 없어졌는데 판정이 그대로다`);
      assert.equal(W.dailyKind(hit.item, hit.verdict), "stale", `${item.label}: 판이 바뀌었는데 '다시 읽기'가 아니다`);
      assert.equal(F.heldFrom(checked).size, 0, `${item.label}: 바탕 글의 판이 바뀌었다고 줄을 숨겼다`);
    }
    // robots.txt — 막힌 주소는 열지 않는다(읽은 주소 목록에 없다) · 그 줄은 '못 읽음'이지 '바뀜'이 아니다
    const target = B.watchItems(today).find((entry) => !entry.waiting && !entry.recheck && entry.id !== B.PLACE_ZONES_ID)!;
    const origin = new URL(target.watch.urls[0]!).origin;
    const blocked = fakeReader(officialPages(today), { [origin]: "User-agent: *\nDisallow: /" });
    const result = await F.checkFacts(today, blocked.read);
    assert.ok(blocked.asked.includes(`${origin}/robots.txt`), "robots.txt 를 읽지 않았다");
    assert.deepEqual(blocked.asked.filter((url) => url.startsWith(origin) && !url.endsWith("/robots.txt")), [], "robots.txt 가 막은 주소를 열었다");
    const hit = result.find((entry) => sameItem(entry.item, target))!;
    assert.equal(hit.verdict.state, "unread");
    assert.ok(hit.blocked.length > 0, "막힌 주소가 적히지 않았다");
    assert.equal(F.heldFrom(result).size, 0, "막혀서 못 읽은 줄을 숨겼다");
    // 표에 적힌 주소만 읽는다(+ 사이트마다 robots.txt 한 번)
    const plain = fakeReader(officialPages(today));
    await F.checkFacts(today, plain.read);
    const known = new Set(officialPages(today).keys());
    for (const url of plain.asked) assert.ok(known.has(url) || url.endsWith("/robots.txt"), `표에 없는 주소를 읽었다 — ${url}`);
    assert.equal(new Set(plain.asked).size, plain.asked.length, "같은 주소를 두 번 읽었다");
    for (const url of plain.asked) assert.ok(B.OFFICIAL_BENEFIT_HOSTS.includes(host(url)), `공식 호스트가 아닌 곳을 읽었다 — ${url}`);
    // 시간 넘김 — 남은 주소는 읽지 않고 '못 읽음'(판정을 바꾸지 않는다)
    let tick = 0;
    const late = fakeReader(officialPages(today));
    const slow = await F.checkFacts(today, late.read, { deadline: 5, clock: () => (tick += 3) });
    assert.ok(slow.some((entry) => entry.verdict.state === "unread") && F.heldFrom(slow).size === 0, "시간을 넘긴 뒤에도 읽거나, 못 읽은 줄을 숨겼다");
  });

  await rule("12 운영 서버 — 미리보기 · 시험에서는 바깥을 읽지 않고, 판정은 6시간 믿으며, 나눠 쓰는 판정이 있으면 다시 읽지 않는다", async () => {
    // 켜지는 곳
    assert.equal(F.factsLive({ NODE_ENV: "production" }), true);
    for (const env of [{}, { NODE_ENV: "development" }, { NODE_ENV: "test" }, { NODE_ENV: "production", PERSISTENCE_MODE: "demo-memory" }, { NODE_ENV: "production", SYNTHETIC_AUTH: "1" }, { NODE_ENV: "production", FACTS_REFRESH: "0" }]) assert.equal(F.factsLive(env), false, JSON.stringify(env));
    const now = new Date("2026-12-22T03:00:00Z"), today = "2026-12-22";
    const later = (ms: number) => new Date(now.getTime() + ms);
    const keep = (kept: Array<Promise<unknown>>) => (work: Promise<unknown>) => { kept.push(work); };
    // 운영이 아니면 아무것도 읽지 않는다
    F.resetFresh();
    const off = fakeReader(officialPages(today));
    const none: Array<Promise<unknown>> = [];
    await F.readyHeld(now, keep(none), { live: false, read: off.read, store: null });
    assert.deepEqual([off.asked.length, none.length, F.heldBenefits().size, F.factsVerdict()], [0, 0, 0, null]);
    // 처음 — 다시 읽기를 걸고(응답 뒤에도 돌게 맡긴다), 같은 판정이면 숨긴 줄 없음. 6시간 안에는 다시 읽지 않는다
    F.resetFresh();
    const ok = fakeReader(officialPages(today));
    const kept: Array<Promise<unknown>> = [];
    await F.readyHeld(now, keep(kept), { live: true, read: ok.read, store: null, waitMs: 2000 });
    assert.equal(kept.length, 1, "다시 읽기를 응답 뒤에도 돌게 맡기지 않았다");
    await kept[0];
    assert.ok(ok.asked.length > 0 && F.factsVerdict()?.total, "읽지 않았다");
    assert.deepEqual([F.heldBenefits().size, F.factsVerdict()!.unread, F.factsVerdict()!.until - F.factsVerdict()!.at], [0, 0, F.FRESH.ttlMs]);
    const count = ok.asked.length;
    assert.equal(F.refreshHeld(later(F.FRESH.ttlMs - 1000), { read: ok.read, store: null }), null, "6시간 안인데 다시 읽는다");
    assert.equal(ok.asked.length, count);
    // 6시간 뒤 — 다시 읽는다. 글이 바뀌었으면 그 줄을 숨긴다(줄 · 꼬리표 · 배경 자료가 heldBenefits 로 그 판정을 쓴다)
    const target = rows.find((row) => row.services?.includes("office"))!;
    const changedPages = officialPages(today);
    for (const watch of target.watch ?? []) for (const url of watch.urls) changedPages.set(url, "<p>전부 개정된 글</p>");
    const changed = fakeReader(changedPages);
    await F.refreshHeld(later(F.FRESH.ttlMs + 1000), { read: changed.read, store: null });
    assert.ok(F.heldBenefits().has(target.id), "바뀐 줄을 숨기지 않았다");
    assert.equal(B.benefitLine({ service: "office", place: "서울 마포구", today, held: F.heldBenefits() }), "", "숨긴 줄이 가격 답에 나온다");
    assert.equal(B.regionBenefit(office, card.REGION_SIDOS, today, F.heldBenefits()), undefined, "숨긴 줄이 지역 카드에 실린다");
    // 하나도 못 읽으면 — 숨긴 줄은 그대로, 30분 뒤에 다시 해 본다
    const dead = fakeReader(new Map());
    const at = later(F.FRESH.ttlMs * 2 + 5000);
    const lost = await F.refreshHeld(at, { read: dead.read, store: null });
    assert.ok(lost && lost.unread === lost.total && lost.until - lost.at === F.FRESH.retryMs, "하나도 못 읽었을 때의 판정");
    assert.ok(F.heldBenefits().has(target.id), "하나도 못 읽었는데 숨긴 줄을 다시 보였다");
    assert.equal(F.refreshHeld(new Date(at.getTime() + F.FRESH.retryMs - 1000), { read: dead.read, store: null }), null, "30분 안인데 다시 읽는다");
    assert.ok(F.refreshHeld(new Date(at.getTime() + F.FRESH.retryMs + 1000), { read: dead.read, store: null }), "30분 뒤에도 다시 읽지 않는다");
    // 나눠 쓰는 판정 — 아직 믿을 만하면 바깥을 읽지 않고 그 판정을 쓴다. 낡았으면 다시 읽고 새 판정을 나눈다
    F.resetFresh();
    const box: { value: string | null; puts: number } = { value: JSON.stringify({ at: now.getTime() - 1000, until: now.getTime() + 60_000, held: [target.id], total: 9, unread: 0 }), puts: 0 };
    const store = { get: async () => box.value, put: async (value: string) => { box.value = value; box.puts++; } };
    const shared = fakeReader(officialPages(today));
    const waited: Array<Promise<unknown>> = [];
    await F.readyHeld(now, keep(waited), { live: true, read: shared.read, store });
    assert.deepEqual([shared.asked.length, F.heldBenefits().has(target.id), box.puts], [0, true, 0], "나눠 쓰는 판정이 있는데 바깥을 읽었거나 그 판정을 쓰지 않았다");
    F.resetFresh();
    box.value = JSON.stringify({ at: 1, until: 2, held: [target.id], total: 9, unread: 0 });
    await F.refreshHeld(now, { read: shared.read, store });
    assert.ok(shared.asked.length > 0 && box.puts === 1 && !F.heldBenefits().has(target.id), "낡은 판정인데 다시 읽지 않았거나 새 판정을 나누지 않았다");
    assert.deepEqual(JSON.parse(box.value!).held, [], "나눈 판정이 방금 읽은 것과 다르다");
    // 틀린 모양의 판정 · 고장 난 저장소 — 버리고 다시 읽는다(멈추지 않는다)
    for (const bad of ["{", JSON.stringify({ at: "x", until: 9e15, held: [] }), JSON.stringify({ at: 1, until: 9e15, held: ["<script>"] }), "null"]) {
      F.resetFresh();
      const again = fakeReader(officialPages(today));
      await F.refreshHeld(now, { read: again.read, store: { get: async () => bad, put: async () => { throw new Error("저장 못 함"); } } });
      assert.ok(again.asked.length > 0 && F.factsVerdict()?.unread === 0, `틀린 판정(${bad.slice(0, 20)})을 그대로 썼다`);
    }
    F.resetFresh();
    const broken = fakeReader(officialPages(today));
    await F.refreshHeld(now, { read: broken.read, store: { get: async () => { throw new Error("읽기 못 함"); }, put: async () => undefined } });
    assert.ok(broken.asked.length > 0 && F.factsVerdict()?.unread === 0, "저장소가 고장 나면 다시 읽기도 멈춘다");
    // 도는 중에 또 부르면 같은 일 하나(두 번 읽지 않는다)
    F.resetFresh();
    const twice = fakeReader(officialPages(today));
    const first = F.refreshHeld(now, { read: twice.read, store: null }), second = F.refreshHeld(now, { read: twice.read, store: null });
    assert.equal(first, second, "도는 중인데 새로 읽기 시작했다");
    await first;
    assert.equal(new Set(twice.asked).size, twice.asked.length);
    F.resetFresh();
  });

  await rule("13 이어 붙임 — 대화 길 · 가격 길 · 지역 카드가 같은 '오늘 · 숨긴 줄'을 쓰고, 날마다 도는 확인이 등록돼 있다", () => {
    const route = read("app/api/talk/route.ts"), toolsCode = read("lib/providers/tools.ts");
    assert.match(route, /await readyHeld\(new Date\(\), \(fresh\) => void keepTurnAlive\(fresh\)\)/, "대화 차례 머리에서 다시 읽기를 걸지 않는다");
    assert.match(route, /benefitState\(turn\.message, context\.said, kstDay\(new Date\(\)\), heldBenefits\(\)\)/, "대화 배경 자료가 숨긴 줄을 빼지 않는다");
    assert.ok(route.indexOf("await readyHeld(") < route.indexOf("benefitState(turn.message"), "판정을 받기 전에 배경 자료를 만든다");
    assert.match(route, /const benefitFacts = report \? "" : benefitState\(/, "결과 차례에는 배경 자료를 싣지 않는다");
    assert.match(toolsCode, /benefitFor\(\{ service: row\.id, kinds: input\.kinds \?\? \[\], place: area, today: kstDay\(context\.now\(\)\), held: heldBenefits\(\) \}\)/, "가격 답의 혜택이 오늘 · 숨긴 줄을 쓰지 않는다");
    assert.match(toolsCode, /regionBenefit\(row, REGION_SIDOS, kstDay\(context\.now\(\)\), heldBenefits\(\)\)/, "지역 카드의 혜택이 오늘 · 숨긴 줄을 쓰지 않는다");
    assert.match(toolsCode, /const benefit = card \? benefitFor\(/, "비교 카드를 보인 차례에만 붙인다");
    // 지역 카드를 내는 곳은 한 곳(withRegionCard)이고 서비스 줄을 넘긴다
    assert.equal([...toolsCode.matchAll(/regionCard\(/g)].length, 1, "지역 카드를 만드는 곳이 여럿이다");
    assert.equal([...toolsCode.matchAll(/withRegionCard\(context, (?!row, )/g)].length, 0, "서비스 줄 없이 지역 카드를 낸다");
    // 날마다 도는 확인 — 작업 흐름이 있고, 그 흐름이 이 표의 스크립트를 돌린다
    const flow = read(".github/workflows/facts-watch.yml");
    assert.match(flow, /schedule:\s*\n\s*- cron:/, "날마다 도는 때가 없다");
    assert.match(flow, /node --import tsx scripts\/facts-watch\.mts/, "확인 스크립트를 돌리지 않는다");
    assert.ok(!/contents:\s*write|pull-requests:\s*write|secrets\./.test(flow), "읽기만 하는 흐름이어야 한다(쓰기 권한 · 비밀값 없음)");
    const health = read("app/api/health/facts/route.ts");
    assert.match(health, /if \(!factsLive\(\)\) return/, "상태 확인 길이 미리보기 · 시험에서도 바깥을 읽는다");
  });

  await rule("14 조건을 일부만 말하지 않는다 — 가격 답에 붙는 글은 '빼면 더 약속하게 되는 조건'(core)을 하나도 빼지 않고, 자리가 좁은 글은 다 말하거나 조건부라고만 말한다 · 100%가 아닌 감면에는 최저한세를 말한다", () => {
    const CONDITIONAL = "조건이 맞";
    // 조건을 뒤집는 말 — 조건 낱말이 있어도 그 문장이 조건을 없애면('34세가 넘어도 돼요') 빠진 것과 같다
    const REVERSED = /(넘어도|넘더라도|초과해도|아니어도|아니라도|아니더라도|없어도|없더라도|상관없|관계없|무관)/;
    const sentences = (text: string) => text.split(/(?<=[.!?])\s+/);
    const tells = (text: string, words: readonly string[]) => sentences(text).some((sentence) => words.some((word) => sentence.includes(word)) && !REVERSED.test(sentence));
    assert.equal(tells("대표가 만 34세 이하일 때예요. 다른 말.", ["34세"]), true);
    assert.equal(tells("대표가 34세가 넘어도 돼요. 새로 여는 사업이에요.", ["34세"]), false, "뒤집힌 문장을 조건을 말한 것으로 센다");
    /** 100%가 아닌 비율(0 빼고)이 글에 나오는가 — 값에 걸린 조건(최저한세)은 이런 글에만 붙는다 */
    const partial = (text: string) => percents(text).some((rate) => rate > 0 && rate < 100);
    let seen = 0, floors = 0;
    for (const row of rows) {
      assert.ok(row.core?.length, `${row.id}: core(빼면 더 약속하게 되는 조건)가 표에 없다`);
      for (const item of row.core!) assert.ok(item.why && item.say?.length && [...item.say, ...(item.bg ?? []), ...(item.narrow ?? [])].every((word) => word.trim().length > 1), `${row.id}: core 줄에 까닭(why) · 낱말(say)이 없다`);
      const always = row.core!.filter((item) => !item.when), valued = row.core!.filter((item) => item.when);
      for (const item of valued) {
        assert.equal(item.when, "below100", `${row.id}: 모르는 when '${item.when}'`);
        assert.ok(row.versions?.length, `${row.id}: 값에 걸린 조건은 비율이 있는 줄에만`);
        // 그 문장은 표의 한 칸(below100)에서 나오고, 줄 틀에는 적지 않는다(비율이 100%뿐인 곳에는 붙지 않아야 하므로 코드가 붙인다) · 좁은 글에서 쓸 말(narrow)도 표에 있다
        assert.ok(row.below100 && tells(row.below100, item.say), `${row.id}: 값에 걸린 조건 '${item.why}'을 말하는 문장(below100)이 표에 없다`);
        assert.ok(!item.say.some((word) => row.line.includes(word)), `${row.id}: 값에 걸린 조건을 줄 틀에 적었다 — 100%뿐인 곳에도 붙는다`);
        assert.ok(item.narrow?.length, `${row.id}: 값에 걸린 조건 '${item.why}' — 자리가 좁은 글에서 쓸 말(narrow)이 표에 없다`);
      }
      const named = (text: string) => row.core!.filter((item) => item.say.some((word) => text.includes(word)));
      // 가격 답에 붙는 글 — 줄 틀과, 실제로 만들어진 단락(붙는 서비스 × 판 × 고를 수 있는 모든 지역): 조건을 하나도 빼지 않는다
      for (const item of always) { assert.ok(tells(row.line, item.say), `${row.id} line: 조건 '${item.why}'(${item.say.join(" / ")})가 빠졌거나 뒤집혔다 — 「${row.line.slice(0, 70)}…」`); seen++; }
      for (const service of row.services ?? []) for (const today of liveDays(row)) for (const pick of picks) {
        const made = B.benefitFor({ service, place: pick.said, today });
        if (made?.id !== row.id) continue;
        const where = `${service} · ${pick.said} · ${today}`, text = made.text;
        for (const item of always) { assert.ok(tells(text, item.say), `${row.id} ${where}: 조건 '${item.why}'(${item.say.join(" / ")})가 빠졌거나 뒤집혔다 — 「${text.slice(0, 70)}…」`); seen++; }
        for (const item of valued) {
          if (partial(text)) { assert.ok(tells(text, item.say), `${row.id} ${where}: 100%가 아닌 감면을 말하면서 '${item.why}'(${item.say.join(" / ")})를 뺐다 — 「${text.slice(0, 90)}…」`); floors++; }
          else assert.ok(!item.say.some((word) => text.includes(word)), `${row.id} ${where}: 100%뿐인 글에 '${item.say[0]}' 문장이 붙었다`);
          seen++;
        }
      }
      // AI 에게 주는 배경 자료 — 그 줄을 자세히 싣는 덩어리 안에(다른 줄 · 지침의 낱말로 통과하지 않는다) 조건이 하나도 빠지지 않는다(AI 는 받은 조건만 전할 수 있다). 낱말이 손님 글과 다르면 표의 bg 구절로 견준다
      for (const today of liveDays(row)) for (const place of ["", " 서울 마포구", " 경기 김포시", " 부산 해운대구"]) {
        const state = B.benefitState(`${row.match[0]!.join(" ")}${place}`, [], today);
        const block = state.split("\n").find((line) => line.startsWith(`- 혜택: ${row.name} /`));
        assert.ok(block, `${row.id} ${today}: 물은 말과 맞는데 배경 자료에 자세히 실리지 않는다`);
        for (const item of row.core!) {
          assert.ok([...item.say, ...(item.bg ?? [])].some((word) => block!.includes(word)), `${row.id} 배경 자료(${today}${place}): 조건 '${item.why}'가 그 줄의 덩어리에 없다`);
          seen++;
        }
      }
      // 넓게 물었을 때의 한 줄(자세히 싣지 않는 줄) — 비율을 늘어놓는 글이면 값에 걸린 조건도 함께 간다
      for (const topic of row.topics ?? []) for (const today of liveDays(row)) {
        const words = B.BENEFIT_TOPICS[topic]?.match[0];
        if (!words || !valued.length) continue;
        const short = B.benefitState(words.join(" "), [], today).split("\n").find((line) => line.startsWith(`- 혜택(한 줄): ${row.name} —`));
        if (!short || !partial(short)) continue;
        for (const item of valued) { assert.ok([...item.say, ...(item.bg ?? [])].some((word) => short.includes(word)), `${row.id} 한 줄(${today}): 100%가 아닌 비율을 말하면서 '${item.why}'를 뺐다`); floors++; }
      }
      // 자리가 좁은 글(지역 카드 한 줄 · 시트 설명) — 조건을 다 말하거나, 하나도 말하지 않고 조건부라고만 말한다(일부만 말하면 그것이 전부로 읽힌다).
      //   값에 걸린 조건이 있는 줄은 깎이는 몫을 단정하지 않는 말(narrow)로 쓴다 — '50% 줄어요'가 아니라 '50%까지 줄일 수 있어요' · '감면율'
      for (const [where, text] of row.sheet ? ([["sheet.summary", row.sheet.summary], ["sheet.legend", row.sheet.legend], ...(row.sheet.legendNext ? ([["sheet.legendNext", row.sheet.legendNext]] as const) : [])] as const) : []) {
        const said = named(text);
        assert.ok(said.length === row.core!.length || (said.length === 0 && text.includes(CONDITIONAL)), `${row.id} ${where}: 조건을 일부만 말하거나(${said.map((item) => item.say[0]).join(" · ") || "없음"}) 조건부라는 말이 없다 — ${text}`);
        for (const item of valued) assert.ok(item.say.some((word) => text.includes(word)) || item.narrow!.some((word) => text.includes(word)), `${row.id} ${where}: 깎이는 몫을 단정한다('${item.why}') — ${item.narrow!.join(" · ")} 같은 말로 — ${text}`);
        seen++;
      }
    }
    assert.ok(seen > rows.length, "한 글도 보지 못했다");
    assert.ok(floors > 0, "값에 걸린 조건(최저한세)을 한 번도 보지 못했다(규칙이 헛돈다)");
    // 지역 카드에 실리는 설명 · 한 줄은 표의 그 글에서 나온다(화면이 줄이거나 바꾸지 않는다)
    for (const version of zoned[0]!.versions!) {
      const made = B.regionBenefit(office, card.REGION_SIDOS, version.from), from = zoned.find((row) => row.id === made?.id), source = from?.sheet;
      assert.ok(made && from && source, "지역 카드에 혜택이 실리지 않는다");
      assert.equal(made!.legend, sheetOn(from!, version.from).legend, "지역 카드의 설명이 표의 글과 다르다");
      const [head, tail] = source!.summary.split("{groups}");
      assert.ok(made!.summary.includes(CONDITIONAL) && made!.summary.startsWith(head!) && made!.summary.endsWith(tail!), `지역 카드 한 줄이 표의 글에서 나오지 않았다 — ${made!.summary}`);
    }
  });

  await rule("15 값은 공식 구절에 묶인다 — 판마다 모든 비율 값(0 빼고)이 그 판에서 지켜보는 구절의 '100분의 N'으로 있다", () => {
    let seen = 0;
    for (const row of zoned) for (const version of row.versions!) {
      const named = new Set((version.watch ?? []).flatMap((watch) => watch.must).flatMap((phrase) => [...phrase.matchAll(/100분의 (\d+)/g)].map((hit) => Number(hit[1]))));
      for (const base of BASES) for (const key of ["main", "rest"] as const) for (const rate of version.values[base][key]) {
        if (!rate) continue;
        assert.ok(named.has(rate), `${row.id} ${version.id} ${base}.${key}: ${rate}% 가 그 판에서 지켜보는 구절에 없다(값을 고쳤으면 그 숫자가 든 조문 구절을 must 에 적는다)`);
        seen++;
      }
    }
    assert.ok(seen > zoned.length, "한 값도 보지 못했다");
  });

  await rule("16 구역 표는 지켜보는 구절에 묶인다 — 경기는 구절에 이름이 나온 시 = 표의 시, 인천은 모든 구 · 군이 구역 하나로 적혀 있다, 인구감소지역 이름도 구절에 있다", () => {
    // 구절을 낱말로 — '남양주시' 안의 '양주시'처럼 다른 이름에 든 글자를 이름으로 세지 않는다
    const words = new Set(zones.watch.flatMap((watch) => watch.must).flatMap((phrase) => phrase.split(/[^가-힣]+/)).filter(Boolean));
    const decline = new Set(Object.values(zones.decline).flat());
    const named = tree.tree["경기"]!.filter((unit) => words.has(unit) && !decline.has(unit)).sort();
    const listed = [...(zones.crowded["경기"] as string[]), ...Object.keys(zones.mixed["경기"] ?? {})].sort();
    assert.deepEqual(listed, named, "경기: 구절에 이름이 나온 시와 표(과밀억제권역 · 동마다 갈리는 곳)가 다르다");
    // 인천은 조문이 '뺀 곳'으로 적는다 — 표에서 빠진 구 · 군은 말없이 75% 구역이 되므로, 모든 구 · 군이 어느 한 칸에 적혀 있어야 한다
    const placed = [...(zones.crowded["인천"] as string[]), ...Object.keys(zones.mixed["인천"] ?? {}), ...(zones.decline["인천"] ?? [])].sort();
    assert.deepEqual(placed, [...tree.tree["인천"]!].sort(), "인천: 구역이 적히지 않은 구 · 군이 있다");
    assert.equal(zones.crowded["서울"], "*", "서울은 전체가 과밀억제권역이다");
    for (const unit of decline) assert.ok(words.has(unit), `${unit}: 인구감소지역 구절에 없다`);
    // 동마다 갈리는 곳 — 조문이 적은 동 이름(units.law)과 지구 이름(area)이 모두 구절에 있다(인천의 구 이름은 조문이 '뺀 곳'으로 적어 구절에 없다 — 위에서 모든 구 · 군이 적혀 있는지를 본다).
    //   손님 글(part)은 지금의 이름으로 쓴다 — 그 글의 낱말이 모두 이 이름들(과, 조문 이름에서 지금 이름으로 옮긴 칸)에서 오는지는 규칙 22 가 본다
    const official = zones.watch.flatMap((watch) => watch.must).join(" ");
    for (const [sido, units] of Object.entries(zones.mixed)) for (const [unit, split] of Object.entries(units)) {
      const names = [...(split.units?.law ?? []), ...(split.area ?? []).flatMap((area) => area.split(/[^가-힣]+/).filter((word) => word.length > 1))];
      assert.ok(names.length, `${sido} ${unit}: 갈리는 곳의 이름(조문 이름 units.law · 지구 이름 area)이 없다`);
      for (const name of names) assert.ok(official.includes(name), `${sido} ${unit}의 '${name}': 지켜보는 구절에 없다`);
    }
  });

  await rule("17 날마다 확인의 빨강 — 사람이 표를 고쳐야 끝나는 일(바뀜 · 못 읽음 · 기다리던 글이 나옴 · 바탕 글의 판이 바뀜)은 모두 빨강이고, 같음 · 알림만 초록", () => {
    const v = (state: "ok" | "changed" | "notice" | "unread", arrived: string[] = [], missing: string[] = [], amended: string[] = []) => ({ state, arrived, missing, amended });
    const table: Array<[{ waiting?: boolean; recheck?: boolean }, ReturnType<typeof v>, string]> = [
      [{}, v("ok"), "same"], [{}, v("changed", [], ["x"]), "changed"], [{}, v("unread"), "unread"], [{}, v("notice", ["y"]), "notice"],
      [{ waiting: true }, v("ok"), "same"], [{ waiting: true }, v("notice", ["y"]), "arrived"], [{ waiting: true }, v("changed", [], ["x"]), "arrived"], [{ waiting: true }, v("changed", ["y"], ["x"]), "arrived"], [{ waiting: true }, v("unread"), "unread"],
      [{ recheck: true }, v("ok"), "same"], [{ recheck: true }, v("changed", [], ["x"]), "stale"], [{ recheck: true }, v("unread"), "unread"],
    ];
    for (const [item, result, want] of table) assert.equal(W.dailyKind(item, result), want, `${JSON.stringify(item)} · ${result.state}`);
    // 조문이 개정됨(표가 아는 것보다 늦은 개정 표시 — 규칙 24) — 구절이 그대로여도 '다시 읽기'(빨강 · 숨기지 않는다). 구절이 없어진 것 · 기다리던 글이 나온 것 · 못 읽은 것이 먼저다
    const amendedTable: Array<[{ waiting?: boolean; recheck?: boolean }, ReturnType<typeof v>, string]> = [
      [{}, v("ok", [], [], ["2027-03-14"]), "stale"], [{}, v("notice", ["y"], [], ["2027-03-14"]), "stale"], [{}, v("changed", [], ["x"], ["2027-03-14"]), "changed"], [{}, v("unread", [], [], ["2027-03-14"]), "unread"],
      [{ waiting: true }, v("ok", [], [], ["2027-03-14"]), "stale"], [{ waiting: true }, v("notice", ["y"], [], ["2027-03-14"]), "arrived"], [{ recheck: true }, v("ok", [], [], ["2027-03-14"]), "stale"],
    ];
    for (const [item, result, want] of amendedTable) assert.equal(W.dailyKind(item, result), want, `개정 표시 · ${JSON.stringify(item)} · ${result.state}`);
    for (const item of [{}, { waiting: true }, { recheck: true }]) assert.equal(W.dailyKind(item, v("ok"), [], ["2027-03-14"]), "stale", `앞으로 시행될 판의 새 개정 표시 · ${JSON.stringify(item)}`);
    // 앞으로 시행될 판에 먼저 나온 기다리던 구절 — 기다리는 글만 '나옴'(다른 줄은 기다리는 구절이 없다)
    assert.equal(W.dailyKind({ waiting: true }, v("ok"), ["y"]), "arrived", "먼저 공포된 글을 '나옴'으로 보지 않는다");
    assert.equal(W.dailyKind({ waiting: true }, v("unread"), ["y"]), "unread");
    assert.equal(W.dailyKind({}, v("ok"), ["y"]), "same");
    assert.equal(W.dailyKind({ recheck: true }, v("ok"), ["y"]), "same");
    // 앞으로 시행될 판(공포된 마지막 판)을 읽으려 했는데 못 읽음 — 공포됐지만 시행 전인 개정 · 먼저 나온 글을 그날 확인하지 못한 것이다. 확인이 안 된 줄을 초록(같음 · 알림)으로 두지 않는다
    //   (2026-12-22 4차 대조: 지금 글은 읽히고 앞날 판만 못 읽으면 조용히 '같음'이 됐다). 더 급한 판정(구절이 없어짐 · 나옴 · 개정 표시)은 그대로 먼저다
    for (const item of [{}, { waiting: true }, { recheck: true }]) {
      assert.equal(W.dailyKind(item, v("ok"), [], [], true), "unread", `앞날 판을 못 읽음 · ${JSON.stringify(item)}`);
      assert.equal(W.dailyKind(item, v("ok"), [], [], false), "same", `앞날 판을 읽음 · ${JSON.stringify(item)}`);
    }
    assert.equal(W.dailyKind({}, v("notice", ["y"]), [], [], true), "unread", "알림뿐인 줄도 앞날 판을 못 읽었으면 못 읽음");
    assert.equal(W.dailyKind({}, v("changed", [], ["x"]), [], [], true), "changed");
    assert.equal(W.dailyKind({ waiting: true }, v("notice", ["y"]), [], [], true), "arrived");
    assert.equal(W.dailyKind({ recheck: true }, v("changed", [], ["x"]), [], [], true), "stale");
    assert.equal(W.dailyKind({}, v("ok", [], [], ["2027-03-14"]), [], [], true), "stale");
    for (const kind of ["changed", "unread", "arrived", "stale"] as const) assert.equal(W.dailyFails(kind), true, `${kind}: 빨강이 아니다`);
    for (const kind of ["same", "notice"] as const) assert.equal(W.dailyFails(kind), false, `${kind}: 빨강이다`);
    for (const kind of ["same", "unread", "arrived", "stale", "notice"] as const) assert.equal(W.dailyHides(kind), false, `${kind}: 줄을 숨긴다`);
    assert.equal(W.dailyHides("changed"), true, "구절이 없어진 줄을 숨기지 않는다");
    // 날마다 확인 스크립트와 운영 서버가 이 판정을 쓴다(따로 정하지 않는다)
    const script = read("scripts/facts-watch.mts"), fresh = read("lib/facts/fresh.ts");
    assert.match(script, /const kind = dailyKind\(item, verdict, early, amendedAhead, aheadUnread\);/, "날마다 확인이 판정 한 곳을 쓰지 않는다(앞으로 시행될 판의 개정 표시 · 그 판을 못 읽었는지까지 넘긴다)");
    // 못 읽은 줄은 세 번까지 다시 읽는다 — 지금 글을 못 읽은 줄도, 앞날 판만 못 읽은 줄도
    assert.match(script, /checked\.some\(\(entry\) => \(entry\.verdict\.state === "unread" \|\| entry\.aheadUnread\) && !entry\.blocked\.length\)/, "앞날 판만 못 읽은 줄을 다시 읽지 않는다");
    assert.match(script, /process\.exit\(\(Object\.keys\(counts\) as DailyKind\[\]\)\.some\(\(kind\) => counts\[kind\] > 0 && dailyFails\(kind\)\) \? 1 : 0\);/, "끝값을 판정 한 곳에서 정하지 않는다");
    assert.ok(!/verdict\.state ===/.test(script.slice(script.indexOf("const lines"))), "스크립트가 줄 판정을 따로 정한다");
    assert.match(fresh, /if \(dailyHides\(kind\)\) held\.add\(item\.id\);/, "운영 서버가 숨길 줄을 따로 정한다");
    // 기다리는 글이 있는 줄은 손님에게 '아직 정해지지 않았다'고 말하는 판이 있다(짝이 맞아야 한다)
    for (const row of rows) if (row.waiting?.length) assert.ok(row.versions?.some((version) => version.pendingShort), `${row.id}: 기다리는 글은 있는데 '아직 정해지지 않음'을 말하는 판이 없다`);
  });

  await rule("18 다음 판 예고는 같은 비율 글을 되풀이하지 않는다 — 글로는 같은 범위인 곳은 '달라질 수 있다'고만 말한다", () => {
    let told = 0;
    for (const row of zoned) for (const [at, version] of row.versions!.entries()) {
      const next = row.versions![at + 1];
      if (!next) continue;
      const head = `${B.koreanDate(next.from)}부터`;
      for (const service of row.services ?? []) for (const pick of picks) {
        // 값 예고만 본다 — 값이 그대로인 곳의 '확정 전' 한 문장(nextAlone)은 예고가 아니다(규칙 21이 본다)
        const text = sansAlone(row, next, B.benefitLine({ service, place: pick.said, today: version.from }));
        const after = text.indexOf(head);
        if (after < 0) continue;
        told++;
        const first = firstSentence(text), tail = firstSentence(text.slice(after));
        const before = percents(first), later = percents(tail);
        if (later.length) assert.notDeepEqual(later, before, `${pick.said}: 예고가 지금과 같은 비율(${before.join(" · ")}%)을 되풀이한다 — ${tail}`);
        else assert.ok(next.pendingShort && tail.includes(next.pendingShort), `${pick.said}: 비율 없는 예고에 까닭이 없다 — ${tail}`);
      }
    }
    assert.ok(told > 0, "예고가 붙은 곳을 하나도 보지 못했다");
  });

  await rule("19 판 번호로 고정된 주소는 혼자 두지 않는다 — '지금 시행 중인 판'을 알려 주는 주소를 함께 지켜보고, 구역 표는 바탕 시행령의 판을 지켜본다", () => {
    const PINNED = /[?&](?:admRulSeq|lsiSeq|bylSeq)=\d+/; // 법령정보센터의 판 번호 — 새 판이 나와도 이 주소의 글은 그대로다
    const CURRENT = /^https:\/\/www\.law\.go\.kr\/(?:행정규칙|법령|자치법규)\//; // 이름으로 여는 주소 — 늘 지금 시행 중인 판
    const HEAD = /\[시행 \d{4}\. \d{1,2}\. \d{1,2}\.\]/;
    let pinned = 0;
    for (const row of rows) {
      const watches = [...(row.watch ?? []), ...(row.versions ?? []).flatMap((version) => version.watch ?? [])];
      for (const watch of watches) for (const url of watch.urls) {
        if (!PINNED.test(url)) continue;
        pinned++;
        assert.ok(watches.some((other) => other.urls.some((link) => CURRENT.test(link)) && other.must.some((phrase) => HEAD.test(phrase))), `${row.id}: 판 번호로 고정된 주소(…${url.slice(-28)})만 지켜본다 — 새 판이 나와도 모른다`);
      }
    }
    assert.ok(pinned > 0, "고정된 주소를 하나도 보지 못했다(규칙이 헛돈다)");
    // 판을 앞날로 맞춘 미리보기 주소(efYd)는 판 번호가 아니다 — 그 판이 시행되면 현행 주소를 읽는다
    assert.ok(!PINNED.test("https://www.law.go.kr/LSW/lsLinkProc.do?lsClsCd=L&lsNm=x&joNo=000600&mode=11&efYd=20270101"));
    // 날짜로 고정한 주소(efYd)는 지금 주소(urls)에 섞지 않는다 — 구절은 어느 한 글에만 있어도 통과하므로, 고정한 글에 구절이 남아 있으면 지금 글이 바뀌어도 '바뀜'이 영영 뜨지 않는다.
    //   시행 전인 글 = previewUrls + from(시행일) 짝 · 지난 판의 글 = 그 판의 날짜(from~through) 안으로 고정한 주소만(그 판의 글이라 더는 달라지지 않는다)
    const DATED = /[?&]efYd=(\d{4})(\d{2})(\d{2})(?:&|$)/;
    const dateOf = (url: string) => { const hit = DATED.exec(url); return hit ? `${hit[1]}-${hit[2]}-${hit[3]}` : ""; };
    let dated = 0;
    for (const row of rows) {
      for (const watch of [...(row.watch ?? []), ...(row.waiting ?? [])]) {
        for (const url of watch.urls) assert.equal(dateOf(url), "", `${row.id}: 날짜로 고정한 주소가 지금 주소(urls)에 있다 — previewUrls + from 으로(…${url.slice(-36)})`);
        if (!watch.previewUrls?.length) { assert.ok(!watch.from, `${row.id}: 시행일(from)만 있고 미리보기 주소가 없다`); continue; }
        dated++;
        assert.ok(watch.from && /^\d{4}-\d{2}-\d{2}$/.test(watch.from), `${row.id}: 미리보기 주소에 시행일(from)이 없다`);
        assert.ok(watch.urls.length > 0, `${row.id}: 시행일부터 읽을 지금 주소가 없다`);
        for (const url of watch.previewUrls) assert.equal(dateOf(url), watch.from, `${row.id}: 미리보기 주소의 날짜가 시행일과 다르다`);
        // 읽는 주소 — 시행 전에는 미리보기만, 시행일부터는 지금 주소만(둘을 함께 읽지 않는다)
        const item = B.watchItems(day(watch.from!, -1)).find((entry) => entry.watch === watch);
        assert.ok(item, `${row.id}: 다시 읽는 줄에 없다`);
        assert.deepEqual(W.urlsFor(item!.watch, day(watch.from!, -1), item!.from), watch.previewUrls, `${row.id}: 시행 전날 미리보기 주소만 읽지 않는다`);
        assert.deepEqual(W.urlsFor(item!.watch, watch.from!, item!.from), watch.urls, `${row.id}: 시행일에 지금 주소만 읽지 않는다`);
      }
      for (const version of row.versions ?? []) for (const watch of version.watch ?? []) {
        assert.ok(!watch.from, `${row.id} ${version.id}: 판에 달린 다시 읽기의 시행일은 판의 from 이다(따로 적지 않는다)`);
        const pins = watch.urls.map(dateOf).filter(Boolean);
        assert.ok(pins.length === 0 || pins.length === watch.urls.length, `${row.id} ${version.id}: 고정한 주소와 지금 주소를 한 묶음에 섞었다`);
        for (const pin of pins) { dated++; assert.ok(version.from <= pin && pin <= version.through, `${row.id} ${version.id}: 판의 날짜 밖으로 고정한 주소(${pin})`); }
        for (const url of watch.previewUrls ?? []) { dated++; assert.equal(dateOf(url), version.from, `${row.id} ${version.id}: 미리보기 주소의 날짜가 판의 시행일과 다르다`); }
      }
    }
    assert.ok(dated > 1, "날짜가 붙은 주소를 보지 못했다(규칙이 헛돈다)");
    // 구역 표 — 본문(별표)은 주소 하나로 글이 읽히지 않아 그대로 옮긴 글을 지켜본다. 그래서 바탕 시행령의 판을 함께 본다
    assert.ok(zones.recheck?.length, "구역 표가 바탕 시행령의 판을 지켜보지 않는다");
    for (const watch of zones.recheck!) {
      assert.ok(watch.urls.length > 0 && watch.urls.every((url) => host(url) === "www.law.go.kr"), "바탕 글의 판은 법령정보센터에서 읽는다");
      assert.ok(watch.must.some((phrase) => HEAD.test(phrase)), "바탕 글의 판(시행 날짜 머리)이 구절에 없다");
    }
    assert.ok(zones.sources.some((source) => /lsBylInfoPLinkR\.do/.test(source.url)), "구역 표의 출처에 별표 본문이 없다");
  });

  await rule("20 기다리는 글이 먼저 공포되면 그날 안다 — 시행 전이라 지금 글에는 없어도, 앞으로 시행될 판에 기다리던 구절이 나오면 날마다 확인이 빨강(줄은 숨기지 않는다)", async () => {
    const today = "2026-12-22", ahead = "20281222";
    const waiting = B.watchItems(today).filter((entry) => entry.waiting);
    assert.ok(waiting.length > 0, "기다리는 글이 하나도 없다");
    /** 앞날 판의 글 = 지금 글 그대로(바뀐 것 없음) */
    const withFuture = () => {
      const pages = officialPages(today) as Map<string, string | null>;
      for (const [url, text] of [...pages]) { const future = W.aheadUrl(url, ahead); if (future) pages.set(future, text); }
      return pages;
    };
    for (const entry of await F.checkFacts(today, fakeReader(withFuture()).read, { ahead })) {
      assert.deepEqual(entry.early, [], `${entry.item.label}: 앞날 판이 그대로인데 먼저 나온 구절이 있다`);
      assert.deepEqual(entry.ahead, [], `${entry.item.label}: 앞날 판이 그대로인데 없어지는 구절이 있다`);
    }
    for (const item of waiting) {
      assert.ok(item.watch.absent?.length, `${item.label}: 기다리는 구절이 없다`);
      const later = W.urlsFor(item.watch, today, item.from).map((url) => W.aheadUrl(url, ahead));
      assert.ok(later.every(Boolean), `${item.label}: 앞날 판을 읽을 수 없는 주소다(법령정보센터 조문 주소가 아니다)`);
      // 지금 글 = 표 그대로 · 앞날 판 = 거기에 기다리던 구절이 더해짐(공포는 됐고 아직 시행 전)
      const pages = withFuture();
      for (const url of later) pages.set(url!, `${pages.get(url!) ?? ""}<p>${item.watch.absent!.join(" ")}</p>`);
      const checked = await F.checkFacts(today, fakeReader(pages).read, { ahead });
      const hit = checked.find((entry) => sameItem(entry.item, item))!;
      assert.equal(hit.verdict.state, "ok", `${item.label}: 지금 글에는 아직 없다`);
      assert.deepEqual(hit.early, item.watch.absent, `${item.label}: 앞날 판에 기다리던 구절이 나왔는데 모른다`);
      const kind = W.dailyKind(hit.item, hit.verdict, hit.early);
      assert.equal(kind, "arrived", `${item.label}: 먼저 공포된 글이 '나옴'이 아니다`);
      assert.equal(W.dailyFails(kind), true, "먼저 공포된 글이 빨강이 아니다");
      assert.equal(F.heldFrom(checked).size, 0, `${item.label}: 먼저 공포됐다고 줄을 숨겼다`);
      for (const other of checked) if (!other.item.waiting) assert.deepEqual(other.early, [], `${other.item.label}: 기다리는 글이 아닌데 먼저 나온 구절이 있다`);
    }
    // 운영 서버(앞날 판을 읽지 않는다)는 그대로 — 먼저 나온 구절을 세지 않는다
    for (const entry of await F.checkFacts(today, fakeReader(officialPages(today)).read)) assert.deepEqual(entry.early, []);
  });

  await rule("21 아직 정해지지 않은 판 — 그 판이 시행되는 동안에는 값이 한 가지인 곳에서도 손님 글이 '확정 전'이라고 말하고, 배경 자료에도 무엇이 정해지지 않았는지가 있다", () => {
    let seen = 0, ahead = 0, still = 0;
    for (const row of zoned) for (const [at, version] of row.versions!.entries()) {
      const prior = row.versions![at - 1];
      if (!version.pendingShort) { assert.ok(!version.lineNote && !version.pending, `${row.id} ${version.id}: 다 정해진 판인데 '확정 전' 말이 있다`); continue; }
      // 앞 판이 있으면 — 그 판의 날에 이 판을 예고할 때 붙일 틀(nextNote · {note})이 표에 있다. 틀은 '그때의' 같은 말로 다음 판의 것임을 밝힌다
      if (prior) assert.ok(row.nextNote?.includes("{note}") && row.nextNote.replace("{note}", "").trim().length > 1, `${row.id}: 아직 정해지지 않은 다음 판을 예고할 때 붙일 틀(nextNote)이 없다`);
      // 값이 그대로라 예고가 없는 곳에서는 날짜를 스스로 말하는 틀(nextAlone · {from} · {note})로 붙는다 — 날짜는 표의 판에서만 온다(틀에 해를 적지 않는다)
      if (prior) assert.ok(row.nextAlone?.includes("{from}") && row.nextAlone.includes("{note}") && row.nextAlone.indexOf("{from}") < row.nextAlone.indexOf("{note}") && !/\d{4}년/.test(row.nextAlone), `${row.id}: 값이 그대로인 곳에서 다음 판의 '확정 전' 말을 날짜와 함께 말할 틀(nextAlone)이 없다`);
      assert.ok(version.lineNote && version.pending, `${row.id} ${version.id}: 아직 정해지지 않은 판인데 손님 글에 붙일 말(lineNote) · 배경 자료의 말(pending)이 없다`);
      assert.ok(!version.lineNote!.includes(version.pendingShort) && !row.line.includes(version.lineNote!), `${row.id} ${version.id}: lineNote 는 줄 틀 · 짧은 말과 다른 문장이어야 한다`);
      for (const service of row.services ?? []) for (const pick of picks) {
        const on = B.benefitFor({ service, place: pick.said, today: version.from }), before = B.benefitFor({ service, place: pick.said, today: day(version.from, -1) });
        if (on?.id === row.id) { assert.ok(on.text.includes(version.lineNote!), `${row.id} ${pick.said} ${version.from}: 아직 정해지지 않은 판인데 '확정 전' 말이 없다 — 「${on.text.slice(0, 80)}…」`); seen++; }
        // 앞 판의 날 — 다음 판의 '확정 전' 말은 모든 곳의 글에 한 번 붙고, 늘 그 판의 날짜 말('2027년 1월 1일부터 …') 뒤에 온다(지금 판의 창업에 붙는 말로 읽히지 않게).
        //   값이 달라지는 곳 = 예고 문장 뒤에 '그때의 …'(nextNote) · 값이 그대로인 곳 = 날짜를 스스로 말하는 한 문장(nextAlone)
        //   (2026-12-22 3차 대조: '2027년 1월 1일부터 창업하면 …' 예고에 그 판의 청년 기준이 아직 정해지지 않았다는 말이 없었다
        //    · 4차 대조: 서울처럼 값이 그대로인 곳은 예고가 없어 그 말도 없었다 — 1월에 창업할 손님에게 아직 정해지지 않은 청년 기준을 정해진 것처럼 말했다)
        if (before?.id === row.id && prior && prior.lineNote !== version.lineNote) {
          const head = `${B.koreanDate(version.from)}부터`;
          const noted: string = row.nextNote!.replace("{note}", version.lineNote!), alone = aloneOf(row, version);
          const place = placeOf(pick.said)!, moved = movesAt(prior, version, place, B.zoneOf(place)!);
          // 앞 판의 첫날과 마지막 날 모두 — 다음 판이 표에 있는 동안은 늘
          for (const text of [before.text, B.benefitFor({ service, place: pick.said, today: prior.from })!.text]) {
            assert.equal(text.split(version.lineNote!).length, 2, `${row.id} ${pick.said}: 앞 판의 날 — 다음 판의 '확정 전' 말이 한 번 있어야 한다(값 달라짐 ${moved}) — 「…${text.slice(-170)}」`);
            assert.ok(text.indexOf(head) >= 0 && text.indexOf(head) < text.indexOf(version.lineNote!), `${row.id} ${pick.said}: 다음 판의 '확정 전' 말이 그 판의 날짜 말 뒤에 있지 않다 — 「…${text.slice(-170)}」`);
            if (moved) assert.ok(text.indexOf(noted) > text.indexOf(head) && !text.includes(alone), `${row.id} ${pick.said}: 값이 달라지는 곳 — 예고 뒤에 '${noted.slice(0, 12)}…'로 붙는다 — 「…${text.slice(-170)}」`);
            else assert.ok(alone && text.includes(alone) && text.split(head).length === 2 && !text.includes(noted), `${row.id} ${pick.said}: 값이 그대로인 곳 — 날짜를 스스로 말하는 한 문장으로 붙고, 그 날짜 말은 그 문장에만 있다 — 「…${text.slice(-170)}」`);
          }
          // 혼자 말하는 문장은 값을 말하지 않는다(값 예고가 아니다)
          if (moved) ahead++; else { assert.deepEqual(percents(alone), [], `${row.id}: 혼자 말하는 '확정 전' 문장에 비율이 있다`); still++; }
        }
      }
      // 배경 자료 — 그 줄의 덩어리에 긴 말(pending)이 그대로 있다
      const block = B.benefitState(row.match[0]!.join(" "), [], version.from).split("\n").find((line) => line.startsWith(`- 혜택: ${row.name} /`));
      assert.ok(block?.includes(version.pending!), `${row.id} ${version.id}: 배경 자료에 무엇이 정해지지 않았는지가 없다`);
    }
    assert.ok(seen > 0, "아직 정해지지 않은 판의 글을 한 번도 보지 못했다(규칙이 헛돈다)");
    assert.ok(ahead > 0, "다음 판을 예고하는 글의 '확정 전' 말을 한 번도 보지 못했다(규칙이 헛돈다)");
    assert.ok(still > 0, "값이 그대로인 곳의 '확정 전' 말을 한 번도 보지 못했다(규칙이 헛돈다)");
  });

  await rule("22 동 이름으로 갈리는 곳은 지금의 이름으로 가른다 — 조문이 적은 이름이 지금 없으면 어디로 갔는지가 표에 있고, 이름만으로 갈리는 시 · 구는 지금의 모든 동 · 읍 · 면이 안 · 걸침 · 밖 가운데 하나다", () => {
    // 2026-12-22 3차 대조: 수도권정비계획법 시행령 별표 1(2017-06-20 글 그대로)은 남양주 '가운동'을 적는데, 2017-12-18 다산동이 생겨(남양주시 조례 제1487호 — 가운동 전부 + 도농동 · 지금동 등의 일부 + 진건읍 배양리의 일부)
    //   다산동 손님이 '… 안은 50%, 그 밖은 75%'를 75%로 읽었다. 조문의 옛 이름을 그대로 베끼면 새 이름의 손님이 '그 밖'이 된다
    const emd = JSON.parse(read("lib/korea-emd.json")) as Record<string, string>;
    const nowOf = (sido: string, unit: string) => Object.entries(emd).filter(([, places]) => places.split(";").includes(`${sido}|${unit}`)).map(([name]) => name).sort();
    const official = zones.watch.flatMap((watch) => watch.must).join(" ");
    const wordsOf = (text: string) => text.split(/[^가-힣]+/).filter((word) => word.length > 1);
    /** 한 줄의 어긋남 — 없으면 빈 목록 */
    const problems = (sido: string, unit: string, split: MixedSplit): string[] => {
      const found: string[] = [], now = nowOf(sido, unit), areas = split.area ?? [], u = split.units;
      if (!now.length) return ["동 이름 표(lib/korea-emd.json)에 이 시 · 구의 이름이 없다"];
      const said = wordsOf(split.part);
      if (!u) {
        // 지구로만 가르는 곳 — 손님 글에 지금의 동 이름이 나오면 이름으로 가르는 곳이다(가른 칸이 있어야 한다). 글의 낱말은 모두 지구 이름에서 온다
        const named = said.filter((word) => now.includes(word));
        if (named.length) found.push(`손님 글이 동 이름(${named.join(" · ")})으로 가르는데 가른 칸(units)이 없다 — 지금 이름 가운데 글에 없는 것: ${now.filter((name) => !said.includes(name)).join(" · ")}`);
        if (!areas.length) found.push("무엇으로 가르는지(지구 이름 area · 동 이름 units)가 표에 없다");
        const known = new Set(areas.flatMap(wordsOf));
        for (const word of said) if (!known.has(word)) found.push(`손님 글의 '${word}'가 지구 이름(area)에 없다`);
        return found;
      }
      const splits = Object.entries(u.split ?? {}), splitNames = splits.map(([name]) => name), out = u.out ?? [], gone = u.gone ?? {};
      const placed = [...u.in, ...splitNames, ...out];
      for (const name of placed) if (!now.includes(name)) found.push(`'${name}'은 지금 없는 이름이다 — 없어진 이름은 gone 에 적고 지금 이름으로 가른다`);
      if (new Set(placed).size !== placed.length) found.push("한 이름이 두 칸(안 · 걸침 · 밖)에 있다");
      if (!u.law.length) found.push("조문이 적은 이름(law)이 없다");
      for (const name of u.law) {
        if (!official.includes(name)) found.push(`조문 이름 '${name}'이 지켜보는 구절에 없다`);
        if (now.includes(name)) { if (!u.in.includes(name)) found.push(`조문이 적은 '${name}'이 안쪽(in)에 없다`); }
        else if (!gone[name]?.length || !gone[name]!.every((next) => u.in.includes(next) || splitNames.includes(next))) found.push(`조문이 적은 '${name}'은 지금 없는 이름인데, 어디로 갔는지(gone → 안 · 걸침의 지금 이름)가 표에 없다`);
      }
      for (const name of Object.keys(gone)) if (!u.law.includes(name) || now.includes(name)) found.push(`gone 의 '${name}'은 조문이 적었고 지금은 없는 이름이어야 한다`);
      for (const name of u.in) if (!u.law.includes(name)) found.push(`안쪽(in)의 '${name}'은 조문이 적은 이름이 아니다 — 조문에 없는 지금 이름은 걸침(split)에 덧말과 함께 적는다`);
      for (const [name, note] of splits) if (note.trim().length < 4) found.push(`걸친 곳 '${name}'의 덧말이 없다`);
      if ((splits.length || Object.keys(gone).length) && (u.why ?? "").trim().length < 20) found.push("이름이 바뀌거나 걸친 곳이 있는데 그 까닭 · 근거(why)가 없다");
      // 이름만으로 가르는 시 · 구(지구 없음) — 지금의 모든 이름이 안 · 걸침 · 밖 가운데 하나다(새로 생긴 동이 말없이 '그 밖'이 되지 않는다)
      if (!areas.length) { const missing = now.filter((name) => !placed.includes(name)); if (missing.length) found.push(`지금의 동 · 읍 · 면 가운데 어느 쪽인지 적히지 않은 이름: ${missing.join(" · ")}`); }
      else if (out.length) found.push("지구로도 가르는 곳은 밖(out)을 이름으로 단정하지 않는다");
      // 손님 글 — 안쪽 이름은 모두 있고, 걸친 이름은 덧말과 함께, 글의 낱말은 모두 표의 칸에서 온다(밖 · 없어진 이름 · 적히지 않은 말이 없다)
      for (const name of u.in) if (!said.includes(name)) found.push(`손님 글에 안쪽 이름 '${name}'이 없다`);
      for (const [name, note] of splits) if (!split.part.includes(`${name}(${note})`)) found.push(`손님 글에 걸친 곳 '${name}(${note})'이 없다`);
      const known = new Set([...areas.flatMap(wordsOf), ...u.in, ...splits.flatMap(([name, note]) => [name, ...wordsOf(note)])]);
      for (const word of said) if (!known.has(word)) found.push(`손님 글의 '${word}'가 표의 칸에 없다(밖 · 없어진 이름이거나 적히지 않은 말)`);
      return found;
    };
    let byName = 0, whole = 0;
    for (const [sido, units] of Object.entries(zones.mixed)) for (const [unit, split] of Object.entries(units)) {
      assert.deepEqual(problems(sido, unit, split), [], `${sido} ${unit}`);
      if (split.units) { byName++; if (!split.area?.length) whole++; }
      // 걸친 곳을 고른 손님의 줄 — 그 이름과 덧말이 실제 글에 나온다(가격 답 · 배경 자료)
      for (const [name, note] of Object.entries(split.units?.split ?? {})) for (const row of zoned) for (const version of row.versions!) {
        for (const service of row.services ?? []) assert.ok(B.benefitLine({ service, place: `${sido} ${unit}`, today: version.from }).includes(`${name}(${note})`), `${sido} ${unit} ${version.id}: 가격 답의 글에 '${name}(${note})'이 없다`);
        assert.ok(B.benefitState(`${row.match[0]!.join(" ")} ${sido} ${unit}`, [], version.from).includes(`${name}(${note})`), `${sido} ${unit} ${version.id}: 배경 자료에 '${name}(${note})'이 없다`);
      }
    }
    assert.ok(byName > 0 && whole > 0, "이름으로 가르는 곳 · 이름만으로 가르는 곳을 하나도 보지 못했다(규칙이 헛돈다)");
    // 이 규칙이 잡는 것 — 3차 대조에서 나온 모양 그대로(조문의 옛 이름을 베낀 글)와, 새 동을 빠뜨린 표
    const namyangju = zones.mixed["경기"]!["남양주시"]!;
    const copied: MixedSplit = { part: "호평동 · 평내동 · 금곡동 · 일패동 · 이패동 · 삼패동 · 가운동 · 수석동 · 지금동 · 도농동", is: "crowded" };
    assert.ok(problems("경기", "남양주시", copied).some((line) => line.includes("다산동")), "조문의 옛 이름을 그대로 베낀 글(다산동 없음)을 잡지 못한다");
    const stale: MixedSplit = { ...copied, units: { law: namyangju.units!.law, in: namyangju.units!.law, out: namyangju.units!.out } };
    assert.ok(problems("경기", "남양주시", stale).some((line) => line.includes("'가운동'은 지금 없는 이름")), "지금 없는 이름(가운동)을 안쪽에 적은 표를 잡지 못한다");
    const dropped: MixedSplit = { ...namyangju, units: { ...namyangju.units!, split: {}, gone: {} }, part: namyangju.part.replace(/ · 다산동\([^()]*\)/, "") };
    const caught = problems("경기", "남양주시", dropped);
    assert.ok(caught.some((line) => line.includes("어디로 갔는지")) && caught.some((line) => line.includes("적히지 않은 이름: 다산동")), `새로 생긴 동(다산동)을 빠뜨린 표를 잡지 못한다 — ${caught.join(" / ")}`);
    const outside: MixedSplit = { ...namyangju, part: `${namyangju.part} · 별내동` };
    assert.ok(problems("경기", "남양주시", outside).some((line) => line.includes("'별내동'")), "밖의 이름을 손님 글에 안쪽처럼 적은 것을 잡지 못한다");
  });

  await rule("23 날짜를 말하지 않는 글(지역 고르기의 꼬리표 · 카드 한 줄)은 예고된 다음 판의 값까지 담는다 — 다음 판이 시행되는 날부터는 그 판만 · 그 사이 창의 설명은 바뀌는 날을 말한다", () => {
    // 2026-12-22 3차 대조: 12월의 지역 고르기에서 수도권 밖 · 수도권의 인구감소지역이 '100%'로만 보였다 — 열흘 뒤(2027-01-01)에 창업하면 '75% 또는 100%'다.
    //   사업장 주소를 고르는 사람은 창업일을 아직 정하지 않았다. 날짜를 말하지 않는 글이 오늘의 판만 말하면 다음 판에서 낮아지는 곳을 더 약속하게 된다(가격 답의 단락은 날짜와 함께 두 값을 말한다 — 규칙 5)
    let moved = 0, lowered = 0, settled = 0;
    for (const row of zoned.filter((item) => item.sheet)) for (const [at, version] of row.versions!.entries()) {
      const after = row.versions![at + 1];
      const moves = Boolean(after) && BASES.some((zone) => JSON.stringify(version.values[zone].main) !== JSON.stringify(after!.values[zone].main));
      const service = PRICED_SERVICES.find((item) => item.address && row.services?.includes(item.id));
      assert.ok(service, `${row.id}: 지역 고르기 글이 있는데 주소를 고르는 서비스에 붙지 않는다`);
      for (const today of new Set([version.from, day(version.from, 1), version.through])) {
        const payload = B.regionBenefit(service!, card.REGION_SIDOS, today);
        assert.ok(payload, `${row.id} ${today}: 지역 카드에 혜택이 없다`);
        for (const zone of BASES) {
          const want = [...new Set([...version.values[zone].main, ...(moves ? after!.values[zone].main : [])])].sort((a, b) => a - b);
          assert.deepEqual(payload.main[zone], want, `${row.id} ${today} ${zone}: 카드의 값이 ${moves ? "두 판을 합친 값" : "그 판의 값"}(${want.join(" · ")})이 아니다`);
        }
        if (!moves) { assert.equal(payload.legend, row.sheet!.legend, `${row.id} ${today}: 다음 판에서 달라지는 값이 없는데 창의 설명이 다르다`); assert.ok(!after || !payload.legend.includes(B.koreanDate(after.from)), `${row.id} ${today}: 값이 같은데 바뀌는 날을 말한다`); settled++; continue; }
        moved++;
        // 창의 설명 — 바뀌는 날을 말한다(꼬리표가 왜 범위인지) · 카드 한 줄의 묶음은 꼬리표와 같은 값(규칙 9)
        assert.ok(payload.legend.includes(`${B.koreanDate(after!.from)}부터`) && payload.legend !== row.sheet!.legend && !/[{}]/.test(payload.legend), `${row.id} ${today}: 창의 설명이 바뀌는 날(${B.koreanDate(after!.from)})을 말하지 않는다 — ${payload.legend}`);
        assert.ok(payload.legend.length <= 120, `${row.id} ${today}: 창의 설명이 카드에 실리기에 길다(${payload.legend.length}자)`);
        for (const pick of picks) {
          const zone = B.zoneOf({ sido: pick.sido, ...(pick.unit ? { unit: pick.unit } : {}) })!;
          const now = B.ratesFor(version, zone, pick.sido).main, later = B.ratesFor(after!, zone, pick.sido).main;
          const tag = B.benefitTag(row.id, pick.sido, pick.unit, today), said = percents(tag);
          assert.ok(said.length > 0, `${row.id} ${today} ${pick.said}: 꼬리표가 없다`);
          // 꼬리표가 말하는 가장 낮은 값 · 가장 높은 값 = 두 판을 통틀어 가장 낮은 값 · 가장 높은 값(오늘 창업하든 그날부터 창업하든 그 안이다)
          assert.deepEqual([Math.min(...said), Math.max(...said)], [Math.min(...now, ...later), Math.max(...now, ...later)], `${row.id} ${today} ${pick.said}: 꼬리표 ${tag}가 두 판의 값(지금 ${now.join(" · ")} / ${after!.from}부터 ${later.join(" · ")})을 다 담지 않는다`);
          if (Math.min(...later) < Math.min(...now)) lowered++;
        }
      }
      // 다음 판이 시행되는 날 — 그날부터는 그 판만(앞 판의 값이 남지 않는다)
      if (moves) for (const pick of picks) {
        const zone = B.zoneOf({ sido: pick.sido, ...(pick.unit ? { unit: pick.unit } : {}) })!;
        const want = B.ratesFor(after!, zone, pick.sido).main, further = row.versions![at + 2];
        if (further && BASES.some((base) => JSON.stringify(after!.values[base].main) !== JSON.stringify(further.values[base].main))) continue;
        const said = percents(B.benefitTag(row.id, pick.sido, pick.unit, after!.from));
        assert.deepEqual([Math.min(...said), Math.max(...said)], [Math.min(...want), Math.max(...want)], `${row.id} ${pick.said}: 바뀐 날(${after!.from})의 꼬리표가 새 판의 값만이 아니다`);
      }
    }
    assert.ok(moved > 0 && settled > 0, "값이 달라지는 다음 판이 있는 날 · 없는 날을 둘 다 보지 못했다(규칙이 헛돈다)");
    assert.ok(lowered > 0, "다음 판에서 낮아지는 곳을 하나도 보지 못했다(3차 대조의 장면 — 규칙이 헛돈다)");
  });

  await rule("24 조문이 개정되면 구절이 그대로여도 안다 — 조문 주소를 지켜보는 줄은 모두 개정 지문(amended)을 갖고, 그보다 늦은 개정 표시가 조문에 보이면 날마다 확인이 빨강(줄은 숨기지 않는다) · 공포만 되고 시행 전이어도 그날", async () => {
    // 2026-12-22 3차 대조: 지켜보는 것이 '적어 둔 구절이 있느냐'뿐이라, 조문에 새 항(제외 조건 등)이 더해지거나 적어 두지 않은 구절이 고쳐져도 초록으로 남았다.
    //   법령정보센터는 조문에 손댄 날을 그 조문에 표시한다(<개정 …> · <신설 …> · 삭제 <…> · [전문개정 …]) — 표가 아는 가장 늦은 날(amended)보다 늦은 표시가 보이면 그 조문을 다시 읽는다
    const LAW = /^https:\/\/www\.law\.go\.kr\/LSW\/lsLinkProc\.do\?/;
    // 표시 읽기 — 법령정보센터 조문 글의 꼴 그대로(글자 참조로 적힌 꺾쇠 · 날짜 여럿 · 삭제 표시 · 대괄호 표시 · 끝점 있는 날짜)
    const article = "<div>제6조(창업중소기업 등에 대한 세액감면) ① 2027년 12월 31일까지 … 감면한다. &lt;개정 2013.1.1, 2015.12.15, 2024.12.31&gt; ② 삭제 &lt;2026.12.22&gt; ③ 업종 … &lt;신설 2018.5.29, 2021.12.28&gt; [전문개정 2010.1.1] [제목개정 2020. 12. 29.]</div>";
    assert.deepEqual(W.amendDates(W.flatText(article)), ["2010-01-01", "2013-01-01", "2015-12-15", "2018-05-29", "2020-12-29", "2021-12-28", "2024-12-31", "2026-12-22"]);
    // 판 머리([시행 …] [법률 제…호, …])와 본문의 날짜는 조문의 개정 표시가 아니다 — 판 머리는 그 법의 다른 조문만 바뀌어도 바뀐다
    assert.deepEqual(W.amendDates(W.flatText("조세특례제한법 [시행 2026. 9. 18.] [법률 제21467호, 2026. 3. 17., 타법개정] 2027년 12월 31일까지 창업한 <b>2026.12.22</b> (2025.1.1.부터) 「법」 제6조")), []);
    // 판정 — 표가 아는 날보다 늦은 표시만 센다 · 개정 지문을 적지 않은 줄은 세지 않는다 · 못 읽은 글은 세지 않는다
    const watch = { urls: ["u"], must: ["감면한다"], amended: "2026-12-22" };
    assert.deepEqual(W.verdict([article], watch).amended, []);
    const newer = article.replace("[전문개정", "④ 새로 생긴 항. &lt;신설 2027.3.14&gt; [전문개정");
    const hit = W.verdict([newer], watch);
    assert.equal(hit.state, "ok", "구절은 그대로다");
    assert.deepEqual(hit.amended, ["2027-03-14"], "새로 생긴 항의 표시를 보지 못한다");
    assert.deepEqual(W.verdict([newer], { urls: ["u"], must: ["감면한다"] }).amended, []);
    // 개정 표시가 아직 하나도 없는 조문("none") — 어떤 표시든 새 표시다
    assert.deepEqual(W.verdict(["감면한다. 표시가 없는 조문"], { urls: ["u"], must: ["감면한다"], amended: W.NO_AMEND }).amended, []);
    assert.deepEqual(W.verdict(["감면한다. &lt;개정 1999.1.1&gt;"], { urls: ["u"], must: ["감면한다"], amended: W.NO_AMEND }).amended, ["1999-01-01"]);
    assert.deepEqual(W.verdict([null], watch).amended, []);
    assert.deepEqual(W.verdict([article, newer], { ...watch, urls: ["a", "b"] }).amended, ["2027-03-14"], "여러 글 가운데 하나에만 있어도 센다");
    const kind = W.dailyKind({}, hit);
    assert.equal(kind, "stale"); assert.equal(W.dailyFails(kind), true, "조문이 개정됐는데 빨강이 아니다"); assert.equal(W.dailyHides(kind), false, "구절이 그대로인데 줄을 숨긴다");
    assert.equal(W.dailyKind({}, W.verdict([article], watch)), "same");

    // 표 — 조문 주소를 지켜보는 줄은 모두 개정 지문을 갖는다(날짜 꼴 · 그 줄을 확인한 날보다 늦지 않다). 조문 주소가 아닌 줄에는 적지 않는다(그런 글에는 이 표시가 없다)
    const today = "2026-12-22", ahead = W.LAST_PROMULGATED;
    // 날마다 확인은 공포된 가장 뒤 판까지 읽는다 — 가까운 앞날(2년 뒤)까지만 읽으면 시행이 더 미뤄진 개정은 나중에야 보이고, 그때는 표시의 날짜가 표가 아는 날보다 이르러 놓친다
    assert.ok(/^\d{8}$/.test(ahead) && ahead >= "20990101", `공포된 가장 뒤 판을 읽는 날짜(${ahead})가 먼 앞날이 아니다`);
    assert.match(read("scripts/facts-watch.mts"), /\nconst ahead = LAST_PROMULGATED;\n/, "날마다 확인이 공포된 가장 뒤 판까지 읽지 않는다");
    const items = B.watchItems(today);
    const reads = (item: (typeof items)[number]) => [...item.watch.urls, ...(item.watch.previewUrls ?? [])];
    // 판 머리([시행 …] [… 제…호, …])를 구절로 보는 줄(recheck)은 뺀다 — 판 머리는 그 법령의 어느 조문이 바뀌어도 바뀌어 이미 빨강이 된다(개정 지문보다 넓다). 그 한 가지만 빼고 나머지 조문 주소는 모두 본다
    const headed = items.filter((item) => item.recheck && reads(item).some((url) => LAW.test(url)));
    for (const item of headed) assert.ok(item.watch.must.some((phrase) => /\[시행 \d{4}\. \d{1,2}\. \d{1,2}\.\] \[[^\]]*제\d+호, \d{4}\. \d{1,2}\. \d{1,2}\.[^\]]*\]/.test(phrase)), `${item.label}: 판 머리를 보는 줄인데 구절에 판 머리가 없다(개정 지문도 없다 — 개정을 알 길이 없다)`);
    const law = items.filter((item) => !headed.includes(item) && reads(item).some((url) => LAW.test(url)));
    assert.ok(law.length > 10, `조문 주소를 지켜보는 줄이 ${law.length}줄뿐이다(규칙이 헛돈다)`);
    for (const item of items) {
      const checked = item.id === B.PLACE_ZONES_ID ? zones.checked : rows.find((row) => row.id === item.id)!.checked;
      if (!law.includes(item)) { assert.equal(item.watch.amended, undefined, `${item.label}: 조문 주소가 아니거나 판 머리를 보는 줄인데 개정 지문이 있다`); continue; }
      assert.ok(reads(item).every((url) => LAW.test(url)), `${item.label}: 조문 주소와 다른 주소를 한 묶음에 섞었다(개정 표시는 조문 글에만 있다)`);
      // 개정 지문을 가진 줄은 한 번에 한 주소만 읽는다 — 한 줄이 조문 둘을 읽으면, 하나를 못 읽어도 구절이 다른 글에서 다 채워져 '같음'이 될 수 있다(못 읽은 조문의 개정 표시는 견주지 못한 채). 조문마다 줄을 나눈다 · 못 읽은 글은 그 줄의 '못 읽음'으로 남는다
      assert.ok(item.watch.urls.length === 1 && (item.watch.previewUrls?.length ?? 0) <= 1, `${item.label}: 개정 지문을 가진 줄이 한 번에 주소 ${item.watch.urls.length}개(미리보기 ${item.watch.previewUrls?.length ?? 0}개)를 읽는다 — 조문마다 줄을 나눈다`);
      assert.equal(W.verdict([null], item.watch).state, "unread", `${item.label}: 그 한 글을 못 읽었는데 '못 읽음'이 아니다`);
      assert.ok(item.watch.amended === W.NO_AMEND || (/^\d{4}-\d{2}-\d{2}$/.test(item.watch.amended ?? "") && item.watch.amended! <= checked), `${item.label}: 조문 주소(…${decodeURIComponent(item.watch.urls[0]!).slice(-34)})를 지켜보는데 개정 지문(amended — 그 조문의 가장 늦은 개정 표시 날짜, 표시가 없는 조문은 "${W.NO_AMEND}")이 없거나 확인한 날(${checked})보다 늦다`);
    }
    // 읽었다고 적은 조문(sources 의 조문 주소)은 모두 지켜본다 — 근거로 든 조문이 개정돼도 모르는 줄이 없게(2026-12-22 3차 대조: 지방세법 시행령 제44조는 근거로만 적혀 있었다)
    const bare = (url: string) => decodeURIComponent(url).replace(/[?&]efYd=\d+/, "");
    for (const row of rows) {
      const watched = new Set(B.watchItems(row.through && row.through < today ? row.through : today).filter((item) => item.id === row.id).flatMap(reads).map(bare));
      for (const source of row.sources.filter((entry) => LAW.test(entry.url))) assert.ok(watched.has(bare(source.url)), `${row.id}: 근거로 적은 조문(${source.name})을 지켜보지 않는다`);
    }
    // 같은 주소를 읽는 줄들의 개정 지문은 같다(한 조문을 두 가지로 알고 있을 수 없다)
    const known = new Map<string, string>();
    for (const item of law) for (const url of W.urlsFor(item.watch, today, item.from)) { assert.equal(known.get(url) ?? item.watch.amended, item.watch.amended, `${item.label}: 같은 조문 주소를 읽는 다른 줄과 개정 지문이 다르다`); known.set(url, item.watch.amended!); }

    // 실행 — 표가 아는 표시까지만 있는 글은 같음. 한 조문에 새 표시가 생기면 그 조문을 읽는 줄만 '다시 읽기'(빨강)이고 어느 줄도 숨기지 않는다
    const dotted = (iso: string) => iso.split("-").map(Number).join(".");
    const marked = () => { const pages = officialPages(today) as Map<string, string | null>; for (const [url, iso] of known) pages.set(url, `${pages.get(url) ?? ""}<p>&lt;개정 2001.1.1, ${dotted(iso)}&gt;</p>`); return pages; };
    for (const entry of await F.checkFacts(today, fakeReader(marked()).read)) { assert.deepEqual(entry.verdict.amended, [], `${entry.item.label}: 표가 아는 표시뿐인데 새 개정으로 센다`); assert.equal(W.dailyKind(entry.item, entry.verdict, entry.early, entry.amendedAhead, entry.aheadUnread), "same", entry.item.label); assert.equal(entry.aheadUnread, false, `${entry.item.label}: 앞날 판을 읽지 않는 실행인데 못 읽었다고 한다`); }
    const target = [...known.keys()][0]!;
    const amendedNow = marked();
    amendedNow.set(target, `${amendedNow.get(target)}<p>④ 새로 생긴 항. &lt;신설 2026.12.23&gt;</p>`);
    const after = await F.checkFacts(today, fakeReader(amendedNow).read);
    let reds = 0;
    for (const entry of after) {
      const readsTarget = entry.urls.includes(target), daily = W.dailyKind(entry.item, entry.verdict, entry.early, entry.amendedAhead, entry.aheadUnread);
      assert.equal(entry.verdict.state, "ok", `${entry.item.label}: 구절은 그대로다`);
      assert.deepEqual(entry.verdict.amended, readsTarget ? ["2026-12-23"] : [], `${entry.item.label}: 새 개정 표시`);
      assert.equal(daily, readsTarget ? "stale" : "same", `${entry.item.label}: 날마다 확인의 판정`);
      if (readsTarget) { reds++; assert.equal(W.dailyFails(daily), true); }
    }
    assert.ok(reds > 0, "새 표시가 생긴 조문을 읽는 줄이 없다");
    assert.equal(F.heldFrom(after).size, 0, "조문이 개정됐다고(구절은 그대로) 줄을 숨겼다");
    // 공포만 되고 시행 전 — 지금 글에는 표시가 없고 앞으로 시행될 판에만 있다. 날마다 확인(앞날 판까지 읽는다)은 그날 빨강, 운영 서버(앞날 판을 읽지 않는다)는 그대로
    const future = W.aheadUrl(target, ahead);
    assert.ok(future, "앞날 판을 읽을 수 없는 주소다");
    const promulgated = marked();
    for (const [url, text] of [...promulgated]) { const later = W.aheadUrl(url, ahead); if (later) promulgated.set(later, text); }
    promulgated.set(future!, `${promulgated.get(future!)}<p>④ 새로 생긴 항. &lt;신설 2026.12.23&gt;</p>`);
    const early = await F.checkFacts(today, fakeReader(promulgated).read, { ahead });
    let soon = 0;
    for (const entry of early) {
      const readsTarget = entry.urls.includes(target);
      assert.deepEqual(entry.verdict.amended, [], `${entry.item.label}: 지금 글에는 새 표시가 없다`);
      assert.deepEqual(entry.amendedAhead, readsTarget ? ["2026-12-23"] : [], `${entry.item.label}: 앞으로 시행될 판의 새 개정 표시`);
      assert.equal(entry.aheadUnread, false, `${entry.item.label}: 앞날 판을 읽었는데 못 읽었다고 한다`);
      if (readsTarget) { soon++; assert.equal(W.dailyKind(entry.item, entry.verdict, entry.early, entry.amendedAhead, entry.aheadUnread), "stale", `${entry.item.label}: 공포된 개정이 빨강이 아니다`); }
    }
    assert.ok(soon > 0, "앞날 판을 읽는 줄이 없다");
    assert.equal(F.heldFrom(early).size, 0);
    for (const entry of await F.checkFacts(today, fakeReader(promulgated).read)) assert.deepEqual(entry.amendedAhead, [], "운영 서버는 앞날 판을 읽지 않는다");
    // 앞날 판을 못 읽음 — 지금 글은 읽혔는데 공포된 마지막 판만 못 읽으면, 그 줄은 '못 읽음'(빨강 · 숨기지 않는다). 앞날 판이 따로 없는 줄(조문 주소가 아님 · 날짜 고정 · 미리보기로 읽는 판)은 그대로 '같음'
    //   (2026-12-22 4차 대조: 이때 조용히 '같음'이 돼, 공포됐지만 시행 전인 개정을 그날 놓쳤다)
    const blind = await F.checkFacts(today, fakeReader(marked()).read, { ahead });
    let unread = 0;
    for (const entry of blind) {
      const hasAhead = entry.urls === entry.item.watch.urls && entry.urls.some((url) => W.aheadUrl(url, ahead));
      const daily = W.dailyKind(entry.item, entry.verdict, entry.early, entry.amendedAhead, entry.aheadUnread);
      assert.equal(entry.verdict.state, "ok", `${entry.item.label}: 지금 글은 읽혔다`);
      assert.equal(entry.aheadUnread, hasAhead, `${entry.item.label}: 앞날 판을 못 읽은 것(${hasAhead})을 알리지 않는다`);
      assert.equal(daily, hasAhead ? "unread" : "same", `${entry.item.label}: 앞날 판을 못 읽은 줄의 판정`);
      if (hasAhead) { unread++; assert.equal(W.dailyFails(daily), true); assert.equal(W.dailyHides(daily), false); }
    }
    assert.ok(unread > 10, `앞날 판을 읽는 줄이 ${unread}줄뿐이다(규칙이 헛돈다)`);
    assert.equal(F.heldFrom(blind).size, 0, "앞날 판을 못 읽었다고 줄을 숨겼다");
    // 날짜를 고정한 조문 주소(efYd=…)는 혼자 두지 않는다 — 고정한 글은 앞날 판을 따로 읽지 않으니, 같은 조문을 지금 주소로 지켜보는 줄(개정 지문이 있는)이 표에 있어야 그 조문의 개정을 안다
    const pinned = items.flatMap((item) => reads(item).filter((url) => LAW.test(url) && /[?&]efYd=\d+/.test(url)).map((url) => ({ item, url })));
    assert.ok(pinned.length > 0, "날짜를 고정한 조문 주소가 하나도 없다(규칙이 헛돈다)");
    const current = new Set(law.filter((item) => item.watch.amended !== undefined).flatMap((item) => item.watch.urls.filter((url) => !/[?&]efYd=\d+/.test(url)).map(bare)));
    for (const { item, url } of pinned) assert.ok(current.has(bare(url)), `${item.label}: 날짜를 고정한 조문 주소(…${decodeURIComponent(url).slice(-40)})뿐이다 — 같은 조문을 지금 주소로 지켜보는 줄이 없어 개정을 알 길이 없다`);
  });

  console.log(failed ? `\n${failed}개 규칙이 깨졌어요` : "\n모든 규칙 통과");
  process.exit(failed ? 1 : 0);
}
void main();
