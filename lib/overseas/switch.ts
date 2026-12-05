/*
 * 해외 사업 스위치 — 기본 꺼짐. OVERSEAS_BUSINESS=1 일 때만 켜진다.
 * 켜져 있어도 나라 읽기는 운영자 계정(isEditorPreviewAccount)에게만 한다(app/api/plan/chat/understand/route.ts).
 * 나라 칸이 없는(=한국) 사업은 스위치와 상관없이 계획서가 글자까지 예전 그대로다(scripts/overseas-business.test.ts).
 */
export const OVERSEAS_ENV = "OVERSEAS_BUSINESS";
export const overseasEnabled = (env: Record<string, string | undefined> = process.env) => env[OVERSEAS_ENV]?.trim() === "1";
/** 나라 읽기를 할 사람인가 — 스위치 + 운영자 */
export const overseasReaderAllowed = (who: { operator: boolean }, env: Record<string, string | undefined> = process.env) => who.operator && overseasEnabled(env);
