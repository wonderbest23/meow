import { AI_TRANSFER_POLICY_HREF, HOMEPAGE_PHOTO_POLICY_HREF, HOMEPAGE_PHOTO_TRANSFER } from "../platform-legal/domain";
import { photoConsentAgreed, type PhotoConsent } from "./photo-consent";
import { AI_CONSENT_SIGNUP_LABEL } from "./ai-consent-text";

/*
 * 내 계정(/plan/me)의 동의 표 — 동의 종류 × 상태 × 바꾼 때를 한곳에서 정한다(2026-12-06 '내 계정' 빈 줄 채우기).
 * 화면(components/account-consents/AccountConsents.tsx)은 이 표를 그리기만 하고, 서버(app/api/account/consents)는 종류마다 이미 있는 기록을 읽는다:
 *   terms · privacy   가입 때 받은 필수 동의 — 표 account_consents(읽기만). 끄는 길은 회원 탈퇴뿐이라 단추가 없다. 기록이 없는 계정에는 줄을 만들지 않는다
 *   ai-transfer       AI 국외 이전 — 계정 기록 app_metadata.ai_transfer_consent(바꾸는 길은 /api/consent/ai 그대로). 끄면 AI 길이 서버 문에서 막힌다
 *   stage-alerts      진행 단계 안내 문자 — 표 account_alert_contacts(바꾸는 길은 /api/account/alerts 그대로). 끄면 발송 목록(listEnabledAlertContacts)에서 빠진다
 *   marketing         광고성 정보 수신 — 계정 기록 app_metadata.marketing_consent(새 칸 · 새 표 없음). 끄면 광고 알림 꾸러미가 만들어지지 않는다(adConsentFor)
 *   homepage-photos   홈페이지 AI 사진 구글 전송 — 계정 기록 app_metadata.homepage_photo_consent(바꾸는 길은 /api/consent/homepage-photos). 끄면 사진 만들기가 서버에서 막힌다(403).
 *                     기능이 꺼져 있고 기록도 없는 계정에는 줄을 만들지 않는다(서버가 정한다). 기록이 없으면 동의 안 함. 2026-12-17
 * '전문 보기'는 이미 있는 문서로 잇기만 한다(약관 · 처리방침 본문은 여기서 바꾸지 않는다). 광고 수신은 따로 된 문서가 없어 줄 설명 한 줄만 둔다.
 * 규칙 시험: scripts/account-consents.test.ts(끄면 그 동작이 멈춤) · 화면 scripts/ui-rules.d/account-consents.mjs(375px)
 */
export const ACCOUNT_CONSENT_KINDS = [
  { id: "terms", label: "이용약관 동의", required: true, doc: "/plan/info?doc=terms", change: null, stops: null },
  { id: "privacy", label: "개인정보 수집·이용 동의", required: true, doc: "/plan/info?doc=privacy", change: null, stops: null },
  { id: "ai-transfer", label: AI_CONSENT_SIGNUP_LABEL, required: false, doc: AI_TRANSFER_POLICY_HREF, change: "/api/consent/ai", stops: "AI 에 보내는 모든 길(대화 · 계획서 · 대행)" },
  { id: "stage-alerts", label: "진행 단계 안내 문자 수신 동의", required: false, doc: "/plan/settings/preferences#pref-stage-alerts", change: "/api/account/alerts", stops: "진행 단계 안내 문자" },
  { id: "marketing", label: "광고성 정보 수신 동의", required: false, doc: null, change: "/api/account/consents", stops: "광고 알림" },
  { id: "homepage-photos", label: "홈페이지 AI 시안 · 사진 구글 전송 동의", required: false, doc: HOMEPAGE_PHOTO_POLICY_HREF, change: "/api/consent/homepage-photos", stops: "홈페이지 AI 시안 · 사진 만들기" },
] as const;
export type AccountConsentKind = (typeof ACCOUNT_CONSENT_KINDS)[number]["id"];
/** 광고 수신 줄 설명(따로 된 문서가 없어 이 한 줄이 전부) — 받는 것 · 방법 · 끄는 곳 */
export const MARKETING_CONSENT_LINE = "새 기능 · 혜택 소식을 앱 알림으로 보내요. 여기서 언제든 끌 수 있어요.";
/** 홈페이지 AI 사진 줄 설명 — 받는 곳 · 나라 · 쓰는 곳은 처리방침과 같은 자료에서. 자세한 항목 · 보관은 '전문 보기' */
export const HOMEPAGE_PHOTO_CONSENT_LINE = `${HOMEPAGE_PHOTO_TRANSFER.purpose}에 쓸 장면 설명 글을 ${HOMEPAGE_PHOTO_TRANSFER.to}(${HOMEPAGE_PHOTO_TRANSFER.country})로 보내요. 여기서 언제든 끌 수 있어요.`;
export const SENDER_NAME = "오늘창업";

/** 한 줄 — agreed: 지금 동의 상태 · at: 그 상태로 바뀐 때(모르면 null) · registered: 진행 단계 안내처럼 번호를 먼저 등록해야 켤 수 있는 종류에서 등록 여부 */
export type ConsentRow = { id: AccountConsentKind; agreed: boolean; at: string | null; registered?: boolean };

/** 가입 때 필수 동의 기록(account_consents) */
export type SignupConsent = { termsAgreed: boolean; privacyAgreed: boolean; agreedAt: string } | null;
/** 광고 수신 기록 — 계정 메타데이터 marketing_consent. 없으면 받지 않음 */
export type MarketingConsent = { agreed: boolean; changedAt: string } | null;
export type MarketingConsentStore = { read(userId: string): Promise<MarketingConsent>; write(userId: string, value: MarketingConsent): Promise<boolean> };

const isoOrNull = (value: unknown) => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);

export function readMarketingConsent(appMetadata: unknown): MarketingConsent {
  const value = (appMetadata as { marketing_consent?: unknown } | null | undefined)?.marketing_consent as { agreed?: unknown; changedAt?: unknown } | null | undefined;
  const changedAt = isoOrNull(value?.changedAt);
  if (!value || typeof value.agreed !== "boolean" || !changedAt) return null;
  return { agreed: value.agreed, changedAt };
}

/** 광고 알림을 보내도 되는가 — 동의 기록이 '동의'일 때만. 읽지 못하면 보내지 않는다 */
export async function adConsentFor(store: MarketingConsentStore, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const saved = await store.read(userId).catch(() => null);
  return saved?.agreed === true;
}

/** 켜고 끄기 — 바꾼 때를 지금으로 적는다. 저장이 실패하면 바뀐 척하지 않는다 */
export async function setMarketingConsent(store: MarketingConsentStore, userId: string, agreed: boolean, now: Date): Promise<ConsentRow | null> {
  const value = { agreed, changedAt: now.toISOString() };
  const saved = await store.write(userId, value).catch(() => false);
  return saved ? { id: "marketing", agreed, at: value.changedAt } : null;
}

export function memoryMarketingStore(map = new Map<string, MarketingConsent>()): MarketingConsentStore {
  return {
    async read(userId) { return map.get(userId) ?? null; },
    async write(userId, value) { map.set(userId, value); return true; },
  };
}

/** 종류마다 이미 있는 기록 → 표 줄(표 순서 그대로). 필수 동의 기록이 없는 계정에는 그 두 줄을 만들지 않는다 */
export function consentRows(input: {
  signup: SignupConsent;
  ai: { agreed: boolean; agreedAt: string | null };
  alerts: { agreedAt: string; disabledAt: string | null } | null;
  marketing: MarketingConsent;
  /** 홈페이지 AI 사진 구글 전송 동의 기록 — 넘기지 않으면(undefined) 줄을 만들지 않는다. null 은 '기록 없음 = 동의 안 함' */
  homepagePhotos?: PhotoConsent;
}): ConsentRow[] {
  const rows: ConsentRow[] = [];
  for (const kind of ACCOUNT_CONSENT_KINDS) {
    if (kind.id === "terms" || kind.id === "privacy") {
      if (!input.signup) continue;
      rows.push({ id: kind.id, agreed: kind.id === "terms" ? input.signup.termsAgreed : input.signup.privacyAgreed, at: isoOrNull(input.signup.agreedAt) });
    } else if (kind.id === "ai-transfer") {
      rows.push({ id: kind.id, agreed: input.ai.agreed, at: input.ai.agreed ? isoOrNull(input.ai.agreedAt) : null });
    } else if (kind.id === "stage-alerts") {
      const on = Boolean(input.alerts && input.alerts.disabledAt === null);
      rows.push({ id: kind.id, agreed: on, at: input.alerts ? isoOrNull(on ? input.alerts.agreedAt : input.alerts.disabledAt) : null, registered: Boolean(input.alerts) });
    } else if (kind.id === "homepage-photos") {
      if (input.homepagePhotos === undefined) continue;
      // 옛 문구에 한 동의는 동의로 보이지 않는다(서버 문도 그렇게 본다)
      rows.push({ id: kind.id, agreed: photoConsentAgreed(input.homepagePhotos), at: input.homepagePhotos?.changedAt ?? null });
    } else {
      rows.push({ id: kind.id, agreed: input.marketing?.agreed === true, at: input.marketing?.changedAt ?? null });
    }
  }
  return rows;
}

/** 계정 정보 줄 — 우리가 실제로 가진 값만(없는 칸은 만들지 않는다). 이메일은 화면이 로그인 정보에서 이미 보인다 */
export type AccountInfoRow = { id: "name" | "phone"; label: string; value: string };
export function accountInfoRows(input: { userMetadata: unknown; email: string | null; alertPhoneMasked: string | null }): AccountInfoRow[] {
  const meta = (input.userMetadata ?? {}) as Record<string, unknown>;
  const raw = [meta.full_name, meta.name, meta.nickname].find((value) => typeof value === "string" && value.trim());
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ").slice(0, 40) : "";
  const rows: AccountInfoRow[] = [];
  // 이름 칸에 이메일이 들어온 계정(간편 가입 일부)은 이름이 아니다
  if (name && name !== input.email && !name.includes("@")) rows.push({ id: "name", label: "이름", value: name });
  // 번호는 가린 값만 — 진행 단계 안내에 등록한 번호(가입 때 번호를 받지 않는다)
  if (input.alertPhoneMasked && /^\d{3}-•{4}-\d{4}$/.test(input.alertPhoneMasked)) rows.push({ id: "phone", label: "전화번호", value: input.alertPhoneMasked });
  return rows;
}

/** 바꾼 때 — 화면 한 줄('2026. 12. 6.', 한국 날짜). 기기 · 서버의 날짜 모양 설정에 따라 달라지지 않게 직접 만든다 */
export function consentDay(iso: string | null): string | null {
  const at = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(at)) return null;
  const kst = new Date(at + 9 * 3600_000);
  return `${kst.getUTCFullYear()}. ${kst.getUTCMonth() + 1}. ${kst.getUTCDate()}.`;
}
/** 바꾼 뒤 알림 한 줄 — 보내는 곳 · 날짜 · 결과(정보통신망법 수신 동의 처리 결과 알림) */
export const marketingResultLine = (row: ConsentRow) => `${SENDER_NAME} 광고성 정보 수신 ${row.agreed ? "동의" : "거부"}를 ${consentDay(row.at) ?? "오늘"} 처리했어요.`;
