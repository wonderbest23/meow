import { OFFICES, type BusinessTag, type Office, type OfficeOffer } from "./offices";
import type { AgentVault } from "./types";

/*
 * 사무실 주소 후보 고르기 — 실제 AI · 서버를 부르지 않는 순수 함수(규칙 시험 scripts/agent-offices.test.ts).
 * 조건에 맞는지(공식 사이트에서 확인됨 · 사업자등록 주소 가능 · 내 업종을 막지 않음)로 먼저 묶고, 묶음 안은 낮은 가격순(같은 통화 · 같은 단위일 때)이다.
 * 값이 같을 때만 온라인 계약 · 지역 · 이름 순. 광고 · 제휴 순서는 없다.
 * 이유 한 줄은 업체 표의 값에서만 만든다 — 표에 없는 말을 지어내지 않는다.
 */
export type OfficeWhere = "kr" | "abroad";
export type OfficeWish = { where: OfficeWhere; offer: OfficeOffer; /** 찾는 지역(예: '서울 마포구') — 없으면 지역으로 가리지 않는다 */ region?: string; };

/** 손님 사업에서 읽은 것 — autoVault(lib/agent/vault.ts) 값과 온라인 판매 여부(sellsOnline) */
export type OfficeProfile = { industry: string; tags: BusinessTag[]; region: string; online: boolean };

export const BUSINESS_TAG_LABEL: Record<BusinessTag, string> = {
  food: "음식 · 식품", manufacturing: "제조", "online-sales": "온라인 판매(통신판매업)", wholesale: "도소매 · 유통", lodging: "숙박", finance: "금융 · 대부 · 가상자산", license: "허가 · 등록이 필요한 업종", construction: "건설", education: "학원 · 교습", medical: "의료 · 건강기능식품",
};

/** 업종 · 파는 것 글에서 '안 되는 업종' 안내와 견줄 꼬리표를 읽는다 — 낱말이 분명할 때만(모르면 꼬리표 없음 = 경고 없음, 화면이 '업종 제한은 업체에 확인'을 늘 덧붙인다) */
const TAG_WORDS: Array<[BusinessTag, RegExp]> = [
  ["food", /음식|식당|카페|반찬|도시락|베이커리|제과|제빵|떡|김치|밀키트|식품|요리|조리|배달\s*전문|주점|술집|디저트|커피/],
  ["manufacturing", /제조|공방|생산\s*(시설|공장)|식품\s*가공|공장|반찬|떡|김치|수제/],
  ["wholesale", /도매|소매|도소매|유통|무역|수입|수출|구매\s*대행|쇼핑몰|스마트\s*스토어|오픈\s*마켓|판매업/],
  ["lodging", /숙박|숙소|민박|게스트\s*하우스|펜션|호텔|모텔/],
  ["finance", /대부|금융|투자\s*자문|가상\s*자산|코인|환전|보험\s*대리/],
  ["construction", /건설|인테리어\s*시공|시공|토목|전기\s*공사/],
  ["education", /학원|교습|과외|공부방/],
  ["medical", /의원|병원|약국|한의원|건강\s*기능\s*식품|의료\s*기기/],
  ["license", /여행업|직업\s*소개|인력\s*공급|파견|화물\s*운송|주류|담배|부동산\s*중개|경비업/],
];

export function officeProfile(vault: AgentVault, online: boolean): OfficeProfile {
  const industry = (vault.industry ?? "").trim();
  const text = `${industry} ${vault.items ?? ""}`;
  const tags = TAG_WORDS.filter(([, words]) => words.test(text)).map(([tag]) => tag);
  if (online && !tags.includes("online-sales")) tags.push("online-sales");
  return { industry, tags, region: (vault.address ?? "").trim(), online };
}

export type OfficePick = {
  office: Office;
  /** 조건에 맞는 정도 — match: 확인됨 · 사업자등록 주소 가능 · 내 업종을 막지 않음 / check: 확인이 더 필요한 칸이 있다 / warn: 내 업종을 안 된다고 안내하거나 사업자등록 주소로 쓸 수 없다 */
  fit: "match" | "check" | "warn";
  /** 왜 이 자리에 있는지 — 표의 값에서 만든 한 줄 */
  reason: string;
  /** 내 업종을 안 된다고 한 안내(업체 글 요약) */
  warnings: string[];
  /** 내 업종은 지점 · 조건에 따라 다르니 신청 전에 확인하라는 안내 */
  asks: string[];
  /** 이름 옆에 붙는 짧은 표 — 바로 신청할 수 있는 곳이 아니면 왜 아닌지(신청할 수 있는 곳은 없음) */
  tag: string | null;
};

const KR = (office: Office) => office.country === "KR";
/** 찾는 지역 글에서 견줄 낱말 — '서울특별시 마포구 …' → 서울 · 마포. 길 이름 · 번지는 보지 않는다 */
const regionWords = (region: string) => region.split(/[\s,]+/).slice(0, 2).map((word) => word.replace(/(특별시|광역시|특별자치시|특별자치도|시|도|구|군)$/, "")).filter((word) => word.length >= 2);
/** 찾는 지역의 낱말(서울 · 마포)이 업체 지점 지역 글에 있는가. '전국'은 어느 지역이든 맞는다 */
export function regionMatches(office: Office, region: string | undefined): boolean {
  if (!region?.trim() || !office.region) return false;
  if (/전국/.test(office.region)) return true;
  return regionWords(region).some((word) => office.region!.includes(word));
}

/** 견줄 수 있는 가격 숫자 — 같은 통화 · 같은 단위끼리만 견준다(월 요금과 설립비를 한 줄에 세우지 않는다) */
const priceKey = (office: Office) => (office.price ? `${office.price.currency}/${office.price.per}` : "");

/** 이유 한 줄 — 카드의 '계약 방식 · 주소 가능' 줄을 되풀이하지 않고, 왜 이 자리에 있는지(무엇이 맞고 무엇을 더 확인해야 하는지)를 표의 값에서 만든다 */
export function officeReason(office: Office, profile: OfficeProfile, wish: OfficeWish, warnings: string[], asks: string[] = []): string {
  if (!office.verified) return "공식 사이트에서 조건을 확인하지 못했어요. 업체에 직접 확인하세요.";
  if (warnings.length) return `내 업종(${profile.industry || "업종"})과 겹치는 제한이 있어요: ${warnings[0]}`;
  if (office.bizAddress === "no") return "사업자등록 주소로는 쓸 수 없다고 안내해요.";
  const incorp = wish.offer === "incorp";
  const parts: string[] = [];
  if (asks.length) parts.push("내 업종은 지점 · 조건에 따라 달라요. 신청 전에 확인하세요");
  else if (KR(office) && office.blockedText === null) parts.push("안 되는 업종 안내를 찾지 못했어요");
  if (!incorp && office.bizAddress === "conditional") parts.push(KR(office) ? "주소 등록에 조건이 있어요" : "사업 주소로 쓰는 데 조건이 있어요");
  if (!incorp && office.bizAddress === "unknown") parts.push("주소로 쓸 수 있는지 확인하지 못했어요");
  if (office.contract === "unknown") parts.push("계약 방식을 확인하지 못했어요");
  if (!parts.length) parts.push(KR(office) ? (profile.industry ? "내 업종을 막는 안내가 없어요" : "업종 제한 안내를 읽었어요") : "업체 안내로 조건을 확인했어요");
  if (wish.region && regionMatches(office, wish.region)) parts.push(/전국/.test(office.region ?? "") ? "전국 지점" : `${regionWords(wish.region).find((word) => office.region!.includes(word)) ?? "찾는 지역"}에 지점`);
  return parts.join(" · ");
}

/** 조건 점수 — 클수록 앞. 가격은 여기에 들어가지 않는다 */
function fitOf(office: Office, warnings: string[], asks: string[], offer: OfficeOffer): OfficePick["fit"] {
  if (warnings.length || office.bizAddress === "no") return "warn";
  if (!office.verified || office.contract === "unknown") return "check";
  // 법인 설립 대행은 주소가 아니라 설립을 맡기는 일 — 주소 조건(등록 대리인 주소 · 회사 주소)은 '알아 둘 것'에 적는다
  if (offer === "incorp") return "match";
  if (office.bizAddress !== "yes") return "check";
  // 한국 주소는 '안 되는 업종' 안내를 읽은 곳만 조건이 맞다고 본다 — 안내를 못 찾은 곳은 내 업종이 되는지 알 수 없다
  if (KR(office) && (office.blockedText === null || asks.length)) return "check";
  return "match";
}
/**
 * 이름 옆 표 하나 — 바로 신청할 수 있는 곳(match)이 아니면 왜 아닌지를 업체마다 한 낱말로 말한다(fitOf 가 보내는 까닭과 같은 차례).
 * 화면 위에 업종 주의 줄을 따로 두지 않는다: 같은 말이 줄 · 표 · 묶음 제목에 세 번 나왔다(2026-12-29 화면 점검). 업체가 뭐라고 안내하는지는 카드를 펼치면 나온다.
 * 우리가 공식 사이트에서 못 본 것은 손님이 할 일로 쓴다 — '업체에 확인'('정보 미확인'은 우리 사정이고, '확인'만 쓰면 했다는 말로 읽힌다).
 */
function tagOf(office: Office, fit: OfficePick["fit"], warnings: string[]): string | null {
  if (fit === "match") return null;
  if (fit === "warn") return warnings.length ? "업종 제한" : "주소 등록 불가";
  if (!office.verified) return "업체에 확인";
  if (office.contract === "unknown") return "계약 방식 확인";
  return office.bizAddress !== "yes" ? "주소 조건 확인" : "업종 확인";
}
/** '낮은 가격순'이라고 적어도 되는 묶음 — 가격을 아는 곳이 둘 이상이고 모두 같은 통화 · 같은 단위일 때만(홍콩달러 다음에 미국달러가 오면 싼 순서가 아니다) */
export const cheapestFirst = (rows: ReadonlyArray<OfficePick>) => {
  const units = rows.filter((pick) => pick.office.price).map((pick) => priceKey(pick.office));
  return units.length > 1 && new Set(units).size === 1;
};
const FIT_ORDER = { match: 0, check: 1, warn: 2 } as const;

export function pickOffices(profile: OfficeProfile, wish: OfficeWish, offices: ReadonlyArray<Office> = OFFICES): OfficePick[] {
  const pool = offices.filter((office) => (wish.where === "kr" ? KR(office) : !KR(office)) && office.offers.includes(wish.offer));
  const picks = pool.map((office) => {
    const hit = office.blocked.filter((item) => profile.tags.includes(item.tag));
    const warnings = [...new Set(hit.filter((item) => item.level === "no").map((item) => item.text))], asks = [...new Set(hit.filter((item) => item.level === "ask").map((item) => item.text))];
    const fit = fitOf(office, warnings, asks, wish.offer);
    return { office, fit, warnings, asks, reason: officeReason(office, profile, wish, warnings, asks), tag: tagOf(office, fit, warnings) } satisfies OfficePick;
  });
  return picks.sort((a, b) => {
    // 1) 조건: 맞음 → 확인 필요 → 경고 — 화면이 이 차례로 묶어 제목을 붙인다
    if (a.fit !== b.fit) return FIT_ORDER[a.fit] - FIT_ORDER[b.fit];
    // 2) 묶음 안은 낮은 가격순(사장님 2026-12-10 '모든 목록은 싼 순') — 같은 통화 · 같은 단위끼리, 가격을 모르는 곳은 뒤로
    const key = Number(!a.office.price) - Number(!b.office.price) || priceKey(a.office).localeCompare(priceKey(b.office));
    if (key) return key;
    if (a.office.price && b.office.price && a.office.price.amount !== b.office.price.amount) return a.office.price.amount - b.office.price.amount;
    // 3) 값이 같으면 온라인으로 계약까지 되는 곳 → 업종을 더 묻지 않는 곳 → 찾는 지역에 지점이 있는 곳
    const same = Number(b.office.contract === "online") - Number(a.office.contract === "online") || Number(a.asks.length > 0) - Number(b.asks.length > 0)
      || Number(regionMatches(b.office, wish.region)) - Number(regionMatches(a.office, wish.region));
    if (same) return same;
    // 4) 이름 순(가나다 · ABC) — 광고 순서가 아니다
    return a.office.name.localeCompare(b.office.name, "ko");
  });
}

/** 화면 단추 — 확인된 줄만 '신청 화면 열기'(온라인 계약), 상담이 필요한 곳은 '상담 신청 페이지 열기', 확인 못 한 줄은 '업체 사이트 열기'(온라인 계약이라고 말하지 않는다) */
export function officeAction(office: Office): { label: string; kind: "apply" | "consult" | "site"; href: string } {
  if (office.verified && office.contract === "online") return { label: "신청 화면 열기", kind: "apply", href: office.applyUrl };
  if (office.verified && office.contract === "consult") return { label: KR(office) ? "상담 신청 페이지 열기" : "신청 안내 페이지 열기", kind: "consult", href: office.applyUrl };
  return { label: "업체 사이트 열기", kind: "site", href: office.applyUrl };
}

/** 화면에 보일 글 — 값이 없으면 '확인 필요' */
export const NEEDS_CHECK = "확인 필요";
export const shown = (value: string | null | undefined) => (value && value.trim() ? value.trim() : NEEDS_CHECK);
export const CONTRACT_LABEL = { online: "온라인으로 계약까지", consult: "상담 · 방문이 필요해요", unknown: `계약 방식 ${NEEDS_CHECK}` } as const;
export const BIZ_ADDRESS_LABEL = { yes: "가능", conditional: "조건부", no: "불가", unknown: NEEDS_CHECK } as const;

/** 카드 머리의 짧은 가격 — 표의 숫자(화면에 적힌 가장 낮은 값)에서 만든다. 숫자가 없으면 '가격 확인 필요'(자세한 글은 priceText) */
const SYMBOL = { USD: "US$", EUR: "€", GBP: "£", SGD: "S$", HKD: "HK$" } as const;
export function priceShort(office: Office): string {
  const price = office.price;
  if (!price) return office.priceText ? "가격은 아래 설명을 보세요" : `가격 ${NEEDS_CHECK}`;
  const amount = price.currency === "KRW" ? `${price.amount.toLocaleString("ko-KR")}원` : `${SYMBOL[price.currency]}${price.amount.toLocaleString("en-US")}`;
  return price.per === "month" ? `월 ${amount}부터` : price.per === "year" ? `연 ${amount}부터` : `${amount}부터(처음 한 번)`;
}

/** 확인 날짜를 '12월 4일'로 */
export function checkedDay(date: string): string {
  const match = date.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return match ? `${Number(match[1])}월 ${Number(match[2])}일` : date;
}
