/**
 * 손님 글 · 근거를 글자 수 한도로 자르는 곳은 모두 이 함수 하나다(lib/cs-* 전체 — 톡톡 · 카카오도 이것을 쓴다).
 * 글자(코드 포인트) 단위로 자른다: UTF-16 으로 자르면 이모지 같은 글자가 반쪽(짝 없는 글자)으로 남아 AI 요청 · 데이터베이스 JSON 이 깨진다.
 */
export function cutChars(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = "";
  let count = 0;
  for (const char of text) {
    if (count >= max) break;
    out += char;
    count++;
  }
  return out;
}
