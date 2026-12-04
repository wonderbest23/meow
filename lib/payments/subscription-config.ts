/*
 * 앱 구독(자동 갱신) 상품 설정(2026-12-05) — 상품 · 가격은 코드가 아니라 설정이다(사장님 차례: App Store Connect · Play Console 에 상품 등록 · 가격 · 약관 검토).
 * 대입: 기존 한 번 사는 인앱결제(lib/payments/iap-products.ts)와 같은 결제창 · 같은 구매자 표시, 상품 종류만 'subs'.
 * 대화 이용권(feat/talk-credits, 아직 원격에 없음)과 맞출 자리: 상품마다 grants.talkCredits(한 달에 주는 대화 수) — 그 갈래가 들어오면 이 값을 읽는다.
 *
 * 환경 변수(비밀값 아님 · 배포 설정에 사장님이 넣는다)
 *   IAP_SUB_ENABLED   켜기 스위치(기본 꺼짐). 켜도 운영자 계정에만 보인다(손님에게 열기 전)
 *   IAP_SUB_PRODUCTS  상품 목록 JSON — 예시:
 *     [{"id":"monthly","label":"월 구독","apple":"com.oneulstart.app.sub.monthly","google":"oneul_sub","googleBasePlan":"monthly","period":"P1M","priceLabel":"월 9,900원","perks":["대화 무제한"],"grants":{"talkCredits":300}}]
 *   모양이 틀린 줄은 버린다. 가격 글(priceLabel)은 스토어 가격을 못 읽었을 때만 보이는 자리 표시 — 실제 청구 가격은 스토어가 정한다.
 * 시험: scripts/app-subscription.test.ts
 */
export const IAP_SUB_ENABLED_ENV = "IAP_SUB_ENABLED";
export const IAP_SUB_PRODUCTS_ENV = "IAP_SUB_PRODUCTS";

export type SubProduct = {
  id: string;
  label: string;
  apple: string;
  google: string;
  googleBasePlan: string;
  period: "P1W" | "P1M" | "P3M" | "P6M" | "P1Y";
  priceLabel: string;
  perks: string[];
  grants: { talkCredits?: number };
};
type Env = Record<string, string | undefined>;

const ID = /^[a-z0-9_]{1,30}$/;
const STORE_ID = /^[A-Za-z0-9._]{1,100}$/;
const PLAN_ID = /^[a-z0-9-]{1,63}$/;
const PERIODS = new Set(["P1W", "P1M", "P3M", "P6M", "P1Y"]);
const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() && value.trim().length <= max ? value.trim() : null);

export function subEnabled(env: Env = process.env): boolean {
  return /^(1|true|on|yes)$/i.test((env[IAP_SUB_ENABLED_ENV] ?? "").trim());
}

/** 상품 목록 — 틀린 줄 · 겹치는 id · 겹치는 스토어 id 는 버린다. 설정이 없거나 깨졌으면 빈 목록(화면은 '준비 중') */
export function subProducts(env: Env = process.env): SubProduct[] {
  let rows: unknown;
  try { rows = JSON.parse(env[IAP_SUB_PRODUCTS_ENV] ?? "[]"); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const out: SubProduct[] = [];
  for (const raw of rows.slice(0, 10)) {
    const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const id = typeof row.id === "string" && ID.test(row.id) ? row.id : null;
    const apple = typeof row.apple === "string" && STORE_ID.test(row.apple) ? row.apple : null;
    const google = typeof row.google === "string" && STORE_ID.test(row.google) ? row.google : null;
    const googleBasePlan = typeof row.googleBasePlan === "string" && PLAN_ID.test(row.googleBasePlan) ? row.googleBasePlan : null;
    const label = text(row.label, 30);
    const priceLabel = text(row.priceLabel, 30) ?? "";
    const period = typeof row.period === "string" && PERIODS.has(row.period) ? (row.period as SubProduct["period"]) : null;
    if (!id || !apple || !google || !googleBasePlan || !label || !period) continue;
    if (seen.has(id) || seen.has(`a:${apple}`) || seen.has(`g:${google}:${googleBasePlan}`)) continue;
    seen.add(id); seen.add(`a:${apple}`); seen.add(`g:${google}:${googleBasePlan}`);
    const perks = Array.isArray(row.perks) ? row.perks.map((perk) => text(perk, 40)).filter((perk): perk is string => !!perk).slice(0, 5) : [];
    const credits = (row.grants as { talkCredits?: unknown } | undefined)?.talkCredits;
    out.push({ id, label, apple, google, googleBasePlan, period, priceLabel, perks, grants: Number.isInteger(credits) && (credits as number) > 0 ? { talkCredits: credits as number } : {} });
  }
  return out;
}

export function subProduct(id: unknown, env: Env = process.env): SubProduct | null {
  return typeof id === "string" ? subProducts(env).find((product) => product.id === id) ?? null : null;
}

/** 스토어 상품 id → 우리 구독 상품(애플은 상품 id, 구글은 구독 id). 한 번 사는 상품이면 null */
export function subProductByStoreId(platform: "ios" | "android", storeId: string, env: Env = process.env): SubProduct | null {
  return subProducts(env).find((product) => (platform === "ios" ? product.apple : product.google) === storeId) ?? null;
}

export const PERIOD_LABEL: Record<SubProduct["period"], string> = { P1W: "매주", P1M: "매달", P3M: "3개월마다", P6M: "6개월마다", P1Y: "매년" };
