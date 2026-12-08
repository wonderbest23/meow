import { scopeHost } from "./scope";
import { cleanTotpSeed } from "./totp";
import { cleanTransitBox, type TransitBox } from "./transit";

/*
 * 금고형 로그인 저장 — 맡기는 항목의 종류와 모양(명세 03 (나) · (라) · (사) · 3-3 종류 표, 작업표 22 의 03 행 L049 · L053 · L064 · L083 · L142 · L147 · L148 · L149).
 *   login         사이트 아이디 · 비밀번호. 빈 칸은 보내지 않는다 — 금고가 기존 값을 그대로 둔다(참고 앱 store_login 과 같음)
 *   totp          사이트 '2단계 인증 키(선택)' — 시드는 base32 검사 뒤 봉인. 금고는 6자리 코드만 만든다(totp.ts)
 *   app_password  네이버 메일 앱 비밀번호(직접 입력 — 방법 2). 일반 비밀번호는 받지 않는다
 *   api_key       서비스 API 키 — 참고 앱은 평문(TLS)으로 서버에 보내지만 우리는 봉인한다(구현(다른 길) — 우리 규칙: 비밀은 암호문만)
 *   address       주소(이름 붙여 여러 개) · phone 전화번호(이름 붙여 여러 개) — 참고 앱의 '평문 금고'(AI 도 읽는다). 우리는 저장할 때도 잠그고, 읽기(readPlain)만 연다
 * 카드 번호는 종류에 없다(법 검토 전 — 기존 금고 규칙 그대로).
 * 비밀 칸(비밀번호 · 2단계 키 · 앱 비밀번호 · API 키)은 손님 브라우저에서 작업 서버 공개키로 잠근 상자(transit.ts)로만 받는다 — 오늘창업 서버는 모양만 본다.
 * 스위치 AGENT_VAULT_LOGIN_ENABLED="1" 일 때만 열린다(기본 꺼짐 · 운영자만). 시험: scripts/agent-vault-login.test.ts
 */
export const VAULT_LOGIN_ENV = "AGENT_VAULT_LOGIN_ENABLED";
export const vaultLoginEnabled = (env: Record<string, string | undefined> = process.env) => env[VAULT_LOGIN_ENV] === "1";
/** 일의 금고 카드가 아닌 대화 로그인 카드(AI 가 낸 카드 — 사이트 이름만 안다)의 값 — 작업 서버가 이 손님의 일 가운데 금고 카드를 기다리는 그 사이트로 바꾼다. 기다리는 일이 없으면 받지 않는다(저장하지 않는다) */
export const WAITING_RUN_SITE = "waiting-run.invalid";

export const VAULT_ITEM_KINDS = ["login", "totp", "app_password", "api_key", "address", "phone"] as const;
export type VaultItemKind = typeof VAULT_ITEM_KINDS[number];
/** 읽어도 되는(AI 가 볼 수 있는) 종류 — 참고 앱 '평문 금고' */
export const PLAIN_READABLE_KINDS: readonly VaultItemKind[] = ["address", "phone"];

/** 주소 · 전화 · API 키 · 앱 비밀번호의 자리 이름 — 사이트가 아니라 이 손님의 항목 묶음 */
export const ADDRESS_SITE = "vault.address";
export const PHONE_SITE = "vault.phone";
export const NAVER_MAIL_SITE = "mail.naver.com";
export const apiKeySite = (provider: string) => `apikey.${provider}`;
/** 앱 비밀번호를 받는 서비스 — 지금은 네이버 메일 하나(참고 앱과 같음) */
export const APP_PASSWORD_PROVIDERS = { naver_mail: { site: NAVER_MAIL_SITE, label: "네이버 메일" } } as const;
export type AppPasswordProvider = keyof typeof APP_PASSWORD_PROVIDERS;

export type AddressFacts = { name: string; label: string; recipient: string; line1: string; line2: string; city: string; state: string; postal_code: string; country: string };
export type PhoneFacts = { name: string; label: string; number: string };

/** 손님 기기 → 오늘창업 → 작업 서버로 가는 한 항목(비밀은 상자) */
export type VaultItemInput =
  | { kind: "login"; site: string; username?: string; password?: TransitBox; totp?: TransitBox; /** 일의 금고 카드에서 '저장'을 골랐다 — 사이트가 로그인을 받아 준 뒤에만 저장(trial.ts) */ remember?: true }
  | { kind: "app_password"; provider: AppPasswordProvider; username: string; password: TransitBox }
  | { kind: "api_key"; provider: string; apiKey: TransitBox }
  | ({ kind: "address" } & AddressFacts)
  | ({ kind: "phone" } & PhoneFacts);

export type VaultItemError = { field: string };
const text = (value: unknown, max: number) => (typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");
const PROVIDER = /^[a-z0-9_]{2,40}$/;
const NAVER_ID = /^[a-z0-9][a-z0-9_-]{4,19}(@naver\.com)?$/;

/** 아이디 — 이메일 · 아이디 · 전화번호 어느 것이든(빈 칸이면 ""). 200자까지 */
export const cleanUsername = (value: unknown) => text(value, 200);

/** 오늘창업 서버가 받는 모양 — 비밀은 상자 모양만, 평문 칸은 글자 모양만. 틀리면 어느 칸인지(값은 돌려주지 않는다) */
export function cleanVaultItem(raw: unknown): { ok: true; item: VaultItemInput } | { ok: false; field: string } {
  const item = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const box = (value: unknown) => (value === undefined || value === null ? undefined : cleanTransitBox(value) ?? null);
  if (item.kind === "login") {
    const site = scopeHost(text(item.site, 200));
    if (!site) return { ok: false, field: "site" };
    const username = cleanUsername(item.username), password = box(item.password), totp = box(item.totp);
    if (password === null) return { ok: false, field: "password" };
    if (totp === null) return { ok: false, field: "totp" };
    if (!username && !password && !totp) return { ok: false, field: "username" };
    return { ok: true, item: { kind: "login", site, ...(username ? { username } : {}), ...(password ? { password } : {}), ...(totp ? { totp } : {}), ...(item.remember === true ? { remember: true as const } : {}) } };
  }
  if (item.kind === "app_password") {
    if (item.provider !== "naver_mail") return { ok: false, field: "provider" };
    const username = text(item.username, 60).toLowerCase(), password = box(item.password);
    if (!NAVER_ID.test(username)) return { ok: false, field: "username" };
    if (!password) return { ok: false, field: "password" };
    return { ok: true, item: { kind: "app_password", provider: "naver_mail", username, password } };
  }
  if (item.kind === "api_key") {
    const provider = text(item.provider, 40), apiKey = box(item.apiKey);
    if (!PROVIDER.test(provider)) return { ok: false, field: "provider" };
    if (!apiKey) return { ok: false, field: "apiKey" };
    return { ok: true, item: { kind: "api_key", provider, apiKey } };
  }
  if (item.kind === "address") {
    const facts = cleanAddress(item);
    return "field" in facts ? { ok: false, field: facts.field } : { ok: true, item: { kind: "address", ...facts } };
  }
  if (item.kind === "phone") {
    const facts = cleanPhone(item);
    return "field" in facts ? { ok: false, field: facts.field } : { ok: true, item: { kind: "phone", ...facts } };
  }
  return { ok: false, field: "kind" };
}

/** 주소 — 참고 앱 vault_put_address 칸 그대로(name · label · recipient · line1 · line2 · city · state · postal_code · country) */
export function cleanAddress(raw: Record<string, unknown>): AddressFacts | VaultItemError {
  const facts: AddressFacts = { name: text(raw.name, 30), label: text(raw.label, 30), recipient: text(raw.recipient, 40), line1: text(raw.line1, 120), line2: text(raw.line2, 120), city: text(raw.city, 40), state: text(raw.state, 40), postal_code: text(raw.postal_code, 12), country: text(raw.country, 2).toUpperCase() || "KR" };
  if (!facts.name) return { field: "name" };
  if (!facts.recipient) return { field: "recipient" };
  if (!facts.line1) return { field: "line1" };
  if (!/^[A-Za-z0-9 -]{3,12}$/.test(facts.postal_code)) return { field: "postal_code" };
  if (!/^[A-Z]{2}$/.test(facts.country)) return { field: "country" };
  return facts;
}

/** 전화번호 — 참고 앱 vault_put_phone 칸 그대로(name · label · number). 번호는 숫자 · + 만 남긴다 */
export function cleanPhone(raw: Record<string, unknown>): PhoneFacts | VaultItemError {
  const facts: PhoneFacts = { name: text(raw.name, 30), label: text(raw.label, 30), number: text(raw.number, 20).replace(/[\s().-]/g, "") };
  if (!facts.name) return { field: "name" };
  if (!/^\+?\d{8,15}$/.test(facts.number)) return { field: "number" };
  return facts;
}

/** 작업 서버가 상자를 연 뒤 — 2단계 키는 base32 검사(틀리면 저장하지 않는다) */
export const cleanOpenedTotp = cleanTotpSeed;
/** 앱 비밀번호 · API 키 · 비밀번호 — 비어 있지 않고 1KB 까지 */
export const cleanOpenedSecret = (value: string) => (value.length > 0 && value.length <= 1024 && !/[\u0000-\u001f]/.test(value) ? value : null);

/** 금고 목록의 손님에게 보일 이름 */
export function vaultItemLabel(item: VaultItemInput): string {
  if (item.kind === "login") return `${item.site} 로그인`;
  if (item.kind === "app_password") return `${APP_PASSWORD_PROVIDERS[item.provider].label} 앱 비밀번호`;
  if (item.kind === "api_key") return `${item.provider} API 키`;
  return item.name;
}
