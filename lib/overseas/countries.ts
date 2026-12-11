/*
 * 나라 자료표 — 해외에서 하는 사업(2026-12-05 사장님: "해외에서 하는 사업도 열 수 있게, 다 품는 플랫폼").
 * 지시문 글이 아니라 코드 자료다. 계획서의 돈 · 세금 · 등록 · 인허가 칸은 이 표에서만 나온다(lib/overseas/plan.ts).
 * 규칙(scripts/overseas-business.test.ts — PR 마다 돈다):
 *   - 정부 공식 누리집(OFFICIAL_HOSTS)에서 직접 읽은 것만 'known' 으로 적는다. 줄마다 출처 주소(https)와 확인한 날(asOf).
 *   - 원문에서 확인하지 못한 칸은 지어내지 않고 status 'unknown' — 화면 · 계획서는 '확인 필요'로 보인다(숫자 · 기관 이름을 적지 않는다).
 *   - 세율은 '표준 세율' 하나만 숫자로(rate). 낮춘 세율 · 기간 한정 세율은 note 에 원문 그대로 줄여 쓴다.
 *   - 다시 확인할 날(recheckBy)이 지나면 계획서 출처 줄에 '다시 확인 필요'가 붙는다.
 * 확인: Claude 가 2026-12-05 각 나라 정부 누리집 원문을 직접 열어 읽었다(사람 확인 아님 — checkedBy 그대로).
 */
export const COUNTRY_CODES = ["KR", "US", "JP", "CN", "VN", "SG", "GB"] as const;
export type CountryCode = (typeof COUNTRY_CODES)[number];
export const DEFAULT_COUNTRY: CountryCode = "KR";
export const isCountryCode = (value: unknown): value is CountryCode => typeof value === "string" && (COUNTRY_CODES as readonly string[]).includes(value);

export type CurrencyCode = "KRW" | "USD" | "JPY" | "CNY" | "VND" | "SGD" | "GBP";
export type Currency = {
  code: CurrencyCode;
  /** 화면 · 계획서에 붙는 표시 — prefix 면 앞('$12.50'), suffix 면 뒤('12,500원') */
  symbol: string; position: "prefix" | "suffix";
  /** 소수 자리(원 · 엔 · 동은 0) */
  decimals: 0 | 2;
  /** 자리 나눔 규칙(Intl 지역) */
  locale: string;
  /** 쉬운 한국어 이름 */
  nameKo: string;
  /** 손님이 적을 때 쓰는 말(금액 읽기 — 이 말이 붙은 금액만 이 통화로 읽는다) */
  words: string[];
};

export type Fact = {
  status: "known";
  /** 원문을 줄여 쓴 쉬운 한국어 한두 문장 */
  text: string;
  sourceUrl: string;
  sourceName: string;
  asOf: string;
} | { status: "unknown"; /** 무엇을 확인하지 못했는지 */ text: string; asOf: string };

export type TaxFact = {
  id: string;
  /** 현지 이름과 쉬운 한국어 */
  name: string;
  status: "known" | "unknown";
  /** 표준 세율(%) — known 일 때만 */
  rate?: number;
  /** 낮춘 세율 · 기간 한정 · 주마다 다름 같은 단서(원문 그대로 줄여서) */
  note?: string;
  sourceUrl?: string;
  sourceName?: string;
  asOf: string;
};

export type LicenceType = "food" | "online-sales" | "beauty" | "education" | "other";
export const LICENCE_TYPE_LABEL: Record<LicenceType, string> = { food: "음식 · 음료", "online-sales": "온라인 판매", beauty: "미용 · 피부", education: "교육 · 학원", other: "그 밖의 사업" };

export type CountryRow = {
  code: CountryCode;
  nameKo: string;
  currency: Currency;
  /** 사업 등록 — 담당 기관 이름과 공식 주소 */
  registration: { authority: string; url: string; steps: Fact[] };
  taxes: TaxFact[];
  licences: Record<LicenceType, Fact>;
  /** 나라 줄 전체의 대표 출처와 확인한 날 */
  sourceUrl: string;
  asOf: string;
  recheckBy: string;
  checkedBy: string;
};

/** 공식 출처로 받는 누리집(정부 · 공공기관) — 시험이 모든 출처 주소를 이 목록으로 검사한다 */
export const OFFICIAL_HOSTS = [
  "nts.go.kr", "hometax.go.kr", "gov.kr", "law.go.kr", "foodsafetykorea.go.kr",
  "irs.gov", "sba.gov",
  "nta.go.jp", "houmukyoku.moj.go.jp", "moj.go.jp", "mhlw.go.jp",
  "chinatax.gov.cn", "gov.cn", "samr.gov.cn",
  "chinhphu.vn", "baochinhphu.vn", "dangkykinhdoanh.gov.vn", "mof.gov.vn",
  "iras.gov.sg", "acra.gov.sg", "sfa.gov.sg", "gobusiness.gov.sg",
  "gov.uk",
] as const;
export const isOfficialUrl = (url: string | undefined) => {
  if (!url) return false;
  try { const { protocol, hostname } = new URL(url); return protocol === "https:" && OFFICIAL_HOSTS.some(host => hostname === host || hostname.endsWith(`.${host}`)); } catch { return false; }
};

const D = "2026-12-05";
const CHECKED_BY = "Claude 가 정부 누리집 원문을 직접 읽음(사람 확인 전)";
const unknown = (text: string): Fact => ({ status: "unknown", text, asOf: D });

export const COUNTRIES: Record<CountryCode, CountryRow> = {
  KR: {
    code: "KR", nameKo: "한국",
    currency: { code: "KRW", symbol: "원", position: "suffix", decimals: 0, locale: "ko-KR", nameKo: "원", words: ["원"] },
    registration: { authority: "국세청(홈택스 · 세무서)", url: "https://www.hometax.go.kr", steps: [
      { status: "known", text: "사업을 시작한 날부터 20일 안에 사업장 관할 세무서나 홈택스로 사업자등록을 신청해요.", sourceUrl: "https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=2443&cntntsId=7776", sourceName: "국세청 사업자등록 안내", asOf: D },
    ] },
    taxes: [
      { id: "kr-vat", name: "부가가치세", status: "known", rate: 10, note: "간이과세자는 업종별 1.5~4%(국세청 안내).", sourceUrl: "https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=2272&cntntsId=7693", sourceName: "국세청 부가가치세 안내", asOf: D },
    ],
    licences: {
      food: { status: "known", text: "음식점 · 카페는 영업소가 있는 시 · 군 · 구청에 영업신고를 하고, 신고 전에 식품위생교육을 받아요.", sourceUrl: "https://www.foodsafetykorea.go.kr/portal/board/boardDetail.do?menu_no=3504&menu_grp=MENU_NEW04&bbs_no=bbs1021", sourceName: "식품안전나라", asOf: D },
      "online-sales": unknown("이 표에는 아직 넣지 않았어요. 대화의 한국 사업 자료(통신판매업 신고)를 보세요."),
      beauty: unknown("이 표에는 아직 넣지 않았어요. 대화의 한국 사업 자료(미용업 신고)를 보세요."),
      education: unknown("이 표에는 아직 넣지 않았어요. 대화의 한국 사업 자료(학원 · 교습소)를 보세요."),
      other: unknown("업종마다 달라요. 시 · 군 · 구청에서 확인하세요."),
    },
    sourceUrl: "https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=2443&cntntsId=7776", asOf: D, recheckBy: "2027-01-31", checkedBy: CHECKED_BY,
  },
  US: {
    code: "US", nameKo: "미국",
    currency: { code: "USD", symbol: "$", position: "prefix", decimals: 2, locale: "en-US", nameKo: "미국 달러", words: ["US$", "USD", "$", "달러", "불"] },
    registration: { authority: "사업할 주의 Secretary of State(주 사업 등록 기관)", url: "https://www.sba.gov/counseling/launch-your-business/#register-business", steps: [
      { status: "known", text: "대부분의 주는 Secretary of State 사무소(또는 주 사업 등록 기관)에 등록해요. 온라인 · 우편 · 방문 방법은 주마다 달라요. LLC · 회사는 그 주에 있는 등록 대리인(registered agent)이 있어야 해요.", sourceUrl: "https://www.sba.gov/counseling/launch-your-business/#register-business", sourceName: "미국 중소기업청(SBA) Launch your business — Register your business", asOf: D },
      { status: "known", text: "연방 사업자 번호(EIN)는 국세청(IRS) 누리집에서 무료로 받아요. 돈을 받는 대행 사이트를 조심하라고 안내해요.", sourceUrl: "https://www.irs.gov/businesses/small-businesses-self-employed/get-an-employer-identification-number", sourceName: "IRS Get an EIN", asOf: D },
    ] },
    taxes: [
      { id: "us-cit", name: "연방 법인세(Federal corporate income tax)", status: "known", rate: 21, note: "회사(C corporation) 기준. 주 법인세는 따로예요.", sourceUrl: "https://www.irs.gov/publications/p542", sourceName: "IRS Publication 542", asOf: D },
      { id: "us-sales", name: "판매세(Sales tax)", status: "unknown", note: "연방 판매세는 이 표에서 확인하지 못했고, 세율은 주 · 시마다 달라요. 사업할 주의 세무 기관에서 확인하세요.", asOf: D },
    ],
    licences: {
      food: { status: "known", text: "식당 같은 일은 카운티 · 시가 면허를 정해요. 주 면허도 함께 필요할 수 있어요.", sourceUrl: "https://www.sba.gov/counseling/launch-your-business/#licenses-permits", sourceName: "SBA Launch your business — Apply for licenses and permits", asOf: D },
      "online-sales": { status: "known", text: "대부분의 사업은 연방 · 주 면허를 함께 받아요. 어떤 면허가 필요한지는 주 Secretary of State 누리집에서 확인하라고 안내해요.", sourceUrl: "https://www.sba.gov/counseling/launch-your-business/#licenses-permits", sourceName: "SBA Launch your business — Apply for licenses and permits", asOf: D },
      beauty: unknown("미용 면허는 주마다 달라 이 표에서 확인하지 못했어요."),
      education: unknown("교육 사업 면허는 주마다 달라 이 표에서 확인하지 못했어요."),
      other: { status: "known", text: "주가 대부분의 사업 면허를 정하고, 카운티 · 시 면허가 더 필요할 수 있어요.", sourceUrl: "https://www.sba.gov/counseling/launch-your-business/#licenses-permits", sourceName: "SBA Launch your business — Apply for licenses and permits", asOf: D },
    },
    sourceUrl: "https://www.sba.gov/counseling/launch-your-business/#register-business", asOf: D, recheckBy: "2027-06-30", checkedBy: CHECKED_BY,
  },
  JP: {
    code: "JP", nameKo: "일본",
    currency: { code: "JPY", symbol: "¥", position: "prefix", decimals: 0, locale: "ja-JP", nameKo: "엔", words: ["JPY", "円", "엔", "¥", "￥"] },
    registration: { authority: "법무국(法務局) · 세무서(税務署)", url: "https://houmukyoku.moj.go.jp/homu/touki2.html", steps: [
      { status: "known", text: "회사(주식회사 · 합동회사)는 본점 소재지를 관할하는 법무국에 설립 등기를 해요. 서면과 온라인 모두 돼요.", sourceUrl: "https://houmukyoku.moj.go.jp/homu/touki2.html", sourceName: "법무국 商業・法人登記申請手続", asOf: D },
      { status: "known", text: "개인 사업은 관할 세무서에 개업 신고서(個人事業の開業・廃業等届出書)를 내요. 기한은 사업을 시작한 해의 확정신고 기한까지라고 안내해요.", sourceUrl: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/2090.htm", sourceName: "국세청(일본) 타ックスアンサー No.2090", asOf: D },
    ] },
    taxes: [
      { id: "jp-consumption", name: "소비세(消費税)", status: "known", rate: 10, note: "경감세율 8%(술 · 외식을 뺀 음식료 등). 음식료 판매는 2027-04-01 ~ 2029-03-31 한시로 더 낮아진다고 안내해요.", sourceUrl: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/shohi/6303.htm", sourceName: "국세청(일본) 타ックスアンサー No.6303", asOf: D },
      { id: "jp-corp", name: "법인세(法人税)", status: "known", rate: 23.2, note: "자본금 1억 엔 이하 중소법인은 연 800만 엔 이하 부분 15%(2025-04-01 이후 시작 사업연도 기준).", sourceUrl: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/hojin/5759.htm", sourceName: "국세청(일본) 타ックスアンサー No.5759", asOf: D },
    ],
    licences: {
      food: { status: "known", text: "식품위생법에 따라 일부 음식 업종은 영업허가, 그 밖의 업종은 영업 신고(届出)를 해요. 내 업종이 어느 쪽인지와 내는 곳은 가게 지역 담당 기관에 물어보세요.", sourceUrl: "https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000197196.html", sourceName: "후생노동성 식품위생법 개정 개요", asOf: D },
      "online-sales": unknown("온라인 판매에 필요한 신고는 이 표에서 확인하지 못했어요."),
      beauty: unknown("미용 업종 신고는 이 표에서 확인하지 못했어요."),
      education: unknown("교육 업종 신고는 이 표에서 확인하지 못했어요."),
      other: unknown("업종마다 달라 이 표에서 확인하지 못했어요."),
    },
    sourceUrl: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/shohi/6303.htm", asOf: D, recheckBy: "2027-03-31", checkedBy: CHECKED_BY,
  },
  CN: {
    code: "CN", nameKo: "중국",
    currency: { code: "CNY", symbol: "CN¥", position: "prefix", decimals: 2, locale: "zh-CN", nameKo: "위안", words: ["CNY", "RMB", "CN¥", "元", "위안", "¥", "￥"] },
    registration: { authority: "시장감독관리부문(市场监督管理部门)", url: "https://www.samr.gov.cn", steps: [
      { status: "known", text: "개체공상호(个体工商户) 등록은 국가시장감독관리총국이 맡고, 현 · 구 단위 정부의 등록 담당 부서가 받아요(2025-07-15 시행 규정).", sourceUrl: "https://www.gov.cn/zhengce/202506/content_7030034.htm", sourceName: "个体工商户登记管理规定(中国政府网)", asOf: D },
      unknown("외국인이 어떤 형태로 등록할 수 있는지는 이 표에서 확인하지 못했어요."),
    ] },
    taxes: [
      { id: "cn-vat", name: "증치세(增值税)", status: "known", rate: 13, note: "물건 판매 · 수리 · 동산 임대 기준. 그 밖에 9% · 6%, 간이 과세 3%. 증치세법은 2026-01-01 시행.", sourceUrl: "https://fgk.chinatax.gov.cn/zcfgk/c100009/c5237365/content.html", sourceName: "中华人民共和国增值税法(国家税务总局)", asOf: D },
      { id: "cn-eit", name: "기업소득세(企业所得税)", status: "known", rate: 25, sourceUrl: "https://fgk.chinatax.gov.cn/zcfgk/c100009/c5193018/content.html", sourceName: "中华人民共和国企业所得税法 제4조(国家税务总局)", asOf: D },
    ],
    licences: {
      food: unknown("식품 경영 허가는 이 표에서 원문을 확인하지 못했어요."),
      "online-sales": unknown("온라인 판매 신고는 이 표에서 확인하지 못했어요."),
      beauty: unknown("미용 업종 허가는 이 표에서 확인하지 못했어요."),
      education: unknown("교육 업종 허가는 이 표에서 확인하지 못했어요."),
      other: unknown("업종마다 달라 이 표에서 확인하지 못했어요."),
    },
    sourceUrl: "https://fgk.chinatax.gov.cn/zcfgk/c100009/c5237365/content.html", asOf: D, recheckBy: "2027-06-30", checkedBy: CHECKED_BY,
  },
  VN: {
    code: "VN", nameKo: "베트남",
    currency: { code: "VND", symbol: "₫", position: "suffix", decimals: 0, locale: "vi-VN", nameKo: "동", words: ["VND", "₫", "đồng", "đ", "동"] },
    registration: { authority: "각 성 · 시 사업등록실 · 국가 사업등록 포털", url: "https://dangkykinhdoanh.gov.vn", steps: [
      { status: "known", text: "기업 · 가계 사업(hộ kinh doanh) · 협동조합 등록은 국가 사업등록 포털에서 온라인으로 신청할 수 있어요. 포털은 재무부(Bộ Tài chính) 소관이에요.", sourceUrl: "https://dangkykinhdoanh.gov.vn/vn/Pages/Trangchu.aspx", sourceName: "Cổng thông tin quốc gia về đăng ký doanh nghiệp", asOf: D },
    ] },
    taxes: [
      { id: "vn-vat", name: "부가가치세(Thuế giá trị gia tăng)", status: "known", rate: 10, note: "국회 결의 204/2025/QH15 로 대부분 품목이 2025-07-01 ~ 2026-12-31 동안 8%(통신 · 금융 · 부동산 등 제외). 2027년 1월부터의 세율은 시작 전에 다시 확인하세요.", sourceUrl: "https://baochinhphu.vn/nghi-quyet-cua-quoc-hoi-ve-giam-thue-gia-tri-gia-tang-10225062912505244.htm", sourceName: "베트남 정부 전자신문 — 국회 결의 204/2025/QH15", asOf: D },
      { id: "vn-cit", name: "법인세(Thuế thu nhập doanh nghiệp)", status: "known", rate: 20, note: "연 매출 30억 동 이하 15%, 30억 ~ 500억 동 17%(2025-10-01 시행 법).", sourceUrl: "https://xaydungchinhsach.chinhphu.vn/thue-suat-thue-thu-nhap-doanh-nghiep-moi-ap-dung-tu-1-10-2025-119250730082233732.htm", sourceName: "베트남 정부 포털 — 법인세법 67/2025/QH15", asOf: D },
    ],
    licences: {
      food: unknown("식품 안전 조건 증명 등 음식 업종 서류는 이 표에서 원문을 확인하지 못했어요."),
      "online-sales": unknown("온라인 판매 신고는 이 표에서 확인하지 못했어요."),
      beauty: unknown("미용 업종 조건은 이 표에서 확인하지 못했어요."),
      education: unknown("교육 업종 허가는 이 표에서 확인하지 못했어요."),
      other: unknown("업종마다 달라 이 표에서 확인하지 못했어요."),
    },
    sourceUrl: "https://dangkykinhdoanh.gov.vn/vn/Pages/Trangchu.aspx", asOf: D, recheckBy: "2027-01-15", checkedBy: CHECKED_BY,
  },
  SG: {
    code: "SG", nameKo: "싱가포르",
    currency: { code: "SGD", symbol: "S$", position: "prefix", decimals: 2, locale: "en-SG", nameKo: "싱가포르 달러", words: ["SGD", "S$", "싱가포르 달러", "싱가포르달러", "싱달러"] },
    registration: { authority: "회계기업규제청(ACRA) · BizFile", url: "https://www.acra.gov.sg/register/business/registering-different-business-structures/local-company/registering-via-bizfile/", steps: [
      { status: "known", text: "먼저 회사 이름을 예약한 뒤 BizFile 에서 회사를 등록해요. 등록비는 S$300 이고, 이사 가운데 한 명은 현지 거주 요건을 채워야 해요. 승인되면 사업자 번호(UEN)가 나와요.", sourceUrl: "https://www.acra.gov.sg/register/business/registering-different-business-structures/local-company/registering-via-bizfile/", sourceName: "ACRA Registering a local company via BizFile", asOf: D },
    ] },
    taxes: [
      { id: "sg-gst", name: "상품서비스세(GST)", status: "known", rate: 9, sourceUrl: "https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/basics-of-gst/current-gst-rates", sourceName: "IRAS Current GST rates", asOf: D },
      { id: "sg-cit", name: "법인세(Corporate income tax)", status: "known", rate: 17, note: "과세 소득에 단일 17%.", sourceUrl: "https://www.iras.gov.sg/taxes/corporate-income-tax/basics-of-corporate-income-tax/corporate-income-tax-rate-rebates-and-tax-exemption-schemes", sourceName: "IRAS Corporate income tax rate", asOf: D },
    ],
    licences: {
      food: { status: "known", text: "음식점은 식품청(SFA)의 Food Shop Licence 를 GoBusiness 에서 신청해요. 공사 전에 사전 승인을 받아야 해요.", sourceUrl: "https://licensing.gobusiness.gov.sg/licence-directory/sfa/food-shop-licence", sourceName: "GoBusiness Food Shop Licence", asOf: D },
      "online-sales": unknown("온라인 판매 허가는 이 표에서 확인하지 못했어요."),
      beauty: unknown("미용 업종 허가는 이 표에서 확인하지 못했어요."),
      education: unknown("교육 업종 등록은 이 표에서 확인하지 못했어요."),
      other: unknown("업종마다 달라요. GoBusiness 허가 안내에서 확인하세요."),
    },
    sourceUrl: "https://www.acra.gov.sg/register/business/registering-different-business-structures/local-company/registering-via-bizfile/", asOf: D, recheckBy: "2027-06-30", checkedBy: CHECKED_BY,
  },
  GB: {
    code: "GB", nameKo: "영국",
    currency: { code: "GBP", symbol: "£", position: "prefix", decimals: 2, locale: "en-GB", nameKo: "파운드", words: ["GBP", "£", "파운드"] },
    registration: { authority: "기업등록청(Companies House)", url: "https://www.gov.uk/limited-company-formation", steps: [
      { status: "known", text: "유한회사는 Companies House 에 등록해요.", sourceUrl: "https://www.gov.uk/limited-company-formation", sourceName: "GOV.UK Set up a limited company", asOf: D },
    ] },
    taxes: [
      { id: "gb-vat", name: "부가가치세(VAT)", status: "known", rate: 20, sourceUrl: "https://www.gov.uk/vat-rates", sourceName: "GOV.UK VAT rates", asOf: D },
      { id: "gb-ct", name: "법인세(Corporation Tax)", status: "known", rate: 25, note: "이익 £250,000 초과 기준. 이익이 £50,000 이하이면 소규모 이익 세율 19%, 그 사이는 경감(marginal relief) 계산.", sourceUrl: "https://www.gov.uk/corporation-tax-rates", sourceName: "GOV.UK Corporation Tax rates", asOf: D },
    ],
    licences: {
      food: { status: "known", text: "음식 사업은 지역 의회(local authority)에 등록해야 해요.", sourceUrl: "https://www.gov.uk/food-business-registration", sourceName: "GOV.UK Register a food business", asOf: D },
      "online-sales": unknown("온라인 판매 허가는 이 표에서 확인하지 못했어요."),
      beauty: unknown("미용 업종 허가는 지역마다 달라 이 표에서 확인하지 못했어요."),
      education: unknown("교육 업종 등록은 이 표에서 확인하지 못했어요."),
      other: unknown("업종마다 달라 이 표에서 확인하지 못했어요."),
    },
    sourceUrl: "https://www.gov.uk/limited-company-formation", asOf: D, recheckBy: "2027-04-30", checkedBy: CHECKED_BY,
  },
};

export const countryRow = (code: CountryCode | null | undefined): CountryRow => COUNTRIES[code && isCountryCode(code) ? code : DEFAULT_COUNTRY];
