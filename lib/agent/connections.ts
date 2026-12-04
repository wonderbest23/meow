import { urlAllowed } from "./run/guard";
import { loginSaveAllowed } from "./run/site-policy";

/*
 * 앱 · 서비스 연결 — 손님이 서버 가상 브라우저에서 그 서비스에 한 번 직접 로그인해 두면, 그 로그인 상태(쿠키 묶음)를 봉인된 금고에 두고 다음 일부터 로그인 없이 쓴다.
 * 공식 연동(서비스 회사의 승인 · 심사)이 아니라 손님 본인의 로그인이다. 아이디 · 비밀번호 · 인증번호는 손님만 넣고, 우리는 받지도 저장하지도 않는다.
 *
 * 이 파일은 순수 데이터다 — 서비스마다 코드에 조건을 덧붙이지 않고 여기 한 줄을 고친다. 규칙 시험: scripts/agent-connections.test.ts
 *   status   ready  연결할 수 있다 · soon 준비 중(화면에 보이되 시작할 수 없다) · blocked 자동 브라우저를 막아 연결할 수 없다(사유 한 줄)
 *   verified 로그인 화면이 실제로 열리는 것을 본 것만 true(확인한 날 · 방식은 probe). 못 본 것은 soon 으로 둔다
 *   site     로그인 상태(쿠키)가 속한 주소 끝 — 금고의 자리 이름이기도 하다. allow 는 로그인하는 동안 갈 수 있는 주소 끝(그 밖으로 나가면 멈춘다)
 *   loginPage 아직 로그인 화면임을 알리는 주소 모양 — [다 했어요]를 눌렀는데 주소가 여기에 맞거나 비밀번호 칸이 보이면 '아직 로그인되지 않았어요'
 *   로그인 상태를 받아도 되는지(save)는 따로 적지 않는다 — 사이트별 표(lib/agent/run/site-policy.ts) 하나에서 나온다(정부 사이트는 받지 않는다)
 *   keepDays 이만큼 쓰지 않으면 금고에서 지운다
 * 사이트의 자동화 차단은 속이지 않는다: 막는 사이트는 blocked 로 정직하게 보인다.
 */
export type ConnectionCategory = "sell" | "promo" | "work" | "gov" | "money";
export const CONNECTION_CATEGORIES: ReadonlyArray<{ id: ConnectionCategory; label: string }> = [
  { id: "sell", label: "판매" }, { id: "promo", label: "홍보" }, { id: "work", label: "업무" }, { id: "gov", label: "정부" }, { id: "money", label: "금융" },
];
export type ConnectionStatus = "ready" | "soon" | "blocked";
/** 로그인 화면을 열어 본 결과 — ok: 로그인 화면이 떴다 · blocked: 막혔다(403 · 접속 불가 안내) · none: 열어 보지 않았다 */
export type ProbeResult = "ok" | "blocked" | "none";

export type AgentConnection = {
  id: string;
  name: string;
  category: ConnectionCategory;
  /** 한 줄 설명 — 연결해 두면 무엇을 해 줄 수 있는지(사업하는 사람 기준) */
  summary: string;
  loginUrl: string;
  site: string;
  allow: readonly string[];
  loginPage: readonly RegExp[];
  /** 로그인 단계 안내(팝업의 번호 붙은 단계) — 없으면 기본 문구 */
  guide?: readonly string[];
  keepDays: number;
  status: ConnectionStatus;
  /** soon · blocked 의 까닭 한 줄(손님에게 보인다) */
  reason?: string;
  verified: boolean;
  /** 열어 본 기록 — 창 없는 크롬 / 화면 있는 크롬(이 Mac) / 컨테이너의 화면 있는 크롬. 아무것도 입력하지 않고 로그인 화면까지만 */
  probe: { at: string; headless: ProbeResult; headed: ProbeResult; container?: ProbeResult; /** 로그인 화면이 뜬 주소(확인한 것) — 판별 규칙이 이 주소를 '아직 로그인 전'으로 보는지 시험이 확인한다 */ landed?: string };
};

export const CONNECTION_KEEP_DAYS = 30;
export const CONNECT_DONE = "다 했어요";
const DEFAULT_GUIDE = ["아래 화면에서 아이디와 비밀번호를 직접 넣어요", "로그인을 끝까지 마쳐요(2단계 인증이 나오면 그것까지)", `아래 [${CONNECT_DONE}]를 눌러요`] as const;

export const AGENT_CONNECTIONS: readonly AgentConnection[] = [
  { id: "naver", name: "네이버", category: "sell", summary: "스마트스토어 입점 · 플레이스 등록을 로그인 없이 이어서 해요.",
    loginUrl: "https://nid.naver.com/nidlogin.login", site: "naver.com", allow: ["naver.com"], loginPage: [/^https:\/\/nid\.naver\.com\//],
    keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-03", headless: "ok", headed: "ok", container: "ok", landed: "https://nid.naver.com/nidlogin.login" } },
  { id: "coupang-wing", name: "쿠팡 판매자센터", category: "sell", summary: "쿠팡에 상품을 올리고 주문을 살필 때 로그인 없이 이어서 해요.",
    loginUrl: "https://wing.coupang.com/", site: "coupang.com", allow: ["coupang.com"], loginPage: [/^https:\/\/xauth\.coupang\.com\//, /^https:\/\/wing\.coupang\.com\/sso\/login/],
    keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-03", headless: "blocked", headed: "ok", container: "ok", landed: "https://xauth.coupang.com/auth/realms/seller/protocol/openid-connect/auth?response_type=code&client_id=wing" } },
  { id: "baemin-ceo", name: "배민 사장님", category: "sell", summary: "배민 가게 정보 · 메뉴를 손볼 때 로그인 없이 이어서 해요.",
    loginUrl: "https://self.baemin.com/", site: "baemin.com", allow: ["baemin.com"], loginPage: [/^https:\/\/biz-member\.baemin\.com\//],
    keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-03", headless: "none", headed: "ok", landed: "https://biz-member.baemin.com/login?returnUrl=https%3A%2F%2Fself.baemin.com%2F" } },
  { id: "daangn-business", name: "당근 비즈니스", category: "sell", summary: "동네 가게 소식과 광고를 올릴 때 써요.",
    loginUrl: "https://business.daangn.com/", site: "daangn.com", allow: ["daangn.com"], loginPage: [],
    keepDays: 30, status: "soon", reason: "로그인 화면을 확인하고 있어요.", verified: false, probe: { at: "2026-12-03", headless: "none", headed: "none" } },
  { id: "instagram", name: "인스타그램", category: "promo", summary: "가게 계정에 글을 올리고 반응을 살필 때 로그인 없이 이어서 해요.",
    loginUrl: "https://www.instagram.com/accounts/login/", site: "instagram.com", allow: ["instagram.com"], loginPage: [/instagram\.com\/accounts\/(login|onetap|emailsignup)/, /instagram\.com\/challenge\//, /two_factor/],
    keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-03", headless: "ok", headed: "ok", container: "ok", landed: "https://www.instagram.com/accounts/login/" } },
  { id: "kakao-business", name: "카카오 비즈니스", category: "promo", summary: "카카오톡 채널을 만들고 소식을 보낼 때 로그인 없이 이어서 해요.",
    loginUrl: "https://accounts.kakao.com/login/?continue=https%3A%2F%2Fbusiness.kakao.com%2Fdashboard%2F", site: "kakao.com", allow: ["kakao.com"], loginPage: [/^https:\/\/accounts\.kakao\.com\//],
    keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-03", headless: "none", headed: "ok", landed: "https://accounts.kakao.com/login/?continue=https%3A%2F%2Fbusiness.kakao.com%2Fdashboard%2F#login" } },
  { id: "google", name: "구글", category: "work", summary: "캘린더에 일정을 넣고 메일을 살필 때 써요.",
    loginUrl: "https://accounts.google.com/", site: "google.com", allow: ["google.com"], loginPage: [/^https:\/\/accounts\.google\.com\//],
    // 로그인 화면은 열리지만(2026-12-03), 구글은 자동으로 조종되는 브라우저의 로그인을 거절하는 일이 알려져 있다 — 손님 로그인으로 확인하기 전에는 열지 않는다
    keepDays: 30, status: "soon", reason: "구글 로그인이 되는지 확인하고 있어요.", verified: false, probe: { at: "2026-12-03", headless: "ok", headed: "ok" } },
  { id: "gabia", name: "가비아", category: "work", summary: "도메인을 사고 연결할 때 로그인 없이 이어서 해요.",
    loginUrl: "https://my.gabia.com/", site: "gabia.com", allow: ["gabia.com"], loginPage: [/^https:\/\/accounts\.gabia\.com\//],
    keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-03", headless: "ok", headed: "ok", landed: "https://accounts.gabia.com/?&origin_site=https%3A%2F%2Fmy.gabia.com&target_url=%2Fdashboard" } },
  { id: "hometax", name: "홈택스", category: "gov", summary: "사업자등록 · 세금 신고 때 써요.",
    loginUrl: "https://hometax.go.kr/", site: "hometax.go.kr", allow: ["hometax.go.kr"], loginPage: [],
    guide: ["아래 화면에서 인증 회사(카카오톡 · PASS 등)를 골라요", "이름 · 생년월일 · 휴대폰 번호를 넣고 [인증 요청]을 눌러요", "휴대폰의 그 앱에서 승인해요", `화면에서 [인증 완료]를 누른 뒤, 아래 [${CONNECT_DONE}]를 눌러요`],
    keepDays: 0, status: "ready", reason: "정부 사이트라 로그인 상태를 저장하지 않아요. 쓸 때마다 직접 인증해 주세요.", verified: true, probe: { at: "2026-12-03", headless: "ok", headed: "ok" } },
  { id: "gov24", name: "정부24", category: "gov", summary: "통신판매업 신고 같은 민원을 낼 때 써요.",
    loginUrl: "https://www.gov.kr/", site: "gov.kr", allow: ["gov.kr"], loginPage: [],
    keepDays: 0, status: "blocked", reason: "정부24는 자동 브라우저 접속을 막아요. 앱에서 직접 여는 방식으로 준비하고 있어요.", verified: true, probe: { at: "2026-12-03", headless: "none", headed: "blocked" } },
];

export const findConnection = (id: unknown): AgentConnection | undefined => (typeof id === "string" ? AGENT_CONNECTIONS.find((item) => item.id === id) : undefined);

const hostOf = (siteOrUrl: string): string => { const text = siteOrUrl.trim().toLowerCase(); try { return new URL(text.includes("://") ? text : `https://${text}`).hostname; } catch { return ""; } };
const owns = (suffix: string, host: string) => host === suffix || host.endsWith(`.${suffix}`);

/** 주소(또는 금고의 자리 이름)가 속한 연결 — 작업 설명서의 사이트 · 금고 줄을 연결 항목에 잇는다 */
export function connectionForSite(siteOrUrl: string, list: readonly AgentConnection[] = AGENT_CONNECTIONS): AgentConnection | undefined {
  const host = hostOf(siteOrUrl);
  return host ? list.find((item) => owns(item.site, host)) : undefined;
}

/** 이 서비스의 로그인 상태를 금고에 받는가 — 사이트별 표 하나에서 나온다 */
export const connectionSaves = (connection: Pick<AgentConnection, "loginUrl">): boolean => loginSaveAllowed(connection.loginUrl);
/** 지금 [연결]을 시작할 수 있는가 — 열려 있고(ready) 로그인 상태를 받는 서비스만. 받지 않는 서비스(홈택스)는 쓸 때마다 인증한다 */
export const connectionStartable = (connection: AgentConnection | undefined): boolean => Boolean(connection && connection.status === "ready" && connectionSaves(connection));
export const connectionGuide = (connection: Pick<AgentConnection, "guide">): string[] => [...(connection.guide ?? DEFAULT_GUIDE)];
/** 쓰지 않으면 지우는 날 수 — 금고 줄의 자리 이름으로 찾는다(모르는 자리는 기본 30일) */
export const keepDaysFor = (site: string): number => connectionForSite(site)?.keepDays ?? CONNECTION_KEEP_DAYS;

/** 사이트가 접속을 막았다는 화면인가 — 그러면 손님에게 넘기지 않고 '연결할 수 없어요'로 끝낸다(확인 도구도 같은 규칙으로 본다) */
const BLOCK_WORDS = /access denied|403 forbidden|접속이 불가능|접근이 (차단|거부)|비정상적인 접근|unusual traffic/i;
export const blockedScreen = (screen: { title: string; text: string }): boolean => BLOCK_WORDS.test(screen.title) || BLOCK_WORDS.test(screen.text.slice(0, 600));

/** 로그인이 끝났는가 — 주소가 허용 범위 안이고, 로그인 화면 주소가 아니며, 비밀번호 칸이 보이지 않을 때만 */
export function connectionSignedIn(connection: Pick<AgentConnection, "allow" | "loginPage">, screen: { url: string; hasPassword: boolean }): boolean {
  if (screen.url === "about:blank" || !urlAllowed(screen.url, connection.allow)) return false;
  if (screen.hasPassword) return false;
  return !connection.loginPage.some((pattern) => pattern.test(screen.url));
}

/** 손님 화면에 주는 모양 — 주소 · 판별 규칙 · 확인 기록은 싣지 않는다 */
export type PublicConnection = { id: string; name: string; category: ConnectionCategory; summary: string; status: ConnectionStatus; reason: string | null; saves: boolean };
export const publicConnection = (item: AgentConnection): PublicConnection => ({ id: item.id, name: item.name, category: item.category, summary: item.summary, status: item.status, reason: item.reason ?? null, saves: connectionSaves(item) });

/** 이름 뒤에 '을/를' — 받침에 맞춘다(한글이 아니면 '를') */
export function withObject(name: string): string {
  const code = name.trim().charCodeAt(name.trim().length - 1);
  const final = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : false;
  return `${name}${final ? "을" : "를"}`;
}
