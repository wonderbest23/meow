import { saidByFounder, squashSaid } from "../talk/said";
import type { WorkBoard } from "../work/types";
import type { Requirement } from "./requirements";

/*
 * 조건 붙은 서류(표의 condition — '사업장을 빌린 경우만' · '공동사업자인 경우만' …)가 이 손님에게 해당하는지 정하기.
 * 사장님 2026-12-15: "과거 대화에서부터 메모리 추론이 되면 저런 게 안 뜨게 해도 되는 방식도 구현해야지" — 판단은 AI 가(손님 말 · 저장된 사업 · 기억 메모를 보고),
 * 받는 것은 근거 구절이 손님 말(이 대화에서 한 말 · 저장된 사업의 손님이 말한 사실)에 그대로 있을 때만. 근거 없는 짐작으로 서류를 빼지 않는다.
 * 늘 필요한 서류(조건 없음) · 그 일의 서류가 아닌 것은 받지 않는다. 규칙 시험: scripts/rule-doc-optional.test.ts
 */
export type Fit = "yes" | "no";
/* 근거 구절은 두 글자 이상이고 대답 한마디('네' · '아니요' …)가 아니어야 한다 — 그런 말은 어느 서류에나 맞아 근거가 되지 못한다(검토 2026-12-15) */
const BARE_REPLIES = new Set(["네", "넵", "예", "응", "웅", "어", "아니", "아니요", "아뇨", "노", "ㅇㅇ", "ㄴㄴ", "맞아", "맞아요", "좋아", "좋아요"]);
export const fitQuoteOk = (quote: string) => { const bare = squashSaid(quote); return bare.length >= 2 && !BARE_REPLIES.has(bare); };
export type FitRejected = { id: string; why: string };

/** AI 가 넘긴 fit 목록 → 받은 것(id → yes/no) · 받지 않은 것 */
export function settleFit(row: Requirement, raw: unknown, evidence: readonly string[]): { fit: Record<string, Fit>; rejected: FitRejected[] } {
  const fit: Record<string, Fit> = {}, rejected: FitRejected[] = [];
  if (!Array.isArray(raw)) return { fit, rejected };
  for (const item of raw.slice(0, 20)) {
    const entry = (item ?? {}) as { id?: unknown; applies?: unknown; quote?: unknown };
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id) continue;
    const doc = row.documents.find((candidate) => candidate.id === id);
    if (!doc) { rejected.push({ id, why: "not a document of this task" }); continue; }
    if (!doc.condition) { rejected.push({ id, why: "always needed - it has no condition" }); continue; }
    if (typeof entry.applies !== "boolean") { rejected.push({ id, why: "applies must be true or false" }); continue; }
    const quote = typeof entry.quote === "string" ? entry.quote.trim() : "";
    if (!quote || !fitQuoteOk(quote) || !saidByFounder(quote, evidence)) { rejected.push({ id, why: "quote is not in the founder's own words - only decide from what they said" }); continue; }
    fit[id] = entry.applies ? "yes" : "no";
  }
  return { fit, rejected };
}

/** 판에 정한 것을 남긴다 — 조건 붙은 서류 줄만 */
export function withFit(board: WorkBoard, fit: Readonly<Record<string, Fit>>): WorkBoard {
  return { ...board, rows: board.rows.map((row) => {
    const value = fit[row.item.id];
    return value && row.item.condition ? { ...row, fit: value } : row;
  }) };
}
