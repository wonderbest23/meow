/*
 * 곳마다 맞춰 쓴 글 — 글 한 편을 고른 곳마다 그 곳의 모양(게시글 · 짧은 글 · 긴 글 · 소식 — lib/channel/places.ts POST_FORMS)으로 따로 쓴 것.
 * 글과 함께 이 기기에 저장한다(lib/channel/posts.ts 의 versions 칸). 쓰는 일은 서버가 한다(lib/channel/adapt.ts · app/api/channel/adapt) — 이 파일은 저장 · 읽기 · 맞는지 보기만 한다.
 *
 *   by   = 누가 썼나: ai(맞춰 쓴 글) · me(사장님이 직접 고친 글 — 다시 맞춰 쓸 때 덮지 않는다)
 *   from = 쓸 때의 원문 표시(sourceMark). 원문(제목 · 본문 · 해시태그 · 늘 붙는 안내)이 바뀌면 표시가 달라져, 화면이 '본문을 고치기 전에 쓴 글'이라고 말한다
 * 곳에 나가는 글은 versionText 하나가 만든다: 본문 → (모양이 append 면) 늘 붙는 안내 → 해시태그. 맞는지는 그 글로 본다(placeShape → fitPost) — 화면이 보여 주는 글과 재는 글이 같다.
 * 내 글투(readVoice): 사장님이 정해 둔 한 줄(style)과 직접 고친 글 몇 편(samples). 맞춰 쓸 때마다 같이 보내, 고칠수록 사장님 글에 가까워진다. 이 기기에만 둔다.
 * 규칙 시험: scripts/rule-channel-adapt.test.ts
 */
import { stripBidiControls } from "../text/bidi";
import { countTags, POST_FORMS, POST_PLACES, postForm, type Place, type PostForm, type PostShape, type PostSpec } from "./places";

export type PostPlace = Place & { post: PostSpec };
export const VERSION_TEXT_MAX = 4000, VERSION_TITLE_MAX = 100, VERSION_TAG_MAX = 10;
/** 고칠 말 · 글투 한 줄 · 본보기 한 편의 길이, 본보기 수, 한 번에 쓰는 곳 수(곳이 많으면 화면이 나눠 부른다 — 먼저 끝난 곳부터 보인다) */
export const NOTE_MAX = 200, STYLE_MAX = 300, SAMPLE_MAX = 500, SAMPLES_MAX = 3, ADAPT_BATCH = 4;

export type VersionText = { title: string; text: string; tags: string[] };
export type PlaceVersion = VersionText & { by: "ai" | "me"; at: number; from: string };
export type Versions = Record<string, PlaceVersion>;

const cut = (text: string, max: number) => { const head = text.slice(0, Math.max(0, max)), last = head.charCodeAt(head.length - 1); return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head; };
const tidy = (text: string) => stripBidiControls(text).replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** 그 곳에 붙일 해시태그 수 — 먹는다고 확인된 곳만. 모양의 권장 수와 곳의 한도 가운데 작은 쪽 */
export function tagRoom(place: PostPlace): number {
  const { works, max } = place.post.tags, best = postForm(place.post.form).tags;
  return works === true ? Math.min(best, max ?? best) : 0;
}
export function versionTags(value: unknown, max = VERSION_TAG_MAX): string[] {
  const seen = new Set<string>();
  for (const part of Array.isArray(value) ? value : []) {
    const tag = typeof part === "string" ? stripBidiControls(part).replace(/[^\p{L}\p{N}_]/gu, "").slice(0, 30) : "";
    if (tag && seen.size < max) seen.add(tag);
  }
  return [...seen];
}
/** 한 곳의 글을 그 곳의 칸에 맞게 — 제목 칸이 없는 곳은 제목을 비우고, 해시태그는 그 곳에 붙일 수까지만. 글이 비면 null */
export function cleanVersionText(place: PostPlace, value: unknown): VersionText | null {
  const row = value as Partial<VersionText> | null;
  if (!row || typeof row !== "object" || typeof row.text !== "string") return null;
  const text = cut(tidy(row.text), VERSION_TEXT_MAX);
  if (!text) return null;
  const title = place.post.title && typeof row.title === "string" ? cut(stripBidiControls(row.title).replace(/\s+/g, " ").trim(), VERSION_TITLE_MAX) : "";
  return { title, text, tags: versionTags(row.tags, tagRoom(place)) };
}
/** 저장본의 곳별 글 — 표에 있는 곳만, 모양이 틀린 줄은 버린다 */
export function cleanVersions(value: unknown): Versions {
  const rows = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, Partial<PlaceVersion> | null> : {}, clean: Versions = {};
  for (const place of POST_PLACES) {
    const row = rows[place.id], text = cleanVersionText(place, row);
    if (!row || !text || typeof row.at !== "number" || !Number.isFinite(row.at)) continue;
    clean[place.id] = { ...text, by: row.by === "me" ? "me" : "ai", at: row.at, from: typeof row.from === "string" ? row.from.slice(0, 16) : "" };
  }
  return clean;
}

/** 원문 표시 — 제목 · 본문 · 해시태그 · 늘 붙는 안내가 같으면 같은 값(짧은 지문) */
export function sourceMark(source: { title: string; body: string; tags: readonly string[]; footer: string }): string {
  const text = JSON.stringify([source.title.trim(), source.body.trim(), source.tags, source.footer.trim()]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** 늘 붙는 안내 + 해시태그 — 본문 뒤에 붙는 꼬리 */
function tail(place: PostPlace, tags: readonly string[], footer: string): string {
  const note = postForm(place.post.form).footer === "append" ? footer.trim() : "";
  return [note, tags.map((tag) => `#${tag}`).join(" ")].filter(Boolean).join("\n\n");
}
/** 그 곳에 나가는 글 — 본문 → 늘 붙는 안내(붙이는 모양일 때) → 해시태그 */
export function versionText(place: PostPlace, version: VersionText, footer: string): string {
  return [version.text.trim(), tail(place, version.tags, footer)].filter(Boolean).join("\n\n");
}
/** 손으로 고칠 때 본문에 쓸 수 있는 글자 수 — 한도를 아는 곳은 꼬리를 뺀 만큼. 한글을 둘로 세는 곳 · 한도를 못 찾은 곳은 칸을 막지 않고 맞는지 한 줄이 말한다 */
export function textRoom(place: PostPlace, version: VersionText, footer: string): number {
  const max = place.post.bodyMax, end = tail(place, version.tags, footer);
  return max === null || place.post.weighted || place.post.emojiBytes ? VERSION_TEXT_MAX : Math.max(1, Math.min(VERSION_TEXT_MAX, max - (end ? end.length + 2 : 0)));
}
/** 맞는지 볼 때의 모양 — 맞춰 쓴 글이 있으면 그 글로, 없으면 쓴 글 그대로(base) */
export function placeShape(place: PostPlace, base: { title: string; caption: string; photos: number; ratio: number }, version: VersionText | undefined, footer: string): PostShape {
  const text = version ? versionText(place, version, footer) : base.caption;
  return { title: version ? version.title : base.title, text, tags: countTags(text), photos: base.photos, ratio: base.ratio };
}

/* ---------- 내 글투 ---------- */
export const CHANNEL_VOICE_KEY = "oneulstart:channel-voice:v1";
export type VoiceSample = { form: PostForm; text: string };
export type Voice = { style: string; samples: VoiceSample[] };
const formIds = new Set<string>(POST_FORMS.map((form) => form.id));
export function cleanVoice(value: unknown): Voice {
  const row = value as Partial<Voice> | null;
  const samples = (Array.isArray(row?.samples) ? row.samples : []).filter((item): item is VoiceSample => !!item && typeof item.text === "string" && typeof item.form === "string" && formIds.has(item.form))
    .map((item) => ({ form: item.form, text: cut(tidy(item.text), SAMPLE_MAX) })).filter((item) => item.text).slice(0, SAMPLES_MAX);
  return { style: cut(tidy(typeof row?.style === "string" ? row.style : ""), STYLE_MAX), samples };
}
type VoiceStorage = Pick<Storage, "getItem" | "setItem">;
export function readVoice(storage: VoiceStorage): Voice {
  try { return cleanVoice(JSON.parse(storage.getItem(CHANNEL_VOICE_KEY) ?? "null")); } catch { return { style: "", samples: [] }; }
}
export function saveVoice(storage: VoiceStorage, voice: Voice): Voice {
  const clean = cleanVoice(voice);
  try { storage.setItem(CHANNEL_VOICE_KEY, JSON.stringify(clean)); } catch { /* 저장 칸이 꽉 차도 글 쓰기는 이어진다 */ }
  return clean;
}
/** 직접 고친 글을 본보기로 — 새 것이 앞, 모양마다 한 편, 모두 셋까지 */
export function addSample(voice: Voice, form: PostForm, text: string): Voice {
  return cleanVoice({ style: voice.style, samples: [{ form, text }, ...voice.samples.filter((item) => item.form !== form)] });
}
/** 고칠 말을 글투에 적어 둔다 — 같은 말은 한 번만, 자리가 없으면 그대로 둔다 */
export function addStyle(voice: Voice, note: string): Voice {
  const line = tidy(note).replace(/\n+/g, " ");
  if (!line || voice.style.includes(line)) return voice;
  const next = voice.style ? `${voice.style}\n${line}` : line;
  return next.length > STYLE_MAX ? voice : { ...voice, style: next };
}

/* ---------- 지금 글 · 나가는 글 ---------- */
/**
 * 지금 본문에서 나온 글인가 — 본문 · 제목 · 해시태그 · 늘 붙는 안내를 고친 뒤에는 그 전 글이 나가지 않는다(누가 썼든).
 * 화면은 저장본의 곳별 글을 바로 읽지 않고 이 길로만 읽는다(규칙 시험 scripts/rule-channel-adapt.test.ts 8).
 */
export function liveVersion(versions: Versions | undefined, id: string, mark: string): PlaceVersion | undefined {
  const version = versions?.[id];
  return version && version.from === mark ? version : undefined;
}
/** 쉬는 글 — 본문을 고치기 전에 사장님이 직접 고친 글. 지우지 않고 두었다가 사장님이 되살린다(AI 가 쓴 옛 글은 다시 쓰면 되므로 쉬는 글이 아니다) */
export function restingVersion(versions: Versions | undefined, id: string, mark: string): PlaceVersion | undefined {
  const version = versions?.[id];
  return version && version.by === "me" && version.from !== mark ? version : undefined;
}
/** 쉬는 글을 지금 본문의 글로 삼는다 */
export function reviveVersion(version: PlaceVersion, stamp: { at: number; from: string }): PlaceVersion {
  return { ...version, at: stamp.at, from: stamp.from };
}
/** 그 곳에 나가는 글 — 고른 곳이고 지금 본문에서 나온 글이 있으면 그 글, 아니면 쓴 글 그대로. 카드 · 복사 · 인스타그램에 보내는 글이 모두 이 값이다 */
export function outgoingText(place: PostPlace | undefined, picked: readonly string[], versions: Versions | undefined, mark: string, footer: string, caption: string): string {
  const version = place && picked.includes(place.id) ? liveVersion(versions, place.id, mark) : undefined;
  return place && version ? versionText(place, version, footer) : caption;
}

/* ---------- 다시 쓸 곳 · 받은 글 합치기 ---------- */
/** 다시 맞춰 쓸 곳 — 아직 안 쓴 곳과, 원문이 바뀐 뒤 그대로인 'ai' 글. 사장님이 직접 고친 글('me')은 건드리지 않는다 */
export function needsWrite(picked: readonly string[], versions: Versions, mark: string): string[] {
  return picked.filter((id) => { const version = versions[id]; return !version || version.by === "ai" && version.from !== mark; });
}
/**
 * 스스로 맞춰 쓰기 시작할 때인가(올릴 곳을 고르고 닫았을 때 · 본문을 고치고 나왔을 때) — 쓸 글이 있고,
 * 처음부터 골라져 있는 곳(first)이 아닌 곳이 비어 있거나, 이미 맞춰 쓴 글이 원문과 달라졌을 때. 처음 고른 곳 하나뿐이면 쓴 글 그대로 나가므로 묻지 않고 부르지 않는다.
 */
export function shouldAutoWrite(need: readonly string[], versions: Versions, hasText: boolean, first: readonly string[]): boolean {
  return hasText && (need.some((id) => !first.includes(id)) || need.some((id) => !!versions[id]));
}
/**
 * 스스로 맞춰 쓸 곳(없으면 빈 줄) — 헛돌지 않게: 고치는 중인 곳(editing)은 건드리지 않고(쓰던 글이 사라지지 않게),
 * 같은 본문으로 방금 못 쓴 곳(failed)은 본문이 바뀔 때까지 다시 부르지 않는다. 사장님이 단추를 누른 때는 이 길을 거치지 않는다.
 */
export function autoTargets(now: { picked: readonly string[]; versions: Versions; mark: string; hasText: boolean; first: readonly string[]; editing: string; failed: { mark: string; ids: readonly string[] } }): string[] {
  const need = needsWrite(now.picked, now.versions, now.mark).filter((id) => id !== now.editing && !(now.failed.mark === now.mark && now.failed.ids.includes(id)));
  return shouldAutoWrite(need, now.versions, now.hasText, now.first) ? need : [];
}
/** 못 쓴 곳 적기 — 같은 본문에서 못 쓴 곳은 쌓이고(다른 곳을 잘 썼다고 지워지지 않는다), 이번에 쓴 곳은 빠진다. 본문이 바뀌면 새로 적는다 */
export function noteFailed(before: { mark: string; ids: readonly string[] }, mark: string, asked: readonly string[], got: ReadonlySet<string>): { mark: string; ids: string[] } {
  const kept = before.mark === mark ? before.ids.filter((id) => !got.has(id)) : [];
  return { mark, ids: [...new Set([...kept, ...asked.filter((id) => !got.has(id))])] };
}
/** 받은 글을 저장본에 합친다 — force(그 곳을 말로 고쳐 달라고 한 것)가 아니면 사장님이 직접 고친 글은 덮지 않는다 */
export function mergeWritten(before: Versions | undefined, got: Record<string, VersionText>, stamp: { at: number; from: string }, force: boolean, live: string = stamp.from): Versions {
  const next: Versions = { ...(before ?? {}) };
  // 직접 고친 글은 그 곳을 말로 고쳐 달라고 했고(force), 답이 지금 본문(live)에서 나온 것일 때만 바뀐다 — 답을 기다리는 사이 본문이 바뀌었으면 그 답은 곧 버려질 글이라 직접 고친 글을 그대로 둔다(쉬는 글로 남는다)
  for (const [id, version] of Object.entries(got)) if (next[id]?.by !== "me" || force && stamp.from === live) next[id] = { ...version, by: "ai", at: stamp.at, from: stamp.from };
  return next;
}
/** 손으로 고친 글 — 제목 · 본문, 그리고 해시태그(tags 를 주면 그것으로 · 그 곳에 붙일 수까지만, 안 주면 그대로) */
export function handVersion(place: PostPlace, start: VersionText, edit: { title: string; text: string; tags?: readonly string[] }, stamp: { at: number; from: string }): PlaceVersion | null {
  const clean = cleanVersionText(place, { title: edit.title, text: edit.text, tags: edit.tags ?? start.tags });
  return clean ? { ...clean, by: "me", at: stamp.at, from: stamp.from } : null;
}
