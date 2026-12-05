import { IDENTITY_LABEL, IDENTITY_PARTS, IDENTITY_SITE, type IdentityFacts, type IdentityPart } from "../identity";
import type { SealedAccess, SealedRefView, SecretPart } from "../run/types";
import { ADDRESS_SITE, APP_PASSWORD_PROVIDERS, apiKeySite, PHONE_SITE, PLAIN_READABLE_KINDS, type AddressFacts, type AppPasswordProvider, type PhoneFacts } from "../vault-login/items";
import { fillAllowed, scopeHost } from "../vault-login/scope";
import { cleanTotpSeed, totpCode } from "../vault-login/totp";
import type { VaultCustody } from "../vault-phone/runner-keys";
import { open, rewrap, seal, type Binding, type Envelope, type KeyRing } from "./crypto";
import type { SealedKind, SealedRow, SealedStore } from "./store";

/*
 * 봉인된 금고 — 사이트 로그인(아이디 · 비밀번호)과 로그인 상태(쿠키 묶음)를 잠가 둔다.
 * 규칙(scripts/agent-vault-sealed.test.ts 가 고정):
 *   · 꺼내는 함수가 없다. use(…, sink) 는 값을 돌려주지 않고, sink(드라이버에 넣는 일) 안에서만 평문이 있다.
 *   · 목록(refs)은 겉모습(이름 · 사이트 · 종류)만 준다.
 *   · 카드 번호 · 주민등록번호 원문은 받지 않는다 — 넣는 함수가 셋(putLogin · putSession · putIdentity)뿐이고 그 자리가 없다.
 *   · 본인확인 정보(이름 · 생년월일 · 휴대폰)는 손님마다 한 줄(자리 IDENTITY_SITE). use 는 그 가운데 한 가지씩만 sink 에 준다.
 *   · 지우면 암호문 줄이 실제로 사라진다.
 *   · 오류 글 · 직렬화(JSON) · 글로 바꾸기에 평문이 나오지 않는다.
 * 금고형 로그인(lib/agent/vault-login — 스위치 AGENT_VAULT_LOGIN_ENABLED, scripts/agent-vault-login.test.ts 가 고정):
 *   · saveLogin 은 빈 칸을 기존 값으로 둔다(참고 앱 store_login). 처음 맡길 때는 아이디 · 비밀번호 둘 다 있어야 한다
 *   · 2단계 키(totp)는 base32 검사 뒤 봉인. use(…, "totp") 는 시드가 아니라 6자리 코드만 sink 에 준다 — 시드를 내주는 길은 없다(R3)
 *   · 채우는 범위: use 에 지금 페이지(at.host)를 주면 그 사이트 · 하위 주소 · 같은 서비스 묶음(scope.ts)에서만 연다
 *   · 주소 · 전화는 읽어도 되는 종류(참고 앱 '평문 금고') — refs 의 text 에 한 줄로 실린다. 나머지 종류는 refs 에 값이 없다
 * 보관처 둘(2026-12-06): 서버 금고(작업 서버 열쇠 AGENT_VAULT_KEY — 웹 손님) · 휴대폰 금고(phone — 휴대폰이 빌려준 열쇠, lib/agent/vault-phone/runner-keys.ts).
 *   휴대폰 금고 손님의 새 항목은 휴대폰 열쇠로만 잠근다(허락이 없으면 만들지 않는다). 줄의 keyVersion 이 p 로 시작하면 휴대폰 금고 줄.
 */

type LoginSecret = { username: string; password: string };
/** 로그인 맡기기 — 빈 칸(undefined · "")은 기존 값 그대로 */
export type LoginUpdate = { username?: string; password?: string };
/** 채우는 자리 — 지금 페이지의 호스트 */
export type FillAt = { host: string };
const NOT_IN_SCOPE = "이 사이트에는 저장한 로그인을 넣지 않아요";
const addressLine = (facts: Partial<AddressFacts>) => [facts.postal_code ? `(${facts.postal_code})` : "", facts.line1, facts.line2, facts.city, facts.state].filter(Boolean).join(" ") + (facts.recipient ? ` · 받는 분 ${facts.recipient}` : "");

// 보관처 고르기 — 금고 겉(클래스)에는 평문을 돌려주는 함수를 두지 않는다(이 파일 안에서만 쓰는 함수, 내보내지 않음)
function sealWith(ring: KeyRing, phone: VaultCustody | null, binding: Binding, plain: string): Promise<Envelope> {
  return phone?.custodyOf(binding.customerId) === "phone" ? phone.seal(binding, plain) : seal(ring, binding, plain);
}
function unsealWith(ring: KeyRing, phone: VaultCustody | null, binding: Binding, envelope: Envelope): Promise<string> {
  if (!envelope.keyVersion.startsWith("p")) return open(ring, binding, envelope);
  if (!phone) throw new Error("금고를 열지 못했어요");
  return phone.open(binding, envelope);
}

export class SealedVault {
  constructor(private readonly store: SealedStore, private readonly ring: KeyRing, private readonly now: () => Date = () => new Date(), private readonly phone: VaultCustody | null = null) {}

  private async sealInto(customerId: string, site: string, kind: SealedKind, label: string, plain: string): Promise<SealedRefView> {
    if (!customerId || !site) throw new Error("금고에 넣을 자리가 올바르지 않아요");
    const id = crypto.randomUUID();
    const envelope = await sealWith(this.ring, this.phone, { id, customerId, site, kind }, plain);
    await this.store.put({ ...envelope, id, customerId, site, kind, label, createdAt: this.now().toISOString(), lastUsedAt: null });
    return { id, site, kind, label };
  }

  /** 사이트 아이디 · 비밀번호 맡기기 — 손님이 직접 넣은 값만 */
  putLogin(customerId: string, site: string, label: string, login: LoginSecret): Promise<SealedRefView> {
    return this.sealInto(customerId, site, "login", label, JSON.stringify({ username: login.username, password: login.password }));
  }

  /** 로그인 상태(쿠키 묶음) 맡기기 — 손님이 '다음부터 자동으로 로그인'에 동의했을 때만 부른다 */
  putSession(customerId: string, site: string, label: string, data: string): Promise<SealedRefView> {
    return this.sealInto(customerId, site, "session", label, data);
  }

  /** 본인확인 정보 맡기기 — 손님이 전용 입력 카드에 직접 넣은 값만. 다시 맡기면 바뀐다 */
  putIdentity(customerId: string, facts: IdentityFacts): Promise<SealedRefView> {
    return this.sealInto(customerId, IDENTITY_SITE, "identity", IDENTITY_LABEL, JSON.stringify({ name: facts.name, birth: facts.birth, phone: facts.phone }));
  }

  /** 사이트 로그인 맡기기 · 바꾸기 — 빈 칸은 기존 값을 그대로 둔다. 처음이면 아이디 · 비밀번호 둘 다 있어야 한다 */
  async saveLogin(customerId: string, site: string, update: LoginUpdate): Promise<SealedRefView> {
    const host = scopeHost(site);
    if (!host) throw new Error("금고에 넣을 자리가 올바르지 않아요");
    let current: LoginSecret = { username: "", password: "" };
    const had = (await this.store.list(customerId)).find((row) => row.kind === "login" && row.site === host);
    if (had) {
      const row = await this.store.get(customerId, had.id);
      if (row) { try { current = JSON.parse(await open(this.ring, { id: row.id, customerId: row.customerId, site: row.site, kind: row.kind }, row)) as LoginSecret; } catch { throw new Error("금고를 열지 못했어요"); } }
    }
    const next = { username: update.username || current.username, password: update.password || current.password };
    if (!next.username || !next.password) throw new Error("아이디와 비밀번호를 넣어 주세요");
    return this.putLogin(customerId, host, `${host} 로그인`, next);
  }

  /** 사이트 2단계 인증 키 — base32 검사 뒤 봉인. 시드는 다시 나오지 않는다 */
  async putTotp(customerId: string, site: string, seed: string): Promise<SealedRefView> {
    const host = scopeHost(site), clean = cleanTotpSeed(seed);
    if (!host) throw new Error("금고에 넣을 자리가 올바르지 않아요");
    if (!clean) throw new Error("2단계 인증 키 모양이 올바르지 않아요");
    return this.sealInto(customerId, host, "totp", `${host} 2단계 인증 키`, clean);
  }

  /** 앱 비밀번호(네이버 메일 — 직접 입력) */
  async putAppPassword(customerId: string, provider: AppPasswordProvider, username: string, password: string): Promise<SealedRefView> {
    const service = APP_PASSWORD_PROVIDERS[provider];
    if (!service || !username || !password) throw new Error("금고에 넣을 값이 올바르지 않아요");
    return this.sealInto(customerId, service.site, "app_password", `${service.label} 앱 비밀번호`, JSON.stringify({ username, password }));
  }

  /** 서비스 API 키 — 봉인(참고 앱은 평문으로 보낸다 — 우리는 잠근다) */
  async putApiKey(customerId: string, provider: string, apiKey: string): Promise<SealedRefView> {
    if (!/^[a-z0-9_]{2,40}$/.test(provider) || !apiKey) throw new Error("금고에 넣을 값이 올바르지 않아요");
    return this.sealInto(customerId, apiKeySite(provider), "api_key", `${provider} API 키`, apiKey);
  }

  /** 주소 · 전화 — 이름마다 하나(같은 이름이면 바뀐다) */
  putAddress(customerId: string, facts: AddressFacts): Promise<SealedRefView> { return this.sealInto(customerId, ADDRESS_SITE, "address", facts.name, JSON.stringify(facts)); }
  putPhone(customerId: string, facts: PhoneFacts): Promise<SealedRefView> { return this.sealInto(customerId, PHONE_SITE, "phone", facts.name, JSON.stringify(facts)); }

  /** 읽어도 되는 종류(주소 · 전화)의 한 줄 — 다른 종류면 null */
  private async lineOf(row: SealedRow): Promise<string | null> {
    if (!PLAIN_READABLE_KINDS.includes(row.kind as never)) return null;
    const full = row.ciphertext ? row : await this.store.get(row.customerId, row.id);
    if (!full) return null;
    try {
      const facts = JSON.parse(await open(this.ring, { id: full.id, customerId: full.customerId, site: full.site, kind: full.kind }, full)) as Partial<AddressFacts & PhoneFacts>;
      return row.kind === "phone" ? `${facts.label || facts.name}: ${facts.number ?? ""}` : `${facts.label || facts.name}: ${addressLine(facts)}`;
    } catch { return null; }
  }

  /** 겉모습 목록 — 값은 없다. 주소 · 전화만 한 줄(text)이 실린다 */
  async refs(customerId: string): Promise<SealedRefView[]> {
    const views: SealedRefView[] = [];
    for (const row of await this.store.list(customerId)) {
      const text = await this.lineOf(row);
      views.push({ id: row.id, site: row.site, kind: row.kind, label: row.label, ...(text ? { text } : {}) });
    }
    return views;
  }

  /** 값을 쓴다 — 돌려주지 않는다. sink 가 끝나면 평문은 어디에도 남지 않는다 */
  async use(customerId: string, refId: string, part: SecretPart, sink: (plain: string) => Promise<void>, at?: FillAt): Promise<void> {
    const row = await this.store.get(customerId, refId);
    if (!row) throw new Error("금고에 없는 항목이에요");
    const identityPart = (IDENTITY_PARTS as readonly string[]).includes(part);
    /*
     * 종류와 부분이 맞아야 한다 — 로그인 상태는 session, 로그인 · 앱 비밀번호는 username · password, 2단계 키는 totp(6자리 코드), API 키는 password(값 한 칸),
     * 본인확인 정보는 name · birth · phone 만. 주소 · 전화는 use 로 쓰지 않는다(refs 의 text)
     */
    const fits = row.kind === "session" ? part === "session"
      : row.kind === "login" || row.kind === "app_password" ? part === "username" || part === "password"
      : row.kind === "totp" ? part === "totp"
      : row.kind === "api_key" ? part === "password"
      : row.kind === "identity" ? identityPart : false;
    if (!fits) throw new Error("금고 항목의 종류가 맞지 않아요");
    // 채우는 범위 — 그 사이트 · 하위 주소 · 같은 서비스 묶음에서만(at 을 주면). 열기 전에 본다
    if (at && (row.kind === "login" || row.kind === "totp" || row.kind === "app_password") && !fillAllowed(row.site, at.host)) throw new Error(NOT_IN_SCOPE);
    const plain = await unsealWith(this.ring, this.phone, { id: row.id, customerId: row.customerId, site: row.site, kind: row.kind }, row);
    let value = plain;
    if (row.kind === "login" || row.kind === "app_password") {
      let login: LoginSecret;
      try { login = JSON.parse(plain) as LoginSecret; } catch { throw new Error("금고를 열지 못했어요"); }
      value = part === "username" ? login.username : login.password;
    } else if (row.kind === "totp") {
      // 시드는 여기서만 열리고 코드로 바뀐다 — sink 가 받는 것은 6자리뿐
      try { value = await totpCode(plain, this.now().getTime()); } catch { throw new Error("금고를 열지 못했어요"); }
    } else if (row.kind === "identity") {
      let facts: Partial<IdentityFacts>;
      try { facts = JSON.parse(plain) as Partial<IdentityFacts>; } catch { throw new Error("금고를 열지 못했어요"); }
      value = facts[part as IdentityPart] ?? "";
      if (!value) throw new Error("금고를 열지 못했어요");
    }
    // sink 가 던진 오류에는 값이 섞였을 수 있다 — 내용을 버리고 새 오류로 바꾼다
    try { await sink(value); } catch { throw new Error("금고 값을 넣지 못했어요"); }
    // 쓴 때를 적지 못해도(저장소가 잠깐 안 됨) 이미 넣은 값은 쓴 것이다 — 작업을 멈추지 않는다
    try { await this.store.touch(customerId, refId, this.now().toISOString()); } catch { /* 다음에 쓸 때 다시 적힌다 */ }
  }

  /** 사이트 연결 끊기 — 그 사이트의 로그인 · 2단계 키 · 로그인 상태를 모두 실제로 지운다(참고 앱 [연결 끊기] = 금고에서 영구 삭제). 지운 줄 수 */
  async removeSite(customerId: string, site: string): Promise<number> {
    const host = scopeHost(site);
    if (!host) return 0;
    let removed = 0;
    for (const row of await this.store.list(customerId)) if (row.site === host && (row.kind === "login" || row.kind === "totp" || row.kind === "session")) removed += await this.store.remove(customerId, row.id);
    return removed;
  }

  /** 저장한 로그인 지우기 — 줄을 실제로 지운다 */
  async remove(customerId: string, refId: string): Promise<boolean> { return (await this.store.remove(customerId, refId)) > 0; }
  /** 이 손님의 금고 전부 지우기(탈퇴 · '저장한 로그인 모두 지우기') */
  removeAll(customerId: string): Promise<number> { return this.store.removeAll(customerId); }

  /** 열쇠를 바꾼 뒤 — 이 손님의 줄을 지금 열쇠로 다시 감싼다(내용은 열지 않는다). 바꾼 줄 수 */
  async rotate(customerId: string): Promise<number> {
    let changed = 0;
    for (const listed of await this.store.list(customerId)) {
      // 목록에는 암호문이 없을 수 있다(원격 저장소) — 한 줄씩 다시 읽는다
      const row = await this.store.get(customerId, listed.id);
      // 휴대폰 금고 줄은 휴대폰 열쇠 몫 — 서버 열쇠로 다시 감싸지 않는다
      if (!row || row.keyVersion.startsWith("p")) continue;
      const next = await rewrap(this.ring, { id: row.id, customerId: row.customerId, site: row.site, kind: row.kind }, row);
      if (next.keyVersion !== row.keyVersion) { await this.store.put({ ...row, ...next }); changed++; }
    }
    return changed;
  }

  /** 손님 한 명에게 묶인 창구 — 엔진(runner)은 이것만 안다 */
  forCustomer(customerId: string): SealedAccess {
    return {
      refs: () => this.refs(customerId),
      use: (refId, part, sink, at) => this.use(customerId, refId, part, sink, at),
      saveSession: async (site, label, data) => { await this.putSession(customerId, site, label, data); },
    };
  }

  /** 기록 · 직렬화에 금고가 딸려 들어가도 아무것도 나오지 않는다 */
  toJSON() { return "[봉인된 금고]"; }
  toString() { return "[봉인된 금고]"; }
}
