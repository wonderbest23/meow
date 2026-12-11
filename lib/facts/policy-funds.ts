import raw from "../../data/facts/policy-funds.json";
import { placeOf } from "../providers/place";
import { SOURCE_SENTENCE_RULE } from "../talk/customer-words";
import { foundingStage } from "../talk/business-line";
import { addAfterOpening, liftAfterOpening, LIST_LINE } from "../talk/added-sentence";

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
  preOpening: { fact: string; source: Link; checked: string; say: { registration: string; prefounder: string; prefounderShort: string }; already: { registration: string; prefounder: string } };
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

/*
 * 아직 문을 열기 전 손님의 정책자금 질문 — 2026-12-11 손님 대화 점검 24차 17: "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요"의 답이
 *   일반경영안정자금 "업력과 상관없이 소상공인이 받을 수 있어요"까지 댔지만 사업자등록 뒤에야 신청한다는 말이 없어, 지금 바로 신청할 수 있다고 읽혔다.
 *   ① 단계는 한 곳(lib/talk/business-line.ts foundingStage)이 손님이 한 말로 정한다 — 준비 중일 때만. 가게를 하는 중 · 모름은 지금 답 그대로
 *   ② 문장 둘은 확인된 표(data/facts/policy-funds.json preOpening — 신청 사이트 회원가입이 사업자번호 있는 업체만이라는 페이지)에서. 예비창업자용 자금 이름 · 금액은 적지 않는다
 *   ③ 상태 덩어리에 머리 PRE_OPENING_HEAD + 두 문장 → 확정 답(lib/talk/engine.ts close → preOpeningTail)이 AI 가 말하지 않은 문장만 넣는다
 *   ④ 넣는 자리는 답의 첫 문단 앞이 아니라 사업자등록 순서를 말한 문단(없으면 첫 문단) 바로 뒤 · 답이 이미 신청 사이트 이름이나 전화를 말했으면 그 안내 없는 짧은 문장(표 prefounderShort) — 2026-12-11 점검 28차 17
 *   ⑤ AI 가 그 문장들을 스스로 말했어도 같은 규칙 — 목록 · 주의 뒤(맨 끝)에 두었으면 첫마디 바로 뒤(목록 앞)로 옮기고, 같은 신청 안내가 답의 다른 곳에도 있으면 표의 긴 문장을 짧은 문장으로 — 2026-12-11 점검 29차 17
 * 규칙 시험: scripts/rule-pre-opening-funds.test.ts · scripts/rule-added-sentence-after-opening.test.ts
 */
export const PRE_OPENING_HEAD = "[opening not yet - sentences the code adds after your opening paragraph]";
const PRE_OPENING_NOTE = "The founder has said they have not opened yet. Policy funds are applied for only after business registration, so do not tell them they can apply now. Lead with this condition: say it right after your one opening sentence, before you name or list any program - never at the end. The code adds the sentences above right after your opening paragraph when you have not said the same - do not repeat them in other words, and do not add programs, amounts or conditions for founders who have not opened. Give the site and phone for current notices only once in the whole reply.";
const PRE_OPENING_SAY = [POLICY_FUNDS.preOpening.say.registration, POLICY_FUNDS.preOpening.say.prefounder];
const PRE_OPENING_ALREADY = [new RegExp(POLICY_FUNDS.preOpening.already.registration), new RegExp(POLICY_FUNDS.preOpening.already.prefounder)];
const PRE_OPENING_JOIN = " ";

/** 상태 덩어리에 싣는 줄 — 정책자금 질문이고 손님이 아직 열기 전이라고 했을 때만(아니면 빈 글). said 는 이 대화에서 손님이 한 말(지난 말 + 이번 말) */
export function preOpeningState(message: unknown, said: readonly string[]): string {
  if (!isPolicyFundAsk(message) || foundingStage(said) !== "preparing") return "";
  return `${PRE_OPENING_HEAD} ${PRE_OPENING_SAY.join(PRE_OPENING_JOIN)}\n${PRE_OPENING_NOTE}`;
}
/** 상태 덩어리에서 그 문장들을 다시 읽는다(없으면 빈 목록) */
export function preOpeningIn(state: string): string[] {
  const at = state.indexOf(PRE_OPENING_HEAD);
  if (at < 0) return [];
  const line = state.slice(at + PRE_OPENING_HEAD.length).split("\n")[0]!.trim();
  return PRE_OPENING_SAY.filter((sentence) => line.includes(sentence));
}
const squash = (text: string) => text.replace(/\s+/g, "");
const states = (text: string, index: number) => squash(text).includes(squash(PRE_OPENING_SAY[index]!)) || PRE_OPENING_ALREADY[index]!.test(text);
/** 답이 이미 신청 안내(신청 사이트 이름 · 전화)를 말했나 — 말했으면 예비창업자 문장은 그 안내 없는 짧은 문장으로 */
const givesPointer = (text: string) => [POLICY_FUNDS.common.apply.phone, POLICY_FUNDS.common.apply.name].some((pointer) => squash(text).includes(squash(pointer)));
/** 답의 다른 곳에도 같은 신청 안내가 있으면 표의 긴 예비창업자 문장을 짧은 문장으로(같은 안내 두 번 없음) */
function onePointer(text: string): string {
  const long = POLICY_FUNDS.preOpening.say.prefounder;
  if (!text.includes(long) || !givesPointer(text.replace(long, ""))) return text;
  return text.replace(long, POLICY_FUNDS.preOpening.say.prefounderShort);
}
/**
 * 확정 답 — ① AI 가 사업자등록 조건을 늦게(목록 · 주의 뒤) 말했으면 그 문장(과 같은 문단의 예비창업자 문장)을 첫마디 바로 뒤 · 목록 앞으로 옮긴다
 * ② 표의 긴 예비창업자 문장이 있고 같은 안내가 답의 다른 곳에도 있으면 짧은 문장으로
 * ③ 그 문장들 가운데 답이 아직 말하지 않은 것(글자 그대로도, 같은 뜻 모양 already 도 없는 것)만 한 문단으로 넣는다.
 * 자리: 사업자등록 순서를 말한 문단 바로 뒤, 없으면 첫 문단 바로 뒤 · 그 문단에 목록이 이어지면 목록 앞(첫 문단 앞에는 넣지 않는다 — lib/talk/added-sentence.ts).
 * 답이 이미 신청 안내를 말했으면 예비창업자 문장은 표의 짧은 문장(같은 안내를 두 번 넣지 않는다). 빈 답 · 줄 없음은 그대로 · 두 번 해도 같다
 */
export function preOpeningTail(reply: string, sentences: readonly string[]): string {
  if (!reply.trim() || !sentences.length) return reply;
  const text = onePointer(liftAfterOpening(reply, (sentence) => !LIST_LINE.test(sentence) && states(sentence, 0), (sentence) => !LIST_LINE.test(sentence) && states(sentence, 1)));
  const missing = sentences.flatMap((sentence) => {
    const index = PRE_OPENING_SAY.indexOf(sentence);
    if (index < 0) return squash(text).includes(squash(sentence)) ? [] : [sentence];
    if (states(text, index)) return [];
    return [sentence === POLICY_FUNDS.preOpening.say.prefounder && givesPointer(text) ? POLICY_FUNDS.preOpening.say.prefounderShort : sentence];
  });
  if (!missing.length) return text;
  return addAfterOpening(text, missing.join(PRE_OPENING_JOIN), (paragraph) => states(paragraph, 0));
}
