"use client";

/*
 * 소개 화면 휴대폰 판 속 화면 — 자율 채팅(/plan/talk)을 진짜 휴대폰 한 대(375 × 812 · 아이폰 13 mini 논리 크기 — 값은 실측 표 intro/intro.phone.screen.*, 짐작)처럼 그린다(2026-12-05 사장님:
 * "메인화면에 목업데이터가 짤린상태로보여서 UI가 이상해, 화면을 억지로 넣은것같잖아 실제사용 화면이 아니라").
 *   예전에는 390 × 790 으로 찍은 그림을 판(212 × 460) 비율에 맞춰 잘라(object-fit: cover) 넣어 ☰ · ✎ 원이 반쯤 · 입력칸 모서리가 판 곡선에 먹혔다.
 *   이제는 화면을 375 × 812 그대로 그리고, 판 안쪽 화면 상자에 맞춰 통째로 줄인다(줄이는 값은 components/intro-site/intro-site.module.css .phone · .screen).
 *   위 50 은 상태 표시줄 · 아래 34 는 홈 막대 자리(안전 영역) — 그 사이 728 에 앱 화면이 놓인다. 손님 휴대폰과 같은 배치다.
 *   참고 소개 사이트 실측(저장소 밖 11 문서 4장 '모형 안'): 판 속은 상태 표시줄(9:41) · 머리줄 · 대화 · 입력창 · 아래 탭까지 실제 앱 화면 그대로 — 같은 짜임.
 *   실측이 없는 값(짐작): 화면 논리 크기 375 × 812 · 안전 영역 50 / 34(아이폰 13 mini) · 홈 막대 그림은 그리지 않음(실측에 없음) · 상태 표시줄 그림.
 * 앱 화면은 진짜 화면의 부품 · 값을 그대로 쓴다: 머리줄 TalkHead · 아래 탭 줄 TalkTabBar · 틀 frame.module.css · 말풍선 · 입력창 talk.module.css · 문서 카드 artifact-card.module.css.
 *   머리줄 가운데는 손님 화면처럼 비어 있다(눌리지 않는 단추 모양을 두지 않는다 — 기억이 켜진 계정도 프로필은 ☰ 메뉴 한 줄).
 * 대화는 내거는 예시 계획서(퇴근길 반찬가게)와 같은 가게 · 같은 숫자다(규칙 rule-sample-links 7). 고치면 요금 첫 타일의 그림도 다시 찍는다(scripts/preview/shoot-sample-media.mts — 안 찍으면 화면 점검이 막는다).
 *   영업신고 답은 확인된 자료(data/business-facts permit.food.banchan)의 값 그대로.
 * 운영자 미리보기가 어두운 테마여도 판 속은 늘 밝은 화면(손님이 보는 첫 화면 그림) — 진짜 틀의 어두운 테마 규칙을 phone-screen.module.css 가 되돌린다.
 * homepage · tasks 장면은 같은 대화의 앞 말(앞 장면의 결과물 카드)을 한 줄 더 보인다 — 진짜 대화는 이어져 있어 위가 비지 않는다(실측에 빈 칸 비율은 없음).
 * 그림 화면이라 통째로 inert · aria-hidden — 읽어 주는 글은 휴대폰 판(role="img")의 이름으로 준다.
 * 규칙 시험: scripts/ui-rules.d/intro-phone-fit.mjs(375 · 1440 — 장면 = 375 × 812 한 장 · 판 안쪽 화면 밖 · 둥근 모서리 · 글 잘림 없음) · scripts/ui-rules.d/head-button-look.mjs
 */
import type { CSSProperties } from "react";
import { ArrowUp, FileText, Plus } from "lucide-react";
import { TalkHead } from "../../app/plan/talk/TalkFrame";
import { TalkTabBar } from "../../app/plan/talk/TalkNav";
import frame from "../../app/plan/talk/frame.module.css";
import talk from "../../app/plan/talk/talk.module.css";
import card from "../../app/plan/talk/artifact-card.module.css";
import styles from "./phone-screen.module.css";
import INTRO_MEASURED from "../../lib/landing/intro-site-measured.json";

/**
 * 화면 논리 크기 · 안전 영역 · 상태 표시줄 시계 — 실측 표(lib/measured/registry.json intro/intro.phone.screen.*)의 사본에서 읽는다.
 * 모두 unmeasured(짐작 · 아이폰 13 mini 값)라 표에 이유와 함께 적어 두었다. CSS 는 아래 style 의 변수로 받는다(숫자를 CSS 에 따로 적지 않는다).
 */
const S = INTRO_MEASURED.intro.phone.screen;
export const PHONE_SCREEN = { width: S.width, height: S.height, top: S.safeTop, bottom: S.safeBottom } as const;
const SCREEN_VARS = { "--screen-w": S.width, "--screen-h": S.height, "--safe-top": S.safeTop, "--safe-bottom": S.safeBottom, "--clock-size": S.clock.fontSize, "--clock-weight": S.clock.fontWeight } as CSSProperties;

type Turn = { me: string } | { ai: string[]; doc?: string } | { chips: string[] };
/** before — 같은 대화에서 앞서 나눈 말(앞 장면의 결과물 카드). 진짜 대화는 이어져 있어 위가 비지 않는다 */
type Talk = { before?: Turn[]; ask: string; answer: Turn[] };

/** 할 일마다 대화 — 묻는 말(ask) 다음 답(answer). 열쇠는 components/home-prompt-sections.tsx TASKS 의 key */
export const PHONE_TALKS: Record<string, Talk> = {
  plan: {
    ask: "공덕역 근처에서 퇴근길 반찬가게를 하고 싶어요. 반찬 한 세트에 15,000원쯤 받으려고요.",
    answer: [
      { ai: ["좋아요. 퇴근길 반찬가게로 정리할게요.", "재료비를 6,000원으로 잡으면 부가세까지 빼고 한 세트에 7,636원이 남아요. 월세처럼 매달 나갈 돈을 알려 주시면 본전이 되는 판매량까지 계산할게요."] },
      { me: "모두 합쳐 200만 원쯤이에요." },
      { ai: ["하루 11세트(한 달 262세트)부터 남는 돈이 생겨요. 이 숫자로 사업계획서를 썼어요."], doc: "사업계획서" },
    ],
  },
  permit: {
    ask: "반찬가게는 무슨 신고를 해요?",
    answer: [
      { ai: ["직접 만든 반찬을 가게에서 파는 영업은 '즉석판매제조·가공업'으로 신고해요.", "신고 전에 식품위생교육 6시간을 먼저 받고, 가게가 있는 시·군·구청에 신고해요. 수수료는 방문 28,000원, 인터넷 25,200원이에요.", "만들 반찬이 여기에 해당하는지는 구청 위생 담당 부서에 먼저 확인해 보세요."] },
      { chips: ["위생교육은 어디서 받아요?", "신고할 때 뭘 내요?"] },
    ],
  },
  homepage: {
    before: [{ ai: ["이 숫자로 사업계획서를 썼어요."], doc: "사업계획서" }],
    ask: "가게 홈페이지도 만들 수 있어요?",
    answer: [
      { ai: ["네. 계획서에 정리한 가게 이름 · 반찬 메뉴 · 영업시간으로 홈페이지 초안을 만들어요.", "초안을 보고 고치고 공개하는 것까지 무료예요. 따로 주소를 사지 않아도 무료 주소로 바로 열려요."] },
      { chips: ["초안 보여 줘", "가게 이름부터 정할래요"] },
    ],
  },
  tasks: {
    before: [{ ai: ["가게 이름 · 메뉴 · 영업시간으로 홈페이지 초안을 만들었어요."], doc: "홈페이지 초안" }],
    ask: "문 열기 전에 뭐부터 해야 해요?",
    answer: [
      { ai: ["문 열 때까지 할 일을 순서대로 정리했어요. 지금은 1번부터 하면 돼요.", "1. 팔 반찬과 가격 정하기\n2. 위생교육 받고 영업신고\n3. 사업자등록\n4. 첫 손님 모으기"], doc: "시작 준비" },
    ],
  },
};

function TurnView({ turn }: { turn: Turn }) {
  if ("me" in turn) return <div className={talk.mine} data-side="me"><p className={talk.me} data-talk-message="user" data-talk-bubble="">{turn.me}</p></div>;
  // 칩은 말풍선과 다른 밝은 칩 색(lib/look/ours.json toss --tl-chip-*) — 말풍선용 어두운 테마 회색 되돌리기(.gray)를 달지 않는다(규칙 rule-toss-look 7 · 화면 intro-phone-fit)
  if ("chips" in turn) return <div className={talk.chips} data-side="ai" data-talk-choices="">{turn.chips.map((text) => <button key={text} type="button" className={talk.chip} tabIndex={-1}>{text}</button>)}</div>;
  return <div className={talk.turn} data-side="ai" data-talk-message="assistant">
    {turn.ai.map((text) => <p key={text} className={`${talk.ai} ${styles.gray}`} data-talk-bubble="">{text}</p>)}
    {turn.doc && <a href="#intro" className={card.card} tabIndex={-1} data-artifact-card="document">
      <span className={card.icon} aria-hidden="true"><FileText className={card.fileIcon} strokeWidth={1.6} /></span>
      <b className={card.title}>{turn.doc}</b>
      <svg className={card.chevron} viewBox="0 0 4 6" aria-hidden="true"><path d="M.6.6 3.4 3 .6 5.4" /></svg>
    </a>}
  </div>;
}

/** 휴대폰 한 대의 화면 — className 으로 바깥(판)이 자리 · 줄이는 값을 준다. step "ask" 는 묻는 말 + 답을 쓰는 중(점 셋) */
export function PhoneScreen({ task, step, on, className }: { task: string; step: "ask" | "answer"; on: boolean; className?: string }) {
  const said = PHONE_TALKS[task];
  if (!said) return null;
  const chips = step === "answer" && said.answer.some((turn) => "chips" in turn);
  return <div className={className ? `${styles.screen} ${className}` : styles.screen} data-on={on || undefined} data-intro-screen={task} data-screen-size={`${PHONE_SCREEN.width}x${PHONE_SCREEN.height}`} style={SCREEN_VARS} aria-hidden="true" inert>
    <StatusBar />
    <div className={styles.app}>
      {/* 진짜 틀의 .page 를 빌려 쓰지만 문서의 main 이 아니다(첫 화면에 main 이 둘이 되지 않게) */}
      <div className={`${frame.page} ${styles.page}`} data-talk="thread" data-talk-frame="" data-screen-bg="white">
        <div className={frame.body}>
          <div className={talk.stage}>
            <div className={talk.room}>
              <div className={talk.thread} data-phone-part="thread">
                <div className={talk.lines}>
                  <p className={`${talk.when} ${styles.when}`}>오늘 오전 10:00</p>
                  {(said.before ?? []).map((turn, index) => <TurnView key={`before-${index}`} turn={turn} />)}
                  <TurnView turn={{ me: said.ask }} />
                  {step === "ask"
                    ? <div className={talk.turn} data-side="ai" data-typing=""><p className={`${talk.typing} ${styles.gray}`} aria-label="답변 작성 중"><i /><i /><i /></p></div>
                    : said.answer.map((turn, index) => <TurnView key={index} turn={turn} />)}
                </div>
              </div>
            </div>
            <div className={talk.dock}>
              <form className={`${talk.composer} ${styles.composer}`} data-phone-part="composer" onSubmit={(event) => event.preventDefault()}>
                <button type="button" className={`${talk.plus} ${styles.ink}`} aria-label="첨부" tabIndex={-1}><Plus aria-hidden="true" /></button>
                <textarea className={styles.ink} rows={1} readOnly tabIndex={-1} aria-label="메시지" placeholder={chips ? "답하거나, 궁금한 걸 물어보세요" : "무엇이든 물어보세요"} />
                <button type="button" className={`${talk.send} ${styles.send}`} aria-label="보내기" tabIndex={-1}><ArrowUp aria-hidden="true" /></button>
              </form>
            </div>
          </div>
        </div>
        <div className={frame.fade} aria-hidden="true" />
        <TalkHead />
        <TalkTabBar current="talk" prefetch={false} />
      </div>
    </div>
  </div>;
}

/** 상태 표시줄 — 화면 너비 × 위 안전 영역 칸에 9:41 · 신호 · 와이파이 · 배터리(아이콘 그림 좌표는 우리 그림 — 375 폭 기준) */
function StatusBar() {
  return <svg className={styles.statusBar} data-phone-part="status" viewBox={`0 0 ${S.width} ${S.safeTop}`} aria-hidden="true" focusable="false">
    <text x={S.clock.x} y={S.clock.y} textAnchor="middle" className={styles.clock}>9:41</text>
    <rect x="279" y="25" width="3.2" height="5" rx="1" />
    <rect x="284" y="22.5" width="3.2" height="7.5" rx="1" />
    <rect x="289" y="20" width="3.2" height="10" rx="1" />
    <rect x="294" y="17.5" width="3.2" height="12.5" rx="1" />
    <path d="M305.4 22.1a10.6 10.6 0 0 1 14.2 0" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
    <path d="M308.2 25.2a6.4 6.4 0 0 1 8.6 0" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
    <path d="M310.4 27.9a3 3 0 0 1 4.2 0L312.5 30z" />
    <rect x="327.5" y="18.5" width="24" height="12" rx="3.6" fill="none" stroke="currentColor" strokeOpacity=".4" strokeWidth="1" />
    <rect x="329.5" y="20.5" width="20" height="8" rx="2" />
    <path d="M353 22.6v3.8a2 2 0 0 0 0-3.8z" fillOpacity=".45" />
  </svg>;
}
