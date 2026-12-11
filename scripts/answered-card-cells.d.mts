export interface AnsweredCell { role: "yes" | "no"; chosen: boolean; name: string; bgId: string; colorId: string }
export const ANSWERED_CELLS: AnsweredCell[];
export function rgbOf(id: string): string;
export function cellLook(cell: AnsweredCell): { bg: string; color: string };
/** 승인 카드 [취소] 글자색(사장님 2026-12-12 결정 D2 — lib/look/ours.json approvalCancel) */
export function cancelColor(state: "base" | "idle" | "chosen"): string;
export const CANCEL_VARS: Record<string, string>;
