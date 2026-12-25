/**
 * 로그인 뒤 돌아갈 내부 경로만 통과시킨다(열린 리다이렉트 방지).
 * "/\evil.com"은 브라우저가 "//evil.com"으로 바꿔 외부로 나가므로, 같은 출처로 해석되는 경로만 받는다.
 * "/.//evil.com"처럼 점을 접은 뒤에야 "//evil.com"이 되는 주소도 있어, 접은 결과를 한 번 더 본다. 탭 · 줄바꿈은 브라우저가 지우므로 아예 받지 않는다.
 * 주소에 같은 이름이 두 번 오면 값이 배열로 온다 — 첫 값만 본다.
 */
export function safeNextPath(value: string | readonly string[] | null | undefined): string | null {
  const raw: unknown = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || /[\\\t\n\r]/.test(raw)) return null;
  try {
    const base = "https://oneulstart.invalid";
    const url = new URL(raw, base);
    if (url.origin !== base || url.pathname.startsWith("//")) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
