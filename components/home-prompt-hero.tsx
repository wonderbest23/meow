"use client";

/*
 * 첫 화면(2026-12-04 참고 사이트 구조로 다시 짬 · 배경은 2026-11-20 우주 시안 그대로) — 화면 가득한 영상 판 위에 큰 제목 · 부제, 아래 끝에 입력 카드, 맨 아래 화살표.
 * 실측 기록: 저장소 밖 실측 기록 「11-소개사이트-실측-2026-12-04」 3장.
 *   판: 좌우 12~23px 띄우고(화면 폭의 1.6%) 아래 모서리만 40~81px 둥글게(5.6%), 높이는 화면 − 16~32px.
 *   제목 36~56px · 줄높이 1.3 · 자간 −0.03em, 부제 18~24px 굵게 · 제목 아래 9~13px.
 *   움직임: 제목 · 부제 0.9초 동안 24px 아래에서 떠오름(cubic-bezier(.22,1,.36,1)), 화살표 0.6초 나타남 + 2.4초마다 4px 끄덕임. 움직임 줄이기면 모두 멈춘다.
 * 배경(영상 · 포스터 · 가림막 그라데이션 · 바탕색)은 바꾸지 않는다 — 규칙 시험 scripts/home-landing-rules.test.ts 가 값을 지킨다.
 * 참고 사이트에는 첫 화면에 입력칸이 없지만, 우리 첫 화면의 시작 입력(적고 보내면 새 대화로)은 그대로 둔다.
 *
 * 입력 카드는 진짜 입력칸이다. 적고 보내면 새 대화(작업실이 켜져 있으면 /plan/studio?new=1&idea=…, 아니면 /plan/chat?new=1&idea=…)로 가서 적은 말이 첫 메시지로 이어진다.
 * 로그인 화면을 거치며 주소의 idea 가 빠질 수 있어 같은 글을 sessionStorage('oneul-landing-idea', {text, at})에도 잠깐 맡긴다.
 * 비어 있으면 지금처럼 새 대화만 연다.
 * 예시 문장 치기 값은 base44 첫 화면에서 잰 것: 글자 치기 45ms · 지우기 25ms · 다 친 뒤 2초 쉼 · 다음 예시 전 0.4초 · 시작 0.5초 뒤.
 * 입력칸에 초점이 있는 동안에는 예시를 멈춘다(글을 쓰는 중에 바뀌지 않게).
 */
import { Children, cloneElement, isValidElement, useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { composerEnterSends } from "../app/plan/chat/intake-ui/guidance";
import { newChatEntryHref, newChatHref } from "../lib/plan-builder/studio";
import { LANDING_IDEA_MAX, normalizeLandingIdea, stashLandingIdea } from "../lib/plan-builder/landing-idea";
import styles from "./home-prompt-hero.module.css";
import { meaninglessText, NOT_A_BUSINESS_HINT } from "../lib/plan-builder/meaningless-text";

/** 대화 첫 입력 한도와 같다 */
const IDEA_LIMIT = LANDING_IDEA_MAX;

const PROMPTS = [
  "500만원으로 동네 카페를 차리고 싶어요.",
  "회사 근처에서 무인 김밥 가게를 해보고 싶어요.",
  "수제 캔들을 스마트스토어에서 팔고 싶어요.",
  "아파트 상가에 초등 공부방을 열고 싶어요.",
];

/*
 * 입력 카드 아래 작은 단추 — 누르면 바로 대화를 시작한다(보내기를 한 번 더 누르지 않게, 2026-11-21 사장님).
 * 앞의 둘은 예시 문장을 첫 말로 보내고, '아직 없어요'는 아래 구간의 '아이디어가 아직 없어요'와 같은 입구(사업안 추천받기)로 간다.
 */
const STARTERS: Array<{ label: string; idea?: string }> = [
  { label: "동네 가게", idea: PROMPTS[0] },
  { label: "온라인 판매", idea: PROMPTS[2] },
  { label: "아직 없어요" },
];

/*
 * 첫 화면 배경 영상(2026-11-20) — 블랙홀 주위를 도는 시각화. 출처 NASA/JPL-Caltech/R. Hurt (IPAC), svs.gsfc.nasa.gov/14619.
 * JPL 이용 정책: 출처를 적고, NASA·JPL·Caltech 이 우리를 보증하는 것처럼 보이게 쓰지 않는다. 원본 4K 를 1080p(3.9MB)·720p(1.6MB)로 줄였다.
 */
export const SPACE_VIDEO = { wide: "/home/blackhole-1080.mp4", narrow: "/home/blackhole-720.mp4", poster: "/home/blackhole-poster.jpg" };

/*
 * 가운뎃점(·)으로 이은 낱말('계획서·홈페이지·개업')은 한 덩어리로 — 휴대폰에서 '·개업'처럼 점부터 새 줄이 시작됐다(2026-10-24).
 * 점 앞뒤에 줄바꿈 금지 문자(U+2060)를 넣는다. 관리자 문구(글·<br/> 조각)도 같은 규칙으로.
 */
function glueDots(node: ReactNode): ReactNode {
  if (typeof node === "string") return node.replace(/·/g, "⁠·⁠");
  if (Array.isArray(node)) return Children.map(node, glueDots);
  if (isValidElement<{ children?: ReactNode }>(node) && node.props.children !== undefined) return cloneElement(node as ReactElement<{ children?: ReactNode }>, undefined, glueDots(node.props.children));
  return node;
}

/** 보낼 주소 — 비어 있으면 새 대화만 연다. 작업실이 켜져 있으면 작업실의 새 대화(/plan/studio?new=1&idea=…)로 — newChatHref */
export function landingIdeaHref(text: string) {
  return newChatHref(normalizeLandingIdea(text));
}

/** 로그인을 거치며 주소의 idea 가 빠져도 이어지게 — 대화 화면이 5분 안에 한 번만 읽고 지운다(lib/plan-builder/landing-idea.ts) */
export function rememberLandingIdea(text: string) {
  let storage: Storage | null = null;
  try { storage = window.sessionStorage; } catch { /* 저장소가 막혀 있으면 주소로만 넘어간다 */ }
  stashLandingIdea(storage, text, Date.now());
}

/** signedIn — 예전 '로그인해도 이어져요' 안내용(2026-10-24 군더더기라 걷음). 부르는 쪽 호환을 위해 받기만 한다 */
export function HomePromptHero({ title, subtitle, hidden = [] }: { title: string; subtitle: ReactNode; hidden?: string[]; signedIn?: boolean | null }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [text, setText] = useState("");
  const [junkHint, setJunkHint] = useState(false);
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState("");
  /* 배경 영상 주소 — 화면이 붙은 뒤에만 정한다(서버 화면·움직임 줄이기·데이터 절약에서는 멈춘 그림만) */
  const [spaceVideo, setSpaceVideo] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);
  /** 마지막으로 친 예시 번호 — 입력칸을 비우고 나가면 처음이 아니라 다음 예시부터 친다 */
  const promptIndex = useRef(0);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setMounted(true);
    setReduced(media.matches);
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (!media.matches && !saveData) setSpaceVideo(window.innerWidth < 700 ? SPACE_VIDEO.narrow : SPACE_VIDEO.wide);
    const onChange = () => setReduced(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  /*
   * 상담 떠 있는 단추(support-chat-widget)가 입력 카드의 보내기 단추를 덮으면 그동안만 숨긴다 — 낮은 화면(640×450 등)에서
   * 보내기 단추 위에 겹쳤다(점검 2026-10-23). 겹치는지는 실제 위치로 재고, 표시는 html 의 data-compose-covered 로(globals.css).
   */
  useEffect(() => {
    const card = form.current;
    if (!card) return;
    const root = document.documentElement;
    let frame = 0;
    const check = () => {
      frame = 0;
      const widget = document.querySelector<HTMLElement>(".support-chat-widget:not(.open)");
      const b = widget?.getBoundingClientRect();
      const a = card.getBoundingClientRect();
      const covered = !!b && b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      if (covered) root.setAttribute("data-compose-covered", ""); else root.removeAttribute("data-compose-covered");
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(check); };
    /* 상담 단추는 화면이 붙은 뒤 조금 늦게 그려진다 — 몇 번 더 잰다 */
    const timers = [0, 400, 1500, 4000].map(ms => window.setTimeout(schedule, ms));
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      timers.forEach(id => window.clearTimeout(id));
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      root.removeAttribute("data-compose-covered");
    };
  }, []);

  /* 휴대폰에서 아래로 읽는 동안 상담 단추를 비켜 두는 일은 이제 모든 화면에서 상담 단추가 스스로 한다(components/support-chat-launcher useSupportTuck) */

  /* 예시 문장 치기 — 손님이 입력칸을 누르거나 글을 적으면 멈추고, 비우고 나가면 다음 예시부터 다시 친다 */
  const overlay = mounted && !text && !focused;
  useEffect(() => {
    if (!overlay) return;
    if (reduced) { setTyped(PROMPTS[0]); return; }
    let index = promptIndex.current, length = 0, mode: "typing" | "deleting" = "typing";
    let timer = 0;
    const step = () => {
      const prompt = PROMPTS[index % PROMPTS.length];
      let next = 45;
      if (mode === "typing") { length += 1; if (length >= prompt.length) { mode = "deleting"; next = 2000; } }
      else { length -= 1; next = 25; if (length <= 0) { mode = "typing"; index += 1; promptIndex.current = index % PROMPTS.length; next = 400; } }
      setTyped(prompt.slice(0, Math.max(0, length)));
      timer = window.setTimeout(step, next);
    };
    setTyped("");
    timer = window.setTimeout(step, 500);
    return () => { window.clearTimeout(timer); promptIndex.current = (index + (length > 0 ? 1 : 0)) % PROMPTS.length; };
  }, [overlay, reduced]);

  /* value — 시작 단추가 고른 문장. 없으면 입력칸에 적은 글 */
  const submit = (value: string = text) => {
    const idea = normalizeLandingIdea(value);
    // 뜻 없는 글('ㅇㄷㅈㅇㅂㅈㅇ')이면 넘어가지 않고 입력칸 아래 한 줄로 다시 묻는다 — 답장도 AI 도 없다(2026-11-30)
    if (!idea && meaninglessText(value) && value.trim()) { setJunkHint(true); textarea.current?.focus(); return; }
    if (idea) rememberLandingIdea(idea);
    router.push(landingIdeaHref(idea));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (composerEnterSends({ key: event.key, shiftKey: event.shiftKey, isComposing: event.nativeEvent.isComposing, keyCode: event.nativeEvent.keyCode }, window.matchMedia("(pointer: coarse)").matches)) {
      event.preventDefault();
      submit();
    }
  };

  /* 아래 화살표 — 다음 구간(소개)으로. 움직임 줄이기면 바로 뛴다 */
  const scrollDown = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById("intro");
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  const titleLines = title.split("\n");
  return <section className={styles.hero} data-sc-section="promptHome" aria-labelledby="home-hero-title">
    {/* 영상 판 — 제목 · 부제는 블랙홀 위, 입력 카드 묶음은 원반 아래(우주 시안의 자리), 맨 아래 화살표 */}
    <div className={styles.lead} data-home-space="">
    {/* key — 주소가 정해지면 영상 요소를 새로 만들어 바로 재생한다(src 만 바꾸면 일부 브라우저가 다시 읽지 않는다) */}
    <video key={spaceVideo} className={styles.space} src={spaceVideo || undefined} poster={SPACE_VIDEO.poster} autoPlay muted loop playsInline preload="auto" aria-hidden="true" tabIndex={-1} />
    <div className={styles.spaceVeil} aria-hidden="true" />
    <div className={styles.heading}>
      {/* 어드민에서 제목을 숨겨도 문서 제목(h1)은 화면 낭독기에 남긴다 */}
      <h1 id="home-hero-title" className={hidden.includes("promptHome.title") ? styles.srOnly : styles.title} data-sc-field="promptHome.title">
        {titleLines.map((line, index) => <span key={index}>{line}{index < titleLines.length - 1 ? <><br />{" "}</> : null}</span>)}
      </h1>
      {hidden.includes("promptHome.subtitle") ? null : <p className={styles.subtitle} data-sc-field="promptHome.subtitle">{glueDots(subtitle)}</p>}
    </div>

    <div className={styles.below}>
    <form ref={form} className={styles.card} aria-label="사업 아이디어로 대화 시작" onSubmit={event => { event.preventDefault(); submit(); }}>
      <label htmlFor="home-idea" className={styles.srOnly}>어떤 사업을 생각하고 계세요?</label>
      <div className={styles.field}>
        <textarea
          id="home-idea"
          ref={textarea}
          className={styles.textarea}
          rows={2}
          maxLength={IDEA_LIMIT}
          enterKeyHint="send"
          value={text}
          /* 글자 치기 예시가 아직 안 돌 때(서버 화면·스크립트 꺼짐)만 보이는 안내 */
          placeholder={mounted ? undefined : PROMPTS[0]}
          onChange={event => { setText(event.target.value); setJunkHint(false); }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
        />
        {overlay && <p className={styles.typing} aria-hidden="true">{typed}<span className={styles.caret} /></p>}
      </div>
      {junkHint && <p className={styles.junk} role="status">{NOT_A_BUSINESS_HINT}</p>}
      <div className={styles.actions}>
        <div className={styles.starters}>
          {STARTERS.map(({ label, idea }) => <button key={label} type="button" className={styles.starter} onClick={() => { if (idea) { setText(idea); submit(idea); } else router.push(newChatEntryHref("exploring")); }}>{label}</button>)}
        </div>
        <span className={styles.spacer} />
        <button type="submit" className={styles.send} aria-label="대화 시작하기">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
        </button>
      </div>
    </form>
    <a className={styles.chevron} href="#intro" aria-label="아래로" onClick={scrollDown}>
      <svg width="29" height="29" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </a>
    </div>
    <p className={styles.credit}>영상 NASA/JPL-Caltech/R. Hurt (IPAC)</p>
    </div>
  </section>;
}
