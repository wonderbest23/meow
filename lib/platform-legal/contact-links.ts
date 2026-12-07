/*
 * 법적 고지 문장 속 연락처를 눌러지는 링크로(화면 표시만 — 문서 문장 자체는 그대로).
 * 전화번호 → tel:, 메일 주소 → mailto:. 첫 화면 바닥글(app/home-page.tsx)과 같은 모양(tel: 은 숫자와 + 만).
 * 2026-12-07 점검 C-58: 운영 /business-info 의 '고객 문의: 010-… / …@…'가 그냥 글자라 눌러지지 않았다(규칙 시험 scripts/site-check-doors.test.ts).
 */
export type LegalTextPart = { text: string; href?: string };

/* 한국 전화번호(휴대폰 · 지역 · 대표번호) · 메일 주소. 주소 · 사업자등록번호(3-2-5 자리)는 잡지 않는다 */
const CONTACT = /(?<![\d-])(0\d{1,2}-\d{3,4}-\d{4}|1[5-9]\d{2}-\d{4})(?![\d-])|([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

export function legalTextParts(text: string): LegalTextPart[] {
  const parts: LegalTextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(CONTACT)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at) });
    const [whole, phone] = match;
    parts.push({ text: whole, href: phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : `mailto:${whole}` });
    last = at + whole.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
