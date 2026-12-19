/*
 * 내 채널(/plan/my/channel) — 가게 인스타그램 글을 만드는 길의 규칙과 저장. 화면(app/plan/my/channel/Channel.tsx)은 이 표를 그리기만 한다.
 * 바탕: 사업체 공식 계정 6곳 72개 글 + 동네 가게 4곳 48개 글 조사(2026-12-18).
 *   - 글 종류: 새 메뉴 · 오늘 작업 · 오늘 라인업 · 예고 · 휴무 안내 · 행사
 *   - 글의 틀: 첫 줄 제목 → 짧은 본문 → 끝에 늘 붙는 안내(영업시간 · 예약 방법) → 해시태그 조금
 *   - 사진: 세로 4:5 가 기본, 동네 가게는 정사각도 많다. 한 글에 여러 장
 *   - 주기: 몰아 올리고 멈추는 대신 주 3개(월 · 수 · 금)로 나눈다
 * 지금 이 화면은 인스타그램에 대신 올리지 않는다(연결 전). 사진 저장 · 글 복사까지가 실제로 되는 일이라, 화면은 '올렸다 · 예약됐다'고 말하지 않는다.
 * 저장은 이 기기에만(localStorage — 사진 원본은 lib/channel/photo-db.ts 의 기기 저장소). 이 파일은 서버 · 운영 DB · AI 를 부르지 않는다.
 *   곳마다 맞춰 쓴 글(versions 칸)은 서버가 AI 로 써 준 것을 받아 여기 저장한 것이다 — 쓰는 길은 lib/channel/adapt.ts · app/api/channel/adapt, 저장 모양은 lib/channel/versions.ts.
 * 규칙 시험: scripts/rule-my-channel.test.ts
 */
import { stripBidiControls } from "../text/bidi";
import { cleanVersions, type Versions } from "./versions";
import { cleanPlaces, DEFAULT_POST_PLACES } from "./places";

export const CHANNEL_HREF = "/plan/my/channel";
export const CHANNEL_TITLE = "내 채널";
export const CHANNEL_KEY = "oneulstart:channel:v1";
export const CHANNEL_FOOTER_KEY = "oneulstart:channel-footer:v1";

/** 인스타그램 글 한도(글자 2,200 · 해시태그는 조사한 계정들이 0~5개) · 한 글의 사진 수 */
export const CAPTION_MAX = 2200;
export const TAG_MAX = 5;
export const TITLE_MAX = 30;
export const FOOTER_MAX = 300;
export const PHOTO_MAX = 10;

/** 글 종류 — 조사에서 나온 여섯 가지. hint 는 본문 칸의 예시 한 줄 */
export const POST_KINDS = [
  { id: "new", label: "새 메뉴", hint: "이번 주 금요일까지만 구워요." },
  { id: "work", label: "오늘 작업", hint: "오늘 한 작업이에요." },
  { id: "lineup", label: "오늘 라인업", hint: "오늘 준비한 것들이에요." },
  { id: "teaser", label: "예고", hint: "다음 주에 만나요." },
  { id: "closed", label: "휴무 안내", hint: "이번 주 월요일은 쉬어요." },
  { id: "event", label: "행사", hint: "이번 주말에만 드려요." },
] as const;
export type PostKindId = (typeof POST_KINDS)[number]["id"];

/** 사진 비율 — 인스타그램 피드가 받는 범위(세로 4:5 ~ 가로 1.91:1) 안. 내보내는 너비는 1080 */
export const PHOTO_WIDTH = 1080;
export const PHOTO_RATIOS = [
  { id: "portrait", label: "세로 4:5", ratio: 4 / 5 },
  { id: "square", label: "정사각 1:1", ratio: 1 },
  { id: "wide", label: "가로 1.91:1", ratio: 1.91 },
] as const;
export type PhotoRatioId = (typeof PHOTO_RATIOS)[number]["id"];
export const photoRatio = (id: PhotoRatioId) => PHOTO_RATIOS.find((item) => item.id === id) ?? PHOTO_RATIOS[0];
export const photoSize = (id: PhotoRatioId) => ({ width: PHOTO_WIDTH, height: Math.round(PHOTO_WIDTH / photoRatio(id).ratio) });

/** 사진 고치기 값 — 모두 -100~100, 0 이면 원본 그대로 */
export type PhotoAdjust = { bright: number; contrast: number; sat: number; warm: number };
export const NO_ADJUST: PhotoAdjust = { bright: 0, contrast: 0, sat: 0, warm: 0 };
export const ADJUST_ROWS = [
  { id: "bright", label: "밝기" },
  { id: "contrast", label: "대비" },
  { id: "sat", label: "채도" },
  { id: "warm", label: "따뜻함" },
] as const;
/** 필터 — 고치기 값의 묶음(같은 계산을 쓴다. 따로 된 효과가 아니다) */
export const PHOTO_FILTERS: ReadonlyArray<{ id: string; label: string; adjust: PhotoAdjust }> = [
  { id: "none", label: "원본", adjust: NO_ADJUST },
  { id: "bright", label: "밝게", adjust: { bright: 14, contrast: 4, sat: 4, warm: 0 } },
  { id: "warm", label: "따뜻하게", adjust: { bright: 6, contrast: 4, sat: 10, warm: 30 } },
  { id: "vivid", label: "선명하게", adjust: { bright: 2, contrast: 18, sat: 24, warm: 0 } },
  { id: "soft", label: "부드럽게", adjust: { bright: 10, contrast: -12, sat: -8, warm: 8 } },
  { id: "cool", label: "시원하게", adjust: { bright: 4, contrast: 6, sat: 0, warm: -28 } },
  { id: "mono", label: "흑백", adjust: { bright: 0, contrast: 10, sat: -100, warm: 0 } },
];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));
export const cleanAdjust = (adjust: Partial<PhotoAdjust> | null | undefined): PhotoAdjust => ({
  bright: Math.round(clamp(adjust?.bright ?? 0, -100, 100)), contrast: Math.round(clamp(adjust?.contrast ?? 0, -100, 100)),
  sat: Math.round(clamp(adjust?.sat ?? 0, -100, 100)), warm: Math.round(clamp(adjust?.warm ?? 0, -100, 100)),
});

/**
 * 사진 점(RGBA 줄)에 고치기 값을 입힌다 — 미리 보기와 저장이 같은 계산을 쓴다(보이는 것과 저장되는 것이 같다).
 * 기기 브라우저마다 다른 그림판 필터 기능에 기대지 않고 직접 계산한다. 값이 모두 0 이면 한 점도 바뀌지 않는다.
 */
export function applyAdjust(pixels: Uint8ClampedArray, raw: PhotoAdjust): void {
  const adjust = cleanAdjust(raw);
  if (!adjust.bright && !adjust.contrast && !adjust.sat && !adjust.warm) return;
  const add = adjust.bright * 1.2, gain = 1 + adjust.contrast / 100, sat = 1 + adjust.sat / 100, warm = adjust.warm * 0.3;
  for (let i = 0; i < pixels.length; i += 4) {
    let r = (pixels[i] - 128) * gain + 128 + add + warm, g = (pixels[i + 1] - 128) * gain + 128 + add, b = (pixels[i + 2] - 128) * gain + 128 + add - warm;
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * sat; g = gray + (g - gray) * sat; b = gray + (b - gray) * sat;
    pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b;
  }
}

/** 사진을 재서 고치기 값을 정한다(알아서 맞추기) — 어두우면 밝게, 밋밋하면 대비를, 색이 빠졌으면 채도를. 이미 좋은 사진은 거의 건드리지 않는다 */
export function autoAdjust(pixels: Uint8ClampedArray): PhotoAdjust {
  let sum = 0, sumSq = 0, satSum = 0, count = 0;
  for (let i = 0; i < pixels.length; i += 16) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], lum = 0.299 * r + 0.587 * g + 0.114 * b, max = Math.max(r, g, b);
    sum += lum; sumSq += lum * lum; satSum += max ? (max - Math.min(r, g, b)) / max : 0; count++;
  }
  if (!count) return NO_ADJUST;
  const mean = sum / count, spread = Math.sqrt(Math.max(0, sumSq / count - mean * mean)), sat = satSum / count;
  return cleanAdjust({ bright: clamp((132 - mean) / 4, -20, 25), contrast: clamp((58 - spread) / 2.5, -6, 22), sat: clamp((0.36 - sat) * 70, -6, 20), warm: 0 });
}
const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);
/** 알아서 맞춘 뒤 보이는 한 줄 — 무엇을 얼마나 바꿨는지 */
export function adjustLine(adjust: PhotoAdjust): string {
  const parts = ADJUST_ROWS.filter((row) => adjust[row.id] !== 0).map((row) => `${row.label} ${signed(adjust[row.id])}`);
  return parts.length ? `${parts.join(" · ")}로 맞췄어요.` : "이미 잘 나온 사진이라 그대로 뒀어요.";
}

/** 해시태그 — '#' 과 빈칸 · 쉼표로 나눠 최대 5개, 겹치면 하나만 */
export function cleanTags(text: string): string[] {
  const seen = new Set<string>();
  for (const part of stripBidiControls(text).split(/[\s,#]+/)) { const tag = part.replace(/[^\p{L}\p{N}_]/gu, "").slice(0, 30); if (tag && seen.size < TAG_MAX) seen.add(tag); }
  return [...seen];
}

export type CaptionParts = { title: string; body: string; footer: string; tags: string[] };
/** 글자 수로 자르되 이모지 같은 두 칸 글자의 반쪽을 남기지 않는다 */
export function cutText(text: string, max: number): string {
  const cut = text.slice(0, Math.max(0, max)), last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** 주소에 적힌 글 번호 — 잘못 적힌 주소(%zz)는 빈 값(화면이 '찾을 수 없어요'를 보인다) */
export function postIdFrom(raw: string): string { try { return decodeURIComponent(raw).slice(0, 64); } catch { return ""; } }

/*
 * 사진 위 제목 맞추기 — 어떤 제목도 잘리지 않는다.
 *   낱말(빈칸) 단위로 먼저 나누고, 두 줄에 안 들어가면 글자 크기를 한 단계씩 줄인다. 그래도 안 되면 글자 단위로 나눈다.
 *   끝까지 안 들어가면 줄을 더 쓴다(버리지 않는다). measure(글, 크기) = 그 크기로 그렸을 때의 폭 — 캔버스가 넣어 준다(시험은 가짜 자로 잰다).
 */
export const TITLE_SCALES = [1, 0.9, 0.8, 0.7, 0.6, 0.5] as const;
export const TITLE_LINES = 2;
export type TitleFit = { size: number; lines: string[] };
function wrapTitle(measure: (text: string) => number, text: string, max: number, byWord: boolean): string[] {
  const lines: string[] = []; let line = "";
  const put = (piece: string, gap: string) => {
    if (!line) { line = piece; return; }
    if (measure(line + gap + piece) <= max) line += gap + piece; else { lines.push(line); line = piece; }
  };
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    if (byWord && measure(word) <= max) { put(word, " "); continue; }
    let first = true;
    for (const char of word) { put(char, first && line ? " " : ""); first = false; }
  }
  if (line) lines.push(line);
  return lines;
}
export function fitTitle(measure: (text: string, size: number) => number, title: string, max: number, base: number): TitleFit {
  let last: TitleFit = { size: base, lines: [] };
  for (const byWord of [true, false]) for (const scale of TITLE_SCALES) {
    const size = Math.max(1, Math.round(base * scale));
    last = { size, lines: wrapTitle((text) => measure(text, size), title, max, byWord) };
    if (last.lines.length <= TITLE_LINES) return last;
  }
  return last;
}

/** 글 한 편 — <제목> → 본문 → 늘 붙는 안내 → 해시태그. 빈 칸은 건너뛰고, 2,200자를 넘으면 본문부터 줄인다(안내 · 해시태그는 지킨다) */
export function composeCaption(parts: CaptionParts): string {
  const title = cutText(stripBidiControls(parts.title).trim(), TITLE_MAX), footer = cutText(stripBidiControls(parts.footer).trim(), FOOTER_MAX);
  const tags = cleanTags(parts.tags.join(" ")).map((tag) => `#${tag}`).join(" ");
  const tail = [footer, tags].filter(Boolean).join("\n\n"), head = title ? `<${title}>` : "";
  const room = Math.max(0, CAPTION_MAX - head.length - tail.length - 4);
  const body = cutText(stripBidiControls(parts.body).trim(), room).trim();
  return cutText([[head, body].filter(Boolean).join("\n"), tail].filter(Boolean).join("\n\n"), CAPTION_MAX);
}

/** 올릴 날 — 주 3개(월 · 수 · 금) 자리 가운데, 이미 잡힌 날을 빼고 가장 가까운 다음 자리. 시간은 저녁 6시 · 낮 12시 · 저녁 7시 */
export const WEEK_SLOTS: ReadonlyArray<{ day: number; hour: number }> = [{ day: 1, hour: 18 }, { day: 3, hour: 12 }, { day: 5, hour: 19 }];
export function nextSlot(now: number, taken: readonly number[]): number {
  const used = new Set(taken.map((at) => new Date(at).toDateString()));
  for (let offset = 0; offset < 60; offset++) {
    const date = new Date(now); date.setDate(date.getDate() + offset);
    const slot = WEEK_SLOTS.find((item) => item.day === date.getDay());
    if (!slot) continue;
    date.setHours(slot.hour, 0, 0, 0);
    if (date.getTime() > now && !used.has(date.toDateString())) return date.getTime();
  }
  return now + 24 * 60 * 60 * 1000;
}
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
export function slotLabel(at: number): string {
  const date = new Date(at), hour = date.getHours();
  const time = hour === 12 ? "낮 12시" : hour === 0 ? "밤 12시" : `${hour < 12 ? "오전" : "오후"} ${hour % 12}시`;
  return `${date.getMonth() + 1}월 ${date.getDate()}일(${DAYS[date.getDay()]}) ${time}${date.getMinutes() ? ` ${date.getMinutes()}분` : ""}`;
}
/** <input type="datetime-local"> 값(기기 시간) ↔ 시각 */
export function slotInputValue(at: number): string {
  const date = new Date(at), two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** 사진 한 장 — id 는 기기 저장소의 원본 열쇠. x · y 는 자르기 자리(0~1), zoom 은 1~4 */
export type ChannelPhoto = { id: string; x: number; y: number; zoom: number; adjust: PhotoAdjust };
export type TitlePlace = "top" | "middle" | "bottom";
export const TITLE_PLACES: ReadonlyArray<{ id: TitlePlace; label: string; at: number }> = [{ id: "top", label: "위", at: 0.14 }, { id: "middle", label: "가운데", at: 0.5 }, { id: "bottom", label: "아래", at: 0.84 }];
export type ChannelPost = {
  id: string; kind: PostKindId; title: string; body: string; tags: string[]; at: number; made: number;
  ratio: PhotoRatioId; place: TitlePlace; onPhoto: boolean; photos: ChannelPhoto[]; thumb?: string;
  /** 인스타그램에 보낸 글의 번호(서버가 준 것) — 같은 글을 두 번 보내지 않게 화면이 그 글의 상태를 보여 준다 */
  sentId?: string;
  /** 올릴 곳 — lib/channel/places.ts 의 줄 이름. 예전 글(칸 없음)은 인스타그램 */
  places: string[];
  /** 곳마다 맞춰 쓴 글 — 없는 곳은 쓴 글 그대로 나간다(lib/channel/versions.ts) */
  versions?: Versions;
};
export type ChannelStorage = Pick<Storage, "getItem" | "setItem">;

const kindIds = new Set<string>(POST_KINDS.map((kind) => kind.id)), ratioIds = new Set<string>(PHOTO_RATIOS.map((ratio) => ratio.id)), placeIds = new Set<string>(TITLE_PLACES.map((place) => place.id));
function cleanPost(value: unknown): ChannelPost | null {
  const row = value as Partial<ChannelPost> | null;
  if (!row || typeof row.id !== "string" || !row.id || typeof row.kind !== "string" || !kindIds.has(row.kind) || typeof row.at !== "number" || !Number.isFinite(row.at)) return null;
  const photos = (Array.isArray(row.photos) ? row.photos : []).filter((photo): photo is ChannelPhoto => !!photo && typeof photo.id === "string" && !!photo.id).slice(0, PHOTO_MAX)
    .map((photo) => ({ id: photo.id, x: clamp(photo.x, 0, 1), y: clamp(photo.y, 0, 1), zoom: clamp(photo.zoom || 1, 1, 4), adjust: cleanAdjust(photo.adjust) }));
  const versions = cleanVersions(row.versions);
  return {
    id: row.id, kind: row.kind as PostKindId, at: row.at, made: typeof row.made === "number" ? row.made : row.at,
    title: stripBidiControls(typeof row.title === "string" ? row.title : "").slice(0, TITLE_MAX), body: stripBidiControls(typeof row.body === "string" ? row.body : "").slice(0, CAPTION_MAX),
    tags: cleanTags(Array.isArray(row.tags) ? row.tags.filter((tag) => typeof tag === "string").join(" ") : ""),
    ratio: typeof row.ratio === "string" && ratioIds.has(row.ratio) ? row.ratio as PhotoRatioId : "portrait", place: typeof row.place === "string" && placeIds.has(row.place) ? row.place as TitlePlace : "top",
    onPhoto: row.onPhoto !== false, photos, ...(typeof row.thumb === "string" && row.thumb.startsWith("data:image/") && row.thumb.length < 60_000 ? { thumb: row.thumb } : {}),
    ...(typeof row.sentId === "string" && /^[0-9a-f-]{36}$/.test(row.sentId) ? { sentId: row.sentId } : {}),
    places: cleanPlaces(row.places),
    ...(Object.keys(versions).length ? { versions } : {}),
  };
}

/** 저장본이 망가졌거나 모양이 틀린 줄은 버리고 읽는다. 올릴 날이 빠른 순서 */
export function readPosts(storage: ChannelStorage): ChannelPost[] {
  try {
    const rows = JSON.parse(storage.getItem(CHANNEL_KEY) ?? "[]");
    return Array.isArray(rows) ? rows.map(cleanPost).filter((post): post is ChannelPost => post !== null).sort((a, b) => a.at - b.at) : [];
  } catch { return []; }
}
function write(storage: ChannelStorage, posts: ChannelPost[]): boolean {
  try { storage.setItem(CHANNEL_KEY, JSON.stringify(posts)); return true; } catch { return false; }
}
/** 새 글 — 종류만 정하고, 올릴 날은 다음 빈 자리로 */
export function newPost(storage: ChannelStorage, kind: PostKindId, now: number, id: string): ChannelPost {
  const posts = readPosts(storage);
  const post: ChannelPost = { id, kind, title: "", body: "", tags: [], at: nextSlot(now, posts.map((item) => item.at)), made: now, ratio: "portrait", place: "top", onPhoto: true, photos: [], places: [...DEFAULT_POST_PLACES] };
  write(storage, [...posts, post]);
  return post;
}
/** 고친 글을 저장 — 저장 칸이 꽉 찼으면 작은 사진(thumb)을 빼고 다시 넣는다. 그래도 안 되면 false */
export function savePost(storage: ChannelStorage, post: ChannelPost): boolean {
  const clean = cleanPost(post);
  if (!clean) return false;
  const rest = readPosts(storage).filter((item) => item.id !== clean.id);
  if (write(storage, [...rest, clean])) return true;
  const { thumb: _thumb, ...light } = clean;
  return write(storage, [...rest, light]);
}
export function removePost(storage: ChannelStorage, id: string): ChannelPost | null {
  const posts = readPosts(storage), gone = posts.find((post) => post.id === id) ?? null;
  if (gone) write(storage, posts.filter((post) => post.id !== id));
  return gone;
}

/** 늘 붙는 안내(영업시간 · 예약 방법) — 한 번 적어 두면 글마다 끝에 붙는다 */
export function readFooter(storage: ChannelStorage): string {
  try { return stripBidiControls(storage.getItem(CHANNEL_FOOTER_KEY) ?? "").slice(0, FOOTER_MAX); } catch { return ""; }
}
export function saveFooter(storage: ChannelStorage, text: string): void {
  try { storage.setItem(CHANNEL_FOOTER_KEY, stripBidiControls(text).slice(0, FOOTER_MAX)); } catch { /* 저장 칸이 꽉 찼으면 이번 화면에만 남는다 */ }
}
export const postCaption = (post: ChannelPost, footer: string) => composeCaption({ title: post.title, body: post.body, footer, tags: post.tags });
export const kindLabel = (id: PostKindId) => POST_KINDS.find((kind) => kind.id === id)?.label ?? "";

/** 걸음마다 주소가 있다 — 목록(/plan/my/channel) → 사진 고치기(/글) → 글과 올릴 날(/글/text). ← 와 휴대폰 뒤로 가기가 한 걸음씩 돌아간다 */
export const CHANNEL_STEPS = {
  photo: { title: "사진 고치기", back: "내 채널로 돌아가기" },
  text: { title: "글과 올릴 날", back: "사진 고치기로 돌아가기" },
} as const;
export const postHref = (id: string, step: "photo" | "text" = "photo") => `${CHANNEL_HREF}/${encodeURIComponent(id)}${step === "text" ? "/text" : ""}`;
/** 저장하는 사진 파일 이름 — 순서대로 번호를 붙인다 */
export const photoFileLabel = (order: number) => `내채널-${order + 1}.jpg`;
