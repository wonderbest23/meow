/*
 * 정부 사업계획서 양식에서 잰 값과, 우리 계획서 파일이 쓰는 값 — PDF(lightweight-pdf.ts)와 워드(document-renderer.ts)가 이것 하나를 쓴다.
 * 잰 곳: 2026년 예비창업패키지 사업계획서 양식(별첨 1, 8쪽)의 글자와 칸을 2026-12-27 에 쟀다. 크기는 pt.
 * 지키는 시험: scripts/rule-plan-form.test.ts
 */
export const OFFICIAL_FORM = {
  source: "2026년 예비창업패키지 예비창업자 사업계획서 양식(별첨 1)",
  title: 18, box: 16, chapter: 16, chapterSub: 14, point: 14, detail: 12, caption: 13, tableHead: 11, tableBody: 10, smallest: 9,
  /** 제목 띠와 표 머리칸의 회색 */
  grey: "D9D9D9",
  parts: ["문제 인식 (Problem)", "실현 가능성 (Solution)", "성장전략 (Scale-up)", "팀 구성 (Team)"],
} as const;

/** 우리 글은 양식의 빈칸보다 길다 — 제목은 한 단계 작게, 표와 작은 글씨는 양식보다 작지 않게 */
export const FORM = {
  title: 18, box: 15, chapter: 14.5, chapterSub: 12, section: 13, point: 12, body: 11, caption: 11.5, table: 10, note: 9.5, source: 9, page: 9,
  /** 줄 사이 — 글자 크기의 몇 배 */
  leading: 1.6,
  grey: OFFICIAL_FORM.grey, box_fill: "F2F2F2", ink: "000000", body_ink: "1A1A1A", muted: "595959", line: "7F7F7F",
} as const;

export type FormField = { label: string; value: string };
/** 첫 쪽(제목 띠 · 일반현황 · 목차)과 개요(요약) 표에 넣을 값 — 저장된 답에서만 온다(plan-form.ts) */
export type PlanForm = { heading: string; notice: string; status: FormField[]; overview: FormField[] };

/** 표 바로 앞 제목을 '< 표 이름 >'으로 올릴지 — 문장으로 끝나는 제목('묶음 하나만 팝니다')은 표 이름이 아니라 '◦' 줄이다 */
export const isTableName = (heading: string) => !/(?:다|요|까|죠|오)[.?!]?$/.test(heading.replace(/\s*\([^)]*\)$/, "").trim());
/** 양식처럼 표 이름과 표 사이에 끼는 '※' 한두 줄의 길이 */
export const NOTE_LENGTH = 90;
/** '1. 문제 인식 (Problem)_창업 아이템의 필요성' → 이름과 설명 */
export function chapterName(text: string): { name: string; sub: string } {
  const at = text.indexOf("_");
  return at < 0 ? { name: text, sub: "" } : { name: text.slice(0, at), sub: text.slice(at + 1) };
}
/** 본문이 끝나고 붙는 실행 자료 — 새 쪽에서 연다(낼 때 본문만 떼어 낼 수 있게) */
export const isAppendix = (text: string) => text.startsWith("붙임. ");
/** 번호 없이 '□'로 여는 큰 제목(일반현황 · 개요) */
export const isBoxTitle = (text: string) => text.startsWith("□ ");
