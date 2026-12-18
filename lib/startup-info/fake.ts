import { STARTUP_SOURCE_LIST_URL, kstToday, mergeNotices, stageYearsOf, stagesOf, type StartupNotice, type StartupSource } from "./domain";

/*
 * 가짜 공고 — 합성 미리보기 · 개발에서 화면을 0원으로 보는 용도(바깥을 부르지 않는다). 운영에서는 쓰이지 않는다(lib/startup-info/config.ts).
 * 실제 기관 · 실제 공고가 아니다: 제목 앞에 '[예시]', 기관 이름에 '예시'를 붙이고, 원문 주소는 출처 사이트의 공고 목록으로만 보낸다.
 * 마감은 오늘에서 며칠 뒤(days)로 적어 언제 열어도 임박 · 여유 · 마감일 없음이 섞여 보인다.
 * 대상은 실제 칸 모양으로 — K-Startup 신청자 종류 목록(일반인, 대학생 …) · 기업마당 이름 하나(소상공인 · 여성기업) · 짧은 글. 기관만 받는 공고 하나(미리보기에서 '기관 대상 공고'가 보이게).
 */
/** enyy = K-Startup 창업 기간 글(실제 파서로 단계 · 연수를 만든다) · 기업마당은 "" */
type Fake = { no: number; source: StartupSource; title: string; org: string; region: string; field: string; target: string; enyy: string; days: number | null; summary: string };

export const FAKE_STARTUP_NOTICES: readonly Fake[] = [
  { no: 1, source: "kstartup", title: "예비 창업자 사업화 지원 모집", org: "예시창업지원센터", region: "전국", field: "사업화", target: "일반인, 대학생", enyy: "예비창업자", days: 1, summary: "아이디어를 시제품으로 만드는 비용을 최대 5,000만 원까지 지원하고 멘토링을 붙여 주는 예시 공고예요. 자격은 원문에서 확인해 주세요." },
  { no: 2, source: "kstartup", title: "동네 가게 온라인 판매 첫걸음 교육", org: "예시소상공인재단", region: "서울", field: "멘토링 · 컨설팅 · 교육", target: "일반기업, 1인 창조기업", enyy: "예비창업자,1년미만,2년미만,3년미만", days: 3, summary: "스마트스토어 열기부터 사진 찍기, 상세 페이지 쓰기까지 4주 동안 배우는 예시 교육이에요." },
  { no: 3, source: "bizinfo", title: "청년 창업 공간 입주 기업 모집", org: "예시청년창업재단", region: "경기", field: "시설 · 공간 · 보육", target: "만 39세 이하 창업자", enyy: "", days: 6, summary: "사무 공간과 회의실을 1년 동안 쓰고, 세무 · 법률 상담을 받을 수 있는 예시 입주 공고예요." },
  { no: 4, source: "kstartup", title: "초기 창업 기업 시제품 제작 지원", org: "예시기술창업원", region: "부산", field: "사업화", target: "제조 분야 창업 기업", enyy: "1년미만,2년미만,3년미만", days: 12, summary: "시제품 설계와 제작비를 최대 3천만 원 지원하는 예시 공고예요. 지원 비율은 원문에서 확인해 주세요." },
  { no: 5, source: "bizinfo", title: "소상공인 정책 자금 융자 안내", org: "예시금융지원센터", region: "전국", field: "금융", target: "소상공인", enyy: "", days: null, summary: "운영 자금과 시설 자금을 1억 원 이내로 빌려주는 예시 안내예요. 예산이 다 쓰이면 먼저 끝날 수 있어요." },
  { no: 6, source: "kstartup", title: "지역 특화 먹거리 창업 경진 대회", org: "예시지역혁신센터", region: "전북", field: "행사 · 네트워크", target: "식품 분야 예비 · 초기 창업자", enyy: "예비창업자,1년미만,2년미만,3년미만", days: 20, summary: "지역 농산물을 쓴 먹거리 아이디어를 겨루는 예시 대회예요. 뽑힌 팀에는 상금과 판로 연결을 지원해요." },
  { no: 7, source: "kstartup", title: "도약기 기업 해외 진출 준비 과정", org: "예시글로벌창업원", region: "전국", field: "글로벌", target: "수출을 준비하는 창업 기업", enyy: "3년미만,5년미만,7년미만", days: 27, summary: "해외 전시회에 나가는 비용을 1,500만 원까지 돕고 현지 시장 조사를 함께 하는 예시 과정이에요." },
  { no: 8, source: "bizinfo", title: "여성 창업자 맞춤 상담 주간", org: "예시여성기업센터", region: "대구", field: "창업", target: "여성기업", enyy: "", days: 34, summary: "세무, 노무, 마케팅 전문가와 1:1 로 상담하는 예시 행사예요." },
  { no: 9, source: "bizinfo", title: "1인 사업자 디지털 전환 바우처", org: "예시디지털지원단", region: "인천", field: "기술", target: "직원 없는 1인 사업자", enyy: "", days: 45, summary: "예약 · 주문 · 고객 관리 도구를 들일 때 쓰는 예시 바우처예요." },
  { no: 10, source: "kstartup", title: "창업 기업 인력 채용 연계 사업", org: "예시일자리창업센터", region: "제주", field: "인력", target: "직원을 뽑으려는 창업 기업", enyy: "1년미만,2년미만,3년미만,5년미만,7년미만", days: null, summary: "채용 공고 쓰기와 면접 준비를 무료로 돕고 지원자와 이어 주는 예시 사업이에요. 늘 받고 있어요." },
  { no: 11, source: "kstartup", title: "창업 지원 프로그램 주관기관 모집", org: "예시창업진흥센터", region: "전국", field: "멘토링 · 컨설팅 · 교육", target: "대학, 연구기관", enyy: "", days: 40, summary: "창업 기업 컨설팅을 함께 맡을 기관을 뽑는 예시 공고예요. 기관당 운영비 최대 2억 원." },
];

const DAY_MS = 86_400_000;

/** 지금 기준 가짜 공고 — 실제 공고와 같은 모양 · 같은 정렬 */
export function fakeStartupNotices(now: Date): StartupNotice[] {
  const today = kstToday(now), base = Date.parse(`${today}T00:00:00Z`);
  const day = (offset: number) => new Date(base + offset * DAY_MS).toISOString().slice(0, 10);
  return mergeNotices([FAKE_STARTUP_NOTICES.map((item) => ({
    id: `${item.source}:example-${item.no}`, source: item.source, title: `[예시] ${item.title}`, org: item.org, region: item.region, field: item.field, target: item.target, stages: stagesOf(item.enyy), stageYears: stageYearsOf(item.enyy),
    startDate: day(-14), endDate: item.days === null ? null : day(item.days), summary: item.summary, url: STARTUP_SOURCE_LIST_URL[item.source],
  }))], today);
}
