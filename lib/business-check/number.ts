/*
 * 사업자등록번호 — 10자리(앞 3 · 가운데 2 · 뒤 5). 마지막 자리는 검증 숫자다(국세청 계산식: 앞 9자리에 1 3 7 1 3 7 1 3 5 를 곱해 더하고,
 * 9번째 자리 × 5 의 십의 자리를 더한 합의 끝자리를 10 에서 뺀 값). 맞지 않으면 조회하지 않는다(잘못 적은 번호로 업체를 부르지 않는다).
 */
const WEIGHTS = [1, 3, 7, 1, 3, 7, 1, 3, 5] as const;

/** 줄표 · 띄어쓰기를 뺀 10자리 숫자, 모양이 아니면 null */
export function cleanBusinessNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s\-–—.]/g, "");
  return /^\d{10}$/.test(digits) ? digits : null;
}

export function businessNumberValid(raw: unknown): boolean {
  const digits = cleanBusinessNumber(raw);
  if (!digits) return false;
  const d = [...digits].map(Number);
  let sum = WEIGHTS.reduce((total, weight, index) => total + d[index] * weight, 0);
  sum += Math.floor((d[8] * 5) / 10);
  return (10 - (sum % 10)) % 10 === d[9];
}

/** 화면 · 답에 보이는 모양: 123-45-67890 */
export const formatBusinessNumber = (digits: string) => `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
