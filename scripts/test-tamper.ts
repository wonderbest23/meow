/*
 * 시험에서 서명 · 봉인을 '한 글자 바꾸기' — 반드시 실제 바이트가 바뀌게 한다.
 * 끝 글자를 정해 둔 글자(AA)로 덮으면 원래 값이 같을 때 바뀐 것이 없고(무작위 값이면 약 1,000번에 한 번 시험이 우연히 떨어진다),
 * base64url 의 마지막 글자는 남는 비트가 있어 바꿔도 같은 바이트로 풀릴 수 있다.
 */
const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** at 자리 글자의 여섯 비트 가운데 맨 아래 비트를 뒤집는다 — 늘 다른 글자가 되고, 그 자리가 담은 바이트가 바뀐다 */
export function flipChar(text: string, at: number): string {
  const value = B64URL.indexOf(text[at] ?? "");
  if (value < 0) throw new Error(`base64url 글자가 아니다: ${JSON.stringify(text[at])} @${at}`);
  return `${text.slice(0, at)}${B64URL[value ^ 1]}${text.slice(at + 1)}`;
}

/** 끝에서 둘째 글자의 맨 아래 비트를 뒤집는다 — 길이가 어떻든 그 비트는 마지막 바이트에 들어 있다(끝쪽을 안 보는 확인을 잡는다) */
export const flipTail = (text: string): string => flipChar(text, text.length - 2);
