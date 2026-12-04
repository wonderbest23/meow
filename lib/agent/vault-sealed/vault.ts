import { IDENTITY_LABEL, IDENTITY_PARTS, IDENTITY_SITE, type IdentityFacts, type IdentityPart } from "../identity";
import type { SealedAccess, SealedRefView, SecretPart } from "../run/types";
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
 * 보관처 둘(2026-12-06): 서버 금고(작업 서버 열쇠 AGENT_VAULT_KEY — 웹 손님) · 휴대폰 금고(phone — 휴대폰이 빌려준 열쇠, lib/agent/vault-phone/runner-keys.ts).
 *   휴대폰 금고 손님의 새 항목은 휴대폰 열쇠로만 잠근다(허락이 없으면 만들지 않는다). 줄의 keyVersion 이 p 로 시작하면 휴대폰 금고 줄.
 */

type LoginSecret = { username: string; password: string };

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

  /** 겉모습 목록 — 값은 없다 */
  async refs(customerId: string): Promise<SealedRefView[]> {
    return (await this.store.list(customerId)).map((row) => ({ id: row.id, site: row.site, kind: row.kind, label: row.label }));
  }

  /** 값을 쓴다 — 돌려주지 않는다. sink 가 끝나면 평문은 어디에도 남지 않는다 */
  async use(customerId: string, refId: string, part: SecretPart, sink: (plain: string) => Promise<void>): Promise<void> {
    const row = await this.store.get(customerId, refId);
    if (!row) throw new Error("금고에 없는 항목이에요");
    const identityPart = (IDENTITY_PARTS as readonly string[]).includes(part);
    // 종류와 부분이 맞아야 한다 — 로그인 상태는 session, 로그인은 username · password, 본인확인 정보는 name · birth · phone 만
    const fits = row.kind === "session" ? part === "session" : row.kind === "login" ? part === "username" || part === "password" : identityPart;
    if (!fits) throw new Error("금고 항목의 종류가 맞지 않아요");
    const plain = await unsealWith(this.ring, this.phone, { id: row.id, customerId: row.customerId, site: row.site, kind: row.kind }, row);
    let value = plain;
    if (row.kind === "login") {
      let login: LoginSecret;
      try { login = JSON.parse(plain) as LoginSecret; } catch { throw new Error("금고를 열지 못했어요"); }
      value = part === "username" ? login.username : login.password;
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
      use: (refId, part, sink) => this.use(customerId, refId, part, sink),
      saveSession: async (site, label, data) => { await this.putSession(customerId, site, label, data); },
    };
  }

  /** 기록 · 직렬화에 금고가 딸려 들어가도 아무것도 나오지 않는다 */
  toJSON() { return "[봉인된 금고]"; }
  toString() { return "[봉인된 금고]"; }
}
