import type { AgentField, AgentRecipe, AgentStage } from "./types";

const f = (label: string, extra: Partial<AgentField> = {}): AgentField => ({ label, verified: false, ...extra });
const me = (label: string, note?: string, bySite?: boolean): AgentField => ({ label, customerOnly: true, note, ...(bySite ? { bySite } : {}), verified: false });

export const AGENT_STAGES: AgentStage[] = ["준비", "등록", "금융", "판매", "홍보", "세금", "직원", "지원"];

/** 작업 설명서 — 일마다 한 장. 새 일은 여기에 한 장을 더하고 시험을 통과시키면 된다 */
export const AGENT_RECIPES: AgentRecipe[] = [
  { id: "brand-search", stage: "준비", title: "상호 · 상표 중복 확인", summary: "같은 이름의 상표가 이미 있는지 찾아 정리해요.", mode: "remote",
    site: { name: "키프리스", url: "https://www.kipris.or.kr/" }, customerActions: [], fields: [f("찾을 이름", { vaultKey: "brandName" }), f("업종", { vaultKey: "industry" })],
    done: "겹치는 상표 목록과 쓸 수 있는지 판단을 받아요.", status: "soon" },
  { id: "office-search", stage: "준비", title: "소호오피스 찾기 · 비교", summary: "사업자등록 주소로 쓸 수 있는 곳을 사업에 맞춰 추리고 가격 · 계약 방식을 비교해요.", mode: "remote",
    customerActions: [], fields: [f("업종", { vaultKey: "industry" })], done: "조건에 맞는 업체와 신청 화면 주소를 받아요.",
    page: { path: "offices", reply: "사업에 맞는 곳을 추렸어요.", label: "후보 보기" }, status: "ready" },
  { id: "office-contract", stage: "준비", title: "소호오피스 계약", summary: "고른 곳의 신청서를 채워 드려요.", mode: "screen",
    customerActions: ["계약 서명", "결제"], fields: [f("상호", { vaultKey: "bizName" }), f("업종", { vaultKey: "industry" }), me("계약자 이름 · 연락처")],
    done: "계약서와 사업장 주소를 받아요.", status: "soon" },
  { id: "biz-registration", stage: "등록", title: "사업자등록", summary: "신청서에 넣을 내용을 항목별로 준비해 드려요.", mode: "screen",
    site: { name: "홈택스", url: "https://hometax.go.kr/" }, customerActions: ["간편인증 로그인", "내용 확인", "제출"],
    fields: [
      me("이름 · 주민등록번호 · 연락처", "오늘창업은 받지 않아요.", true),
      f("상호(단체명)", { vaultKey: "bizName" }),
      f("개업일", { vaultKey: "openDate" }),
      f("사업장 주소", { vaultKey: "address", atSite: true, note: "홈택스 주소 찾기에서 직접 고르셔야 해요.", before: { recipeId: "office-search", text: "소호오피스 찾기" } }),
      f("업종(업태 · 종목)", { vaultKey: "industry" }),
      f("사업자 유형", { vaultKey: "taxType", note: "홈택스 화면에서 한 번 더 확인하세요." }),
      f("사업장 구분(자가 · 임차)", { vaultKey: "premises", note: "빌린 곳이면 임대차계약서 사진이 필요해요." }),
      f("종업원 수", { vaultKey: "employees" }),
      f("온라인 판매처 이름", { vaultKey: "mallName", optional: true }),
      f("온라인 판매처 주소", { vaultKey: "mallUrl", optional: true }),
    ],
    // 홈택스 간편인증 창(2026-12-04 실제 화면을 열어 이름만 읽었다 — 값 입력 · 인증 요청은 해 보지 않았다. 승인 뒤의 [인증 완료]는 보지 못한 화면이라 짐작)
    identity: { method: "kakao", open: ["^개인용 간편인증$"], provider: "^KAKAO\\(카카오\\)$", fields: [{ part: "name", label: "^이름$" }, { part: "birth", label: "^생년월일$", format: "yyyymmdd" }, { part: "phone", label: "^휴대폰 ?번호$", prefix: "^휴대폰 ?번호 앞자리" }], agree: ["전체 ?동의"], request: "^인증 ?요청$", complete: "^인증 ?완료$", verified: true },
    guide: { login: ["아래 화면에서 인증 회사(카카오톡 · PASS 등)를 골라요", "이름 · 생년월일 · 휴대폰 번호를 넣고 [인증 요청]을 눌러요", "휴대폰의 그 앱에서 승인해요", "화면에서 [인증 완료]를 누른 뒤, 아래 [다 했어요]를 눌러요"] },
    done: "접수 번호가 나오고, 보통 며칠 안에 사업자등록증이 나와요.", status: "ready" },
  { id: "mail-order", stage: "등록", title: "통신판매업 신고", summary: "온라인으로 팔려면 필요한 신고예요. 넣을 내용을 준비해 드려요.", mode: "screen",
    site: { name: "정부24", url: "https://www.gov.kr/" }, customerActions: ["본인 인증", "내용 확인", "제출"],
    fields: [me("대표자 이름 · 주민등록번호 · 연락처"), f("상호", { vaultKey: "bizName" }), f("사업장 주소", { vaultKey: "address" }), f("판매 상품", { vaultKey: "items" }), f("온라인 판매처 주소", { vaultKey: "mallUrl" }), me("구매안전서비스 이용 확인증", "결제사나 입점한 곳에서 다운로드해요.")],
    done: "신고증이 나와요.", law: "행정사", status: "soon" },
  { id: "license-tax", stage: "등록", title: "등록면허세 납부", summary: "통신판매업 신고 뒤에 내는 세금이에요. 내는 화면까지 안내해요.", mode: "screen",
    site: { name: "위택스", url: "https://www.wetax.go.kr/" }, customerActions: ["본인 인증", "납부"], fields: [me("납부자 정보")], done: "납부 확인증이 나와요.", status: "soon" },
  { id: "food-permit", stage: "등록", title: "음식점 · 제조 영업신고", summary: "서류와 순서를 준비해 드려요. 위생교육과 현장 확인은 직접 하셔야 해요.", mode: "guide",
    customerActions: ["위생교육 받기", "현장 확인", "제출"], fields: [f("상호", { vaultKey: "bizName" }), f("사업장 주소", { vaultKey: "address" }), f("업종", { vaultKey: "industry" })],
    done: "영업신고증이 나와요.", law: "행정사", status: "soon" },
  { id: "corp-setup", stage: "등록", title: "법인 설립", summary: "설립 서류에 넣을 내용을 준비해 드려요.", mode: "screen",
    site: { name: "온라인법인설립", url: "https://www.startbiz.go.kr/" }, customerActions: ["인증서 서명", "출자금 입금", "제출"], fields: [f("상호", { vaultKey: "bizName" }), f("본점 주소", { vaultKey: "address" }), f("사업 목적", { vaultKey: "industry" }), me("임원 · 주주 정보")],
    done: "법인 등기와 사업자등록증이 나와요.", law: "법무사", status: "soon" },
  { id: "bank-account", stage: "금융", title: "사업자 통장", summary: "은행 앱에서만 만들 수 있어요. 준비물을 알려 드려요.", mode: "guide",
    customerActions: ["은행 앱에서 본인 확인", "계좌 개설"], fields: [f("상호", { vaultKey: "bizName" })], done: "사업자 계좌 번호가 생겨요.", status: "soon" },
  { id: "pg-signup", stage: "금융", title: "결제사(PG) 가입", summary: "가입 신청서와 서류를 준비해 드려요.", mode: "screen",
    customerActions: ["서명", "심사 대기"], fields: [f("상호", { vaultKey: "bizName" }), f("판매 상품", { vaultKey: "items" }), f("판매처 주소", { vaultKey: "mallUrl" }), me("대표자 정보 · 통장 사본")], done: "결제 연동 키가 나와요.", status: "soon" },
  { id: "domain", stage: "판매", title: "도메인 · 홈페이지", summary: "쓸 수 있는 주소를 찾고 신청 화면을 채워 드려요.", mode: "screen",
    customerActions: ["로그인", "결제"], fields: [f("원하는 이름", { vaultKey: "brandName" })], done: "내 주소로 홈페이지가 열려요.", status: "soon" },
  { id: "smartstore-join", stage: "판매", title: "스마트스토어 입점", summary: "입점 신청서에 넣을 내용을 준비해 드려요.", mode: "screen",
    site: { name: "스마트스토어 판매자센터", url: "https://sell.smartstore.naver.com/" }, customerActions: ["네이버 로그인", "본인 인증", "제출 승인"], fields: [f("스토어 이름", { vaultKey: "mallName" }), f("판매 상품", { vaultKey: "items" }), f("상호", { vaultKey: "bizName" }), me("대표자 정보 · 정산 계좌")], done: "스토어 주소가 생겨요.", status: "soon" },
  { id: "product-listing", stage: "판매", title: "상품 등록", summary: "상품 글과 사진을 만들어 판매처에 올려요.", mode: "official",
    customerActions: ["처음 한 번 판매처 연결"], fields: [f("판매 상품", { vaultKey: "items" })], done: "판매처에 상품이 보여요.", status: "soon" },
  { id: "local-listing", stage: "판매", title: "네이버 플레이스 · 카카오 채널 · 당근 등록", short: "가게 지도 · 채널 등록", summary: "가게 정보를 채워 드려요.", mode: "screen",
    customerActions: ["로그인", "사업자 확인"], fields: [f("상호", { vaultKey: "bizName" }), f("주소", { vaultKey: "address" }), f("업종", { vaultKey: "industry" })], done: "지도와 채널에 가게가 보여요.", status: "soon" },
  { id: "instagram-post", stage: "홍보", title: "인스타 글 · 예약 게시", summary: "글과 이미지를 만들어 정한 시간에 올려요.", mode: "official",
    customerActions: ["처음 한 번 계정 연결"], fields: [f("판매 상품", { vaultKey: "items" }), f("상호", { vaultKey: "bizName" })], done: "정한 시간에 글이 올라가요.", status: "soon" },
  { id: "tax-invoice", stage: "세금", title: "세금계산서 발행", summary: "발행 내용을 채워 드려요.", mode: "screen",
    site: { name: "홈택스", url: "https://hometax.go.kr/" }, customerActions: ["간편인증 로그인", "발행"], fields: [me("거래처 정보 · 금액")], done: "발행 번호가 나와요.", law: "세무사", status: "soon" },
  { id: "tax-filing", stage: "세금", title: "부가세 · 종합소득세 신고", summary: "신고서에 넣을 내용을 준비해 드려요.", mode: "screen",
    site: { name: "홈택스", url: "https://hometax.go.kr/" }, customerActions: ["간편인증 로그인", "내용 확인", "제출"], fields: [me("매출 · 매입 자료")], done: "접수증이 나와요.", law: "세무사", status: "soon" },
  { id: "insurance", stage: "직원", title: "직원 4대보험 신고", summary: "신고서에 넣을 내용을 준비해 드려요.", mode: "screen",
    site: { name: "4대보험", url: "https://www.4insure.or.kr/" }, customerActions: ["인증서 로그인", "제출"], fields: [f("상호", { vaultKey: "bizName" }), f("직원 수", { vaultKey: "employees" }), me("직원 정보")], done: "접수 번호가 나와요.", status: "soon" },
  { id: "gov-support", stage: "지원", title: "정부 지원사업 · 정책자금", summary: "맞는 공고를 찾고 신청서를 써 드려요.", mode: "screen",
    site: { name: "K-스타트업", url: "https://www.k-startup.go.kr/" }, customerActions: ["로그인", "내용 확인", "제출"], fields: [f("상호", { vaultKey: "bizName" }), f("업종", { vaultKey: "industry" }), f("주소", { vaultKey: "address" }), me("대표자 정보")], done: "접수 번호가 나와요.", status: "soon" },
];

/** 화면에 보일 일 이름 — 한 줄에 드는 짧은 이름이 있으면 그것(대화 AI 의 표는 title 을 쓴다) */
export const recipeName = (recipe: Pick<AgentRecipe, "title" | "short">) => recipe.short ?? recipe.title;
export const findRecipe = (id: string) => AGENT_RECIPES.find((recipe) => recipe.id === id);
