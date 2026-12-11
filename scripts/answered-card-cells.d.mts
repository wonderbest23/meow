export interface AnsweredCell { role: "yes" | "no"; chosen: boolean; name: string; bgId: string; colorId: string }
export const ANSWERED_CELLS: AnsweredCell[];
export function rgbOf(id: string): string;
export function cellLook(cell: AnsweredCell): { bg: string; color: string };
