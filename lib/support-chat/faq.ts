import { withIeyo } from "../josa";
import { homepageWorkOnSale } from "../landing/homepage-work";
import { DOMAIN_PRODUCT_AMOUNT, HOMEPAGE_AI_FILL_DAILY_LIMIT, HOMEPAGE_CARE_DAYS, HOMEPAGE_CARE_FIX_COUNT, HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_MAKE_DAYS, HOMEPAGE_MAKE_FIX_COUNT, HOMEPAGE_MAKE_PRODUCT_AMOUNT, PLAN_FREE_DAILY_LIMIT } from "../payments/domain";
import { PPT_GENERATION_VERIFIED } from "../plan-builder/deck-availability";
import { journeyStepsText } from "../plan-builder/journey-steps";
import { PUBLIC_SAMPLE } from "../plan-builder/sample-id";
import { RETENTION_DAYS } from "../retention/rules";

const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
/*
 * 안내 문구는 지금 서비스 흐름(대화 → 사업계획서 → 홈페이지 → 유지보수)과 실제 상수에서 만든다.
 * 예전 문구는 '새 문서 시작에서 유형 고르기', '이 섹션 만들기', /plan/start, 샘플 3부, 늘 되는 PPT 를 안내해
 * 상담 도우미(AI)까지 없는 기능을 약속했다.
 * 2026-12-20 마지막 다듬기: 문의 화면에 보이는 질문(묶음마다 첫 질문)이 옛 '사업계획서 만들기' 앱을 설명했다 → 지금 앱(대화 먼저 · 무료 대화 하루 한도 · 사업계획서 · 홈페이지는 고르는 일)으로.
 *   탭 이름은 지금 다섯 칸(대화 · 찾아보기 · 사람 · 모음함 · 내 설정) · 휴대폰에 없는 ☰ 메뉴 안내는 뺐다. 대화 기록은 서버 대화 기록(운영 TALK_HISTORY_ENABLED=1)에 맞춰 '계정에도 둔다'.
 *   2026-12-27: 사업계획서가 누구에게나 무료가 되어 가격 · 결제 · 환불 문장을 맞췄다(예전에 결제한 주문의 환불 기준은 그대로). 규칙 시험: scripts/rule-final-ui-pass.test.ts U5 · U6
 */
/* 사업계획서는 누구에게나 무료 · 하루 몫만 있다(대표 결정 2026-12-27, lib/plan-builder/free-plan.ts) — 약관 3조와 같은 말 */
const FREE_RULE = `사업계획서도 로그인하면 전체를 무료로 써 드리고 파일로 받을 수 있어요. 한 사람당 하루 ${PLAN_FREE_DAILY_LIMIT}편까지이고, 하루에 쓸 수 있는 전체 양이 다 차면 다음 날 다시 만들 수 있어요`;
const FILES = PPT_GENERATION_VERIFIED ? "PDF·Word·발표용 PPT" : "PDF·Word";
/* 홈페이지 제작 · 관리의 값과 들어 있는 것 — 파는 날부터 고객센터와 상담 도우미가 함께 쓴다 */
const SALE_PRICES = `홈페이지 제작 ${won(HOMEPAGE_MAKE_PRODUCT_AMOUNT)}(1회), 홈페이지 관리 ${won(HOMEPAGE_CARE_PRODUCT_AMOUNT)}(${HOMEPAGE_CARE_DAYS}일), 내 도메인 연결 ${won(DOMAIN_PRODUCT_AMOUNT)}(1년)`;
const SALE_SCOPE = `홈페이지 제작은 담당자가 결제일부터 ${HOMEPAGE_MAKE_DAYS}일 이내에 홈페이지를 만들어 드리는 상품이에요. 도메인 1년, 네이버·구글 검색 등록, 수정 ${HOMEPAGE_MAKE_FIX_COUNT}회를 포함해요. 홈페이지 관리는 ${HOMEPAGE_CARE_DAYS}일 동안 수정 ${HOMEPAGE_CARE_FIX_COUNT}회를 해 드려요.`;
/* 앱 안 결제 안내 — 앱에서는 지금 파는 상품이 없다(2026-12-27). 카드·웹 결제는 말하지 않는다(App Store 3.1.1) */
const APP_PAY_METHOD = "앱에서는 결제할 것이 없어요. 대화와 사업계획서, 홈페이지 만들기가 모두 무료예요.";
const APP_REFUND = "앱에서 결제한 주문의 환불은 결제한 스토어(아이폰은 Apple App Store, 안드로이드는 Google Play)에 신청해요. 아이폰은 Apple 문제 신고 페이지(reportaproblem.apple.com), 안드로이드는 Google Play 주문 내역에서 신청하고, 환불 여부는 스토어가 정해요. 상품별 기준은 취소·환불 안내에서 볼 수 있어요.";
const PPT_NOTE = PPT_GENERATION_VERIFIED
  ? "완성한 계획서로 발표용 슬라이드(PPTX)도 만들 수 있어요."
  : "발표용 PPT 자동 생성은 아직 준비 중이에요.";
export type SupportFaqItem = {
  id: string;
  question: string;
  answer: string;
  keywords: string[];
  /** 답변 아래에 붙는 이동 버튼 — 누르면 해당 화면으로 간다 */
  link?: { href: string; label: string };
  /**
   * 앱(아이폰·안드로이드) 안에서 보여 줄 답 — 앱 안에서는 스토어 결제(인앱결제)로만 판다.
   * 앱 안에서 카드 결제나 웹 결제를 안내하면 스토어 규칙(App Store 3.1.1)에 어긋나므로, 결제 이야기가 있는 답은 앱용을 따로 둔다.
   */
  appAnswer?: string;
  /** 홈페이지 제작 · 관리를 파는 날(HOMEPAGE_WORK_SALE_FROM)부터 보이는 답 — 날이 되면 저절로 바뀐다. 앱에서는 팔지 않으므로 앱용 답은 그대로다 */
  saleAnswer?: string;
};

/** 지금 화면(앱/웹)에 맞는 답 */
export function faqAnswer(item: SupportFaqItem, inApp: boolean, onSale = homepageWorkOnSale()): string {
  if (inApp) return item.appAnswer ?? item.answer;
  return onSale && item.saleAnswer ? item.saleAnswer : item.answer;
}

export type SupportFaqCategory = {
  id: "start" | "write" | "payment" | "files" | "sample" | "account" | "error";
  label: string;
  description: string;
  items: SupportFaqItem[];
};

export const supportFaqCategories: SupportFaqCategory[] = [
  {
    id: "start",
    label: "시작하기",
    description: "대화로 사업을 시작하는 방법",
    items: [
      { id: "start-how", question: "오늘창업은 어떻게 쓰나요?", answer: "아래 ‘대화’ 탭에 하려는 사업이나 궁금한 점을 편하게 적으면 돼요. 대화로 사업 방향을 정리하고, 필요하면 사업계획서나 홈페이지 만들기로 이어 가요. 대화는 무료예요(하루에 쓸 수 있는 양만 정해져 있어요).", keywords: ["어떻게 만들", "어떻게 써", "사용법", "시작 방법", "사업계획서 만들", "뭐부터"], link: { href: "/plan/talk?new=1", label: "새 대화 시작하기" } },
      { id: "start-types", question: "무엇을 만들 수 있나요?", answer: "대화하면서 사업계획서 · 홈페이지 같은 결과물을 만들 수 있어요. 만든 것은 아래 ‘모음함’ 탭에 모여요.", keywords: ["유형", "종류", "어떤 문서", "결과물", "뭘 받"], link: { href: "/plan/files", label: "모음함 열기" } },
      { id: "start-which", question: "무슨 사업을 할지 아직 모르겠어요.", answer: "괜찮아요. 아래 ‘대화’ 탭에서 예산 · 관심 업종 같은 조건을 이야기하면 맞는 아이템을 함께 찾아 드려요. ‘찾아보기’ 탭에서 할 수 있는 일을 둘러볼 수도 있어요.", keywords: ["뭘 골라", "추천", "모르겠", "고민", "아이템"] },
      { id: "start-psst", question: "정부지원사업(예비창업패키지 등) 제출용으로도 쓸 수 있나요?", answer: "오늘창업 사업계획서는 실제로 사업을 시작하고 운영하기 위한 실무용 계획서예요. 다운로드하는 파일의 차례와 모양은 정부 사업계획서 양식을 따라요. 다만 공고마다 정해진 양식 · 쪽수 · 심사 항목이 달라서 그대로 제출하기보다는, 계획서 내용을 공고 양식에 맞게 옮겨 담고 직접 확인해 주세요. Word로 다운로드하면 옮겨 쓰기 쉬워요.", keywords: ["PSST", "정부지원", "예비창업", "심사"] },
      { id: "start-time", question: "만드는 데 시간이 얼마나 걸리나요?", answer: "사업계획서 작성은 보통 4~5분 걸려요. 중간에 나가도 대화와 작성 내용은 저장되어 나중에 이어서 볼 수 있어요.", keywords: ["시간", "얼마나 걸", "소요", "오래"] },
    ],
  },
  {
    id: "write",
    label: "작성·수정",
    description: "대화와 계획서 작성",
    items: [
      { id: "write-flow", question: "작성은 어떤 순서로 진행되나요?", answer: `${journeyStepsText()} 순서예요. 홈페이지는 건너뛰고 시작 준비부터 해도 돼요. 다음에 할 일을 대화에서 말하면 이어 가고, 만든 것은 아래 ‘모음함’ 탭에서 다시 열어요.`, keywords: ["순서", "진행", "단계", "다음 단계"], link: { href: "/plan/files", label: "모음함 열기" } },
      { id: "write-reuse", question: "다 쓴 계획서를 고칠 수 있나요?", answer: "네. 계획서 화면의 ‘직접 수정’으로 글을 바로 고칠 수 있고, 횟수 제한과 비용이 없어요. 고친 글은 다운로드하는 파일에도 그대로 들어가요. 다 쓴 계획서는 AI로 다시 쓰지 않으니, 가격·비용 같은 답은 만들기 전에 대화에서 확인하고 고쳐 주세요.", keywords: ["다시 쓰기", "수정 요청", "대화로 고치", "다시 생성", "고치", "수정"] },
      { id: "write-finance", question: "재무 숫자도 계산해주나요?", answer: "가격, 원가, 고정비처럼 대화에서 알려 주신 숫자를 근거로 12개월 손익표를 계산해 계획서에 넣어요. 알려 주지 않은 숫자는 지어내지 않고 ‘추가 정의 필요’로 표시해요.", keywords: ["재무", "손익", "숫자 계산", "매출 추정"] },
      { id: "write-facts", question: "인공지능이 없는 실적을 지어내지 않나요?", answer: "확인되지 않은 매출·고객·제휴를 완료 사실처럼 쓰지 않고, 근거가 부족한 부분은 ‘추가 정의 필요’로 표시해 확인할 곳(상권정보시스템, 통계청 등)을 안내해요. 대화에서 구체적으로 알려 주실수록 계획서도 정확해져요.", keywords: ["지어내", "허구", "가짜", "정확", "사실"] },
      { id: "write-continue", question: "중간에 나가면 작성 내용이 사라지나요?", answer: "아니요. 대화와 계획서는 자동 저장돼요. 계정에도 보관되어 다른 기기에서 같은 계정으로 이어서 할 수 있어요.", keywords: ["중간에 나가", "사라지", "저장되", "이어서"], link: { href: "/plan/talk", label: "대화 열기" } },
    ],
  },
  {
    id: "payment",
    label: "가격·결제",
    description: "상품별 가격과 결제 방식",
    items: [
      { id: "pay-price", question: "가격은 얼마인가요?", answer: `대화와 사업계획서, 홈페이지는 무료예요. 사업계획서는 한 사람당 하루 ${PLAN_FREE_DAILY_LIMIT}편까지, 홈페이지를 AI로 다시 채우기는 하루 ${HOMEPAGE_AI_FILL_DAILY_LIMIT}번까지 쓸 수 있어요. 돈이 드는 것은 이미 가진 도메인을 연결하는 것 하나로, 1년에 ${withIeyo(won(DOMAIN_PRODUCT_AMOUNT))}. 1회 결제이며 구독이 아니에요.`,
        saleAnswer: `대화와 사업계획서, 홈페이지 만들기는 무료예요. 사업계획서는 한 사람당 하루 ${PLAN_FREE_DAILY_LIMIT}편까지, 홈페이지를 AI로 다시 채우기는 하루 ${HOMEPAGE_AI_FILL_DAILY_LIMIT}번까지 쓸 수 있어요. 유료 상품은 ${withIeyo(SALE_PRICES)}. 자동으로 다시 결제되는 상품은 없어요.`, appAnswer: APP_PAY_METHOD, keywords: ["가격", "얼마", "비용", "요금"] },
      { id: "pay-scope", question: "결제하면 무엇이 열리나요?", answer: `결제하는 상품은 도메인 연결 하나예요. 결제하면 이미 가진 도메인을 그 사업의 홈페이지에 1년 동안 연결할 수 있어요. 사업계획서 작성과 ${FILES} 다운로드, 홈페이지 만들기·편집·공개는 결제 없이 무료예요. ${PPT_NOTE}`,
        saleAnswer: `${SALE_SCOPE} 내 도메인 연결은 이미 가진 도메인을 그 사업의 홈페이지에 1년 동안 연결해요. 사업계획서 작성과 ${FILES} 다운로드, 홈페이지를 직접 만들고 공개하는 것은 무료예요.`, appAnswer: APP_PAY_METHOD, keywords: ["결제하면", "뭐가 열려", "포함", "범위"] },
      { id: "pay-method", question: "결제 수단은 무엇인가요?", answer: "신용·체크카드로 결제할 수 있으며 나이스페이 결제창에서 안전하게 진행돼요. 결제가 승인되면 바로 열려요.", appAnswer: APP_PAY_METHOD, keywords: ["결제 수단", "카드", "계좌이체", "카카오페이", "토스"] },
      { id: "pay-multi", question: "한 계정으로 여러 사업을 만들 수 있나요?", answer: "네. 사업마다 계획서와 홈페이지를 따로 만들 수 있어요. 유료 상품은 사업마다 따로 결제해요. 결제 내역은 아래 ‘내 설정’ 탭의 ‘결제 내역’에서 확인해요.", keywords: ["여러 번", "여러 사업", "여러 문서", "추가 결제", "또 결제"], link: { href: "/plan/me#me-payments", label: "결제 내역 열기" } },
      { id: "pay-refund", question: "환불은 어떻게 되나요?", answer: "사업계획서는 지금 무료라 환불할 것이 없어요. 예전에 결제한 사업계획서는 작성이 시작되지 못했거나 실패하면 전액 환불돼요. 작성이 시작된 뒤에는 AI 작성 비용이 들어 환불되지 않아요(단순 변심 환불이 제한돼요). 다만 결과물 미제공이나 중대한 하자 등 법정 예외는 재제작·환급을 요청할 수 있어요. 아이폰 앱 안에서 결제했던 주문은 Apple 문제 신고 페이지(reportaproblem.apple.com)에서, 안드로이드 앱이면 Google Play 주문 내역에서 환불을 신청해요. 도메인·토큰 등 상품별 기준은 취소·환불 안내에서 확인하세요.",
        saleAnswer: "홈페이지 제작은 공개 전에 취소하면 전액 환불돼요. 공개한 뒤와 홈페이지 관리, 도메인의 기준은 취소·환불 안내에서 확인하세요. 사업계획서는 무료라 환불할 것이 없어요. 앱에서 결제한 주문은 결제한 스토어에 신청해요.", appAnswer: APP_REFUND, keywords: ["환불", "취소", "환급", "변심"], link: { href: "/plan/info?doc=refund", label: "취소·환불 기준 보기" } },
    ],
  },
  {
    id: "files",
    label: "계획서·홈페이지",
    description: "완성 문서와 홈페이지",
    items: [
      { id: "files-view", question: "만든 계획서와 홈페이지는 어디서 보나요?", answer: "아래 ‘모음함’ 탭에 만든 사업계획서와 홈페이지가 모여요. 누르면 바로 열려요.", keywords: ["어디서 보", "문서 보기", "완성 문서", "열람", "모음함"], link: { href: "/plan/files", label: "모음함 열기" } },
      { id: "files-download", question: "어떤 파일로 받을 수 있나요?", answer: `${FILES} 파일로 다운로드할 수 있어요. 다운로드는 계획서 맨 위 ‘작성 완료’ 옆 ‘다운로드’에서 해요. 로그인하면 무료예요.`, keywords: ["PDF", "워드", "PPT", "파일", "내려받"] },
      { id: "files-edit", question: "완성 문서를 수정할 수 있나요?", answer: "계획서 화면에서 글을 직접 고칠 수 있고, 사업 내용 자체를 바꾸려면 같은 사업의 대화에서 말하면 돼요. 세부 서식은 Word로 다운로드해 자유롭게 편집하세요.", keywords: ["수정", "고치", "편집", "문구 변경"] },
      { id: "files-ppt", question: "발표자료(PPT)도 만들어주나요?", answer: PPT_NOTE, keywords: ["발표자료", "PPT", "슬라이드", "피칭"] },
      { id: "files-homepage", question: "홈페이지는 어떻게 만들고 공개하나요?", answer: `사업 방향 정리(대화)를 마치면 ‘홈페이지’ 칸에서 바로 만들 수 있어요(사업계획서를 완성하지 않아도 돼요). 대화로 정리한 내용으로 초안이 만들어지고, 미리 볼 수 있어요. 고치고 인터넷에 공개하는 것도 무료이며(로그인 필요), 무료 주소로 공개돼요. 내 도메인을 쓰려면 도메인 연결(${won(DOMAIN_PRODUCT_AMOUNT)}/1년)을 따로 신청해요.`, keywords: ["홈페이지", "공개", "도메인", "사이트"] },
      { id: "files-inquiries", question: "홈페이지로 들어온 손님 문의는 어디서 보나요?", answer: "아래 ‘손님 문의 열기’를 누르면 모든 사업의 홈페이지 문의를 최신순으로 봐요. 문의를 누르면 손님 메시지와 연락처가 보이고, 전화·문자·메일로 바로 연락하거나 ‘처리 완료’로 표시할 수 있어요. 새 문의를 문자로 받을 휴대폰은 홈페이지 화면 5번 ‘문의 알림’에서 정해요.", keywords: ["문의 확인", "손님 문의", "들어온 문의", "내 문의", "문의 어디", "신청 확인"], link: { href: "/plan/inquiries", label: "손님 문의 열기" } },
    ],
  },
  {
    id: "sample",
    label: "예시·무료 범위",
    description: "무료로 쓸 수 있는 것",
    items: [
      { id: "sample-free", question: "어디까지 무료인가요?", answer: `대화는 무료예요(하루에 쓸 수 있는 양만 정해져 있어요). 사업 방향을 한 장으로 정리하는 것도, 홈페이지를 만들고 공개하는 것도 무료예요. ${FREE_RULE}.`, keywords: ["어디까지 무료", "무료 범위", "결제 전", "체험", "무료 체험"], link: { href: "/plan/talk?new=1", label: "사업 이야기 시작하기" } },
      { id: "sample-docs", question: "완성본 예시를 미리 볼 수 있나요?", answer: `네. 실제 인공지능으로 만든 ‘${PUBLIC_SAMPLE.name}’ 계획서를 처음부터 끝까지 읽어 보고 파일로도 받아 볼 수 있어요. 로그인하지 않아도 돼요.`, keywords: ["샘플", "미리 보", "예시", "완성본"], link: { href: PUBLIC_SAMPLE.href.plan, label: "완성 예시 보기" } },
      { id: "sample-quality", question: "예시와 내 계획서 품질이 같은가요?", answer: "네. 예시는 실제 서비스와 같은 인공지능·같은 과정으로 만든 문서예요. 찾은 가게 이름과 주소만 가렸어요. 대화에서 구체적으로 알려 주실수록 결과도 더 구체적으로 나와요.", keywords: ["품질", "샘플과 같", "예시와 같", "진짜로 이렇게"] },
    ],
  },
  {
    id: "account",
    label: "계정·저장",
    description: "로그인과 기기 간 이어보기",
    items: [
      { id: "account-save", question: "대화와 만든 것은 어디에 저장되나요?", answer: `대화와 만든 사업은 자동으로 저장돼요. 대화 기록은 이 기기와 계정에 함께 둬서 다른 기기에서도 같은 계정으로 이어서 볼 수 있어요. 계정에 둔 대화는 마지막 말로부터 ${RETENTION_DAYS.talkHistory}일이 지나면 지워요.`, keywords: ["자동 저장", "저장되", "보관", "대화 기록"] },
      { id: "account-device", question: "휴대전화와 PC에서 같은 문서를 볼 수 있나요?", answer: "같은 계정으로 로그인하면 휴대폰 · 컴퓨터 어디서든 같은 대화와 사업을 이어서 볼 수 있어요.", keywords: ["다른 기기", "휴대폰 PC", "모바일 PC", "같은 문서", "동기화", "핸드폰", "컴퓨터"] },
      { id: "account-guest", question: "로그인하지 않아도 쓸 수 있나요?", answer: "‘대화’ 탭은 로그인한 뒤에 쓸 수 있어요. 대화를 계정에 저장하기 위해서예요. 로그인 전에 이 브라우저에서 시작한 사업 정리는 같은 브라우저에서 로그인하면 계정으로 옮겨요.", keywords: ["비로그인", "로그인 안", "게스트", "가입 없이"] },
      { id: "account-mypage", question: "결제 내역은 어디서 확인하나요?", answer: "아래 ‘내 설정’ 탭 맨 아래 계정 카드(‘내 계정’)에서 계정 정보, 내 사업 목록과 결제 내역을 확인하고 카드 결제 환불을 요청할 수 있어요. 앱 안에서 결제한 주문은 Apple·Google Play에 환불을 신청해요.", appAnswer: "아래 ‘내 설정’ 탭 맨 아래 계정 카드(‘내 계정’)에서 계정 정보, 내 사업 목록과 결제 내역을 확인할 수 있어요. 앱에서 결제한 주문의 환불은 Apple(App Store)이나 Google Play에 신청해요.", keywords: ["결제 내역", "마이페이지", "구매 내역", "영수증"], link: { href: "/plan/me", label: "마이페이지 열기" } },
      { id: "account-delete", question: "회원 탈퇴하면 제 정보가 지워지나요?", answer: "아래 ‘내 설정’ 탭의 ‘로그아웃 · 회원 탈퇴’에서 탈퇴할 수 있어요. 탈퇴하면 계정과 작성한 사업·문서가 모두 삭제되고 되돌릴 수 없어요. 결제·환불 기록만 법령상 보존 의무가 있어 사람과 연결되지 않는 형태로 남아요.", keywords: ["탈퇴", "회원 탈퇴", "계정 삭제", "개인정보 삭제", "정보 삭제"] },
      { id: "account-recover", question: "비밀번호를 잊어버렸어요.", answer: "로그인 화면의 ‘비밀번호 재설정’에서 가입한 이메일을 입력하세요. 복구 메일이 오지 않으면 스팸함을 확인한 뒤 고객센터에 문의해 주세요.", keywords: ["비밀번호", "비번", "계정 복구", "복구 메일", "메일 안 와"] },
    ],
  },
  {
    id: "error",
    label: "오류·기타",
    description: "화면이 작동하지 않을 때",
    items: [
      { id: "error-talk", question: "대화 답이 오다가 멈췄어요.", answer: "앱을 닫거나 연결이 끊겨도 답은 서버에서 끝까지 만들어 두고, 대화를 다시 열면 이어서 보여요. 답 아래 ‘이어서 해 줘’가 보이면 눌러 주세요.", keywords: ["답이 멈", "대화가 멈", "답이 끊", "대화가 끊", "답이 안 와"], link: { href: "/plan/talk", label: "대화 열기" } },
      { id: "error-generate", question: "계획서 작성이 실패하거나 멈춰요.", answer: "네트워크가 잠시 끊겼을 수 있어요. 페이지를 새로고침하면 멈춘 곳부터 다시 이어서 작성해요. 반복되면 사업 이름과 멈춘 화면을 적어 고객센터에 문의해 주세요.", keywords: ["생성 실패", "작성 실패", "멈춰", "멈췄", "안 만들어", "오류", "에러"] },
      { id: "error-load", question: "화면이나 문서가 불러와지지 않아요.", answer: "앱을 닫았다 다시 열거나 페이지를 새로고침해 보세요. 같은 문제가 반복되면 보고 있던 화면과 누른 것을 ‘문의 · 문제 신고’에 적어 주세요.", keywords: ["불러오지", "로딩", "화면 오류", "안 열려"] },
      { id: "error-quality", question: "작성된 내용이 사업과 맞지 않아요.", answer: "같은 사업의 대화에서 맞지 않는 부분을 구체적으로 말해 주세요. 사업안이 고쳐지고 그에 맞춰 계획서를 다시 써요. 여전히 다른 업종 내용이 섞이면 사업 이름과 해당 장을 고객센터에 알려주세요.", keywords: ["안 맞", "다른 업종", "내용 이상", "이상하게 나와"] },
      { id: "error-human", question: "고객센터에 직접 문의하고 싶어요.", answer: "아래 ‘내 설정’ 탭의 ‘문의 · 문제 신고’에서 개별 메시지를 남길 수 있어요. 서비스 이용과 결제 문의에 답변드리며 세무·법률·투자 상담은 제공하지 않아요.", keywords: ["운영자", "직접 문의", "사람 상담", "상담원"] },
      { id: "error-scope", question: "세무·법률·투자 상담도 해주나요?", answer: "오늘창업은 사업계획서·홈페이지 작성과 서비스 이용 문의를 지원해요. 세무사 상담은 신청을 도와드리고, 세금 신고 대행과 법률 자문, 투자 중개는 제공하지 않아요. 관련 판단은 국세청·관할 기관 또는 자격을 갖춘 전문가에게 확인해 주세요.", keywords: ["세금 신고", "세무사", "세무", "법률", "변호사", "투자 연결", "투자 중개"] },
    ],
  },
];

const WEB_PAY_FACT = "결제 수단은 신용·체크카드이며 나이스페이 결제창에서 진행돼요. 결제가 승인되면 바로 열려요.";
const WEB_ACCOUNT_FACT_HEAD = "아래 ‘내 설정’ 탭 맨 아래 계정 카드 ‘내 계정’(/plan/me)에서 계정 정보, 내 사업 목록, 결제 내역을 확인하고 카드 결제 환불을 요청해요.";
const WEB_ACCOUNT_FACT = `${WEB_ACCOUNT_FACT_HEAD} 앱 안 결제(App Store·Google Play)의 환불은 결제한 스토어에 신청해요(아이폰: reportaproblem.apple.com). 회원 탈퇴는 ‘내 설정’ 탭의 ‘로그아웃 · 회원 탈퇴’에서 하고, 계정과 작성한 사업·문서가 모두 삭제되며 결제·환불 기록만 법령상 보존 의무로 사람과 연결되지 않는 형태로 남아요. 비밀번호를 잊었으면 로그인 화면의 ‘비밀번호 재설정’에서 가입 이메일로 다시 정해요.`;
const WEB_REFUND_FACT = "환불: 사업계획서는 지금 무료라 환불할 것이 없어요. 예전에 결제한 사업계획서는 작성이 시작되지 못했거나 실패하면 전액 환불돼요. 작성이 시작된 뒤에는 AI 작성 비용이 들어 환불되지 않아요(단순 변심 환불이 제한돼요). 결과물 미제공, 계약 불일치, 중대한 하자 등 법정 예외는 재제작이나 환급을 요청할 수 있으며, 도메인·토큰 등 상품별 기준은 취소·환불 안내(/plan/info?doc=refund)를 우선해요.";
/*
 * 앱 안에서 묻는 사람에게는 카드·웹 결제를 근거로 주지 않는다(App Store 3.1.1) — 같은 자리를 앱용 사실로 바꾼다.
 * 도메인·AI 수정 토큰은 앱에서 팔지 않지만, 어디서 사라고 안내하지 않는다.
 */
const APP_FACT_SWAPS = new Map<string, string>([
  [WEB_PAY_FACT, `이 질문은 앱 안에서 왔어요. ${APP_PAY_METHOD} 앱 안에서는 카드 결제·웹사이트 결제를 안내하지 않아요. 도메인 연결과 AI 수정 토큰은 앱에서 결제할 수 없는 상품이에요(다른 곳에서 사라고 안내하지 않아요).`],
  [WEB_ACCOUNT_FACT, "아래 ‘내 설정’ 탭 맨 아래 계정 카드 ‘내 계정’(/plan/me)에서 계정 정보, 내 사업 목록, 결제 내역을 확인해요. 회원 탈퇴는 ‘내 설정’ 탭의 ‘로그아웃 · 회원 탈퇴’에서 하고, 계정과 작성한 사업·문서가 모두 삭제되며 결제·환불 기록만 법령상 보존 의무로 사람과 연결되지 않는 형태로 남아요. 비밀번호를 잊었으면 로그인 화면의 ‘비밀번호 재설정’에서 가입 이메일로 다시 정해요."],
  [WEB_REFUND_FACT, APP_REFUND],
]);

export const supportPlatformFacts = [
  "오늘창업은 대화로 사업안을 정리하고(아래 ‘대화’ 탭, /plan/talk), 그 내용으로 사업계획서를 만들고(/plan/document), 계획서로 홈페이지를 만들고(/plan/homepage), 공개 후 유지보수(홈페이지 수정·실적 관리)까지 한 사업 안에서 이어가는 서비스예요. 만든 사업계획서 · 홈페이지는 아래 ‘모음함’ 탭(/plan/files)에, 홈페이지로 들어온 손님 문의는 모든 사업 것이 ‘손님 문의’ 화면(/plan/inquiries)에 모여요. 아래 탭은 대화 · 찾아보기 · 사람 · 모음함 · 내 설정 다섯 칸이에요. 문서 유형을 고르는 화면이나 섹션마다 누르는 ‘이 섹션 만들기’ 버튼은 없어요.",
  `가격: 사업계획서는 무료(한 사람당 하루 ${PLAN_FREE_DAILY_LIMIT}편), 홈페이지 만들기·편집·공개도 무료(AI 채우기는 한 사람당 하루 ${HOMEPAGE_AI_FILL_DAILY_LIMIT}번), 이미 가진 도메인 연결 1년 ${won(DOMAIN_PRODUCT_AMOUNT)}. 도메인은 등록 업체에서 직접 산 뒤 연결해요. 도메인 연결은 1회 결제이며 구독이 아니에요.`,
  WEB_PAY_FACT,
  `무료 범위: 대화(하루에 쓸 수 있는 양만 정해져 있고 매일 다시 채워져요), 무료 창업 상담, 사업 방향 정리는 무료예요. ${FREE_RULE}.`,
  `사업계획서는 로그인하면 결제 없이 전체 항목 작성과 ${FILES} 다운로드를 쓸 수 있어요. ${PPT_NOTE}`,
  "다 쓴 계획서는 AI로 다시 쓰지 않아요(다시 생성 상품도 없어요). 글은 계획서 화면의 ‘직접 수정’으로 횟수 제한 없이 무료로 고쳐요. 답(가격·비용 등)은 계획서를 만들기 전에 대화에서 확인하고 고쳐요.",
  `완성 예시는 가상 사업 ‘${PUBLIC_SAMPLE.name}’의 사업계획서와 홈페이지예요(${PUBLIC_SAMPLE.href.plan}). 로그인 없이 전체를 볼 수 있고, 계획서는 PDF·Word로 받을 수 있어요.`,
  `홈페이지는 완성한 계획서 화면의 ‘홈페이지 만들기’에서 초안을 만들고 미리 봐요. 편집과 공개는 로그인하면 무료로 열리며 무료 주소로 공개돼요. 내 도메인 연결은 별도 상품(${won(DOMAIN_PRODUCT_AMOUNT)}/1년)이에요.`,
  "재무 숫자는 대화에서 알려 준 가격·원가·고정비 등을 근거로 12개월 손익표를 계산해 넣어요. 확인되지 않은 매출·고객·제휴를 완료 사실처럼 쓰지 않으며, 근거가 부족한 부분은 ‘추가 정의 필요’로 표시해요.",
  `대화와 계획서는 자동 저장돼요. ‘대화’ 탭은 로그인한 뒤에 쓸 수 있고, 대화 기록은 이 기기와 계정에 함께 둬서 휴대전화와 PC에서 같은 계정으로 이어서 할 수 있어요. 계정에 둔 대화는 마지막 말로부터 ${RETENTION_DAYS.talkHistory}일이 지나면 지워요. 로그인 전에 이 브라우저에서 시작한 사업 정리는 같은 브라우저에서 로그인하면 계정으로 옮겨요.`,
  WEB_ACCOUNT_FACT,
  WEB_REFUND_FACT,
  "계획서 작성이 멈추면 새로고침하면 멈춘 곳부터 이어서 작성해요. 반복되면 사업 이름과 화면을 적어 고객센터에 문의해요.",
  "오늘창업 고객센터는 서비스 이용과 결제 문의를 받아요. 세무 신고 대행, 법률 자문, 투자 중개와 사업 성공 보장은 제공하지 않아요.",
] as const;

/** 상담 도우미(AI)에게 주는 근거 — 앱 안 질문이면 결제·환불을 앱 기준으로 바꿔 준다 */
export function supportKnowledgeText(query = "", options: { inApp?: boolean; onSale?: boolean } = {}) {
  const inApp = options.inApp === true, onSale = options.onSale ?? homepageWorkOnSale();
  const relevantFaq = query
    ? findSupportFaqCandidates(query, 6)
    : supportFaqCategories.flatMap((category) => category.items);
  const facts = [...supportPlatformFacts.map((fact) => (inApp ? APP_FACT_SWAPS.get(fact) : undefined) ?? fact), ...(!inApp && onSale ? [`유료 상품: ${SALE_PRICES}. ${SALE_SCOPE} 홈페이지 제작은 공개 전에 취소하면 전액 환불돼요.`] : [])];
  const faqText = relevantFaq.map((item) => `${item.question} ${faqAnswer(item, inApp, onSale)}`);
  return [...facts, ...faqText].join("\n");
}

function queryTokens(value: string) {
  return value
    .toLowerCase()
    .replace(/[^0-9a-z가-힣\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

export function findSupportFaqCandidates(query: string, limit = 3) {
  const normalized = query.replace(/\s+/g, " ").trim().toLowerCase();
  const tokens = queryTokens(normalized);
  return supportFaqCategories
    .flatMap((category) => category.items.map((item) => {
      const target = `${item.question} ${item.answer} ${item.keywords.join(" ")}`.toLowerCase();
      const keywordScore = item.keywords.reduce(
        (total, keyword) => {
          const keywordParts = keyword.toLowerCase().split(/\s+/).filter(Boolean);
          const allPartsMatched = keywordParts.every((part) => normalized.includes(part));
          return total + (allPartsMatched ? Math.max(3, keyword.length) : 0);
        },
        0,
      );
      const tokenScore = tokens.reduce((total, token) => total + (target.includes(token) ? 1 : 0), 0);
      return { item, score: keywordScore + tokenScore };
    }))
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, Math.max(1, limit))
    .map((candidate) => candidate.item);
}

export function findSupportFaqKeywordMatches(query: string, limit = 3) {
  const normalized = query.replace(/\s+/g, " ").trim().toLowerCase();
  const scored = supportFaqCategories
    .flatMap((category) => category.items.map((item) => {
      const score = item.keywords.reduce((total, keyword) => {
        const parts = keyword.toLowerCase().split(/\s+/).filter(Boolean);
        return total + (parts.every((part) => normalized.includes(part)) ? Math.max(3, keyword.length) : 0);
      }, 0);
      return { item, score };
    }))
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score);
  const highestScore = scored[0]?.score ?? 0;
  return scored
    .filter((candidate) => candidate.score >= Math.max(3, highestScore * 0.55))
    .slice(0, Math.max(1, limit))
    .map((candidate) => candidate.item);
}

export function findSupportFaq(query: string): SupportFaqItem | null {
  const normalized = query.replace(/\s+/g, " ").trim().toLowerCase();
  if (!normalized) return null;
  let best: { item: SupportFaqItem; score: number } | null = null;
  for (const category of supportFaqCategories) {
    for (const item of category.items) {
      const score = item.keywords.reduce(
        (total, keyword) => total + (normalized.includes(keyword.toLowerCase()) ? Math.max(2, keyword.length) : 0),
        0,
      );
      if (score > (best?.score ?? 0)) best = { item, score };
    }
  }
  return best?.score ? best.item : null;
}

/*
 * AI 없이 바로 답해도 되는 질문 찾기.
 * 직접 친 질문을 매번 AI 에 보내면 "가격 얼마예요?" 같은 단골 질문에도 비용과 몇 초의 기다림이 든다.
 * 짧은 질문 하나가 FAQ 하나에 뚜렷이 맞을 때만 그 FAQ 를 돌려주고, 애매하면 null(→ 지금처럼 AI 가 답한다).
 * 글자 두 개씩 겹치는 정도(바이그램)로 재서 띄어쓰기·어미·맞춤법이 조금 달라도 잡는다.
 * shortcut: 뜻이 같은 다른 표현은 keywords 에 넣어야 잡힌다, 놓치면 AI 로 가므로 손해는 비용뿐이다.
 */
const instantNorm = (value: string) => value.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
/* 질문 끝말·흔한 말은 어느 FAQ 에나 겹쳐 점수를 흐린다 */
const INSTANT_STOP = new Set(["나요", "어요", "해요", "아요", "에요", "예요", "하나", "되나", "있나", "어떻", "떻게", "인가", "가요", "세요", "주세", "싶어", "고싶", "싶은", "는데", "데요", "할수", "수있", "있어", "었어", "했어", "하고", "어디", "디서", "디에", "에서", "언제", "는지", "건가", "까요", "나는"]);
function instantGrams(value: string) {
  const text = instantNorm(value);
  const grams = new Set<string>();
  for (let index = 0; index < text.length - 1; index += 1) grams.add(text.slice(index, index + 2));
  return grams;
}
export function scoreSupportFaqInstant(query: string) {
  const normalized = instantNorm(query);
  const queryGrams = [...instantGrams(query)].filter((gram) => !INSTANT_STOP.has(gram));
  if (!queryGrams.length) return [];
  return supportFaqCategories
    .flatMap((category) => category.items)
    .map((item) => {
      const keywordHits = item.keywords.filter((keyword) => normalized.includes(instantNorm(keyword))).length;
      const head = instantGrams(`${item.question} ${item.keywords.join(" ")}`);
      const body = instantGrams(item.answer);
      const score = 3 * keywordHits
        + (4 * queryGrams.filter((gram) => head.has(gram)).length) / queryGrams.length
        + queryGrams.filter((gram) => body.has(gram)).length / queryGrams.length;
      return { item, score };
    })
    .sort((left, right) => right.score - left.score);
}
export function findSupportFaqInstant(query: string): SupportFaqItem | null {
  const text = query.trim();
  /* 긴 글·여러 질문은 AI 가 빠짐없이 답하는 편이 낫다 */
  if (text.length < 4 || text.length > 50) return null;
  if ((text.match(/[?？]/g)?.length ?? 0) > 1 || /그리고|그리구|또\s|그런데|근데/.test(text)) return null;
  const [top, second] = scoreSupportFaqInstant(text);
  /* 4점 미만은 "얼마" 같은 말 하나만 겹친 경우가 많다(예: 창업 자본금 얼마 → 가격 안내로 오답) */
  if (!top || top.score < 4) return null;
  if (second && top.score - second.score < 1.2) return null;
  return top.item;
}
