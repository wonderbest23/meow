/*
 * 주소 규칙 — 일이 무엇이든(작업 설명서가 있든 없든) 서버 브라우저가 갈 수 있는 곳은 "https 공개 사이트"뿐이다.
 * 예전에는 일마다 허용 사이트 목록에 기대어 안전을 지켰다. 무슨 일이든 맡으려면 목록이 아니라 규칙이어야 한다(scripts/agent-general.test.ts 규칙 1).
 *   스킴     https 만. file · chrome · data · javascript · blob · view-source · ftp · ws · http 는 모두 막는다(about:blank 만 예외)
 *   주소     사설 · 내부 주소는 막는다 — 127.0.0.0/8 · 10/8 · 172.16/12 · 192.168/16 · 169.254/16(클라우드 메타데이터) · 0/8 · 100.64/10 · ::1 · fc00::/7 · fe80::/10 ·
 *            IPv4 를 품은 IPv6 · localhost · *.localhost · *.internal · *.local · *.lan · 점 없는 이름(사내 이름)
 *   우리 것   오늘창업 자신의 주소(관리 화면 · 금고 API · 작업 서버)는 막는다 — 에이전트가 우리 서버에 손님 로그인 없이 닿을 일이 없다
 *   그 밖     아이디:비밀번호@ 가 든 주소 · 기본(443)이 아닌 포트는 막는다
 * 이 파일은 글자만 본다. 이름이 실제로 어디로 풀리는지(DNS)는 엔진이 가기 전에 따로 묻는다(runner.ts 의 resolveHost → privateAddress).
 * 리다이렉트 뒤의 최종 주소도 엔진이 화면을 읽기 전에 이 규칙으로 다시 본다.
 * 내 컴퓨터의 시험 사이트(http://127.0.0.1:포트)는 따로 적어 준 것만 열린다(local) — 운영 설정에는 그 목록이 없다(검증 전용 스위치일 때만 생긴다).
 */
export type UrlGate = {
  /** 내 컴퓨터의 시험 사이트 — '127.0.0.1:60391' · 'localhost:60391' 모양(포트까지 같아야). 다른 사설 주소는 여기에 적어도 열리지 않는다 */
  local?: readonly string[];
  /** 우리 자신의 주소(하위 주소 포함) — 기본 SELF_HOSTS 에 더한다 */
  self?: readonly string[];
};
export type UrlVerdict = { ok: true } | { ok: false; why: string };

/** 오늘창업 자신의 주소 — 작업 서버 주소는 환경값(AGENT_SELF_HOSTS)으로 더한다 */
export const SELF_HOSTS: readonly string[] = ["oneulstart.com"];

const LOCAL_TEST = /^(127\.0\.0\.1|localhost):\d{2,5}$/;
const INTERNAL_NAME = /(^|\.)(localhost|internal|local|lan|home|corp|intranet|localdomain|onion)$/;
const no = (why: string): UrlVerdict => ({ ok: false, why });

function ipv4Private(parts: number[]): boolean {
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 192 && b === 0 && parts[2] === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

/** IPv6 글자를 16비트 여덟 묶음으로 — 못 읽으면 null */
function ipv6Groups(text: string): number[] | null {
  let source = text;
  // 끝이 IPv4 모양(::ffff:1.2.3.4)이면 두 묶음으로 바꾼다
  const tail = source.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (tail) { const n = tail.slice(1).map(Number); if (n.some((part) => part > 255)) return null; source = `${source.slice(0, tail.index)}${((n[0] << 8) | n[1]).toString(16)}:${((n[2] << 8) | n[3]).toString(16)}`; }
  const halves = source.split("::");
  if (halves.length > 2) return null;
  const read = (half: string) => (half ? half.split(":").map((group) => (/^[0-9a-f]{1,4}$/i.test(group) ? parseInt(group, 16) : NaN)) : []);
  const head = read(halves[0]), rest = halves.length === 2 ? read(halves[1]) : [];
  if ([...head, ...rest].some(Number.isNaN)) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const gap = 8 - head.length - rest.length;
  return gap < 1 ? null : [...head, ...Array<number>(gap).fill(0), ...rest];
}

/** 사설 · 내부 · 특수 주소인가 — IPv4 · IPv6 글자를 받는다. 못 읽는 글자는 사설로 본다(가장 엄격하게) */
export function privateAddress(ip: string): boolean {
  const text = ip.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) { const parts = text.split(".").map(Number); return parts.some((part) => part > 255) || ipv4Private(parts); }
  const groups = ipv6Groups(text);
  if (!groups) return true;
  const v4 = (high: number, low: number) => ipv4Private([high >> 8, high & 255, low >> 8, low & 255]);
  // :: · ::1
  if (groups.slice(0, 7).every((group) => group === 0)) return groups[7] === 0 || groups[7] === 1 || v4(groups[6], groups[7]);
  // IPv4 를 품은 주소 — ::ffff:a.b.c.d · ::a.b.c.d · 64:ff9b::/96(NAT64) · 2002::/16(6to4)
  if (groups.slice(0, 5).every((group) => group === 0) && (groups[5] === 0xffff || groups[5] === 0)) return v4(groups[6], groups[7]);
  if (groups[0] === 0x64 && groups[1] === 0xff9b) return v4(groups[6], groups[7]);
  if (groups[0] === 0x2002) return v4(groups[1], groups[2]);
  // fc00::/7(사설) · fe80::/10(링크) · ff00::/8(멀티캐스트) · 2001:db8::/32(문서용)
  return (groups[0] & 0xfe00) === 0xfc00 || (groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xff00) === 0xff00 || (groups[0] === 0x2001 && groups[1] === 0xdb8);
}

const inList = (host: string, list: readonly string[]) => list.some((raw) => { const item = raw.trim().toLowerCase().replace(/^\.+/, ""); return Boolean(item) && (host === item || host.endsWith(`.${item}`)); });

/** 이 주소로 가도 되는가 — 글자만 보고 판단한다 */
export function checkUrl(url: string, gate: UrlGate = {}): UrlVerdict {
  if (url === "about:blank") return { ok: true };
  let parsed: URL;
  try { parsed = new URL(url); } catch { return no("주소를 읽지 못했어요"); }
  if (parsed.username || parsed.password) return no("아이디 · 비밀번호가 든 주소는 열지 않아요");
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  // 내 컴퓨터의 시험 사이트 — 따로 적어 준 것(주소 + 포트)만
  if (parsed.protocol === "http:" && LOCAL_TEST.test(parsed.host.toLowerCase())) return (gate.local ?? []).some((item) => item.trim().toLowerCase() === parsed.host.toLowerCase()) ? { ok: true } : no("내부 주소는 열지 않아요");
  if (parsed.protocol !== "https:") return no("https 사이트만 열어요");
  if (parsed.port) return no("기본이 아닌 포트는 열지 않아요");
  if (!host) return no("주소를 읽지 못했어요");
  // 숫자 주소 — URL 이 10진 · 16진 · 8진 표기를 a.b.c.d 로 고쳐 준다
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return privateAddress(host) ? no("내부 주소는 열지 않아요") : { ok: true };
  if (!host.includes(".") || INTERNAL_NAME.test(host)) return no("내부 주소는 열지 않아요");
  if (inList(host, [...SELF_HOSTS, ...(gate.self ?? [])])) return no("오늘창업 자신의 주소는 열지 않아요");
  return { ok: true };
}

export const publicUrl = (url: string, gate?: UrlGate): boolean => checkUrl(url, gate).ok;

/** 주소의 호스트(포트가 있으면 포트까지) — 못 읽으면 빈 글 */
export function hostOf(url: string): string {
  try { const parsed = new URL(url); return (parsed.port ? parsed.host : parsed.hostname).toLowerCase(); } catch { return ""; }
}

/**
 * 이 주소가 그 사이트들(과제의 사이트) 가운데 하나에 속하는가 — 'hometax.go.kr'(하위 주소 포함) 또는 '127.0.0.1:60312'(포트까지 같아야).
 * 닮은 이름(hometax.go.kr.evil.com · evilhometax.go.kr)은 속하지 않는다.
 */
export function onSites(url: string, sites: readonly string[]): boolean {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  return sites.some((raw) => {
    const item = raw.trim().toLowerCase().replace(/^www\./, "");
    if (!item) return false;
    if (item.includes(":")) return parsed.host.toLowerCase() === item;
    return host === item || host.endsWith(`.${item}`);
  });
}

/** 주소에서 '과제의 사이트' 이름 — www 를 떼고, 포트가 있으면 포트까지 */
export function siteName(url: string): string { return hostOf(url).replace(/^www\./, ""); }

/*
 * 남에게 보여도 되는 주소 — 방문한 쪽(run.pages) · 링크 카드에 적는 주소는 전부 이 한 곳을 지난다(작업 서버 runner.ts · 대화 서버 lib/talk/result-cards.ts).
 *   https 공개 주소(checkUrl 의 글자 규칙) · 길이 안 · 해시(#…)는 통째로 뗀다(로그인 콜백이 표를 해시에 싣는다)
 *   쿼리 이름이 인증 같아 보이면(아래 표) 주소 자체를 버린다 — 값만 지우지 않는다(로그인 직후 콜백 주소는 쪽으로서도 쓸모가 없다). 값이 JWT 모양이어도 버린다
 * 규칙 시험: scripts/talk-result-cards.test.ts 7)
 */
/** 쿼리 이름을 낱말로 쪼갰을 때(access_token → access · token, sessionId → session · id) 이 낱말이 하나라도 있으면 인증 값으로 본다 */
export const AUTH_QUERY_WORDS: readonly string[] = ["token", "jwt", "sid", "session", "code", "key", "apikey", "auth", "oauth", "sig", "signature", "sign", "password", "passwd", "pass", "pwd", "secret", "ticket", "otp", "credential", "credentials", "assertion", "nonce", "saml", "sso", "cookie", "hmac", "verifier"];
/** 붙여 쓴 이름(JSESSIONID · authcode · accesstoken)도 잡는 조각 — 보통 낱말에 잘 섞이지 않는 것만(key · code · sid 는 keyword · zipcode · inside 때문에 낱말로만 본다) */
export const AUTH_QUERY_PARTS: readonly string[] = ["token", "jwt", "session", "auth", "passw", "secret", "signature", "credential"];
const JWT_SHAPED = /^eyJ[\w-]{8,}\.[\w-]+\.[\w-]*$/;
export const SHAREABLE_URL_MAX = 500;
export function authQueryName(name: string): boolean {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), joined = words.join("");
  return words.some((word) => AUTH_QUERY_WORDS.includes(word)) || AUTH_QUERY_PARTS.some((part) => joined.includes(part));
}
/** 걸러진 주소(해시 없음)를 돌려준다. 남기면 안 되는 주소는 빈 글 */
export function shareableUrl(raw: unknown, max: number = SHAREABLE_URL_MAX): string {
  if (typeof raw !== "string" || !raw || raw.length > max) return "";
  let url: URL;
  try { url = new URL(raw); } catch { return ""; }
  if (url.protocol !== "https:" || url.username || url.password) return "";
  url.hash = "";
  for (const [name, value] of url.searchParams) if (authQueryName(name) || JWT_SHAPED.test(value)) return "";
  return checkUrl(url.href).ok ? url.href : "";
}
