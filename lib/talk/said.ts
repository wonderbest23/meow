/* 근거 구절 대조 — 대화 도구(lib/talk/tools.ts)와 서류 표 도구(lib/documents/fit.ts)가 같이 쓴다. 도구 표 파일을 서로 부르면 순환이라 따로 둔다 */
export const squashSaid = (value: string) => value.replace(/[\s.,!?~·"'“”‘’()]/g, "");
/** 근거 구절이 손님 말 안에 있는가 — 띄어쓰기 · 문장부호는 뜻을 바꾸지 않는다 */
export function saidByFounder(quote: string, said: readonly string[]): boolean {
  const needle = squashSaid(quote);
  return needle.length >= 1 && said.some((line) => squashSaid(line).includes(needle));
}
