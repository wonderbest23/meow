import { open, seal, type Binding, type Envelope, type KeyRing } from "../agent/vault-sealed/crypto";
import { connectKeyRingFromEnv } from "../connect/config";

/*
 * 빌링키(나이스페이 bid) 봉인 — 카드 번호는 받지도 저장하지도 않는다(카드는 나이스페이 결제창에서만). 빌링키도 평문 칸이 없다.
 * 봉투: lib/agent/vault-sealed/crypto.ts 의 AES-256-GCM 봉투 그대로. 봉투는 참여 번호 · 계정 해시 · 'nicepay' · 'funding_billkey' 에 묶인다
 * (다른 참여 줄로 옮겨 붙이면 열리지 않는다).
 *
 * 어느 열쇠 고리를 쓰나 — **CONNECT_VAULT_KEY(연결 열쇠 고리)**. 까닭:
 *   1) 빌링키를 여는 곳은 사이트 워커뿐이다(마감 결제 · 빌링키 삭제). 작업 서버(손님 사이트 로그인을 여는 AGENT_VAULT_KEY 쪽)는 펀딩 돈에 닿을 일이 없다 —
 *      작업 서버 열쇠로 잠그면 브라우저를 다루는 서버가 결제 수단까지 열 수 있게 된다.
 *   2) CONNECT_VAULT_KEY 는 이미 운영 워커 비밀값이고, '바깥 업체 열쇠를 사이트가 잠가 두었다가 서버에서만 쓴다'는 같은 종류의 비밀을 잠근다
 *      (MCP OAuth 토큰). 새 비밀값을 하나 더 만들지 않아도 된다.
 *   3) "v2:…,v1:…" 바꾸기 모양을 이미 읽는다 — 열쇠를 바꿀 때 예전 봉투도 열린다.
 *   PROFILE_VAULT_KEY(금고 이름표)는 아직 운영에 없다(secret 상태)라 고르지 않았다.
 * 열쇠가 없으면(null) 카드 등록을 받지 않는다 — 평문으로 두는 길이 없다.
 *
 * 창업자 정산 계좌(은행 · 계좌번호 · 예금주 — 운영자가 직접 이체할 곳)도 같은 봉투 · 같은 열쇠 고리로 봉인한다.
 *   봉투는 모집 번호 · 계정 해시 · 'bank' · 'funding_payout_account' 에 묶인다. 여는 곳은 운영자 지급 화면(관리자 세션) 하나뿐 —
 *   사건 기록 · 로그 · 창업자 · 참여자 응답에는 평문을 싣지 않는다(scripts/funding-guards.test.ts). 열쇠가 없으면 계좌를 받지 않는다.
 */
export type SealedBillkey = { pledgeId: string; ownerHash: string; envelope: Envelope };

const bindingOf = (pledgeId: string, ownerHash: string): Binding => ({ id: pledgeId, customerId: ownerHash, site: "nicepay", kind: "funding_billkey" });

export async function sealBillkey(ring: KeyRing, pledgeId: string, ownerHash: string, bid: string): Promise<SealedBillkey> {
  if (!bid) throw new Error("FUNDING_BILLKEY_EMPTY");
  return { pledgeId, ownerHash, envelope: await seal(ring, bindingOf(pledgeId, ownerHash), bid) };
}

export async function openBillkey(ring: KeyRing, sealed: SealedBillkey): Promise<string> {
  return open(ring, bindingOf(sealed.pledgeId, sealed.ownerHash), sealed.envelope);
}

export type PayoutAccount = { bank: string; number: string; holder: string };
export type SealedPayoutAccount = { campaignId: string; ownerHash: string; envelope: Envelope };

const accountBinding = (campaignId: string, ownerHash: string): Binding => ({ id: campaignId, customerId: ownerHash, site: "bank", kind: "funding_payout_account" });

/** 계좌 모양 다듬기 — 은행 이름 · 예금주는 앞뒤 공백만, 번호는 숫자와 - 만. 빈 칸이 있으면 null */
export function cleanPayoutAccount(raw: unknown): PayoutAccount | null {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const bank = text(body.bank, 30), holder = text(body.holder, 40), number = text(body.number, 30).replace(/[^0-9-]/g, "");
  return bank && holder && /^[0-9][0-9-]{5,28}[0-9]$/.test(number) ? { bank, number, holder } : null;
}

export async function sealPayoutAccount(ring: KeyRing, campaignId: string, ownerHash: string, account: PayoutAccount): Promise<SealedPayoutAccount> {
  return { campaignId, ownerHash, envelope: await seal(ring, accountBinding(campaignId, ownerHash), JSON.stringify(account)) };
}

export async function openPayoutAccount(ring: KeyRing, sealed: SealedPayoutAccount): Promise<PayoutAccount> {
  const value = JSON.parse(await open(ring, accountBinding(sealed.campaignId, sealed.ownerHash), sealed.envelope)) as PayoutAccount;
  return { bank: String(value.bank ?? ""), number: String(value.number ?? ""), holder: String(value.holder ?? "") };
}

let cache: { raw: string | undefined; ring: Promise<KeyRing | null> } | null = null;
/** 워커 비밀값에서 한 번 읽어 둔다(값을 기록하지 않는다) */
export function fundingKeyRing(): Promise<KeyRing | null> {
  const raw = process.env.CONNECT_VAULT_KEY;
  if (!cache || cache.raw !== raw) cache = { raw, ring: connectKeyRingFromEnv() };
  return cache.ring;
}
