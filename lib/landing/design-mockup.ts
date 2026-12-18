import type { ImageEngine } from "../artifacts/image";
import type { DailyReserve, DailyUsageKind } from "../daily-usage";
import { withDailySlot } from "../daily-usage";
import { imageUsageModel } from "../llm/cost";
import { recordLlmUsage } from "../llm/usage";
import { isPreviewDataUrl } from "./ai-photo-notice";
import { LOOK_PAGE, LOOK_SECTIONS, makeDesignLooks, type DesignLook } from "./design-look";
import type { LandingDraft, LandingSiteRecord } from "./domain";
import { draftForOption } from "./pick-three";

/*
 * AI 시안 그림(바나나) — 시안 셋의 설계도(lib/landing/design-look.ts)를 촘촘한 지시문으로 바꿔 그림 AI 가 홈페이지 한 장을 그리게 한다.
 * 실험(2026-12-18, 가게 둘 · 시안 여섯)에서 구역 순서 · 색 · 한글 글을 거의 그대로 따랐다. 실제 홈페이지는 같은 설계도로 우리 쪽이 그린다.
 *
 *   mockupContent  막 채운 초안의 글을 '동네 가게 2' 자리로 옮겨 읽는다(고른 뒤 실제 페이지와 같은 글). 전화번호는 싣지 않는다.
 *   mockupPrompt   설계도 → 지시문(구역 순서대로 한 줄씩, 색은 정확한 값, 한글 글은 그대로). 4000자(엔진 한도) 안.
 *   runAiDrafts    설계도 셋을 만들고(매번 다름), 엔진 · 동의가 있으면 그림 셋을 그려 저장소에 올리고, 초안(pageData.lookDrafts)에 적는다.
 *                  그림이 없어도(엔진 없음 · 동의 없음 · 실패) 설계도 셋은 적는다 — 화면이 실제 페이지를 줄여 보여 준다.
 * 규칙 시험: scripts/homepage-ai-looks.test.ts
 */
export const AI_DRAFTS_USAGE_KIND = "landing-ai-drafts";
export const AI_DRAFTS_BUDGET_MS = 80_000;
export const AI_DRAFTS_TOTAL_OWNER = "all";
export const AI_DRAFTS_PROMPT_MAX = 3900;

/**
 * 지울 시안 그림 — 예전 초안의 시안 그림 중 새 초안(없으면 홈페이지를 지운 것)에 없는 것의 저장 경로.
 * 고르면 초안에서 시안 기록이 빠지므로(chooseHomepageDraft) 셋 다 지운다. pathOf 가 null 인 주소(남의 것 · 미리보기 그림)는 건드리지 않는다.
 * 처리방침의 약속: 시안 그림은 고르거나 홈페이지를 지우면 지운다(lib/platform-legal/domain.ts HOMEPAGE_PHOTO_TRANSFER.retention).
 */
export function droppedMockupPaths(before: LandingDraft | null | undefined, after: LandingDraft | null | undefined, pathOf: (url: string) => string | null): string[] {
  const kept = new Set((after?.pageData?.lookDrafts?.items ?? []).map((item) => item.image).filter(Boolean));
  const paths = (before?.pageData?.lookDrafts?.items ?? []).map((item) => item.image).filter((url) => url && !kept.has(url)).map((url) => pathOf(url)).filter((path): path is string => !!path);
  return [...new Set(paths)];
}

type Texts = Record<string, string>;
export type MockupContent = { texts: Texts; industry: string };

/** 막 채운 초안 → 동네 가게 2 자리의 글(실제로 그려질 글과 같다) */
export function mockupContent(draft: LandingDraft, industry: string): MockupContent {
  const moved = draft.pageData?.brainwave?.page === LOOK_PAGE ? draft : draftForOption(draft, { page: LOOK_PAGE, theme: undefined });
  const texts = { ...(moved.pageData?.brainwave?.texts ?? {}) };
  /* 전화번호 칸은 그림 AI 로 보내지 않는다 */
  delete texts["1:115"];
  return { texts, industry: industry.trim().slice(0, 80) };
}

/* 글 속 전화번호 꼴(주소 · 영업시간 칸에 섞인 것)은 지우고 보낸다(검토) */
const PHONE_LIKE = /(?:\+82\s*)?\(?\d{2,4}\)?\s*[-.)]?\s*\d{3,4}\s*[-.]\s*\d{4}|\d{3,4}\s*-\s*\d{4}|\d{2,3}\s+\d{3,4}\s+\d{4}|\d{9,11}/g;
const clean = (value: string | undefined, max = 70) => (value ?? "").replace(PHONE_LIKE, "").replace(/\(\s*(?:문의|전화|Tel\.?)?\s*\)/gi, "").replace(/["“”]/g, "'").replace(/\s+/g, " ").trim().slice(0, max);
const q = (value: string) => `"${value}"`;
const pairs = (texts: Texts, first: number, count: number, max = 40) =>
  Array.from({ length: count }, (_, index) => [clean(texts[`1:${first + index * 2}`], max), clean(texts[`1:${first + index * 2 + 1}`], max)] as const).filter(([a]) => a);

const RADIUS_WORD = (radius: number) => (radius === 0 ? "square corners (0px)" : `${radius}px rounded corners`);
const DIRECTION_WORD: Record<DesignLook["direction"], string> = {
  photo: "photo-led: big, warm, realistic photography carries the page; calm and generous",
  text: "text-led: clean editorial layout, strong typographic hierarchy, lots of white space, thin divider lines, few photos",
  bold: "bold colour blocks: large flat areas of the accent colour, playful, confident, big type",
};

/** 구역 하나 → 지시문 한 줄(글이 없으면 빈 줄 — 실제 페이지도 그 구역을 그리지 않는다) */
function sectionLine(id: string, look: DesignLook, t: Texts): string {
  const { accent, soft, paper } = look.colors;
  const r = `${look.radius}px`;
  switch (id) {
    case LOOK_SECTIONS.hero: {
      const title = clean(t["1:12"], 60), lead = clean(t["1:13"], 90), button = clean(t["I1:14;1:15"], 24);
      if (!title) return "";
      const words = (buttonColour: string) => `the headline ${q(title)} in large type${lead ? `, one short line ${q(lead)} under it` : ""}${button ? `, and a ${buttonColour} button ${q(button)}` : ""}`;
      if (look.hero === "photo") return `a full-width hero photo about 480px tall with a dark gradient at the bottom; over it in white: ${words(`${accent} (white text)`)}`;
      if (look.hero === "color") return `a hero block filled with flat ${accent}, all text white: ${words(`white (${accent} text)`)}; then a photo with ${r} corners inset below the text`;
      return `a hero on ${soft}: ${words(`${accent} (white text)`)}; then a wide photo below the text`;
    }
    case LOOK_SECTIONS.facts: {
      const facts = pairs(t, 21, 3, 20);
      return facts.length ? `a row of ${facts.length} small number cards (${paper}, ${r} corners), big ${accent} numbers: ${facts.map(([n, l]) => `${q(n)} ${l ? `(${q(l)})` : ""}`).join(", ")}` : "";
    }
    case LOOK_SECTIONS.cards: {
      const head = clean(t["1:31"], 40), cards = pairs(t, 33, 6, 30);
      if (!head && !cards.length) return "";
      return `a section headed ${q(head || "소개")} with ${cards.length} short feature cards (${r} corners), each a bold title only: ${cards.map(([a]) => q(a)).join(", ")}`;
    }
    case LOOK_SECTIONS.menu: {
      const head = clean(t["1:51"], 30), items = pairs(t, 53, 6, 26);
      if (!items.length) return "";
      const list = items.map(([name, price]) => `${q(name)}${price ? ` ${price}` : ""}`).join(", ");
      const photos = items.slice(0, 3).map(([name]) => q(name)).join(", ");
      const shape = look.menu === "scroll" ? `a horizontally scrolling row of white photo cards (photo on top, name and price below; the third card cut off at the right edge) for ${photos}`
        : look.menu === "list" ? `photo rows with a small square photo on the left and the name and price on the right for ${photos}`
        : `a 2-column grid of photo cards (photo on top, name and price below) for ${photos}`;
      return `a section headed ${q(head || "메뉴")}: ${shape}; then a simple price list with dotted leaders: ${list}`;
    }
    case LOOK_SECTIONS.gallery: return t["1:71"] ? `a section headed ${q(clean(t["1:71"], 30))} with a grid of 3 photos (${r} corners)` : "";
    case LOOK_SECTIONS.steps: {
      const head = clean(t["1:81"], 30);
      const steps = (t["1:82"] ?? "").split("\n").map((line) => clean(line.replace(/^(?:[①-⑳]|\d{1,2}[.)])\s*/, ""), 34)).filter(Boolean).slice(0, 4);
      return head && steps.length ? `a section headed ${q(head)} with ${steps.length} numbered steps, big ${accent} numbers: ${steps.map(q).join(", ")}` : "";
    }
    case LOOK_SECTIONS.faq: {
      const items = pairs(t, 92, 4, 40);
      return items.length ? `a section headed ${q(clean(t["1:91"], 30) || "자주 묻는 질문")} with ${items.length} collapsed question rows with a chevron: ${items.map(([a]) => q(a)).join(", ")}` : "";
    }
    case LOOK_SECTIONS.reviews: {
      const reviews = ["1:102", "1:103", "1:104"].map((id) => clean(t[id], 60)).filter(Boolean).slice(0, 2);
      if (!reviews.length) return "";
      return look.reviews === "quote"
        ? `a section headed ${q(clean(t["1:101"], 30) || "후기")}: one large centred quote card with a big ${accent} quotation mark: ${q(reviews[0])}`
        : `a section headed ${q(clean(t["1:101"], 30) || "후기")} with ${reviews.length} stacked review cards with a small ${accent} quote mark: ${reviews.map(q).join(", ")}`;
    }
    case LOOK_SECTIONS.visit: {
      const address = clean(t["1:112"], 50), hours = clean(t["1:114"], 50);
      if (!address && !hours) return "";
      return `a section headed ${q(clean(t["1:111"], 30) || "오시는 길")} in a ${soft} box (${r} corners) with a map-pin row ${address ? q(address) : ""} and a clock row ${hours ? q(hours) : ""}`;
    }
    case LOOK_SECTIONS.closing: {
      const title = clean(t["1:121"], 50), lead = clean(t["1:122"], 60), button = clean(t["I1:123;1:124"], 24);
      if (!title) return "";
      return look.closing === "band"
        ? `a closing band filled with ${accent}: white text ${q(title)}${lead ? ` and ${q(lead)}` : ""}${button ? `, a white button ${q(button)}` : ""}`
        : `a closing block on ${soft}: ${q(title)}${lead ? ` and ${q(lead)}` : ""}${button ? `, a ${accent} button ${q(button)}` : ""}`;
    }
    default: return "";
  }
}

/** 설계도 + 글 → 그림 AI 지시문 */
export function mockupPrompt(look: DesignLook, content: MockupContent): string {
  const t = content.texts;
  const name = clean(t["1:11"], 30) || clean(t["1:12"], 30);
  const { ink, accent, soft, paper, highlight } = look.colors;
  const lines = look.order.map((id) => sectionLine(id, look, t)).filter(Boolean);
  const head = [
    `Design a polished, modern mobile website for a Korean small business: ${q(name)}${content.industry ? ` (${content.industry})` : ""}.`,
    `Output ONE tall portrait image (9:16) that shows the ENTIRE scrolling homepage from top to bottom as one flat web page, 390px phone layout, no phone frame, no hands, nothing around it. Compress spacing so every section below fits.`,
    `Style: ${DIRECTION_WORD[look.direction]}.`,
    `Colours exactly: page background ${paper}, tinted bands ${soft}, text ${ink}, accent ${accent}, small decorations ${highlight}. No other strong colours.`,
    `Typography: ${look.font === "serif" ? "an elegant Korean serif (Myeongjo style) for headings" : "a bold modern Korean sans-serif for headings"}, a clean Korean sans-serif for body. ${RADIUS_WORD(look.radius)} on cards and buttons.`,
    `Sections, in exactly this order, nothing added or removed:`,
    `0. a slim sticky top bar on ${paper} with a small ${accent} dot and the name ${q(name)}`,
  ];
  const tail = `All visible text must be exactly the Korean given above, spelled correctly. Photos are realistic photography that fits ${q(content.industry || name)}. No other text, watermark or logo.`;
  const out = [...head];
  let length = head.join("\n").length + tail.length + 2;
  lines.forEach((line, index) => {
    const row = `${index + 1}. ${line}`;
    if (length + row.length + 1 > AI_DRAFTS_PROMPT_MAX) return;
    out.push(row);
    length += row.length + 1;
  });
  out.push(tail);
  return out.join("\n");
}

export const AI_DRAFTS_MESSAGES = {
  conflict: "다른 화면에서 초안이 바뀌었어요. 새로고침한 뒤 다시 시도해 주세요.",
  conflictAfter: "시안을 그리는 동안 초안이 바뀌었어요. 새로고침한 뒤 다시 시도해 주세요.",
  notOpen: "지금은 AI 시안을 쓸 수 없어요.",
  loginRequired: "로그인한 뒤에 쓸 수 있어요.",
  badRequest: "요청을 확인해 주세요.",
  landingNotFound: "홈페이지를 찾을 수 없어요.",
  rateLimited: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
} as const;

export type AiDraftsDeps = {
  /** 그림 엔진 — 없으면(스위치 꺼짐) 설계도만 적는다 */
  engine: ImageEngine | null;
  model: string;
  /** 구글 전송 동의 — 참이 아니면 그리지 않는다(설계도만) */
  consented(): Promise<boolean>;
  limits: { account: number; total: number };
  reserve(kind: DailyUsageKind, owner: string, limit: number): Promise<DailyReserve>;
  store(bytes: Uint8Array, mime: string, ownerId: string): Promise<{ url: string; path: string } | null>;
  remove(paths: string[]): Promise<void>;
  allowHost(url: string): boolean;
  allowDataUrl: boolean;
  save(draft: LandingDraft, expectedUpdatedAt: string): Promise<LandingSiteRecord>;
  record(line: { ok: boolean; model: string; images: number; elapsedMs: number }): Promise<void>;
  random?: () => number;
  now?: () => string;
  budgetMs?: number;
};
export type AiDraftsInput = { userId: string; ownerHash: string; site: LandingSiteRecord; expectedUpdatedAt: string; industry: string };
export type AiDraftsReply = { status: number; body: Record<string, unknown> };

/** 사용량 한 줄 — 사진과 같은 꼴(output_tokens 칸 = 장수) */
export async function recordAiDraftsUsage(line: { ok: boolean; model: string; images: number; elapsedMs: number }, record: typeof recordLlmUsage = recordLlmUsage): Promise<void> {
  await record(AI_DRAFTS_USAGE_KIND, "google", line.ok, { inputTokens: 0, outputTokens: line.images }, { model: line.model, elapsedMs: line.elapsedMs });
}

export async function runAiDrafts(input: AiDraftsInput, deps: AiDraftsDeps): Promise<AiDraftsReply> {
  const { site } = input;
  if (site.updatedAt !== input.expectedUpdatedAt) return { status: 409, body: { error: { code: "LANDING_DRAFT_CONFLICT", message: AI_DRAFTS_MESSAGES.conflict } } };
  const draft = site.draft;
  /* 이미 그린 시안이 있으면 다시 그리지 않는다(새로고침 · 다시 들어옴 — 값이 또 나가지 않게) */
  if (draft.pageData?.lookDrafts?.items.length) return { status: 200, body: { site, drawn: 0 } };
  if (!draft.pageData?.brainwave) return { status: 200, body: { site, drawn: 0 } };
  const looks = makeDesignLooks(deps.random);
  const images: string[] = looks.map(() => "");
  const stored: Array<{ url: string; path: string } | null> = looks.map(() => null);

  const consented = deps.engine ? await deps.consented().catch(() => false) : false;
  let slot: { release: () => Promise<void> } | null = null;
  if (deps.engine && consented === true) {
    const mine = await deps.reserve("landing-ai-drafts", input.ownerHash, deps.limits.account);
    if (mine.ok) {
      const all = await deps.reserve("landing-ai-drafts-all", AI_DRAFTS_TOTAL_OWNER, deps.limits.total);
      if (all.ok) slot = { release: async () => { await all.release(); await mine.release(); } };
      else await mine.release();
    }
  }
  if (slot && deps.engine) {
    const engine = deps.engine;
    await withDailySlot(slot, async (markSpent) => {
      const content = mockupContent(draft, input.industry);
      const started = Date.now();
      const left = deps.budgetMs ?? AI_DRAFTS_BUDGET_MS;
      markSpent();
      const outcomes = await Promise.all(looks.map(async (look, index) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const result = await Promise.race([
            engine.generate({ title: "", prompt: mockupPrompt(look, content), shape: "portrait", aspect: "9:16", size: "1K", format: "jpeg", maxBytes: 4_000_000 }),
            new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), left); }),
          ]);
          if (!result || !result.ok) return false;
          stored[index] = await deps.store(result.bytes, result.mime, input.userId);
          return true;
        } catch {
          return false;
        } finally {
          if (timer) clearTimeout(timer);
        }
      }));
      const elapsedMs = Date.now() - started;
      for (const ok of [true, false]) {
        const count = outcomes.filter((item) => item === ok).length;
        if (count) await deps.record({ ok, model: imageUsageModel(deps.model, "1K"), images: count, elapsedMs }).catch(() => undefined);
      }
    });
    stored.forEach((item, index) => {
      if (item && (deps.allowHost(item.url) || (deps.allowDataUrl && isPreviewDataUrl(item.url)))) images[index] = item.url;
    });
  }
  const data = draft.pageData!;
  const next: LandingDraft = { ...draft, pageData: { ...data, lookDrafts: { at: deps.now?.() ?? new Date().toISOString(), items: looks.map((look, index) => ({ look, image: images[index] })) } } };
  const kept = stored.filter((item, index): item is { url: string; path: string } => Boolean(item) && images[index] === item!.url);
  await deps.remove(stored.filter((item, index): item is { url: string; path: string } => Boolean(item) && images[index] !== item!.url).map((item) => item.path)).catch(() => undefined);
  try {
    const saved = await deps.save(next, site.updatedAt);
    return { status: 200, body: { site: saved, drawn: kept.length } };
  } catch (error) {
    await deps.remove(kept.map((item) => item.path)).catch(() => undefined);
    if (error instanceof Error && error.message === "LANDING_DRAFT_CONFLICT") return { status: 409, body: { error: { code: "LANDING_DRAFT_CONFLICT", message: AI_DRAFTS_MESSAGES.conflictAfter } } };
    throw error;
  }
}
