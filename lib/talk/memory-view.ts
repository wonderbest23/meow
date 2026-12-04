/*
 * 기억 화면 글 — 화면(브라우저)과 서버가 같이 쓴다. 아무것도 가져오지 않는 잎 모듈이다(브라우저 묶음에 서버 코드가 들어가지 않게 ·
 * 탈퇴 길이 이 모듈을 거쳐 AI 코드에 닿지 않게 — scripts/ai-transfer-consent.test.ts). 규칙 시험: scripts/talk-memory.test.ts
 */
/** 대화 한 덩어리 정리(memory_archive_now)의 차례 번호 머리 — 'archive:<덩어리 마지막 말 번호>' */
export const ARCHIVE_PREFIX = "archive:";
export type MemoryItem = { path: string; title: string; content: string; quotes: string[]; at: string; updated_at: string };
const KST = 9 * 3_600_000;
/** 한국 날짜 'YYYY-MM-DD' */
export const kstDay = (iso: string | number) => new Date((typeof iso === "number" ? iso : Date.parse(iso)) + KST).toISOString().slice(0, 10);
const kstParts = (at: number) => { const d = new Date(at + KST); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() }; };
/** 날짜 묶음 이름 — 오늘 · 어제 · 그 밖은 'yyyy. M. d'(대화 날짜 줄과 같은 모양 — 명세 01 §2-4 [확인]). 한국 날짜 */
export function memoryDayLabel(atIso: string, now: number): string {
  const day = kstDay(atIso);
  if (day === kstDay(now)) return "오늘";
  if (day === kstDay(now - 86_400_000)) return "어제";
  const p = kstParts(Date.parse(atIso));
  return `${p.y}. ${p.m}. ${p.d}`;
}
/** 상세의 날짜 · 시각 — 'yyyy. M. d a h:mm'(명세 01 §2-4 의 두 모양을 잇는다). 한국 시각 */
export function memoryWhen(atIso: string): string {
  const p = kstParts(Date.parse(atIso));
  return `${p.y}. ${p.m}. ${p.d} ${p.h < 12 ? "오전" : "오후"} ${p.h % 12 || 12}:${String(p.min).padStart(2, "0")}`;
}
/** 목록 카드의 요약 한 줄 — 본문 앞부분(줄바꿈 · 코드 표시 없이). 화면이 한 줄에서 … 로 자른다 */
export const memorySummary = (content: string) => content.replace(/`/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
/** 상세 본문 — 빈 줄로 문단을 나누고, `…` 는 코드 조각(고정폭 회색 바탕 — 10 문서 12-2 실측)으로 */
export function memoryParagraphs(content: string): Array<Array<{ code: boolean; text: string }>> {
  return content.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean)
    .map((paragraph) => paragraph.split(/(`[^`\n]+`)/).filter(Boolean).map((part) => (/^`[^`]+`$/.test(part) ? { code: true, text: part.slice(1, -1) } : { code: false, text: part })));
}

