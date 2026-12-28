import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXPLORE_TASKS, exploreStartHref } from "../lib/explore/tasks";
import { SHOWCASE_CATEGORIES } from "../lib/explore/showcase-data";
import { HUB_CASES } from "../lib/startup-hub/cases";
import { HUB_INVESTORS, HUB_INVESTORS_SOURCE, HUB_INVEST_NOW, HUB_INVEST_PLACES, HUB_INVEST_SECTORS, HUB_INVEST_STATS, HUB_INVEST_STEPS, HUB_INVEST_YEARS, hubInvestorRegions } from "../lib/startup-hub/invest";
import { HUB_CLASSES, HUB_LESSONS, HUB_NUMBERS, HUB_PAPERS } from "../lib/startup-hub/learn";
import { hubLessons } from "../lib/startup-hub/lessons";
import { HUB_TEXT, hubFresh, hubSourceLine } from "../lib/startup-hub/text";
import type { HubSource } from "../lib/startup-hub/types";

/*
 * 창업 정보의 자료(성공 사례 · 투자 · 배우기) — 2026-12-25 사장님 "모든분야에서 철저하게 검증적으로 논문이있다면 더좋고, 혹은 공개된 인증된 것들 다 포함시켜".
 * 이 시험이 지키는 일반 규칙
 *   가 출처 — 모든 사실에 출처(이름 · 주소 · 자료 날짜 · 확인한 날)가 있고, 주소는 공공기관 · 거래소 · 학술 목록뿐(기사 · 블로그 · 회사 소개 없음)
 *   나 날짜 — 자료가 나온 날 ≤ 우리가 확인한 날 < 다시 확인할 날. 다시 확인할 날이 지난 자료는 화면에 내지 않는다
 *   다 정보만 — 투자를 권하거나 이어 주지 않는다(자본시장법 제6조 · 제11조 · 제117조의3). 버는 돈을 약속하는 말 없음 · 투자 칸에 일을 맡기는 단추 없음
 *   라 숫자의 뜻 — 상장은 이익이 아니라고 같이 적는다 · 기업가치 · 계약 금액도 이익이 아니다 · 올해 숫자에는 몇 달치인지
 *   마 이어지는 일 — '이 일 맡기기'는 지금 되는 일감만 · 분야는 사업 구경의 분야와 같은 번호(맞춤 순서가 같이 배운다)
 *   바 배우기의 답은 확인된 사업 사실 표(data/business-facts)에서만 — 여기서 새로 쓰지 않는다 · 확인이 끝나지 않은 사실은 빠진다
 *   사 화면 — 출처 줄과 원문 링크를 모든 자료에 그린다 · 실제 회사의 사진 · 사람 이름을 싣지 않는다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const DAY = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/** 자료마다 — 어디에 쓰는가 · 번호 · 출처 */
const SOURCED: Array<[string, string, HubSource]> = [
  ...HUB_CASES.map((item) => ["성공 사례", item.id, item.source] as [string, string, HubSource]),
  ...HUB_PAPERS.map((item) => ["논문", item.id, item.source] as [string, string, HubSource]),
  ...HUB_NUMBERS.map((item) => ["숫자", item.id, item.source] as [string, string, HubSource]),
  ...HUB_CLASSES.map((item) => ["강의", item.id, item.source] as [string, string, HubSource]),
  ...HUB_INVEST_YEARS.map((item) => ["해마다", item.year, item.source] as [string, string, HubSource]),
  ...HUB_INVEST_STATS.map((item) => ["투자 숫자", item.id, item.source] as [string, string, HubSource]),
  ...HUB_INVEST_PLACES.map((item) => ["공식 목록", item.id, item.source] as [string, string, HubSource]),
  ["올해 투자", "now", HUB_INVEST_NOW.source], ["투자사", "tips", HUB_INVESTORS_SOURCE],
];

// ── 가 출처 ──
{
  // 공공기관(.go.kr · .or.kr 가운데 이름을 확인한 곳) · 정책브리핑 · 한국거래소 공시 · 학술 목록. 새 자료를 더할 때 여기 없는 곳이면 공식인지부터 본다
  const OFFICIAL = ["www.korea.kr", "m.korea.kr", "www.mss.go.kr", "mods.go.kr", "www.vcs.go.kr", "kipo.go.kr", "www.kised.or.kr", "edu.sbiz.or.kr", "www.jointips.or.kr", "kind.krx.co.kr", "doi.org", "koreascience.or.kr", "ideas.repec.org"];
  const PAPER = new Set(["doi.org", "koreascience.or.kr", "ideas.repec.org"]);
  for (const [where, id, source] of SOURCED) {
    const at = `${where} ${id}`, url = new URL(source.url);
    assert.equal(url.protocol, "https:", `${at}: https`); assert.ok(!url.username && !url.password, `${at}: 주소에 이름 · 비밀번호 없음`);
    assert.ok(OFFICIAL.includes(url.host), `${at}: 공식 자료가 아닌 곳 — ${url.host}`);
    assert.ok(source.name.trim().length >= 2, `${at}: 출처 이름`);
    assert.equal(PAPER.has(url.host), source.use === "paper", `${at}: 논문 자리와 논문 출처가 맞는다`);
    // 글을 가져와도 되는 자료(공공누리 제1유형)는 정책브리핑뿐 — 나머지는 이름 · 숫자 · 날짜와 링크만
    if (source.use === "text") assert.match(url.host, /(^|\.)korea\.kr$/, `${at}: 글을 가져올 수 있는 자료가 아니다`);
  }
  for (const item of [...HUB_CLASSES, ...HUB_INVEST_PLACES]) { const url = new URL(item.url); assert.ok(url.protocol === "https:" && OFFICIAL.includes(url.host), `${item.id}: 바깥으로 나가는 링크도 공식 자리`); }
  for (const list of [HUB_CASES, HUB_PAPERS, HUB_NUMBERS, HUB_CLASSES, HUB_INVEST_STATS, HUB_INVEST_PLACES, HUB_LESSONS]) assert.equal(new Set(list.map((item) => item.id)).size, list.length, "번호가 겹치지 않는다");
  for (const paper of HUB_PAPERS) assert.ok(paper.cite.length >= 12 && /\d{4}/.test(paper.cite), `${paper.id}: 서지(이름 · 해)`);
}

// ── 나 날짜 ──
{
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  for (const [where, id, source] of SOURCED) {
    const at = `${where} ${id}`;
    for (const day of [source.date, source.checkedAt, source.recheckBy]) assert.match(day, DAY, `${at}: 날짜 꼴 ${day}`);
    assert.match(source.checkedAt, /^\d{4}-\d{2}-\d{2}$/); assert.match(source.recheckBy, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(source.date <= source.checkedAt, `${at}: 자료가 확인한 날보다 나중일 수 없다`); assert.ok(source.checkedAt <= today, `${at}: 확인한 날이 앞날`); assert.ok(source.checkedAt < source.recheckBy, `${at}: 다시 확인할 날`);
    assert.ok(hubSourceLine(source).startsWith(source.name) && hubSourceLine(source).includes(HUB_TEXT.checked(source.checkedAt.replaceAll("-", "."))), `${at}: 출처 줄에 이름과 확인한 날`);
  }
  for (const item of HUB_CASES) assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(item.day) && item.day <= item.source.checkedAt, `${item.id}: 순서에 쓰는 날`);
  const edge = HUB_CASES[0]!;
  assert.deepEqual(hubFresh([edge], edge.source.recheckBy), [edge], "다시 확인할 날 당일까지는 보인다");
  assert.deepEqual(hubFresh(HUB_CASES, "2999-01-01"), [], "지나면 화면에서 빠진다");
  // 화면이 표를 바로 돌지 않는다 — 어느 칸이든 hubFresh 를 지난 것만
  const hub = strip(read("app/plan/explore/StartupHub.tsx"));
  for (const name of ["HUB_CASES", "HUB_PAPERS", "HUB_NUMBERS", "HUB_CLASSES", "HUB_INVEST_STATS", "HUB_INVEST_PLACES"]) { assert.ok(!new RegExp(`\\b${name}\\.(?:map|filter|slice)|items=\\{${name}\\}`).test(hub), `${name} 을 거르지 않고 그린다`); assert.match(hub, new RegExp(`hubFresh\\(${name}, `), `${name} 은 hubFresh 로`); }
  assert.match(hub, /hubFresh\(\[HUB_INVEST_NOW\]/); assert.match(hub, /hubFresh\(\[\{ source: HUB_INVESTORS_SOURCE \}\]/);
}

// ── 다 정보만 ──
{
  const texts: Array<[string, string]> = [
    ...HUB_CASES.flatMap((item) => [item.name, item.line, item.figure.label, item.caution ?? "", ...item.facts].map((text) => [item.id, text] as [string, string])),
    ...HUB_PAPERS.flatMap((item) => [item.title, item.line, item.caution ?? ""].map((text) => [item.id, text] as [string, string])),
    ...[...HUB_NUMBERS, ...HUB_INVEST_STATS].flatMap((item) => [item.label, item.note ?? ""].map((text) => [item.id, text] as [string, string])),
    ...[...HUB_CLASSES, ...HUB_INVEST_PLACES].flatMap((item) => [item.name, item.line].map((text) => [item.id, text] as [string, string])),
    ...HUB_INVEST_STEPS.flatMap((item) => [item.title, item.line].map((text) => [item.id, text] as [string, string])),
    ...Object.entries(HUB_TEXT).flatMap(([key, text]): Array<[string, string]> => (typeof text === "string" ? [[key, text]] : [])),
    ["now", HUB_INVEST_NOW.label], ["now", HUB_INVEST_NOW.change],
  ];
  // 권하는 말 · 이어 주는 말 · 약속하는 말. 안내 글(investNote)의 '권하거나 이어 주지 않아요'는 거꾸로 밝히는 말이라 그 한 줄만 따로 본다
  const PUSH = /투자하세요|투자해 보|투자하실|투자 신청|투자받게 해|연결해 ?드|이어 ?드|소개해 ?드|추천 (종목|투자)|유망|매수|수익률|고수익|원금|보장|확정 수익|놓치지|지금이 기회|상장 예정/;
  for (const [id, text] of texts) if (id !== "investNote") assert.ok(!PUSH.test(text), `${id}: 권하거나 약속하는 말 — ${text}`);
  assert.match(HUB_TEXT.investNote, /권하거나 이어 주지 않아요/); assert.match(HUB_TEXT.investNote, /나라에서 낸 자료/);
  const hub = strip(read("app/plan/explore/StartupHub.tsx")), invest = hub.slice(hub.indexOf("function Invest("), hub.indexOf("function Learn("));
  assert.ok(invest.length > 500, "투자 칸을 찾았다"); assert.match(invest, /data-hub-invest-note="">\{TEXT\.investNote\}/, "투자 칸에 밝히는 한 줄");
  assert.ok(!/onTask|exploreStartHref|\/plan\/talk|data-hub-todo/.test(invest), "투자 칸에는 일을 맡기거나 대화로 가는 단추가 없다");
  assert.ok(!/fetch\(|\/api\/|<input|<textarea/.test(hub), "창업 정보 허브는 서버로 보내지 않고 적는 칸도 없다");
}

// ── 라 숫자의 뜻 ──
{
  const hub = strip(read("app/plan/explore/StartupHub.tsx"));
  assert.match(hub, /item\.caution \|\| item\.kind === "listed" \? <p className=\{styles\.caution\}>\{item\.caution \?\? TEXT\.listedNote\}/, "상장 사례에는 늘 한 줄이 붙는다");
  assert.match(HUB_TEXT.listedNote, /이익이 난다는 뜻이 아니에요/);
  for (const item of HUB_CASES) {
    if (item.kind === "listed" && item.caution) assert.match(item.caution, /이익이 난다는 뜻이 아니에요/, `${item.id}: 상장 ≠ 이익`);
    if (/기업가치|계약/.test(item.figure.label)) assert.match(item.caution ?? "", /이익/, `${item.id}: ${item.figure.label} 은 이익이 아니라고 적는다`);
    assert.ok(item.figure.value.length <= 12 && item.figure.label.length <= 14, `${item.id}: 큰 글자가 375 에서 한두 줄`);
  }
  for (const kind of ["first", "award", "unicorn", "listed"] as const) assert.ok(HUB_CASES.some((item) => item.kind === kind), `${kind} 사례가 있다(빈 분류 없음)`);
  const years = HUB_INVEST_YEARS.map((item) => Number(item.year));
  assert.deepEqual(years, [...years].sort((a, b) => a - b), "해 순서"); assert.ok(years.every((year, index) => index === 0 || year === years[index - 1]! + 1), "빠진 해가 없다");
  assert.deepEqual(HUB_INVEST_YEARS.filter((item) => item.partial).map((item) => item.year), [String(Math.max(...years))], "올해 막대에만 몇 달치인지"); assert.match(HUB_INVEST_NOW.label, /1~9월/);
  // 올해 큰 숫자 = 막대의 올해 값(같은 자료)
  const won = /^(\d+)조 ([\d,]+)억 원$/.exec(HUB_INVEST_NOW.value)!; const total = Number(won[1]) * 10_000 + Number(won[2]!.replace(",", ""));
  assert.equal((total / 10_000).toFixed(1), HUB_INVEST_YEARS.at(-1)!.value.toFixed(1), "큰 숫자와 막대가 같다");
  for (const item of HUB_INVEST_SECTORS) assert.equal(`${((item.value / total) * 100).toFixed(1)}%`, item.share, `${item.name}: 몫 = 값 ÷ 올해 합`);
  assert.deepEqual(HUB_INVEST_SECTORS.map((item) => item.value), HUB_INVEST_SECTORS.map((item) => item.value).sort((a, b) => b - a), "많은 순");
  assert.ok(HUB_INVEST_SECTORS.reduce((sum, item) => sum + item.value, 0) < total && /상위 5개/.test(HUB_TEXT.sectorNote), "다섯 업종이 전체처럼 보이지 않게");
}

// ── 마 이어지는 일 ──
{
  const ready = new Set(EXPLORE_TASKS.filter((task) => exploreStartHref(task)).map((task) => task.id)), fields = new Set(SHOWCASE_CATEGORIES.map((item) => item.id));
  for (const item of [...HUB_CASES, ...HUB_LESSONS]) if (item.todo) assert.ok(ready.has(item.todo), `${item.id}: 맡길 수 없는 일감 ${item.todo}`);
  for (const item of HUB_CASES) assert.ok(fields.has(item.field), `${item.id}: 분야 ${item.field}`);
}

// ── 바 배우기 ──
{
  const views = hubLessons(HUB_CASES[0]!.source.checkedAt);
  assert.equal(views.length, HUB_LESSONS.length, "일곱 답이 모두 확인된 사실에서 나온다"); assert.match(HUB_TEXT.lessonTitle, new RegExp(String(HUB_LESSONS.length)));
  const facts = ["registration", "tax-calendar", "tax-type"].map((name) => read(`data/business-facts/${name}.json`)).join("\n");
  for (const view of views) { assert.ok(facts.includes(JSON.stringify(view.answer)), `${view.id}: 답이 사실 표의 글 그대로`); assert.match(new URL(view.source.url).host, /\.go\.kr$/, `${view.id}: 나라 자료`); assert.ok(view.minutes >= 1); }
  assert.deepEqual(hubLessons("2999-01-01"), [], "다시 확인할 날이 지난 답은 빠진다");
}

// ── 사 화면 ──
{
  const hub = strip(read("app/plan/explore/StartupHub.tsx"));
  assert.ok(!/<img|<Image|showcasePhoto|backgroundImage/.test(hub), "실제 회사의 사진 · 로고를 싣지 않는다(허락 범위가 글뿐)");
  for (const [mark, block] of [["성공 사례", /const facts = [\s\S]*?<Source source=\{item\.source\} \/>/], ["숫자", /data-hub-stat=\{item\.id\}>[\s\S]*?<Source source=\{item\.source\} \/>/], ["투자사", /data-hub-investors=[\s\S]*?<Source source=\{HUB_INVESTORS_SOURCE\} \/>/], ["논문", /data-hub-paper=[\s\S]*?\{item\.cite\}[\s\S]*?href=\{item\.source\.url\}/], ["배우기", /data-hub-lesson=[\s\S]*?href=\{item\.source\.url\}/]] as const) assert.match(hub, block, `${mark}: 출처와 원문`);
  for (const tag of hub.match(/<a\b[^>]*>/g) ?? []) assert.ok(/target="_blank"/.test(tag) && /rel="noopener noreferrer"/.test(tag), `바깥 링크: ${tag.slice(0, 80)}`);
  // 투자사 145곳 — 이름 · 종류 · 지역 · 분야만(사람 · 연락처 없음)
  assert.ok(HUB_INVESTORS.length >= 100);
  for (const item of HUB_INVESTORS) { assert.deepEqual(Object.keys(item).sort(), ["fields", "kind", "name", "region"], `${item.name}: 칸`); assert.ok(!/@|\d{2,4}-\d{3,4}-\d{4}/.test(JSON.stringify(item)), `${item.name}: 연락처`); }
  assert.equal(hubInvestorRegions().reduce((sum, item) => sum + item.count, 0), HUB_INVESTORS.length, "지역마다 센 수의 합 = 전체");
}
console.log(`startup-hub: ok (사례 ${HUB_CASES.length} · 논문 ${HUB_PAPERS.length} · 숫자 ${HUB_NUMBERS.length + HUB_INVEST_STATS.length} · 투자사 ${HUB_INVESTORS.length} · 배우기 ${HUB_LESSONS.length})`);
