/* scripts/i18n/korean-literals.mjs 의 타입(규칙 시험이 가져다 쓴다) */
export declare const UI_DIRS: string[];
export declare const BASELINE_FILE: string;
export declare function countKoreanLiterals(source: string, fileName?: string): number;
export declare function countRepo(root: string): { total: number; files: Record<string, number> };
export declare function ratchetVerdict(input: { count: number; baseline: number; mainBaseline?: number | null }): { ok: boolean; problems: string[]; notice: string };
export declare function mainBaselineAt(root: string, ref?: string): number | null;
