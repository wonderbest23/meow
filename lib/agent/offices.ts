/*
 * 사무실 주소 업체 표 — 사업자등록 주소로 쓸 비상주 사무실 · 공유 오피스(한국)와 해외 가상 주소 · 법인 설립 대행.
 * 조사 문서: docs/소호오피스-업체-조사-2026-12-04.md (업체별 원문 인용 · 출처 · 확인 못 한 것).
 * 규칙(scripts/agent-offices.test.ts):
 *   - 업체 공식 사이트에서 직접 읽은 것만 적는다. 못 읽은 칸은 null — 화면이 '확인 필요'로 보인다. 기억 · 블로그 · 비교 사이트로 채우지 않는다.
 *   - 줄마다 출처 주소(https)와 확인 날짜. 가격 숫자(price)는 견줄 수 있을 때만 넣고 통화를 꼭 적는다. 가격 글(priceText)은 본 그대로(부가세 · 약정 조건).
 *   - 제휴 · 광고가 아니다: 배열 순서는 뜻이 없고(화면 순서는 lib/agent/office-pick.ts 가 조건으로 정한다), '최고 · 1위 · 추천' 같은 말을 쓰지 않는다.
 *   - contract 'online' 은 업체가 사이트에서 신청 · 결제(· 전자계약)가 끝난다고 안내한 경우만. 결제 화면을 직접 지나가 본 것은 아니다.
 *   - verified 가 아닌 줄은 화면이 '신청 화면 열기'(온라인 계약) 단추를 내지 않는다.
 * 가격 · 조건은 자주 바뀐다(12월 한정 표시가 많았다) — 다시 확인하면 checkedAt 과 OFFICES_CHECKED_AT 을 함께 고친다.
 */
export type OfficeKind = "kr-virtual" | "kr-shared" | "abroad-address" | "abroad-incorp" | "global-shared";
export type OfficeCountry = "KR" | "US" | "GB" | "SG" | "EE" | "GLOBAL";
/** 화면 칩과 맞닿는 것 — address: 비상주(가상) 주소 · seat: 공유 좌석 · 1인실 · incorp: 법인 설립 대행 */
export type OfficeOffer = "address" | "seat" | "incorp";
export type OfficeContract = "online" | "consult" | "unknown";
export type BizAddress = "yes" | "conditional" | "no" | "unknown";
export type BusinessTag = "food" | "manufacturing" | "online-sales" | "wholesale" | "lodging" | "finance" | "license" | "construction" | "education" | "medical";
export type OfficeCurrency = "KRW" | "USD" | "EUR" | "GBP" | "SGD" | "HKD";
/** 자동 브라우저(이 Mac 의 크롬, 자동화 표시 그대로)에서 신청 첫 화면이 열렸는가 — opens: 화면 없는 크롬에서 열림 · headed-only: 화면 없는 크롬은 막히고 화면 있는 크롬에서만 열림 · login: 로그인 화면으로 넘어감 */
export type OfficeAutoBrowser = "opens" | "headed-only" | "login" | "blocked" | "unknown";

export type Office = {
  id: string;
  name: string;
  country: OfficeCountry;
  kind: OfficeKind;
  offers: OfficeOffer[];
  /** 지점 지역 글(본 그대로 줄인 것) — 못 읽었으면 null */
  region: string | null;
  /** 무엇을 주는지 한 줄 */
  product: string;
  /** 가격 글 — 본 그대로(통화 · 부가세 · 약정). 못 읽었으면 null */
  priceText: string | null;
  /** 견줄 수 있는 숫자 — 화면에 적힌 가장 낮은 값. 같은 통화 · 같은 단위끼리만 견준다 */
  price?: { amount: number; currency: OfficeCurrency; per: "month" | "year" | "once" };
  /** 최소 계약 기간 · 보증금 */
  minTerm: string | null;
  /** 한국: 사업자등록 주소로 쓸 수 있다고 업체가 안내하는가 · 해외: 법인 등록 · 사업 주소로 쓸 수 있다고 안내하는가. 최종 승인은 관할 기관이 한다 */
  bizAddress: BizAddress;
  /** 안 되는 업종 안내(업체 글 요약). 안내를 못 찾았으면 null */
  blockedText: string | null;
  /** 손님 업종과 견줄 꼬리표 — level no: 안 된다고 안내 · ask: 지점 · 조건에 따라 달라 신청 전에 확인하라고 안내 */
  blocked: Array<{ tag: BusinessTag; level: "no" | "ask"; text: string }>;
  contract: OfficeContract;
  /** 신청(또는 상담 신청)을 시작하는 화면 */
  applyUrl: string;
  /** 계약 뒤 받는 서류 */
  documents: string | null;
  /** 해외: 본인 확인 · 걸리는 기간(항목이 없으면 화면에 줄을 내지 않는다, null 이면 '확인 필요') */
  identity?: string | null;
  duration?: string | null;
  /** 알아 둘 것(우편물 · 환불 · 자동 연장 · 화면끼리 어긋난 숫자) */
  note?: string;
  sources: string[];
  checkedAt: string;
  /** 업체 공식 사이트에서 직접 확인했는가 */
  verified: boolean;
  autoBrowser: OfficeAutoBrowser;
};

export const OFFICES_CHECKED_AT = "2026-12-04";
const D = OFFICES_CHECKED_AT;

export const OFFICE_KIND_LABEL: Record<OfficeKind, string> = {
  "kr-virtual": "한국 비상주 주소", "kr-shared": "한국 공유 오피스", "abroad-address": "해외 가상 주소 · 우편", "abroad-incorp": "해외 법인 설립 대행", "global-shared": "글로벌 공유 오피스의 가상 오피스",
};

/** 해외 법인을 세울 때의 일반 주의 — 화면에 한두 문장으로. 근거는 금융감독원 · 국세청 안내(법 조문 원문은 읽지 못했다 — 전문가 확인 필요) */
export const ABROAD_CAUTION = {
  text: "한국에 살면서 외국 법인 지분을 10% 넘게 가지면 은행에 미리 해외직접투자 신고를 해야 하고, 다음 해 6월까지 세무서에 해외현지법인 명세서를 내야 해요. 시작하기 전에 거래 은행과 세무사에게 꼭 확인하세요.",
  sources: ["https://fss.or.kr/fss/job/tyFetactInfo/view.do?dlngSlno=10&menuNo=200473&pageIndex=1", "https://taxlaw.nts.go.kr/downloadPDFFile.do?fleId=300000000001047678&fleSn=923559"],
  checkedAt: D,
};

export const OFFICES: Office[] = [
  // ── 한국: 비상주 주소 ──
  { id: "bisangju", name: "비상주닷컴", country: "KR", kind: "kr-virtual", offers: ["address"], region: "전국(화면에 따라 86개 · 170여 개 지점)",
    product: "사업자등록용 비상주 주소. 결제 · 전자서명 뒤 서류가 메일로 와요.",
    priceText: "요금표 '월 13,333원부터', 지점 목록 예: 12+2개월 240,000원(부가세 포함). 지점마다 달라요.", price: { amount: 13333, currency: "KRW", per: "month" },
    minTerm: "지점별 기간 상품(12+2개월 확인, 다른 기간은 확인 필요) · 보증금 없음", bizAddress: "yes",
    blockedText: "음식점 · 숙박업 · 식품 관련 업종 · 생산 시설이 필요한 종목 · 부동산 중개업은 어렵다고 안내. 통신판매업 신고는 지점마다 결과가 달라 신청 전에 확인해 준다고 안내.",
    blocked: [
      { tag: "food", level: "no", text: "음식점 · 식품 관련 업종은 비상주 주소로 어렵다고 안내해요." },
      { tag: "lodging", level: "no", text: "숙박업은 실제 영업장이 필요해 비상주 주소로 어렵다고 안내해요." },
      { tag: "manufacturing", level: "no", text: "실제 생산 시설이 있어야 하는 종목은 비상주 주소로 등록이 어렵다고 안내해요." },
      { tag: "license", level: "no", text: "부동산 중개업처럼 실제 사무소가 필요한 업종은 어렵다고 안내해요." },
      { tag: "online-sales", level: "ask", text: "통신판매업 신고는 지점마다 결과가 달라요. 신청 전에 지점에 확인하세요." },
    ],
    contract: "online", applyUrl: "https://bisangju.com/contract", documents: "공간사용계약서 · 지점 사업자등록증 · 전대동의서(메일)",
    note: "우편물은 열어서 사진으로 전달, 등기는 직접 수령. 계약 3일 안 해지는 위약금 10만 원 공제 뒤 환불, 4일부터 환불 불가. 업종 때문에 반려되면 전액 환불 또는 지점 이동. 기간이 끝나면 따로 알리지 않는 한 월 66,000원으로 자동 연장. 결제에는 로그인이 필요해요.",
    sources: ["https://bisangju.com/", "https://bisangju.com/estimate", "https://bisangju.com/categories", "https://bisangju.com/faq"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "coworkcity", name: "코워크시티", country: "KR", kind: "kr-virtual", offers: ["address"], region: "전국 250개 이상 지점(서울 · 경기 · 대구 · 부산 · 대전 등)",
    product: "사업자등록용 주소와 임대차(전대차) 계약서. 24시간 온라인 전자계약.",
    priceText: "연간 결제 개인 월 20,000원(연 240,000원) · 법인 월 33,000원(연 396,000원), 월 결제 개인 40,000원 · 법인 55,000원. 부가세 포함.", price: { amount: 20000, currency: "KRW", per: "month" },
    minTerm: "연간 결제 또는 월 결제(첫 3개월 선납, 뒤로는 약정 없이 해지) · 보증금 없음", bizAddress: "yes",
    blockedText: null, blocked: [{ tag: "medical", level: "ask", text: "건강식품 · 의료기기 · 화장품처럼 실사가 필요한 업종은 유료 옵션이고 지점마다 지원 여부가 달라요." }],
    contract: "online", applyUrl: "https://www.coworkcity.co.kr/pricing", documents: "임대차(전대차) 계약서 · (인허가 옵션) 주소지 사용승낙서",
    note: "우편물 도착 알림과 봉투 겉면 사진 포함, 속지 스캔은 월 5,000원. 세무서 반려 증빙을 내면 전액 환불. 지점별 추가 요금은 화면마다 설명이 달라요(일부 5곳 추가 / 전 지점 동일).",
    sources: ["https://www.coworkcity.co.kr/pricing", "https://www.coworkcity.co.kr/soho-office"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "zaksimspace", name: "작심스페이스", country: "KR", kind: "kr-virtual", offers: ["address"], region: "강원 · 경기 · 경남 · 경북 · 대구 · 부산 · 서울 · 세종 · 울산 · 인천 · 전북 · 제주 · 충남 · 충북",
    product: "사업자등록용 임대차(전대차) 계약과 주소 사용권. 365일 24시간 온라인 계약.",
    priceText: "월 20,833원~(12개월 250,000원, 개인사업자 기준). 부가세 포함 여부는 화면에 없어요.", price: { amount: 20833, currency: "KRW", per: "month" },
    minTerm: "3 · 6 · 12 · 24개월 가운데 선택 · 보증금 없음", bizAddress: "yes",
    blockedText: "직접 제조(위탁 제조 계약서 필요) · 오프라인 학원 · 공부방 · 미용 · 세탁 · 목욕 · 장례 · 예식업은 안 된다고 안내. 통신판매업 · 식품 · 화물운송 · 건설업 등 인허가 업종은 지점마다 다르다고 안내.",
    blocked: [
      { tag: "manufacturing", level: "no", text: "비상주 사무실에서는 직접 제조를 할 수 없어요. 위탁 제조(OEM) 계약서가 있어야 등록할 수 있다고 안내해요." },
      { tag: "education", level: "no", text: "오프라인 학원 · 공부방은 비상주 등록이 안 된다고 안내해요." },
      { tag: "online-sales", level: "ask", text: "통신판매업은 지점마다 지원 여부가 달라요. 신청 전에 지점에 확인하세요." },
      { tag: "food", level: "ask", text: "식품 관련 업종은 지점마다 지원 여부가 달라요." },
      { tag: "construction", level: "ask", text: "건설업은 지점마다 지원 여부가 달라요." },
      { tag: "wholesale", level: "ask", text: "재고를 주소지에 많이 쌓아 두는 구조면 등록이 제한될 수 있다고 안내해요." },
    ],
    contract: "online", applyUrl: "https://zaksimspace.co.kr/contract", documents: "임대차계약서(지점에 따라 전대차 · 전전대차 동의서)",
    note: "우편물 사진을 마이 페이지에서 확인, 도착 안내 뒤 14일 무상 보관 뒤 폐기. 사업자등록이 반려되면 전액 환불. 카드 등록 결제는 자동 연장.",
    sources: ["https://zaksimspace.co.kr/pricing", "https://zaksimspace.co.kr/industries", "https://zaksimspace.co.kr/faq"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "flowoffice", name: "플로우 공유오피스", country: "KR", kind: "kr-virtual", offers: ["address"], region: "전국 32개 지점(서울 강남 · 강북 · 금천, 남양주, 세종 등)",
    product: "사업자등록용 비상주 주소. 계약한 날 임대차계약서를 받아요.",
    priceText: "개인 6개월 264,000원(월 44,000원) · 12개월 330,000원(월 27,500원) · 24개월 501,600원(월 20,900원), 법인 12개월 396,000원(월 33,000원). VAT 포함.", price: { amount: 20900, currency: "KRW", per: "month" },
    minTerm: "개인 6개월부터 · 보증금 · 예치금 없음", bizAddress: "yes",
    blockedText: "대부업 · 여행업 · 부동산 중개업 · 인력알선업 · 방역업 · 통신기기 판매업 등은 이용이 어려울 수 있다고 안내. 인허가 · 시설 요건이 있는 업종은 미리 확인.",
    blocked: [
      { tag: "finance", level: "no", text: "대부업은 이용이 어려울 수 있다고 안내해요." },
      { tag: "license", level: "no", text: "여행업 · 부동산 중개업 · 인력알선업 등은 이용이 어려울 수 있다고 안내해요." },
      ...(["food", "manufacturing", "lodging", "medical", "construction", "education"] as const).map((tag) => ({ tag, level: "ask" as const, text: "인허가나 시설 요건이 필요한 업종은 미리 확인하고 진행하라고 안내해요." })),
    ],
    contract: "consult", applyUrl: "https://www.flowoffice.co.kr/contract", documents: "임대차계약서",
    note: "방문 없이 '상담 신청 → 신청서 · 결제 → 계약서'로 진행(약 10분 안내). 단순 변심 환불은 어렵고, 주소 문제로 반려되면 증빙을 내고 환불. 끝낼 때 폐업사실증명서나 주소를 바꾼 사업자등록증을 내야 해요. 택배는 받지 않아요.",
    sources: ["https://www.flowoffice.co.kr/", "https://www.flowoffice.co.kr/contract"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "stage9", name: "스테이지나인", country: "KR", kind: "kr-virtual", offers: ["address"], region: "서울 삼성 · 인천 송도 · 주안 · 경기 하남 미사 · 광주 금남",
    product: "공유 오피스 운영사의 비상주 주소. 결제하면 계약서가 메일로 와요.",
    priceText: "지점 · 기간(6 · 12 · 24개월)에 따라 월 39,000원~77,000원. 결제 금액은 VAT 포함.", price: { amount: 39000, currency: "KRW", per: "month" },
    minTerm: "6개월부터 · 보증금 · 예치금 없음 · 신용카드 결제만", bizAddress: "yes",
    blockedText: "특정 건축물 용도 · 공간 · 설비 기준이 필요한 업종, 주거지 등록 목적, 다단계 · 종교 · 의료 행위 · 사채 · 대부업은 계약이 어려울 수 있다고 안내.",
    blocked: [
      { tag: "finance", level: "no", text: "사채 · 대부업은 계약이 어려울 수 있다고 안내해요." },
      { tag: "medical", level: "no", text: "의료 행위 사업자는 계약이 어려울 수 있다고 안내해요." },
      ...(["food", "manufacturing", "lodging", "education"] as const).map((tag) => ({ tag, level: "ask" as const, text: "공간 · 설비 기준이 필요한 업종은 계약이 어려울 수 있다고 안내해요." })),
    ],
    contract: "online", applyUrl: "https://www.stage9.co.kr/nonresidents", documents: "서비스계약서(메일) — 임대차 · 전대 동의서 여부는 확인 필요",
    note: "사업자등록이 반려되면 결제일부터 2주 안에 서류를 내고 전액 환불. 중도 해지는 정상가로 바꿔 월 단위 계산. 우편물 발송은 월 11,000원 옵션. 통신판매업 가능 여부는 안내가 없어요.",
    sources: ["https://www.stage9.co.kr/nonresidents"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "withbisangju", name: "위드비상주", country: "KR", kind: "kr-virtual", offers: ["address"], region: "경기 화성 · 양주 · 포천, 인천, 세종, 대전, 경북 구미, 대구, 부산, 경남 김해(서울 지점 없음)",
    product: "사업자등록용 비상주 주소. 상담 뒤 비대면 전자계약.",
    priceText: "3개월 99,000원(월 33,000원) · 6개월 186,000원 · 12개월 336,000원(월 28,000원) · 24개월 600,000원 · 36개월 750,000원(월 20,833원). 부가세 포함 여부는 화면에 없어요.", price: { amount: 20833, currency: "KRW", per: "month" },
    minTerm: "3개월부터 · 보증금 없음", bizAddress: "yes",
    blockedText: "인허가가 필요한 업종(유흥업종 · 중고차 매매업 · 출판업 · 학원 등)은 안 된다고 안내.",
    blocked: [{ tag: "education", level: "no", text: "학원처럼 인허가가 필요한 업종은 안 된다고 안내해요." }, { tag: "license", level: "no", text: "인허가가 필요한 업종은 안 된다고 안내해요." }],
    contract: "consult", applyUrl: "https://withbisangju.com/", documents: null,
    note: "화면에 상호와 올해 날짜가 없고 후기가 모두 2024년이라, 지금 영업 중인지 확인하지 못했어요.",
    sources: ["https://withbisangju.com/"], checkedAt: D, verified: false, autoBrowser: "opens" },
  { id: "myworkspace", name: "마이워크스페이스", country: "KR", kind: "kr-virtual", offers: ["address"], region: "서울 강남역 · 테헤란로 · 서초역",
    product: "서울 테헤란로 · 강남대로 주소의 비상주 사무실. 전자계약 사이트가 따로 있어요.",
    priceText: null, minTerm: "'해지 시 패널티 없음'으로 안내(최소 기간 · 보증금은 확인 필요)", bizAddress: "yes", blockedText: null, blocked: [],
    contract: "unknown", applyUrl: "https://contract.myworkspace.co.kr/ko/contract", documents: null,
    note: "가격과 계약 절차가 로그인 뒤 화면에 있어 읽지 못했어요. 우편물이 오면 문자로 알려 준다고 안내해요.",
    sources: ["https://www.myworkspace.co.kr/ko/solution/virtual-office/", "https://contract.myworkspace.co.kr/ko"], checkedAt: D, verified: true, autoBrowser: "login" },
  { id: "tec-kr", name: "디 이그제큐티브 센터(서울)", country: "KR", kind: "kr-shared", offers: ["address"], region: "서울 강남 · 여의도 · 광화문",
    product: "프라임 빌딩 주소의 가상 오피스(주소 · 우편 알림 · 전화 응대 선택).",
    priceText: "주소지 이용 서비스 월 KRW 63,000부터(센터에 따라 94,500부터), 법인 등록은 월 KRW 345,000 추가로 안내. 12개월 약정 할인 요금, 부가세는 화면에 없어요.", price: { amount: 63000, currency: "KRW", per: "month" },
    minTerm: "'보증금 없이, 장기 계약 없이'로 안내(최소 기간은 확인 필요)", bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "unknown", applyUrl: "https://www.executivecentre.co.kr/virtual-office/", documents: null,
    note: "법인 등록에는 추가 요금이 있고, 개인사업자 등록에 기본 요금만으로 쓸 수 있는지는 화면에 없어요. 온라인 결제는 안내하지만 전자계약 여부는 확인하지 못했어요.",
    sources: ["https://www.executivecentre.co.kr/virtual-office/"], checkedAt: D, verified: true, autoBrowser: "opens" },
  // ── 한국: 공유 좌석 · 1인실 ──
  { id: "fastfive", name: "패스트파이브 1인 오피스", country: "KR", kind: "kr-shared", offers: ["seat"], region: "서울 중심 69개 지점(을지로 · 강남 · 홍대 · 서울역 · 용산 등)",
    product: "1인실 · 지정석. 계약한 호실 주소로 사업자등록과 우편물 수령.",
    priceText: null, minTerm: "한 달 단위 계약, 사업자등록은 6개월 이상 계약 때(지점마다 다름) · 보증금은 확인 필요", bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "unknown", applyUrl: "https://www.fastfive.co.kr/individual-office", documents: null,
    note: "비상주 주소만 파는 상품은 사이트 메뉴에 없어요. 화면의 주된 단추는 '빠른 상담 받기'예요.",
    sources: ["https://www.fastfive.co.kr/individual-office"], checkedAt: D, verified: true, autoBrowser: "headed-only" },
  { id: "sparkplus", name: "스파크플러스 1인 비즈니스 데스크", country: "KR", kind: "kr-shared", offers: ["seat"], region: "서울 성수 · 동대문 · 강동 · 방배 · 강남, 경기 분당 등",
    product: "지정 좌석과 전용 우편함. 6개월 이상 계약하면 주소지로 쓸 수 있어요.",
    priceText: "프로모션 적용 1석 월 320,000원(성수2호점)~360,000원(방배점). 부가세 표기 없음.", price: { amount: 320000, currency: "KRW", per: "month" },
    minTerm: "주소지 사용은 6개월 이상 계약 · 보증금은 한 달 치 이용료", bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "consult", applyUrl: "https://www.sparkplus.co/private-desk", documents: null,
    note: "화면에는 '법인 사업자 주소지'로 쓸 수 있다고 적혀 있고 개인사업자는 따로 적혀 있지 않아요. 신청은 '문의하기'로 시작해요.",
    sources: ["https://www.sparkplus.co/private-desk"], checkedAt: D, verified: true, autoBrowser: "opens" },

  // ── 해외: 가상 주소 · 우편 ──
  { id: "anytime-mailbox", name: "Anytime Mailbox", country: "US", kind: "abroad-address", offers: ["address"], region: "미국 전역과 해외 40개국(2,500곳 이상)",
    product: "실제 거리 주소와 우편 스캔 · 전달 · 폐기 요청.",
    priceText: "지점마다 달라요. 델라웨어 예: 월 US$6.99~15.99(화면 안내는 'Plans start at $9.99'). 세금은 확인 필요.", price: { amount: 6.99, currency: "USD", per: "month" },
    minTerm: null, bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "online", applyUrl: "https://www.anytimemailbox.com/locations", documents: null,
    identity: "미국 주소는 USPS Form 1583 공증이 필요해요(여권 가능, 온라인 공증 경로 안내). 한국 여권으로 온라인 공증이 되는지는 확인 필요.", duration: null,
    note: "업체가 이 주소를 '공식 사업 주소'로 쓰는 것을 권하지 않아요. 주 정부 · 국세청(IRS) · 은행이 우편함 주소를 받지 않을 수 있어요.",
    sources: ["https://www.anytimemailbox.com/locations", "https://www.anytimemailbox.com/l/usa/delaware", "https://www.anytimemailbox.com/renter/faq"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "virtualpostmail", name: "VirtualPostMail", country: "US", kind: "abroad-address", offers: ["address"], region: null,
    product: "미국 상업용 주소, 우편 스캔 · 전달, 수표 입금, 등록 대리인(서류 수령만).",
    priceText: "Starter $20/mo · Plus $35/mo · Business $60/mo · Premium $90/mo. 세금 · 연 결제 할인은 확인 필요.", price: { amount: 20, currency: "USD", per: "month" },
    minTerm: null, bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "online", applyUrl: "https://www.virtualpostmail.com/virtual-mailbox/pricing/", documents: null,
    identity: "공증한 USPS Form 1583과 신분증 2개가 필요해요. 외국 여권 · 온라인 공증 가능 여부는 확인 필요.", duration: "가입은 몇 분, 서류를 받은 뒤 1영업일 안에 처리한다고 안내",
    note: "주 정부 회사 서류의 주소로 쓸 수 있다고 안내하지만, 은행 · 임대 계약 · 공과금 용도로는 안 된다고 안내해요.",
    sources: ["https://www.virtualpostmail.com/virtual-mailbox/pricing/", "https://www.virtualpostmail.com/virtual-mailbox"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "stable", name: "Stable", country: "US", kind: "abroad-address", offers: ["address"], region: null,
    product: "미국 고정 거리 주소와 우편 개봉 · 스캔. 등록 대리인은 추가 상품(주마다 $25/mo).",
    priceText: "Grow $49 per month · Scale $83 per month(연 결제 기준). 월 결제 가격 · 세금은 확인 필요.", price: { amount: 49, currency: "USD", per: "month" },
    minTerm: "연 결제 기준 가격(월 결제는 확인 필요)", bizAddress: "yes", blockedText: null, blocked: [],
    contract: "unknown", applyUrl: "https://www.usestable.com/pricing", documents: null,
    identity: "USPS Form 1583 서명본, 신분증, 신분증을 든 사진, 주소 증빙(어느 나라 것이든 가능하다고 안내). 공증이 필요한지는 확인 필요.", duration: null,
    note: "미국 밖에 있는 창업자와도 일한다고 안내해요. 주소는 국세청(IRS) · 정부 기관 서류에 쓸 수 있다고 안내해요.",
    sources: ["https://www.usestable.com/pricing", "https://support.usestable.com/en/articles/8236359-what-is-the-usps-1583-form"], checkedAt: D, verified: true, autoBrowser: "opens" },
  // ── 해외: 법인 설립 대행 ──
  { id: "stripe-atlas", name: "Stripe Atlas", country: "US", kind: "abroad-incorp", offers: ["incorp"], region: "미국 델라웨어(C-Corp · LLC)",
    product: "델라웨어 법인 설립, 세금 번호(EIN) 신청, 첫해 등록 대리인.",
    priceText: "$500(델라웨어 설립 수수료와 첫해 등록 대리인 포함), 다음 해부터 등록 대리인 연 $100. 델라웨어 연차 보고 · 프랜차이즈세는 따로.", price: { amount: 500, currency: "USD", per: "once" },
    minTerm: null, bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "online", applyUrl: "https://dashboard.stripe.com/register/atlas", documents: null,
    identity: "미국 시민 · 거주자가 아니어도, 미국 주소 · 사회보장번호(SSN)가 없어도 된다고 안내. 신청에는 이름 · 생년월일 · 집 주소 · 회사 주소 · 미국 전화번호가 들어가요.", duration: "설립은 보통 1~2영업일, SSN 이 없으면 EIN 은 설립 뒤 10~40영업일",
    note: "등록 대리인 주소는 회사 주소로 쓰면 안 된다고 안내해요. 회사 주소는 집 주소나 따로 구한 가상 주소를 써요.",
    sources: ["https://stripe.com/atlas", "https://docs.stripe.com/atlas/signup"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "doola", name: "doola", country: "US", kind: "abroad-incorp", offers: ["incorp"], region: "미국(LLC · C-Corp, 고를 수 있는 주는 확인 필요)",
    product: "LLC · C-Corp 설립, EIN, 등록 대리인, 가상 사업 주소.",
    priceText: "Starter $297/yr + 주 정부 수수료 별도(화면에는 기간 한정 할인가 $208/yr 도 표시). 연 단위 결제.", price: { amount: 297, currency: "USD", per: "year" },
    minTerm: "연 단위 결제", bizAddress: "unknown", blockedText: null, blocked: [],
    contract: "online", applyUrl: "https://www.doola.com/pricing/", documents: null,
    identity: "미국 거주 · SSN 이 없어도 된다고 안내. 시작할 때 서류는 필요 없고, 은행 신청에는 여권이 필요해요.", duration: "설립 1~2영업일, 미국 밖 신청자는 EIN · 은행 단계에 3~6주로 안내",
    note: "포함된 가상 주소를 회사의 주된 사업 주소로 쓸 수 있는지는 확인하지 못했어요.",
    sources: ["https://www.doola.com/", "https://www.doola.com/pricing/"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "1st-formations", name: "1st Formations", country: "GB", kind: "abroad-incorp", offers: ["incorp"], region: "영국(런던 주소)",
    product: "영국 유한회사 설립 등록, 등록 사무소 · 사업 주소, 본인 확인 대행.",
    priceText: "Non-Residents 묶음 £199.99(Companies House 수수료 £100 포함) — 다른 화면에는 £219.99 로 적혀 있어요. VAT 포함 여부는 확인 필요.", price: { amount: 199.99, currency: "GBP", per: "once" },
    minTerm: "주소 서비스는 12개월 포함, 뒤로는 해마다 갱신(등록 사무소 £39.00 + VAT 등)", bizAddress: "yes", blockedText: null, blocked: [],
    contract: "online", applyUrl: "https://www.1stformations.co.uk/compare-packages/", documents: null,
    identity: "이사 · 주주마다 링크로 신분증을 올리고 얼굴 인식 확인. 주소 확인이 안 되면 최근 3개월 안의 공과금 · 은행 서류.", duration: "보통 24시간 안에 등록된다고 안내",
    note: "대부분의 나라 손님을 받지만 안 되는 나라가 있다고 안내해요. 한국이 되는지는 확인하지 못했어요.",
    sources: ["https://www.1stformations.co.uk/compare-packages/", "https://www.1stformations.co.uk/packages/non-residents-package/", "https://www.1stformations.co.uk/id-requirements/"], checkedAt: D, verified: true, autoBrowser: "headed-only" },
  { id: "sleek-sg", name: "Sleek", country: "SG", kind: "abroad-incorp", offers: ["incorp"], region: "싱가포르",
    product: "외국인용 싱가포르 법인 설립 — 등록 사무소 주소, 법인 비서, 명목 이사(조건 있음).",
    priceText: "외국인용 Starter SG$2,600(정부 수수료 S$375 포함) · Full Compliance SG$4,000. 표시 가격은 세금 별도.", price: { amount: 2600, currency: "SGD", per: "once" },
    minTerm: null, bizAddress: "yes", blockedText: null, blocked: [],
    contract: "unknown", applyUrl: "https://sleek.com/sg/pricing/", documents: null, identity: null, duration: null,
    note: "명목 이사 요금은 연 S$2,000 로도 적혀 있어, 묶음에 얼마나 포함되는지 확인이 필요해요. 원격으로 등록한다고 안내하지만 한국 거주자 조건은 확인하지 못했어요.",
    sources: ["https://sleek.com/sg/pricing/"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "e-residency", name: "에스토니아 전자영주권(e-Residency)", country: "EE", kind: "abroad-incorp", offers: ["incorp"], region: "에스토니아(EU) — 카드 수령 장소에 서울",
    product: "에스토니아 정부의 디지털 신분증. 이 신분증으로 회사를 온라인으로 등록해요.",
    priceText: "신청 €150, 회사 등록 국가 수수료 265 €, 연락 담당자 서비스 200~400 € / year.", price: { amount: 150, currency: "EUR", per: "once" },
    minTerm: null, bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "consult", applyUrl: "https://www.e-resident.gov.ee/become-an-e-resident/", documents: null,
    identity: "신청은 온라인, 카드는 지문 때문에 직접 받아야 해요(수령 장소 목록에 서울). 신청할 때 쓴 신분증을 가져가요.", duration: "신원 확인 30일, 카드 배송 2~5주, 회사 등록 15분~1시간으로 안내",
    note: "회사에는 에스토니아의 법적 주소나 연락 담당자 서비스가 있어야 해요(허가받은 업체에서 구함). 은행 계좌 개설은 보장하지 않는다고 안내해요.",
    sources: ["https://www.e-resident.gov.ee/become-an-e-resident/", "https://www.e-resident.gov.ee/start-a-company/", "https://e-resident.gov.ee/pick-up-locations/"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "xolo-leap", name: "Xolo Leap", country: "EE", kind: "abroad-incorp", offers: ["incorp"], region: "에스토니아(EU)",
    product: "전자영주권으로 세우는 에스토니아 회사의 등록 · 회계 · 세금 신고 · 법적 주소.",
    priceText: "Starter €59 /month · Standard €99 /month · Pro €139 /month. VAT 별도, 최소 6개월.", price: { amount: 59, currency: "EUR", per: "month" },
    minTerm: "최소 6개월(Starter 는 첫 12개월 또는 매출 €4,000 까지)", bizAddress: "yes", blockedText: null, blocked: [],
    contract: "unknown", applyUrl: "https://www.xolo.io/zz-en/leap", documents: null, identity: "에스토니아 전자영주권이 먼저 있어야 해요. 그 밖의 서류는 확인 필요.", duration: "며칠 안에 시작할 수 있다고 안내",
    note: "지원하는 업종 · 나라 제한은 확인하지 못했어요.",
    sources: ["https://www.xolo.io/zz-en/pricing", "https://www.xolo.io/zz-en/leap"], checkedAt: D, verified: true, autoBrowser: "opens" },
  // ── 해외: 글로벌 공유 오피스의 가상 오피스 ──
  { id: "servcorp", name: "Servcorp", country: "GLOBAL", kind: "global-shared", offers: ["address"], region: "미국 7곳을 포함해 여러 나라(호주 · 일본 · 영국 · 싱가포르 등)",
    product: "사업 주소, 우편 전달, 공유 라운지 이용.",
    priceText: "Address Package 'From $119'(월, 세금 별도) — 어느 나라 통화인지 화면에 없어요.",
    minTerm: "월 단위 약정, 12개월 약정은 할인", bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "unknown", applyUrl: "https://www.servcorp.com/en/virtual-offices/", documents: null,
    identity: "사진 · 이름 · 주소 · 생년월일이 있는 공식 신분증 2개. 회사 명의면 3개월 안의 회사 등록 서류.", duration: null,
    note: "사업 등록 주소로 쓸 수 있다고 안내하지만, 나라마다 법으로 되는지는 확인이 필요해요.",
    sources: ["https://www.servcorp.com/en/virtual-offices/"], checkedAt: D, verified: true, autoBrowser: "opens" },
  { id: "tec-global", name: "The Executive Centre", country: "GLOBAL", kind: "global-shared", offers: ["address"], region: "아시아 · 중동 · 호주(홍콩 · 싱가포르 · 도쿄 · 시드니 · 두바이 등, 미국 없음)",
    product: "사업 주소와 우편 알림, 전화 응대, 공유 오피스 이용 시간.",
    priceText: "홍콩 기준 Business Address 'From HKD 585.00/month'(12개월 약정 할인가). 도시마다 달라요.", price: { amount: 585, currency: "HKD", per: "month" },
    minTerm: "월 단위부터 12개월까지(지역마다 다름)", bizAddress: "conditional", blockedText: null, blocked: [],
    contract: "unknown", applyUrl: "https://www.executivecentre.com/virtual-office/", documents: null, identity: null, duration: null,
    note: "사업 등록에 쓸 수 있는지는 현지 규정에 따르고 현지 팀에 확인하라고 안내해요.",
    sources: ["https://www.executivecentre.com/virtual-office/"], checkedAt: D, verified: true, autoBrowser: "opens" },
];

export const findOffice = (id: string) => OFFICES.find((office) => office.id === id);
