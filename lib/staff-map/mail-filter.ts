import { cadenceFromDates } from "./cadence";
import type { SignalKind, SourceMail, WorkSignal } from "./types";

/*
 * 메일 거름 — 훑기 첫 단계(코드). 작은 가게의 받은 메일은 9할이 알림 · 광고다(2026-12-06 운영자 메일함 관찰: 45일 약 135묶음 중 사람이 쓴 것 한 줌, 90일에 보낸 메일 1통).
 *   sent    보낸 편지함 — 일 지도의 주 재료(드라이브 파일과 함께)
 *   human   사람이 쓴 받은 메일 — 자동 발송 표시가 하나도 없는 것. 내가 답장한 묶음 · 첨부 있는 것이 먼저 쓰인다(group.ts 의 점수)
 *   auto    자동 발송 — 아래 표시 중 하나라도 있으면. 일 지도 재료로 쓰지 않고 '되풀이 신호'로만 쓴다(정기 결제일 · 크레딧 경고 · 읽지 않은 메시지 알림)
 * 자동 발송 표시(메일 머리글 · 보낸 주소 · 구글 분류) — 업종 · 사이트마다 따로 두지 않는 일반 규칙 하나:
 *   List-Unsubscribe 머리글 · Precedence: bulk|list|junk · Auto-Submitted: no 가 아닌 값 · 보낸 주소 앞부분이 no-reply · notification 같은 기계 주소 · 구글 분류(광고 · 소셜 · 업데이트 · 포럼)
 * 신호 낱말표도 업종이 아니라 알림의 종류다(한국어 · 영어). 알림이 가리키는 서비스는 보낸 주소의 등록 도메인(예: market.example) — 개인 메일 도메인(gmail · naver …)이면 신호로 쓰지 않는다(사람이다).
 */
export type MailClass = "sent" | "human" | "auto";

const MACHINE_LOCAL = /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|notifications?|notify|noti|alerts?|newsletters?|news|marketing|promo(?:tion)?s?|mailer(?:-daemon)?|postmaster|bounces?|billing|receipts?|invoices?|payments?|accounts?|security|updates?|system|automated|auto|digest|reminders?)(?:[-_.+][a-z0-9._-]*)?$/i;
const AUTO_LABELS = new Set(["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_UPDATES", "CATEGORY_FORUMS", "SPAM"]);
/** 개인 메일 도메인 — 이 도메인의 상대는 '개인'(손님 · 지인)으로 센다 */
export const PERSONAL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "naver.com", "daum.net", "hanmail.net", "kakao.com", "nate.com", "hotmail.com", "outlook.com", "live.com", "msn.com",
  "yahoo.com", "yahoo.co.kr", "icloud.com", "me.com", "mac.com", "korea.com", "empas.com", "paran.com", "dreamwiz.com", "proton.me", "protonmail.com",
  // 시험 자료(lib/staff-map/fixtures.ts)의 개인 메일 — .example 은 예약된 도메인이라 실제 메일이 없다
  "personal.example",
]);
const SECOND_LEVEL = new Set(["co", "or", "go", "ne", "ac", "re", "pe", "com", "net", "org", "gov", "edu", "kg", "es", "ms", "hs", "sc", "mil"]);

export const addressDomain = (address: string) => (address.split("@")[1] ?? "").trim().toLowerCase();
/** 등록 도메인(mail.market.co.kr → market.co.kr). 서비스 이름으로만 쓴다 */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const take = labels[labels.length - 1].length === 2 && SECOND_LEVEL.has(labels[labels.length - 2]) ? 3 : 2;
  return labels.slice(-take).join(".");
}
export const isPersonalDomain = (domain: string) => PERSONAL_DOMAINS.has(registrableDomain(domain));

export function mailClass(mail: SourceMail): MailClass {
  if (mail.sent || mail.labels.includes("SENT")) return "sent";
  return autoMarks(mail).length ? "auto" : "human";
}
/** 자동 발송 표시 — 무엇 때문에 자동으로 봤는지(시험이 읽는다) */
export function autoMarks(mail: SourceMail): string[] {
  const marks: string[] = [];
  if (mail.listUnsubscribe) marks.push("list-unsubscribe");
  if (mail.precedence && /^(bulk|list|junk)$/i.test(mail.precedence.trim())) marks.push("precedence");
  if (mail.autoSubmitted && mail.autoSubmitted.trim().toLowerCase() !== "no") marks.push("auto-submitted");
  if (MACHINE_LOCAL.test(mail.from.address.split("@")[0] ?? "")) marks.push("machine-sender");
  if (mail.labels.some((label) => AUTO_LABELS.has(label))) marks.push("category");
  return marks;
}

/** 알림 종류 낱말표 — 위에서부터 먼저 맞는 것(크레딧 경고에 '결제'가 섞여도 크레딧으로) */
const SIGNAL_WORDS: ReadonlyArray<{ kind: SignalKind; test: RegExp }> = [
  { kind: "unread", test: /읽지\s*않은|안\s*읽은|새\s*(?:메시지|쪽지|댓글|문의|채팅|DM)|메시지를?\s*보냈|문의가?\s*(?:도착|왔|접수|들어)|답변을?\s*기다|unread|new\s+(?:message|messages|comment|inquiry|chat)|sent\s+you\s+a\s+message|waiting\s+for\s+(?:your\s+)?(?:reply|response)/i },
  { kind: "credit", test: /크레딧|잔액|잔여|한도|소진|부족|사용량|충전|credits?\b|quota|balance|usage\s+limit|running\s+low|low\s+balance|exceeded|top\s*up/i },
  { kind: "billing", test: /결제|청구|영수증|자동\s*이체|구독|갱신|납부|정기\s*결제|invoice|receipt|payment|billing|charged|renewal|subscription/i },
];
export const signalKindOf = (subject: string): SignalKind | null => SIGNAL_WORDS.find((item) => item.test.test(subject))?.kind ?? null;

/** 자동 메일 → 되풀이 신호(종류 × 서비스). 같은 신호가 두 번 이상일 때만 */
export function buildSignals(autoMails: ReadonlyArray<SourceMail>, now: Date, max = 8): WorkSignal[] {
  const groups = new Map<string, { kind: SignalKind; service: string; dates: string[] }>();
  for (const mail of autoMails) {
    const kind = signalKindOf(mail.subject);
    const domain = addressDomain(mail.from.address);
    if (!kind || !domain || isPersonalDomain(domain)) continue;
    const service = registrableDomain(domain);
    const key = `${kind}:${service}`;
    const group = groups.get(key) ?? { kind, service, dates: [] };
    group.dates.push(mail.at);
    groups.set(key, group);
  }
  const signals: WorkSignal[] = [];
  for (const group of groups.values()) {
    if (group.dates.length < 2) continue;
    const timing = cadenceFromDates(group.dates, now);
    if (!timing) continue;
    signals.push({ kind: group.kind, service: group.service, count: group.dates.length, cadence: timing.cadence, lastOn: timing.lastOn, nextOn: timing.nextOn });
  }
  const order = { unread: 0, credit: 1, billing: 2 } as const;
  return signals.sort((a, b) => order[a.kind] - order[b.kind] || b.count - a.count || a.service.localeCompare(b.service)).slice(0, max);
}
