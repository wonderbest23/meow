import { SHOWCASE_BUSINESSES, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_NOTE_TEXT, showcaseCategoryLabel, showcaseCostLabel, showcaseDetailHref, showcaseManLabel, showcaseMonthProfit, showcaseStageLabel, showcaseStartTotal, type ShowcaseBusiness } from "../explore/showcase-data";
import { EXPLORE_TASKS } from "../explore/tasks";
import { HUB_CASES } from "../startup-hub/cases";
import { HUB_INVEST_NOW, HUB_INVEST_PLACES, HUB_INVEST_SECTORS, HUB_INVEST_STATS, HUB_INVEST_STEPS, HUB_INVEST_YEARS } from "../startup-hub/invest";
import { HUB_CLASSES, HUB_NUMBERS, HUB_PAPERS } from "../startup-hub/learn";
import { hubLessons } from "../startup-hub/lessons";
import { hubFresh } from "../startup-hub/text";
import type { HubSource } from "../startup-hub/types";
import { openDetailHref, type OpenBusinessView } from "./open-config";

/*
 * 열린 자료 — 화면에 보이는 사업 · 창업 정보를 다른 사람과 다른 AI 도 그대로 읽게 내보내는 한 곳(JSON · 글(Markdown) · AI 연결(mcp.ts)이 모두 여기서 만든다).
 *   화면과 같은 표에서 꺼낸다(자료를 두 벌 두지 않는다). 다시 확인할 날이 지난 자료는 화면처럼 빠진다(hubFresh).
 *   예시 사업은 예시라고, 사람들 사업은 올린 사람이 적은 글이라고 줄마다 밝힌다. 계정을 가리키는 값 · 사람 이름은 싣지 않는다.
 *   투자 이야기는 이미 나온 숫자와 이름뿐이다(권하지 않는다).
 * 규칙 시험: scripts/open-catalog.test.ts
 */
export const OPEN_BASE = "https://oneulstart.com";
export const OPEN_USE = "사업은 누구나 읽고, 옮기고, 고쳐 써도 돼요. 창업 정보는 읽고 인용할 수 있어요 — 줄마다 적힌 출처를 함께 적고, 원문의 이용 조건을 따라 주세요.";
const EXAMPLE_NOTE = `${SHOWCASE_EXAMPLE_LABEL}. 이름과 숫자는 지어낸 것이에요.`;
const PEOPLE_NOTE = "사람들이 직접 적어 올린 사업이에요. 오늘창업이 확인한 내용이 아니에요.";
const url = (path: string) => `${OPEN_BASE}${path}`;
export const markdownHref = (id: string) => `/open/businesses/${encodeURIComponent(id)}`;

export type CatalogBusiness = {
  id: string; kind: "example" | "people"; note: string; name: string; category: string; stage: string; region: string; line: string;
  startCost: string | null; costs: Array<{ label: string; amount: string }>; month: { sales: string; costs: Array<{ label: string; amount: string }>; left: string } | null;
  steps: string[]; caution: string | null; learned: string | null; from: string | null; updatedAt: string; page: string; markdown: string;
};
const example = (item: ShowcaseBusiness): CatalogBusiness => ({
  id: item.id, kind: "example", note: EXAMPLE_NOTE, name: item.name, category: showcaseCategoryLabel(item.category), stage: showcaseStageLabel(item.stage), region: item.region, line: item.line,
  startCost: showcaseManLabel(showcaseStartTotal(item.note)), costs: item.note.costs.map((cost) => ({ label: cost.label, amount: showcaseManLabel(cost.amount) })),
  month: item.note.month ? { sales: showcaseManLabel(item.note.month.sales), costs: item.note.month.costs.map((cost) => ({ label: cost.label, amount: showcaseManLabel(cost.amount) })), left: showcaseManLabel(showcaseMonthProfit(item.note) ?? 0) } : null,
  steps: item.note.steps.flatMap((id) => EXPLORE_TASKS.find((task) => task.id === id)?.title ?? []), caution: item.note.caution, learned: null, from: null, updatedAt: item.postedAt,
  page: url(showcaseDetailHref(item.id)), markdown: url(markdownHref(item.id)),
});
const people = (item: OpenBusinessView): CatalogBusiness => ({
  id: item.id, kind: "people", note: PEOPLE_NOTE, name: item.name, category: showcaseCategoryLabel(item.category), stage: showcaseStageLabel(item.stage), region: item.region, line: item.line,
  startCost: item.costBand ? showcaseCostLabel(item.costBand) : null, costs: [], month: null, steps: [], caution: null, learned: item.learned || null, from: item.from?.name ?? null, updatedAt: item.updatedAt.slice(0, 10),
  page: url(openDetailHref(item.id)), markdown: url(markdownHref(item.id)),
});
/** 사람들 사업이 먼저, 그다음 예시 */
export const catalogBusinesses = (open: readonly OpenBusinessView[]): CatalogBusiness[] => [...open.map(people), ...SHOWCASE_BUSINESSES.map(example)];

export const OPEN_TOPICS = ["cases", "money", "learn"] as const;
export type OpenTopic = (typeof OPEN_TOPICS)[number];
const cite = (source: HubSource) => ({ name: source.name, url: source.url, date: source.date });
const fresh = <T extends { source: HubSource }>(items: readonly T[], today: string) => hubFresh(items, today);
/** 창업 정보 — 성공 사례 · 투자 숫자 · 배우기. 줄마다 출처 */
export function catalogStartup(today: string) {
  const stat = (item: { value: string; label: string; note?: string; source: HubSource }) => ({ value: item.value, label: item.label, ...(item.note ? { note: item.note } : {}), source: cite(item.source) });
  return {
    cases: fresh(HUB_CASES, today).map((item) => ({ name: item.name, line: item.line, figure: `${item.figure.value} ${item.figure.label}`, day: item.day, facts: [...item.facts], ...(item.caution ? { caution: item.caution } : {}), source: cite(item.source) })),
    money: {
      note: "이미 나온 통계예요. 투자를 권하는 글이 아니에요.",
      now: fresh([HUB_INVEST_NOW], today).map((item) => ({ value: item.value, label: item.label, change: item.change, source: cite(item.source) })),
      years: fresh(HUB_INVEST_YEARS, today).map((item) => ({ year: item.year, value: `${item.value}조 원`, ...(item.partial ? { partial: item.partial } : {}), source: cite(item.source) })),
      sectors: fresh([HUB_INVEST_NOW], today).length ? HUB_INVEST_SECTORS.map((item) => ({ name: item.name, say: item.say, value: `${item.value.toLocaleString("ko-KR")}억 원`, share: item.share, source: cite(HUB_INVEST_NOW.source) })) : [],
      stats: fresh(HUB_INVEST_STATS, today).map(stat),
      steps: HUB_INVEST_STEPS.map((item) => ({ title: item.title, line: item.line })),
      places: fresh(HUB_INVEST_PLACES, today).map((item) => ({ name: item.name, line: item.line, url: item.url })),
    },
    learn: {
      lessons: hubLessons(today).map((item) => ({ title: item.title, answer: item.answer, checkedAt: item.checkedAt, source: { name: item.source.title, url: item.source.url, date: item.checkedAt } })),
      papers: fresh(HUB_PAPERS, today).map((item) => ({ title: item.title, line: item.line, cite: item.cite, ...(item.caution ? { caution: item.caution } : {}), source: cite(item.source) })),
      numbers: fresh(HUB_NUMBERS, today).map(stat),
      classes: fresh(HUB_CLASSES, today).map((item) => ({ name: item.name, line: item.line, url: item.url })),
    },
  };
}
export type CatalogStartup = ReturnType<typeof catalogStartup>;

/* ── 글(Markdown) ── */
/** 사람이 적은 글이 제목 · 링크 · 표 모양으로 읽히지 않게 */
const plain = (text: string) => text.replace(/[\r\n]+/g, " ").replace(/([\\`*_[\]<>#|])/g, "\\$1");
const source = (item: { name: string; url: string; date: string }) => `[${plain(item.name)}](${item.url}) · ${item.date}`;
export function businessMarkdown(item: CatalogBusiness): string {
  const rows = [["업종", item.category], ["지역", item.region], ["단계", item.stage], ["시작 비용", item.startCost], ["시작한 곳", item.from], ["올린 날", item.updatedAt]].filter((row): row is [string, string] => Boolean(row[1]));
  return [
    `# ${plain(item.name)}`, "", `> ${plain(item.line)}`, "", item.note, "",
    ...rows.map(([label, value]) => `- ${label}: ${plain(value)}`),
    ...(item.costs.length ? ["", `## ${SHOWCASE_NOTE_TEXT.costs}`, "", ...item.costs.map((cost) => `- ${plain(cost.label)}: ${cost.amount}`)] : []),
    ...(item.month ? ["", `## ${SHOWCASE_NOTE_TEXT.month}`, "", `- ${SHOWCASE_NOTE_TEXT.sales}: ${item.month.sales}`, ...item.month.costs.map((cost) => `- ${plain(cost.label)}: −${cost.amount}`), `- ${SHOWCASE_NOTE_TEXT.profit}: ${item.month.left}`] : []),
    ...(item.steps.length ? ["", `## ${SHOWCASE_NOTE_TEXT.steps}`, "", ...item.steps.map((step, index) => `${index + 1}. ${plain(step)}`)] : []),
    ...(item.caution ? ["", `## ${SHOWCASE_NOTE_TEXT.caution}`, "", plain(item.caution)] : []),
    ...(item.learned ? ["", "## 해 보니", "", plain(item.learned)] : []),
    "", `화면으로 보기: ${item.page}`, "", OPEN_USE, "",
  ].join("\n");
}
export function startupMarkdown(data: CatalogStartup, topics: readonly OpenTopic[] = OPEN_TOPICS): string {
  const out = ["# 창업 정보", "", `> ${OPEN_USE}`, ""];
  if (topics.includes("cases")) out.push("## 성공 사례", "", ...data.cases.map((item) => `- **${plain(item.name)}** — ${plain(item.line)} · ${plain(item.figure)}${item.caution ? ` (${plain(item.caution)})` : ""} — ${source(item.source)}`), "");
  if (topics.includes("money")) {
    const m = data.money;
    out.push("## 투자 숫자", "", m.note, "", ...m.now.map((item) => `- ${item.label}: **${item.value}** · ${item.change} — ${source(item.source)}`), ...m.years.map((item) => `- ${item.year}년${item.partial ? `(${item.partial})` : ""}: ${item.value} — ${source(item.source)}`),
      ...m.sectors.map((item) => `- ${item.name}(${item.say}): ${item.value} · ${item.share}`), ...m.stats.map((item) => `- ${item.label}: ${item.value}${item.note ? ` · ${item.note}` : ""} — ${source(item.source)}`), "",
      "### 투자받는 순서", "", ...m.steps.map((item, index) => `${index + 1}. ${item.title} — ${item.line}`), "", ...m.places.map((item) => `- [${item.name}](${item.url}) — ${item.line}`), "");
  }
  if (topics.includes("learn")) {
    const l = data.learn;
    out.push("## 배우기", "", ...l.lessons.flatMap((item) => [`### ${plain(item.title)}`, "", item.answer, "", source(item.source), ""]),
      "### 숫자로 보기", "", ...l.numbers.map((item) => `- ${item.label}: ${item.value}${item.note ? ` · ${item.note}` : ""} — ${source(item.source)}`), "",
      "### 논문", "", ...l.papers.map((item) => `- **${plain(item.title)}** — ${plain(item.line)}${item.caution ? ` (${plain(item.caution)})` : ""} — ${plain(item.cite)} · ${item.source.url}`), "",
      "### 무료 강의", "", ...l.classes.map((item) => `- [${item.name}](${item.url}) — ${item.line}`), "");
  }
  return out.join("\n");
}

/** 다른 AI 가 처음 읽는 안내(/llms.txt — llmstxt.org 꼴) */
export function llmsText(businesses: readonly CatalogBusiness[]): string {
  return [
    "# 오늘창업", "",
    "> 말로 부탁하면 창업 준비를 도와주는 앱. 사업 사례와 창업 정보를 누구나, 어떤 AI 도 읽고 고쳐 쓸 수 있게 열어 둔다.", "",
    OPEN_USE, "예시 사업은 지어낸 것이라 실제 가게로 소개하면 안 돼요.", "",
    "## 열린 자료", "",
    `- [사업 모음(JSON)](${url("/open/businesses.json")}): 사업마다 업종 · 지역 · 단계 · 시작 비용 · 한 달 손익 · 첫 걸음`,
    `- [창업 정보(글)](${url("/open/startup.md")}): 성공 사례 · 투자 숫자 · 배우기 · 논문, 줄마다 출처`,
    `- [창업 정보(JSON)](${url("/open/startup.json")})`,
    `- [AI 연결(MCP)](${url("/open/mcp")}): search_businesses · get_business · startup_info — 열쇠 없이, 읽기만`, "",
    "## 화면", "",
    `- [찾아보기](${url("/plan/explore")}): 로그인 없이 볼 수 있어요`, "",
    "## 사업", "",
    ...businesses.slice(0, 80).map((item) => `- [${plain(item.name)}](${item.markdown}): ${plain(item.line)} (${item.kind === "example" ? "예시 · " : ""}${item.category} · ${item.region})`), "",
  ].join("\n");
}
