"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import localFont from "next/font/local";
/*
 * 손님이 보는 홈페이지 한글 글꼴 — Pretendard(OFL). 글자 범위별로 92조각이라 쓰인 글자 조각만 받는다.
 * 예전에는 이름만 적혀 있고 파일을 싣지 않아, 안드로이드·윈도에서는 기기 기본 글꼴로 나와
 * 기기마다 모양·굵기가 달랐다. 본 서비스 화면은 애플 시스템 글꼴을 그대로 쓴다(globals.css).
 */
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import { layoutPage, childBox, type MobileLayout, type Box } from "../lib/landing/brainwave/mobile-layout";
import { runBrainwaveButton } from "../lib/landing/brainwave/button-action";
import { BUSINESS_NODE_STYLES, restorableSections } from "../lib/landing/brainwave/business-content";
import { renderBrainwaveMobile } from "./brainwave-mobile";
import { BrainwaveBusinessMobile } from "./brainwave-business-mobile";
import { businessNeedsFlow } from "../lib/landing/brainwave/layout-safety";
import { sectionNameKo } from "../lib/landing/brainwave/section-names";
import { responsivePhotoProps } from "../lib/landing/responsive-image";
import type { BrainwaveLayoutHint } from "../lib/landing/layout-hint";
import dualStyles from "./brainwave-stage.module.css";

/*
 * 킷 글꼴 Gilroy 는 유료라 못 싣는다. 폭·굵기가 가장 가까운 무료 글꼴 Urbanist 를
 * 영문에 쓴다 — Pretendard 로만 받치면 글이 킷보다 넓어져 줄이 하나 더 생기고,
 * 칸이 고정이라 아래 글과 겹쳤다(상담 페이지 "Get a free consultancy…").
 * 빌드 때 내려받아 같이 배포하므로 보는 쪽에서 외부 요청이 없다.
 */
// 글꼴은 저장소에 둔다(Google Fonts 라틴 가변 글꼴, SIL OFL) — 빌드 중 Google 에서 받다가 끊기면 배포가 통째로 실패했다
/*
 * preload: false — 이 파일을 불러오는 화면 묶음이 넓어(첫 화면·로그인·내 사업·약관 등) 쓰지도 않는 두 글꼴(약 63KB)을 화면마다 미리 받았다(점검 r42-B).
 * 글꼴을 쓰는 화면(공개 홈페이지·편집기)은 원래도 미리 받기 없이 CSS 가 필요할 때 받는다 — 모양은 같다.
 */
const latin = localFont({ src: "./fonts/urbanist-latin.woff2", weight: "400 800", variable: "--bw-latin", display: "swap", preload: false });
const rubik = localFont({ src: "./fonts/rubik-latin.woff2", weight: "400 700", variable: "--bw-rubik", display: "swap", preload: false });

/*
 * Brainwave.io 킷 페이지를 노드 그대로 그린다.
 *
 * scripts/brainwave-convert.py 가 만든 트리(절대 좌표, 1600px 캔버스)를 한 칸도
 * 바꾸지 않고 그린 뒤, 보는 쪽 폭에 맞춰 통째로 줄인다(transform: scale).
 * 그래서 어느 폭에서도 킷과 같은 비율이다 — 글이 다시 흐르거나 칸이 옮겨 가지
 * 않는다. 폰에서는 작게 보이지만 '정확히 그 페이지'다.
 *
 * 글과 사진은 노드 id 로 바꿔 끼운다(overrides). 그 밖의 것은 건드릴 수 없다.
 */
export type BrainwaveNode = {
  tag: string;
  id?: string;
  name?: string;
  st?: Record<string, string>;
  src?: string;
  text?: string;
  ch?: BrainwaveNode[];
};

export type BrainwavePageData = {
  id: string;
  w: number;
  h: number;
  root: BrainwaveNode;
  slots: { text: Array<{ id: string; text: string }>; image: Array<{ id: string; src: string }> };
};

export type BrainwaveOverrides = { contentMode?: "business"; texts?: Record<string, string>; images?: Record<string, string>; links?: Record<string, string>; sizes?: Record<string, number>; hidden?: string[]; order?: string[] };

/*
 * 숨긴 자리(hidden) 펼치기 — 섹션 id 하나를 숨기면 그 안의 글·사진·버튼 id 전부가
 * 숨는다. 데스크톱 트리는 노드를 안 그리면 하위가 저절로 빠지지만, 손으로 짠
 * 모바일판은 잎 id 로 하나씩 읽으므로 이 확장 집합이 필요하다.
 */
export function expandHidden(root: BrainwaveNode, hidden: string[] | undefined): Set<string> {
  const out = new Set<string>(hidden ?? []);
  if (!out.size) return out;
  const collect = (n: BrainwaveNode) => { if (n.id) out.add(n.id); n.ch?.forEach(collect); };
  const walk = (n: BrainwaveNode) => {
    if (n.id && out.has(n.id)) { collect(n); return; }
    n.ch?.forEach(walk);
  };
  walk(root);
  return out;
}

/*
 * 섹션 밴드 — 킷 트리 최상위 그룹 하나가 화면의 섹션 하나다.
 *
 * 킷 좌표는 두 겹이다: 최상위 그룹(섹션)과 display:contents 래퍼 안의 상자는
 * 페이지 px 로, 상자 '안'의 잎은 그 상자 기준(%·calc)으로 적혀 있다. 그래서
 * 섹션 하나를 '통째로'(하위 페이지-닻 노드 전부 같은 양만큼) 옮기면 안 깨진다.
 * 예전엔 노드별로 부분 시프트를 했는데, 섹션들이 세로로 겹치는 킷 특성상 서로
 * 밀려 들어가 페이지 전체가 깨져 보였다 — 밴드 단위 이동으로 바꿨다.
 */
const pxOf = (v: string | undefined) => (v && /^-?[\d.]+px$/.test(v) ? parseFloat(v) : null);

export type SectionBand = { id: string; name: string; y0: number; delta: number };

/** 최상위 섹션들을 위→아래 순서로. delta 는 다음 섹션 시작까지의 키(마지막은 페이지 끝까지) */
export function sectionBands(page: BrainwavePageData): SectionBand[] {
  const extent = (n: BrainwaveNode): number | null => {
    let y0 = Infinity;
    const visit = (m: BrainwaveNode) => {
      if (m.tag === "#" || m.tag === "br") return;
      const top = pxOf(m.st?.top);
      if (top !== null) y0 = Math.min(y0, top);
      if (m.st?.display === "contents" || top === null) m.ch?.forEach(visit);
    };
    visit(n);
    return y0 === Infinity ? null : y0;
  };
  const items = (page.root.ch ?? [])
    .filter((n) => n.tag !== "#" && n.tag !== "br" && n.id)
    .map((n) => ({ n, y0: extent(n) }))
    .filter((x): x is { n: BrainwaveNode; y0: number } => x.y0 !== null)
    .sort((a, b) => a.y0 - b.y0);
  return items.map((x, i) => ({
    id: x.n.id!,
    name: x.n.name ?? "",
    y0: x.y0,
    delta: Math.max(0, (i + 1 < items.length ? items[i + 1].y0 : page.h) - x.y0),
  }));
}

/*
 * 보이는 섹션들의 최종 순서.
 * order 는 편집기가 저장한 전체 순서다. 목록에 없는 섹션(예: 방금 복원한 것)은
 * 원래 자리(자연 순서의 그 슬롯)에 남는다 — 끝에 붙이면 복원할 때마다 헝클어진다.
 */
export function orderedSections(bands: SectionBand[], hidden: string[] | undefined, order: string[] | undefined): SectionBand[] {
  const hiddenSet = new Set(hidden ?? []);
  const natural = bands.filter((b) => !hiddenSet.has(b.id));
  const listed = (order ?? []).filter((id) => natural.some((b) => b.id === id));
  if (listed.length < 2) return natural;
  const seq = [...natural];
  const slots = natural.map((b, i) => (listed.includes(b.id) ? i : -1)).filter((i) => i >= 0);
  slots.forEach((slot, k) => { seq[slot] = natural.find((b) => b.id === listed[k])!; });
  return seq;
}

/** 숨긴 섹션이 있던 자리 — 편집기가 '되살리기' 줄을 그 위치에 띄운다 */
type RestoreStrip = { id: string; name: string; y: number };

function sectionLayout(page: BrainwavePageData, hidden: string[] | undefined, order: string[] | undefined): { root: BrainwaveNode; h: number; strips: RestoreStrip[] } {
  if (!hidden?.length && !order?.length) return { root: page.root, h: page.h, strips: [] };
  const bands = sectionBands(page);
  if (!bands.length) return { root: page.root, h: page.h, strips: [] };
  const hiddenSet = new Set(hidden ?? []);
  const seq = orderedSections(bands, hidden, order);
  /* 새 시작 위치 — 순서대로 키(delta)를 쌓는다 */
  const newY0 = new Map<string, number>();
  let y = Math.min(...bands.map((b) => b.y0));
  for (const b of seq) { newY0.set(b.id, y); y += b.delta; }
  const totalHidden = bands.filter((b) => hiddenSet.has(b.id)).reduce((a, b) => a + b.delta, 0);
  const h = Math.max(200, page.h - totalHidden);
  /* 숨긴 섹션의 빈 자리 = 자연 순서에서 그 다음 보이는 섹션의 새 위치 */
  const strips: RestoreStrip[] = bands.filter((b) => hiddenSet.has(b.id)).map((b) => {
    const nextVis = bands.find((v) => v.y0 > b.y0 && !hiddenSet.has(v.id));
    return { id: b.id, name: b.name, y: nextVis ? newY0.get(nextVis.id) ?? h : h };
  });
  /* 섹션 하나를 통째로 s 만큼 이동 — 하위의 페이지-닻 px top 전부 */
  const shiftNode = (n: BrainwaveNode, s: number): BrainwaveNode => {
    if (n.tag === "#" || n.tag === "br") return n;
    const top = pxOf(n.st?.top);
    const passThrough = n.st?.display === "contents" || top === null;
    const ch = passThrough ? n.ch?.map((c) => shiftNode(c, s)) : n.ch;
    if (top !== null) return { ...n, st: { ...n.st, top: `${top + s}px` }, ch };
    return ch === n.ch ? n : { ...n, ch };
  };
  const root = {
    ...page.root,
    ch: page.root.ch?.map((c) => {
      const target = c.id ? newY0.get(c.id) : undefined;
      if (target === undefined) return c;
      const band = bands.find((b) => b.id === c.id)!;
      const s = target - band.y0;
      return s === 0 ? c : shiftNode(c, s);
    }),
  };
  return { root, h, strips };
}

/** 편집기에서 자리를 눌렀을 때 — button 은 버튼 판, restore 는 숨긴 섹션 되살리기 */
export type BrainwavePick = (kind: "text" | "image" | "button" | "restore", id: string, el: HTMLElement) => void;

/*
 * 머리글의 가로 메뉴 줄 — "Demos    Pages    Support    Contact"처럼 짧은
 * 낱말들을 넓은 공백(4칸 이상)으로 벌린 글 노드. 모바일에서 이 줄을 숨기는
 * 판정과 같은 기준이다. 편집기는 이 줄에 메뉴 판(항목 이름·링크)을 열고,
 * 공개 화면은 항목마다 links["노드id@번호"] 대로 누를 수 있게 span 으로 감싼다.
 */
export function menuItemsOf(text: string): string[] | null {
  if (!text || text.includes("\n")) return null;
  const tokens = text.split(/\s{4,}/).map((t) => t.trim()).filter(Boolean);
  return tokens.length >= 3 && tokens.every((t) => t.length <= 8) ? tokens : null;
}


/* 킷 글꼴 Gilroy 는 한글이 없다 — Pretendard 로 받친다. 크기·자간·줄간은 킷 값 그대로. */
const FONT_FALLBACK: Record<string, string> = {
  Gilroy: 'var(--bw-latin), Pretendard, "Pretendard Variable", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
  Rubik: 'var(--bw-rubik), Pretendard, "Pretendard Variable", "Apple SD Gothic Neo", sans-serif',
};

function nodeStyle(st: Record<string, string> | undefined): CSSProperties {
  if (!st) return {};
  const out: Record<string, string> = { ...st };
  if (out.fontFamily && FONT_FALLBACK[out.fontFamily]) out.fontFamily = FONT_FALLBACK[out.fontFamily];
  /*
   * 사이트 전역에 `body * { letter-spacing: 0 !important }` 가 있어 인라인 자간이
   * 죽는다 — 킷 제목은 -2px 자간이라 그게 빠지면 한 줄이 더 생겨 아래 글과
   * 겹쳤다. 변수로 넘기고 더 센 규칙(.bw-canvas [style*=--bw-ls])이 다시 건다.
   */
  if (out.letterSpacing) { out["--bw-ls"] = out.letterSpacing; delete out.letterSpacing; }
  return out as CSSProperties;
}

export function BrainwaveNodeView({
  node,
  overrides,
  parentId,
  onPick,
  inButton,
}: {
  node: BrainwaveNode;
  overrides?: BrainwaveOverrides;
  parentId?: string;
  /** 편집기에서 — 글/사진/버튼 자리를 누르면 알린다 */
  onPick?: BrainwavePick;
  /** 조상 중에 버튼이 있다 — 안쪽 글·중첩 버튼은 손대지 않고 버튼 루트가 받는다 */
  inButton?: boolean;
}) {
  const id = node.id ?? parentId;
  if (node.tag === "#") return <>{node.text}</>;
  if (node.tag === "br") return <br />;
  /* 숨긴 자리 — 그리지 않는다(섹션이면 하위 전부가 여기서 같이 빠진다) */
  if (node.id && overrides?.hidden?.includes(node.id)) return null;
  if (node.tag === "img") {
    const isPhoto = node.src && !node.src.endsWith(".svg");
    const src = (isPhoto && id && overrides?.images?.[id]) || node.src || "";
    /*
     * 바꿔 끼운 사진은 자리를 채우게 자른다 — 킷 사진 자리는 가로·세로 100%로 늘려 그려서,
     * 비율이 다른 사진(업종 사진·사장님 사진)을 넣으면 찌그러졌다(상품 칸은 세로로 긴 102×182).
     * 킷 원본 사진은 자리 비율에 맞춰 잘라 둔 것이라 그대로 둔다.
     */
    const swapped = isPhoto && src !== node.src;
    return (
      <img
        alt=""
        {...(isPhoto ? responsivePhotoProps(src) : {})}
        src={src}
        style={swapped ? { ...nodeStyle(node.st), objectFit: "cover" } : nodeStyle(node.st)}
        draggable={false}
        data-bw-image={isPhoto && id ? id : undefined}
        onClick={onPick && isPhoto && id ? (e) => { e.stopPropagation(); onPick("image", id, e.currentTarget); } : undefined}
      />
    );
  }
  const hasText = node.ch?.some((c) => c.tag === "#");
  const text = hasText && node.id && overrides?.texts?.[node.id];
  /*
   * 킷의 단추(이름에 Button 이 든 노드) — 가장 바깥 버튼 노드만 버튼으로 삼는다
   * (킷은 "Button / Solid" 안에 "Button 1" 이 겹으로 들어 있다).
   *   공개 화면: 누르면 links 에 적힌 대로 움직인다(기본: 아래 문의 양식으로).
   *   편집기: 누르면 버튼 판(글자·이동할 곳)을 연다 — 안쪽 글은 따로 안 잡는다.
   */
  const isButton = !inButton && /button/i.test(node.name ?? "") && Boolean(node.id);
  const act = isButton
    ? (e: React.MouseEvent<HTMLDivElement> | React.KeyboardEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (onPick) onPick("button", node.id!, e.currentTarget as HTMLElement);
        else runBrainwaveButton(overrides?.links, node.id!);
      }
    : undefined;
  /* 태그는 div/p/span 뿐이다 — 타입은 div 로 둔다 */
  const Tag = (["div", "p", "span"].includes(node.tag) ? node.tag : "div") as "div";
  /*
   * 메뉴 줄이면 항목을 span 으로 감싼다 — 글자·공백은 원문 그대로라 픽셀이 안
   * 변하고, 공개 화면에서 링크가 걸린 항목만 눌린다(없으면 장식 그대로).
   */
  const rawText = hasText && node.id && !inButton && !isButton
    ? (typeof text === "string" ? text : (node.ch ?? []).every((c) => c.tag === "#") ? (node.ch ?? []).map((c) => c.text ?? "").join("") : "")
    : "";
  const menu = rawText ? menuItemsOf(rawText) : null;
  let menuIdx = -1;
  const children: ReactNode = menu
    ? rawText.split(/(\s{4,})/).map((part, i) => {
        if (!part.trim()) return part;
        menuIdx += 1;
        const key = `${node.id}@${menuIdx}`;
        const link = overrides?.links?.[key];
        const live = !onPick && link && link !== "none";
        return (
          <span
            key={i}
            data-bw-mi={menuIdx}
            role={live ? "link" : undefined}
            tabIndex={live ? 0 : undefined}
            style={live ? { cursor: "pointer" } : undefined}
            onClick={live ? (e) => { e.stopPropagation(); runBrainwaveButton(overrides?.links, key); } : undefined}
            onKeyDown={live ? (e) => { if (e.key === "Enter") runBrainwaveButton(overrides?.links, key); } : undefined}
          >{part}</span>
        );
      })
    : text !== undefined && text !== false
      ? text
      : node.ch?.map((c, i) => <BrainwaveNodeView key={i} node={c} overrides={overrides} parentId={id} onPick={onPick} inButton={inButton || isButton} />);
  /*
   * 글씨 크기 배율(프리셋).
   *
   * px 로 적힌 크기·줄간이면 함께 배율을 곱하고, 크기를 상속받는 노드면
   * em 으로 건다. 킷 칸은 절대좌표라 무한정 키울 수 없어 배율 자체를
   * 스키마(0.7~1.5)에서 못박았다.
   */
  const sizeScale = hasText && node.id ? overrides?.sizes?.[node.id] : undefined;
  const style = nodeStyle(node.st);
  if (overrides?.contentMode === "business" && node.id) Object.assign(style, BUSINESS_NODE_STYLES[node.id]);
  if (sizeScale && sizeScale !== 1) {
    const scalePx = (value: unknown) => {
      const n = typeof value === "string" && value.endsWith("px") ? parseFloat(value) : null;
      return n !== null && Number.isFinite(n) ? `${Math.round(n * sizeScale * 10) / 10}px` : null;
    };
    style.fontSize = scalePx(style.fontSize) ?? `${sizeScale}em`;
    const lh = scalePx(style.lineHeight);
    if (lh) style.lineHeight = lh;
  }
  return (
    <Tag
      style={style}
      data-bw-text={hasText && node.id && !inButton && !isButton ? node.id : undefined}
      data-bw-btn={isButton ? node.id : undefined}
      data-bw-node={onPick && node.id ? node.id : undefined}
      role={isButton ? "button" : undefined}
      tabIndex={isButton ? 0 : undefined}
      onClick={act ?? (onPick && hasText && node.id && !inButton ? (e: React.MouseEvent<HTMLDivElement>) => { e.stopPropagation(); onPick("text", node.id!, e.currentTarget); } : undefined)}
      onKeyDown={isButton ? (e: React.KeyboardEvent<HTMLDivElement>) => { if (e.key === "Enter" || e.key === " ") act?.(e); } : undefined}
    >
      {children}
    </Tag>
  );
}

/*
 * 모바일 자동 재배치(lib/landing/brainwave/mobile-layout.ts) 그리기.
 * stack 은 세로로 쌓고(배경은 뒤에 깔고), leaf 는 원래 좌표 그대로 폭에 맞춰 줄인다.
 */
function MobileView({ layout, width, overrides, onPick, parentBox }: { layout: MobileLayout; width: number; overrides?: BrainwaveOverrides; onPick?: BrainwavePick; parentBox?: { x: number; w: number } }) {
  if (layout.kind === "leaf") {
    /*
     * 머리카락 두께 잎은 그리지 않는다.
     *
     * 킷의 예약 바에는 칸 사이 1px 세로 구분선(imgLine*.svg)이 있다. 가로로 나란할
     * 때는 얇은 줄이지만, 폰에서 세로로 쌓으면 폭 1px·높이 94px 짜리 '보이지 않는
     * 구멍'이 되어 매장 고르기와 날짜 고르기 사이가 뻥 뚫려 보였다(실측).
     * 폭이 몇 px 뿐인 잎은 세로 쌓기에서 아무 정보도 주지 못한다 — 건너뛴다.
     * (가로로 긴 1px 가로줄은 구분선 역할을 하므로 그대로 둔다.)
     */
    if (layout.box.w <= 6) return null;
    /*
     * 글만 있는 잎은 줄이지 않고 다시 흐르게 한다 — 769px 짜리 가운데 제목을 그대로
     * 줄이면 16px 이 된다. 75% 까지만 줄이고 나머지는 줄바꿈으로 받는다(zoom 은
     * transform 과 달리 높이에 반영되므로 아래 내용이 밀린다).
     */
    const textish = (n: BrainwaveNode): boolean => n.tag === "p" || n.tag === "span" || n.tag === "br" || n.tag === "#" || (n.tag !== "img" && (n.ch ?? []).length > 0 && (n.ch ?? []).every(textish));
    const textOnly = layout.nodes.every(textish);

    /*
     * 글이 읽을 수 없게 작아지면 줄이지 말고 다시 흐르게 한다.
     *
     * 아이콘이 하나 섞였다는 이유로 '글만 있는 잎'에서 빠지면, 넓은 줄이 통째로
     * 줄어들며 16px 글자가 4.4px 이 됐다(실측). 아무리 킷 모양을 지켜도 못 읽으면
     * 소용이 없다.
     *
     * 판정은 배율이 아니라 '줄인 뒤 실제 글자 크기'로 한다. 처음에는 배율 0.55 로
     * 잡았는데, 배율 0.65 짜리가 10.5px, 0.59 가 8.9px 로 남았다 — 원래 글자가
     * 작으면 배율이 높아도 못 읽는다. 12px 을 밑돌면 흐름 배치로 넘긴다
     * (흐름 배치의 최소 배율 0.75 와도 맞는 기준이다: 16px × 0.75 = 12px).
     */
    const rawScale = Math.min(1, width / Math.max(1, layout.box.w));
    const hasText = (n: BrainwaveNode): boolean => (n.ch ?? []).some((c) => (c.tag === "#" && (c.text ?? "").trim().length > 1) || hasText(c));
    /*
     * 이 잎에서 '실제 글이 찍히는' 가장 작은 글자 크기 — 상속을 따라 계산한다.
     *
     * 처음에는 명시된 fontSize 만 모았는데, 제목만 20px 로 명시되고 본문 글이
     * 크기 지정 없이(=기본 16) 들어 있는 잎에서 기준이 20 이 되어 통과해 버렸다.
     * 그 본문이 0.65 배로 줄면 10.5px — 실측으로 남아 있던 작은 글자가 이것이다.
     * 글자 크기는 부모에서 상속되므로, 글 노드에 닿을 때까지 물려 내려간 값으로 잰다.
     */
    const minFont = (n: BrainwaveNode, inherited = 16): number => {
      const own = parseFloat((n.st ?? {}).fontSize ?? "");
      const eff = Number.isFinite(own) && own > 0 ? own : inherited;
      const hasDirectText = (n.ch ?? []).some((c) => c.tag === "#" && (c.text ?? "").trim().length > 1);
      const kids = (n.ch ?? []).filter((c) => c.tag !== "#" && c.tag !== "br").map((c) => minFont(c, eff));
      return Math.min(hasDirectText ? eff : Infinity, ...(kids.length ? kids : [Infinity]));
    };
    const smallest = Math.min(...layout.nodes.map((n) => minFont(n)));
    const basis = Number.isFinite(smallest) ? smallest : 16;
    const tooSmallToRead = basis * rawScale < 12 && layout.nodes.some(hasText);

    if (textOnly || tooSmallToRead) {
      const s = Math.max(0.75, Math.min(1, width / Math.max(1, layout.box.w)));
      /* 킷 DOM 은 z 순서라 설명이 제목보다 앞에 올 수 있다 — 세로 위치대로 다시 세운다 */
      /*
       * 데스크톱용 가로 메뉴 줄은 폰에서 뺀다.
       *
       * 킷은 "메뉴    공간    예약    오시는 길"처럼 짧은 낱말들을 넓은 공백으로
       * 벌려 한 글줄에 심어 두었다. 폰 폭에서는 어떻게 접어도 흉하고, 미리보기라
       * 눌리지도 않는다 — 실제 모바일 사이트들이 메뉴를 숨기는 이유 그대로 뺀다.
       * 판정: 4칸 이상 공백으로 벌어진 짧은 낱말이 3개 이상인 글 노드.
       */
      const isMenuRow = (n: BrainwaveNode): boolean => {
        const raw = (n.ch ?? []).filter((c) => c.tag === "#").map((c) => c.text ?? "").join("");
        const tokens = raw.split(/\s{4,}/).map((t) => t.trim()).filter(Boolean);
        return tokens.length >= 3 && tokens.every((t) => t.length <= 8);
      };
      const flow = (n: BrainwaveNode, box: Box): BrainwaveNode => {
        const kids = (n.ch ?? []).map((c, i) => ({ c, i, y: c.tag === "#" || c.tag === "br" ? null : (childBox(c, box)?.y ?? null) }))
          .filter(({ c }) => !(c.tag !== "#" && c.tag !== "br" && isMenuRow(c)));
        const ordered = kids.every((k) => k.y === null) ? kids : [...kids].sort((a, b) => (a.y ?? a.i) - (b.y ?? b.i));
        /*
         * 사진·아이콘은 폭을 100% 로 늘리지 않는다.
         *
         * 이 흐름 배치는 원래 '글만 있는 잎' 전용이었다. 이제 글이 너무 작아지는
         * 잎도 여기로 오는데, 그 안에는 아이콘이 섞여 있다. 전부 100% 로 늘리면
         * 20px 짜리 아이콘이 화면 폭만큼 커진다. 원래 크기를 지키되 화면은 넘지 않게 둔다.
         */
        /*
         * 사진·아이콘은 킷에서의 실제 상자 크기(px)로 고정한다.
         * 킷 아이콘은 흔히 48px 상자 안에서 width:100% 로 그려지는데, 흐름 배치가
         * 상자를 풀면 100% 의 기준이 화면 폭이 되어 컵 아이콘이 600px 로 뻥튀기됐다
         * (실측 — 사진을 덮는 거대한 컵). 재던 시점의 상자 폭을 px 로 박아 준다.
         */
        const isImg = n.tag === "img" || n.tag === "svg";
        /* flow 의 box 인자는 이 노드 자신의 상자다(호출부가 childBox 로 풀어 넘긴다) */
        const sizing: Record<string, string> = isImg
          ? { width: `${Math.max(1, Math.round(box.w))}px`, maxWidth: "100%", height: "auto" }
          : { width: "100%", maxWidth: "100%", height: "auto" };
        return {
          ...n,
          /*
           * whiteSpace 는 normal — pre-wrap 이 아니다.
           * 킷은 메뉴 항목들을 한 글줄 안에서 넓은 공백으로 벌려 두었는데, pre-wrap 은
           * 그 공백을 그대로 살려 313px 잎에서 줄이 넘쳐 "예약·오시는 길"이 잘려 보였다.
           * 줄바꿈은 <br> 요소로 들어오므로 normal 로 해도 살아남는다.
           */
          st: { ...(n.st ?? {}), position: "relative", left: "auto", right: "auto", top: "auto", bottom: "auto", transform: "none", whiteSpace: "normal", overflow: "visible", ...sizing },
          ch: ordered.map(({ c }) => (c.tag === "#" || c.tag === "br" ? c : flow(c, childBox(c, box) ?? box))),
        };
      };
      return (
        <div className="bwm-leaf bwm-text" style={{ width, alignSelf: "center" }}>
          <div className="bwm-flow" style={{ zoom: s, width: width / s }}>
            {[...layout.nodes].filter((n) => !isMenuRow(n)).sort((a, b) => (childBox(a, layout.frame)?.y ?? 0) - (childBox(b, layout.frame)?.y ?? 0)).map((n, i) => <BrainwaveNodeView key={n.id ?? i} node={flow(n, childBox(n, layout.frame) ?? layout.box)} overrides={overrides} onPick={onPick} />)}
          </div>
        </div>
      );
    }
    const s = Math.min(1, width / Math.max(1, layout.box.w));
    const w = layout.box.w * s, h = layout.box.h * s;
    const dx = layout.box.x - layout.frame.x, dy = layout.box.y - layout.frame.y;
    /*
     * 폰에서는 전부 가운데로 모은다.
     *
     * 처음에는 원래 줄에서의 좌/우 위치를 유지했는데(킷과 같아 보이라고), 가로로
     * 나란하던 것을 세로로 쌓는 순간 그 정렬은 의미를 잃는다 — 매장 고르기는 왼쪽,
     * 날짜 고르기는 가운데, 자리 예약은 오른쪽에 붙어 지그재그가 됐고, 사용자 말대로
     * "홈페이지가 아니라" 조각 모음처럼 보였다. 한 열로 쌓을 때는 한 축이 맞아야 한다.
     */
    const align = "center" as const;
    void parentBox;
    return (
      <div className="bwm-leaf" style={{ width: w, height: h, alignSelf: align }}>
        <div className="bwm-frame" style={{ width: layout.frame.w, height: layout.frame.h, transform: `translate(${-dx * s}px, ${-dy * s}px) scale(${s})` }}>
          {layout.nodes.map((n, i) => <BrainwaveNodeView key={n.id ?? i} node={n} overrides={overrides} onPick={onPick} />)}
        </div>
      </div>
    );
  }
  return (
    <div className="bwm-stack">
      {layout.bg.length ? (
        <div className="bwm-bg" aria-hidden="true">
          {layout.bg.map((n, i) => (
            <BrainwaveNodeView key={n.id ?? i} node={{ ...n, st: { ...(n.st ?? {}), position: "absolute", left: "0", top: "0", right: "0", bottom: "0", width: "100%", height: "100%", transform: "none" } }} overrides={overrides} />
          ))}
        </div>
      ) : null}
      <div className="bwm-items">
        {layout.items.map((it, i) => <MobileView key={i} layout={it} width={width} overrides={overrides} onPick={onPick} parentBox={layout.box} />)}
      </div>
    </div>
  );
}

/*
 * 서버가 요청 머리말로 짐작한 배치(lib/landing/layout-hint.ts) — 공개 홈페이지만 넣는다.
 * 폭을 재기 전(첫 HTML·하이드레이션)에만 쓰고, 폭을 재면 늘 잰 폭을 따른다.
 * 편집기 미리보기는 넣지 않아 지금처럼 폭을 재서 그린다.
 */
export const BrainwaveLayoutHintContext = createContext<BrainwaveLayoutHint | null>(null);
/* 휴대폰으로 짐작했는데 폭을 아직 모를 때 자동 재배치(MobileView)가 쓰는 폭 — 가장 흔한 휴대폰 폭 */
const GUESSED_PHONE_WIDTH = 390;
/*
 * 휴대폰이 확실하면 가로로 돌려도(844~932px) 휴대폰 배치를 지킨다 — 640 에서 PC 배치로 바꾸면
 * 서버가 그린 휴대폰 배치가 화면이 붙은 뒤 통째로 바뀌어 밀렸다(CLS 0.09~0.53, 가로 휴대폰 실측).
 */
const PHONE_LAYOUT_MAX = 960;

/**
 * 1600 캔버스를 담는 무대. 폭을 재서 비율만큼 줄이고, 높이도 그만큼만 차지한다.
 * 폭이 640 이하면(또는 mode="mobile") 자동 재배치로 그린다.
 */
export function BrainwaveStage({
  page,
  overrides,
  onPick,
  maxWidth,
  className,
  mode = "auto",
}: {
  page: BrainwavePageData;
  overrides?: BrainwaveOverrides;
  onPick?: BrainwavePick;
  maxWidth?: number;
  className?: string;
  /** auto: 폭 640 이하면 모바일 재배치 / desktop: 항상 줄이기 / mobile: 항상 재배치 */
  mode?: "auto" | "desktop" | "mobile";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [width, setWidth] = useState(0);
  const hint = useContext(BrainwaveLayoutHintContext);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => { setScale(Math.min(1, el.clientWidth / page.w)); setWidth(el.clientWidth); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [page.w]);
  /* 폭을 재기 전에는 서버의 짐작을 따른다 — 서버와 첫 그리기가 같아야 하이드레이션이 맞는다 */
  const guess = mode === "auto" && width === 0 ? hint : null;
  const mobile = mode === "mobile" || (mode === "auto" && (width > 0 ? width <= (hint === "mobile" ? PHONE_LAYOUT_MAX : 640) : guess === "mobile"));
  const drawWidth = width || (guess === "mobile" ? GUESSED_PHONE_WIDTH : 0);
  const target = Math.max(200, drawWidth - 32);
  /*
   * 손으로 짠 모바일판(사업 디자인 포함)은 폭과 상관없이 CSS 로 흐른다 — 폭을 모를 때(either)는
   * PC·휴대폰 배치를 함께 싣고 CSS 가 무대 폭에 맞는 쪽만 보인다(brainwave-stage.module.css).
   * 이 무대가 살아 있는 동안 감싸는 틀은 바뀌지 않는다(ref 가 같은 요소를 계속 잰다).
   */
  const handcrafted = mobile || hint === "either" ? renderBrainwaveMobile(page, overrides, onPick) : null;
  const dual = mode === "auto" && hint === "either" && handcrafted !== null;
  /*
   * 등장 애니메이션 — 공개 화면·미리보기(onPick 없음)에서만. 섹션이 화면에 들어올 때
   * 살짝 떠오른다. 숨김 클래스는 JS 가 붙인다 — JS 가 없으면 그냥 다 보인다.
   */
  const animate = !onPick;
  useEffect(() => {
    const el = ref.current;
    if (!el || !animate || width === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    /*
     * display:contents 래퍼는 상자를 만들지 않아 관찰자가 영영 발화하지 않고,
     * opacity·transform 도 먹지 않는다 — 애니메이션 대상에서 뺀다.
     */
    // 자체 움직임을 가진 디자인 템플릿(data-own-motion)은 섹션째 떠오르게 하지 않는다 — 효과가 겹친다
    const targets = [...el.querySelectorAll<HTMLElement>(".bwmob:not([data-own-motion]) > *, .bwm-items > *, .bw-canvas > div > div")]
      .filter((t) => getComputedStyle(t).display !== "contents");
    if (!targets.length) return;
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { en.target.classList.add("bw-in"); io.unobserve(en.target); }
    }, { threshold: 0.08, rootMargin: "0px 0px -6% 0px" });
    targets.forEach((t) => { t.classList.add("bw-anim"); io.observe(t); });
    /*
     * 안전판 — 어떤 이유로든(스케일·클립 조상 등) 관찰이 발화하지 않으면
     * 섹션이 영구히 숨는다. 장식이 내용을 이기면 안 된다: 잠시 뒤 전부 연다.
     */
    const failsafe = window.setTimeout(() => {
      targets.forEach((t) => t.classList.add("bw-in"));
      io.disconnect();
    }, 2_500);
    return () => { window.clearTimeout(failsafe); io.disconnect(); targets.forEach((t) => t.classList.remove("bw-anim", "bw-in")); };
  }, [animate, mobile, page.id, width]);
  const layout = useMemo(() => (mobile ? layoutPage(page.root, page.w, page.h, target) : null), [mobile, page, target]);
  /* 데스크톱: 숨긴 섹션만큼 끌어올리고, 저장된 섹션 순서대로 재배치한 좌표로 그린다 */
  const collapsed = useMemo(() => sectionLayout(page, overrides?.hidden, overrides?.order), [page, overrides?.hidden, overrides?.order]);
  const desktopView = (stageRef?: Ref<HTMLDivElement>) => {
    if (overrides && businessNeedsFlow(page, overrides)) {
      const sections = orderedSections(sectionBands(page), overrides.hidden, overrides.order).map(section => section.id);
      return <div ref={stageRef} className={`bw-stage bw-business-flow ${latin.variable} ${rubik.variable} ${className ?? ""}`} style={{ maxWidth }}>
        <BrainwaveBusinessMobile pageId={page.id} overrides={overrides} hidden={expandHidden(page.root, overrides.hidden)} sectionOrder={sections} onPick={onPick} desktop />
        {onPick ? collapsed.strips.filter(strip => restorableSections(page.id).includes(strip.id)).map(strip => <button key={strip.id} type="button" onClick={event => { event.stopPropagation(); onPick("restore", strip.id, event.currentTarget); }}>숨긴 구역 되살리기</button>) : null}
      </div>;
    }
    /*
     * 비율은 CSS 가 먼저 계산한다(tan(atan2(100cqw, 1600px)) — 길이 나눗셈 대신).
     * 서버에서 그린 HTML 도 첫 화면부터 맞는 크기로 서고, 자바스크립트는 그 값을
     * 같은 숫자로 덮어쓸 뿐이다(옛 브라우저 대비).
     */
    return (
      <div ref={stageRef} className={`bw-stage ${latin.variable} ${rubik.variable} ${className ?? ""}`} style={{ "--bw-w": page.w, "--bw-h": collapsed.h, "--bw-js-scale": scale, maxWidth } as CSSProperties}>
        <div className="bw-fit">
          <div className="bw-canvas" style={{ width: page.w, height: collapsed.h }}>
            <BrainwaveNodeView node={collapsed.root} overrides={overrides} onPick={onPick} />
            {/* 숨긴 섹션의 빈 자리 — 편집기에서만 '되살리기' 줄이 그 위치에 뜬다 */}
            {onPick ? collapsed.strips.filter(strip => overrides?.contentMode !== "business" || restorableSections(page.id).includes(strip.id)).map((strip) => (
              <button
                key={strip.id}
                type="button"
                className="bw-restore-strip"
                style={{ top: strip.y }}
                onClick={(e) => { e.stopPropagation(); onPick("restore", strip.id, e.currentTarget); }}
              >+ 숨긴 구역 되살리기{strip.name ? ` — ${sectionNameKo(strip.name)}` : ""}</button>
            )) : null}
          </div>
        </div>
      </div>
    );
  };
  /*
   * 손으로 짠 모바일판이 있는 페이지는 그걸 먼저 쓴다.
   * 킷에는 모바일 아트보드가 없어(프레임 87개 전수 확인 — 전부 데스크톱 폭)
   * 자동 재배치는 어디까지나 폴백이다. 글·사진은 같은 노드 id 로 읽으므로
   * 편집기에서 고친 내용이 PC·모바일에 똑같이 반영된다.
   */
  const mobileView = (stageRef?: Ref<HTMLDivElement>) => {
    if (handcrafted) {
      return <div ref={stageRef} className={`bw-stage bw-mobile ${latin.variable} ${rubik.variable} ${className ?? ""}`} style={{ maxWidth }}>{width > 0 || guess ? handcrafted : null}</div>;
    }
    if (!layout) return null;
    return (
      <div ref={stageRef} className={`bw-stage bw-mobile ${latin.variable} ${rubik.variable} ${className ?? ""}`} style={{ maxWidth }}>
        {/* 양옆 16px 여백 — 잎이 화면 끝에 붙으면 글이 가장자리에 닿는다 */}
        {drawWidth > 0 ? <MobileView layout={layout} width={target} overrides={overrides} onPick={onPick} /> : null}
      </div>
    );
  };
  if (dual) {
    const measured = width > 0;
    return (
      <div ref={ref} className={`${dualStyles.dual} ${measured ? dualStyles.measured : ""}`} style={{ maxWidth }}>
        <div className={dualStyles.desktop}>{measured && mobile ? null : desktopView()}</div>
        <div className={dualStyles.mobile}>{measured && !mobile ? null : mobileView()}</div>
      </div>
    );
  }
  return (mobile ? mobileView(ref) : null) ?? desktopView(ref);
}

/* 페이지 JSON 은 큰 편(60~120KB)이라 고른 것만 불러온다 — 묶음 밖 정적 파일(public/data/brainwave)이라 서버 · 화면 묶음 어디에도 들어가지 않는다 */
const cache = new Map<string, Promise<BrainwavePageData>>();
export function loadBrainwavePage(id: string): Promise<BrainwavePageData> {
  if (!/^[0-9]+-[0-9]+$/.test(id)) return Promise.reject(new Error("bad page id"));
  let p = cache.get(id);
  if (!p) {
    p = fetch(`/data/brainwave/${id}.json`).then((r) => {
      if (!r.ok) throw new Error(`page ${id}: ${r.status}`);
      return r.json() as Promise<BrainwavePageData>;
    });
    /* 실패한 것은 남기지 않는다 — 다음에 다시 열면 다시 받는다 */
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

export function BrainwavePage({ pageId, overrides, onPick, className, preloaded, mode }: { pageId: string; overrides?: BrainwaveOverrides; onPick?: BrainwavePick; className?: string; preloaded?: BrainwavePageData | null; mode?: "auto" | "desktop" | "mobile" }) {
  const [page, setPage] = useState<BrainwavePageData | null>(preloaded && preloaded.id === pageId ? preloaded : null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (preloaded && preloaded.id === pageId) { setPage(preloaded); return; }
    let live = true;
    setPage(null);
    loadBrainwavePage(pageId).then((p) => live && setPage(p)).catch((e) => live && setErr(String(e)));
    return () => { live = false; };
  }, [pageId, preloaded]);
  if (err) return <p className="bw-error">페이지를 불러오지 못했습니다: {err}</p>;
  /* 불러오는 동안 — 회색 껍데기 대신 워드마크 + 진행 막대 하나(간결하게) */
  if (!page)
    return (
      <div className="bw-loading" aria-busy="true" role="status" aria-label="페이지를 불러오는 중">
        <span className="bw-loading-word"><b>오늘</b>창업</span>
        <span className="bw-loading-bar" aria-hidden="true"><i /></span>
      </div>
    );
  return <BrainwaveStage page={page} overrides={overrides} onPick={onPick} className={className} mode={mode} />;
}
