import { EXPLORE_TOOLS, type ExploreTool } from "./tasks";

/*
 * 참고 앱 둘러보기 판 — 칩 9종과 일감 22종을 앱 코드 이름 그대로(23 문서 C-11 '둘러보기 칩' · '일감 22개', 명세 05 의 5장):
 *   칩    explore-chip-{recommended · work · money · home · health · people · shopping · travel · fun}
 *   일감  explore-icon-{work-form · work-inbox_replies · …} 22종 — 칩은 이름 앞부분(work- → 일)으로 묶는다(headset-agent → 일, flight-ticket → 여행, salon-call → 놀이: 대입)
 *   첫 화면 제안 4종  welcome-suggestion-{connect · deals · email · food}
 * 일감 문구 · 순서는 암호화 묶음이라 대입: 제목은 아이콘 이름의 뜻(명세 05 의 5장 추정 그대로), 설명 · 보낼 문장은 우리 말로 새로 쓴다(문구 원문은 가져오지 않는다).
 * 그림은 참고 앱 것을 쓰지 않고 이모지(우리 것). 줄 모양 · 칩 치수는 지금 둘러보기 실측(10 문서 2-4)과 같은 부품.
 * '지금 되는 일' 기준은 우리 일감 표와 같다 — 필요한 도구가 모두 열려 있어야 [시작](EXPLORE_TOOLS). 전화가 들어가는 일은 전화 도구가 열릴 때(#598 · 업체 고르기 = 사장님 차례) 함께 열린다.
 * [시작] 주소는 /plan/talk?task=ref:<이름> — 문장은 이 표에서 찾는다(주소에 글을 싣지 않는다).
 */
export const REFERENCE_CHIPS = [
  { id: "recommended", label: "추천", emoji: "👍" }, { id: "work", label: "일", emoji: "💼" }, { id: "money", label: "돈", emoji: "💰" },
  { id: "home", label: "집", emoji: "🏠" }, { id: "health", label: "건강", emoji: "🩺" }, { id: "people", label: "사람", emoji: "🤝" },
  { id: "shopping", label: "쇼핑", emoji: "🛍️" }, { id: "travel", label: "여행", emoji: "✈️" }, { id: "fun", label: "놀이", emoji: "🎉" },
] as const;
export type ReferenceChip = (typeof REFERENCE_CHIPS)[number]["id"];
export type ReferenceTask = { id: string; chip: Exclude<ReferenceChip, "recommended">; emoji: string; title: string; line: string; say: string; tools: readonly ExploreTool[] };

const doc = ["doc"] as const, web = ["browser"] as const, call = ["phone"] as const, attach = ["attachment"] as const;
export const REFERENCE_TASKS: ReadonlyArray<ReferenceTask> = [
  { id: "work-form", chip: "work", emoji: "📝", title: "서류 · 양식 채우기", line: "신청서 칸을 순서대로 채우고, 제출은 여쭤본 뒤에.", say: "신청서 양식 채우는 것 도와줘", tools: web },
  { id: "work-inbox_replies", chip: "work", emoji: "✉️", title: "메일 답장 정리", line: "답할 메일을 추리고 답장 초안을 써요.", say: "받은 메일 중에 답할 것 정리하고 답장 초안 써 줘", tools: doc },
  { id: "work-renewal", chip: "work", emoji: "🔁", title: "갱신 · 기한 챙기기", line: "계약 · 신고 · 면허 기한을 모아 미리 알려요.", say: "챙겨야 할 갱신 기한 정리해서 알려 줘", tools: doc },
  { id: "headset-agent", chip: "work", emoji: "🎧", title: "고객센터 대신 연결", line: "고객센터에 대신 전화해 물어보고 정리해요.", say: "고객센터에 대신 전화해서 물어봐 줘", tools: call },
  { id: "money-refund_chase", chip: "money", emoji: "💸", title: "환불 받아 내기", line: "환불 요청 글을 쓰고 진행을 챙겨요.", say: "환불 요청하는 것 도와줘", tools: doc },
  { id: "money-subscriptions", chip: "money", emoji: "🧾", title: "구독 정리 · 해지", line: "새는 구독을 찾아 해지 방법을 정리해요. 해지는 직접.", say: "내 구독 서비스 정리하고 해지 방법 알려 줘", tools: doc },
  { id: "home-call_for_me", chip: "home", emoji: "📞", title: "나 대신 전화", line: "물어볼 것을 정하면 대신 전화해 결과를 알려요.", say: "나 대신 전화해 줘", tools: call },
  { id: "home-morning_call", chip: "home", emoji: "⏰", title: "모닝콜", line: "정한 시각에 전화로 깨워요.", say: "내일 아침에 모닝콜 해 줘", tools: call },
  { id: "home-service", chip: "home", emoji: "🔧", title: "수리 · 청소 업체 부르기", line: "가까운 업체를 찾아 견적을 비교해요.", say: "수리 업체 찾아서 견적 비교해 줘", tools: web },
  { id: "home-car", chip: "home", emoji: "🚗", title: "차 관련 일", line: "정비 · 보험 · 검사 일정을 챙겨요.", say: "자동차 검사 · 정비 일정 챙겨 줘", tools: doc },
  { id: "health-appointment", chip: "health", emoji: "🏥", title: "병원 예약", line: "병원에 전화해 되는 시간을 잡아요.", say: "병원 예약 전화해 줘", tools: call },
  { id: "health-fitness_trial", chip: "health", emoji: "🏋️", title: "운동 체험 신청", line: "근처 운동 시설 체험을 찾아 비교해요.", say: "근처 헬스장 체험 찾아 줘", tools: web },
  { id: "health-refill", chip: "health", emoji: "💊", title: "약 다시 받기", line: "처방 날짜를 챙기고 약국에 물어봐요.", say: "약 다시 받을 날짜 챙겨 줘", tools: doc },
  { id: "people-meetup", chip: "people", emoji: "📅", title: "약속 잡기", line: "되는 시간을 모아 약속 문자를 써요.", say: "약속 잡는 문자 써 줘", tools: doc },
  { id: "people-pet", chip: "people", emoji: "🐶", title: "반려동물", line: "병원 · 미용 · 맡길 곳을 찾아요.", say: "반려동물 병원 찾아 줘", tools: web },
  { id: "shopping-return", chip: "shopping", emoji: "📦", title: "반품", line: "반품 방법을 찾고 요청 글을 써요.", say: "반품하는 것 도와줘", tools: web },
  { id: "shopping-sell", chip: "shopping", emoji: "🏷️", title: "중고 팔기", line: "사진을 보고 판매 글과 값을 정해요. 올리기는 직접.", say: "중고로 팔 물건 판매 글 써 줘", tools: attach },
  { id: "travel-flight_watch", chip: "travel", emoji: "📉", title: "항공권 가격 지켜보기", line: "원하는 노선의 값을 지켜보고 떨어지면 알려요.", say: "항공권 가격 지켜보고 싸지면 알려 줘", tools: web },
  { id: "flight-ticket", chip: "travel", emoji: "🎫", title: "항공권", line: "날짜 · 값을 비교해 골라 둬요. 결제는 직접.", say: "항공권 찾아서 비교해 줘", tools: web },
  { id: "fun-table", chip: "fun", emoji: "🍽️", title: "식당 예약", line: "식당에 전화해 자리를 잡아요.", say: "식당 예약 전화해 줘", tools: call },
  { id: "fun-weekend", chip: "fun", emoji: "🗺️", title: "주말 계획", line: "날씨 · 동선을 보고 주말 일정을 짜요.", say: "이번 주말 계획 짜 줘", tools: doc },
  { id: "salon-call", chip: "fun", emoji: "💇", title: "미용실 전화 예약", line: "미용실에 전화해 되는 시간을 잡아요.", say: "미용실 예약 전화해 줘", tools: call },
];
export const WELCOME_SUGGESTIONS = [
  { id: "connect", emoji: "🔌", label: "앱 연결하기", say: "쓰는 앱이랑 연결해 줘" },
  { id: "deals", emoji: "🏷️", label: "할인 찾기", say: "지금 쓸 수 있는 할인 찾아 줘" },
  { id: "email", emoji: "✉️", label: "메일 정리", say: "받은 메일 정리해 줘" },
  { id: "food", emoji: "🍜", label: "음식 주문", say: "점심 메뉴 골라 줘" },
] as const;

const REF = "ref:";
export const referenceReady = (task: Pick<ReferenceTask, "tools">) => task.tools.every((tool) => EXPLORE_TOOLS[tool].open);
/** 추천 칩 = 지금 되는 일(참고 앱의 추천 구성은 서버 값 — 대입) */
export const referenceTasksIn = (chip: ReferenceChip) => chip === "recommended" ? REFERENCE_TASKS.filter(referenceReady) : [...REFERENCE_TASKS.filter((task) => task.chip === chip)].sort((a, b) => Number(referenceReady(b)) - Number(referenceReady(a)));
export const referenceStartHref = (task: ReferenceTask) => (referenceReady(task) ? `/plan/talk?task=${encodeURIComponent(REF + task.id)}` : null);
export const welcomeStartHref = (id: string) => `/plan/talk?task=${encodeURIComponent(`${REF}welcome-${id}`)}`;
/** 주소의 ref: 번호 → 보낼 문장 · 그 일의 이름(내 말풍선 위 작은 두 줄의 둘째 줄 — lib/talk/from.ts). 없거나 아직 안 되는 일은 null */
export function referenceStart(taskId: string): { say: string; title: string } | null {
  if (!taskId.startsWith(REF)) return null;
  const id = taskId.slice(REF.length);
  if (id.startsWith("welcome-")) { const item = WELCOME_SUGGESTIONS.find((each) => `welcome-${each.id}` === id); return item ? { say: item.say, title: item.label } : null; }
  const task = REFERENCE_TASKS.find((item) => item.id === id);
  return task && referenceReady(task) ? { say: task.say, title: task.title } : null;
}
