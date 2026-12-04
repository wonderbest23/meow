import { onSites, siteName } from "./run/net-guard";

/*
 * 사이트별 처리 순서 표 — 한 사이트의 일을 어떤 길로 할지, 앞 길이 막히면 다음에 무엇을 쓸지. 사이트마다 코드에 조건을 덧붙이지 않고 여기 한 줄을 고친다.
 * 길(RouteKind) 다섯:
 *   official_api    공식 API — 우리 서버가 부른다. 붙여 놓은 것(ctx.officialReady)만 쓴다. 지금은 0개 — 조건(사업자 · 제휴 심사 · 비용)만 적어 둔다
 *   server_browser  서버 브라우저(작업 서버의 크롬) — 기본 길
 *   device_browser  손님 휴대폰 안 앱 브라우저 — AI 가 손님 폰에서 대신 읽고 누르고 앱으로 돌아온다. 앱 손님만(ctx.deviceBrowser), 웹은 불가. 만드는 곳: 가지 feat/device-browser
 *   customer_step   손님이 그 단계만 직접 — 공식 앱 · 사이트를 열어 마치고 [다 했어요], 받은 서류가 있으면 올려 주면 우리가 읽는다(upload)
 *   guide           단계 안내 — 말로 순서만. 언제나 마지막에 있다
 * 차단을 뚫는 길(주소(IP) 바꾸기 · 주거용 프록시 · 브라우저 지문 숨기기 · 캡차 풀이)은 길이 아니다 — 이 표에 넣지 않는다(시험이 고정).
 * 근거: 서버 브라우저 열림/막힘은 2026-12-04 작업 서버(화면 있는 크롬 · 위장 없음)에서 첫 화면만 한 번 연 값. 공식 길의 조건은 공식 문서만(저장소 밖 문서 17).
 * 손님 폰 안 브라우저 칸은 아직 실제로 열어 본 것이 없다(verified: false) — 그 가지가 재면 여기 고친다.
 * 규칙 시험: scripts/blocked-site-fallback.test.ts
 */
export type RouteKind = "official_api" | "server_browser" | "device_browser" | "customer_step" | "guide";
export const ROUTE_KINDS: readonly RouteKind[] = ["official_api", "server_browser", "device_browser", "customer_step", "guide"];
/** 표에 없는 사이트의 순서 */
export const DEFAULT_ROUTE_ORDER: readonly RouteKind[] = ROUTE_KINDS;

/** 길 하나 — ok: 이 사이트에서 쓸 수 있는 길인가 · why: 되나/안 되나 까닭(한 줄) · needs: 쓰려면 갖출 것(사업자 · 심사 · 비용) · verified: 실제로 열어 보거나 공식 문서로 확인했는가 */
export type RouteCell = { ok: boolean; why: string; needs?: string; verified: boolean };
export type SiteCategory = "gov" | "sell" | "delivery" | "bank";
export type ServerProbe = "open" | "blocked" | "install" | "none";

export type SiteRoute = {
  id: string;
  /** 손님에게 보이는 이름 */
  name: string;
  category: SiteCategory;
  /** 이 사이트로 보는 주소 끝(www 없이) */
  hosts: readonly string[];
  /** 손님이 직접 열 공식 주소 */
  web: string;
  /** 공식 앱(스토어 주소는 공식 스토어 것만) — 없으면 사이트로 */
  app?: { name: string; ios?: string };
  order: readonly RouteKind[];
  routes: Record<RouteKind, RouteCell>;
  /** 손님이 받아 올려 줄 수 있는 공식 서류 — 우리는 읽기만 한다 */
  upload: readonly string[];
  /** 말로 안내할 때의 순서(2~4단계) */
  guide: readonly string[];
  /** 작업 서버 브라우저로 첫 화면을 열어 본 기록 */
  probe: { at: string; server: ServerProbe; signal?: string };
};

const ORDER = ROUTE_KINDS;
const GUIDE_CELL: RouteCell = { ok: true, why: "말로 순서를 안내해요", verified: true };
const DEVICE_UNSEEN = (why: string): RouteCell => ({ ok: true, why, verified: false });
const NO_API = (why: string, needs?: string): RouteCell => ({ ok: false, why, ...(needs ? { needs } : {}), verified: true });

export const SITE_ROUTES: readonly SiteRoute[] = [
  {
    id: "gov24", name: "정부24", category: "gov", hosts: ["gov.kr", "plus.gov.kr"], web: "https://www.gov.kr/", app: { name: "정부24", ios: "https://apps.apple.com/kr/app/id586454505" },
    order: ORDER, upload: ["사업자등록증명", "영업신고증", "통신판매업 신고증"],
    routes: {
      official_api: NO_API("민원을 내는 공개 API 가 없어요(공공서비스 정보 API 는 목록 · 안내만)", "공공 마이데이터 이용기관 지정(행정안전부 심의 · 현장실사, 손님 동의) — 서류를 받는 쪽만"),
      server_browser: { ok: false, why: "서버 브라우저를 막아요 — '현재 접속하신 단말에서는 접속이 불가능합니다'(HTTP 200 · 차단 주소)", verified: true },
      device_browser: DEVICE_UNSEEN("손님 폰의 접속이라 서버 차단과 다를 수 있어요 — 아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "정부24 앱 · 사이트에서 간편인증(카카오 · 네이버 · 토스 · PASS 등)으로 손님이 직접 신청해요. 사업자등록증명은 본인만 신청할 수 있어요", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["정부24 앱을 열고 간편인증으로 로그인해요", "검색창에 하려는 민원 이름을 넣어요", "신청서를 채우고 직접 신청해요", "받은 증명서를 올려 주시면 제가 읽어 둘게요"],
    probe: { at: "2026-12-04", server: "blocked", signal: "차단 주소 · 차단 안내 문구(HTTP 200)" },
  },
  {
    id: "hometax", name: "홈택스", category: "gov", hosts: ["hometax.go.kr"], web: "https://hometax.go.kr/", app: { name: "손택스", ios: "https://apps.apple.com/kr/app/id495157796" },
    order: ORDER, upload: ["사업자등록증명", "사업자등록증", "부가세 신고서 접수증"],
    routes: {
      official_api: NO_API("손님 일을 대신 내는 공개 API 가 없어요(전자세금계산서 시스템사업자 길만 있어요)", "전자세금계산서 표준인증 합격 + 관할 세무서 등록(사업자 필수)"),
      server_browser: { ok: true, why: "첫 화면 · 간편인증 창이 열려요(2026-12-04)", verified: true },
      device_browser: DEVICE_UNSEEN("손님 폰에서 간편인증 앱으로 넘어갔다 돌아오기 쉬워요 — 아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "손택스 · 홈택스에서 간편인증(카카오 · PASS · 네이버 · 토스 등)으로 손님이 직접 해요", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["손택스 앱이나 홈택스를 열고 간편인증으로 로그인해요", "하려는 신청 메뉴를 찾아요", "넣을 내용은 제가 정리해 둔 대로 채워요", "접수증이나 증명서를 올려 주시면 제가 읽어 둘게요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "wetax", name: "위택스", category: "gov", hosts: ["wetax.go.kr"], web: "https://www.wetax.go.kr/", app: { name: "스마트 위택스", ios: "https://apps.apple.com/kr/app/id888585740" },
    order: ORDER, upload: ["납부 확인서"],
    routes: {
      official_api: NO_API("공개 API 를 찾지 못했어요"),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04). 설치를 요구하는 화면이 나오면 다음 길로 넘어가요", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "간편인증으로 비회원도 신고 · 납부해요(법인은 공동 · 금융인증서)", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["스마트 위택스 앱이나 위택스를 열고 간편인증으로 로그인해요", "신고 · 납부 메뉴에서 그 세금을 골라요", "납부는 직접 마쳐요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "insure4", name: "4대사회보험 정보연계센터", category: "gov", hosts: ["4insure.or.kr"], web: "https://www.4insure.or.kr/",
    order: ORDER, upload: ["취득신고 접수증", "가입자 명부"],
    routes: {
      official_api: NO_API("외부에 여는 API 가 없어요(사업장은 웹 EDI)", "보험사무대행기관 인가(법인 · 노무사 · 세무사, 사업주 위임) — 고용 · 산재만"),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04). 사업장 로그인은 인증서가 필요할 수 있어요", verified: true },
      device_browser: DEVICE_UNSEEN("사업장 신고는 PC 웹 위주라 폰에서 되는지 아직 몰라요"),
      customer_step: { ok: true, why: "사업장 회원으로 손님이 직접 신고해요(인증서 · 간편인증은 메뉴마다 달라요)", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["4대사회보험 정보연계센터에 사업장으로 로그인해요", "신고 · 신청에서 취득신고를 골라요", "직원 정보를 넣고 직접 신고해요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "startbiz", name: "온라인법인설립", category: "gov", hosts: ["startbiz.go.kr"], web: "https://www.startbiz.go.kr/",
    order: ORDER, upload: ["법인 등기사항증명서", "사업자등록증"],
    routes: {
      official_api: NO_API("공개 API 를 찾지 못했어요"),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04). 가입 · 서명에는 공동인증서가 필요해 그 단계는 손님 몫이에요", verified: true },
      device_browser: DEVICE_UNSEEN("공동인증서를 쓰는 곳이라 폰에서 되는지 아직 몰라요"),
      customer_step: { ok: true, why: "공동인증서로 손님이 직접 가입 · 서명해요(평일 업무시간)", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["온라인법인설립에 공동인증서로 가입해요", "새로운 법인설립 시작하기를 눌러요", "잔액증명 → 등록면허세 → 등기 순서로 진행해요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "foodsafety", name: "식품안전나라", category: "gov", hosts: ["foodsafetykorea.go.kr"], web: "https://www.foodsafetykorea.go.kr/",
    order: ORDER, upload: ["영업신고증"],
    routes: {
      official_api: NO_API("공개 API 는 식품 정보 조회용이에요(신고는 안 돼요)", "회원가입 후 인증키(개인 가능, 하루 호출 제한)"),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04)", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "영업신고는 정부24 · 식품안전나라에서 본인이 직접 해요(위생교육 · 현장 확인 포함)", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["위생교육을 먼저 받아요", "정부24에서 식품관련영업신고를 찾아 신청해요", "받은 영업신고증을 올려 주시면 제가 읽어 둘게요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "sbiz24", name: "소상공인24", category: "gov", hosts: ["sbiz24.kr"], web: "https://www.sbiz24.kr/",
    order: ORDER, upload: ["지원사업 신청 확인"],
    routes: {
      official_api: NO_API("공개 API 를 찾지 못했어요"),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04)", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "간편인증 · 모바일신분증으로 로그인해 손님이 직접 신청해요", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["소상공인24에 간편인증으로 로그인해요", "지원사업에서 하려는 사업을 골라요", "직접 신청해요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "coupang", name: "쿠팡", category: "sell", hosts: ["coupang.com"], web: "https://www.coupang.com/",
    order: ORDER, upload: [],
    routes: {
      official_api: NO_API("손님 쪽(장보기 · 검색) 공개 API 는 없어요 — 판매자 OPEN API 는 판매자센터 줄"),
      server_browser: { ok: true, why: "첫 화면 · 목록은 열려요. 검색 결과 페이지는 403(2026-12-04) — 그때는 열리는 다른 목록으로 대신 보고 제한을 밝혀요", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "쿠팡 앱에서 손님이 직접 찾거나 주문해요(주문 · 결제는 언제나 손님)", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["쿠팡 앱에서 찾을 물건을 검색해요", "가격 · 배송을 비교해요", "주문은 직접 해요"],
    probe: { at: "2026-12-04", server: "open", signal: "검색 결과만 HTTP 403" },
  },
  {
    id: "coupang-wing", name: "쿠팡 판매자센터", category: "sell", hosts: ["wing.coupang.com", "xauth.coupang.com"], web: "https://wing.coupang.com/", app: { name: "쿠팡 윙", ios: "https://apps.apple.com/kr/app/id1569143887" },
    order: ORDER, upload: ["정산 보고서(엑셀)", "부가세 보고서"],
    routes: {
      official_api: NO_API("공식 OPEN API 가 있지만 아직 붙이지 않았어요", "판매자 등록 · 사업자 인증, 판매자가 WING 에서 키를 받아 연동업체로 우리를 골라야 함(판매자ID 당 1곳)"),
      server_browser: { ok: true, why: "화면 있는 크롬에서 로그인 화면까지 열려요(2026-12-04). 창 없는 크롬은 403", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "쿠팡 윙 앱 · 사이트에서 손님이 직접 해요", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["쿠팡 윙에 로그인해요", "하려는 메뉴(상품 등록 · 주문 · 정산)를 열어요", "받은 정산 엑셀을 올려 주시면 제가 정리해 둘게요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "coupang-eats", name: "쿠팡이츠 사장님", category: "delivery", hosts: ["store.coupangeats.com", "coupangeats.com"], web: "https://store.coupangeats.com/", app: { name: "쿠팡이츠 스토어", ios: "https://apps.apple.com/kr/app/id1459484517" },
    order: ORDER, upload: ["정산 내역"],
    routes: {
      official_api: NO_API("공개 API 가 없어요(쿠팡포스 · 제휴 POS · 브랜드 직접연동만)", "POS · 브랜드 연동 제휴(절차는 공개 문서 없음)"),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04)", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "쿠팡이츠 스토어 앱에서 손님이 직접 해요", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["쿠팡이츠 스토어 앱에 로그인해요", "가게 관리에서 하려는 메뉴를 열어요", "직접 저장해요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "smartstore", name: "스마트스토어센터", category: "sell", hosts: ["sell.smartstore.naver.com", "smartstore.naver.com"], web: "https://sell.smartstore.naver.com/", app: { name: "스마트스토어센터", ios: "https://apps.apple.com/kr/app/id1527200611" },
    order: ORDER, upload: ["정산 내역(엑셀)"],
    routes: {
      official_api: NO_API("커머스API 가 있지만 외부 서비스는 솔루션 · 대행사 입점으로만 불러요 — 아직 입점하지 않았어요", "커머스솔루션(판매자 구독) 또는 API대행사 입점 심사. 판매자 키를 넘겨받아 쓰는 것은 약관 위반 소지"),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04)", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "스마트스토어센터 앱 · 사이트에서 손님이 직접 해요", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["스마트스토어센터에 네이버로 로그인해요", "하려는 메뉴(상품 · 주문 · 정산)를 열어요", "받은 정산 엑셀을 올려 주시면 제가 정리해 둘게요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "baemin", name: "배민 사장님", category: "delivery", hosts: ["self.baemin.com", "biz-member.baemin.com", "ceo.baemin.com", "baemin.com"], web: "https://self.baemin.com/", app: { name: "배민사장님", ios: "https://apps.apple.com/kr/app/id1042003297" },
    order: ORDER, upload: ["부가세 신고 내역", "정산 내역"],
    routes: {
      official_api: NO_API("공개 API 가 없어요(배민 제휴 POS 사를 거쳐서만 연동)", "제휴 POS 사 등록(절차는 공개 문서 없음)"),
      server_browser: { ok: true, why: "로그인 화면까지 열려요(2026-12-04)", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "배민사장님 앱 · 배민셀프서비스에서 손님이 직접 해요", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["배민사장님 앱에 로그인해요", "가게 관리에서 하려는 메뉴를 열어요", "부가세 신고 내역을 받으셨으면 올려 주세요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  {
    id: "yogiyo", name: "요기요 사장님", category: "delivery", hosts: ["ceo.yogiyo.co.kr", "yogiyo.co.kr"], web: "https://ceo.yogiyo.co.kr/", app: { name: "요기요 사장님", ios: "https://apps.apple.com/kr/app/id1303386801" },
    order: ORDER, upload: ["정산 내역"],
    routes: {
      official_api: NO_API("공개 API 를 찾지 못했어요"),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04)", verified: true },
      device_browser: DEVICE_UNSEEN("아직 열어 보지 않았어요"),
      customer_step: { ok: true, why: "요기요 사장님 앱에서 손님이 직접 해요", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["요기요 사장님 앱에 로그인해요", "하려는 메뉴(영업시간 · 메뉴 · 정산)를 열어요", "직접 저장해요"],
    probe: { at: "2026-12-04", server: "open" },
  },
  ...([
    { id: "bank-kb", name: "KB국민은행", hosts: ["kbstar.com"], web: "https://www.kbstar.com/", api: "KB 기업 Open API — 제휴 문의 · 계약(비용 협의), 손님이 기업뱅킹에서 정보 제공 동의", app: undefined },
    { id: "bank-shinhan", name: "신한은행", hosts: ["shinhan.com"], web: "https://www.shinhan.com/", api: "신한 오픈 API — 기관 등록(서류 · 사업기획서) · 사전 협의", app: { name: "신한 SOL Biz", ios: "https://apps.apple.com/kr/app/id587766126" } },
    { id: "bank-ibk", name: "IBK기업은행", hosts: ["ibk.co.kr"], web: "https://www.ibk.co.kr/", api: "IBK API 포털 — 기업회원 승인 · 보안심사 · 이용계약(비용 협의)", app: { name: "IBK i-ONE Bank 기업", ios: "https://apps.apple.com/kr/app/id6738371777" } },
  ] as const).map((bank): SiteRoute => ({
    id: bank.id, name: bank.name, category: "bank", hosts: bank.hosts, web: bank.web, ...(bank.app ? { app: bank.app } : {}),
    order: ORDER, upload: ["통장 사본", "거래내역(엑셀)"],
    routes: {
      official_api: NO_API("은행 API 는 제휴 계약 뒤에만 써요 — 아직 계약하지 않았어요", `${bank.api}. 오픈뱅킹 이용기관(금융결제원 심사 · 보안점검)과 금융 마이데이터(금융위 허가)는 개인 · 작은 회사가 못 해요`),
      server_browser: { ok: true, why: "첫 화면이 열려요(2026-12-04). 로그인 · 이체는 인증서 · 보안 프로그램이라 손님 몫이고, 돈이 움직이는 일은 하지 않아요", verified: true },
      device_browser: { ok: false, why: "계좌 개설 · 이체는 은행 앱의 본인 확인(신분증 촬영 등)으로만 해요 — 은행 앱으로 넘겨요", verified: false },
      customer_step: { ok: true, why: "은행 앱에서 손님이 직접 해요(비대면 계좌 개설 · 이체)", verified: true },
      guide: GUIDE_CELL,
    },
    guide: ["은행 앱을 열고 로그인해요", "사업자 통장(계좌 개설) 메뉴를 찾아요", "통장 사본을 올려 주시면 제가 읽어 둘게요"],
    probe: { at: "2026-12-04", server: "open" },
  })),
];

/** 주소(또는 사이트 이름)가 속한 사이트 — 주소 끝이 가장 길게 맞는 줄(같은 회사의 다른 서비스가 섞이지 않게). 없으면 null */
export function routeFor(urlOrSite: string): SiteRoute | null {
  const raw = urlOrSite.trim();
  if (!raw) return null;
  const url = raw.includes("://") ? raw : `https://${raw}`;
  let best: { route: SiteRoute; length: number } | null = null;
  for (const route of SITE_ROUTES) for (const host of route.hosts) if (onSites(url, [host]) && (!best || host.length > best.length)) best = { route, length: host.length };
  return best?.route ?? null;
}

export const findSiteRoute = (id: string): SiteRoute | null => SITE_ROUTES.find((route) => route.id === id) ?? null;

/**
 * 지금 이 손님이 쓸 수 있는 길 —
 *   serverBrowser  작업 서버를 쓸 수 있는 계정인가(운영자 + 작업 서버 켜짐)
 *   deviceBrowser  손님 휴대폰 안 앱 브라우저를 쓸 수 있는가 — 앱 손님만(웹은 언제나 false). feat/device-browser 가 채운다
 *   officialReady  붙여 놓은 공식 API 의 사이트 id(지금은 없음)
 */
export type RouteContext = { serverBrowser: boolean; deviceBrowser: boolean; officialReady?: ReadonlySet<string> };

/** 표에 없는 사이트 — 공식 API 없음, 서버 브라우저 먼저(막히면 엔진이 알아챈다), 손님 폰 · 손님 직접 · 안내 */
const UNKNOWN: Omit<SiteRoute, "id" | "name" | "hosts" | "web"> = {
  category: "sell", order: DEFAULT_ROUTE_ORDER, upload: [], guide: ["그 사이트를 열어요", "하려는 메뉴를 찾아 직접 마쳐요"], probe: { at: "", server: "none" },
  routes: {
    official_api: NO_API("이 사이트의 공식 API 를 붙이지 않았어요"),
    server_browser: { ok: true, why: "열어 보기 전이에요", verified: false },
    device_browser: DEVICE_UNSEEN("열어 보기 전이에요"),
    customer_step: { ok: true, why: "손님이 그 사이트에서 직접 해요", verified: false },
    guide: GUIDE_CELL,
  },
};
/** 주소의 사이트 줄 — 표에 없으면 그 주소로 만든 기본 줄 */
export function routeOrDefault(url: string): SiteRoute {
  const found = routeFor(url);
  if (found) return found;
  const name = siteName(url) || "그 사이트";
  return { ...UNKNOWN, id: `site:${name}`, name, hosts: [name], web: /^https:\/\//.test(url) ? url : `https://${name}/` };
}

function usable(route: SiteRoute, kind: RouteKind, ctx: RouteContext): boolean {
  if (!route.routes[kind].ok && kind !== "official_api" && kind !== "guide") return false;
  switch (kind) {
    case "official_api": return Boolean(ctx.officialReady?.has(route.id));
    case "server_browser": return ctx.serverBrowser;
    case "device_browser": return ctx.deviceBrowser;
    default: return true;
  }
}

/** 다음 길 — 표의 순서에서 아직 안 해 본(tried 밖) 쓸 수 있는 첫 길. 다 해 봤으면 guide(언제나 마지막) */
export function nextRoute(route: SiteRoute, tried: readonly RouteKind[], ctx: RouteContext): RouteKind {
  return route.order.find((kind) => !tried.includes(kind) && usable(route, kind, ctx)) ?? "guide";
}

/** 이 사이트를 처음 맡을 때의 길(아무것도 해 보지 않았을 때) */
export const firstRoute = (route: SiteRoute, ctx: RouteContext): RouteKind => nextRoute(route, [], ctx);

/** 이름 뒤에 '을/를' */
function withObject(name: string): string {
  const code = name.trim().charCodeAt(name.trim().length - 1);
  const final = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : false;
  return `${name}${final ? "을" : "를"}`;
}
/** 이름 뒤에 '에서'를 붙일 곳 — 앱이 있으면 '○○ 앱', 없으면 사이트 이름 */
const where = (route: SiteRoute) => (route.app ? `${route.app.name} 앱` : route.name);

/**
 * 그 길로 넘어갈 때 대화에 나가는 한 줄 — AI 가 짓지 않는 고정 문장(AI 가 말을 하지 않았을 때 엔진의 '말 먼저'로 쓴다).
 * 내부 말(API · 서버 · 크롬 · 차단 장치 이름) 없이 쉬운 해요체. 손님이 할 일은 한 가지만.
 */
export function routeSay(route: SiteRoute, kind: RouteKind): string {
  switch (kind) {
    case "official_api": return `${route.name}에 연결해 둔 길로 이어서 할게요.`;
    case "server_browser": return `${withObject(route.name)} 열어서 할게요.`;
    case "device_browser": return `휴대폰 안 브라우저로 ${withObject(route.name)} 열어 이어서 할게요.`;
    case "customer_step": return `이 단계는 ${where(route)}에서 직접 해 주셔야 해요. 마치시면 '다 했어요'라고 말씀해 주세요.${route.upload.length ? ` 받은 ${withObject(route.upload[0])} 올려 주시면 제가 읽어 둘게요.` : ""}`;
    case "guide": return `${route.name}에서는 이렇게 하시면 돼요. ${route.guide.map((step, index) => `${index + 1}) ${step}`).join(" ")}`;
  }
}

/** AI 에게 주는 자료 줄 — 다음 길 · 그 길의 조건. 대화 엔진(시작 전 · 결과 차례)이 같은 모양으로 싣는다 */
export function routeFacts(route: SiteRoute, kind: RouteKind): string[] {
  return [
    `Site: ${route.name}`,
    `Next way: ${kind} — ${route.routes[kind].why}`,
    ...(kind === "customer_step" ? [`Where the founder does it: ${where(route)} (${route.web})`, ...(route.upload.length ? [`Papers the founder can upload for you to read: ${route.upload.join(", ")}`] : [])] : []),
    ...(kind === "guide" ? [`Steps: ${route.guide.join(" / ")}`] : []),
    `Fixed line if you add nothing: ${routeSay(route, kind)}`,
  ];
}

/**
 * 서버 브라우저가 막혔을 때(시작 전에 표로 알거나, 엔진이 알아챘거나) 다음 길 — 서버 브라우저는 해 본 것으로 치고 순서를 잇는다.
 * 대화의 두 자리(start_work 시작 전 · 결과 차례)가 이 함수 하나를 쓴다
 */
export function afterServerBlocked(urlOrSite: string, ctx: Omit<RouteContext, "serverBrowser">): { route: SiteRoute; next: RouteKind } {
  const route = routeOrDefault(urlOrSite.includes("://") ? urlOrSite : `https://${urlOrSite}/`);
  return { route, next: nextRoute(route, ["server_browser"], { ...ctx, serverBrowser: false }) };
}

/** 시작하기 전에 표로 아는 막힘 — 이 사이트는 서버 브라우저 길이 닫혀 있는가(작업 서버에서 막힌 것을 본 사이트) */
export const serverBrowserClosed = (url: string): boolean => routeFor(url)?.routes.server_browser.ok === false;
