/*
 * 저장한 로그인을 채워도 되는 곳 — "저장한 로그인은 그 사이트와 하위 주소, 같은 서비스의 나라별 사이트에만 채워져요"(참고 앱 도움말 connect/save-login, 명세 03 L051).
 *   그 사이트      저장한 사이트 이름과 같은 호스트(앞의 www. 는 뗀다)
 *   하위 주소      저장한 사이트의 하위 도메인(nid.naver.com 은 naver.com 에 저장한 로그인을 받는다). 위로는 가지 않는다
 *   같은 서비스    아래 표(SERVICE_GROUPS)의 한 묶음 — 나라별 주소. 표에 없는 사이트는 묶음이 없다(이름이 비슷하다고 묶지 않는다)
 * 사이트마다 코드를 덧붙이지 않는다: 묶음은 이 표 한 곳의 데이터다. 금고(vault-sealed/vault.ts use)가 채우기 직전에 이 함수로 거른다.
 * 시험: scripts/agent-vault-login.test.ts
 */

/** 같은 서비스의 나라별 주소 묶음 — 묶음 안 어느 주소에 저장해도 묶음 전체에 채운다 */
export const SERVICE_GROUPS: readonly (readonly string[])[] = [
  ["amazon.com", "amazon.co.jp", "amazon.co.uk", "amazon.de", "amazon.fr", "amazon.it", "amazon.es", "amazon.ca", "amazon.com.au", "amazon.in", "amazon.sg"],
  ["google.com", "google.co.kr", "google.co.jp", "google.co.uk", "google.de", "google.fr"],
  ["ebay.com", "ebay.co.uk", "ebay.de", "ebay.com.au"],
  ["booking.com"],
  ["agoda.com"],
  ["apple.com", "icloud.com"],
  ["microsoft.com", "live.com", "outlook.com"],
  ["coupang.com", "coupangeats.com"],
  ["naver.com"],
  ["kakao.com", "daum.net"],
] as const;

/** 호스트 정리 — 소문자 · 끝의 점 · 앞의 www. 를 떼고, 주소를 넣어도 호스트만. 모양이 틀리면 "" */
export function scopeHost(raw: string): string {
  let host = raw.trim().toLowerCase();
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(host)) { try { host = new URL(host).hostname; } catch { return ""; } }
  host = host.replace(/:\d+$/, "").replace(/\.$/, "").replace(/^www\./, "");
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) ? host : "";
}

const under = (host: string, base: string) => host === base || host.endsWith(`.${base}`);

/** 이 사이트에 저장한 로그인이 채워지는 주소 묶음(그 사이트 + 같은 서비스) — 하위 주소는 fillAllowed 가 따로 본다 */
export function fillScope(site: string): string[] {
  const base = scopeHost(site);
  if (!base) return [];
  const group = SERVICE_GROUPS.find((members) => members.some((member) => under(base, member)));
  return group ? [...new Set([base, ...group])] : [base];
}

/** 지금 페이지(pageHost)에 site 에 저장한 로그인을 채워도 되는가 */
export function fillAllowed(site: string, pageHost: string): boolean {
  // 이름 모양이 아닌 자리(내 컴퓨터의 시험 사이트 localhost:포트 등)는 글자가 똑같을 때만
  if (site.trim().toLowerCase() === pageHost.trim().toLowerCase() && site.trim()) return true;
  const page = scopeHost(pageHost);
  if (!page) return false;
  return fillScope(site).some((base) => under(page, base));
}
