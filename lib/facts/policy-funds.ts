import raw from "../../data/facts/policy-funds.json";
import { placeOf } from "../providers/place";
import { SOURCE_SENTENCE_RULE } from "../talk/customer-words";

/*
 * 소상공인 정책자금 확인된 사실 표 — 정본은 data/facts/policy-funds.json 한 곳('지침 = 자료 표'). 세금 사실 표(lib/facts/tax-basics.ts)와 같은 모양.
 * 2026-12-09 손님 대화 점검 4차 17: "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요"에 자금 이름 하나 없이 서류 두 줄 카드만 나왔다.
 *   손님 말이 정책자금 · 소상공인 대출 · 신용보증재단 이야기면 표의 자금 줄(이름 · 대상 · 한도 · 금리 · 기준 시점) · 공통 조건 · 지금 공지 · 그 지역 신용보증재단 줄을 상태 덩어리에 싣는다.
 *   AI 는 맞는 자금 두세 개를 이름으로 대고, 지금 공고는 공식 사이트에서 확인하라고 하며, 서류 카드 · 맡기는 일은 손님이 서류나 신청을 말할 때만.
 *   지역은 코드가 손님 말에서 찾는다(lib/providers/place.ts) — 시도가 나오면 그 시도의 재단 한 줄, 없으면 중앙회 찾기 페이지.
 * 규칙 시험: scripts/rule-policy-funds.test.ts
 */
type Link = { name: string; url: string };
type Program = { id: string; name: string; how: string; for: string; limit: string; rate: string };
type Foundation = { name: string; url: string; phone: string };
type Table = {
  asOf: string;
  common: { who: string; excluded: string; rate: string; close: string; apply: { name: string; url: string; phone: string }; sources: Link[]; checked: string };
  programs: Program[];
  notices: Array<{ say: string; source: Link; checked: string }>;
  foundations: { source: Link; checked: string; rows: Record<string, Foundation> };
  match: string[][];
};
export const POLICY_FUNDS = raw as Table;
/** 공식 출처로 받는 곳 — 공단 정책자금 사이트 · 신용보증재단중앙회 · 시도 신용보증재단(표의 주소) */
export const POLICY_FUND_HOSTS: readonly string[] = ["ols.semas.or.kr", "www.koreg.or.kr", ...Object.values(POLICY_FUNDS.foundations.rows).map((row) => new URL(row.url).hostname)];

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, "");

/** 정책자금 이야기인가 — 표의 낱말 묶음 하나의 낱말이 모두 손님 말에 있으면 */
export function isPolicyFundAsk(text: unknown): boolean {
  const said = typeof text === "string" ? norm(text.slice(0, 600)) : "";
  return Boolean(said) && POLICY_FUNDS.match.some((words) => words.length > 0 && words.every((word) => said.includes(norm(word))));
}

/** 손님 말의 시도 → 그 시도 신용보증재단(없으면 null) */
export function foundationFor(text: string): (Foundation & { sido: string }) | null {
  const sido = placeOf(text)?.sido;
  const row = sido ? POLICY_FUNDS.foundations.rows[sido] : undefined;
  return sido && row ? { ...row, sido } : null;
}

export const POLICY_HEAD = "[정책자금 사실 — 소상공인정책자금 사이트 · 신용보증재단중앙회 페이지를 직접 읽고 적은 줄. 손님에게 근거를 말할 때는 이 자료를 부르는 내부 이름(무슨 표 · 무슨 사실 같은 말)을 쓰지 말고 출처 이름으로 말한다 — 예: '소상공인시장진흥공단 안내 기준이에요']";
export const POLICY_RULE = "The founder is asking about policy funds or small-business loans. Answer from these rows: name the two to four programs that fit what they told you, one short line each (who it is for, the limit, the rate - say the rates are as of the date given), then say that money runs out and rates change every quarter, so current notices are on the 소상공인정책자금 사이트, and name the regional 신용보증재단 row for guarantee loans in their area. Each place row gives its name and phone as separate fields: write a phone number as its own words after the name (\"소상공인정책자금 사이트나 전화 1533-0100에서\", \"울산신용보증재단, 전화 052-289-2300\"), never in parentheses right after the name. Do not add programs, amounts, rates or conditions that are not in the rows. Do not show a document checklist, do not run the provider price search for it, and do not start any job unless they ask for the documents or to apply." + " " + SOURCE_SENTENCE_RULE + " These rows are checked facts, not a request to start any job.";

/** 상태 덩어리에 싣는 칸 — 정책자금 이야기가 아니면 빈 글 */
export function policyFundState(text: unknown): string {
  if (!isPolicyFundAsk(text)) return "";
  const said = String(text);
  const { common, programs, notices, foundations, asOf } = POLICY_FUNDS;
  const local = foundationFor(said);
  return [
    POLICY_HEAD, POLICY_RULE,
    `- 기준: ${asOf} / 출처: ${common.sources.map((source) => source.name).join(" · ")} / 확인: ${common.checked}`,
    `- 대상: ${common.who}. ${common.excluded}. ${common.rate}. ${common.close}.`,
    `- 신청 · 공고: 이름: ${common.apply.name} / 전화: ${common.apply.phone} / 주소: ${common.apply.url}`,
    ...programs.map((row) => `- 자금: ${row.name} / ${row.how} / 대상: ${row.for} / 한도: ${row.limit} / 금리: ${row.rate}`),
    ...notices.map((row) => `- 지금 공지: ${row.say} / 출처: ${row.source.name} / 확인: ${row.checked}`),
    local
      ? `- ${local.sido} 신용보증재단: 이름: ${local.name} / 전화: ${local.phone} / 주소: ${local.url} / 출처: ${foundations.source.name} / 확인: ${foundations.checked}`
      : `- 지역 신용보증재단: 시도마다 있어요 — ${foundations.source.name}(${foundations.source.url})에서 찾을 수 있어요`,
  ].join("\n");
}
