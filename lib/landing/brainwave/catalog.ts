import { firstSectorMatch } from "../../sector-match";
/*
 * Brainwave.io Landing Page UI Kit (Figma Community, Seju_ui_ux, CC BY 4.0)
 * 파일 키 AeGTjTTByOZTjZv7Pt8Ehd — 페이지 26장을 노드 그대로 옮겼다.
 *
 * 생성: scripts/brainwave-convert.py (Figma MCP get_design_context 출력 → public/data/brainwave/*.json)
 * 자산: public/brainwave/<id>/
 * 세로 길이(h)는 Figma 프레임에서 잰 값이다.
 */
export type BrainwavePageMeta = { id: string; node: string; name: string; group: "landing" | "inner"; h: number; ko: string };

export const BRAINWAVE_PAGES: BrainwavePageMeta[] = [
  { id: "0-2555", node: "0:2555", name: "01-Agency",            group: "landing", h: 7713, ko: "에이전시" },
  { id: "0-2385", node: "0:2385", name: "02-SaaS Subscription", group: "landing", h: 6035, ko: "병원·클리닉" },
  { id: "0-2226", node: "0:2226", name: "03-Coworking",         group: "landing", h: 5719, ko: "동네 가게" },
  /* 킷에 없는 자체 디자인(1-…) — 동네 가게와 같은 역할이지만 카드 6·메뉴 6·사진·자주 묻는 질문·후기 칸까지 다 보여 준다 */
  { id: "1-2226", node: "1:2226", name: "11-Local Shop 2",    group: "landing", h: 4800, ko: "동네 가게 2" },
  { id: "0-1950", node: "0:1950", name: "04-Job Site",          group: "landing", h: 5951, ko: "채용 사이트" },
  { id: "0-1371", node: "0:1371", name: "05-Web Application",   group: "landing", h: 5107, ko: "웹 서비스" },
  { id: "0-1102", node: "0:1102", name: "06-ECommerce",         group: "landing", h: 5998, ko: "온라인 상점" },
  { id: "0-421",  node: "0:421",  name: "07-Mobile App",        group: "landing", h: 7040, ko: "갤러리형(사진·공간)" },
  { id: "0-290",  node: "0:290",  name: "08-Consultation",      group: "landing", h: 4541, ko: "상담 서비스" },
  { id: "0-181",  node: "0:181",  name: "09-Product",           group: "landing", h: 5396, ko: "단일 상품" },
  { id: "0-2",    node: "0:2",    name: "10-B2B",               group: "landing", h: 4742, ko: "기업 서비스" },
  { id: "0-3347", node: "0:3347", name: "01 - About Us",          group: "inner", h: 4334, ko: "소개" },
  { id: "0-3446", node: "0:3446", name: "02 - Pricing 01",        group: "inner", h: 2486, ko: "요금 1" },
  { id: "0-3558", node: "0:3558", name: "03 - Pricing 02",        group: "inner", h: 2575, ko: "요금 2" },
  { id: "0-3659", node: "0:3659", name: "04 - Pricing 03",        group: "inner", h: 2232, ko: "요금 3" },
  { id: "0-3728", node: "0:3728", name: "05 - Sign In 01",        group: "inner", h: 1554, ko: "로그인" },
  { id: "0-3745", node: "0:3745", name: "06 - Sign Up 01",        group: "inner", h: 1748, ko: "회원가입" },
  { id: "0-3763", node: "0:3763", name: "07 - Reset Password 01", group: "inner", h: 1403, ko: "비밀번호 재설정" },
  { id: "0-3777", node: "0:3777", name: "08 - Contact 01",        group: "inner", h: 1792, ko: "문의 1" },
  { id: "0-3807", node: "0:3807", name: "09 - Contact 02",        group: "inner", h: 2013, ko: "문의 2" },
  { id: "0-3853", node: "0:3853", name: "10 - Contact 03",        group: "inner", h: 1803, ko: "문의 3" },
  { id: "0-3890", node: "0:3890", name: "11 - Terms & Conditions", group: "inner", h: 2247, ko: "이용약관" },
  { id: "0-3919", node: "0:3919", name: "12 - Job Opening",       group: "inner", h: 3667, ko: "채용 공고" },
  { id: "0-4032", node: "0:4032", name: "13 - Job Details",       group: "inner", h: 2642, ko: "채용 상세" },
  { id: "0-4065", node: "0:4065", name: "14 - Product Details",   group: "inner", h: 2609, ko: "상품 상세" },
  { id: "0-4259", node: "0:4259", name: "15 - Cart",              group: "inner", h: 1811, ko: "장바구니" },
  { id: "0-4339", node: "0:4339", name: "16 - Checkout",          group: "inner", h: 2284, ko: "결제" },
];

export const BRAINWAVE_CREDIT = {
  text: "Seju_ui_ux의 ‘Brainwave.io Landing Page UI Kit’",
  url: "https://www.figma.com/design/AeGTjTTByOZTjZv7Pt8Ehd",
};

export function brainwavePage(id: string): BrainwavePageMeta | undefined {
  return BRAINWAVE_PAGES.find((p) => p.id === id);
}

/*
 * 업종 템플릿이 처음 쓰는 페이지 — 편집기에서 다른 템플릿으로 바꿀 수 있다.
 *
 * Figma 디자인을 옮겨 둔 템플릿(BUSINESS_DESIGNED_PAGES)으로만 보낸다. 아직 옮기지 않은
 * 템플릿은 간이 화면으로 나와, 교육·콘텐츠 같은 업종이 밋밋한 페이지를 받았다.
 * 업종 전용 디자인이 생기면 그 업종을 그리로 옮긴다.
 *   손님이 찾아오는 가게(local·wellness)는 메뉴·가격·오시는 길·영업시간이 있는 '동네 가게'
 *   물건을 파는 곳(product)은 '온라인 상점'
 *   교육·콘텐츠·소프트웨어(class·creator·editorial·tech)는 '상담 서비스'
 */
export const BRAINWAVE_DEFAULT_FOR_TEMPLATE: Record<string, string> = {
  service: "0-290",   // 08 Consultation
  local: "0-2226",    // 03 Coworking → 동네 가게
  product: "0-1102",  // 06 ECommerce
  class: "0-290",     // 08 Consultation — 교육 전용(10 B2B) 전까지
  tech: "0-290",      // 08 Consultation — 소프트웨어 전용(02 SaaS) 전까지
  creator: "0-290",   // 08 Consultation — 콘텐츠 전용(01 Agency) 전까지
  wellness: "0-2226", // 03 Coworking → 동네 가게(미용·운동)
  editorial: "0-290",
};

/*
 * 업종 글(업종·상호·대표 상품)로 고르는 전용 디자인 — 템플릿 종류(service·local…)만으로는
 * 병원이 '일반 서비스'로 묶여 상담 디자인을 받았다. 전용 디자인이 있는 업종은 여기서 먼저 고른다.
 */
const DESIGN_FOR_SECTOR: Array<{ test: RegExp; page: string }> = [
  { test: /(병원|의원|치과|한의원|진료|의료|약국|물리치료|재활|검진|피부과|안과|소아과|정형외과|내과|요양)/, page: "0-2385" },
  // 운동·미용 '스튜디오'·반려동물 '호텔'은 동네 가게 디자인 그대로(메뉴·가격·영업시간이 먼저) — 아래 갤러리형보다 먼저 거른다
  { test: /(필라테스|요가|헬스|피트니스|미용|헤어|네일|뷰티|속눈썹|왁싱|반려|애견|펫|강아지|고양이|냥이)/, page: "" },
  // 사진이 곧 실력인 업종 — 작업 사례를 크게 보여 주는 갤러리형
  { test: /(인테리어|리모델링|부동산|공인중개|건축|시공|사진|스튜디오|촬영|웨딩|포토|숙박|펜션|호텔|게스트하우스|민박|글램핑|스테이)/, page: "0-421" },
];

export function designPageForSector(text: string): string | undefined {
  const value = text.replace(/\s+/g, " ");
  return firstSectorMatch(DESIGN_FOR_SECTOR, value, (entry) => entry.test)?.page || undefined;
}
