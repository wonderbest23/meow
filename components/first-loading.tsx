"use client";

import { useLayoutEffect, useRef } from "react";
import { OURS, oursVars } from "../lib/look/ours";
import styles from "./first-loading.module.css";

/*
 * 앱 첫 로딩 — 홈페이지 첫 화면과 같은 우주(NASA 블랙홀 영상의 같은 프레임) 속으로 들어가며, 로고 둘레를 둥근 게이지가 돈다.
 * (예전: 흰 바탕 가운데 점 셋 → 2026-12-07 '홈페이지처럼 나사 배경으로' 우주 + 아래 가는 진행 줄 → 2026-12-08 사장님 '너무 단조롭다 · 오래된 앱 같다 · 우주 속으로 게이지가 돌아가는 느낌')
 * 층: 별빛 → 우주 그림 → 가운데서 다가오는 별(세 겹) → 바깥 궤도의 점 → 둥근 게이지 → 로고.
 *
 * - 검은 화면이 길어지지 않게: 바탕색 + CSS 별빛이 첫 그림과 함께 바로 깔리고, 9KB 세로 그림(public/loading/space-portrait.webp)이 겹쳐 서서히 뜬다.
 *   나타나기 · 다가오기는 CSS 만으로 — 느린 회선에서는 스크립트가 늦게 와 화면이 살아나기 전이 곧 로딩 시간이라, 스크립트를 기다리면 그림이 끝내 안 보인다.
 * - 그림은 천천히 다가온다(14초에 14%). 움직임 줄이기면 모든 층이 멈춘다. 모든 층이 화면에 고정이라 레이아웃이 흔들리지 않는다.
 * - 밝은/어두운 테마와 상관없이 같은 모양 — 색은 우리 것 표(lib/look/ours.json 의 firstLoading)에서만.
 * - 로고는 블랙홀 그림자 한가운데(화면 세로 50%) — 앱 껍데기 시작 화면(iOS LaunchScreen · 덮개, 안드로이드 splash)과 같은 자리 · 같은 크기라 이어진다.
 * - 진짜 화면이 오면 바로 지우지 않고 같은 모양의 사본이 위에서 서서히 사라진다(첫 문서 로딩 · 화면 안 이동 둘 다).
 *   사본의 도는 층은 흐른 시간(--loading-t)만큼 앞당겨 시작해 돌던 자리에서 이어 돈다.
 * 글은 화면에 두지 않고 읽기 프로그램에만 알린다.
 */
export const FIRST_LOADING_SPACE = "/loading/space-portrait.webp";
export const FIRST_LOADING_MARK = "/today-startup-mark-2026-128.webp";

const BG = OURS.firstLoading.vars["--fl-bg"];
/* 로딩이 떠 있는 동안 문서 바탕도 같은 색 — 앱 안에서 상태바 · 홈 막대 자리가 흰 띠로 보이지 않게(앱은 페이지 바탕색으로 그 자리를 칠한다) */
const PAGE_BG = `html:has([data-first-loading]),html:has([data-first-loading]) body{background:${BG}}`;

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** 아주 짧게 스친 로딩(화면 안 이동)은 사본 없이 바로 — 사라지는 우주가 오히려 깜빡임으로 보인다 */
const GHOST_MIN_MS = 250;

/** 같은 모양의 사본을 위에 두고 서서히 지운다 — 그림은 지금 다가온 정도(transform)에 멈춰 둔다(사본은 CSS 움직임이 처음부터 다시 돌아 그림이 사라졌다 뜨고 크기가 튄다) */
function leave(node: HTMLElement, transform: string, elapsedMs: number) {
  const ghost = node.cloneNode(true) as HTMLElement;
  ghost.style.setProperty("--loading-t", `${-Math.round(elapsedMs)}ms`);
  const space = ghost.querySelector<HTMLElement>("img");
  if (space) { space.style.animation = "none"; space.style.transform = transform; }
  ghost.removeAttribute("data-first-loading");
  ghost.setAttribute("aria-hidden", "true");
  ghost.querySelector("[role=status]")?.remove();
  ghost.querySelector("script")?.remove();
  ghost.dataset.firstLoadingGhost = "";
  document.body.appendChild(ghost);
  const done = () => ghost.remove();
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => { ghost.dataset.leaving = ""; }));
  ghost.addEventListener("transitionend", done, { once: true });
  window.setTimeout(done, 900);
}

/*
 * 첫 문서 로딩(서버가 흘려보낸 로딩)은 React 가 그리지 않는다 — 진짜 화면이 오면 브라우저 쪽 작은 스크립트가 로딩을 갈아 끼울 뿐이라
 * 아래 레이아웃 효과가 돌지 않아 로딩이 툭 사라졌다. 그래서 첫 HTML 에 함께 오는 이 스크립트가 같은 일을 한다(leave 와 같은 순서):
 * 매 프레임 그림의 transform 을 적어 두고, 로딩이 문서에서 떨어지는 순간(그리기 전, MutationObserver) 사본을 띄워 서서히 지운다.
 * React 가 화면 안 이동에서 그릴 때 이 스크립트는 실행되지 않는다(그때는 레이아웃 효과가 맡는다).
 */
const SSR_LEAVE = `(function(){var s=document.currentScript,n=s&&s.parentNode;if(!n||!window.MutationObserver||n.hasAttribute("data-watched"))return;n.setAttribute("data-watched","");var t=Date.now(),i=n.querySelector("img"),f="none";(function k(){if(!n.isConnected)return;try{f=getComputedStyle(i).transform}catch(e){}requestAnimationFrame(k)})();var o=new MutationObserver(function(){if(n.isConnected)return;o.disconnect();if(Date.now()-t<${GHOST_MIN_MS}||matchMedia("(prefers-reduced-motion: reduce)").matches)return;var g=n.cloneNode(true),q=g.querySelector("img");g.style.setProperty("--loading-t",(t-Date.now())+"ms");if(q){q.style.animation="none";q.style.transform=f}g.removeAttribute("data-first-loading");g.removeAttribute("data-watched");g.setAttribute("aria-hidden","true");var r=g.querySelector("[role=status]");r&&r.remove();r=g.querySelector("script");r&&r.remove();g.setAttribute("data-first-loading-ghost","");document.body.appendChild(g);var d=function(){g.remove()};requestAnimationFrame(function(){requestAnimationFrame(function(){g.setAttribute("data-leaving","")})});g.addEventListener("transitionend",d,{once:true});setTimeout(d,900)});o.observe(document.body,{childList:true,subtree:true})})();`;

export default function FirstLoading({ note = "화면을 준비하고 있어요" }: { /** 읽기 프로그램이 읽을 한 줄 */ note?: string }) {
  const root = useRef<HTMLDivElement>(null);

  /*
   * 화면 안 이동에서 React 가 그린 로딩 — 레이아웃 효과의 정리는 로딩이 화면에서 떨어지기 전에 돌아 지금 그림의 transform 을 읽을 수 있다.
   * 첫 문서 로딩(위 스크립트가 맡은 것, data-watched)은 건드리지 않는다.
   */
  useLayoutEffect(() => {
    const node = root.current;
    const shownAt = Date.now();
    return () => {
      if (!node || node.hasAttribute("data-watched") || reducedMotion() || typeof document === "undefined" || Date.now() - shownAt < GHOST_MIN_MS) return;
      const space = node.querySelector<HTMLElement>("img");
      leave(node, space ? getComputedStyle(space).transform : "none", Date.now() - shownAt);
    };
  }, []);

  return <div ref={root} className={styles.root} style={oursVars("firstLoading")} data-first-loading="" aria-busy="true">
    <style>{PAGE_BG}</style>
    <div className={styles.stars} aria-hidden="true" />
    {/* eslint-disable-next-line @next/next/no-img-element -- 9KB 고정 그림, 최적화 경로 없이 첫 HTML 에서 바로 받는다 */}
    <img className={styles.space} src={FIRST_LOADING_SPACE} alt="" aria-hidden="true" decoding="async" fetchPriority="high" />
    <span className={styles.warp} aria-hidden="true" /><span className={styles.warp} aria-hidden="true" /><span className={styles.warp} aria-hidden="true" />
    <span className={styles.orbit} aria-hidden="true" />
    <span className={styles.ring} aria-hidden="true"><span className={styles.arc} /></span>
    {/* eslint-disable-next-line @next/next/no-img-element -- 로고 6KB */}
    <img className={styles.mark} src={FIRST_LOADING_MARK} alt="" aria-hidden="true" fetchPriority="high" />
    <span className={styles.srOnly} role="status" aria-live="polite">{note}</span>
    <script dangerouslySetInnerHTML={{ __html: SSR_LEAVE }} />
  </div>;
}
