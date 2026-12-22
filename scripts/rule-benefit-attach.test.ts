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
 * 실제 AI 0 · 네트워크 0.
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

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
  const zones = (await import("../data/facts/place-zones.json")).default as unknown as { metro: string[]; crowded: Record<string, "*" | string[]>; mixed: Record<string, Record<string, { part: string; is: "crowded" | "metro" }>>; decline: Record<string, string[]>; sources: Array<{ url: string }>; watch: Array<{ urls: string[]; must: string[] }>; checked: string };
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
      for (const text of [row.line, row.nextChanged ?? "", row.sheet?.legend ?? "", row.sheet?.summary ?? "", ...(row.cautions ?? []).map((item) => item.text)]) {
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
      const frames = [row.line, row.nextChanged ?? "", row.sheet?.legend ?? "", row.sheet?.summary ?? "", row.stateLine ?? "", row.spanNote ?? ""];
      for (const frame of frames) assert.deepEqual(percents(frame), [], `${row.id}: 글 틀에 비율 숫자가 적혀 있다 — "${frame.slice(0, 40)}"`);
      assert.ok(row.line.includes("{main}") && row.line.includes("{place}") && row.line.includes("{note}"), `${row.id}: 줄 틀에 {place} · {main} · {note} 자리가 없다`);
      if (row.versions!.length > 1) assert.ok(row.nextChanged?.includes("{from}") && row.nextChanged.includes("{main}"), `${row.id}: 판이 여럿인데 다음 판 문장 틀이 없다`);
      if (row.sheet) assert.ok(row.sheet.summary.includes("{groups}") && row.sheet.legend.trim() && row.sheet.others.trim(), `${row.id}: 지역 고르기 글 틀`);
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
          const told = next ? line.includes(`${B.koreanDate(next.from)}부터`) : false;
          const changes = Boolean(next) && JSON.stringify(B.ratesFor(version, zone, place.sido).main) !== JSON.stringify(B.ratesFor(next!, zone, place.sido).main);
          // 갈리는 곳은 걸친 구역마다 본다 — 모은 값이 같아도 한 구역이라도 달라지면 말한다
          const anyBase = Boolean(next) && (zone === "mixed" || zone === "span" ? BASES.filter((base) => (zone === "mixed" ? base === "crowded" || base === "metro" : base !== "outside" && (base !== "decline" || Boolean(zones.decline[place.sido]?.length)))) : [zone as (typeof BASES)[number]]).some((base) => JSON.stringify(version.values[base].main) !== JSON.stringify(next!.values[base].main));
          assert.equal(told, anyBase, `${row.id}/${version.id} ${pick.said}: 다음 판 예고(${told})가 값 달라짐(${anyBase})과 어긋난다 — ${line.slice(0, 120)}`);
          if (changes) assert.ok(told, `${pick.said}: 값이 달라지는데 예고가 없다`);
          if (told) {
            const after = line.slice(line.indexOf(`${B.koreanDate(next!.from)}부터`));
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
              const wantNext = B.ratesFor(next!, zone, place.sido).main;
              assert.ok(percents(sentence).includes(Math.min(...wantNext)) && percents(sentence).includes(Math.max(...wantNext)) && percents(sentence).every((rate) => wantNext.includes(rate)), `${pick.said}: 예고의 값이 다음 판 값(${wantNext.join(" · ")})이 아니다 — ${sentence}`);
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
        assert.equal(payload.legend, row.sheet!.legend);
        assert.ok(!/[{}]/.test(payload.summary) && payload.summary.includes("서울") && payload.summary.includes(row.sheet!.others), `${service.id}: 카드 한 줄 — ${payload.summary}`);
        assert.deepEqual(payload.main, Object.fromEntries(BASES.map((zone) => [zone, version.values[zone].main])), `${service.id}: 카드의 값이 그 판의 값이 아니다`);
        // 카드 한 줄의 묶음 — 시도마다 그 시도 전체의 값과 같다
        for (const sido of card.REGION_SIDOS) {
          const tag: string = Z.zoneTag(payload.main, sido);
          const part: string = payload.summary.split(", ").find((piece) => piece.includes(sido)) ?? payload.summary.split(", ").find((piece) => piece.includes(row.sheet!.others))!;
          assert.ok(part.includes(tag), `${sido}: 카드 한 줄의 값(${part})이 꼬리표(${tag})와 다르다`);
        }
        // 화면이 만드는 꼬리표(zoneTag) = 서버가 아는 값(benefitTag · ratesFor) — 카드가 고를 수 있는 모든 줄
        for (const pick of picks) {
          const tag = Z.zoneTag(payload.main, pick.sido, pick.unit);
          const want = B.ratesFor(version, B.zoneOf({ sido: pick.sido, ...(pick.unit ? { unit: pick.unit } : {}) })!, pick.sido).main;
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
    for (const item of B.watchItems(today).filter((entry) => !entry.waiting)) {
      const pages = officialPages(today), url = W.urlsFor(item.watch, today, item.from)[0]!, gone = item.watch.must[0]!;
      for (const key of W.urlsFor(item.watch, today, item.from)) pages.set(key, (pages.get(key) ?? "").split(gone).join("바뀐 글"));
      const held = F.heldFrom(await F.checkFacts(today, fakeReader(pages).read));
      assert.ok(held.has(item.id), `${item.label}: 구절('${gone.slice(0, 20)}')이 없어졌는데 숨지 않는다 — ${url.slice(-40)}`);
      // 같은 주소를 읽는 다른 줄은 함께 숨을 수 있다(같은 조문) — 그 밖의 줄은 숨지 않는다
      const sharing = new Set(B.watchItems(today).filter((other) => W.urlsFor(other.watch, today, other.from).some((key) => W.urlsFor(item.watch, today, item.from).includes(key))).map((other) => other.id));
      for (const id of held) assert.ok(sharing.has(id), `${item.label}의 글만 바뀌었는데 ${id}가 숨었다`);
    }
    // 못 읽은 글 — 숨기지 않고, 앞서 숨긴 줄은 그대로 숨겨 둔다
    const one = B.watchItems(today).find((entry) => !entry.waiting && entry.id !== B.PLACE_ZONES_ID)!;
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
    }
    // robots.txt — 막힌 주소는 열지 않는다(읽은 주소 목록에 없다) · 그 줄은 '못 읽음'이지 '바뀜'이 아니다
    const target = B.watchItems(today).find((entry) => !entry.waiting && entry.id !== B.PLACE_ZONES_ID)!;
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

  console.log(failed ? `\n${failed}개 규칙이 깨졌어요` : "\n모든 규칙 통과");
  process.exit(failed ? 1 : 0);
}
void main();
