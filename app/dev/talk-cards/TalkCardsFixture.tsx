"use client";

import { useEffect, useState } from "react";
import { ArrowUp, Mic, Plus } from "lucide-react";
import { AgentApprovalCard, type ApprovalView } from "../../../components/agent-approval-card";
import { AgentBrowserCard } from "../../../components/agent-browser-card";
import { AgentChoiceCard, type ChoiceView } from "../../../components/agent-choice-card";
import { AgentHandoverScreen, type HandoverScreenProps } from "../../../components/agent-handover-screen";
import { AgentIdentityCard } from "../../../components/agent-identity-card";
import { AgentVaultLoginCard } from "../../../components/agent-vault-login-card";
import { TalkPill } from "../../../components/talk-pill";
import { TalkCompareCard } from "../../../components/talk-compare-card";
import { TalkApply } from "../../plan/talk/TalkApply";
import { applyCard } from "../../../lib/apply/card";
import { TalkRestCard } from "../../../components/talk-rest-cards";
import { AppLockScreen } from "../../../components/app-lock-gate";
import { REST_SAID, type RestCard } from "../../../lib/talk/cards-rest";
import theme from "../../../components/workspace-theme.module.css";
import { HANDOFF_DONE } from "../../../lib/agent/guide";
import { approvalSaid } from "../../../lib/agent/run/approval";
import { failLine } from "../../../lib/agent/run/fail-kinds";
import type { TalkCompare } from "../../../lib/talk/compare";
import { brandRows, orderText, pickSentence, rankRows, type RankRow } from "../../../lib/providers/rank";
import { BROWSER_REOPEN_SAID } from "../../../lib/talk/reopen";
import { tableCard } from "../../../lib/talk/result-cards";
import { requirementsCard } from "../../../lib/documents/card";
import { requirementBoard, requirements } from "../../../lib/documents/requirements";
import TABLE_SAMPLE from "../../../lib/talk/result-table-samples.json";
import CARD_SAMPLE from "../../../lib/talk/card-fixture-samples.json";
import { TalkCardView } from "../../plan/talk/TalkCards";
import { TalkOutbound } from "../../plan/talk/TalkOutbound";
import { primeKindScenes, type KindScene } from "./prime";
import type { TalkCard } from "../../../lib/talk/protocol";
import type { TalkOutboundCard } from "../../../lib/integrations/card";
import { TalkFrame } from "../../plan/talk/TalkFrame";
import styles from "../../plan/talk/talk.module.css";
import { TalkThinkingBlock } from "../../plan/talk/TalkThinking";
import { boundText } from "../../../components/bound-text";
import type { ThinkingState, ThinkingView } from "../../../lib/talk/thinking";
import SAMPLES from "../../../lib/talk/thinking-samples.json";
import BRAND_SAMPLE from "../../../lib/talk/brand-pick-sample.json";

/* 가짜 신청서 화면(썸네일 자리) — 실제 화면 캡처 대신 그린 그림 */
const THUMB = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="390" height="390"><rect width="390" height="390" fill="#fff"/><rect width="390" height="40" fill="#1f4fb3"/><rect x="20" y="70" width="350" height="36" rx="6" fill="#f1f3f5"/><rect x="20" y="126" width="350" height="36" rx="6" fill="#f1f3f5"/><rect x="20" y="300" width="350" height="44" rx="8" fill="#1f4fb3"/></svg>')}`;
/* 이름–값에는 민감한 값(인증번호 · 연락처 · 카드 모양)을 일부러 섞는다 — 화면에 보이면 PR 검사가 막는다 */
const VIEW: ApprovalView = {
  title: "예약 문의 보내기", emoji: "📅", site: "dalbit.example/free/hongdae", thumb: THUMB, verb: "보내기",
  pairs: [{ name: "예약자", value: "테스트 손님" }, { name: "인원", value: "2명" }, { name: "인증번호", value: "123456" }, { name: "메모", value: "010-0000-0000" }, { name: "요청", value: "4111 1111 1111 1111" }, CARD_SAMPLE.approvalPay],
  question: "'예약 문의 보내기' 버튼을 누르려고 해요. 눌러도 될까요?",
};
const CHOICE: ChoiceView = { question: "어느 것을 볼까요?", options: [{ id: "o1", label: "강남점 안내" }, { id: "o2", label: "홍대점 안내" }, { id: "o3", label: "회원 가격" }] };
const pending = () => new Promise<never>(() => undefined);
const none = () => undefined;
/* 우리에게만 있는 카드(명세 10 §7) — 틀은 그대로, 단추만 잰 부품. 사업계획서 만들기 카드만 승인 카드 부품 그대로(09 §5-1). 누르지 않으면 아무 데도 묻지 않는다 */
const ours = { live: true, hasPlan: false, onOpen: none, onPlanReady: none, onWork: none, onSay: none, onLine: none, onApproved: none, onKept: none };
/* 비교 카드(명세 16 §2) — 가짜 상품 · 그린 그림. 셋째 이름은 길게 해 한 줄 … 자름을 본다. 상품 다섯: 카드는 셋 + [모두 보기], 새 화면은 다섯(다섯째는 그림 없음) */
const BOTTLES = (n: number) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#fff"/>${Array.from({ length: n }, (_, i) => `<rect x="${22 + i * 22}" y="24" width="16" height="84" rx="6" fill="#bcd3e0"/>`).join("")}</svg>`)}`;
const COMPARE: TalkCompare = {
  emoji: "💧", title: "생수 2L × 12개 최저가 비교", line: "많이 팔린 목록 기준으로 확인한 2L 12개입 빠른 배송 최저가 3개예요.", columns: ["상품", "가격"],
  rows: [{ name: "가람 생수 무라벨", value: "5,840원" }, { name: "나래 샘물", value: "5,990원" }, { name: "다솜 생수 무라벨", value: "6,020원" }],
  items: [
    { name: "가람 생수 무라벨 (2L × 12개)", sub: "5,840원 · 내일(토) 도착", url: "https://shop.example/p/1", image: BOTTLES(2) },
    { name: "나래 샘물 (2L × 12개)", sub: "5,990원 · 내일(토) 도착", url: "https://shop.example/p/2", image: BOTTLES(3) },
    { name: "다솜 생수 무라벨 큰 묶음 상품 이름이 아주 긴 경우 (2L × 12개)", sub: "6,020원 · 내일(토) 도착", url: "https://shop.example/p/3", image: BOTTLES(4) },
  ],
};
/*
 * 믿을 수 있는 픽(2026-12-10) — 가격 비교 카드와 같은 한 문(lib/providers/rank.ts)으로 세운 가짜 줄(이름은 지어낸 것). 후기 있음 · 후기 없음 · 같은 값 · 픽 없음(한 곳 요금제).
 * 화면 규칙 scripts/ui-rules.d/trusted-pick.mjs 가 320 · 375 에서 넘침 · 알약 한 줄 · 픽 하나를 잰다
 */
const pickCase = (unit: string, rows: RankRow[], options: { area?: string; brand?: (row: RankRow) => string; title?: string } = {}) => {
  const ranked = rankRows(rows, unit, options);
  // 픽이 한 업체의 지점들이면 업체 한 줄(brandRows — 가격 비교 카드와 같은 문 · 30차 10). 설명 줄은 기준 · 곳 수 · 순서만(누르는 법 없음 — data/talk/card-text.json)
  const compare: TalkCompare = { emoji: "🧾", title: options.title ?? "서울 강남구 세무 기장료 가격", line: [unit, `${rows.length}곳`, orderText(ranked)].filter(Boolean).join(" · "), columns: ["", ""], rows: [],
    items: brandRows(ranked).map((row, index) => ({ name: row.name, sub: row.price, source: new URL(row.url).hostname, url: row.url, ...(row.reviews !== undefined ? { reviews: row.reviews } : {}), ...(index === 0 && ranked.pick ? { pick: ranked.pick.text } : {}), ...(row.branches ? { branches: row.branches } : {}) })) };
  return { compare, say: pickSentence(ranked) };
};
/** 한 업체의 지점(지어낸 업체 — lib/talk/brand-pick-sample.json) — 같은 값 셋 + 다른 업체 둘, 물은 곳에 있는 지점 없음 */
const BRAND_ROWS: RankRow[] = BRAND_SAMPLE.rows.map((row) => ({ ...row, unit: BRAND_SAMPLE.unit, count: "places" as const }));
const brandOfSample = (row: RankRow) => (BRAND_SAMPLE.brands as Record<string, string>)[new URL(row.url).hostname] ?? "";
const fee = (name: string, price: string, n: number, reviews?: number): RankRow => ({ name, price, url: `https://tax.example.kr/p/${n}`, unit: "월 기장료", count: "places", ...(reviews !== undefined ? { reviews } : {}) });
const PICKS = {
  reviews: pickCase("월 기장료", [fee("가나다라세무회계컨설팅 본점(김가나 세무사)", "월 99,000원", 1, 373), fee("마바세무회계(이마바 세무사)", "월 77,000원", 2, 1204), fee("사아세무(박사아 세무사)", "월 88,000원", 3, 76)]),
  plain: pickCase("월 기장료", [fee("가나세무회계(김가나 세무사)", "월 110,000원", 4), fee("다라세무(이다라 세무사)", "월 55,000원", 5)]),
  tie: pickCase("월 기장료", [fee("가나세무회계(김가나 세무사)", "월 88,000원", 6, 25), fee("다라세무(이다라 세무사)", "월 88,000원", 7, 257), fee("마바세무(박마바 세무사)", "월 99,000원", 8, 61)]),
  brand: pickCase(BRAND_SAMPLE.unit, BRAND_ROWS, { area: BRAND_SAMPLE.area, brand: brandOfSample, title: CARD_SAMPLE.brandTitle }),
  /* 줄 다섯(카드 셋 + [모두 보기]) — 모두 보기 목록에서도 알약이 이름 줄 끝인지 본다(scripts/ui-rules.d/card-text-plain.mjs) */
  sheet: pickCase(CARD_SAMPLE.sheet.unit, CARD_SAMPLE.sheet.rows.map(([name, price, n, reviews]) => fee(String(name), String(price), Number(n), reviews === undefined ? undefined : Number(reviews)))),
  none: pickCase("기기 값", [{ name: "안내 시세 · 카드 단말기 유선", price: "기기값 150,000원", url: "https://pos.example.kr/a", count: "guide", unit: "기기 값" }, { name: "안내 시세 · 카드 단말기 무선", price: "기기값 250,000원", url: "https://pos.example.kr/a", count: "guide", unit: "기기 값" }]),
};

/* 넷째 · 다섯째는 앞 상품 글을 다시 쓴다(새 화면 글은 늘리지 않는다) — 다섯째는 그림 없음 */
COMPARE.items.push({ ...COMPARE.items[0], url: "https://shop.example/p/4" }, { name: COMPARE.items[1].name, sub: COMPARE.items[1].sub, url: "https://shop.example/p/5" });

/* 결과 표 카드 — 운영 실제 AI 시험 꼴의 결과 글(lib/talk/result-table-samples.json)로 엔진(tableCard)이 만든 표. 긴 값('1달러당 1,320.60원(하나은행 매매기준율)')이 이름 칸을 밀지 못하는지 화면 규칙 card-readable 이 잰다 */
const RESULT_TABLE = tableCard({ lines: TABLE_SAMPLE.picked }, TABLE_SAMPLE.facts, "fx-table");
/* 손님에게 넘기는 카드 — 운영 실제 AI 시험에서 카드 한 줄에 잘렸던 길이의 할 일 문장(전체는 카드 다음 말풍선) */
const HANDOVER_LINE = "이름, 전화번호, 피자 크기(중간)를 모두 채웠어요. 화면 아래의 'Submit order' 버튼을 눌러 제출해 주세요.";

/* 넘겨받기 전체 화면(?handover=1) — 서버 화면 없이 '연결 중'. ··· 판이 위 원과 겹치지 않는지 화면 규칙 card-readable 이 잰다. 누르거나 넣어도 아무 데도 보내지 않는다 */
const HANDOVER: HandoverScreenProps = {
  frame: { width: 390, height: 844 }, attachImage: none, attachVideo: none, videoOn: false, connecting: true, notice: "", retrying: false, canAct: true, doneLabel: HANDOFF_DONE, doneBusy: false,
  onDone: none, onBack: none, caps: () => null, sendPointer: none, sendScroll: none, tapAt: none, focusAt: none, paste: none, keyboardOpen: false, toggleKeyboard: none, onRecenter: none, proxy: null,
};

/* 대화 카드 나머지(lib/talk/cards-rest.ts) — 값은 lib/talk/cards-rest-values.json. 상태는 restStates 가 내는 셋(기다림 · 답함 · 대체됨)을 하나씩 */
const LOGIN: RestCard = { kind: "login", id: "rl1", title: "the-internet 로그인", line: "로그인이 필요해요", site: "the-internet" };
const OTP: RestCard = { kind: "otp", id: "ro1", title: "홈택스 인증 코드", line: "인증번호는 보통 1분 안에 도착해요", service: "홈택스" };
const PAY: RestCard = { kind: "payment", id: "rp1", title: "결제 카드 등록", line: "카드 정보는 결제 화면에서 직접 넣어요. AI는 볼 수 없어요", planId: "p-preview" };
const LINKS: RestCard = { kind: "connections", id: "rc1", title: "연결된 앱 및 서비스", line: "구글 캘린더 · 기기 캘린더 · 마이크로소프트 365", planId: "p-preview", apps: ["구글 캘린더", "기기 캘린더", "마이크로소프트 365"] };
const SUGGEST: RestCard = { kind: "suggestions", id: "rs1", title: "끌리는 걸 하나 골라 보세요.", line: "", items: [{ emoji: "🧾", label: "이번 달 부가세 신고 준비하기" }, { emoji: "📦", label: "거래처 세 곳에 납품 일정 묻기" }, { emoji: "📣", label: "주말 할인 소식을 인스타그램에 올리기 — 사진은 지난주에 찍은 것으로" }, { emoji: "✨", label: "미니앱 새로 만들기" }] };
const WAIT = { state: "waiting" } as const;
/* 줄 단추 실패 장면(?rows=1) — 서류 표 체크리스트(음식점 · 카페 영업신고 — 2026-12-13 운영에서 [있어요] 실패가 화면 밖 카드 끝에 뜬 카드) · 연결 카드 목록(줄마다 [연결하기]) · 선택지 · 로그인 소셜 단추.
 * 서류 · 연결은 서버 답을 화면 규칙이 가로채 실패로 준다, 선택지 · 소셜은 여기서 늘 실패. 글은 lib/talk/card-fixture-samples.json rows.
 * 화면 규칙 scripts/ui-rules.d/row-action-feedback.mjs · 규칙 시험 scripts/rule-row-action-feedback.test.ts */
const ROWS_FOOD = requirements().find((entry) => entry.id === "food.report");
const ROWS_DOCS = ROWS_FOOD ? requirementsCard(requirementBoard(ROWS_FOOD, "fx-rows", new Date("2026-12-13T03:00:00Z")), ROWS_FOOD) : null;
const ROWS_DOCS_CARD: TalkCard | null = ROWS_DOCS ? { kind: "documents", id: "fx-rows-docs", title: ROWS_DOCS.title, line: ROWS_DOCS.line, card: ROWS_DOCS } : null;
const ROWS_LINKS = CARD_SAMPLE.rows.connections as RestCard;
const ROWS_FAIL = async () => ({ ok: false as const, why: CARD_SAMPLE.rows.failed });
/* 생각하는 중 덩어리(?thinking=1) — 끝(접힘) · 멈춤 · 끝내지 못함 · 확인 기다림(승인 카드와 함께) · 도는 중. 글은 lib/talk/thinking-samples.json, 시각은 고정 값(머리 글 'N초'가 늘 같게) */
const T0 = 1_700_000_000_000;
const SCENES = SAMPLES.scenes.map((scene) => ({ ...scene, view: { key: `fx-${scene.fixture}`, state: scene.state as ThinkingState, startedAt: T0, ...("seconds" in scene && scene.seconds ? { endedAt: T0 + scene.seconds * 1000 } : {}), lines: scene.lines.map((text, index) => ({ text, at: T0 + index * 3_000 })) } satisfies ThinkingView }));

/* 줄바꿈 장면(?wrap=1) — 2026-12-10 점검 8차 3 · 4 · 14 · 17 의 글 그대로. 말풍선(대화와 같은 묶기 함수) · 비교 카드 줄 · 모두 보기 목록. 화면 규칙 scripts/ui-rules.d/line-break-binding.mjs 가 폭을 바꿔 가며 줄 첫머리 · 끝을 잰다 */
const WRAP_BUBBLES = [
  "네일숍 창업을 준비 중이시군요. 건너뛰셔도 돼요.\n\n1. 어떤 형태로 하실 생각인가요? (혼자 운영하는 작은 샵 · 직원과 함께 하는 샵 · 집이나 방문 출장)\n2. 손님은 누가 될까요? (근처 주민 · 직장인 · 특별한 날 찾는 손님)",
  "1. 어떤 방식으로 운영하실 건가요? (강사가 이끄는 수업 · 회원끼리 모여 말하는 자유 스터디 · 외국인 튜터와 하는 소그룹)",
  "울산 지역 보증 대출은 울산신용보증재단(052-289-2300)에서 알아볼 수 있어요. 신용보증재단중앙회 재단 현황 기준이에요.",
  "최신 공고는 소상공인정책자금 사이트(1533-0100)에서 확인하세요. 예산이 다 나가면 마감되고, 금리는 분기마다 바뀌어요.",
  /* 2026-12-10 점검 9차 2 · 6 · 17 · 20 — 8차의 WORD JOINER 를 넣고도 iOS 앱에서 '(' 가 줄 끝에 남은 글 그대로 */
  "중고 명품 가방 온라인 판매를 생각하고 계시군요. 건너뛰셔도 돼요.\n\n1. 어떤 손님에게 팔고 싶으세요? (명품 좋아하는 20~30대 · 가성비 찾는 중고 구매자 · 선물용으로 찾는 직장인)\n2. 어디서 팔고 싶으세요? (스마트스토어 · 인스타그램 · 중고 거래 앱)",
  "직접 구운 쿠키를 온라인으로 팔고 싶으시군요. 건너뛰셔도 돼요.\n\n1. 어떤 손님에게 팔고 싶으세요? (선물 찾는 20~30대 · 아이 간식 찾는 가족 · 카페나 가게 납품)\n2. 어디서 팔고 싶으세요? (스마트스토어 · 인스타그램 · 지인과 동네 주문)",
  "울산 카페 창업이면 아래 자금이 맞아 보여요. 금리는 2026년 4분기 기준이고, 소상공인시장진흥공단 안내 기준이에요.\n\n- 일반경영안정자금: 업력과 상관없이 소상공인이면 신청할 수 있어요. 한도는 7천만 원(5년, 거치 2년)이고 금리는 연 4.72%예요.\n- 청년고용연계자금: 업력 3년 미만이고 만 39세 이하 청년 대표라면 맞아요. 한도는 7천만 원(5년)이고 금리는 연 4.12%예요.\n- 신용취약소상공인자금: 신용평점 839점 이하이고 신용관리 교육을 이수한 경우예요. 한도는 3천만 원(5년)이고 금리는 연 5.72%예요.",
  "네, 간이과세자도 세금계산서를 발행할 수 있는 경우가 있어요. 직전 연도 공급대가(매출) 합계가 4,800만 원 이상이면 발행해요.",
  /* 2026-12-10 점검 10차 17 · 22 — 빈칸 없는 낱말 안에서 줄이 바뀐 글 그대로('4.72%' / '예요' · '7천만' / '원,' · "'" / '어벤져스:'). 14('226,' / '400원(')는 아래 비교 카드 첫 줄 */
  "울산 카페는 소상공인 정책자금 중 아래 두 가지가 먼저 맞아요. 금리는 2026년 4분기 기준(10월 10일부터 적용)이에요.\n\n1. 일반경영안정자금: 업력과 상관없이 소상공인이 받을 수 있어요. 한도는 7천만 원, 5년(거치 2년), 금리는 연 4.72%예요. 은행에서 대출받는 방식이에요.\n2. 청년고용연계자금: 업력 3년 미만이고 대표가 만 39세 이하인 청년이면 받을 수 있어요. 한도는 7천만 원, 5년, 금리는 연 4.12%예요.",
  "이번 주말(12~13일)에 새로 개봉하는 영화는 검색에서 확실히 확인하지 못했어요. 12월 개봉작을 정리한 기사 기준으로는 '어벤져스: 둠스데이'와 '듄: 파트 3'가 12월 16일 개봉을 앞두고 있다고 해요. 이 두 편은 이번 주말이 아니라 다음 주 개봉이에요.",
  /* 2026-12-10 점검 11차 — 숫자 앞 짧은 말이 줄 끝에 홀로('신용평점' / '839점' · '만' / '39세') · 날짜가 갈림('2027년 6월' / '30일(수)' · '5월 1일~5월' / '31일') */
  "청년고용연계자금은 대표가 만 39세 이하여야 하고, 신용취약소상공인자금은 신용평점 839점 이하일 때 신청할 수 있어요. 올해 접수는 2027년 6월 30일(수)까지예요.",
  "종합소득세 신고 기간은 5월 1일~5월 31일이에요. 성실신고확인 대상이면 6월 30일까지예요.",
  /* 2026-12-10 점검 12 · 13차 — 셈 말이 갈림('세' / '곳이 같아요.') · 꺾쇠 제목이 갈림('<프레디의' / '피자가게 2>') · 짧은 괄호가 갈림('(관납료' / '포함)' · '(수도권' / '일부)' · '(신용평점 839점' / ' 이하)이' — 빈칸으로 시작하는 줄) */
  "가장 저렴한 값은 월 88,000원이고, 세 곳이 같아요. 상담해 보고 맞는 곳으로 고르시면 돼요. 후기는 아직 거의 없어요.",
  "가장 저렴한 값은 1년 240,000원이고, 세 곳이 같아요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요.",
  "박스오피스 기사에는 <주토피아 2>, <국보>, <세계의 주인>, <프레디의 피자가게 2>가 올라 있어요. 가족이나 친구와 보기엔 <주토피아 2>, 묵직한 드라마를 원하면 <국보>, 가볍게 긴장감을 즐기려면 <프레디의 피자가게 2>가 맞아요.",
  "가장 저렴한 곳은 합계 90,000원(관납료 포함)인 상표맨 기본형이에요.",
  "가장 저렴한 곳은 수수료 240,900원(공과금 155,000원 별도)인 헬프미 주식회사 법인설립 (일반 업종)이에요.",
  "주의할 점: 등록면허세 같은 공과금은 대행 수수료와 따로예요. 자본금에 따라 공과금이 달라지고, 본점이 과밀억제권역(수도권 일부)에 있으면 등록면허세가 더 붙을 수 있어요. 부가세가 따로인지 확인하세요.",
  "- 신용취약소상공인자금: 신용관리 교육을 이수한 중·저신용 소상공인(신용평점 839점 이하)이 대상이에요.\n한도는 3천만 원(5년)이고\n금리는 연 5.72%예요.",  /* 2026-12-10 점검 14차 17 · 22 · 5 — 숫자와 단위가 갈림('7천만' / '원(5년)이에요.') · 따옴표 제목이 갈림('‘어벤져스:' / '둠스데이’가') · '/'로 시작하는 줄('/ 세금계산서를 발행해요') */
  "울산에서 카페를 준비 중이시군요. 소상공인시장진흥공단 안내 기준으로, 받을 수 있는 자금은 아래 세 가지예요. 금리는 2026년 4분기 기준이에요.\n\n1. 일반경영안정자금: 업력과 상관없이 소상공인이 대상이고, 한도는 7천만 원(5년, 거치 2년)이에요. 금리는 연 4.72%예요.\n2. 청년고용연계자금: 업력 3년 미만의 만 39세 이하 대표가 대상이고, 한도는 7천만 원(5년)이에요. 금리는 연 4.12%예요.\n3. 신용취약소상공인자금: 신용평점 839점 이하이고 신용관리 교육을 이수한 분이 대상이에요. 한도는 3천만 원(5년, 거치 2년)이고, 금리는 연 5.72%예요.",
  "이번 주말(12월 12~13일)에는 새로 나온 대작이 없고, 대작은 다음 주에 나와요. 12월 16일에 ‘듄: 파트 3’와 ‘어벤져스: 둠스데이’가 개봉해요. 영화 기사와 12월 개봉작 목록을 보고 정리했어요.",
  "어떤 경우인지 알려 주시면 더 좁혀 드릴게요.\n\n1. 일감을 받는 곳: 한 곳 / 여러 곳\n2. 돈을 받는 방식: 3.3%를 떼고 받아요 / 세금계산서를 발행해요 / 아직 잘 몰라요",
  /* 2026-12-10 점검 15차 18 — 빈칸으로 시작하는 줄(' 포함, 공과금 155,000원') · 긴 괄호 무리 안 '부가세 포함' 갈림. 쉼표로 가른 긴 괄호 무리 셋을 더해 잰다 */
  "주식회사 설립 값을 공개한 곳은 헬프미 한 곳(수수료 240,900원, 부가세 포함, 공과금 155,000원 별도)이에요.",
  "가장 저렴한 곳은 법무통(수수료 99,000원, 부가세 별도, 공과금 155,000원 별도, 등기 대행 포함)이에요.",
  "상표 출원은 마크인포(관납료 62,000원, 부가세 포함, 수수료 99,000원 별도)가 가장 저렴해요.",
  "월 임대료가 같은 곳은 공유오피스 두 곳(보증금 없음, 관리비 포함, 주차 별도)이에요.",
  /* 2026-12-10 점검 17차 13 · 19 — 여는 괄호로 시작하는 줄('(수도권 일부)에 있으면…') · 나눠 쓴 한 금액 갈림('올린 값 11만' / '2,500원)') */
  "주의할 점: 등록면허세 같은 공과금은 대행 수수료와 따로예요. 자본금에 따라 공과금이 달라지고, 본점이 과밀억제권역(수도권 일부)에 있으면 등록면허세가 더 붙을 수 있어요. 부가세가 따로인지 확인하세요.",
  "가장 저렴한 곳은 약 123,750원(부가세 포함 · 부가세 전 112,500원)인 플로우웍스 라이트(텍스트형)예요.",
  "한도는 1억 2천만 원이고, 첫 달은 3천 500원만 내면 돼요. 올린 값은 18만 7,500원이에요.",
];
/* 12 · 13차 7: 픽 이유가 '…가장' / '많아요(9개)'로 — 마지막 낱말이 홀로 둘째 줄에 */
const WRAP_COMPARE_PICK: TalkCompare = {
  emoji: "🧾", title: "대구 수성구 세무 기장료 가격", line: "월 기장료 · 5곳 · 저렴한 순", columns: ["", ""], rows: [],
  items: [
    { name: "세무법인 아성 대구지점(강다영 세무사)", sub: "월 77,000원", source: "findsemusa.com", url: "https://findsemusa.example/a", pick: "값이 같은 곳 중 후기가 가장 많아요(9개)", reviews: 9 },
    { name: "알파세무회계(권영은 세무사)", sub: "월 77,000원", source: "findsemusa.com", url: "https://findsemusa.example/b", reviews: 2 },
    /* 12 · 13차 10 · 12: 카드 줄이 '… · 월' / '결제 40,000원'으로(위 카드에서는 넷째 줄이라 모두 보기에만 있다 — 카드에 보이게 여기 셋째 줄에도) */
    { name: "코워크시티 서울 강남구청 직영점", sub: "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원", source: "coworkcity.co.kr", url: "https://coworkcity.example/g", reviews: 0 },
  ],
};
const WRAP_COMPARE: TalkCompare = {
  emoji: "™️", title: "상표 출원 비용 가격", line: "출원 비용 · 5곳 · 7가지", columns: ["", ""], rows: [],
  items: [
    /* 9차 14: 모두 보기 줄에서 '226,400원(' 이 줄 끝에 — 카드에 보이게 맨 앞에 둔다 */
    { name: "마크인포 조사출원", sub: "문자상표 총 149,400원 · 복합상표 총 226,400원(관납료 · 부가세 포함)", source: "markinfo.kr", url: "https://markinfo.example/d" },
    { name: "마크인포 복합상표", sub: "복합상표 총 226,400원(관납료 · 부가세 포함)", source: "markinfo.co.kr", url: "https://markinfo.example/a" },
    { name: "크몽 지난 거래 기준 시세", sub: "최저 3만 원 수준 · 평균 12만 원 정도 · 최고 24만 원 이상", source: "kmong.com", url: "https://kmong.example/b" },
    { name: "특허법인 한 분류 출원(관납료 별도)", sub: "1분류 출원 대리 수수료 150,000원(부가세 별도) · 등록 성공 보수 별도", source: "patent.example", url: "https://patent.example/c" },
    /* 11차: '월 결제' / '40,000원' · '(공과금' / '155,000원 별도)' */
    { name: "코워크시티 판교 직영점", sub: "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원", source: "coworkcity.co.kr", url: "https://coworkcity.example/p" },
    { name: "헬프미 법인설립", sub: "수수료 240,900원(공과금 155,000원 별도)", source: "help-me.kr", url: "https://helpme.example/c" },
  ],
};

/*
 * 서명 요청 카드(자체 서명 링크 — lib/sign-link/tool.ts 와 같은 모양 · 지어낸 문서 · 이름) — 만들기 전 · 만든 뒤(기다림) · 열어 봄 · 서명 끝 · 문자 보내기(승인 카드 틀).
 * onSave 를 주지 않아 상태를 읽거나 보내지 않는다. 상태는 제목 옆 작은 표인지 화면 규칙 scripts/ui-rules.d/card-text-plain.mjs 가 잰다
 */
/*
 * 카드 종류 장면(data/talk/card-text.json kinds) — 다른 장면이 없던 종류를 대화와 같은 TalkCardView 로(자료는 lib/talk/card-fixture-samples.json kinds — 한글 글은 자료 파일에만).
 * live: false 는 지난 카드(접힌 한 줄). 서버에 묻는 카드는 장면 자료를 먼저 넣어 두어(./prime.ts primeKindScenes) 서버가 어떤 답을 해도 그 자리 그대로 그린다
 */
const KIND_SCENES = CARD_SAMPLE.kinds as unknown as KindScene[];
primeKindScenes(KIND_SCENES);
const SIGN = CARD_SAMPLE.sign as TalkOutboundCard;
const SIGNS: [string, TalkOutboundCard][] = [
  ["sign-ask", SIGN],
  ["sign-waiting", { ...SIGN, id: "fx-sign-2", chosen: "approve", live: "fx", state: "waiting" }],
  ["sign-opened", { ...SIGN, id: "fx-sign-3", chosen: "approve", live: "fx", state: "waiting", opened: true }],
  ["sign-signed", { ...SIGN, id: "fx-sign-4", chosen: "approve", live: "fx", state: "signed", opened: true, ended: true }],
  ["text-ask", CARD_SAMPLE.text as TalkOutboundCard],
];

/* /plan 화면과 같은 바깥 표식(app/plan/layout.tsx 의 plan-ui · 테마) — 없으면 globals.css 의 사이트 전역 단추 정규화(모서리 · 굵기 !important)가 카드 단추를 덮는다 */
export default function TalkCardsFixture() {
  /* 만료 카드 [다시 열기]가 보낸 손님 말 — 대화의 send 대신 여기 붙인다(PR 검사가 세 번 눌러 하나인지 센다) */
  const [said, setSaid] = useState<string[]>([]);
  /* 잠긴 앱 화면은 ?lock=1 일 때만(화면 전체를 덮는다) */
  const [lock, setLock] = useState(false);
  const [restSaid, setRestSaid] = useState<string[]>([]);
  // 지역 고르기 카드가 보낸 말 — 화면 규칙(scripts/ui-rules.d/region-pick.mjs)이 누른 줄과 같은 글인지 읽는다
  const [regionSaid, setRegionSaid] = useState<string[]>([]);
  // ?status=1 — 일하는 중 장면(머리줄에는 이름 알약만 · 진행 글 없음 — scripts/ui-rules.d/head-button-look.mjs · status-line-readable.mjs)
  const [status, setStatus] = useState(false);
  // ?thinking=1 — 대화 안 '생각하는 중' 덩어리 다섯 상태(scripts/ui-rules.d/thinking-in-chat.mjs · status-line-readable.mjs)
  const [thinking, setThinking] = useState(false);
  // ?handover=1 — 넘겨받기 전체 화면(scripts/ui-rules.d/card-readable.mjs)
  const [handover, setHandover] = useState(false);
  // ?wrap=1 — 줄바꿈 장면(scripts/ui-rules.d/line-break-binding.mjs)
  const [wrap, setWrap] = useState(false);
  // ?shot=1 — 사진용 입력창(대화 화면과 같은 dock 모양 · 동작 없음)
  const [shot, setShot] = useState(false);
  // ?chat=1 — 사진용 보통 대화(말풍선 여러 개 + 금액 · 가짜 글)
  const [chat, setChat] = useState(false);
  // ?rows=1 — 줄 단추 실패 장면(scripts/ui-rules.d/row-action-feedback.mjs)
  const [rows, setRows] = useState(false);
  useEffect(() => { const query = new URLSearchParams(window.location.search); setWrap(query.get("wrap") === "1"); setLock(query.get("lock") === "1"); setStatus(query.get("status") === "1"); setThinking(query.get("thinking") === "1"); setHandover(query.get("handover") === "1"); setShot(query.get("shot") === "1"); setChat(query.get("chat") === "1"); setRows(query.get("rows") === "1"); }, []);
  return <div className={`plan-ui ${theme.theme}`} data-workspace-theme="light" data-talk-cards-preview><style>{"body:has([data-talk-cards-preview]) .support-chat-widget { display: none; }"}</style><TalkFrame title="대화 카드 확인" state="thread" working={status}>
    <div className={styles.stage}><div className={styles.room}><div className={styles.thread} data-talk-thread>
      <div className={styles.lines}>
        <div className={styles.mine}><p className={styles.me} data-talk-message="user">홍대점에 예약 문의 보내 줘</p></div>
        <div className={styles.turn} data-talk-message="assistant"><p className={styles.ai}>네, 맡을게요. 문의를 채우고 보내기 전에 여쭤볼게요.</p></div>
        {rows && <>
          {ROWS_DOCS_CARD && <div className={styles.turn} data-rows-fixture="documents"><TalkCardView {...ours} card={ROWS_DOCS_CARD} /></div>}
          <div className={styles.turn} data-rows-fixture="connections"><TalkRestCard card={ROWS_LINKS} state={WAIT} onSay={none} /></div>
          <div className={styles.turn} data-rows-fixture="choice"><AgentChoiceCard view={CHOICE} onChoose={ROWS_FAIL} /></div>
          <div className={styles.turn} data-rows-fixture="vault-socials"><AgentVaultLoginCard site="shop.example.com" socials={CARD_SAMPLE.rows.socials} onSocial={ROWS_FAIL} onSave={pending} /></div>
        </>}
        {chat && <>
          <div className={styles.mine} data-side="me" data-chat-fixture=""><p className={styles.me} data-talk-message="user">성수동에서 작은 카페 열려고 해요</p></div>
          <div className={styles.turn} data-side="ai" data-talk-message="assistant"><p className={styles.ai}>성수동 카페 준비 중이시군요. 건너뛰셔도 돼요.</p><p className={styles.ai}>{boundText("1. 자리는 몇 평쯤 생각하세요?\n2. 혼자 하실 건가요, 직원과 함께 하실 건가요?", "bubble")}</p></div>
          <div className={styles.mine} data-side="me"><p className={styles.me} data-talk-message="user">15평, 혼자요</p></div>
          <div className={styles.mine} data-side="me"><p className={styles.me} data-talk-message="user">보증금은 얼마 정도 들어요?</p></div>
          <div className={styles.turn} data-side="ai" data-talk-message="assistant" data-chat-money=""><p className={styles.ai}>{boundText("성수동 15평 1층 상가는 보증금 3,000만~5,000만 원, 월세 250만~350만 원 정도예요. 2026년 4분기 매물 기준이에요.", "bubble")}</p><p className={styles.ai}>{boundText("권리금이 붙는 자리가 많아서, 처음 돈은 인테리어까지 합쳐 약 9,000만 원으로 잡아 두면 좋아요.", "bubble")}</p></div>
          <div className={styles.mine} data-side="me"><p className={styles.me} data-talk-message="user">세무사도 알아봐 줘</p></div>
          <div className={styles.turn} data-side="ai" data-talk-message="assistant"><p className={styles.ai}>네, 근처 세무사 기장료를 찾아볼게요.</p></div>
        </>}
        {wrap && <div data-wrap-fixture="">
          {WRAP_BUBBLES.map((text, index) => <div key={index} className={styles.turn} data-wrap-bubble={index}><p className={styles.ai} data-talk-bubble="">{boundText(text, "bubble")}</p></div>)}
          <div className={styles.turn} data-wrap-compare=""><div className={styles.run} data-talk-card="compare"><TalkCompareCard compare={WRAP_COMPARE} /></div></div>
          <div className={styles.turn} data-wrap-compare=""><div className={styles.run} data-talk-card="compare"><TalkCompareCard compare={WRAP_COMPARE_PICK} /></div></div>
        </div>}
        {thinking && <>
          <div className={styles.mine}><p className={styles.me} data-talk-message="user">{SAMPLES.ask}</p></div>
          {SCENES.map((scene) => <div key={scene.fixture} className={styles.turn} data-thinking-fixture={scene.fixture}><TalkThinkingBlock view={scene.view} />{"reply" in scene && scene.reply ? <p className={styles.ai}>{scene.reply}</p> : null}{"approval" in scene && scene.approval ? <AgentApprovalCard view={VIEW} questionClassName={styles.ai} onAnswer={pending} /> : null}</div>)}
        </>}
        {/* 신청 카드(사무실 — 날짜 칸이 있는 신청서). 2026-12-10 점검 6차: 375px 에서 시작일 칸이 시트 밖으로 넘쳤다 — scripts/ui-rules.d/date-fields-fit.mjs 가 열어 잰다 */}
        <div className={styles.turn} data-card-fixture="apply-office"><TalkApply card={applyCard("fixture-apply-office", "office", { region: "서울 성수동", industry: "카페", officeType: "address" })} /></div>
        {/* 4-1 승인 카드 — 답 기다릴 때 · 답한 뒤(거절 · 승인 둘 다 — 단추 네 칸) */}
        <div className={styles.turn} data-card-fixture="approval-waiting"><AgentApprovalCard view={VIEW} questionClassName={styles.ai} onAnswer={pending} /></div>
        <div className={styles.turn} data-card-fixture="approval-answered"><AgentApprovalCard view={VIEW} chosen="decline" questionClassName={styles.ai} /></div>
        <div className={styles.mine}><p className={styles.me} data-talk-message="user">{approvalSaid(VIEW.verb, "decline")}</p></div>
        <div className={styles.turn} data-card-fixture="approval-approved"><AgentApprovalCard view={VIEW} chosen="approve" questionClassName={styles.ai} /></div>
        <div className={styles.mine}><p className={styles.me} data-talk-message="user">{approvalSaid(VIEW.verb, "approve")}</p></div>
        {/* 4-2 선택지 카드 — 고르기 전 · 고른 뒤 */}
        <div className={styles.turn} data-card-fixture="choice-waiting"><AgentChoiceCard view={CHOICE} onChoose={pending} /></div>
        <div className={styles.turn} data-card-fixture="choice-answered"><AgentChoiceCard view={CHOICE} chosen="o2" /></div>
        <div className={styles.mine}><p className={styles.me} data-talk-message="user">홍대점 안내</p></div>
        {/* 4-3 서버 브라우저 카드 — 넘겨받는 중 · 끝(만료) */}
        <div className={styles.turn} data-card-fixture="browser-live"><AgentBrowserCard title="주문 폼 입력" emoji="📝" line={HANDOVER_LINE} thumb={THUMB} since={Date.now() - 65_000} onOpen={() => undefined} questionClassName={styles.ai} /></div>
        <div className={styles.turn} data-card-fixture="browser-expired"><AgentBrowserCard title="사업자등록 신청" emoji="📝" line="여기서 로그인해 주세요. 로그인하면 이어서 할게요" thumb={THUMB} expired onReopen={() => setSaid((list) => [...list, BROWSER_REOPEN_SAID])} reopened={said.length > 0} /></div>
        <div className={styles.turn} data-card-fixture="browser-ended"><AgentBrowserCard title={VIEW.title} emoji="🛒" line={HANDOVER_LINE} expired ended="done" /></div>
        {said.map((text, index) => <div key={index} className={styles.mine}><p className={styles.me} data-talk-message="user" data-reopen-said="">{text}</p></div>)}
        {/* 12-10 · 12-13 · 12-1 금고형 로그인 카드 — 대체된 옛 카드 · 펼침(대기) · 접힘 · 답한 뒤. 시험 사이트 · 저장은 가짜(어디에도 보내지 않는다) */}
        <div className={styles.turn} data-card-fixture="vault-login-superseded"><AgentVaultLoginCard site="the-internet.herokuapp.com" state="superseded" /></div>
        <div className={styles.turn} data-card-fixture="vault-login-pending"><AgentVaultLoginCard site="the-internet.herokuapp.com" onSave={pending} /></div>
        <div className={styles.turn} data-card-fixture="vault-login-folded"><AgentVaultLoginCard site="the-internet.herokuapp.com" defaultFolded onSave={pending} /></div>
        <div className={styles.turn} data-card-fixture="vault-login-saved"><AgentVaultLoginCard site="the-internet.herokuapp.com" state="saved" /><p className={styles.ai}>로그인 정보를 확인했어요. 바로 로그인해 볼게요.</p></div>
        {/* 보낸 뒤(사이트가 받아 준 뒤에 저장) · 틀려서 다시 뜬 카드(까닭 한 줄 + 방금 넣은 아이디, 비밀번호는 비움) — lib/agent/vault-login/trial.ts · login-watch.ts */}
        <div className={styles.turn} data-card-fixture="vault-login-sent"><AgentVaultLoginCard site="the-internet.herokuapp.com" state="sent" /></div>
        <div className={styles.turn} data-card-fixture="vault-login-retry"><AgentVaultLoginCard site="the-internet.herokuapp.com" notice={failLine("login_wrong")} defaultUsername="tomsmith" onSave={pending} /></div>
        {/* 우리에게만 있는 카드 — 사업계획서 만들기(승인 카드 부품) · 결과물 · 본인확인 · 보기 칩 · 다시 들어왔을 때 줄 */}
        <div className={styles.turn} data-card-fixture="plan-confirm"><TalkCardView {...ours} card={{ kind: "confirm-plan", id: "c1", planId: "p-preview", title: "사업계획서", line: "지금까지 정한 내용으로 만들어요.", revision: 1 }} /></div>
        <div className={styles.turn} data-card-fixture="plan-offer"><TalkCardView {...ours} card={CARD_SAMPLE.planOffer as TalkCard} /></div>
        <div className={styles.turn} data-card-fixture="result"><TalkCardView {...ours} card={{ kind: "result", id: "r1", planId: "p-preview", what: "plan", title: "사업계획서", line: "", href: "/plan/document?planId=p-preview" }} /></div>
        <div className={styles.turn} data-card-fixture="identity"><AgentIdentityCard app="정부24" onSaved={none} onSkip={none} /></div>
        <div className={styles.chips} data-side="ai" data-card-fixture="chips"><button type="button" className={styles.chip}>강남점</button><button type="button" className={styles.chip}>홍대점</button><button type="button" className={styles.chip}>이어서 해 줘</button></div>
        <div className={styles.resume} data-side="ai" data-card-fixture="resume"><p><span>여기까지 했어요</span>사업 내용을 적어 뒀어요. 다음은 <b>사업계획서 만들기</b>예요.</p><TalkPill onClick={none}>사업계획서 만들기</TalkPill></div>
        {/* 비교 카드 — 맡긴 일의 결과(작업 서버 자료로 만든 카드) → 다음 말풍선이 요약. 단추 실측 규칙(⑰)과 따로 ⑲ 가 잰다 */}
        <div className={styles.mine}><p className={styles.me} data-talk-message="user">생수 2L 12개 최저가 찾아 줘</p></div>
        <div className={styles.turn} data-compare-fixture=""><div className={styles.run} data-talk-card="compare"><TalkCompareCard compare={COMPARE} /></div>
          <p className={styles.ai}>가장 싼 건 가람 생수 무라벨 5,840원이에요.</p></div>
        {/* 결과 표 카드(엔진이 결과 글에서 만든 표) — 화면 규칙 scripts/ui-rules.d/card-readable.mjs */}
        {RESULT_TABLE ? <div className={styles.turn} data-table-fixture="result"><div className={styles.run} data-talk-card="compare"><TalkCompareCard compare={RESULT_TABLE.compare} /></div></div> : null}
        {/* 대화 카드 나머지 — 금고 로그인(대기 · 대체됨 · 답함) · 인증 코드 · 결제 카드 · 연결 · 제안(고르기 전 · 고른 뒤) · 중단됨 · 사진 없는 비교 줄 · 잠긴 앱 화면. 화면 규칙 ㉒ 이 잰다 */}
        <div className={styles.turn} data-rest-fixture="login-superseded"><TalkRestCard card={{ ...LOGIN, id: "rl0" }} state={{ state: "superseded" }} onSay={none} /></div>
        <div className={styles.turn} data-rest-fixture="login-waiting"><TalkRestCard card={LOGIN} state={WAIT} onSay={(text) => setRestSaid((list) => [...list, text])} /></div>
        {restSaid.map((text, index) => <div key={index} className={styles.mine}><p className={styles.me} data-talk-message="user" data-rest-said="">{text}</p></div>)}
        <div className={styles.turn} data-rest-fixture="login-answered"><TalkRestCard card={{ ...LOGIN, id: "rl2" }} state={{ state: "answered", said: REST_SAID.login }} onSay={none} /><p className={styles.ai}>로그인 화면을 넘겨 드릴게요.</p></div>
        <div className={styles.turn} data-rest-fixture="otp-waiting"><TalkRestCard card={OTP} state={WAIT} onSay={none} /></div>
        <div className={styles.turn} data-rest-fixture="payment-waiting"><TalkRestCard card={PAY} state={WAIT} onSay={none} /></div>
        <div className={styles.turn} data-rest-fixture="connections"><TalkRestCard card={LINKS} state={WAIT} onSay={none} /></div>
        <div className={styles.turn} data-rest-fixture="suggestions-waiting"><TalkRestCard card={SUGGEST} state={WAIT} onSay={(text) => setRestSaid((list) => [...list, text])} /></div>
        <div className={styles.turn} data-rest-fixture="suggestions-answered"><TalkRestCard card={{ ...SUGGEST, id: "rs2" }} state={{ state: "answered", said: "거래처 세 곳에 납품 일정 묻기" }} onSay={none} /></div>
        <div className={styles.turn} data-rest-fixture="interrupted"><p className={styles.ai}>지난달 매출을 정리하면, 카드 매출이</p></div>
        {/* 믿을 수 있는 픽 — 후기 있음 · 후기 없음 · 같은 값 · 픽 없음. 카드 다음 말풍선은 코드가 쓰는 한 문장(픽이 있을 때만) */}
        {Object.entries(PICKS).map(([key, item]) => <div key={key} className={styles.turn} data-pick-fixture={key}><div className={styles.run} data-talk-card="compare"><TalkCompareCard compare={item.compare} /></div>{item.say && <p className={styles.ai} data-talk-bubble="">{boundText(item.say, "bubble")}</p>}</div>)}
        {SIGNS.map(([key, card]) => <div key={key} className={styles.turn} data-card-fixture={key}><TalkOutbound card={card} /></div>)}
        {KIND_SCENES.map((scene) => <div key={scene.key} className={styles.turn} data-kind-fixture={scene.key}><TalkCardView {...ours} {...(scene.card.kind === "region" ? { onSay: (text: string) => setRegionSaid((list) => [...list, text]) } : {})} live={scene.live !== false} onCall={none} card={scene.card} /></div>)}
        {regionSaid.map((text, index) => <div key={index} className={styles.mine}><p className={styles.me} data-talk-message="user" data-region-said="">{text}</p></div>)}
        <div className={styles.turn} data-rest-fixture="compare-nophoto"><div className={styles.run} data-talk-card="compare"><TalkCompareCard compare={{ ...COMPARE, rows: [], items: COMPARE.items.map(({ image: _image, ...item }) => item) }} /></div></div>
      </div>
    </div></div>
    {shot && <style>{"[data-talk-thread] > div > :is([data-kind-fixture], [data-card-fixture], [data-rest-fixture], [data-pick-fixture], [data-compare-fixture], [data-table-fixture]) { margin-top: 12px; }"}</style>}
    {shot && <div className={styles.dock}><form className={styles.composer} onSubmit={(event) => event.preventDefault()}><button type="button" className={styles.plus} aria-label="첨부"><Plus aria-hidden="true" /></button><textarea rows={1} aria-label="메시지" placeholder="무엇이든 물어보세요" readOnly /><button type="button" className={styles.mic} aria-label="음성"><Mic aria-hidden="true" /></button><button type="button" className={styles.send} aria-label="보내기"><ArrowUp aria-hidden="true" /></button></form></div>}
    </div>
    {lock && <div data-rest-fixture="app-lock"><AppLockScreen why="" onUnlock={none} /></div>}
    {handover && <AgentHandoverScreen {...HANDOVER} />}
  </TalkFrame></div>;
}
