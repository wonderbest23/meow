import { exploreStart } from "./tasks";
/** 시작 노트 단계의 일감 — 찾아보기 일감 표에서(지금 되는 일만 · 문장은 표에서) */
const showcaseStepTask = (taskId: string) => exploreStart(taskId);

/*
 * 찾아보기의 '사업 구경'('이런 사업은 어때요') — 오늘창업(운영자)이 만든 예시 사업 모음. 순수 데이터(화면 · 시험이 같이 쓴다).
 * 쓰임 두 가지(2026-12-08 사장님): 예시 사업(이런 사업 · 저런 사업을 보고 시작 노트대로 따라 시작) · 펀딩(예시 모집 · 체험 — 실제 결제는 새 펀딩 부품이 잇는다).
 * 펀딩은 보상형 하나(2026-12-09 사장님 "과감하게 포기하자, 다른 방향으로 가자"): 돈을 내고 물건 · 서비스 · 이용권 · 멤버십을 받는다. 이익 · 지분을 나누는 갈래는 없다.
 * 여기 있는 사업은 모두 **지어낸 예시**다: 상호 · 대표(가명) · 지역 · 비용 · 매출 · 응원 수 모두 실제가 아니다. DB 없이 코드에 둔다.
 *   그래서 화면 어디에서든 이 자료를 보이면 SHOWCASE_EXAMPLE_LABEL('오늘창업이 예시로 만든 사업이에요')을 함께 보인다(시험이 지킨다).
 *   실제 손님 사업을 싣게 되면 이 파일 대신 저장소(lib/explore/showcase-store.ts 의 ShowcaseRepository)를 실제 DB 로 바꾼다.
 * 칸
 *   stage     idea = 아이디어 · prep = 준비 중 · open = 영업 중
 *   costBand  시작 비용대(SHOWCASE_COST_BANDS)
 *   revenue   한 달 매출 범위(만 원). 영업 중일 때만 있고, 아이디어 · 준비 중이면 null
 *   did       오늘창업으로 한 일 — 둘러보기 일감 표(lib/explore/tasks.ts)의 '지금 되는 일' 번호만(아직 안 되는 일을 했다고 쓰지 않는다)
 *   cheers    응원 수(지어낸 시작 값). 이 기기에서 누른 응원은 저장소가 더한다
 *   postedAt  올린 날(최신순 정렬)
 *   campaign  예시 모집(보상형) — 영업 중 · 준비 중 사업만. 보상 단계(물건 · 이용권 · 멤버십 · 수업 · 이름 올리기)와 보내는 달. 실제 결제는 되지 않는다
 *   note      시작 노트(운영자가 쓴 따라 하기 메모) — 시작 비용 나눔(합이 비용대 안) · 한 달 손익 예시(영업 중만, 매출 범위 안) · 첫 걸음(찾아보기의 '지금 되는 일' 번호) · 조심할 점
 * 숫자는 서로 맞아야 한다(시험이 본다): 비용대 ↔ 비용 나눔 합 ↔ 매출 범위 ↔ 손익 ↔ 모집 목표(준비 중은 시작 비용 안, 영업 중은 그 두 배 안 — 늘리는 돈).
 * 유명 브랜드 · 프랜차이즈 이름은 쓰지 않는다(시험이 금지 목록으로 본다).
 * 규칙 시험: scripts/explore-showcase.test.ts · 화면 쪽은 scripts/ui-rules.mjs 의 '사업 구경' 장면.
 */
export const SHOWCASE_EXAMPLE_LABEL = "오늘창업이 예시로 만든 사업이에요";
export const SHOWCASE_SECTION_TITLE = "이런 사업은 어때요";

export type ShowcaseCategoryId = "food" | "online" | "edu" | "pet" | "beauty" | "it" | "craft" | "local" | "unmanned" | "care" | "media" | "agency";
export type ShowcaseStage = "idea" | "prep" | "open";
export type ShowcaseCostBand = "under5m" | "5to20m" | "20to50m" | "over50m";
export type ShowcaseSort = "popular" | "latest";
export type ShowcaseBusiness = {
  id: string; name: string; owner: string; category: ShowcaseCategoryId; stage: ShowcaseStage; region: string;
  line: string; story: string; costBand: ShowcaseCostBand; revenue: { min: number; max: number } | null;
  did: readonly string[]; cheers: number; postedAt: string;
  /** 대표 그림(그림 글자 하나) */
  emoji: string;
  /** 어떤 사업인지 — 무엇을 파는지 · 누가 사는지 · 문 연 달(영업 중일 때만, YYYY-MM) */
  about: { sells: string; buyers: string; since: string | null };
  /** 하는 사람 — 한 줄 이력 · 지금까지 한 사업 수(이 사업 포함). 얼굴은 사진이 아니라 이름 첫 글자 원 */
  ownerProfile: { career: string; ventures: number };
  /** 소식(진행 글) — 최신이 위 */
  updates: ReadonlyArray<{ at: string; text: string }>;
  /** 예시 모집(보상형) — 아이디어 단계는 없다 */
  campaign?: ShowcaseCampaign;
  /** 시작 노트 — 운영자가 쓴 따라 하기 메모 */
  note: ShowcaseNote;
};
/** 금액은 만 원 */
export type ShowcaseNote = {
  costs: ReadonlyArray<{ label: string; amount: number }>;
  /** 한 달 손익 예시 — 영업 중일 때만(매출은 매출 범위 안). 남는 돈 = 매출 − 비용(사장님 몫 · 세금 전) */
  month: { sales: number; costs: ReadonlyArray<{ label: string; amount: number }> } | null;
  /** 첫 걸음 — 찾아보기 일감 번호(지금 되는 일만) */
  steps: readonly string[];
  caution: string;
};

export const SHOWCASE_CATEGORIES: ReadonlyArray<{ id: ShowcaseCategoryId; label: string }> = [
  { id: "food", label: "음식" },
  { id: "online", label: "온라인 판매" },
  { id: "edu", label: "교육" },
  { id: "pet", label: "반려동물" },
  { id: "beauty", label: "뷰티" },
  { id: "it", label: "IT" },
  { id: "craft", label: "공방" },
  { id: "local", label: "지역 서비스" },
  { id: "unmanned", label: "무인 매장" },
  { id: "care", label: "돌봄 · 건강" },
  { id: "media", label: "콘텐츠" },
  { id: "agency", label: "대행 · 수출" },
];
export const SHOWCASE_STAGES: ReadonlyArray<{ id: ShowcaseStage; label: string }> = [
  { id: "idea", label: "아이디어" },
  { id: "prep", label: "준비 중" },
  { id: "open", label: "영업 중" },
];
export const SHOWCASE_COST_BANDS: ReadonlyArray<{ id: ShowcaseCostBand; label: string }> = [
  { id: "under5m", label: "500만 원 미만" },
  { id: "5to20m", label: "500만~2천만 원" },
  { id: "20to50m", label: "2천만~5천만 원" },
  { id: "over50m", label: "5천만 원 이상" },
];
export const SHOWCASE_SORTS: ReadonlyArray<{ id: ShowcaseSort; label: string }> = [
  { id: "popular", label: "인기순" },
  { id: "latest", label: "최신순" },
];

/*
 * 예시 모집(보상형 하나) — 돈을 내고 물건 · 서비스 · 이용권 · 멤버십을 받는다. 실제 결제는 되지 않는다(이 기기에만 남는 체험).
 * 결제 · 계좌 · 송금 · 본인확인 칸은 만들지 않는다. 실제 결제는 새 펀딩 부품(lib/funding)이 따로 잇는다.
 * 돈으로 돌려주는 약속(수익 · 이자 · 배당 · 원금 · 지분 · 몇 % 돌려드림 · 캐시백)은 보상 · 화면 글에 한 글자도 없다 — 금지 낱말 표 SHOWCASE_MONEY_BACK_WORDS 한 곳(시험이 모든 보상 · 화면 글을 본다).
 */
export const SHOWCASE_EXAMPLE_NOTICE = "예시 모집이에요 · 실제 결제는 되지 않아요";
/** 보상형에는 법정 비율 기준이 없다 — 목표에 못 미치면 모두 취소(우리가 정한 값) */
export const SHOWCASE_FAIL_LINE = "목표(100%)에 못 미치면 모두 취소돼요";
/** 모집 기간은 10일 이상 — 우리가 정한 값(법이 아니다) */
export const SHOWCASE_MIN_DAYS = 10;
export type ShowcaseRewardType = "product" | "pass" | "membership" | "class" | "credit";
/** 보상 종류 — 물건 · 이용권(몇 회) · 멤버십 · 구독(얼마 동안) · 수업 · 클래스 · 이름 올리기 */
export const SHOWCASE_REWARD_TYPES: ReadonlyArray<{ id: ShowcaseRewardType; label: string }> = [
  { id: "product", label: "물건" }, { id: "pass", label: "이용권" }, { id: "membership", label: "멤버십 · 구독" }, { id: "class", label: "수업 · 클래스" }, { id: "credit", label: "이름 올리기" },
];
export type ShowcaseReward = { amount: number; title: string; note: string; type: ShowcaseRewardType };
export type ShowcaseCampaign = {
  goal: number; raised: number; backers: number; startsAt: string; endsAt: string;
  /** 모이면 사업자가 오늘창업에 내는 몫(예시 값) — 참여하는 분은 내지 않는다 */ feeRate: number;
  /** 보상을 보내기 시작하는 달(YYYY-MM) */ deliverBy: string;
  rewards: ReadonlyArray<ShowcaseReward>;
};
/** 'YYYY-MM' → 'YYYY년 M월' */
export const showcaseDeliverLabel = (month: string) => month.replace(/^(\d{4})-0?(\d{1,2})$/, "$1년 $2월");
/** 위험 · 알아 둘 것 — 상세의 '위험' 층과 참여 확인 시트가 같이 쓴다(약속으로 읽히는 말 없이) */
export const SHOWCASE_RISKS: readonly string[] = ["보상이 늦어지거나 바뀔 수 있어요", "가게 사정으로 보상을 받지 못할 수 있어요", SHOWCASE_FAIL_LINE];
/** 보상 층 · 숫자 층 · 수수료 층의 글 — 화면은 이 표의 말만 쓴다 */
export const SHOWCASE_REWARD_TEXT = {
  numbers: "모집", raised: "모였어요", goal: "목표", backers: "참여", days: "남은 날", min: "최소 금액", ended: "끝났어요",
  title: "보상", group: "보상 고르기", deliver: (month: string) => `돈이 아니라 물건 · 이용권으로 받아요 · ${month} 무렵부터 받아요`,
  fee: "수수료", feeLine: (rate: string) => `모이면 사업자가 모은 돈의 ${rate}%를 오늘창업에 내요(예시). 참여하는 분은 수수료를 내지 않아요.`,
  risks: "위험 · 알아 둘 것", cancel: "마감 전까지는 언제든 취소할 수 있어요", local: (joined: boolean) => (joined ? "응원 · 질문 · 예시 참여는 이 기기에만 남아요" : "응원 · 질문은 이 기기에만 남아요"),
  people: (count: string) => `${count}명`, peopleTitle: "참여한 사람들", dayCount: (days: number) => `${days}일`, join: (amount: string) => `${amount} 예시로 참여하기`, joined: (amount: string) => `예시 참여 ${amount}`, undo: "취소하기",
  undone: "예시 참여를 취소했어요 · 다시 고를 수 있어요", done: (amount: string) => `${amount} 예시로 참여했어요`,
} as const;
/** 참여 확인 시트의 글 */
export const SHOWCASE_CONFIRM_TEXT = {
  title: "예시 참여 확인", back: "받는 것", risks: "알아 둘 것", ok: "확인", cancel: "취소", example: "예시",
  done: (amount: string) => `${amount} 예시로 참여했어요`, changed: "바뀐 것", raised: "모은 돈", backers: "참여", mine: "내 예시 참여",
  where: "사업 구경 '내 참여 · 저장'에서 다시 볼 수 있어요 · 마감 전까지 취소할 수 있어요", toMine: "내 참여 보기", close: "닫기",
} as const;
/** 고를 수 있는 금액 — 보상 목록의 금액(남은 모집 금액 안에서) */
export function showcaseAmounts(campaign: Pick<ShowcaseCampaign, "goal" | "raised" | "rewards">): number[] {
  const remaining = Math.max(0, campaign.goal - campaign.raised);
  return campaign.rewards.map((reward) => reward.amount).filter((value) => value <= remaining);
}
/** 고른 금액의 보상 — 보상 금액이 아니면 null */
export const showcaseRewardFor = (campaign: Pick<ShowcaseCampaign, "rewards">, amount: number) => campaign.rewards.find((reward) => reward.amount === amount) ?? null;

/* 금지 낱말 한 표(돈으로 돌려주는 약속 · 투자 낱말) — lib/reward-words.ts 한 곳. 보상 글 · 펀딩 화면 글 · 화면 파일을 모두 이 표로 본다 */
export { SHOWCASE_INVEST_WORDS, SHOWCASE_MONEY_BACK_WORDS, showcaseInvestWord, showcaseMoneyBackWord } from "../reward-words";

/* 협업 제안 — 고르기만(글 · 연락처 없음) */
export type ShowcaseCollabKind = "sell-together" | "buy-together" | "promo-swap";
export const SHOWCASE_COLLAB_KINDS: ReadonlyArray<{ id: ShowcaseCollabKind; label: string }> = [
  { id: "sell-together", label: "같이 팔기" },
  { id: "buy-together", label: "재료 같이 사기" },
  { id: "promo-swap", label: "홍보 품앗이" },
];
export const SHOWCASE_QUESTION_MAX = 200;

const r = (min: number, max: number) => ({ min, max });

const BUSINESSES: ReadonlyArray<Omit<ShowcaseBusiness, "campaign" | "emoji" | "about" | "ownerProfile" | "updates" | "note">> = [
  // 음식
  { id: "sodam-banchan", name: "소담찬방", owner: "김윤슬", category: "food", stage: "open", region: "서울 은평구", line: "동네 1인 가구에 일주일 반찬을 배달해요", story: "혼자 사는 이웃이 많은 골목이라 반찬 네 가지를 주 1회 묶어 보내요. 메뉴는 매주 바꾸고, 남는 재료는 다음 주 메뉴에 써요.", costBand: "5to20m", revenue: r(600, 900), did: ["idea-shape", "plan-write", "biz-registration", "menu-board"], cheers: 214, postedAt: "2026-10-02" },
  { id: "morning-green", name: "아침초록 샐러드", owner: "박도담", category: "food", stage: "prep", region: "경기 성남시", line: "출근 전 문 앞에 샐러드를 두고 가요", story: "사무실이 많은 동네에서 새벽에 만든 샐러드를 7시 전에 배달하려고 해요. 지금은 주방 자리를 알아보고 있어요.", costBand: "20to50m", revenue: null, did: ["idea-shape", "startup-budget", "profit-check"], cheers: 97, postedAt: "2026-11-21" },
  { id: "alley-lunchbox", name: "골목도시락 연구소", owner: "이나래", category: "food", stage: "open", region: "대전 서구", line: "아파트 상가에서 포장 도시락만 팔아요", story: "도시락 하나 8천 원, 포장만 해요. 점심 두 시간 장사로 시작해 지금은 저녁 예약도 받아요.", costBand: "20to50m", revenue: r(1100, 1500), did: ["plan-write", "biz-registration", "price-setting", "notice-text"], cheers: 341, postedAt: "2026-09-14" },
  { id: "wheel-bunsik", name: "바퀴달린 분식", owner: "최이든", category: "food", stage: "idea", region: "부산 해운대구", line: "주말 장터를 도는 작은 분식 트럭", story: "주말마다 열리는 플리마켓을 돌며 떡볶이와 어묵을 팔고 싶어요. 트럭을 살지 빌릴지부터 정하는 중이에요.", costBand: "20to50m", revenue: null, did: ["idea-shape", "todo-order"], cheers: 58, postedAt: "2026-11-30" },
  { id: "roasting-alley", name: "볶는골목", owner: "정한결", category: "food", stage: "open", region: "광주 동구", line: "열 평 가게에서 원두를 볶아 동네에 팔아요", story: "매주 두 가지 원두만 볶아서 봉투로 팔아요. 앉을 자리는 없고, 근처 작은 카페 세 곳에 납품도 해요.", costBand: "5to20m", revenue: r(500, 800), did: ["plan-write", "supplier-mail", "order-list"], cheers: 176, postedAt: "2026-10-19" },

  // 온라인 판매
  { id: "camping-second", name: "캠핑두번째", owner: "한새봄", category: "online", stage: "open", region: "경기 고양시", line: "손질한 중고 캠핑용품을 온라인으로 팔아요", story: "한두 번 쓰고 넣어 둔 캠핑 장비를 사서 닦고 고쳐 다시 팔아요. 사진 찍는 방을 따로 두고 일주일에 두 번 올려요.", costBand: "under5m", revenue: r(300, 500), did: ["idea-shape", "price-setting", "insta-text"], cheers: 129, postedAt: "2026-10-27" },
  { id: "green-span", name: "초록한뼘", owner: "윤다온", category: "online", stage: "prep", region: "충북 청주시", line: "작은 반려식물을 화분째 택배로 보내요", story: "흙이 쏟아지지 않게 싸는 방법을 시험하고 있어요. 첫 판매는 여섯 가지 식물로 시작하려고 해요.", costBand: "under5m", revenue: null, did: ["idea-shape", "startup-budget"], cheers: 83, postedAt: "2026-11-25" },
  { id: "closet-crew", name: "옷장정리단", owner: "서라온", category: "online", stage: "open", region: "서울 마포구", line: "빈티지 옷을 저녁 라이브 방송으로 팔아요", story: "주 3회 밤 9시에 한 시간씩 방송해요. 한 번에 서른 벌만 걸고, 남은 옷은 다음 방송 첫 순서로 돌려요.", costBand: "under5m", revenue: r(400, 700), did: ["plan-write", "biz-registration", "event-notice"], cheers: 262, postedAt: "2026-09-30" },
  { id: "tangerine-letter", name: "귤밭편지", owner: "고미르", category: "online", stage: "open", region: "제주 서귀포시", line: "가족 귤밭의 귤을 손편지와 같이 보내요", story: "부모님 귤밭에서 딴 귤을 5kg 상자로 직접 팔아요. 수확철에만 열고, 나머지 계절엔 귤청을 팔아요.", costBand: "under5m", revenue: r(200, 900), did: ["idea-shape", "shop-intro", "insta-text"], cheers: 398, postedAt: "2026-11-08" },

  // 교육
  { id: "block-playground", name: "블록코딩 놀이터", owner: "남누리", category: "edu", stage: "open", region: "경기 수원시", line: "초등학생 네 명씩 코딩을 가르쳐요", story: "상가 2층 작은 방에서 블록 코딩을 가르쳐요. 한 반에 네 명까지만 받고, 방학엔 특강을 열어요.", costBand: "5to20m", revenue: r(450, 650), did: ["plan-write", "biz-registration", "notice-text"], cheers: 151, postedAt: "2026-10-11" },
  { id: "after-work-writing", name: "퇴근후 문장", owner: "임소담", category: "edu", stage: "prep", region: "서울 성동구", line: "직장인 저녁 글쓰기 모임을 열어요", story: "6주 동안 매주 한 편씩 쓰고 서로 읽는 모임이에요. 모임 공간을 시간 단위로 빌려 시작하려고 해요.", costBand: "under5m", revenue: null, did: ["idea-shape", "price-setting"], cheers: 74, postedAt: "2026-11-17" },
  { id: "hand-classroom", name: "손안의 교실", owner: "백아라", category: "edu", stage: "idea", region: "전북 전주시", line: "어르신께 스마트폰 쓰는 법을 알려 드려요", story: "복지관 근처에서 소규모로 스마트폰 교실을 열고 싶어요. 은행 앱과 영상 통화부터 가르칠 생각이에요.", costBand: "under5m", revenue: null, did: ["idea-shape"], cheers: 112, postedAt: "2026-12-01" },
  { id: "ten-minute-english", name: "아침 10분 영어", owner: "신별하", category: "edu", stage: "open", region: "인천 연수구", line: "출근 전 10분 영상 통화로 영어 회화", story: "평일 아침 7시부터 10분씩 일대일로 말하기 연습을 해요. 한 달 단위로 받고, 빠진 날은 주말에 채워요.", costBand: "under5m", revenue: r(250, 400), did: ["idea-shape", "plan-write", "insta-text"], cheers: 88, postedAt: "2026-10-05" },

  // 반려동물
  { id: "walk-buddy", name: "산책친구 멍", owner: "오시온", category: "pet", stage: "open", region: "서울 송파구", line: "바쁜 보호자 대신 강아지와 산책해요", story: "한 번에 한 마리만, 40분씩 걸어요. 산책이 끝나면 사진과 함께 걸은 길을 보내 드려요.", costBand: "under5m", revenue: r(300, 450), did: ["idea-shape", "price-setting", "notice-text"], cheers: 233, postedAt: "2026-10-23" },
  { id: "tail-kitchen", name: "꼬리간식 부엌", owner: "문예솔", category: "pet", stage: "open", region: "경남 창원시", line: "재료 하나만 쓴 강아지 간식을 만들어요", story: "닭가슴살 · 고구마처럼 재료 한 가지로 말린 간식을 만들어요. 동네 동물병원 두 곳에서도 팔아요.", costBand: "5to20m", revenue: r(350, 600), did: ["plan-write", "biz-registration", "supplier-mail"], cheers: 187, postedAt: "2026-09-21" },
  { id: "butler-instead", name: "집사 대신", owner: "장온유", category: "pet", stage: "prep", region: "대구 수성구", line: "여행 간 집에 들러 고양이를 돌봐요", story: "하루 한두 번 들러 밥 · 물 · 화장실을 챙기고 놀아 줘요. 열쇠 맡기는 방법과 약관을 정리하고 있어요.", costBand: "under5m", revenue: null, did: ["idea-shape", "todo-order", "notice-text"], cheers: 95, postedAt: "2026-11-12" },
  { id: "fur-studio", name: "털뭉치 사진관", owner: "권초롱", category: "pet", stage: "idea", region: "경기 용인시", line: "반려동물 가족사진을 찍는 작은 사진관", story: "주말에만 여는 예약제 사진관을 생각하고 있어요. 먼저 출장 촬영으로 손님 반응을 보려고 해요.", costBand: "5to20m", revenue: null, did: ["idea-shape"], cheers: 41, postedAt: "2026-11-28" },

  // 뷰티
  { id: "fingertip-garden", name: "손끝정원 네일", owner: "유해솔", category: "beauty", stage: "open", region: "서울 강서구", line: "1인 예약제 네일숍을 운영해요", story: "하루 다섯 명까지만 예약을 받아요. 디자인은 계절마다 열 가지로 정해 두고 고르게 해요.", costBand: "5to20m", revenue: r(500, 750), did: ["plan-write", "biz-registration", "review-reply", "event-notice"], cheers: 205, postedAt: "2026-10-09" },
  { id: "scalp-pause", name: "두피쉼표", owner: "조겨레", category: "beauty", stage: "prep", region: "부산 부산진구", line: "퇴근길 남성 두피 관리 30분", story: "저녁 7시 이후에만 여는 두피 관리실을 준비해요. 관리 한 번 30분, 한 달 네 번 묶음으로 팔 생각이에요.", costBand: "20to50m", revenue: null, did: ["idea-shape", "startup-budget", "profit-check"], cheers: 66, postedAt: "2026-11-19" },
  { id: "lip-diary", name: "입술일기", owner: "황단비", category: "beauty", stage: "idea", region: "강원 춘천시", line: "식물성 재료로 만든 립밤을 팔고 싶어요", story: "직접 만들어 쓰던 립밤을 작게 팔아 보려고 해요. 화장품 제조 신고가 필요한지부터 알아보는 중이에요.", costBand: "under5m", revenue: null, did: ["idea-shape", "todo-order"], cheers: 52, postedAt: "2026-12-02" },

  // IT
  { id: "seat-left", name: "자리있음", owner: "안마루", category: "it", stage: "prep", region: "서울 관악구", line: "동네 미용실 빈 시간을 알려 주는 서비스", story: "미용실이 빈 시간을 올리면 근처 손님에게 알림이 가는 서비스를 만들어요. 가게 열 곳과 먼저 시험하려고 해요.", costBand: "5to20m", revenue: null, did: ["idea-shape", "plan-write", "profit-check"], cheers: 119, postedAt: "2026-11-05" },
  { id: "one-page-home", name: "한장홈", owner: "배빛나", category: "it", stage: "open", region: "경기 부천시", line: "작은 가게 홈페이지를 한 장으로 만들어요", story: "메뉴 · 위치 · 영업시간만 담은 한 장짜리 홈페이지를 만들어 드려요. 고치는 건 한 달에 두 번까지 무료예요.", costBand: "under5m", revenue: r(200, 350), did: ["plan-write", "quote-draft", "shop-intro"], cheers: 92, postedAt: "2026-10-15" },
  { id: "turns-on-again", name: "다시켜짐 노트북", owner: "송슬기", category: "it", stage: "open", region: "대전 유성구", line: "중고 노트북을 고쳐 학생에게 싸게 팔아요", story: "회사에서 나온 노트북을 사서 부품을 바꾸고 다시 팔아요. 석 달 무상 수리를 붙여요.", costBand: "5to20m", revenue: r(400, 700), did: ["idea-shape", "price-setting", "supplier-mail"], cheers: 144, postedAt: "2026-09-26" },
  { id: "shop-photo-shine", name: "가게사진 반짝", owner: "홍은솔", category: "it", stage: "idea", region: "울산 남구", line: "가게 메뉴 사진을 밝게 다듬어 드려요", story: "휴대폰으로 찍은 메뉴 사진을 밝고 또렷하게 다듬어 주는 일을 하고 싶어요. 장당 값을 정하는 중이에요.", costBand: "under5m", revenue: null, did: ["idea-shape", "price-setting"], cheers: 37, postedAt: "2026-12-03" },

  // 공방
  { id: "slow-leather", name: "느린가죽", owner: "전지음", category: "craft", stage: "open", region: "서울 종로구", line: "손바느질 가죽 지갑을 주문받아 만들어요", story: "주문을 받으면 2주 동안 손으로 꿰매 만들어요. 이름 새기기는 무료로 해 드려요.", costBand: "under5m", revenue: r(250, 450), did: ["plan-write", "biz-registration", "insta-text"], cheers: 168, postedAt: "2026-10-30" },
  { id: "clay-hands", name: "흙손 공방", owner: "강가온", category: "craft", stage: "open", region: "경기 파주시", line: "주말 도자기 원데이 클래스를 열어요", story: "토요일 · 일요일 두 번씩, 한 번에 여섯 명까지 받아요. 구운 그릇은 3주 뒤 택배로 보내요.", costBand: "20to50m", revenue: r(450, 700), did: ["plan-write", "price-setting", "event-notice"], cheers: 221, postedAt: "2026-09-18" },
  { id: "yarn-skein", name: "실한타래", owner: "류보람", category: "craft", stage: "prep", region: "충남 천안시", line: "처음 뜨는 사람을 위한 뜨개 키트", story: "실 · 바늘 · 영상 설명을 한 상자에 담아 팔려고 해요. 첫 키트는 목도리와 컵받침 두 가지예요.", costBand: "under5m", revenue: null, did: ["idea-shape", "startup-budget", "order-list"], cheers: 79, postedAt: "2026-11-14" },
  { id: "dawn-candle", name: "새벽촛불", owner: "모하람", category: "craft", stage: "idea", region: "경북 경주시", line: "여행지 향을 담은 캔들을 만들고 싶어요", story: "동네 길 이름을 붙인 캔들을 만들어 숙소에 납품하는 걸 생각하고 있어요. 먼저 시제품 열 개를 만들어 보려고요.", costBand: "under5m", revenue: null, did: ["idea-shape"], cheers: 33, postedAt: "2026-11-26" },

  // 지역 서비스
  { id: "laundry-run", name: "빨래 대신 갑니다", owner: "차바다", category: "local", stage: "open", region: "서울 동작구", line: "저녁에 빨래를 가져가 다음 날 돌려드려요", story: "원룸이 많은 동네에서 빨래를 가져가 빨고 개어서 다음 날 저녁에 돌려드려요. 가방 하나 단위로 값을 받아요.", costBand: "5to20m", revenue: r(550, 850), did: ["plan-write", "biz-registration", "price-setting", "notice-text"], cheers: 247, postedAt: "2026-10-13" },
  { id: "tidy-day", name: "정리한날", owner: "탁새온", category: "local", stage: "open", region: "경기 화성시", line: "이사 전후 집 정리를 도와드려요", story: "두 사람이 한 팀으로 반나절 동안 옷장 · 주방을 정리해요. 정리 전후 사진으로 견적을 먼저 드려요.", costBand: "under5m", revenue: r(400, 650), did: ["quote-draft", "hiring-post", "review-reply"], cheers: 133, postedAt: "2026-10-21" },
  { id: "paddy-stay", name: "논뷰 하룻밤", owner: "피단아", category: "local", stage: "prep", region: "전남 담양군", line: "시골 빈집을 고쳐 한 팀만 받는 숙소", story: "할머니 댁 빈집을 고쳐 하루 한 팀만 받으려고 해요. 농어촌 민박 신고 조건을 정리하고 있어요.", costBand: "over50m", revenue: null, did: ["idea-shape", "plan-write", "startup-budget"], cheers: 189, postedAt: "2026-11-02" },
  { id: "two-wheel-repair", name: "두바퀴 출장소", owner: "편한울", category: "local", stage: "idea", region: "세종 조치원읍", line: "자전거를 집 앞에서 고쳐 드려요", story: "작은 화물 자전거에 공구를 싣고 출장 수리를 다니고 싶어요. 타이어 교체부터 시작할 생각이에요.", costBand: "under5m", revenue: null, did: ["idea-shape", "todo-order"], cheers: 46, postedAt: "2026-11-23" },

  // 무인 매장
  { id: "snack-nook", name: "새벽간식 창고", owner: "한도윤", category: "unmanned", stage: "open", region: "경기 안산시", line: "아파트 앞 무인 아이스크림 · 과자 할인점", story: "키오스크와 CCTV만 두고 24시간 열어요. 하루 한 번 들러 채우고, 잘 팔리는 것만 남겨요.", costBand: "20to50m", revenue: r(800, 1200), did: ["idea-shape", "startup-budget", "profit-check", "price-setting"], cheers: 187, postedAt: "2026-11-27" },
  { id: "click-booth", name: "찰칵 셀프사진관", owner: "윤채아", category: "unmanned", stage: "prep", region: "대전 유성구", line: "대학가 골목의 무인 셀프 사진관", story: "촬영 부스 세 대와 소품 벽만 두고 무인으로 열려고 해요. 사진 한 번 4천 원, 주말 저녁 손님을 노려요.", costBand: "20to50m", revenue: null, did: ["idea-shape", "rival-price", "startup-budget"], cheers: 124, postedAt: "2026-11-22" },
  { id: "quiet-desk", name: "조용한 칸", owner: "석지후", category: "unmanned", stage: "open", region: "충남 아산시", line: "무인으로 여는 서른 자리 스터디카페", story: "좌석 서른 개를 키오스크 시간권으로 팔아요. 시험 기간에는 새벽까지 거의 다 차고, 청소는 아르바이트가 맡아요.", costBand: "20to50m", revenue: r(900, 1300), did: ["plan-write", "biz-registration", "break-even"], cheers: 156, postedAt: "2026-10-17" },

  // 돌봄 · 건강
  { id: "clinic-together", name: "같이가요 동행", owner: "구하린", category: "care", stage: "open", region: "서울 노원구", line: "혼자 병원 가기 힘든 어르신과 동행해요", story: "집에서 모시고 가서 접수 · 진료 · 약국까지 같이 다녀와요. 다녀온 뒤 가족에게 진료 내용을 정리해 보내요.", costBand: "under5m", revenue: r(300, 500), did: ["idea-shape", "price-setting", "notice-text"], cheers: 276, postedAt: "2026-11-24" },
  { id: "hundred-muscle", name: "백세근력 교실", owner: "변우진", category: "care", stage: "prep", region: "경기 의정부시", line: "어르신 여섯 명씩 근력 운동 교실", story: "복지관 근처 1층에서 한 반 여섯 명씩, 의자에 앉아서 하는 근력 운동부터 가르치려고 해요.", costBand: "5to20m", revenue: null, did: ["idea-shape", "startup-budget", "market-check"], cheers: 98, postedAt: "2026-11-18" },
  { id: "dawn-pilates", name: "아침숨 필라테스", owner: "길서윤", category: "care", stage: "open", region: "부산 수영구", line: "출근 전 6시 반 소그룹 필라테스", story: "기구 여섯 대로 한 반 여섯 명만 받아요. 아침 수업이 먼저 차고, 저녁에는 일대일 수업을 해요.", costBand: "20to50m", revenue: r(900, 1400), did: ["plan-write", "price-setting", "work-schedule"], cheers: 209, postedAt: "2026-10-08" },

  // 콘텐츠
  { id: "town-letter", name: "동네한바퀴 편지", owner: "엄태오", category: "media", stage: "open", region: "대구 중구", line: "동네 소식을 매주 메일로 보내는 구독", story: "새로 연 가게 · 행사 · 동네 이야기를 매주 금요일에 보내요. 한 달 3천 원 구독과 가게 소개 광고로 벌어요.", costBand: "under5m", revenue: r(150, 300), did: ["idea-shape", "price-setting", "blog-post"], cheers: 143, postedAt: "2026-11-29" },
  { id: "one-minute-cook", name: "자취요리 1분", owner: "도하준", category: "media", stage: "open", region: "서울 관악구", line: "1분 자취 요리 영상으로 협찬을 받아요", story: "매일 1분짜리 요리 영상을 올려요. 보는 사람이 늘면서 식재료 협찬과 광고 문의로 벌기 시작했어요.", costBand: "under5m", revenue: r(150, 400), did: ["idea-shape", "insta-text", "quote-draft"], cheers: 231, postedAt: "2026-10-25" },
  { id: "bedtime-radio", name: "잠자리 동화 라디오", owner: "어수아", category: "media", stage: "idea", region: "경기 김포시", line: "아이 잠자리 동화를 읽어 주는 구독", story: "저작권이 끝난 옛이야기를 골라 매일 밤 10분씩 읽어 올리려고 해요. 한 달 구독으로 받을 생각이에요.", costBand: "under5m", revenue: null, did: ["idea-shape", "similar-cases"], cheers: 64, postedAt: "2026-12-02" },

  // 대행 · 수출
  { id: "detail-studio", name: "상세한 페이지", owner: "진나은", category: "agency", stage: "open", region: "경기 하남시", line: "작은 쇼핑몰의 상세페이지를 대신 만들어요", story: "사진 촬영부터 상품 설명 글 · 상세 이미지까지 한 번에 만들어 드려요. 한 상품 25만 원, 수정은 두 번까지예요.", costBand: "under5m", revenue: r(400, 700), did: ["plan-write", "quote-draft", "product-desc"], cheers: 118, postedAt: "2026-11-25" },
  { id: "granny-jang", name: "할머니장 해외배송", owner: "봉예린", category: "agency", stage: "prep", region: "전북 순창군", line: "집에서 담근 고추장을 해외 교민에게", story: "어머니 손맛 그대로 담근 고추장 · 된장을 작은 병에 담아 해외 교민에게 보내려고 해요. 수출 서류와 포장을 알아보고 있어요.", costBand: "5to20m", revenue: null, did: ["idea-shape", "export-check", "cost-sheet"], cheers: 254, postedAt: "2026-11-16" },
  { id: "craft-abroad", name: "작은공방 해외점", owner: "명시우", category: "agency", stage: "idea", region: "서울 성북구", line: "동네 공방 소품을 해외 온라인에 팔아 줘요", story: "공방들의 소품을 모아 영어 상품 설명과 사진을 만들고 해외 온라인 장터에 올려 주는 일을 생각하고 있어요.", costBand: "under5m", revenue: null, did: ["idea-shape", "export-check"], cheers: 71, postedAt: "2026-12-04" },
];

/*
 * 예시 모집 표(보상형) — 금액은 원 · 기간은 날짜. 지어낸 값이다(예시 사업과 같다).
 *   [목표, 모은 돈, 참여자, 시작, 마감, 예시 수수료율, 보상을 보내기 시작하는 달, 보상 단계(금액 · 무엇 · 덧말 · 종류)]
 * 보상은 그 업종 · 그 가게 규모에 맞게(가게가 실제로 파는 값 언저리 · 이용권은 몇 회/얼마 동안을 밝힌다). 돈으로 돌려주는 말은 금지 낱말 표가 막는다.
 * 숫자는 서로 맞아야 한다(시험이 본다): 평균 참여 금액(모은 돈 ÷ 참여자)이 가장 싼 보상과 가장 비싼 보상 사이 · 보내는 달은 마감 다음 달부터 몇 달 안 ·
 *   목표는 가게가 보낼 수 있는 양(준비 중은 시작 비용 안, 영업 중은 그 두 배 안) · 모집 기간 10일 이상.
 */
type P = "product" | "pass" | "membership" | "class" | "credit";
type W = [number, number, number, string, string, number, string, Array<[number, string, string, P]>];
const CAMPAIGNS: Record<string, W> = {
  "sodam-banchan": [10_000_000, 7_420_000, 140, "2026-11-20", "2027-01-19", 0.05, "2027-02", [[18_000, "반찬 꾸러미 1회", "네 가지 · 동네 배달", "product"], [66_000, "반찬 꾸러미 4회", "한 달 · 주 1회 배달", "pass"], [130_000, "반찬 꾸러미 8회", "두 달 · 주 1회 배달", "pass"]]],
  "alley-lunchbox": [20_000_000, 18_350_000, 412, "2026-11-10", "2027-01-09", 0.05, "2027-02", [[24_000, "도시락 3회 교환권", "8천 원 도시락 · 포장", "pass"], [75_000, "도시락 10회 교환권", "두 달 안에 써요", "pass"], [140_000, "도시락 20회 교환권", "저녁 예약 먼저 받아요", "pass"]]],
  "roasting-alley": [15_000_000, 6_210_000, 97, "2026-11-25", "2027-02-23", 0.05, "2027-03", [[12_000, "원두 200g 한 봉", "그 주에 볶은 원두", "product"], [45_000, "원두 정기 배송 4회", "한 달 · 주 1회 200g", "membership"], [120_000, "원두 정기 배송 12회", "석 달 · 주 1회 200g", "membership"]]],
  "camping-second": [5_000_000, 1_830_000, 64, "2026-11-28", "2027-01-27", 0.05, "2027-02", [[15_000, "장비 세척 맡기기 1회", "의자 · 테이블 한 개", "pass"], [35_000, "손질한 캠핑 의자", "중고 · 세척 · 택배비 포함", "product"], [78_000, "처음 캠핑 묶음", "의자 둘 · 랜턴 · 코펠", "product"]]],
  "closet-crew": [8_000_000, 8_000_000, 233, "2026-11-01", "2026-12-31", 0.05, "2027-01", [[20_000, "빈티지 티셔츠 한 벌", "방송 전에 먼저 골라요", "product"], [45_000, "빈티지 겉옷 한 벌", "방송 전에 먼저 골라요", "product"], [90_000, "석 달 멤버십", "방송 30분 먼저 · 택배비 없음", "membership"]]],
  "tangerine-letter": [6_000_000, 4_960_000, 301, "2026-11-15", "2027-01-14", 0.05, "2027-02", [[10_000, "귤청 1병", "500g · 택배비 포함", "product"], [30_000, "귤 5kg 한 상자", "손편지와 같이 · 택배비 포함", "product"], [55_000, "귤 5kg 두 상자", "두 곳으로 나눠 보낼 수 있어요", "product"]]],
  "block-playground": [8_000_000, 5_070_000, 68, "2026-11-18", "2027-02-16", 0.05, "2027-03", [[35_000, "방학 특강 1회", "2시간 · 한 반 네 명", "class"], [150_000, "한 달 수업", "주 2회 · 한 반 네 명", "class"], [280_000, "두 달 수업 · 교재", "주 2회 · 블록 교재 포함", "class"]]],
  "ten-minute-english": [3_000_000, 920_000, 23, "2026-12-01", "2027-01-30", 0.05, "2027-02", [[30_000, "2주 맛보기", "평일 아침 10분 · 10회", "class"], [60_000, "한 달 수업", "평일 아침 10분 · 20회", "class"], [165_000, "석 달 수업", "평일 아침 10분 · 60회", "class"]]],
  "walk-buddy": [4_000_000, 3_120_000, 158, "2026-11-22", "2027-01-21", 0.05, "2027-02", [[18_000, "산책 1회", "40분 · 사진과 걸은 길", "pass"], [65_000, "산책 4회", "한 달 안에 써요", "pass"], [150_000, "산책 10회", "석 달 안에 써요", "pass"]]],
  "tail-kitchen": [12_000_000, 7_600_000, 115, "2026-11-12", "2027-02-10", 0.05, "2027-03", [[12_000, "간식 한 봉", "닭가슴살 또는 고구마", "product"], [33_000, "간식 세 봉 묶음", "재료 세 가지 하나씩", "product"], [99_000, "간식 정기 배송 석 달", "한 달에 세 봉", "membership"]]],
  "fingertip-garden": [10_000_000, 5_640_000, 139, "2026-11-26", "2027-01-25", 0.05, "2027-02", [[35_000, "기본 손 관리 1회", "젤 한 가지 색", "pass"], [60_000, "계절 디자인 1회", "열 가지 중 골라요", "pass"], [160_000, "계절 디자인 3회", "석 달 안에 써요", "pass"]]],
  "one-page-home": [3_000_000, 1_140_000, 14, "2026-11-30", "2027-01-29", 0.05, "2027-02", [[30_000, "홈페이지 고치기 3회", "메뉴 · 시간 바꾸기", "pass"], [150_000, "한 장 홈페이지", "얼리버드 · 1년 고치기 포함", "product"], [250_000, "홈페이지 · 가게 사진", "가게 사진 열 장 찍어 넣기", "product"]]],
  "turns-on-again": [15_000_000, 10_800_000, 132, "2026-11-08", "2027-02-06", 0.05, "2027-03", [[30_000, "노트북 점검 · 청소", "택배 왕복 · 1회", "pass"], [150_000, "노트북 부품 바꾸기", "SSD · 배터리 중 하나", "product"], [290_000, "고친 노트북 한 대", "석 달 무상 수리", "product"]]],
  "slow-leather": [5_000_000, 2_270_000, 88, "2026-11-24", "2027-01-23", 0.05, "2027-03", [[12_000, "가죽 키링", "이름 새기기 무료", "product"], [55_000, "손바느질 카드지갑", "이름 새기기 무료", "product"], [98_000, "손바느질 반지갑", "이름 새기기 무료", "product"]]],
  "clay-hands": [12_000_000, 6_900_000, 102, "2026-11-16", "2027-02-14", 0.05, "2027-03", [[45_000, "원데이 클래스 1인", "그릇 하나 · 3주 뒤 택배", "class"], [85_000, "원데이 클래스 2인", "둘이 같이 · 그릇 둘", "class"], [160_000, "4주 정규반", "주 1회 · 그릇 넷", "class"]]],
  "laundry-run": [15_000_000, 12_880_000, 297, "2026-11-14", "2027-01-13", 0.05, "2027-02", [[12_000, "빨래 가방 1회", "저녁에 가져가 다음 날", "pass"], [42_000, "빨래 가방 4회", "한 달 안에 써요", "pass"], [115_000, "빨래 가방 12회", "석 달 안에 써요", "pass"]]],
  "tidy-day": [6_000_000, 2_050_000, 40, "2026-11-27", "2027-01-26", 0.05, "2027-02", [[35_000, "옷장 하나 정리", "두 시간 · 한 사람", "pass"], [99_000, "주방 정리", "세 시간 · 한 사람", "pass"], [190_000, "반나절 집 정리", "두 사람 · 옷장 · 주방", "pass"]]],
  "morning-green": [30_000_000, 8_640_000, 141, "2026-11-21", "2027-02-19", 0.05, "2027-04", [[10_000, "샐러드 1회 이용권", "문 열면 쓸 수 있어요", "pass"], [50_000, "샐러드 6회 이용권", "한 번은 덤이에요", "pass"], [100_000, "샐러드 13회 이용권", "석 달 안에 써요", "pass"]]],
  "green-span": [4_000_000, 1_210_000, 52, "2026-11-25", "2027-02-23", 0.05, "2027-03", [[12_000, "작은 화분 하나", "여섯 가지 중 골라요", "product"], [30_000, "작은 화분 셋", "흙이 안 쏟아지게 싸요", "product"], [55_000, "화분 셋 · 다달이 하나", "석 달 동안 한 달에 하나 더", "membership"]]],
  "after-work-writing": [3_000_000, 640_000, 29, "2026-11-17", "2027-02-15", 0.05, "2027-03", [[20_000, "첫 모임 한 번", "2시간 · 글 한 편 읽기", "class"], [90_000, "6주 모임 한 기", "매주 한 편 · 서로 읽기", "class"], [120_000, "6주 모임 · 문집", "쓴 글을 작은 책으로", "class"]]],
  "butler-instead": [4_000_000, 1_560_000, 48, "2026-11-12", "2027-02-10", 0.05, "2027-04", [[25_000, "방문 돌봄 1회", "밥 · 물 · 화장실 · 놀이", "pass"], [90_000, "방문 돌봄 4회", "여행 한 번 넉넉히", "pass"], [200_000, "방문 돌봄 10회", "1년 안에 나눠 써요", "pass"]]],
  "scalp-pause": [15_000_000, 9_880_000, 117, "2026-11-19", "2027-02-17", 0.05, "2027-05", [[30_000, "두피 관리 1회", "30분 · 저녁 7시 이후", "pass"], [100_000, "두피 관리 4회", "한 달 묶음", "pass"], [270_000, "두피 관리 12회", "석 달 묶음", "pass"]]],
  "seat-left": [18_000_000, 9_830_000, 389, "2026-11-05", "2027-02-03", 0.05, "2027-04", [[10_000, "이름 올리기", "첫 화면 고마운 분들에", "credit"], [45_000, "가게 6개월 이용권", "얼리버드 · 미용실 사장님용", "membership"], [80_000, "가게 1년 이용권", "얼리버드 · 미용실 사장님용", "membership"]]],
  "yarn-skein": [4_000_000, 2_480_000, 91, "2026-11-14", "2027-02-12", 0.05, "2027-03", [[20_000, "컵받침 뜨개 키트", "실 · 바늘 · 영상 설명", "product"], [40_000, "목도리 뜨개 키트", "실 · 바늘 · 영상 설명", "product"], [58_000, "키트 두 가지", "컵받침 · 목도리", "product"]]],
  "paddy-stay": [30_000_000, 18_600_000, 132, "2026-11-02", "2027-01-31", 0.05, "2027-05", [[20_000, "이름 새긴 나무패", "마루에 걸어 둬요", "credit"], [150_000, "주중 하룻밤", "한 팀 · 넷까지", "pass"], [250_000, "주말 하룻밤", "한 팀 · 넷까지 · 아침 꾸러미", "pass"]]],
  "snack-nook": [10_000_000, 6_400_000, 152, "2026-11-29", "2027-01-28", 0.05, "2027-02", [[10_000, "아이스크림 10개", "교환권 · 석 달 안에 써요", "pass"], [30_000, "아이스크림 30개 · 과자", "교환권 · 석 달 안에 써요", "pass"], [60_000, "간식 꾸러미 4회", "한 달에 한 번 골라 가요", "membership"]]],
  "click-booth": [20_000_000, 7_320_000, 268, "2026-11-23", "2027-01-22", 0.05, "2027-03", [[8_000, "촬영 2회 이용권", "문 열면 쓸 수 있어요", "pass"], [20_000, "촬영 6회 이용권", "친구와 나눠 써도 돼요", "pass"], [50_000, "촬영 16회 · 소품 대여", "석 달 안에 써요", "pass"]]],
  "clinic-together": [4_000_000, 2_160_000, 54, "2026-11-26", "2027-01-25", 0.05, "2027-02", [[35_000, "병원 동행 1회", "세 시간까지 · 진료 정리", "pass"], [130_000, "병원 동행 4회", "석 달 안에 써요", "pass"], [240_000, "병원 동행 8회", "반년 안에 써요", "pass"]]],
  "hundred-muscle": [6_000_000, 3_420_000, 74, "2026-11-20", "2027-02-18", 0.05, "2027-04", [[20_000, "체험 수업 2회", "의자에 앉아서 하는 운동", "class"], [80_000, "한 달 수업", "주 2회 · 한 반 여섯 명", "class"], [220_000, "석 달 수업", "주 2회 · 한 반 여섯 명", "class"]]],
  "town-letter": [2_000_000, 1_140_000, 96, "2026-11-30", "2027-01-29", 0.05, "2027-02", [[6_000, "석 달 구독", "지금 받는 편지 그대로", "membership"], [20_000, "1년 구독", "동네 지도 엽서와 같이", "membership"], [50_000, "1년 구독 · 가게 소개", "내 가게를 한 번 소개해요", "membership"]]],
  "detail-studio": [5_000_000, 2_830_000, 40, "2026-11-25", "2027-01-24", 0.05, "2027-02", [[30_000, "상품 사진 다듬기 5장", "배경 정리 · 밝기", "pass"], [120_000, "상품 설명 글 3개", "상세 글만 · 수정 한 번", "product"], [220_000, "상세페이지 1개", "얼리버드 · 수정 두 번", "product"]]],
  "granny-jang": [10_000_000, 4_710_000, 162, "2026-11-18", "2027-02-16", 0.05, "2027-04", [[15_000, "고추장 작은 병", "300g · 국내 배송", "product"], [35_000, "고추장 · 된장 세트", "각 300g · 국내 배송", "product"], [80_000, "장 세트 해외 배송", "배송비 포함 · 한 곳", "product"]]],
};
function campaignOf(id: string): ShowcaseCampaign | undefined {
  const row = CAMPAIGNS[id];
  if (!row) return undefined;
  const [goal, raised, backers, startsAt, endsAt, feeRate, deliverBy, rewards] = row;
  return { goal, raised, backers, startsAt, endsAt, feeRate, deliverBy, rewards: rewards.map(([amount, title, note, type]) => ({ amount, title, note, type })) };
}
/*
 * 하는 사람 · 어떤 사업인지 — [그림 글자, 한 줄 이력, 지금까지 한 사업 수, 무엇을 파는지, 누가 사는지, 문 연 달(영업 중만)]. 모두 지어낸 예시다.
 */
const ABOUT: Record<string, [string, string, number, string, string, string | null]> = {
  "sodam-banchan": ["🍲", "급식실 조리사 8년", 1, "반찬 네 가지 주 1회 묶음", "동네 1인 가구", "2025-11"],
  "morning-green": ["🥗", "호텔 조리부 5년", 1, "새벽에 만든 샐러드", "근처 사무실 직장인", null],
  "alley-lunchbox": ["🍱", "단체 급식 영양사 6년", 2, "8천 원 포장 도시락", "아파트 단지 주민 · 근처 직장인", "2025-03"],
  "wheel-bunsik": ["🚚", "분식집 아르바이트 3년", 1, "떡볶이 · 어묵", "주말 장터 손님", null],
  "roasting-alley": ["☕", "카페 바리스타 7년", 2, "직접 볶은 원두 봉투", "동네 주민 · 작은 카페", "2025-06"],
  "camping-second": ["⛺", "캠핑 동호회 운영 4년", 1, "손질한 중고 캠핑용품", "캠핑을 막 시작한 사람", "2026-02"],
  "green-span": ["🪴", "꽃집 직원 3년", 1, "작은 화분 식물", "집에서 식물을 키우는 사람", null],
  "closet-crew": ["👗", "옷가게 판매 5년", 2, "빈티지 옷", "저녁 방송을 보는 20 · 30대", "2025-09"],
  "tangerine-letter": ["🍊", "귤 농사 돕기 10년", 1, "귤 5kg 상자 · 귤청", "산지에서 바로 받고 싶은 가정", "2025-11"],
  "block-playground": ["🧩", "초등 방과후 강사 6년", 1, "블록 코딩 수업", "초등학생 학부모", "2025-08"],
  "after-work-writing": ["✍️", "출판사 편집자 7년", 1, "6주 글쓰기 모임", "퇴근 뒤 글을 쓰고 싶은 직장인", null],
  "hand-classroom": ["📱", "복지관 봉사 2년", 1, "스마트폰 쓰는 법 수업", "동네 어르신", null],
  "ten-minute-english": ["🗣️", "영어 학원 강사 5년", 1, "아침 10분 일대일 회화", "출근 전 직장인", "2026-01"],
  "walk-buddy": ["🐕", "동물병원 보조 3년", 1, "40분 강아지 산책", "낮에 집을 비우는 보호자", "2025-12"],
  "tail-kitchen": ["🦴", "제과점 5년", 2, "재료 하나로 만든 강아지 간식", "간식 성분을 따지는 보호자", "2025-05"],
  "butler-instead": ["🐈", "고양이 임시 보호 4년", 1, "집으로 가는 고양이 돌봄", "여행 가는 고양이 보호자", null],
  "fur-studio": ["📷", "웨딩 사진 보조 3년", 1, "반려동물 가족사진", "반려동물과 사는 가족", null],
  "fingertip-garden": ["💅", "네일숍 직원 6년", 1, "예약제 네일 관리", "동네 직장인", "2025-07"],
  "scalp-pause": ["💆", "미용실 디자이너 9년", 2, "30분 두피 관리", "퇴근길 남성 직장인", null],
  "lip-diary": ["💄", "화장품 매장 판매 4년", 1, "식물성 립밤", "성분을 따지는 20대", null],
  "seat-left": ["💈", "예약 서비스 개발 5년", 2, "미용실 빈 시간 알림", "동네 미용실 · 근처 손님", null],
  "one-page-home": ["🖥️", "웹 디자이너 6년", 1, "한 장짜리 가게 홈페이지", "작은 가게 사장님", "2026-03"],
  "turns-on-again": ["💻", "컴퓨터 수리점 8년", 2, "고친 중고 노트북", "대학생 · 취업 준비생", "2025-04"],
  "shop-photo-shine": ["🖼️", "사진 보정 프리랜서 2년", 1, "메뉴 사진 보정", "동네 음식점", null],
  "slow-leather": ["👜", "가죽 공방 수강 3년", 1, "손바느질 가죽 지갑", "선물을 찾는 30대", "2026-01"],
  "clay-hands": ["🏺", "도예 전공 · 공방 강사 5년", 2, "도자기 원데이 클래스", "주말 나들이 커플 · 가족", "2025-02"],
  "yarn-skein": ["🧶", "뜨개 모임 운영 4년", 1, "처음 뜨는 사람용 키트", "뜨개를 시작하는 사람", null],
  "dawn-candle": ["🕯️", "향초 수업 수강 1년", 1, "여행지 향 캔들", "숙소 주인 · 여행객", null],
  "laundry-run": ["🧺", "세탁소 직원 5년", 1, "가져가서 빨아 오는 빨래", "원룸에 사는 직장인", "2025-06"],
  "tidy-day": ["🧹", "이삿짐 회사 4년", 1, "반나절 집 정리", "이사 앞둔 가정", "2025-10"],
  "paddy-stay": ["🏡", "게스트하우스 매니저 3년", 1, "하루 한 팀 시골 숙소", "조용히 쉬고 싶은 가족", null],
  "two-wheel-repair": ["🚲", "자전거 가게 직원 6년", 1, "집 앞 자전거 수리", "자전거로 출퇴근하는 사람", null],
  "snack-nook": ["🍦", "편의점 점장 5년", 1, "아이스크림 · 과자 할인 판매", "근처 아파트 가족", "2025-08"],
  "click-booth": ["🤳", "웨딩 촬영 보조 4년", 1, "셀프 사진 촬영", "근처 대학생 · 연인", null],
  "quiet-desk": ["📚", "학원 실장 6년", 2, "좌석 시간권 · 기간권", "시험 준비하는 학생", "2025-04"],
  "clinic-together": ["🧓", "요양보호사 7년", 1, "병원 동행 · 진료 정리", "멀리 사는 자녀", "2025-11"],
  "hundred-muscle": ["🏋️", "재활 트레이너 6년", 1, "소그룹 근력 운동", "근력이 약해진 어르신", null],
  "dawn-pilates": ["🧘", "필라테스 강사 8년", 1, "아침 소그룹 수업", "출근 전 직장인", "2025-05"],
  "town-letter": ["📮", "지역 신문 기자 6년", 1, "주간 동네 소식 메일", "동네 주민 · 동네 가게", "2026-03"],
  "one-minute-cook": ["🎬", "식당 주방 보조 3년", 1, "요리 영상 · 협찬 광고", "식재료 회사 · 광고주", "2025-10"],
  "bedtime-radio": ["🌙", "어린이집 교사 5년", 1, "동화 낭독 오디오 구독", "어린 자녀를 둔 부모", null],
  "detail-studio": ["🖌️", "쇼핑몰 디자이너 7년", 2, "상세페이지 제작", "작은 쇼핑몰 사장님", "2025-12"],
  "granny-jang": ["🫙", "식품 가공공장 6년", 1, "고추장 · 된장 작은 병", "해외에 사는 교민", null],
  "craft-abroad": ["🌏", "무역회사 사무 5년", 1, "공방 소품 해외 판매 대행", "공방 사장님 · 해외 손님", null],
};
/* 소식(진행 글) — 최신이 위. 없는 사업은 구역을 그리지 않는다. 지어낸 예시다 */
const UPDATES: Record<string, Array<[string, string]>> = {
  "alley-lunchbox": [["2026-12-01", "저녁 예약이 하루 서른 개를 넘었어요"], ["2026-11-18", "두 번째 조리대를 들였어요"], ["2026-11-10", "모집을 시작했어요"]],
  "sodam-banchan": [["2026-11-29", "배달 동네를 한 곳 더 늘렸어요"], ["2026-11-20", "모집을 시작했어요"]],
  "turns-on-again": [["2026-11-27", "대학 두 곳과 공동 구매를 했어요"], ["2026-11-08", "모집을 시작했어요"]],
  "tangerine-letter": [["2026-12-02", "올해 첫 수확 상자를 보냈어요"], ["2026-11-15", "모집을 시작했어요"]],
  "morning-green": [["2026-12-03", "주방 자리 두 곳을 보고 왔어요"], ["2026-11-21", "모집을 시작했어요"]],
  "yarn-skein": [["2026-11-30", "목도리 키트 시제품이 나왔어요"], ["2026-11-14", "모집을 시작했어요"]],
  "roasting-alley": [["2026-11-28", "납품 카페가 네 곳이 됐어요"], ["2026-11-25", "모집을 시작했어요"]],
  "laundry-run": [["2026-12-02", "건조기를 한 대 더 들였어요"], ["2026-11-14", "모집을 시작했어요"]],
  "snack-nook": [["2026-12-03", "잘 팔리는 것만 남기니 버리는 게 줄었어요"], ["2026-11-29", "모집을 시작했어요"]],
  "granny-jang": [["2026-12-01", "첫 해외 시험 배송이 도착했어요"], ["2026-11-18", "모집을 시작했어요"]],
};
/*
 * 시작 노트 — 오늘창업(운영자)이 쓴 따라 하기 메모. 모두 예시 값이다(만 원).
 *   [시작 비용 나눔(이름, 만 원), 한 달 손익(매출, 비용 나눔) | null(영업 전), 첫 걸음(찾아보기 일감 번호), 조심할 점]
 */
type NoteRow = [Array<[string, number]>, [number, Array<[string, number]>] | null, string[], string];
const NOTES: Record<string, NoteRow> = {
  "sodam-banchan": [[["공유주방 보증금 · 첫 달", 300], ["냉장 · 조리 기구", 350], ["포장 용기 · 보냉 가방", 120], ["첫 재료비", 80], ["등록 · 홍보", 50]], [750, [["재료비", 300], ["주방 월세", 80], ["포장 · 배달비", 120], ["공과금 · 기타", 50]]], ["idea-shape", "cost-sheet", "biz-registration", "menu-board"], "반찬을 팔려면 식품 영업신고가 먼저예요"],
  "morning-green": [[["주방 보증금 · 공사", 1500], ["냉장 · 조리 설비", 900], ["배달 차량 보증금", 400], ["포장 · 첫 재료", 300], ["홍보", 200]], null, ["market-check", "startup-budget", "break-even", "permit-check"], "새벽 배달은 사람 손이 많이 들어요 · 인건비부터 셈하세요"],
  "alley-lunchbox": [[["상가 보증금", 1500], ["주방 공사 · 설비", 1200], ["포장대 · 집기", 300], ["첫 재료 · 용기", 200], ["간판 · 홍보", 200]], [1300, [["재료비", 480], ["임대료", 180], ["아르바이트", 250], ["용기 · 공과금", 120]]], ["plan-write", "biz-registration", "cost-sheet", "notice-text"], "점심 두 시간에 몰려요 · 만들 양을 잘못 잡으면 버려요"],
  "wheel-bunsik": [[["중고 푸드트럭", 2200], ["트럭 개조 · 위생 설비", 800], ["조리 기구", 300], ["첫 재료 · 가스", 100], ["장터 자리값 첫 달", 100]], null, ["idea-shape", "market-check", "startup-budget", "permit-check"], "푸드트럭은 장사할 수 있는 자리가 정해져 있어요"],
  "roasting-alley": [[["가게 보증금", 500], ["중고 로스터기", 600], ["포장 · 저울", 120], ["생두 첫 구매", 150], ["간판 · 인테리어", 230]], [650, [["생두 · 포장재", 260], ["임대료", 70], ["가스 · 공과금", 40], ["기타", 30]]], ["plan-write", "supplier-mail", "price-setting", "channel-compare"], "볶은 지 오래된 원두는 못 팔아요 · 작게 볶아 시작하세요"],
  "camping-second": [[["첫 매입 장비", 200], ["세척 · 수리 도구", 60], ["촬영 조명 · 배경", 40], ["보관 선반", 30]], [400, [["장비 매입", 180], ["판매 수수료 · 택배", 60], ["세척 · 부품", 30]]], ["idea-shape", "price-setting", "channel-compare", "product-desc"], "고장 난 장비는 팔기 어려워요 · 매입할 때 꼭 켜 보세요"],
  "green-span": [[["첫 식물 · 화분", 180], ["포장재 · 완충재", 80], ["촬영 · 판매 페이지", 50], ["선반 · 식물 조명", 140]], null, ["idea-shape", "startup-budget", "channel-compare", "product-desc"], "살아 있는 식물이라 배송 중 상하면 다시 보내야 해요"],
  "closet-crew": [[["첫 매입 옷", 250], ["방송 조명 · 거치대", 80], ["행거 · 보관함", 50], ["수선 도구", 40]], [550, [["옷 매입", 220], ["판매 수수료 · 택배", 90], ["기타", 40]]], ["plan-write", "biz-registration", "event-notice", "channel-compare"], "방송으로 팔아도 통신판매업 신고가 필요해요"],
  "tangerine-letter": [[["상자 · 완충재", 120], ["귤청 병 · 라벨", 90], ["택배 계약 선금", 50], ["판매 페이지 · 사진", 40]], [550, [["택배비", 150], ["상자 · 포장", 60], ["수확 일손", 120]]], ["idea-shape", "shop-intro", "insta-text", "channel-compare"], "수확철에 매출이 몰려요 · 나머지 달 상품을 같이 정하세요"],
  "block-playground": [[["교실 보증금", 500], ["인테리어 · 책상", 300], ["노트북 · 태블릿", 300], ["교구 · 교재", 100]], [550, [["임대료", 90], ["교재 · 소모품", 30], ["보조 강사", 120], ["홍보 · 기타", 40]]], ["plan-write", "biz-registration", "price-setting", "notice-text"], "학원 · 교습소 신고 대상인지 먼저 확인하세요"],
  "after-work-writing": [[["첫 6주 공간 대여", 120], ["교재 · 인쇄", 40], ["모집 홍보", 60], ["모임 다과", 30], ["홈페이지", 50]], null, ["idea-shape", "price-setting", "blog-post", "homepage-make"], "첫 기수가 안 차도 공간비는 나가요 · 최소 인원을 정하세요"],
  "hand-classroom": [[["연습용 폰 · 태블릿", 160], ["교재 인쇄", 30], ["공간 대여 첫 달", 60], ["홍보 전단", 20]], null, ["idea-shape", "similar-cases", "price-setting", "flyer-text"], "어르신 수업은 천천히 가야 해요 · 한 반을 적게 받으세요"],
  "ten-minute-english": [[["카메라 · 마이크", 50], ["교재 만들기", 40], ["홈페이지 · 예약 도구", 60], ["홍보", 50]], [320, [["예약 · 결제 도구", 20], ["홍보", 30], ["교재", 10]]], ["idea-shape", "plan-write", "price-setting", "insta-text"], "빠진 수업을 언제 채우는지 미리 정해 두세요"],
  "walk-buddy": [[["배상 책임 보험", 60], ["산책 용품", 30], ["전동 자전거", 120], ["홈페이지 · 예약", 30]], [380, [["보험 · 소모품", 20], ["교통 · 유지", 20], ["홍보", 30]]], ["idea-shape", "price-setting", "notice-text", "faq-answer"], "남의 강아지가 다치면 책임이 커요 · 보험을 먼저 드세요"],
  "tail-kitchen": [[["작업장 보증금", 500], ["건조기 · 오븐", 400], ["포장기 · 저울", 150], ["첫 재료 · 포장재", 100], ["신고 · 성분 검사", 150]], [480, [["재료비", 170], ["작업장 월세", 60], ["포장 · 택배", 60], ["공과금", 30]]], ["plan-write", "biz-registration", "supplier-mail", "product-desc"], "반려동물 간식도 제조 신고 대상이에요 · 성분 표시를 지키세요"],
  "butler-instead": [[["배상 책임 보험", 80], ["이동용 스쿠터", 200], ["열쇠 보관함 · 카메라", 60], ["홈페이지 · 홍보", 70]], null, ["idea-shape", "notice-text", "faq-answer", "homepage-make"], "남의 집 열쇠를 맡아요 · 보관 방법과 책임을 글로 정하세요"],
  "fur-studio": [[["카메라 · 렌즈", 400], ["조명 · 배경지", 150], ["출장 장비 가방", 60], ["보정 도구 · 홈페이지", 90]], null, ["idea-shape", "similar-cases", "price-setting", "insta-text"], "동물은 오래 못 찍어요 · 한 팀 시간을 넉넉히 잡으세요"],
  "fingertip-garden": [[["가게 보증금", 500], ["인테리어 · 의자", 300], ["네일 기구 · 재료", 150], ["간판 · 홍보", 80]], [620, [["재료비", 80], ["임대료", 90], ["예약 도구 · 카드 수수료", 30], ["공과금", 30]]], ["plan-write", "biz-registration", "review-reply", "event-notice"], "예약 펑크가 매출을 깎아요 · 예약금 규칙을 정하세요"],
  "scalp-pause": [[["매장 보증금", 1500], ["인테리어 · 샴푸대", 1600], ["관리 기기", 700], ["첫 제품 · 수건", 200], ["홍보", 200]], null, ["market-check", "startup-budget", "break-even", "permit-check"], "미용업 신고와 면허가 필요해요 · 자격부터 확인하세요"],
  "lip-diary": [[["시제품 재료 · 용기", 60], ["제조 위탁 첫 발주", 250], ["포장 · 라벨 디자인", 70], ["판매 페이지", 30]], null, ["idea-shape", "permit-check", "similar-cases", "cost-sheet"], "화장품을 직접 만들어 팔려면 제조업 등록이 필요해요"],
  "seat-left": [[["앱 만들기 외주", 1200], ["서버 · 도구 1년", 150], ["가게 모집 홍보", 250], ["약관 법률 검토", 150], ["기타", 150]], null, ["idea-shape", "plan-write", "market-check", "funding-story"], "가게와 손님이 둘 다 있어야 돌아가요 · 한 동네부터 채우세요"],
  "one-page-home": [[["노트북 · 디자인 도구", 150], ["서버 · 도메인 1년", 30], ["포트폴리오 홍보", 40]], [280, [["도구 · 서버", 20], ["홍보", 30]]], ["plan-write", "quote-draft", "rival-price", "homepage-make"], "무료 수정 범위를 글로 정해 두지 않으면 일이 끝없어요"],
  "turns-on-again": [[["작업실 보증금", 500], ["첫 노트북 매입", 600], ["부품 · 공구", 250], ["진단 장비", 150], ["판매 페이지 · 홍보", 100]], [560, [["매입 · 부품", 260], ["작업실 월세", 60], ["택배 · 수수료", 50], ["무상 수리", 30]]], ["idea-shape", "price-setting", "supplier-mail", "product-desc"], "무상 수리 약속은 비용이에요 · 석 달 치를 따로 떼어 두세요"],
  "shop-photo-shine": [[["노트북 · 보정 도구", 180], ["조명 · 반사판", 40], ["포트폴리오 홈페이지", 30]], null, ["idea-shape", "price-setting", "rival-price", "homepage-make"], "남이 찍은 사진은 쓰는 범위를 꼭 물어보세요"],
  "slow-leather": [[["가죽 · 실 첫 구매", 120], ["공구 · 바느질 도구", 80], ["각인기", 60], ["촬영 · 판매 페이지", 40]], [350, [["가죽 · 부자재", 90], ["판매 수수료 · 택배", 40], ["기타", 20]]], ["plan-write", "biz-registration", "product-desc", "insta-text"], "손으로 만들어 주문이 밀려요 · 받는 날을 넉넉히 적으세요"],
  "clay-hands": [[["공방 보증금", 1000], ["가마 · 물레", 800], ["인테리어 · 작업대", 400], ["흙 · 유약 첫 구매", 100]], [580, [["흙 · 유약 · 전기", 120], ["월세", 120], ["택배", 40], ["보조 강사", 80]]], ["plan-write", "price-setting", "event-notice", "faq-answer"], "구운 그릇이 깨지면 다시 만들어야 해요 · 포장을 아끼지 마세요"],
  "yarn-skein": [[["실 · 바늘 첫 발주", 220], ["상자 · 인쇄", 80], ["영상 촬영 장비", 60], ["판매 페이지", 50]], null, ["idea-shape", "startup-budget", "cost-sheet", "product-desc"], "키트 하나에 빠진 게 있으면 다시 보내야 해요 · 넣는 표를 만드세요"],
  "dawn-candle": [[["왁스 · 향료 · 용기", 60], ["녹이는 기구", 40], ["라벨 · 상자 디자인", 50], ["숙소 영업 출장", 30]], null, ["idea-shape", "similar-cases", "cost-sheet", "product-desc"], "향초도 안전 기준 확인 대상이에요 · 팔기 전에 알아보세요"],
  "laundry-run": [[["작업장 보증금", 300], ["세탁기 · 건조기", 600], ["배송 차량 보증금", 200], ["세제 · 가방", 50]], [700, [["세제 · 전기 · 물", 120], ["작업장 월세", 70], ["차량 리스 · 기름", 90], ["아르바이트", 150]]], ["plan-write", "biz-registration", "price-setting", "notice-text"], "옷이 상하면 물어 줘야 해요 · 맡기 전 사진을 남기세요"],
  "tidy-day": [[["정리 도구 · 수납 샘플", 80], ["이동 · 장비", 60], ["배상 책임 보험", 60], ["홍보 · 홈페이지", 100]], [520, [["동료 인건비", 200], ["교통", 40], ["홍보", 40]]], ["quote-draft", "hiring-post", "review-reply", "price-setting"], "짐을 버릴지 말지는 꼭 손님에게 물어보세요"],
  "paddy-stay": [[["빈집 수리 · 지붕", 5500], ["화장실 · 주방 공사", 2500], ["가구 · 침구", 1200], ["정화조 · 안전 설비", 800], ["사진 · 예약 페이지", 100]], null, ["idea-shape", "plan-write", "permit-check", "startup-budget"], "농어촌 민박은 주인이 그 집에 살아야 하는 조건이 있어요"],
  "two-wheel-repair": [[["화물 자전거", 200], ["공구 세트 · 거치대", 80], ["타이어 · 부품", 60], ["홍보", 20]], null, ["idea-shape", "market-check", "price-setting", "flyer-text"], "비 오는 날은 일을 못 해요 · 쉬는 날을 셈에 넣으세요"],
  "snack-nook": [[["상가 보증금", 1000], ["냉동고 · 진열대", 900], ["키오스크 · CCTV", 500], ["첫 상품 매입", 700], ["간판 · 인테리어", 400]], [1000, [["상품 매입", 650], ["임대료", 120], ["전기 · 키오스크 수수료", 80]]], ["market-check", "startup-budget", "break-even", "stock-sheet"], "도난과 유통기한 관리가 일이에요 · 매일 들러야 해요"],
  "click-booth": [[["상가 보증금", 800], ["촬영 부스 3대", 1800], ["인테리어 · 소품", 500], ["결제기 · CCTV", 300]], null, ["market-check", "rival-price", "startup-budget", "funding-story"], "유행을 타는 업종이에요 · 상가 계약을 짧게 잡으세요"],
  "quiet-desk": [[["상가 보증금", 1500], ["인테리어 · 책상 · 의자", 2200], ["키오스크 · 출입 · CCTV", 600], ["냉난방 공사", 500]], [1100, [["임대료", 250], ["전기 · 냉난방", 150], ["키오스크 수수료 · 관리", 80], ["청소 아르바이트", 120]]], ["market-check", "rival-price", "break-even", "faq-answer"], "근처에 새로 생기면 손님이 바로 나뉘어요 · 상권을 보세요"],
  "clinic-together": [[["배상 책임 보험", 80], ["교육 · 자격 과정", 60], ["이동 교통비", 40], ["홈페이지 · 홍보", 70]], [420, [["동행인 인건비", 120], ["교통", 40], ["보험 · 홍보", 30]]], ["idea-shape", "price-setting", "notice-text", "faq-answer"], "의료 행위는 할 수 없어요 · 동행 범위를 글로 정하세요"],
  "hundred-muscle": [[["1층 상가 보증금", 500], ["바닥 · 거울 공사", 400], ["운동 기구", 250], ["보험 · 홍보", 100]], null, ["market-check", "startup-budget", "price-setting", "flyer-text"], "어르신 운동은 다칠 위험이 커요 · 보험과 건강 확인부터"],
  "dawn-pilates": [[["상가 보증금", 1000], ["필라테스 기구 6대", 1800], ["인테리어 · 샤워실", 900], ["홍보", 200]], [1150, [["임대료", 200], ["강사 인건비", 350], ["공과금 · 수건", 80], ["홍보 · 예약 도구", 70]]], ["plan-write", "rival-price", "price-setting", "work-schedule"], "기구 값이 커요 · 회원권 환불 규칙을 미리 정하세요"],
  "town-letter": [[["메일 발송 도구 1년", 40], ["노트북 · 카메라", 150], ["홍보", 50]], [230, [["발송 도구", 10], ["취재 교통 · 식비", 30], ["홍보", 20]]], ["idea-shape", "price-setting", "blog-post", "homepage-make"], "한 주라도 빠지면 구독이 빠져요 · 미리 써 두세요"],
  "one-minute-cook": [[["카메라 · 조명 · 마이크", 180], ["편집 도구 1년", 30], ["주방 소품", 50]], [280, [["재료비", 60], ["편집 외주", 50], ["도구", 10]]], ["idea-shape", "similar-cases", "insta-text", "quote-draft"], "협찬을 받으면 '광고'라고 꼭 밝혀야 해요"],
  "bedtime-radio": [[["녹음 장비 · 방음", 100], ["오디오 편집 도구", 30], ["표지 그림 외주", 50], ["앱 · 홈페이지", 70]], null, ["idea-shape", "similar-cases", "price-setting", "homepage-make"], "남이 쓴 동화는 허락 없이 읽어 올리면 안 돼요"],
  "detail-studio": [[["카메라 · 조명", 250], ["디자인 도구 1년", 40], ["촬영 배경 · 소품", 60], ["홍보", 50]], [550, [["촬영 보조", 100], ["도구", 10], ["홍보", 40]]], ["plan-write", "quote-draft", "rival-price", "product-desc"], "수정 횟수를 계약서에 적지 않으면 끝없이 고쳐요"],
  "granny-jang": [[["장 담그는 작업장 공사", 600], ["병 · 포장재 첫 발주", 200], ["식품 검사 · 수출 서류", 150], ["해외 판매 페이지 · 번역", 100]], null, ["export-check", "permit-check", "cost-sheet", "funding-story"], "나라마다 식품 수입 규정이 달라요 · 보낼 나라부터 정하세요"],
  "craft-abroad": [[["해외 장터 개설", 40], ["촬영 장비", 120], ["번역 · 상품 등록 외주", 80], ["국제 배송 샘플", 60]], null, ["idea-shape", "export-check", "channel-compare", "product-desc"], "해외 반품은 배송비가 커요 · 반품 규칙을 먼저 정하세요"],
};
const noteOf = (id: string): ShowcaseNote => {
  const [costs, month, steps, caution] = NOTES[id];
  return { costs: costs.map(([label, amount]) => ({ label, amount })), month: month ? { sales: month[0], costs: month[1].map(([label, amount]) => ({ label, amount })) } : null, steps, caution };
};
export const SHOWCASE_BUSINESSES: ReadonlyArray<ShowcaseBusiness> = BUSINESSES.map((business) => {
  const campaign = campaignOf(business.id);
  const [emoji, career, ventures, sells, buyers, since] = ABOUT[business.id];
  const more = { emoji, about: { sells, buyers, since }, ownerProfile: { career, ventures }, updates: (UPDATES[business.id] ?? []).map(([at, text]) => ({ at, text })), note: noteOf(business.id) };
  return campaign ? { ...business, ...more, campaign } : { ...business, ...more };
});

/** 지금 단계 한 줄 — 영업 중이면 '운영 n개월째'(문 연 달부터), 아니면 단계 이름 */
export function showcaseStageLine(business: Pick<ShowcaseBusiness, "stage" | "about">, now: Date): string {
  if (business.stage !== "open" || !business.about.since) return showcaseStageLabel(business.stage);
  const [year, month] = business.about.since.split("-").map(Number);
  const kst = new Date(now.getTime() + 9 * 3_600_000);
  const months = (kst.getUTCFullYear() - year) * 12 + (kst.getUTCMonth() + 1 - month);
  return `운영 ${Math.max(1, months)}개월째`;
}
/** 참여한 사람들 얼굴 원에 넣을 글자(지어낸 별명 첫 글자) — 사업마다 같은 다섯 */
const BACKER_INITIALS = ["단", "하", "솔", "봄", "결", "온", "별", "린", "율", "담", "새", "누"];
export function showcaseBackerFaces(business: Pick<ShowcaseBusiness, "id">, count = 5): string[] {
  const start = [...business.id].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return Array.from({ length: count }, (_, index) => BACKER_INITIALS[(start + index * 5) % BACKER_INITIALS.length]);
}

/** 모집이 열려 있나 — 시작일 0시부터 마감일 23:59(한국 시간)까지 */
export function showcaseCampaignOpen(campaign: Pick<ShowcaseCampaign, "startsAt" | "endsAt">, now: Date): boolean {
  const start = Date.parse(`${campaign.startsAt}T00:00:00+09:00`), end = Date.parse(`${campaign.endsAt}T23:59:59+09:00`);
  return now.getTime() >= start && now.getTime() <= end;
}
/** 마감까지 남은 날(오늘 마감이면 0) */
export function showcaseDaysLeft(campaign: Pick<ShowcaseCampaign, "endsAt">, now: Date): number {
  const end = Date.parse(`${campaign.endsAt}T23:59:59+09:00`);
  return Math.max(0, Math.floor((end - now.getTime()) / 86_400_000));
}

/* ── 목록 · 걸러 보기 · 정렬 — 화면과 저장소가 같은 함수를 쓴다 ── */
export type ShowcaseQuery = { category?: ShowcaseCategoryId | "all"; stage?: ShowcaseStage | "all"; cost?: ShowcaseCostBand | "all"; sort?: ShowcaseSort };

export function showcaseList(query: ShowcaseQuery = {}, cheersOf: (business: ShowcaseBusiness) => number = (business) => business.cheers): ShowcaseBusiness[] {
  const { category = "all", stage = "all", cost = "all", sort = "popular" } = query;
  const items = SHOWCASE_BUSINESSES.filter((business) => (category === "all" || business.category === category) && (stage === "all" || business.stage === stage) && (cost === "all" || business.costBand === cost));
  return [...items].sort(sort === "latest"
    ? (a, b) => b.postedAt.localeCompare(a.postedAt) || a.id.localeCompare(b.id)
    : (a, b) => cheersOf(b) - cheersOf(a) || a.id.localeCompare(b.id));
}

export const showcaseById = (id: string | null | undefined): ShowcaseBusiness | null => (id ? SHOWCASE_BUSINESSES.find((business) => business.id === id) ?? null : null);

const labelOf = <T extends string>(table: ReadonlyArray<{ id: T; label: string }>, id: T) => table.find((item) => item.id === id)?.label ?? "";
export const showcaseCategoryLabel = (id: ShowcaseCategoryId) => labelOf(SHOWCASE_CATEGORIES, id);
export const showcaseStageLabel = (id: ShowcaseStage) => labelOf(SHOWCASE_STAGES, id);
export const showcaseCostLabel = (id: ShowcaseCostBand) => labelOf(SHOWCASE_COST_BANDS, id);
export const showcaseCollabLabel = (id: ShowcaseCollabKind) => labelOf(SHOWCASE_COLLAB_KINDS, id);

/** 한 달 매출 범위 글 — 영업 중이 아니면 '아직 매출 없음' */
export function showcaseRevenueLabel(revenue: ShowcaseBusiness["revenue"]): string {
  if (!revenue) return "아직 매출 없음";
  const won = (value: number) => (value >= 10000 ? `${(value / 10000).toFixed(value % 10000 ? 1 : 0)}억` : `${value.toLocaleString("ko-KR")}만`);
  return `월 ${won(revenue.min)}~${won(revenue.max)} 원`;
}

/* ── 시작 노트 계산 · 비용대 범위 — 화면과 시험이 같은 함수를 쓴다 ── */
/** 비용대마다 시작 비용 범위(만 원, 끝 포함) */
export const SHOWCASE_COST_RANGE: Record<ShowcaseCostBand, { min: number; max: number }> = {
  under5m: { min: 1, max: 499 }, "5to20m": { min: 500, max: 1999 }, "20to50m": { min: 2000, max: 4999 }, over50m: { min: 5000, max: 300_000 },
};
export const showcaseStartTotal = (note: Pick<ShowcaseNote, "costs">) => note.costs.reduce((sum, item) => sum + item.amount, 0);
/** 한 달 남는 돈(만 원) — 손익 예시가 없으면 null */
export const showcaseMonthProfit = (note: Pick<ShowcaseNote, "month">) => (note.month ? note.month.sales - note.month.costs.reduce((sum, item) => sum + item.amount, 0) : null);
/** 만 원 → 글(1억 이상은 억) */
export const showcaseManLabel = (value: number) => (value >= 10000 ? `${(value / 10000).toFixed(value % 10000 ? 1 : 0)}억 원` : `${value.toLocaleString("ko-KR")}만 원`);
/** 시작 노트 글 — 화면이 이 표의 말만 쓴다 */
export const SHOWCASE_NOTE_TEXT = {
  title: "시작 노트", by: "실제 비용은 동네 · 규모에 따라 달라요",
  costs: "시작 비용 나눔", total: "합계", month: "한 달 손익 예시", sales: "매출", profit: "남는 돈(사장님 몫 · 세금 전)",
  steps: "이렇게 시작해요", caution: "조심할 점", start: "이 사업처럼 시작하기",
} as const;

/* ── 쓰임 — 예시 사업 · 펀딩 · 내 참여 · 저장 ── */
export type ShowcasePurpose = "idea" | "fund" | "mine";
/** 셋째 칸 '내 참여 · 저장' — 이 기기에서 예시로 참여한 사업(금액 · 보상 · 상태 · 합계)과 저장한 사업. 주소 #showcase/mine 으로도 바로 열린다 */
export const SHOWCASE_PURPOSES: ReadonlyArray<{ id: ShowcasePurpose; label: string; /** 무엇이 있는지 한 줄 — 칸을 고르는 창에서 */ line: string }> = [
  { id: "idea", label: "예시 사업", line: "가져와서 내 사업으로 고쳐 써요" }, { id: "fund", label: "펀딩", line: "지금 모으고 있는 예시 사업이에요" }, { id: "mine", label: "내 참여 · 저장", line: "참여하거나 저장한 사업이에요" },
];
/** '내 참여 · 저장' 칸의 글 — 화면은 이 표의 말만 쓴다 */
export const SHOWCASE_MINE_TEXT = {
  pledges: "예시 참여", saved: "저장한 사업", local: "이 기기에만 남아요 · 실제 결제는 되지 않았어요",
  noPledges: "아직 예시로 참여한 사업이 없어요", toFund: "펀딩 보기",
  noSaved: "저장한 사업이 없어요 · 상세에서 '관심 저장'을 누르면 여기 모여요", toIdea: "예시 사업 보기",
  failed: "불러오지 못했어요", retry: "다시 불러오기",
  sum: (count: number, total: string) => `모두 ${count.toLocaleString("ko-KR")}건 · 합계 ${total}`,
  split: (open: number, closed: number) => `모집 중 ${open}건 · 끝남 ${closed}건`,
  mine: (amount: string) => `내 예시 참여 ${amount}`,
  row: "예시 참여",
  at: (day: string) => `${day}에 넣음`,
} as const;
/** 목표를 다 모은 모집의 글 — 카드 · 상세 숫자 · 보상 층 */
export const SHOWCASE_FULL_TEXT = { state: "목표를 다 모았어요", days: "다 모았어요", min: "없음", note: "목표를 다 모아 더 참여할 수 없어요" } as const;
/** 없는 사업 번호 화면의 글 */
export const SHOWCASE_MISSING_TEXT = { title: "찾는 사업이 없어요", body: "주소가 바뀌었거나 내려간 예시 사업이에요. 사업 구경에서 다시 골라 주세요.", back: "사업 구경으로 돌아가기" } as const;
/** 목표 금액을 다 모은 모집 — 기간 안이어도 더 고를 보상이 없다(상세는 참여 단추 대신 [이 사업처럼 시작하기]) */
export const showcaseCampaignFull = (campaign: Pick<ShowcaseCampaign, "raised" | "goal">) => campaign.raised >= campaign.goal;
export function showcaseCampaignState(campaign: Pick<ShowcaseCampaign, "startsAt" | "endsAt" | "raised" | "goal">, now: Date): { open: boolean; label: string } {
  if (showcaseCampaignOpen(campaign, now)) return showcaseCampaignFull(campaign) ? { open: false, label: SHOWCASE_FULL_TEXT.state } : { open: true, label: `모집 중 · ${showcaseDaysLeftLabel(showcaseDaysLeft(campaign, now))}` };
  return { open: false, label: now.getTime() < Date.parse(`${campaign.startsAt}T00:00:00+09:00`) ? "모집 전" : "모집 끝남" };
}
/** 상세의 처음 고른 금액 — 1만 원이 고를 수 있으면 1만 원, 아니면 가장 작은 금액(남은 모집 금액 안). 고를 금액이 없으면 0 */
export function showcaseDefaultAmount(campaign: ShowcaseCampaign): number {
  const amounts = showcaseAmounts(campaign);
  return amounts.includes(10_000) ? 10_000 : amounts[0] ?? 0;
}
/*
 * 참여 한 건 검사 · 마감 정산 — 지운 모의 투자 계산(crowdfund.ts)의 규칙 중 보상형에도 맞는 것만 옮겼다: 열린 기간 · 보상 금액 · 남은 금액 · 가득 참 / 목표 미달이면 모두 취소 · 수수료는 사업자 쪽(원 단위 버림).
 * 화면 · 저장소 · 시험이 같이 쓴다(시험: scripts/explore-reward-only.test.ts)
 */
export type ShowcasePledgeCheck = { ok: true } | { ok: false; code: "closed" | "full" | "reward" | "remaining"; message: string };
export function showcaseCheckPledge(campaign: ShowcaseCampaign, amount: number, now: Date): ShowcasePledgeCheck {
  if (!showcaseCampaignOpen(campaign, now)) return { ok: false, code: "closed", message: "모집 기간이 아니에요." };
  if (showcaseCampaignFull(campaign)) return { ok: false, code: "full", message: "목표를 다 모아 더 참여할 수 없어요." };
  if (!showcaseRewardFor(campaign, amount)) return { ok: false, code: "reward", message: "보상을 골라 주세요." };
  if (amount > campaign.goal - campaign.raised) return { ok: false, code: "remaining", message: "남은 모집 금액보다 많아요." };
  return { ok: true };
}
export type ShowcaseSettlement =
  | { status: "failed"; raised: number; refunds: number[]; fee: 0; ownerReceives: 0 }
  | { status: "success"; raised: number; refunds: number[]; fee: number; ownerReceives: number };
export const showcaseCampaignSucceeds = (goal: number, raised: number) => raised >= goal;
export function showcaseSettle(input: { goal: number; pledges: readonly number[]; feeRate: number }): ShowcaseSettlement {
  const raised = input.pledges.reduce((sum, amount) => sum + amount, 0);
  if (!showcaseCampaignSucceeds(input.goal, raised)) return { status: "failed", raised, refunds: [...input.pledges], fee: 0, ownerReceives: 0 };
  const fee = Math.floor(raised * input.feeRate + 1e-9);
  return { status: "success", raised, refunds: input.pledges.map(() => 0), fee, ownerReceives: raised - fee };
}
export type ShowcaseFundSort = "closing" | "raised";
export const SHOWCASE_FUND_SORTS: ReadonlyArray<{ id: ShowcaseFundSort; label: string }> = [{ id: "closing", label: "마감 임박순" }, { id: "raised", label: "많이 모인 순" }];
export const SHOWCASE_FUND_NOTE = "모두 예시 모집이에요 · 실제 결제는 되지 않아요";
export const SHOWCASE_SECTION_TEXT = { purpose: "사업 구경", categories: "업종", stage: "단계", cost: "시작 비용", sort: "순서", empty: "맞는 사업이 없어요", noFund: "지금 모집 중인 사업이 없어요", reset: "조건 지우기", more: "더 보기", saved: "저장함", all: "전체", latest: "최신순", start: "시작" } as const;
/** 모은 비율(%) — 내림 */
export const showcaseRaisedPct = (campaign: Pick<ShowcaseCampaign, "raised" | "goal">) => Math.floor((campaign.raised / campaign.goal) * 100);
/** 모집 카드 둘째 줄 — 목표 금액 · 참여한 사람 수 */
export const showcaseFundLine = (campaign: Pick<ShowcaseCampaign, "goal" | "backers">) => `목표 ${showcaseManLabel(Math.round(campaign.goal / 10_000))} · ${campaign.backers.toLocaleString("ko-KR")}명 참여`;
/** 남은 날 글 */
export const showcaseDaysLeftLabel = (days: number) => (days <= 0 ? "오늘 마감" : `${days}일 남음`);
/** 펀딩 목록 — 지금 열린 모집만. 마감 임박순(남은 날 적은 순) · 많이 모인 순(비율 높은 순) */
export function showcaseFundList(options: { sort?: ShowcaseFundSort } = {}, now: Date = new Date()): ShowcaseBusiness[] {
  const { sort = "closing" } = options;
  const items = SHOWCASE_BUSINESSES.filter((business) => business.campaign && showcaseCampaignOpen(business.campaign, now));
  // 목표를 다 모은 모집은 더 넣을 수 없어 맨 뒤로(정렬과 상관없이)
  const full = (business: ShowcaseBusiness) => Number(showcaseCampaignFull(business.campaign!));
  return [...items].sort((a, b) => full(a) - full(b) || (sort === "closing"
    ? showcaseDaysLeft(a.campaign!, now) - showcaseDaysLeft(b.campaign!, now) || showcaseRaisedPct(b.campaign!) - showcaseRaisedPct(a.campaign!) || a.id.localeCompare(b.id)
    : showcaseRaisedPct(b.campaign!) - showcaseRaisedPct(a.campaign!) || showcaseDaysLeft(a.campaign!, now) - showcaseDaysLeft(b.campaign!, now) || a.id.localeCompare(b.id)));
}

/** 대표 사진 — 나노바나나 3 으로 그린 것(public/showcase · 사업마다 한 장. 규칙 시험: scripts/rule-editorial-look.test.ts) */
export const showcasePhoto = (id: string) => `/showcase/${encodeURIComponent(id)}.webp`;
/** 상세 주소 — 둘러보기 아래 */
export const showcaseDetailHref = (id: string) => `/plan/explore/showcase/${encodeURIComponent(id)}`;

/*
 * [이 사업처럼 시작하기] — 자율 채팅으로 사업 번호(showcase=<id>)만 넘긴다. 문장은 이 표에서 찾는다(둘러보기 일감과 같은 이유:
 * 주소에 아무 글이나 실을 수 있으면 남이 만든 링크로 손님 계정이 말을 보내게 된다). 채팅 쪽에서 showcaseSentence 로 문장을 찾아 쓴다.
 */
export function showcaseStartHref(id: string): string | null {
  return showcaseById(id) ? `/plan/talk?showcase=${encodeURIComponent(id)}` : null;
}
/*
 * 대화에 넣을 초안 — 어느 사업을 보고 왔는지가 문장에 들어간다(주소에는 번호만). 대화 쪽(lib/talk/explore-start.ts)이 ?showcase= 값을 이 함수에 그대로 넘긴다.
 *   <사업 번호>              [이 사업처럼 시작하기] — 사업 이름 · 업종 · 지역 · 한 줄 소개 · 시작 비용(예시)
 *   <사업 번호>~<일감 번호>  시작 노트의 '이렇게 시작해요' 줄 — 위 사업 맥락 + 그 일감의 문장(찾아보기 '지금 되는 일'만)
 * 표에 없는 번호 · 준비 중인 일감 · 그 밖의 글은 null(주소에 실린 글을 초안으로 쓰지 않는다)
 */
export const SHOWCASE_STEP_SEPARATOR = "~";
const showcaseContext = (business: ShowcaseBusiness) => `사업 구경에서 본 '${business.name}'(${showcaseCategoryLabel(business.category)} · ${business.region} · ${business.line}) 같은 사업을 해 보고 싶어요`;
export function showcaseSentence(id: string | null | undefined): string | null {
  if (!id) return null;
  const [businessId, taskId, ...rest] = id.split(SHOWCASE_STEP_SEPARATOR);
  const business = showcaseById(businessId);
  if (!business || rest.length) return null;
  const cost = `시작 비용은 예시로 ${showcaseManLabel(showcaseStartTotal(business.note))}쯤이래요`;
  if (taskId === undefined) return `${showcaseContext(business)}. ${cost}. 저한테 맞게 같이 정리해 줘`;
  if (!business.note.steps.includes(taskId)) return null;
  const task = showcaseStepTask(taskId);
  return task ? `${showcaseContext(business)}. ${task.say}` : null;
}
/** 시작 노트 단계 줄의 주소 — 대화 초안에 그 사업 맥락이 이어진다(번호만 싣는다). 지금 되는 일이 아니면 null */
export function showcaseStepHref(businessId: string, taskId: string): string | null {
  const business = showcaseById(businessId);
  if (!business || !business.note.steps.includes(taskId) || !showcaseStepTask(taskId)) return null;
  return `/plan/talk?showcase=${encodeURIComponent(`${businessId}${SHOWCASE_STEP_SEPARATOR}${taskId}`)}`;
}

/** 펀딩 화면 글 표 모음 — 금지 낱말 시험(scripts/explore-reward-only.test.ts)이 표 안의 모든 글을 본다 */
export const SHOWCASE_SCREEN_TEXT_TABLES = {
  SHOWCASE_REWARD_TEXT, SHOWCASE_CONFIRM_TEXT, SHOWCASE_MINE_TEXT, SHOWCASE_FULL_TEXT, SHOWCASE_SECTION_TEXT,
  notices: { example: SHOWCASE_EXAMPLE_NOTICE, fund: SHOWCASE_FUND_NOTE, fail: SHOWCASE_FAIL_LINE, label: SHOWCASE_EXAMPLE_LABEL, risks: SHOWCASE_RISKS },
} as const;
