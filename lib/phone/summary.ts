import { PHONE_OUTCOMES, type PhoneOutcome } from "./outcome";
import type { PhoneLine } from "./transcript";

/*
 * 통화 요약 — 업체가 통화 뒤에 낸 정리(알아낸 것 · 약속한 것 · 하실 일)를 받아쓰기에 비춰 근거가 있는 것만 남긴다.
 *   근거      줄마다 인용(quote)이 상대(them) 말 안에 그대로 있어야 한다 — 우리 쪽 말을 상대가 한 말처럼 쓰지 않는다
 *   숫자      정리 글의 숫자(가격 · 수량 · 날짜)는 인용한 그 줄에 있는 숫자만 — 지어낸 가격을 남기지 않는다
 *   줄 번호   남긴 줄마다 근거 받아쓰기 줄 번호(seq)
 * 대화에는 이 정리가 AI 말풍선 한 개로 남는다(summaryText — AI 를 더 부르지 않는다). 결과가 '받음'이 아니면 결과 표의 한 줄.
 * 규칙 시험: scripts/talk-voice-phone.test.ts P8
 */
export type PhoneSummaryItem = { text: string; lines: number[] };
export type PhoneSummary = { found: PhoneSummaryItem[]; promised: PhoneSummaryItem[]; todo: PhoneSummaryItem[] };
export type PhoneAnalysisItem = { text?: unknown; quote?: unknown };
export type PhoneAnalysis = { found?: PhoneAnalysisItem[]; promised?: PhoneAnalysisItem[]; todo?: PhoneAnalysisItem[] };

const squash = (text: string) => text.replace(/\s+/g, "");
const numbers = (text: string) => (text.match(/\d[\d,.]*/g) ?? []).map((value) => value.replace(/[,.]/g, ""));

function ground(items: PhoneAnalysisItem[] | undefined, lines: readonly PhoneLine[]): PhoneSummaryItem[] {
  const theirs = lines.filter((line) => line.final && line.speaker === "them");
  return (Array.isArray(items) ? items : []).slice(0, 6).flatMap((item) => {
    const text = typeof item?.text === "string" ? item.text.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const quote = typeof item?.quote === "string" ? squash(item.quote) : "";
    if (!text || quote.length < 2) return [];
    const cited = theirs.filter((line) => squash(line.text).includes(quote));
    if (!cited.length) return [];
    const known = new Set(cited.flatMap((line) => numbers(line.text)));
    if (numbers(text).some((value) => !known.has(value))) return [];
    return [{ text, lines: cited.map((line) => line.seq) }];
  });
}

export function groundedSummary(analysis: PhoneAnalysis | null | undefined, lines: readonly PhoneLine[]): PhoneSummary {
  return { found: ground(analysis?.found, lines), promised: ground(analysis?.promised, lines), todo: ground(analysis?.todo, lines) };
}

/** 대화에 남는 AI 말 한 개 — 받았으면 정리, 아니면 결과 표의 제목 · 한 줄 */
export function summaryText(input: { counterpart: string; outcome: PhoneOutcome; summary: PhoneSummary | null }): string {
  const who = input.counterpart.trim() || "상대";
  if (input.outcome !== "answered") return `${who}에 건 전화 — ${PHONE_OUTCOMES[input.outcome].title}. ${PHONE_OUTCOMES[input.outcome].line}`;
  const part = (title: string, items: PhoneSummaryItem[] = []) => (items.length ? `${title}\n${items.map((item) => `- ${item.text}`).join("\n")}` : "");
  const body = [part("알아낸 것", input.summary?.found), part("약속한 것", input.summary?.promised), part("하실 일", input.summary?.todo)].filter(Boolean);
  return [`${who}에 건 전화를 마쳤어요.`, ...(body.length ? body : ["통화에서 확인된 내용을 정리하지 못했어요."])].join("\n\n");
}
