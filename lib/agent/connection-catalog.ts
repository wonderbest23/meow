import { AGENT_CONNECTIONS, type ConnectionCategory, type PublicConnection } from "./connections";

/*
 * 연결 목록의 '준비 중' 줄 — 참고 앱이 연결 목록에 올린 서비스(명세 03 의 사이트 목록 표, 그룹 · id 그대로)를 우리 목록에도 줄로 보인다.
 * 아직 로그인 화면을 열어 확인하지 않은 곳이라 시작할 수 없다(status soon — lib/agent/connections.ts 의 규칙: 못 본 것은 soon).
 * 확인하면 AGENT_CONNECTIONS 로 옮긴다(같은 id 가 거기 있으면 여기 줄은 빠진다). 카드사 묶음은 맡지 않기로 해서(명세 03 ④-5) '연결 불가'(blocked) 줄로 까닭과 함께 보인다.
 * 대입: 줄 모양 · 한 줄 설명 · 준비 중 까닭은 기존 soon 줄(daangn-business · google)의 모양 그대로. 시험: scripts/agent-connections.test.ts
 */
type Group = { label: string; category: ConnectionCategory; summary: string; keepDays: 0 | 30; items: ReadonlyArray<readonly [string, string]>; /** 맡지 않는 묶음 — 연결 불가 줄(까닭 한 줄) */ blocked?: string };
export const CATALOG_SOON_REASON = "준비 중이에요. 로그인 화면을 확인하고 있어요.";

export const CONNECTION_CATALOG: readonly Group[] = [
  { label: "한국 공공기관", category: "gov", keepDays: 0, summary: "공공 서비스 조회 · 신청을 대신 찾아 드려요", items: [["hometax", "홈택스"], ["gov24", "정부24"], ["work24", "고용24"], ["seoul", "서울시"], ["dhlottery", "동행복권"], ["foresttrip", "숲나들e"], ["riroschool", "리로스쿨"], ["mmca", "국립현대미술관"]] },
  { label: "한국 쇼핑 · 중고 · 뷰티 · 책", category: "sell", keepDays: 30, summary: "주문 · 배송 · 재고를 대신 확인해요", items: [["11st", "11번가"], ["29cm", "29CM"], ["ably", "에이블리"], ["auction", "옥션"], ["coupang", "쿠팡"], ["gmarket", "G마켓"], ["ssg", "SSG.COM"], ["lotte-on", "롯데ON"], ["kurly", "컬리"], ["musinsa", "무신사"], ["oliveyoung", "올리브영"], ["gsshop", "GS SHOP"], ["cj-the-market", "CJ더마켓"], ["costco-kr", "코스트코 코리아"], ["daiso", "다이소몰"], ["bunjang", "번개장터"], ["joongna", "중고나라"], ["kream", "KREAM"], ["zigzag", "지그재그"], ["wconcept", "W컨셉"], ["lookpin", "룩핀"], ["ohou", "오늘의집"], ["oasis", "오아시스마켓"], ["pulmuone", "풀무원"], ["dailyshot", "데일리샷"], ["shilla-duty-free", "신라면세점"], ["shinsegae-duty-free", "신세계면세점"], ["hmp", "HMP몰"], ["aladin", "알라딘"], ["yes24", "예스24"], ["kyobo", "교보문고"], ["malltail", "몰테일"]] },
  { label: "한국 배달 · 외식 · 사장님", category: "sell", keepDays: 30, summary: "가게 주문 · 리뷰 · 예약을 대신 확인해요", items: [["baemin-ceo", "배민셀프서비스"], ["coupang-eats-store", "쿠팡이츠 스토어"], ["yogiyo", "요기요 사장님"], ["catchtable", "캐치테이블"], ["dinnerqueen", "디너의여왕"]] },
  { label: "한국 통신", category: "work", keepDays: 30, summary: "요금 · 사용량 · 청구서를 대신 확인해요", items: [["kt", "KT"], ["kt-m-mobile", "KT M모바일"], ["lguplus", "LG U+"], ["tworld", "T world"]] },
  { label: "한국 카드사", category: "money", keepDays: 0, summary: "카드 사용 내역 확인", blocked: "카드사 로그인 상태는 맡지 않아요. 카드 내역은 직접 확인해 주세요.", items: [["hanacard", "하나카드"], ["hyundaicard", "현대카드"], ["kbcard", "KB국민카드"], ["samsungcard", "삼성카드"], ["shinhancard", "신한카드"], ["wooricard", "우리카드"]] },
  { label: "한국 여행 · 교통 · 숙박 · 공연", category: "work", keepDays: 30, summary: "예약 · 표 · 일정을 대신 찾아 드려요", items: [["korail", "코레일"], ["srt", "SRT"], ["koreanair", "대한항공"], ["asiana", "아시아나항공"], ["jejuair", "제주항공"], ["jinair", "진에어"], ["airbusan", "에어부산"], ["eastarjet", "이스타항공"], ["yanolja", "야놀자"], ["yeogi", "여기어때"], ["myrealtrip", "마이리얼트립"], ["socar", "쏘카"], ["camfit", "캠핏"], ["cgv", "CGV"], ["megabox", "메가박스"], ["lotte-cinema", "롯데시네마"], ["ticketlink", "티켓링크"], ["bokdaeri", "복대리"]] },
  { label: "한국 포털 · 메신저 · 메일 · 그룹웨어", category: "work", keepDays: 30, summary: "메일 · 일정 · 업무 메시지를 대신 정리해요", items: [["naver", "네이버"], ["naver-calendar", "네이버 캘린더"], ["naver-works", "네이버웍스"], ["kakao", "카카오"], ["kakaotalk", "카카오톡"], ["daum-mail", "다음 메일"], ["nate", "네이트"], ["mailplug", "메일플러그"], ["hiworks", "하이웍스"], ["daouoffice", "다우오피스"], ["jandi", "잔디"], ["flow", "플로우"], ["everytime", "에브리타임"], ["remember", "리멤버"]] },
  { label: "한국 일자리 · 프리랜서 · 체험단", category: "promo", keepDays: 30, summary: "공고 · 지원 · 의뢰를 대신 확인해요", items: [["jobkorea", "잡코리아"], ["saramin", "사람인"], ["albamon", "알바몬"], ["wanted", "원티드"], ["kmong", "크몽"], ["soomgo", "숨고"], ["revu", "레뷰"], ["reviewplace", "리뷰플레이스"], ["panelnow", "패널나우"]] },
  { label: "한국 사업 도구 · 금융", category: "money", keepDays: 30, summary: "매출 · 세무 · 비용을 대신 확인해요", items: [["cafe24", "카페24"], ["bznav", "비즈넵"], ["gowid", "고위드"], ["paysign", "페이사인"]] },
  { label: "한국 생활 · 콘텐츠", category: "work", keepDays: 30, summary: "예약 · 구독 · 일정을 대신 확인해요", items: [["goodoc", "굿닥"], ["kidsnote", "키즈노트"], ["melon", "멜론"], ["millie", "밀리의 서재"], ["ridi", "리디"], ["tving", "티빙"], ["watcha", "왓챠"], ["hellobot", "헬로우봇"], ["todomate", "투두메이트"], ["bongee", "봉이"], ["timetree", "타임트리"], ["timeblocks", "타임블럭스"]] },
  { label: "일본", category: "sell", keepDays: 30, summary: "일본 쇼핑 · 여행 예약을 대신 확인해요", items: [["amazon-jp", "Amazon.co.jp"], ["ana", "ANA"], ["jal", "JAL"], ["jalan", "じゃらん"], ["ikyu", "一休.com"], ["eki-net", "えきねっと"], ["smart-ex", "スマートEX"], ["tabelog", "食べログ"], ["demae-can", "出前館"], ["rakuten", "楽天"], ["mercari", "メルカリ"], ["yodobashi", "ヨドバシ"], ["nitori", "ニトリ"], ["uniqlo", "ユニクロ"], ["zozotown", "ZOZOTOWN"], ["cosme", "@cosme"], ["money-forward", "マネーフォワード"], ["pia", "チケットぴあ"], ["eplus", "イープラス"], ["toho-cinemas", "TOHOシネマズ"], ["times-car", "タイムズカー"], ["yamato", "ヤマト運輸"], ["recruit", "リクルート"]] },
  { label: "미국 · 글로벌 쇼핑 · 배달", category: "sell", keepDays: 30, summary: "해외 주문 · 배송을 대신 확인해요", items: [["amazon", "Amazon"], ["ebay", "eBay"], ["best-buy", "Best Buy"], ["target", "Target"], ["costco", "Costco"], ["instacart", "Instacart"], ["doordash", "DoorDash"], ["grubhub", "Grubhub"], ["uber-eats", "Uber Eats"], ["weee", "Weee!"], ["temu", "Temu"], ["aliexpress", "AliExpress"], ["taobao", "淘宝"], ["qoo10", "Qoo10"], ["craigslist", "Craigslist"]] },
  { label: "미국 · 글로벌 여행 · 교통 · 공연 · 외식", category: "work", keepDays: 30, summary: "해외 숙소 · 표 · 예약을 대신 찾아 드려요", items: [["airbnb", "Airbnb"], ["agoda", "Agoda"], ["booking-com", "Booking.com"], ["hotels-com", "Hotels.com"], ["trip-com", "Trip.com"], ["klook", "Klook"], ["delta", "Delta"], ["united", "United"], ["amtrak", "Amtrak"], ["hertz", "Hertz"], ["enterprise", "Enterprise"], ["turo", "Turo"], ["uber", "Uber"], ["fastrak", "FasTrak"], ["amc-theatres", "AMC Theatres"], ["fandango", "Fandango"], ["ticketmaster", "Ticketmaster"], ["stubhub", "StubHub"], ["seatgeek", "SeatGeek"], ["eventbrite", "Eventbrite"], ["opentable", "OpenTable"], ["resy", "Resy"], ["luma", "Luma"]] },
  { label: "글로벌 업무 · SNS · 생활", category: "promo", keepDays: 30, summary: "파일 · 할 일 · 게시물을 대신 정리해요", items: [["dropbox", "Dropbox"], ["todoist", "Todoist"], ["linkedin", "LinkedIn"], ["instagram", "Instagram"], ["threads", "Threads"], ["pinterest", "Pinterest"], ["telegram", "Telegram"], ["netflix", "Netflix"], ["garmin-connect", "Garmin Connect"], ["pge", "PG&E"], ["fedex", "FedEx"], ["ups", "UPS"], ["usps", "USPS"]] },
];

/** 목록에 덧붙일 준비 중 줄 — 이미 연결 목록에 있는 서비스(같은 id · 같은 이름)는 빼고, 같은 id 는 한 번만 */
export function catalogConnections(existing = AGENT_CONNECTIONS): PublicConnection[] {
  const taken = new Set(existing.flatMap((item) => [item.id, item.name]));
  const seen = new Set<string>();
  return CONNECTION_CATALOG.flatMap((group) => group.items.flatMap(([id, name]) => {
    if (taken.has(id) || taken.has(name) || seen.has(id)) return [];
    seen.add(id);
    return [{ id, name, category: group.category, summary: group.summary, status: group.blocked ? "blocked" as const : "soon" as const, reason: group.blocked ?? CATALOG_SOON_REASON, saves: group.keepDays > 0 }];
  }));
}
