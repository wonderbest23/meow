/** 손님 도메인(늘 www. 로 연결한다 — lib/landing/custom-domain.ts)이면 그 주소, 우리 주소 · 그 밖이면 null. robots.txt · 사이트맵이 자기 주소만 말하게 */
export function customerSiteHost(raw: string | null | undefined): string | null {
  const host = (raw ?? "").split(",", 1)[0].trim().toLowerCase().replace(/:\d+$/, "");
  return /^www(\.[a-z0-9-]+){2,}$/.test(host) && !host.endsWith("oneulstart.com") ? host : null;
}
