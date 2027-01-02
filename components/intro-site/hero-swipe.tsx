"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronUp } from "lucide-react";
import { useT } from "../../lib/i18n/client";
import type { StartDoor } from "../../lib/landing/app-download";
import { CARDS, clamp, coast, createGovernor, createHeroLoop, flicked, HERO, HERO_BOOT, heroStart, heroUnit, mix, move, openLayout, opensByKey, passedBy, pullOf, seatX, SLOTS, smooth, spring, STILL, SWIPED_KEY, TILT, type Spring } from "../../lib/landing/hero-swipe";
import { oursVars } from "../../lib/look/ours";
import { PUBLIC_SAMPLE } from "../../lib/plan-builder/sample-id";
import { createSky, type Sky } from "./hero-sky";
import styles from "./hero-swipe.module.css";

/*
 * 첫 화면 — 위로 밀면 블랙홀이 떠오르며 받게 될 것(홈페이지 · 사업계획서 · 대화)이 튀어나온다.
 *   처음 온 사람만 닫힌 모습으로 시작한다. 밀기 · 튕기기 · 글 누르기 · 휠 · 글쇠 어느 길로도 열리고, 한 번 열면 그 기기에서는 늘 펼친 모습.
 *   펼친 뒤에는 평소 화면이다 — 스크롤을 붙들지 않고, 옆 카드를 누르면 앞으로 · 앞 카드를 누르면 그 예시로 간다.
 * 셈 · 숫자는 lib/landing/hero-swipe.ts, 생김새는 lib/look/ours.json heroSwipe.
 */
const rad = Math.PI / 180;
/** 카드 한 장의 움직임 — out 0(블랙홀 속) → 1(제자리), 나머지는 자리(SLOTS)로 가는 용수철 */
type Card = { node: HTMLElement; slot: number; spin: number; swirl: number; out: Spring; x: Spring; y: Spring; r: Spring; s: Spring; ry: Spring };
const PLACE = ["y", "r", "s", "ry"] as const;

/** 전에 밀어 연 사람인가 — 저장이 막힌 창은 처음 온 것으로 */
const swipedBefore = () => { try { return Boolean(localStorage.getItem(SWIPED_KEY)); } catch { return false; } };

export function HeroSwipe({ title, talk, start, onStart }: { title: string; /** 대화 카드가 가는 곳(시작 단추와 같은 문) */ talk: StartDoor; /** 시작 단추 — 부르는 쪽이 문(startDoor)과 생김새를 쥐고 그린다 */ start: ReactNode; /** 펼친 첫 화면의 시작 단추가 보이는지 */ onStart: (shown: boolean) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const tr = useT();

  /* 다른 화면에서 이동해 오면 HERO_BOOT 가 돌지 않는다 — 그리기 전에 같은 판단을 한 번 더 */
  useLayoutEffect(() => {
    const frame = root.current;
    if (frame?.dataset.swipe === "wait" && heroStart({ seen: swipedBefore(), hash: window.location.hash, scrollY: window.scrollY, reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches }) === "open") frame.dataset.swipe = "open";
  }, []);

  useEffect(() => {
    const frame = root.current;
    if (!frame) return;
    const part = <T extends HTMLElement = HTMLElement>(name: string) => frame.querySelector<T>(`[data-hero="${name}"]`)!;
    const canvas = part<HTMLCanvasElement>("sky"), still = part("still"), stage = part("stage"), first = part("first"), second = part("second"), hint = part("hint"), cta = part("start");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let calm = motion.matches;
    let opened = heroStart({ seen: swipedBefore(), hash: window.location.hash, scrollY: window.scrollY, reduced: calm }) === "open";

    /* ── 용수철 ── */
    const from = opened ? HERO.open : HERO.rest;
    const pull = spring(0, 260, .62), tiltX = spring(0, 60, .9), tiltY = spring(0, 60, .9);
    const cam = { cy: spring(from.cy, 46, .78), f: spring(from.f, 46, .8), inc: spring(from.inc, 40, .85), dim: spring(from.dim, 40, 1) };
    const gone = spring(opened ? 1 : 0, 400, 1), line = spring(opened ? 1 : 0, 46, 1), button = spring(opened ? 1 : 0, 46, 1);
    const cards: Card[] = CARDS.map((card, slot) => {
      const to = SLOTS[slot];
      return { node: part(card.id), slot, spin: card.spin, swirl: card.swirl, out: spring(0, 92, .66), x: spring(to.x, 150, .8), y: spring(to.y, 150, .8), r: spring(to.r, 150, .8), s: spring(to.s, 150, .8), ry: spring(to.ry, 150, .8) };
    });
    const springs = [pull, tiltX, tiltY, ...Object.values(cam), gone, line, button, ...cards.flatMap(card => [card.out, card.x, ...PLACE.map(key => card[key])])];

    /* ── 시계: life 이 화면이 산 시간 · t 하늘이 흐른 시간 · since 펼친 뒤 · idle 만지지 않은 뒤 ── */
    let life = 0, t = 0, since = opened ? 9 : 0, idle = 0, poke = 3.4, last = 0, skip = false;
    let burst = false; // 손으로 열었을 때만 섬광 · 충격파
    let finger: { id: number; y: number; last: number; at: number; speed: number } | null = null;

    /* ── 하늘 ── */
    let sky: Sky | null = createSky(canvas), skyOn = false;
    let governor = createGovernor(1), W = 1, H = 1, full = 1, unit = 1, hole = 0, zoom = 1, k = 1, mid = 0;
    const toStill = () => { sky = null; skyOn = false; frame.dataset.sky = "still"; };
    if (!sky) toStill();
    /** 카드를 제 자리로 — 가로는 그 카드의 모서리가 화면 안에 들어오는 데까지 */
    const seat = (card: Card) => {
      for (const key of PLACE) card[key].to = SLOTS[card.slot][key];
      card.x.to = seatX(CARDS[cards.indexOf(card)], SLOTS[card.slot], { w: W, k });
    };
    const resize = () => {
      if (sky) sky.size(Math.max(1, Math.round(W * governor.scale())), Math.max(1, Math.round(full * governor.scale())));
    };
    const measure = () => {
      stage.style.setProperty("--bar", `${document.querySelector<HTMLElement>("[data-intro-topbar]")?.offsetHeight ?? 68}px`);
      stage.style.minHeight = ""; // 큰 글자 · 가로 화면에서 늘렸던 높이는 매번 처음부터 다시 잰다(돌리면 줄어들게)
      W = Math.max(1, frame.clientWidth); H = Math.max(1, stage.clientHeight);
      const title = second.offsetTop + second.offsetHeight, foot = cta.offsetTop - 16;
      let fitted = openLayout({ w: W, h: H, title, foot });
      if (fitted.need > H) {
        const taller = fitted.need;
        stage.style.minHeight = `${taller}px`;
        fitted = openLayout({ w: W, h: taller, title, foot: foot + taller - H });
        H = taller;
      }
      ({ hole, zoom, k, mid } = fitted);
      full = Math.max(1, frame.clientHeight); unit = heroUnit(W, H);
      if (opened) cam.cy.to = hole / H * 100;
      cards.forEach(seat);
      resize();
    };

    /* ── 한 장면 ── */
    /* 모두 idle 15초에 제자리 — 쉬는 모습은 언제 봐도 같다(화면 점검이 그 모습을 견준다, scripts/eye/capture.mjs) */
    const paint = () => {
      const d = pull.x, land = calm ? 1 : 1 - Math.pow(1 - clamp(t / 1.9), 3), lift = d * .82;
      const holeY = cam.cy.x / 100 * H - lift * unit / 2, f = mix(1.15, cam.f.x * (1 + d * .3), land) * mix(1, zoom, gone.x);
      if (sky && skyOn) {
        const flare = burst ? (since < .15 ? since / .15 : Math.exp(-(since - .15) * 2.7)) : Math.max(d, 0) * d * .34;
        sky.draw({
          cy: (full - 2 * cam.cy.x / 100 * H) / unit, unit: unit * governor.scale(), t, f, yaw: t * .03 + tiltX.x * .05, roll: HERO.roll * rad,
          inc: (mix(84, cam.inc.x + d * 9, land) + Math.sin(t * .32) * .7 + tiltY.x * 2.2) * rad,
          flare, shock: burst ? .1 + since * 2.7 : 9, shockA: burst ? Math.exp(-since * 1.9) : 0, lift, dim: cam.dim.x * (calm ? 1 : clamp(t / .5)),
        });
      } else if (!sky) {
        const size = unit * 2.1 * cam.f.x / HERO.rest.f * mix(1, zoom, gone.x);
        still.style.width = still.style.height = `${size.toFixed(1)}px`;
        still.style.transform = `translate3d(-50%, ${(holeY - size / 2).toFixed(1)}px, 0)`;
      }

      const lifted = clamp(Math.max(d, gone.x)), float = coast(idle);
      first.style.opacity = ((1 - clamp(gone.x)) * clamp(1 - Math.max(0, d) * 1.5)).toFixed(3);
      first.style.transform = `translate3d(0, ${(-lifted * 90).toFixed(1)}px, 0)`;
      first.style.filter = lifted > .02 && lifted < .999 ? `blur(${(lifted * 7).toFixed(1)}px)` : "";
      hint.style.opacity = opened ? "0" : (smooth(1.1, 1.7, life) * clamp(1 - d * 3)).toFixed(3);
      for (const [node, s, rise] of [[second, line, 26], [cta, button, 30]] as const) {
        const shown = clamp(s.x);
        node.style.opacity = shown.toFixed(3);
        node.style.transform = shown < .999 ? `translate3d(0, ${((1 - shown) * rise).toFixed(1)}px, 0)` : "";
      }

      /* 카드 — 블랙홀 한가운데서 소용돌이로 나와 부채꼴로 */
      for (const card of cards) {
        const s = card.out.x, q = clamp(s), turn = (1 - q) * card.swirl, z = SLOTS[card.slot].z;
        const dx = card.x.x * k * s, dy = (mid + card.y.x * k + (calm ? 0 : Math.sin(t * .9 + card.swirl * 3) * 3 * q * float) - holeY) * s;
        const x = dx * Math.cos(turn) - dy * Math.sin(turn) + tiltX.x * (card.slot ? TILT.side : TILT.front), y = holeY + dx * Math.sin(turn) + dy * Math.cos(turn) + tiltY.x * 4;
        card.node.style.visibility = s > .01 ? "inherit" : "hidden";
        card.node.style.opacity = smooth(.01, .1, s).toFixed(3);
        card.node.style.zIndex = String(z);
        card.node.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotateZ(${(card.r.x + (1 - q) * card.spin).toFixed(2)}deg) rotateY(${(card.ry.x + (1 - q) * 64 + tiltX.x * TILT.turn).toFixed(2)}deg) rotateX(${(-tiltY.x * TILT.nod + (1 - q) * 30).toFixed(2)}deg) scale(${(Math.max(.012, s) * card.s.x * k).toFixed(4)})`;
        card.node.style.filter = q < .985 ? `brightness(${(1 + 2.4 * (1 - q)).toFixed(2)})` : "";
      }
    };
    /** 움직임 줄이기 — 모두 제자리에 놓고 한 장만 */
    const settle = () => { for (const s of springs) { s.x = s.to; s.v = 0; } paint(); };

    const step = (dt: number) => {
      life += dt; since += dt; idle += dt;
      if (skyOn || !sky) t += dt * coast(idle);
      /* 아직 안 만졌으면 가끔 살짝 떠올라 보인다 — 밀 수 있다는 표시 */
      if (!opened && !finger && life > poke && idle < 12) { poke = life + 3.8; pull.v += 2.1; }
      /* 손으로 열었을 때만 글 · 단추가 차례로 떠오른다. 다시 온 사람에게는 처음부터 있다 */
      gone.to = opened ? 1 : 0; line.to = opened && (!burst || since > .38) ? 1 : 0; button.to = opened && (!burst || since > .58) ? 1 : 0;
      cards.forEach((card, order) => { card.out.to = opened && since > .13 + order * .085 ? 1 : 0; });
      for (const s of springs) move(s, dt);
    };

    const loop = createHeroLoop({
      raf: cb => requestAnimationFrame(cb), caf: id => cancelAnimationFrame(id),
      frame: now => {
        if (sky && !skyOn) {
          const state = sky.ready();
          if (state === "bad") toStill();
          else if (state === "ok") { skyOn = true; frame.dataset.sky = "on"; resize(); }
        }
        if (calm) { settle(); frame.toggleAttribute("data-rest", !sky || skyOn); return Boolean(sky && !skyOn); }
        /* 가만히 두면 한 장 걸러 그린다 */
        const quiet = idle > 2.5 && life > 3 && since > 2.5;
        skip = quiet && !skip;
        if (skip) return true;
        const ms = last ? now - last : 16; last = now;
        if (!quiet && skyOn) {
          const verdict = governor.frame(ms);
          if (verdict === "still") toStill(); else if (verdict === "resize") resize();
        }
        step(Math.min(ms, 50) / 1000);
        paint();
        const awake = idle < 15 || finger !== null;
        frame.toggleAttribute("data-rest", !awake);
        return awake;
      },
    });
    const wake = () => { idle = 0; frame.removeAttribute("data-rest"); if (!loop.running()) last = 0; loop.setActive(true); };

    /* ── 열기 ── */
    const WHEEL_HOLD = 700, WHEEL_REST = 160, WHEEL_MOST = 1600; // 연 뒤에도 남아 미끄러지는 트랙패드 휠은 멎을 때까지(길어도 1.6초) 삼킨다
    let wheel = 0, openedAt = 0, wheelRest = 0, hold = 0, nudging = 0, shown = false;
    const tell = () => onStart(opened && shown);
    const open = () => {
      if (opened) return;
      opened = true; burst = true; since = 0; openedAt = performance.now(); finger = null; pull.to = 0;
      gone.x = clamp(Math.max(0, pull.x) * 1.5); gone.v = 0;
      const back = document.activeElement === hint;
      frame.dataset.swipe = "open";
      cam.f.to = HERO.open.f; cam.inc.to = HERO.open.inc; cam.dim.to = HERO.open.dim;
      measure();
      window.removeEventListener("keydown", onKey); window.removeEventListener("scroll", onScroll);
      hold = window.setTimeout(freeWheel, WHEEL_HOLD);
      try { localStorage.setItem(SWIPED_KEY, "1"); } catch { /* 저장이 막힌 창 — 다음에 또 닫힌 모습 */ }
      if (back) cta.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
      tell(); wake();
    };
    /* 밀지 않고 누르기만 해도 — 살짝 떠올랐다가 열린다 */
    const nudge = () => { if (opened || nudging) return; wake(); pull.to = .75; nudging = window.setTimeout(open, 190); };

    const bounds = () => stage.getBoundingClientRect();
    const onDown = (event: PointerEvent) => {
      if (opened || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
      finger = { id: event.pointerId, y: event.clientY, last: event.clientY, at: event.timeStamp, speed: 0 }; wake();
    };
    const onMove = (event: PointerEvent) => {
      const mine = finger && finger.id === event.pointerId ? finger : null;
      if (!calm && (mine || event.pointerType === "mouse")) {
        const r = bounds(); wake();
        tiltX.to = clamp((event.clientX - r.left) / r.width * 2 - 1, -1, 1); tiltY.to = clamp((event.clientY - r.top) / r.height * 2 - 1, -1, 1);
      }
      if (!mine || opened) return;
      mine.speed = mix(mine.speed, (mine.last - event.clientY) / Math.max(1, event.timeStamp - mine.at), .5); mine.last = event.clientY; mine.at = event.timeStamp;
      if (Math.abs(mine.y - event.clientY) > 6 && !frame.hasPointerCapture(event.pointerId)) { try { frame.setPointerCapture(event.pointerId); } catch { /* 이미 놓친 손가락 */ } }
      pull.to = pullOf(mine.y - event.clientY, Math.min(H, window.innerHeight));
      if (pull.to > HERO.fire) open();
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") tiltX.to = tiltY.to = 0;
      if (!finger || finger.id !== event.pointerId) return;
      const go = flicked(finger.speed, pull.to); finger = null;
      if (go) open(); else if (!opened && !nudging) pull.to = 0;
    };
    const onLeave = () => { if (!finger) tiltX.to = tiltY.to = 0; };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return; // 확대
      if (opened) {
        clearTimeout(hold);
        if (performance.now() - openedAt > WHEEL_MOST) { freeWheel(); return; }
        event.preventDefault(); hold = window.setTimeout(freeWheel, WHEEL_REST); return;
      }
      event.preventDefault();
      /* 모습은 쉬면 돌아오지만 돌린 만큼은 잊지 않는다 — 한 칸씩 천천히 돌리는 마우스도 열린다 */
      wheel = clamp(wheel + event.deltaY / 420); pull.to = wheel; wake();
      clearTimeout(wheelRest); wheelRest = window.setTimeout(() => { if (!opened && !nudging) pull.to = 0; }, WHEEL_REST);
      if (wheel > HERO.fire) open();
    };
    const freeWheel = () => frame.removeEventListener("wheel", onWheel);
    const onKey = (event: KeyboardEvent) => {
      if (!opensByKey(event.key) || event.altKey || event.ctrlKey || event.metaKey || (event.target as Element | null)?.closest?.("a, button, input, textarea, select")) return;
      event.preventDefault(); nudge();
    };
    /* 밀지 않고 아래 구간으로 간 사람(메뉴 · 머리줄에서 민 손가락) — 돌아오면 펼친 모습 */
    const onScroll = () => { if (passedBy(window.scrollY)) open(); };

    frame.addEventListener("pointerdown", onDown); frame.addEventListener("pointermove", onMove); frame.addEventListener("pointerup", onUp); frame.addEventListener("pointercancel", onUp); frame.addEventListener("pointerleave", onLeave);
    hint.addEventListener("click", nudge);
    /* 옆 카드는 먼저 앞으로, 앞 카드는 그 예시로. 글쇠 · 읽기 프로그램은 바로 간다 */
    const onCard = cards.map(card => (event: MouseEvent) => {
      if (event.detail === 0 || card.slot === 0) return;
      event.preventDefault();
      const front = cards.find(other => other.slot === 0)!;
      front.slot = card.slot; card.slot = 0;
      seat(front); seat(card);
      if (calm) settle(); else wake();
    });
    cards.forEach((card, i) => card.node.addEventListener("click", onCard[i]));

    /* ── 멈춤 ── */
    const onVisibility = () => { last = 0; loop.setVisible(document.visibilityState === "visible"); };
    document.addEventListener("visibilitychange", onVisibility);
    const onScreen = new IntersectionObserver(entries => { const now = entries[entries.length - 1].isIntersecting; last = 0; loop.setOnScreen(now); if (now) wake(); });
    onScreen.observe(frame);
    const onButton = new IntersectionObserver(entries => { shown = entries[entries.length - 1].intersectionRatio >= .5; tell(); }, { threshold: [0, .5, 1] });
    onButton.observe(cta);
    const onLost = () => { toStill(); measure(); paint(); };
    canvas.addEventListener("webglcontextlost", onLost);
    const onMotion = () => { calm = motion.matches; if (calm) { open(); burst = false; line.to = button.to = 1; for (const card of cards) card.out.to = 1; settle(); } else wake(); };
    motion.addEventListener("change", onMotion);

    /* ── 시작 ── */
    measure();
    for (const card of cards) card.x.x = card.x.to;
    governor = createGovernor(Math.min(window.devicePixelRatio || 1, 1.6, Math.sqrt(1_100_000 / (W * full))));
    resize();
    if (opened) { frame.dataset.swipe = "open"; cam.cy.x = cam.cy.to; since = 0; line.to = button.to = 1; if (calm) for (const card of cards) card.out.to = 1; }
    else { frame.dataset.swipe = "closed"; frame.addEventListener("wheel", onWheel, { passive: false }); window.addEventListener("keydown", onKey); window.addEventListener("scroll", onScroll, { passive: true }); }
    /* 크기가 바뀌면 캔버스가 지워진다 — 같은 장면 안에서 바로 다시 그리고, 쉬는 중이었어도 새 자리까지 움직인다 */
    const onSize = new ResizeObserver(() => { measure(); if (calm) settle(); else { paint(); wake(); } });
    onSize.observe(stage); onSize.observe(second); onSize.observe(cta);
    onVisibility(); wake();

    return () => {
      loop.stop(); clearTimeout(nudging); clearTimeout(wheelRest); clearTimeout(hold);
      onSize.disconnect(); onScreen.disconnect(); onButton.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("keydown", onKey); window.removeEventListener("scroll", onScroll); freeWheel();
      frame.removeEventListener("pointerdown", onDown); frame.removeEventListener("pointermove", onMove); frame.removeEventListener("pointerup", onUp); frame.removeEventListener("pointercancel", onUp); frame.removeEventListener("pointerleave", onLeave);
      hint.removeEventListener("click", nudge); cards.forEach((card, i) => card.node.removeEventListener("click", onCard[i]));
      canvas.removeEventListener("webglcontextlost", onLost); motion.removeEventListener("change", onMotion);
    };
  }, [onStart]);

  const shots = {
    homepage: { href: PUBLIC_SAMPLE.href.homepage, label: tr("hero.card.homepage"), image: PUBLIC_SAMPLE.image.homepage, external: false },
    plan: { href: PUBLIC_SAMPLE.href.plan, label: tr("hero.card.plan"), image: PUBLIC_SAMPLE.pages.plan[1], external: false },
    talk: { href: talk.href, label: talk.label, image: { src: "/home-media/intro/price-tile-chat.webp", width: 780, height: 1585 }, external: talk.kind === "store" },
  };
  const lines = (text: string) => text.split("\n").map((line, index) => <span key={index}>{index ? <br /> : null}{line}</span>);

  return <div ref={root} className={styles.frame} style={oursVars("heroSwipe")} data-swipe="wait" data-sky="wait" suppressHydrationWarning>
    <script dangerouslySetInnerHTML={{ __html: HERO_BOOT }} />
    <canvas className={styles.sky} data-hero="sky" aria-hidden="true" />
    <div className={styles.still} data-hero="still" aria-hidden="true" />
    <div className={styles.stage} data-hero="stage">
      <div className={`${styles.text} ${styles.first}`} data-hero="first">
        <h1 id="intro-hero-title" className={styles.title}>{lines(title)}</h1>
        <p className={styles.sub}>{tr("hero.sub")}</p>
      </div>
      <div className={`${styles.text} ${styles.second} ${styles.later}`} data-hero="second"><p className={styles.line}>{lines(tr("hero.free"))}</p></div>
      <div className={`${styles.cards} ${styles.later}`}>
        {CARDS.map(card => {
          const shot = shots[card.id];
          return <a key={card.id} className={styles.card} data-hero={card.id} href={shot.href} aria-label={shot.label} draggable={false} {...(shot.external ? { target: "_blank", rel: "noopener noreferrer" } : {})} style={{ width: card.w, height: card.h, margin: `${-card.h / 2}px 0 0 ${-card.w / 2}px`, borderRadius: card.round }}>
            <img {...shot.image} alt="" decoding="async" draggable={false} />
          </a>;
        })}
      </div>
      <button type="button" className={styles.hint} data-hero="hint"><ChevronUp size={24} strokeWidth={2.2} aria-hidden="true" />{tr("hero.swipe")}</button>
      <div className={`${styles.start} ${styles.later}`} data-hero="start">
        <p className={styles.note}>{PUBLIC_SAMPLE.name} {tr("sample.mark")}</p>
        {start}
      </div>
    </div>
  </div>;
}
