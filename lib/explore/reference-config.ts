/* 둘러보기를 참고 앱 판(칩 9 · 일감 22 · 첫 화면 제안 4)으로 — EXPLORE_REFERENCE_BOARD "1" 일 때만(운영자만). 기본 꺼짐: 지금 우리 일감 표 그대로 */
type Env = Record<string, string | undefined>;
export const EXPLORE_REFERENCE_BOARD_ENV = "EXPLORE_REFERENCE_BOARD";
export const exploreReferenceBoard = (env: Env = process.env) => env[EXPLORE_REFERENCE_BOARD_ENV]?.trim() === "1";
