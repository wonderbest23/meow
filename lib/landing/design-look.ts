import type { CSSProperties } from "react";
import { z } from "zod";
import { themeStyle } from "./themes";

/*
 * AI 시안 모습(설계도) — 2026-12-18 사장님 "매번 시안이 달라야 해 · 프롬프트를 촘촘하게 · AI 가 만들면 우리 API 가 거기에 맞춰 조정".
 *
 * 시안 하나 = 이 설계도 하나. 같은 설계도가 두 곳에 쓰인다:
 *   ① 그림 AI(바나나) 시안 그림의 지시문 — lib/landing/design-mockup.ts mockupPrompt(구역 순서 · 색 · 글꼴 · 모서리 · 한글 글을 그대로)
 *   ② 실제 홈페이지 — 글 · 사진 자리가 가장 많은 '동네 가게 2'(LOOK_PAGE) 위에 색 · 글꼴 · 모서리 · 구역 순서 · 구역 모양을 입힌다.
 *      글 · 사진은 그 디자인의 자리 그대로라 고치기 · 공개 · AI 사진 · 글 채우기가 모두 예전 길로 돈다.
 * 셋은 늘 서로 다른 방향(사진 중심 · 글 중심 · 색 과감)이고, 방향 안의 색 · 글꼴 · 모양 · 순서는 부를 때마다 무작위로 고른다(같은 가게도 매번 다른 셋).
 * 색 묶음은 모두 글자 대비를 시험으로 지킨다(scripts/homepage-ai-looks.test.ts ①). 규칙 시험: scripts/homepage-ai-looks.test.ts
 */

/** 설계도를 입히는 디자인 — 동네 가게 2(components/brainwave-business-local2.tsx) */
export const LOOK_PAGE = "1-2226";
export const LOOK_DIRECTIONS = ["photo", "text", "bold"] as const;
export type LookDirection = (typeof LOOK_DIRECTIONS)[number];

/** 동네 가게 2 의 구역(components/brainwave-business-local2.tsx 와 같은 id) */
export const LOOK_SECTIONS = {
  hero: "1:10", facts: "1:20", cards: "1:30", menu: "1:50", gallery: "1:70",
  steps: "1:80", faq: "1:90", reviews: "1:100", visit: "1:110", closing: "1:120",
} as const;
type SectionName = keyof typeof LOOK_SECTIONS;

const hex = z.string().regex(/^#[0-9a-f]{6}$/);
export const designLookSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{4,40}$/),
  direction: z.enum(LOOK_DIRECTIONS),
  colors: z.object({ ink: hex, accent: hex, soft: hex, paper: hex, highlight: hex }),
  /** 제목 글꼴 — 본문은 늘 고딕 */
  font: z.enum(["sans", "serif"]),
  radius: z.number().int().min(0).max(28),
  /** 첫 화면: 사진 위 글(photo) · 글 아래 사진(split) · 색 바탕(color) */
  hero: z.enum(["photo", "split", "color"]),
  /** 메뉴 사진 카드: 두 칸(grid) · 한 줄씩 가로(list) · 옆으로 넘기기(scroll) */
  menu: z.enum(["grid", "list", "scroll"]),
  reviews: z.enum(["cards", "quote"]),
  /** 마무리: 강조색 띠(band) · 옅은 바탕(soft) */
  closing: z.enum(["band", "soft"]),
  order: z.array(z.string().regex(/^1:\d{2,3}$/)).max(12),
});
export type DesignLook = z.infer<typeof designLookSchema>;

/*
 * 색 묶음 — ink 글자 · accent 단추 · 강조(흰 글씨가 그 위에 앉는다) · soft 옅은 띠 · paper 바탕 · highlight 작은 장식(글자로 쓰지 않는다).
 * 시험이 지키는 대비: ink↔paper 7 이상 · ink↔soft 4.5 이상 · 흰 글씨↔accent 4.5 이상 · accent↔paper 3 이상(큰 숫자 · 아이콘).
 */
type Palette = DesignLook["colors"];
export const LOOK_PALETTES: Record<LookDirection, Palette[]> = {
  photo: [
    { ink: "#2b2118", accent: "#a64b25", soft: "#f6eee4", paper: "#fffaf4", highlight: "#e0a458" },
    { ink: "#1f2a24", accent: "#3b6a4c", soft: "#edf3ee", paper: "#fbfcfa", highlight: "#a8c69f" },
    { ink: "#24212b", accent: "#64479a", soft: "#f1edf7", paper: "#fdfcff", highlight: "#c3a6e6" },
    { ink: "#1d2430", accent: "#2d5a86", soft: "#eaf1f8", paper: "#ffffff", highlight: "#8fb8de" },
    { ink: "#2a2420", accent: "#7a5a2f", soft: "#f4efe6", paper: "#fdfbf7", highlight: "#cfae7a" },
  ],
  text: [
    { ink: "#14161a", accent: "#1d7048", soft: "#f1f6f3", paper: "#ffffff", highlight: "#7fd1a6" },
    { ink: "#111827", accent: "#1d4ed8", soft: "#eef2fb", paper: "#ffffff", highlight: "#93b4f5" },
    { ink: "#1c1917", accent: "#9a3412", soft: "#f7f2ee", paper: "#ffffff", highlight: "#f0a77a" },
    { ink: "#18181b", accent: "#0f6b64", soft: "#edf6f5", paper: "#ffffff", highlight: "#5ec4b6" },
    { ink: "#161616", accent: "#262626", soft: "#f3f3f1", paper: "#ffffff", highlight: "#a3a3a3" },
  ],
  bold: [
    { ink: "#2a1c17", accent: "#c2410c", soft: "#fff1e8", paper: "#ffffff", highlight: "#ffb547" },
    { ink: "#1a1033", accent: "#6d28d9", soft: "#f3edff", paper: "#ffffff", highlight: "#f472b6" },
    { ink: "#0b2530", accent: "#0e7490", soft: "#e6f6fa", paper: "#ffffff", highlight: "#fbbf24" },
    { ink: "#2b0f1a", accent: "#be123c", soft: "#fff0f3", paper: "#ffffff", highlight: "#fb923c" },
    { ink: "#0f1f12", accent: "#15803d", soft: "#ecfbef", paper: "#ffffff", highlight: "#facc15" },
  ],
};

/* 방향마다 고를 수 있는 모양 — 첫 화면 · 메뉴 · 후기 · 마무리 · 모서리 · 글꼴 */
const SHAPES: Record<LookDirection, { hero: DesignLook["hero"][]; menu: DesignLook["menu"][]; reviews: DesignLook["reviews"][]; closing: DesignLook["closing"][]; radius: number[]; font: DesignLook["font"][] }> = {
  photo: { hero: ["photo"], menu: ["grid", "scroll"], reviews: ["cards", "quote"], closing: ["band", "soft"], radius: [12, 16, 20], font: ["serif", "sans"] },
  text: { hero: ["split"], menu: ["list", "grid"], reviews: ["cards"], closing: ["soft", "band"], radius: [0, 4, 8], font: ["sans", "serif"] },
  bold: { hero: ["color"], menu: ["scroll", "grid"], reviews: ["quote", "cards"], closing: ["band"], radius: [20, 24, 28], font: ["sans"] },
};

/* 방향마다 구역 순서 — 첫 화면은 맨 위, 오시는 길 · 마무리는 맨 아래. 가운데 몇 구역은 매번 자리를 바꾼다 */
const ORDER: Record<LookDirection, { fixed: SectionName[]; shuffled: SectionName[]; tail: SectionName[] }> = {
  photo: { fixed: ["hero", "menu", "gallery"], shuffled: ["cards", "reviews", "steps"], tail: ["facts", "faq", "visit", "closing"] },
  text: { fixed: ["hero", "facts", "cards"], shuffled: ["menu", "steps", "reviews"], tail: ["faq", "gallery", "visit", "closing"] },
  bold: { fixed: ["hero", "menu"], shuffled: ["facts", "reviews", "cards"], tail: ["steps", "gallery", "faq", "visit", "closing"] },
};

type Random = () => number;
const pickOne = <T>(items: readonly T[], random: Random): T => items[Math.min(items.length - 1, Math.floor(random() * items.length))];
function shuffle<T>(items: readonly T[], random: Random): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

export function makeDesignLook(direction: LookDirection, random: Random = Math.random): DesignLook {
  const shape = SHAPES[direction];
  const order = ORDER[direction];
  const id = `${direction}-${Math.floor(random() * 0xffffffff).toString(36).padStart(4, "0")}`;
  return designLookSchema.parse({
    id, direction,
    colors: pickOne(LOOK_PALETTES[direction], random),
    font: pickOne(shape.font, random), radius: pickOne(shape.radius, random),
    hero: pickOne(shape.hero, random), menu: pickOne(shape.menu, random), reviews: pickOne(shape.reviews, random), closing: pickOne(shape.closing, random),
    order: [...order.fixed, ...shuffle(order.shuffled, random), ...order.tail].map((name) => LOOK_SECTIONS[name]),
  });
}

/** 시안 셋 — 사진 중심 · 글 중심 · 색 과감 하나씩(부를 때마다 다른 색 · 모양 · 순서) */
export function makeDesignLooks(random: Random = Math.random): DesignLook[] {
  return LOOK_DIRECTIONS.map((direction) => makeDesignLook(direction, random));
}

/* 제목 글꼴 — 웹 글꼴을 새로 싣지 않는다(무겁다). 기기에 있는 명조를 먼저, 없으면 본문 고딕 그대로 */
const SERIF = `"Noto Serif KR", "Nanum Myeongjo", NanumMyeongjo, AppleMyungjo, "Batang", serif`;

/** 설계도 → 디자인이 읽는 색 변수(분위기와 같은 --t-*) · 글꼴 · 모서리 */
export function lookStyle(look: DesignLook): CSSProperties {
  const { ink, accent, soft, paper, highlight } = look.colors;
  return {
    "--t-ink": ink, "--t-accent": accent, "--t-strong": accent, "--t-highlight": highlight, "--t-soft": soft, "--t-paper": paper,
    "--landing-accent": accent,
    "--look-radius": `${look.radius}px`,
    "--look-button-radius": `${Math.min(look.radius, 14)}px`,
    ...(look.font === "serif" ? { "--look-heading-font": SERIF } : {}),
  } as CSSProperties;
}

/** 설계도 → 구역 모양 표시(디자인 CSS 가 [data-look-*] 로 읽는다) */
export function lookAttributes(look: DesignLook): Record<string, string> {
  return { "data-look-dir": look.direction, "data-look-font": look.font, "data-look-hero": look.hero, "data-look-menu": look.menu, "data-look-reviews": look.reviews, "data-look-closing": look.closing };
}

type LookData = { theme?: string; look?: DesignLook; brainwave?: { page: string } } | null | undefined;
/** 이 페이지에 설계도가 걸렸는가 — 설계도를 입히는 디자인일 때만(디자인을 바꾸면 설계도는 쉰다) */
export function activeLook(data: LookData): DesignLook | null {
  return data?.look && data.brainwave?.page === LOOK_PAGE ? data.look : null;
}

/** 페이지에 거는 모습 — 설계도가 걸렸으면 설계도의 색 · 모양, 아니면 예전 분위기(색 조합). 공개 페이지 · 편집 화면 · 고르는 카드가 같이 쓴다 */
export function landingLook(data: LookData): { style: CSSProperties | undefined; attributes: Record<string, string> } {
  const look = activeLook(data);
  if (look) return { style: lookStyle(look), attributes: lookAttributes(look) };
  return { style: themeStyle(data?.theme), attributes: {} };
}
