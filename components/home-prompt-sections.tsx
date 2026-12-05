"use client";

/*
 * 첫 화면 아래 구간(2026-12-04 참고 사이트 구조로 다시 짬) — 실측: 저장소 밖 실측 기록 「11-소개사이트-실측-2026-12-04」 4~7장.
 *   ① 소개(#intro): 작은 머리말 → 큰 제목 2줄 → 단추 둘(App Store · 웹에서 시작) → 휴대폰 모형(우리 자율 채팅 화면) → 할 일 알약 띠.
 *      알약을 고르면 그 일의 대화 화면이 휴대폰에 뜬다 — 묻는 말이 먼저, 1.4초 뒤 답까지. 9초마다 다음 알약으로(참고 사이트 잰 간격 9~10.5초),
 *      띠는 고른 알약이 가운데 오도록 0.56초 동안 밀린다(cubic-bezier(.32,.72,0,1)) · 양끝은 흐려진다. 화면에 보일 때만 넘기고, 움직임 줄이기면 넘기지 않는다.
 *      휴대폰 화면 그림은 자율 채팅(/plan/talk)을 합성 미리보기(가짜 AI · 0원)에서 390×790으로 찍은 것이다 — 대화는 가상 예시(반찬가게), 숫자는 서로 맞게 넣었다
 *      (한 팩 5,000원 − 재료비 2,000원 = 3,000원, 월세 120만 원 ÷ 3,000원 = 400팩 ÷ 25일 = 16팩). 영업신고 답은 확인된 자료(data/business-facts permit.food.banchan)의 값 그대로.
 *   ② 결과물(#results): 왼쪽 화면 카드(천천히 아래로 훑음) + 오른쪽 머리말 · 제목 · 예시 링크 · 내 사업으로 해 보기 · 출처 한 줄.
 *   ③ 요금과 질문(#price · #faq): 그림 → 제목 → 부제 → 알약 링크 셋(약관 · 환불 · 개인정보) → 요금 타일 셋 → 자주 묻는 질문.
 *   마지막 시작 단추(HomeClosing)는 첫 화면 판이 둥글게 끝난 뒤 드러나도록 app/home-page.tsx 가 판 밖에 둔다.
 * 참고 사이트의 글 원문 · 이름 · 캐릭터 · 그림 · 영상은 쓰지 않는다. 배경은 우리 첫 화면 배경 그대로(검정 구간 · 흐린 영상 바탕은 옮기지 않음).
 * 예전 구간(계획부터 개업까지 목록 · 다섯 단계 예시 · 결과물 넷 · 계획 다음의 일)의 입구는 결과물 구간의 예시 링크 · '내 사업으로 해 보기'로 모았다.
 * 참고 사이트처럼 구간이 스크롤에 맞춰 떠오르는 움직임은 두지 않는다(실측: 없음).
 *
 * 링크는 실제로 열리는 곳으로만 보낸다: 예시 계획서·예시 홈페이지·예시 시작 준비(sample_coffee, 로그인 없이 열람), 새 대화, 약관.
 * 가격은 lib/payments/domain.ts 값을 그대로 쓴다(화면에 숫자를 적어 두지 않는다).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, ClipboardCheck, Download, FileText, Globe, ListChecks, MessageCircle, ReceiptText, type LucideIcon } from "lucide-react";
import { BUNDLE_PRODUCT_AMOUNT, BUNDLE_PRODUCT_NAME, DOMAIN_PRODUCT_AMOUNT, DOMAIN_PURCHASE_PRODUCT_AMOUNT, HOMEPAGE_PRODUCT_AMOUNT, PACKAGE_AMOUNT } from "../lib/payments/domain";
import { PPT_GENERATION_VERIFIED } from "../lib/plan-builder/deck-availability";
import { newChatEntryHref, newChatHref, studioHref, type EntryMode } from "../lib/plan-builder/studio";
import { IphoneMockup } from "./iphone-mockup";
import dynamic from "next/dynamic";
/* 새 소개 화면(옷이 있을 때)에서만 쓰는 휴대폰 속 화면 — 스위치가 꺼진 지금 첫 화면이 대화 화면 CSS · 코드를 받지 않게 따로 나눠 받는다 */
const PhoneScreen = dynamic(() => import("./intro-site/phone-screen").then((module) => module.PhoneScreen));
import styles from "./home-prompt-sections.module.css";

const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
const SAMPLE_PLAN = "/plan/document?planId=sample_coffee";
const SAMPLE_HOMEPAGE = "/plan/homepage?planId=sample_coffee";
/* 예시 사업의 개업 준비 — 작업실에서 로그인 없이 열린다(sample-operations.ts) */
const SAMPLE_OPERATIONS = studioHref("sample_coffee", "operations");
/* 새 대화 — 작업실이 켜져 있으면 작업실의 새 대화로(newChatHref) */
const NEW_CHAT = newChatHref();
/* 오늘창업 iOS 앱(App Store 공개 조회로 확인한 주소 · 번들 com.oneulstart.app). 안드로이드 앱은 아직 없다. 우리 앱 안에서는 숨긴다 */
export const APP_STORE_URL = "https://apps.apple.com/kr/app/id6822605650";
/** 우리 앱(Capacitor)이 붙이는 사용자 에이전트 표시 — lib/client/phone-frame.ts 의 PHONE_FRAME_MOBILE_UA 에도 같은 이름이 있다 */
const APP_UA = /OneulstartApp/;

/* 새 대화의 첫 선택지(생각한 사업이 있어요 · 사업을 운영 중이에요 · 아이디어를 찾고 있어요)를 미리 골라 준다(?entry=) */
const STARTS: Array<{ title: string; action: string; entry: EntryMode }> = [
  { title: "처음 창업해요", action: "아이디어로 시작하기", entry: "startup" },
  { title: "이미 사업 중이에요", action: "내 사업 개선하기", entry: "operating" },
  { title: "아이디어가 아직 없어요", action: "사업안 추천받기", entry: "exploring" },
];

/*
 * 소개 구간의 할 일 — 지금 제품이 실제로 하는 일만(계획서 · 확인된 영업신고 자료로 답하기 · 홈페이지 초안 · 시작 준비).
 * 그림: public/home-media/talk/<key>-ask.webp(묻는 말만) · <key>-answer.webp(답까지), 780×1580(390×790의 2배).
 */
type Task = { key: string; label: string; icon: LucideIcon; ask: string; answer: string };
const TASKS: Task[] = [
  { key: "plan", label: "사업계획서를 써 줘요", icon: FileText, ask: "반찬가게를 하고 싶다고 말하는 대화", answer: "반찬 한 팩 5,000원에서 재료비 2,000원을 빼 한 팩에 3,000원이 남고, 월세 120만 원이면 한 달 400팩부터 남는다고 계산한 뒤 사업계획서 카드를 보여 주는 대화" },
  { key: "permit", label: "영업신고 순서를 알려 줘요", icon: ClipboardCheck, ask: "반찬가게는 무슨 신고를 하는지 묻는 대화", answer: "즉석판매제조·가공업 신고, 신고 전 식품위생교육 6시간, 시·군·구청 신고 수수료(방문 28,000원 · 인터넷 25,200원)를 알려 주는 대화" },
  { key: "homepage", label: "홈페이지를 만들어 줘요", icon: Globe, ask: "가게 홈페이지도 만들 수 있는지 묻는 대화", answer: "계획서의 가게 이름 · 메뉴 · 영업시간으로 홈페이지 초안을 만들고, 초안은 무료로 먼저 본다고 답하는 대화" },
  { key: "tasks", label: "문 열 때까지 할 일을 정해 줘요", icon: ListChecks, ask: "문 열기 전에 무엇부터 해야 하는지 묻는 대화", answer: "팔 반찬과 가격 정하기 · 위생교육과 영업신고 · 사업자등록 · 첫 손님 모으기 순서와 시작 준비 카드를 보여 주는 대화" },
];
const TALK_IMG = (key: string, step: "ask" | "answer") => `/home-media/talk/${key}-${step}.webp`;
/** 다음 알약으로 넘어가는 간격(참고 사이트 잰 값 9.0~10.5초) */
export const TASK_MS = 9000;
/** 묻는 말 다음 답이 뜨기까지 */
export const ANSWER_MS = 1400;

/** 마지막 단추 — 맨 위 입력칸으로 올라가 커서를 둔다 */
function focusHeroPrompt() {
  const input = document.getElementById("home-idea") as HTMLTextAreaElement | null;
  if (!input) { window.location.href = NEW_CHAT; return; }
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  input.closest("form")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
  input.focus({ preventScroll: true });
}

/** 우리 앱 안인지 — 화면이 붙은 뒤에만 안다(그 전에는 null: App Store 단추를 그리지 않는다) */
function useInApp() {
  const [inApp, setInApp] = useState<boolean | null>(null);
  useEffect(() => { setInApp(APP_UA.test(navigator.userAgent)); }, []);
  return inApp;
}

/** cubic-bezier 곡선(x1, y1, x2, y2) — 띠 밀기를 참고 사이트 실측 곡선 그대로 스크롤에도 쓴다 */
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const at = (a: number, b: number, c: number, t: number) => ((a * t + b) * t + c) * t;
  return (x: number) => {
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const gap = at(ax, bx, cx, t) - x, slope = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(gap) < 1e-5 || Math.abs(slope) < 1e-6) break;
      t -= gap / slope;
    }
    return at(ay, by, cy, Math.min(1, Math.max(0, t)));
  };
}
/** 띠 밀기 — 0.56초 · cubic-bezier(.32,.72,0,1)(실측) */
export const GLIDE_MS = 560;
const GLIDE = bezier(.32, .72, 0, 1);

/*
 * 할 일 알약 띠 + 휴대폰 화면. 알약 넷을 세 벌 이어 붙이고 가운데 벌의 고른 알약이 띠 가운데 오게 스크롤한다.
 * 띠는 손가락으로 밀어 볼 수 있는 가로 줄이다(화면 밖 알약도 닿는다 — scripts/ui-rules.mjs 의 넘침 규칙). 자동으로 넘길 때만 위 곡선으로 움직인다.
 * 마지막 → 처음으로 넘어갈 때는 셋째 벌로 밀고, 밀기가 끝나면 움직임 없이 가운데 벌 같은 자리로 옮긴다(끝없이 도는 띠 · 세 벌의 생김새가 같아 티가 안 난다).
 */
/** 띠 · 휴대폰의 옷 — 새 소개 화면(components/intro-site)이 실측 값 옷을 입혀 같은 움직임을 쓴다. 없으면 지금 첫 화면 그대로 */
export type ShowcaseSkin = { root: string; phoneWrap: string; phone: string; screen: string; viewport: string; track: string; pill: string };
export function TaskShowcase({ skin }: { skin?: ShowcaseSkin } = {}) {
  const n = TASKS.length;
  const section = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const pills = useRef<Array<HTMLButtonElement | null>>([]);
  const glideFrame = useRef(0);
  const [cur, setCur] = useState(0);
  const [pos, setPos] = useState(n);
  const [step, setStep] = useState<"ask" | "answer">("answer");
  const [visible, setVisible] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [run, setRun] = useState(0);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(media.matches);
    const onChange = () => setReduced(media.matches);
    media.addEventListener("change", onChange);
    const element = section.current;
    let observer: IntersectionObserver | null = null;
    if (element && "IntersectionObserver" in window) {
      observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.35 });
      observer.observe(element);
    }
    /* 다른 장면 그림을 미리 받아 둔다 — 바꾸는 순간 빈 화면이 보이지 않게 */
    const preload = skin ? 0 : window.setTimeout(() => { for (const task of TASKS) for (const kind of ["ask", "answer"] as const) { const image = new Image(); image.src = TALK_IMG(task.key, kind); } }, 1200);
    return () => { media.removeEventListener("change", onChange); observer?.disconnect(); window.clearTimeout(preload); };
  }, []);

  /* 알약 at 이 띠 가운데 오는 스크롤 자리 */
  const centerOf = useCallback((at: number) => {
    const pill = pills.current[at], box = viewport.current;
    return pill && box ? Math.max(0, pill.offsetLeft + pill.offsetWidth / 2 - box.clientWidth / 2) : null;
  }, []);
  const stopGlide = () => { if (glideFrame.current) window.cancelAnimationFrame(glideFrame.current); glideFrame.current = 0; };
  /* 처음 · 폭이 바뀔 때는 움직임 없이 가운데로 */
  useLayoutEffect(() => {
    const place = () => { const left = centerOf(pos), box = viewport.current; if (box && left !== null && !glideFrame.current) box.scrollLeft = left; };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [pos, centerOf]);
  useEffect(() => stopGlide, []);

  const choose = useCallback((index: number, at: number) => {
    const box = viewport.current, target = centerOf(at);
    stopGlide();
    setCur(index);
    setPos(at);
    setRun(value => value + 1);
    if (!box || target === null) return;
    /* 가운데 벌 밖이면 다 민 뒤 같은 생김새의 가운데 벌 자리로 바로 옮긴다 */
    const settle = () => {
      if (at >= n && at < 2 * n) return;
      const home = n + (at % n), left = centerOf(home);
      if (left !== null) box.scrollLeft = left;
      setPos(home);
    };
    if (reduced) { box.scrollLeft = target; settle(); return; }
    const from = box.scrollLeft, started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / GLIDE_MS);
      box.scrollLeft = from + (target - from) * GLIDE(progress);
      if (progress < 1) { glideFrame.current = window.requestAnimationFrame(tick); return; }
      glideFrame.current = 0;
      settle();
    };
    glideFrame.current = window.requestAnimationFrame(tick);
  }, [n, centerOf, reduced]);

  /* 묻는 말 → 1.4초 뒤 답 → 9초 뒤 다음 알약(보일 때만 · 움직임 줄이기면 답 그대로) */
  const playing = visible && !reduced;
  useEffect(() => {
    if (!playing) { setStep("answer"); return; }
    setStep("ask");
    const answer = window.setTimeout(() => setStep("answer"), ANSWER_MS);
    const next = window.setTimeout(() => {
      const following = (cur + 1) % n;
      choose(following, following === 0 ? 2 * n : n + following);
    }, TASK_MS);
    return () => { window.clearTimeout(answer); window.clearTimeout(next); };
  }, [playing, cur, run, n, choose]);

  const screens = TASKS.map((task, index) => (["ask", "answer"] as const).map(kind => {
    const on = index === cur && kind === step;
    return <img key={`${task.key}-${kind}`} className={styles.screen} src={TALK_IMG(task.key, kind)} width={780} height={1580} alt={on ? `오늘창업 대화 화면 예시 — ${task[kind]}` : ""} aria-hidden={on ? undefined : true} data-on={on || undefined} loading={index === 0 ? "eager" : "lazy"} decoding="async" />;
  }));
  /* 새 소개 화면: 그림 대신 진짜 화면(375 × 812)을 판에 맞춰 통째로 줄인다 — 할 일 × (묻는 말 · 답) 장면을 겹쳐 두고 opacity .3s 로 바꾼다(묻는 말 → 답도) */
  const phoneScreens = skin ? TASKS.flatMap((task, index) => (["ask", "answer"] as const).map(kind => <PhoneScreen key={`${task.key}-${kind}`} task={task.key} step={kind} on={index === cur && kind === step} className={skin.screen} />)) : null;
  const phoneLabel = `오늘창업 대화 화면 예시 — ${TASKS[cur][step]}`;
  return <div ref={section} className={skin?.root ?? styles.taskShow}>
    <div className={skin?.phoneWrap ?? styles.phoneWrap}>
      {/* 새 소개 화면은 아이폰 틀 대신 실측한 흰 판(테두리 2 · 그림자 5겹) */}
      {skin ? <div className={skin.phone} data-intro-phone="" role="img" aria-label={phoneLabel}>{phoneScreens}</div> : <IphoneMockup className={styles.phone}>{screens}</IphoneMockup>}
    </div>
    {/* 손가락으로 밀면 자동 밀기를 멈추고 다음 넘김까지 9초를 다시 센다 */}
    <div ref={viewport} className={skin?.viewport ?? styles.pillViewport} onPointerDown={() => { stopGlide(); setRun(value => value + 1); }} onWheel={stopGlide}>
      <div className={skin?.track ?? styles.pillTrack}>
        {[0, 1, 2].flatMap(copy => TASKS.map((task, index) => {
          const at = copy * n + index;
          const Icon = task.icon;
          const middle = copy === 1;
          return <button key={at} ref={element => { pills.current[at] = element; }} type="button" className={skin?.pill ?? styles.pill} data-current={index === cur || undefined} aria-pressed={middle ? index === cur : undefined} aria-hidden={middle ? undefined : true} tabIndex={middle ? 0 : -1} onClick={() => choose(index, at)}>
            <Icon size={18} aria-hidden="true" />{task.label}
          </button>;
        }))}
      </div>
    </div>
  </div>;
}

/** signedIn — 로그인했는지(확인 전이면 null). 지금 구간은 로그인 여부와 상관없이 같은 예시로 보낸다 */
export function HomePromptSections(_props: { signedIn?: boolean | null } = {}) {
  const inApp = useInApp();
  const formats = PPT_GENERATION_VERIFIED ? "PDF·Word·PPT" : "PDF·Word";
  return <div className={styles.sections}>
    <section id="intro" className={styles.intro} aria-labelledby="home-intro-title">
      <p className={styles.eyebrow}>오늘창업</p>
      <h2 id="home-intro-title" className={styles.introTitle}>계획부터 개업까지.<br />따로 찾지 않아도 돼요.</h2>
      <div className={styles.storeRow}>
        {inApp === false && <a className={styles.store} href={APP_STORE_URL} target="_blank" rel="noopener noreferrer"><Download size={20} aria-hidden="true" />App Store<span className={styles.srOnly}> (새 창)</span></a>}
        <a className={styles.store} href={NEW_CHAT}><MessageCircle size={20} aria-hidden="true" />웹에서 시작하기</a>
      </div>
      <TaskShowcase />
    </section>

    <section id="results" className={styles.results} aria-labelledby="home-result-title">
      <div className={styles.resultsMedia} aria-hidden="true">
        <img src="/home-media/showcase/pilates-plan-tall-m.webp" width={780} height={4800} loading="lazy" decoding="async" alt="" />
      </div>
      <div className={styles.resultsCopy}>
        <p className={styles.resultsEyebrow}>결과물</p>
        <h2 id="home-result-title" className={styles.resultsTitle}>읽고, 고치고,<br />바로 쓰는 결과물</h2>
        <ul className={styles.resultsLinks}>
          <li><a href={SAMPLE_PLAN}>예시 사업계획서<ChevronRight size={20} aria-hidden="true" /></a></li>
          <li><a href={SAMPLE_HOMEPAGE}>예시 홈페이지<ChevronRight size={20} aria-hidden="true" /></a></li>
          <li><a href={SAMPLE_OPERATIONS}>예시 시작 준비<ChevronRight size={20} aria-hidden="true" /></a></li>
          <li><a href="/samples/sample_coffee.pdf" target="_blank" rel="noopener noreferrer">완성 예시 PDF<span className={styles.srOnly}> (새 창)</span><span aria-hidden="true">↗</span></a></li>
        </ul>
        <div className={styles.demoStarts}>
          <span>내 사업으로 해 보기</span>
          {STARTS.map(card => <a key={card.title} href={newChatEntryHref(card.entry)} title={card.action}>{card.title}<ChevronRight size={16} aria-hidden="true" /></a>)}
        </div>
        {/* 넓은 화면에서는 왼쪽, 휴대폰에서는 아래에 오는 카드 — 자리를 가리키지 않고 말한다 */}
        <p className={styles.resultsCredit}>화면 예시는 실제 AI로 만든 예시 사업 ‘퇴근필라’의 사업계획서예요. 가상 사업이라 실제 고객이나 실적이 아니에요.</p>
      </div>
    </section>

    {/* 머리말 '이용 요금'(#price)이 바로 이 구간으로 온다 */}
    <section id="price" className={styles.trust} aria-labelledby="home-price-title">
      <ReceiptText className={styles.trustIcon} size={46} strokeWidth={1.6} aria-hidden="true" />
      <h2 id="home-price-title" className={styles.trustTitle}>대화와 사업 방향 정리는<br />무료예요</h2>
      <p className={styles.trustLead}>사업계획서는 사업 하나당 {won(PACKAGE_AMOUNT)}이에요.<br />최종 금액은 결제 화면에서 확인해요.</p>
      <div className={styles.trustLinks}>
        <a href="/terms">이용약관</a>
        <a href="/refund">취소·환불 기준</a>
        <a href="/privacy">개인정보처리방침</a>
      </div>
      <div className={styles.tiles}>
        <article className={styles.tile}>
          <h3 className={styles.tileName}>대화·사업 방향 정리</h3>
          <strong className={styles.price}>무료</strong>
          <p>사업 방향 한 장 정리까지</p>
        </article>
        <article className={styles.tile} data-featured="">
          <h3 className={styles.tileName}>사업계획서</h3>
          <strong className={styles.price}>{won(PACKAGE_AMOUNT)}</strong>
          <p>사업계획서 작성, {formats} 내려받기, <span className={styles.nowrap}>글 직접 고치기</span></p>
        </article>
        <article className={styles.tile}>
          <h3 className={styles.tileName}>{BUNDLE_PRODUCT_NAME}</h3>
          <strong className={styles.price}>{won(BUNDLE_PRODUCT_AMOUNT)}</strong>
          <p>따로 사면 {won(PACKAGE_AMOUNT + HOMEPAGE_PRODUCT_AMOUNT)}</p>
        </article>
      </div>
      <p className={styles.note}>사업 하나당 · 부가세 포함</p>
      {/* 홈페이지 주소(도메인) 비용 — 약관에만 있고 요금표에 없었다(점검 2026-11-16). 값은 결제 상수 그대로 */}
      <p className={styles.note}>홈페이지는 무료 주소로 공개돼요. 내 도메인을 쓰려면 연결 1년 {won(DOMAIN_PRODUCT_AMOUNT)}, 도메인 구매까지 맡기면 {won(DOMAIN_PURCHASE_PRODUCT_AMOUNT)}(첫해 등록비 포함)이에요.</p>
    </section>

    {/* 문구는 예전 첫 화면(home-service-overview)의 질문·답 그대로 — 금액은 결제 상수에서 */}
    <section id="faq" className={styles.faq} aria-labelledby="home-faq-title">
      <h2 id="home-faq-title" className={styles.faqTitle}>자주 묻는 질문</h2>
      <div className={styles.faqList}>
        <details open><summary>아이디어가 없거나 이미 사업 중이어도 되나요?<span className={styles.plus} aria-hidden="true">+</span></summary><p>네. 관심 있는 일, 해 본 일, 지금 사업에서 바꾸고 싶은 점을 이야기해 주세요. 사업자등록 없이도 사업안을 기획할 수 있어요.</p></details>
        <details><summary>어디까지 무료이고, 언제 결제하나요?<span className={styles.plus} aria-hidden="true">+</span></summary><p>사업 이야기를 나누고 사업 방향을 한 장으로 정리하는 데까지는 무료예요. 사업계획서 문서 작성과 {formats} 내려받기는 사업 하나당 {won(PACKAGE_AMOUNT)} 결제 후 시작해요. 홈페이지까지 함께 사면 {won(BUNDLE_PRODUCT_AMOUNT)}이에요. 따로 사면 {won(PACKAGE_AMOUNT + HOMEPAGE_PRODUCT_AMOUNT)}이라 함께 사면 {won(PACKAGE_AMOUNT + HOMEPAGE_PRODUCT_AMOUNT - BUNDLE_PRODUCT_AMOUNT)} 저렴해요. 결제 전에 확인한 답으로 쓰고, 결제한 뒤에는 글을 직접 고칠 수 있어요. 최종 금액과 제공 범위는 결제 화면에서 확인해 주세요.{!PPT_GENERATION_VERIFIED && " PPT 자동 생성은 제공 준비 중이며 현재 결제 제공 범위에 포함되지 않아요."}</p></details>
        <details><summary>완성한 내용을 그대로 제출해도 되나요?<span className={styles.plus} aria-hidden="true">+</span></summary><p>내용과 수치를 직접 확인한 뒤 사용해 주세요. 시장 조사나 전문가 검토를 대신하지 않으며, 지원사업 제출 적합성이나 사업 성공을 보장하지 않아요.</p></details>
        <details><summary>홈페이지·사업자등록도 자동인가요?<span className={styles.plus} aria-hidden="true">+</span></summary><p>사업계획서에 정리한 내용으로 홈페이지 초안을 자동 생성해요. 초안 미리보기는 무료이며, 편집·공개는 사업계획서와 함께 {won(BUNDLE_PRODUCT_AMOUNT)}(사업계획서를 이미 결제했다면 홈페이지만 {won(HOMEPAGE_PRODUCT_AMOUNT)}) 결제 후 이용해요. 사업자등록·세무·계약이 자동으로 완료되는 서비스는 아니에요.</p></details>
        <details><summary>홈페이지 주소(도메인) 비용은 따로 있나요?<span className={styles.plus} aria-hidden="true">+</span></summary><p>홈페이지는 추가 비용 없이 무료 주소로 공개돼요. 내 도메인(예: 가게이름.com)을 쓰고 싶을 때만 선택해요. 이미 가진 도메인을 연결하면 1년 {won(DOMAIN_PRODUCT_AMOUNT)}, 도메인이 없어 구매까지 맡기면 1년 {won(DOMAIN_PURCHASE_PRODUCT_AMOUNT)}(첫해 등록비 포함)이에요.</p></details>
      </div>
    </section>
  </div>;
}

/*
 * 마지막 시작 단추 — 첫 화면 판(.sheet)이 둥근 아래 모서리로 끝나면 그 뒤에서 드러난다(참고 사이트 바닥 구조, 실측 7장).
 * 판 밖(app/home-page.tsx)에서 판 아래 붙어 있다가(position: sticky; bottom: 0) 판이 다 올라가면 보인다. 누르면 맨 위 입력칸으로 올라간다(없으면 새 대화).
 */
export function HomeClosing() {
  const inApp = useInApp();
  return <section className={styles.closing} aria-labelledby="home-closing-title">
    <h2 id="home-closing-title" className={styles.closingTitle}>내 사업의 첫날,<br />오늘 시작해요</h2>
    <div className={styles.closingRow}>
      <a className={styles.closingAction} href={NEW_CHAT} onClick={event => { if (!document.getElementById("home-idea")) return; event.preventDefault(); focusHeroPrompt(); }}>대화로 시작하기</a>
      {inApp === false && <a className={styles.closingStore} href={APP_STORE_URL} target="_blank" rel="noopener noreferrer"><Download size={18} aria-hidden="true" />App Store<span className={styles.srOnly}> (새 창)</span></a>}
    </div>
  </section>;
}
