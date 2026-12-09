import { FUNDING_SAFETY, kstAddDays, kstMonthDay, type ChargeMode, type SellerModel } from "./config";
import type { PayoutStage } from "./domain";

/*
 * 펀딩 화면 글 한 곳 — 쉬운 한국어, 짧게. 화면 파일(app/plan/funding/** · app/admin/funding/**)에는 한국어를 직접 적지 않고 여기서 읽는다
 * (찾아보기 lib/explore · 직원 연결 lib/people 과 같은 자리). 약관 본문은 여기 없다(docs/펀딩-약관-초안-2026-12-08.md — 넣는 것은 사장님 확인 뒤).
 * 판매 모델마다 글이 다르다(lib/funding/config.ts FUNDING_SELLER_MODEL):
 *   direct(기본) — 파는 곳 = 오늘창업(환불 · 청약철회 책임), 만드는 곳 = 창업자. '중개자' · '당사자가 아닙니다' · '우리 계좌를 거치지 않습니다'를 쓰지 않는다(scripts/funding-guards.test.ts).
 *   broker(나중) — 오늘창업은 중개자, 판매자 = 창업자.
 * 근거 조문(국가법령정보센터 현행, 2026-12-09 확인 — 근거 표는 docs/펀딩-약관-초안-2026-12-08.md 0장):
 *   제13조 ② 1호 공급자 · 판매자 표시 · 4호 공급 시기 · 5호 청약철회 / 제15조 ① 단서 따로 약정한 공급 시기 · ② 공급 곤란 시 3영업일 안 환급 / 제17조 ① 7일
 *   제24조 ③ 2호 신용카드 결제는 결제대금예치 · 피해보상보험 선택 의무 예외
 */
const shipDate = (month: string) => (/^\d{4}-\d{2}$/.test(month) ? `${month.slice(0, 4)}년 ${Number(month.slice(5))}월` : "");

/** 미달이면 취소되는 날 = 마감 다음 날(한국 날짜) */
export const cancelDayOf = (deadline: string) => kstMonthDay(kstAddDays(deadline, 1));

export const FUNDING_COPY = {
  campaignTitle: "모집",
  mineTitle: "내 참여",
  manageTitle: "내 모집",
  newTitle: "모집 만들기",
  editTitle: "모집 고치기",
  meta: { campaign: "모집 | 오늘창업", mine: "내 참여 | 오늘창업", manage: "내 모집 | 오늘창업", new: "모집 만들기 | 오늘창업", admin: "펀딩 모집 | 관리자" },

  /** 누가 파는지 — 화면 맨 위 안내(제13조 ② 1호: 공급자 · 판매자) */
  who: {
    direct: (maker: string) => `오늘창업이 직접 팔고, ${maker}에서 만들어 보내요. 환불 · 청약철회는 오늘창업이 책임져요.`,
    broker: (seller: string) => `오늘창업은 중개만 해요. 판매자는 ${seller}이고, 물건 · 배송 · 환불 책임은 판매자에게 있어요.`,
  } satisfies Record<SellerModel, (name: string) => string>,
  noCharge: (mode: ChargeMode) => (mode === "reserve" ? "목표 금액에 못 미치면 결제되지 않아요." : "목표 금액(100%)에 못 미치면 결제가 모두 취소돼요."),
  /** 결제 시점 — 참여 확인 시트의 굵은 한 줄 */
  whenCharged: (mode: ChargeMode, deadline: string) => (mode === "reserve"
    ? `지금은 카드만 등록해요. ${kstMonthDay(deadline)} 마감 때 목표를 넘기면 그때 결제돼요.`
    : `지금 결제되고, 목표에 못 미치면 ${cancelDayOf(deadline)}에 전액 취소돼요.`),
  rules: (model: SellerModel, shipMonth: string, delay: string) => [
    "마감 전에는 언제든 취소할 수 있어요. 바로 카드 결제가 취소돼요.",
    `${shipDate(shipMonth)}에 보내요. ${delay ? `못 지키면: ${delay}` : ""}`.trim(),
    `받은 날부터 ${FUNDING_SAFETY.withdrawalDays}일 안에 청약을 철회할 수 있어요(아래 예외 빼고).`,
    model === "direct" ? "보낼 수 없게 되면 오늘창업이 3영업일 안에 전액 돌려드려요." : "보낼 수 없게 되면 판매자가 전액 돌려드려요.",
    "카드로 결제해 결제대금예치 대신 카드사 결제 취소로 보호받아요.",
  ],
  agree: {
    seller: "파는 곳은 오늘창업, 만드는 곳은 따로 있다는 것을 확인했어요",
    broker: "오늘창업은 중개자이고 판매자가 따로 있다는 것을 알아요",
    ship: (month: string) => `${shipDate(month)}에 받는 것에 동의해요`,
    charge: "결제되는 때를 확인했어요",
    cancel: "취소 · 환불 규칙을 확인했어요",
  },
  pledge: "참여하기",
  register: (mode: ChargeMode) => (mode === "reserve" ? "카드 등록하기" : "결제하기"),

  campaign: {
    back: "찾아보기로 돌아가기",
    goal: (goal: string, percent: number) => `목표 ${goal} · ${percent}%`,
    backers: (count: number) => `참여 ${count}명`,
    closed: "마감",
    deadline: (day: string) => `${day} 마감`,
    about: "무엇을 만드나요",
    rewards: "보상",
    left: (count: number) => `남은 수량 ${count}개`,
    delay: (text: string) => `못 지키면: ${text}`,
    seller: { direct: "파는 곳 · 만드는 곳", broker: "판매자 정보" } satisfies Record<SellerModel, string>,
    sellerHead: "파는 곳",
    makerHead: "만드는 곳",
    operatorMissing: "확인 중",
    withdrawal: (text: string) => `청약철회 예외: ${text}`,
    mine: "내 모집이에요",
    unavailable: "참여할 수 없어요",
    sheetTitle: "참여 확인",
    minus: "하나 빼기",
    plus: "하나 더하기",
    quantity: (count: number, amount: string) => `${count}개 · ${amount}`,
    opening: "여는 중…",
    failed: "참여하지 못했어요. 잠시 뒤 다시 눌러 주세요.",
    cardStopped: "결제를 마치지 못했어요.",
    windowFailed: "나이스페이 창을 열지 못했어요. 잠시 뒤 다시 눌러 주세요.",
  },

  mine: {
    result: {
      ok: { immediate: "결제했어요. 목표에 못 미치면 마감 다음 날 모두 취소돼요.", reserve: "카드를 등록했어요. 마감 때 목표를 넘기면 결제돼요." } satisfies Record<ChargeMode, string>,
      fail: "결제하지 못했어요. 돈은 나가지 않았어요.",
    },
    cancelFailed: "취소하지 못했어요.",
    canceled: { immediate: "취소했어요. 카드 결제도 취소했어요.", reserve: "취소했어요. 결제되지 않아요." } satisfies Record<ChargeMode, string>,
    cancel: "참여 취소",
    cancelConfirm: "취소하기",
    keep: "그대로 두기",
    empty: "아직 참여한 모집이 없어요",
    pendingNote: "카드 취소를 확인하고 있어요. 오늘창업이 이어서 확인해요.",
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
    ship: "보냈어요",
    shipped: (day: string) => `보냄 · ${day}`,
    shipFailed: "표시하지 못했어요. 잠시 뒤 다시 눌러 주세요.",
    payout: (stage: PayoutStage, amount: string, sent: string) => `${stage}차 지급 ${amount}${sent ? ` · ${sent} 보냄` : " · 보낼 예정"}`,
  },

  form: {
    back: "내 모집으로 돌아가기",
    intro: "물건 · 서비스를 보내는 모집만 열 수 있어요. 수익 · 원금 · 이자 · 지분을 약속하는 모집은 열 수 없어요.",
    limits: (maxGoal: string) => `지금은 목표 ${maxGoal}까지 · 모집 ${FUNDING_SAFETY.maxDays}일 안으로 · 카드 결제만 · 오늘창업이 한 건씩 확인한 뒤 열어요.`,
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
    seller: "만드는 곳 정보",
    sellerNote: "참여자에게 '만드는 곳'으로 보여요. 사업자등록이 있어야 열 수 있어요. 파는 곳은 오늘창업이에요.",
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
    account: "정산 계좌",
    accountNote: "오늘창업이 공급가를 이 계좌로 두 번 나눠 보내요. 저장하면 잠가 두고 다시 보여 주지 않아요.",
    accountSaved: "정산 계좌가 저장돼 있어요. 바꾸려면 새로 적어 주세요.",
    bank: "은행",
    accountNumber: "계좌번호",
    holder: "예금주",
  },

  /** 창업자 공급 약정 — 모집 신청 때 동의(판 이름 · 시각 저장). 문장이 바뀌면 lib/funding/domain.ts SUPPLY_TERMS_VERSION 을 올린다 */
  supply: {
    title: "공급 약정",
    lines: (firstPercent: number) => [
      "오늘창업이 참여자에게 팔고, 저는 적은 보상을 적은 달까지 참여자에게 직접 보내요.",
      `돈은 두 번 받아요: 목표 달성 뒤 공급가의 ${firstPercent}%, '보냈어요'를 누르고 청약철회 기간(${FUNDING_SAFETY.withdrawalDays}일)이 지난 뒤 나머지(그 사이 환불된 몫은 빠져요).`,
      "공급가 = 결제된 금액 − 오늘창업 수수료예요.",
      "못 보내게 되면 바로 알리고, 이미 받은 돈을 오늘창업에 돌려줘요(오늘창업이 참여자에게 3영업일 안에 환불해요).",
      "오늘창업에 공급가만큼 세금계산서를 발행해요(간이 · 면세 사업자는 계산서 · 영수증, 사업자가 아니면 원천징수 처리에 동의해요).",
    ],
    agree: "위 공급 약정에 동의해요",
    agreedAt: (day: string) => `동의함 · ${day}`,
  },

  /** 찾아보기 › 사업 구경 › 펀딩 · 투자 — 실제 모집 띠(스위치가 켜졌을 때만) */
  strip: {
    title: "지금 진짜 모집",
    note: "오늘창업이 직접 팔고 카드로 결제해요. 목표에 못 미치면 모두 취소돼요.",
    row: (percent: number, days: number) => `${percent}% · ${days > 0 ? `${days}일 남음` : "오늘 마감"}`,
  },

  admin: {
    title: "펀딩 모집",
    loginNote: "보상형 모집을 확인 · 공개하고, 마감 처리와 지급을 기록해요.",
    loading: "펀딩 모집을 불러오는 중이에요.",
    off: "펀딩 스위치가 꺼져 있어요.",
    empty: "확인할 모집이 없어요",
    status: { review: "확인 대기", public: "모집 중", succeeded: "달성", failed: "미달" } as Record<string, string>,
    refresh: "새로 고침",
    settings: (fee: string, mode: string, model: string, maxGoal: string) => `수수료율 ${fee} · ${mode} · ${model} · 목표 상한 ${maxGoal}`,
    feeUnset: "미정",
    modeLabel: { immediate: "바로 결제", reserve: "결제 예약" } satisfies Record<ChargeMode, string>,
    modelLabel: { direct: "직접 판매", broker: "중개" } satisfies Record<SellerModel, string>,
    approve: "확인 · 공개",
    reject: "되돌리기",
    rejectNote: "되돌리는 까닭(창업자에게 보여요)",
    close: "마감 처리",
    closeAgain: "마감 처리 다시",
    settled: "처리 끝",
    unsettled: (count: number) => `확인 필요 ${count}건 — 마감 처리를 다시 눌러 주세요`,
    supply: (day: string) => `공급 약정 동의 · ${day}`,
    supplyMissing: "공급 약정 동의 없음",
    totals: (total: string, goal: string, paid: number, refunded: string) => `모인 돈 ${total} / 목표 ${goal} · 결제 ${paid}건${refunded ? ` · 환불 ${refunded}` : ""}`,
    prepare: (stage: PayoutStage) => `${stage}차 보낼 금액 계산`,
    payoutHead: (stage: PayoutStage) => `${stage}차 지급`,
    payoutLine: (gross: string, fee: string, net: string) => `모인 돈 ${gross} − 수수료 ${fee} = 공급가 ${net}`,
    sendAmount: "보낼 금액",
    toAccount: "받는 계좌",
    noAccount: "정산 계좌가 없어요",
    transferredOn: "이체한 날",
    transferredAmount: "이체한 금액(다시 적기)",
    transferred: "이체했어요",
    sent: (day: string, amount: string) => `이체함 · ${day} · ${amount}`,
    shipped: (day: string, from: string) => `창업자 '보냈어요' · ${day} → 2차는 ${from}부터`,
    notShipped: "창업자가 아직 '보냈어요'를 누르지 않았어요",
    failed: "처리하지 못했어요.",
    done: "처리했어요.",
  },
} as const;

export const shipLabel = (month: string) => (shipDate(month) ? `${shipDate(month)}에 보내요` : "");
export const bizNoLabel = (digits: string) => (/^\d{10}$/.test(digits) ? `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}` : digits);
export const daysLabel = (days: number) => (days > 0 ? `${days}일 남음` : days === 0 ? "오늘 마감" : "마감");
/** 나이스페이 cardName 은 '신한' 처럼 오거나 '신한카드' 처럼 온다 — 어느 쪽이든 '…카드' 한 번 */
export const cardLabel = (name: string) => (name.endsWith("카드") ? name : `${name}카드`);
