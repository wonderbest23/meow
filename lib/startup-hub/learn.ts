import type { HubLesson, HubPaper, HubPlace, HubSource, HubStat } from "./types";

/*
 * 배우기 — 처음 창업하는 사람이 먼저 알아야 하는 것부터.
 *   HUB_LESSONS  답은 여기 적지 않는다. 이미 사람이 확인한 사업 사실 표(data/business-facts — 국세청 · 법령)의 번호만 가리킨다(같은 사실이 두 곳에서 달라지지 않게)
 *   HUB_PAPERS   논문 · 공식 연구 — 초록을 읽고 쓴 결론 한 줄 + 서지 + DOI. 조건이 좁은 연구는 caution 을 꼭 붙인다
 *   HUB_NUMBERS  공식 통계
 *   HUB_CLASSES  무료 강의 — 공공기관 것만, 제목 · 한 줄 · 링크
 * 규칙 시험: scripts/startup-hub.test.ts
 */
const paper = (name: string, url: string, date: string): HubSource => ({ name, url, date, checkedAt: "2026-12-25", recheckBy: "2028-12-31", use: "paper" });
const place = (name: string, url: string): HubSource => ({ name, url, date: "2026-12-25", checkedAt: "2026-12-25", recheckBy: "2027-06-30", use: "fact" });

export const HUB_LESSONS: readonly HubLesson[] = [
  { id: "when", title: "사업자등록은 언제 하나", fact: "registration.when", todo: "biz-registration", stage: "prep" },
  { id: "how", title: "사업자등록은 어떻게 하나", fact: "registration.how", todo: "biz-registration", stage: "prep" },
  { id: "type", title: "간이과세와 일반과세", fact: "tax-type.general-vs-simplified", stage: "prep" },
  { id: "invoice", title: "세금계산서를 못 끊는 때", fact: "tax-type.simplified-invoice", todo: "tax-invoice", stage: "open" },
  { id: "vat", title: "첫 부가세 신고", fact: "tax-calendar.vat-new-business", todo: "vat-filing", stage: "open" },
  { id: "income", title: "종합소득세 신고", fact: "tax-calendar.income-tax", todo: "tax-calendar", stage: "open" },
  { id: "staff", title: "알바 월급을 줄 때", fact: "tax-calendar.withholding", todo: "wage-calc", stage: "open" },
];

export const HUB_PAPERS: readonly HubPaper[] = [
  { id: "age", stage: "idea", title: "빨리 큰 회사를 세운 나이", line: "가장 빨리 큰 회사를 세운 사람은 세울 때 평균 45살이었어요. 같은 업종에서 일해 본 사람이 더 자주 성공했어요.", figure: "45살", cite: "Azoulay 외, American Economic Review: Insights (2020)", caution: "미국 회사 자료예요", source: paper("American Economic Review: Insights", "https://doi.org/10.1257/aeri.20180582", "2020") },
  { id: "hypothesis", stage: "idea", title: "가설을 세우고 시험하기", line: "가설을 세워 시험하는 법을 배운 팀은 안 되는 아이디어를 더 빨리 접었고, 방향은 몇 번만 바꿨어요.", figure: "759개사", cite: "Camuffo 외, Strategic Management Journal (2024)", source: paper("Strategic Management Journal", "https://doi.org/10.1002/smj.3580", "2024") },
  { id: "ask", stage: "idea", title: "손님에게 물으며 고치기", line: "손님에게 직접 물으며 아이디어를 좁힌 팀이 18개월 뒤 성과도 높은 편이었어요.", figure: "152개 팀", cite: "Leatherbee · Katila, Strategic Entrepreneurship Journal (2020)", source: paper("Strategic Entrepreneurship Journal", "https://doi.org/10.1002/sej.1373", "2020") },
  { id: "plan", stage: "prep", title: "사업계획서를 글로 쓰기", line: "비슷한 사람끼리 견줘도, 계획을 글로 쓴 쪽이 사업을 자리 잡게 할 가능성이 높았어요.", figure: "1,088명", cite: "Greene · Hopp, Strategic Entrepreneurship Journal (2017)", source: paper("Strategic Entrepreneurship Journal", "https://doi.org/10.1002/sej.1245", "2017") },
  { id: "money-plan", stage: "prep", title: "한국 청년창업이 버틴 까닭", line: "살아남는 데 자금 계획이 가장 중요했고, 다음이 대표가 아는 정도와 아이템의 새로움이었어요.", figure: "3,540개사", cite: "박춘주 · 홍재범, 벤처창업연구 (2023)", source: paper("벤처창업연구", "https://koreascience.or.kr/article/JAKO202307161420705.page?lang=en", "2023") },
  { id: "partner", stage: "prep", title: "동업자와 몫 나누기", line: "똑같이 나눈 팀은 밖에서 투자받는 일이 적었어요.", cite: "Hellmann · Wasserman, Management Science (2017)", caution: "똑같이 나눈 것이 까닭이라기보다 그런 팀의 성향 차이로 보였어요", source: paper("Management Science", "https://doi.org/10.1287/mnsc.2016.2474", "2017") },
  { id: "ab", stage: "open", title: "둘을 견줘 고르기", line: "두 가지를 나란히 시험해 고른 스타트업은 1년 뒤 성과가 30~100% 나았어요.", figure: "30~100%", cite: "Koning 외, Management Science (2022)", caution: "온라인 서비스를 하는 회사들이에요", source: paper("Management Science", "https://doi.org/10.1287/mnsc.2021.4209", "2022") },
  { id: "pivot", stage: "open", title: "방향은 조금씩 바뀐다", line: "큰 방향 바꾸기는 한 번의 결단이 아니라, 작은 결정이 쌓인 것이었어요.", figure: "결정 93건", cite: "Kirtley · O'Mahony, Strategic Management Journal (2023)", caution: "7개사를 깊이 본 연구예요", source: paper("Strategic Management Journal", "https://doi.org/10.1002/smj.3131", "2023") },
  { id: "advice", stage: "open", title: "어떤 선배에게 묻나", line: "목표와 피드백을 또렷이 하는 선배에게 조언받은 팀은 2년 뒤 28% 더 컸어요.", figure: "+28%", cite: "Chatterji 외, Strategic Management Journal (2019)", source: paper("Strategic Management Journal", "https://doi.org/10.1002/smj.2987", "2019") },
  { id: "initiative", stage: "open", title: "먼저 움직이는 연습", line: "스스로 먼저 움직이는 법을 배운 가게는 이익이 30% 늘었어요. 보통 경영 수업은 뚜렷한 차이가 없었어요.", figure: "+30%", cite: "Campos 외, Science (2017)", caution: "서아프리카 토고의 작은 가게 자료예요", source: paper("Science", "https://doi.org/10.1126/science.aan5329", "2017") },
  { id: "close-why", stage: "open", title: "한국 가게가 문 닫는 까닭", line: "임대료 · 대출금리 · 고정 인건비가 폐업에 뚜렷한 영향을 줬어요.", cite: "남윤미, 한국은행 BOK 경제연구 (2017)", caution: "학술지 논문이 아니라 한국은행 연구보고서예요", source: paper("한국은행 경제연구원", "https://ideas.repec.org/p/bok/wpaper/1705.html", "2017") },
];

const LIFE: HubSource = { name: "국가데이터처 기업생멸행정통계", url: "https://mods.go.kr/board.es?act=view&bid=11469&list_no=447531&mainXml=Y&mid=a10301010000", date: "2026-10-22", checkedAt: "2026-12-25", recheckBy: "2027-10-31", use: "fact" };
const SOLO: HubSource = { name: "중소벤처기업부 1인 창조기업 실태조사", url: "https://www.mss.go.kr/site/smba/ex/bbs/View.do?cbIdx=86&bcIdx=1067126", date: "2026-04-09", checkedAt: "2026-12-25", recheckBy: "2027-04-30", use: "fact" };
export const HUB_NUMBERS: readonly HubStat[] = [
  { id: "survive-1y", value: "63.9%", label: "새 회사가 1년 뒤 남아 있는 비율", source: LIFE },
  { id: "survive-5y", value: "36.5%", label: "5년 뒤 남아 있는 비율", source: LIFE },
  { id: "first-sale", value: "2.6개월", label: "혼자 창업한 사람이 첫 매출을 내기까지", source: SOLO },
  { id: "break-even", value: "29.8개월", label: "본전을 맞추기까지", source: SOLO },
  { id: "open-cost", value: "8,300만 원", label: "가게를 차리는 데 든 돈(평균)", note: "그중 내 돈은 5,900만 원", source: { name: "정책브리핑 · 중소벤처기업부", url: "https://www.korea.kr/news/policyNewsView.do?newsId=148960963", date: "2026-03-17", checkedAt: "2026-12-25", recheckBy: "2027-04-30", use: "text" } },
  { id: "close-why", value: "70.9%", label: "문 닫은 까닭으로 벌이가 줄어서를 꼽은 비율", note: "여러 개를 고를 수 있는 조사예요", source: { name: "중소벤처기업부", url: "https://www.mss.go.kr/site/smba/ex/bbs/View.do?cbIdx=288&bcIdx=1069562", date: "2026-07-02", checkedAt: "2026-12-25", recheckBy: "2027-07-31", use: "fact" } },
];

export const HUB_CLASSES: readonly HubPlace[] = [
  { id: "sbiz", name: "소상공인 지식배움터", line: "가입하지 않아도 들을 수 있어요", url: "https://edu.sbiz.or.kr/edu/common/introduce.do", source: place("소상공인시장진흥공단", "https://edu.sbiz.or.kr/edu/common/introduce.do") },
  { id: "edu", name: "창업에듀", line: "15분 안팎으로 나눈 강의예요", url: "https://www.kised.or.kr/menu.es?mid=a20201030000", source: place("창업진흥원", "https://www.kised.or.kr/menu.es?mid=a20201030000") },
  { id: "ip", name: "국가지식재산교육포털", line: "상표 · 특허를 배워요", url: "https://kipo.go.kr/ko/kpoContentView.do?menuCd=SCD0200354", source: place("지식재산처", "https://kipo.go.kr/ko/kpoContentView.do?menuCd=SCD0200354") },
];
