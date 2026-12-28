"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, Check, Maximize2, X } from "lucide-react";
import { AppButton } from "../../../components/app-button";
import { LandingBlocksRenderer } from "../../../components/landing-blocks";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import { useT } from "../../../lib/i18n/client";
import type { LandingDraft } from "../../../lib/landing/domain";
import { createLandingPageData } from "../../../lib/landing/page-data";
import { mockupContentBounds, mockupTrimStyle, type MockupBounds } from "../../../lib/landing/mockup-trim";
import { draftForOption, homepagePickNameKeys, type HomepageDraftOption } from "../../../lib/landing/pick-three";
import { Spinner } from "../PlanLoading";
import styles from "./HomepagePickThree.module.css";

/*
 * 홈페이지 시안 셋 고르기(2026-12-18 사장님 — "사용자가 복잡하게 느껴지면 안 돼").
 *   loading  AI 가 글을 채우는 동안 한 줄
 *   pick     진짜 홈페이지 시안 셋을 넘겨 보며 하나 고른다(카드를 누르면 크게) → 아래 '이걸로 할게요'
 *   photos   고른 홈페이지 위에 사진 동의 시트(화면이 띄운다) 또는 사진 그리는 중
 *   done     완성 — 공개하기(기존 공개) · 고치기(기존 홈페이지 화면)
 * 카드는 캡처 그림이 아니라 진짜 렌더러(LandingBlocksRenderer)를 휴대폰 폭(390px)으로 그려 줄인 것 — 고른 뒤 모습과 같다.
 * AI 시안(option.look — lib/landing/design-look.ts)에 그림 AI 가 그린 시안 그림(option.image)이 있으면 카드 · 크게 보기는 그 그림이다(홈페이지 한 장이 9:16 에 다 들어간다).
 * 그림이 없는 시안은 설계도를 입힌 실제 페이지를 줄여 보인다.
 * 규칙 시험: scripts/homepage-pick-three.test.ts
 */
export type HomepagePickStage = "loading" | "pick" | "photos" | "done";

/*
 * 휴대폰 폭으로 그린 뒤 줄인다 — 렌더러는 자기 폭(clientWidth)으로 휴대폰 배치를 고르는데 transform 은 폭을 바꾸지 않는다.
 *   fit    고르는 카드 — 홈페이지 전체(위에서 아래까지)가 카드 안에 들어가게: scale = min(카드 높이 / 페이지 높이, 카드 폭 / 그린 폭), 가로 가운데.
 *          카드 안 스크롤 없음. 글은 아주 작다 — 배치를 한눈에 보는 것이 목적이다(2026-12-18 사장님 "전체 배치가 보여야").
 *   (없음) 폭에 맞춰 줄이고 위쪽부터 보인다 — 완성 화면, 그리고 고르는 카드의 큰 쪽.
 * 고르는 카드는 둘을 나란히 둔다: 왼쪽 가는 칸에 전체 배치(fit), 오른쪽 넓은 칸에 첫 화면. 전체만 두면 손톱 폭이라 글도 사진도 안 보였다(2026-12-29 화면 점검).
 * 페이지 높이는 사진이 늦게 들어오면 바뀐다 — 안쪽 페이지도 ResizeObserver 로 지켜보고 다시 잰다.
 */
const RENDER_WIDTH = 390;
function ScaledHomepage({ draft, fit = false }: { draft: LandingDraft; fit?: boolean }) {
  const box = useRef<HTMLDivElement | null>(null);
  const inner = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0);
  const [height, setHeight] = useState(0);
  const [left, setLeft] = useState(0);
  useLayoutEffect(() => {
    const outer = box.current, page = inner.current;
    if (!outer || !page) return;
    const measure = () => {
      const boxWidth = outer.clientWidth, boxHeight = outer.clientHeight, pageHeight = page.offsetHeight;
      if (!fit) { setScale(boxWidth / RENDER_WIDTH); setHeight(pageHeight); return; }
      if (!boxWidth || !boxHeight || !pageHeight) return;
      const next = Math.min(boxHeight / pageHeight, boxWidth / RENDER_WIDTH);
      setScale(next); setHeight(pageHeight); setLeft(Math.max(0, (boxWidth - RENDER_WIDTH * next) / 2));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer); observer.observe(page);
    return () => observer.disconnect();
  }, [fit]);
  const data = draft.pageData ?? createLandingPageData(draft, draft.templateId);
  return (
    <div ref={box} className={fit ? styles.fit : styles.sizer} style={fit ? undefined : { height: scale ? Math.ceil(height * scale) : undefined }}
      data-scale={scale ? scale.toFixed(3) : undefined} data-page-height={height || undefined}>
      <div ref={inner} className={styles.scaled} style={{ width: RENDER_WIDTH, left, transform: `scale(${scale})`, visibility: scale ? undefined : "hidden" }} inert aria-hidden="true">
        <LandingBlocksRenderer data={data} />
      </div>
    </div>
  );
}

/** 카드 열쇠 — AI 시안은 설계도 id(셋 모두 같은 디자인이다), 예전 시안은 디자인/색 */
const optionKey = (option: HomepageDraftOption) => option.look?.id ?? `${option.page}/${option.theme ?? "base"}`;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 완성 화면 미리보기를 크게 볼 때 open 값(카드 번호와 겹치지 않게) */
const DONE_FULL = -1;

export function HomepagePickThree({ stage, draft, options, fillFailed, fillLimited = false, saving, drawing = false, drafting = false, error, onChoose, onBack, onClose, onPublish, onEdit }: {
  stage: HomepagePickStage;
  /** loading: AI 시안 셋을 그리는 중인가(글 채우기 뒤) */
  drafting?: boolean;
  /** photos: 사진을 그리는 중인가(동의 시트로 묻는 동안은 아니다) */
  drawing?: boolean;
  /** pick: AI 글을 채운 초안(셋의 바탕) · photos/done: 고른 홈페이지 */
  draft: LandingDraft;
  options: HomepageDraftOption[];
  fillFailed: boolean;
  /** 실패 까닭이 하루 한도 — 까닭을 그대로 말한다 */
  fillLimited?: boolean;
  saving: boolean;
  error: string;
  onChoose: (option: HomepageDraftOption) => void;
  onBack: () => void;
  /** 닫기 — 공개도 고치기도 하지 않고 창만 닫는다(사진 그리는 중 · 완성). 떠 있는 창에는 늘 보이는 닫는 길이 있다(scripts/rule-screen-cover.test.ts) */
  onClose: () => void;
  onPublish: () => void;
  onEdit: () => void;
}) {
  const tr = useT();
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const track = useRef<HTMLDivElement | null>(null);
  const cards = useRef<Array<HTMLDivElement | null>>([]);
  const dialogRef = useDialogFocus<HTMLDivElement>(open !== null, { onEscape: () => setOpen(null) });

  /* 셋의 모습 — 같은 글 · 같은 사진에 디자인과 색만 다르다 */
  const drafts = useMemo(() => options.map((option) => draftForOption(draft, option)), [draft, options]);
  const names = options.map((option) => { const keys = homepagePickNameKeys(option); return tr("homepage.pick.name", { mood: tr(keys.mood), design: tr(keys.design) }); });

  /* 지금 카드 — 넘긴 자리에서 가운데에 가장 가까운 카드 */
  const onScroll = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const center = el.scrollLeft + el.clientWidth / 2;
    let best = 0, gap = Infinity;
    cards.current.forEach((card, i) => { if (!card) return; const d = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center); if (d < gap) { gap = d; best = i; } });
    setIndex(best);
  }, []);
  const goTo = (i: number, focus = false) => {
    const card = cards.current[i];
    const el = track.current;
    if (!card || !el) return;
    el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2, behavior: reducedMotion() ? "auto" : "smooth" });
    setIndex(i);
    if (focus) card.focus({ preventScroll: true });
  };
  const onCardKey = (event: KeyboardEvent<HTMLDivElement>, i: number) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(i); }
    else if (event.key === "ArrowRight" && i < options.length - 1) { event.preventDefault(); goTo(i + 1, true); }
    else if (event.key === "ArrowLeft" && i > 0) { event.preventDefault(); goTo(i - 1, true); }
  };
  useEffect(() => { setOpen(null); }, [stage]);

  /*
   * 덮는 화면 하나가 창(dialog) — 이름은 지금 단계의 제목, 처음 초점도 제목. Tab 은 이 안에서만 돈다(아래 편집 화면은 화면이 inert 로 닫는다).
   * 단계가 바뀌면 새 제목으로 초점을 옮겨 낭독기가 새 단계를 읽는다.
   */
  const headingId = useId();
  /* Esc · 안드로이드 뒤로 — 눈에 보이는 닫는 길과 같은 길(만드는 중 · 고르기: 뒤로 / 사진 그리는 중 · 완성: 닫기) */
  const overlayRef = useDialogFocus<HTMLDivElement>(true, { initialFocus: () => document.getElementById(headingId), onEscape: () => (stage === "photos" || stage === "done" ? onClose() : onBack()) });
  useEffect(() => { document.getElementById(headingId)?.focus({ preventScroll: true }); }, [stage, headingId]);

  const done = stage === "done";
  /* 크게 보기 — 고르는 화면의 카드(번호) 또는 완성 화면의 미리보기(DONE_FULL, 고른 홈페이지) */
  const fullDraft = open === DONE_FULL ? draft : open !== null ? drafts[open] : undefined;
  const fullImage = open !== null && open !== DONE_FULL ? options[open]?.image : undefined;
  return (
    <div ref={overlayRef} className={styles.overlay} data-pick-stage={stage} role="dialog" aria-modal="true" aria-labelledby={headingId}>
      {stage === "loading" && (<>
        <header className={styles.head}>
          <button type="button" className={styles.back} aria-label={tr("homepage.pick.back")} onClick={onBack}><ArrowLeft size={22} aria-hidden="true" /></button>
        </header>
        <div className={styles.loading} role="status" aria-live="polite"><Spinner /><h1 id={headingId} tabIndex={-1} className={styles.loadingTitle}>{tr(drafting ? "homepage.pick.drafting" : "homepage.pick.loading")}</h1></div>
      </>)}

      {(stage === "photos" || done) && <>
        {/* 닫기 — 공개도 고치기도 하지 않고 나가는 길. 창 맨 위 줄에 늘 보인다(내용을 내려도) */}
        <header className={`${styles.head} ${styles.headEnd}`}>
          <button type="button" className={styles.back} data-cover-close="" aria-label={tr("homepage.pick.close")} onClick={onClose}><X size={22} aria-hidden="true" /></button>
        </header>
        <div className={styles.doneScroll}>
          {done
            ? <div className={styles.doneHead}>
                <span className={styles.check} aria-hidden="true"><Check size={26} strokeWidth={3} /></span>
                <h1 id={headingId} tabIndex={-1} className={styles.doneTitle}>{tr("homepage.pick.done.title")}</h1>
                <p className={styles.sub}>{tr("homepage.pick.done.sub")}</p>
              </div>
            : <div className={styles.doneHead} role="status" aria-live="polite">
                <h1 id={headingId} tabIndex={-1} className={styles.srOnly}>{tr("homepage.pick.title")}</h1>
                {drawing && <><Spinner /><p className={styles.sub}>{tr("homepage.pick.drawing")}</p></>}
              </div>}
          {done
            ? <div className={styles.donePreview} role="button" tabIndex={0} aria-label={tr("homepage.pick.done.open")} onClick={() => setOpen(DONE_FULL)}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(DONE_FULL); } }}>
                <ScaledHomepage draft={draft} />
                <span className={styles.zoom} aria-hidden="true"><Maximize2 size={13} aria-hidden="true" />{tr("homepage.pick.zoom")}</span>
              </div>
            : <div className={styles.donePreview}><ScaledHomepage draft={draft} /></div>}
        </div>
        {done && (
          <div className={styles.foot}>
            <AppButton type="button" variant="primary" size="large" className={styles.primary} onClick={onPublish}>{tr("homepage.pick.done.publish")}</AppButton>
            <button type="button" className={styles.editLink} onClick={onEdit}>{tr("homepage.pick.done.edit")}</button>
          </div>
        )}
      </>}

      {stage === "pick" && <>
      <header className={styles.head}>
        <button type="button" className={styles.back} aria-label={tr("homepage.pick.back")} onClick={onBack}><ArrowLeft size={22} aria-hidden="true" /></button>
        {/* 보이는 위치 표시는 아래 점 하나 — '1 / 3'은 낭독기에만 */}
        <span className={styles.srOnly} aria-live="polite" aria-atomic="true">{tr("homepage.pick.counter", { n: index + 1, total: options.length })}</span>
      </header>
      <div className={styles.titles}>
        <h1 id={headingId} tabIndex={-1} className={styles.title}>{tr("homepage.pick.title")}</h1>
        {fillFailed && <p className={styles.note} role="status">{fillLimited ? tr("homepage.pick.fillLimit") : tr("homepage.pick.fillFailed")}</p>}
        {options.some((option) => option.image) && <p className={styles.mockupNote}>{tr("homepage.pick.mockupNote")}</p>}
      </div>
      <div ref={track} className={styles.track} onScroll={onScroll} role="group" aria-roledescription={tr("homepage.pick.carousel")} aria-label={tr("homepage.pick.title")}>
        {drafts.map((item, i) => { const name = names[i]; return (
          <div key={optionKey(options[i])} className={styles.slide}>
            <div ref={(node) => { cards.current[i] = node; }} className={styles.card} data-current={i === index || undefined}
              role="button" tabIndex={0} aria-label={tr("homepage.pick.open", { name })}
              onClick={() => setOpen(i)} onKeyDown={(event) => onCardKey(event, i)} onFocus={() => { if (i !== index) goTo(i); }}>
              {options[i].image ? <img className={styles.mockup} src={options[i].image} alt="" data-pick-mockup="" /> : <div className={styles.pair}><div className={styles.whole}><ScaledHomepage draft={item} fit /></div><div className={styles.first}><ScaledHomepage draft={item} /></div></div>}
              <span className={styles.zoom} aria-hidden="true"><Maximize2 size={13} aria-hidden="true" />{tr("homepage.pick.zoom")}</span>
            </div>
            <p className={styles.name} aria-hidden="true">{name}</p>
          </div>
        ); })}
      </div>
      <div className={styles.dots}>
        {options.map((option, i) => (
          <button key={optionKey(option)} type="button" className={styles.dot} data-current={i === index || undefined}
            aria-label={tr("homepage.pick.dot", { n: i + 1 })} aria-current={i === index ? "true" : undefined} onClick={() => goTo(i)} />
        ))}
      </div>
      <div className={styles.foot}>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <AppButton type="button" variant="primary" size="large" className={styles.primary} disabled={saving} onClick={() => onChoose(options[index])}>
          {saving ? <><Spinner /><span>{tr("homepage.pick.choosing")}</span></> : tr("homepage.pick.choose")}
        </AppButton>
      </div>
      </>}

      {fullDraft && (
        <div ref={dialogRef} className={styles.full} role="dialog" aria-modal="true" aria-label={open === DONE_FULL ? tr("homepage.pick.done.open") : names[open!]}>
          <button type="button" className={styles.close} onClick={() => setOpen(null)}><X size={18} aria-hidden="true" /><span>{tr("homepage.pick.close")}</span></button>
          <div className={styles.fullBody}>
            {fullImage
              ? <TrimmedMockup src={fullImage} />
              : <div inert aria-hidden="true"><LandingBlocksRenderer data={fullDraft.pageData ?? createLandingPageData(fullDraft, fullDraft.templateId)} /></div>}
          </div>
        </div>
      )}
    </div>
  );
}

/** 그림을 읽을 때 줄이는 폭 — 여백 찾기에는 이만하면 충분하고 빠르다 */
const TRIM_READ_WIDTH = 240;

/*
 * 크게 보기의 시안 그림 — 그림 AI 가 남긴 양옆 여백을 잘라 홈페이지가 화면 폭을 채운다(lib/landing/mockup-trim.ts).
 * 그림을 한 번 더 읽어(저장소가 다른 사이트의 읽기를 허용한다) 작은 캔버스에서 여백을 찾는다. 못 읽거나 확실하지 않으면 예전 그대로(폭 100%).
 */
function TrimmedMockup({ src }: { src: string }) {
  const [bounds, setBounds] = useState<MockupBounds | null>(null);
  useEffect(() => {
    let live = true;
    setBounds(null);
    const probe = new Image();
    if (!src.startsWith("data:")) probe.crossOrigin = "anonymous";
    probe.onload = () => {
      if (!live || !probe.naturalWidth || !probe.naturalHeight) return;
      try {
        const width = Math.min(TRIM_READ_WIDTH, probe.naturalWidth);
        const height = Math.max(1, Math.round((probe.naturalHeight * width) / probe.naturalWidth));
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return;
        context.drawImage(probe, 0, 0, width, height);
        setBounds(mockupContentBounds(context.getImageData(0, 0, width, height).data, width, height));
      } catch { /* 읽지 못하면(다른 사이트 그림 · 캔버스 없음) 자르지 않는다 */ }
    };
    probe.src = src;
    return () => { live = false; probe.onload = null; };
  }, [src]);
  return (
    <div className={styles.mockupFull} data-mockup-trimmed={bounds ? "" : undefined}>
      <img className={styles.mockupFullImage} src={src} alt="" style={mockupTrimStyle(bounds) ?? undefined} />
    </div>
  );
}
