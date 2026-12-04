/* AI 캐릭터 · 놀이(이름 · 글자 몸 · 색 · 레벨 · 젤리 · 말풍선 · 음악) 스위치 — CHARACTER_ENABLED "1" 일 때만(운영자만). 기본 꺼짐 */
type Env = Record<string, string | undefined>;
export const CHARACTER_ENABLED_ENV = "CHARACTER_ENABLED";
export const characterEnabled = (env: Env = process.env) => env[CHARACTER_ENABLED_ENV]?.trim() === "1";
