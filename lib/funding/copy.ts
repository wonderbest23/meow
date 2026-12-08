import type { ChargeMode } from "./config";

/*
 * 펀딩 화면 글 한 곳 — 쉬운 한국어, 짧게. 화면 파일(app/plan/funding/**)에는 한국어를 직접 적지 않고 여기서 읽는다
 * (찾아보기 lib/explore · 직원 연결 lib/people 과 같은 자리). 약관 본문은 여기 없다(변호사 확인 뒤 docs/펀딩-약관-초안-2026-12-08.md 에서 옮긴다).
 */
export const FUNDING_COPY = {
  campaignTitle: "모집",
  mineTitle: "내 참여",
  manageTitle: "내 모집",
  newTitle: "모집 만들기",
  editTitle: "모집 고치기",
  meta: { campaign: "모집 | 오늘창업", mine: "내 참여 | 오늘창업", manage: "내 모집 | 오늘창업", new: "모집 만들기 | 오늘창업" },
  broker: (seller: string) => `오늘창업은 중개만 해요. 판매자는 ${seller}이고, 물건 · 배송 · 환불 책임은 판매자에게 있어요.`,
  noCharge: (mode: ChargeMode) => (mode === "reserve" ? "목표 금액에 못 미치면 결제되지 않아요." : "목표 금액에 못 미치면 결제가 모두 취소돼요."),
  whenCharged: (mode: ChargeMode, deadline: string) => (mode === "reserve" ? `지금은 카드만 등록해요. ${deadline} 마감 때 목표를 넘기면 그때 결제돼요.` : "지금 결제돼요. 목표에 못 미치면 마감 뒤 모두 취소돼요."),
  rules: ["마감 전에는 언제든 취소할 수 있어요.", "받은 날부터 7일 안에 청약을 철회할 수 있어요(아래 예외 빼고).", "약속한 달에 못 보내면 판매자가 새 날짜를 알리고, 환불을 고를 수 있어요."],
  agree: { broker: "오늘창업은 중개자이고 판매자가 따로 있다는 것을 알아요", charge: "결제되는 때를 확인했어요", cancel: "취소 · 환불 규칙을 확인했어요" },
  pledge: "참여하기",
  register: (mode: ChargeMode) => (mode === "reserve" ? "카드 등록하기" : "결제하기"),

  campaign: {
    back: "둘러보기로 돌아가기",
    goal: (goal: string, percent: number) => `목표 ${goal} · ${percent}%`,
    backers: (count: number) => `참여 ${count}명`,
    closed: "마감",
    deadline: (day: string) => `${day} 마감`,
    about: "무엇을 만드나요",
    rewards: "보상",
    left: (count: number) => `남은 수량 ${count}개`,
    delay: (text: string) => `못 지키면: ${text}`,
    seller: "판매자 정보",
    withdrawal: (text: string) => `청약철회 예외: ${text}`,
    mine: "내 모집이에요",
    unavailable: "참여할 수 없어요",
    sheetTitle: "참여 확인",
    minus: "하나 빼기",
    plus: "하나 더하기",
    quantity: (count: number, amount: string) => `${count}개 · ${amount}`,
    opening: "여는 중…",
    failed: "참여하지 못했어요. 잠시 뒤 다시 눌러 주세요.",
    cardStopped: "카드 등록을 마치지 못했어요.",
    windowFailed: "나이스페이 창을 열지 못했어요. 잠시 뒤 다시 눌러 주세요.",
  },

  mine: {
    result: { ok: "카드를 등록했어요. 마감 때 목표를 넘기면 결제돼요.", fail: "카드를 등록하지 못했어요. 결제되지 않았어요." },
    cancelFailed: "취소하지 못했어요.",
    canceled: "취소했어요. 결제되지 않아요.",
    cancel: "취소",
    cancelConfirm: "취소하기",
    keep: "그대로 두기",
    empty: "아직 참여한 모집이 없어요",
  },

  manage: {
    untitled: "제목 없음",
    progress: (total: string, goal: string, count: number) => `${total} / ${goal} · 참여 ${count}건`,
    chargeFailed: (count: number) => ` · 결제 실패 ${count}건`,
    fixCount: (count: number) => `고칠 곳 ${count}개`,
    reviewNote: (note: string) => `오늘창업: ${note}`,
    reviewing: "오늘창업이 확인하고 있어요",
    empty: "아직 만든 모집이 없어요",
    create: "새 모집 만들기",
  },

  form: {
    back: "내 모집으로 돌아가기",
    intro: "물건 · 서비스를 보내는 모집만 열 수 있어요. 수익 · 원금 · 이자 · 지분을 약속하는 모집은 열 수 없어요.",
    what: "무엇을 파나요",
    title: "제목",
    summary: "설명",
    goal: "목표 금액(원)",
    deadline: "마감일",
    rewards: "보상",
    rewardName: "이름",
    price: "값(원)",
    quantity: "수량",
    shipMonth: "보내는 달",
    delayPromise: "그 달에 못 보내면",
    delayExample: "예: 새 날짜를 알리고 원하면 전액 환불",
    removeReward: "이 보상 빼기",
    addReward: "보상 더하기",
    seller: "판매자 정보",
    sellerNote: "참여자에게 그대로 보여요. 사업자등록이 있어야 열 수 있어요.",
    withdrawal: "청약철회 예외(있으면)",
    withdrawalExample: "예: 이름을 새겨 만드는 주문 제작품",
    review: (problems: number) => (problems ? `확인 요청(고칠 곳 ${problems}개)` : "오늘창업에 확인 요청"),
    saveDraft: "초안 저장",
    saved: "초안으로 저장했어요.",
    saveFailed: "저장하지 못했어요.",
    saveRetry: "저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.",
    reviewFailed: "확인을 요청하지 못했어요.",
    fixRed: (message: string) => `${message} — 빨간 줄을 고쳐 주세요.`,
    /** 금지 문구 문제는 칸을 떠나기 전에도 바로 보인다 — campaignProblems 의 금지 문구 메시지 끝말 */
    forbiddenMark: "쓸 수 없어요",
  },
} as const;

export const shipLabel = (month: string) => (/^\d{4}-\d{2}$/.test(month) ? `${month.slice(0, 4)}년 ${Number(month.slice(5))}월에 보내요` : "");
export const bizNoLabel = (digits: string) => (/^\d{10}$/.test(digits) ? `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}` : digits);
export const daysLabel = (days: number) => (days > 0 ? `${days}일 남음` : days === 0 ? "오늘 마감" : "마감");
/** 나이스페이 cardName 은 '신한' 처럼 오거나 '신한카드' 처럼 온다 — 어느 쪽이든 '…카드' 한 번 */
export const cardLabel = (name: string) => (name.endsWith("카드") ? name : `${name}카드`);
