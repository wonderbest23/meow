import { syntheticPreviewEnabled } from "../synthetic-preview";
import { isEditorPreviewAccount } from "./editor-preview";
import { GEMINI_IMAGE_DEFAULT_MODEL, geminiImageEngine, type ImageEngine, type ImageShape } from "../artifacts/image";

/*
 * 홈페이지 사진 · 로고를 그림 AI 로 만들기 — 스위치와 쓸 엔진 고르기(서버 전용 · 값이 드는 기능이라 기본 꺼짐).
 *   HOMEPAGE_AI_PHOTOS_ENABLED="1"  모두에게 켜짐 · "operators" 운영자 계정(lib/landing/editor-preview.ts isEditorPreviewAccount)에게만 켜짐 —
 *                                   운영에서 실제 구글 결과를 손님 모두에게 켜지 않고 확인하려고(2026-12-18 사장님). 그 밖의 값은 모두 꺼짐.
 *                                   꺼져 있으면(운영자가 아닌 계정에게 operators 도 같다) 채우기 프롬프트 · 저장 모양이 예전과 한 글자도 다르지 않다
 *   GEMINI_API_KEY                  워커 비밀값(값은 코드 · 기록 · 메시지에 남기지 않는다)
 *   HOMEPAGE_IMAGE_MODEL            모델 이름(기본 gemini-nano-banana-3)
 *   HOMEPAGE_IMAGE_ENGINE="fake"    가짜 엔진(개발 · 시험) — AI 를 부르지 않는다. 운영(NODE_ENV production · 합성 미리보기 아님)에서는 무시한다
 * homepageImageEngine: 합성 미리보기이거나 (운영이 아닌 곳의) fake → 가짜 · 켜짐 + 열쇠 → gemini · 그 밖에는 null(부르는 쪽이 '지금은 쓸 수 없어요').
 * 가짜 엔진은 프롬프트로 색을 정한 작은 진짜 PNG 를 돌려준다(무작위 없음) — 보관함의 가짜 엔진(SVG)과 달리 사진 자리에 그대로 저장할 수 있는 형식이다.
 * homepageAiPhotosAvailable: '쓸 엔진이 있다'와 같은 말 — 글 채우기가 사진 지시문을 부탁할지 · 화면이 사진 만들기를 이을지 · 만드는 길을 열지의 한 곳 판정.
 *   HOMEPAGE_AI_PHOTOS_DAILY_TOTAL  모든 손님 하루 합계 상한(기본 150)
 * 스위치 표: ops/feature-switches.ts · 규칙 시험: scripts/landing-ai-photos.test.ts · scripts/landing-ai-photos-route.test.ts
 */
export const HOMEPAGE_AI_PHOTOS_ENV = "HOMEPAGE_AI_PHOTOS_ENABLED";
export const HOMEPAGE_IMAGE_KEY_ENV = "GEMINI_API_KEY";
export const HOMEPAGE_IMAGE_MODEL_ENV = "HOMEPAGE_IMAGE_MODEL";
export const HOMEPAGE_IMAGE_ENGINE_ENV = "HOMEPAGE_IMAGE_ENGINE";
export const HOMEPAGE_IMAGE_DEFAULT_MODEL = GEMINI_IMAGE_DEFAULT_MODEL;

type Env = Record<string, string | undefined>;

export const HOMEPAGE_AI_PHOTOS_OPERATORS = "operators";
export type HomepageAiPhotosAudience = "everyone" | "operators" | "off";

/** 스위치 값으로 누구에게 열지 — "1" 모두 · "operators" 운영자 계정만 · 그 밖은 꺼짐 */
export function homepageAiPhotosAudience(env: Env = process.env): HomepageAiPhotosAudience {
  const value = env[HOMEPAGE_AI_PHOTOS_ENV];
  if (value === "1") return "everyone";
  if (value?.trim() === HOMEPAGE_AI_PHOTOS_OPERATORS) return "operators";
  return "off";
}

/** 스위치가 (누구에게든) 켜져 있는가 — 진짜 엔진을 만들지 정한다. 계정마다 열렸는지는 homepageAiPhotosOpenTo */
export function homepageAiPhotosEnabled(env: Env = process.env): boolean {
  return homepageAiPhotosAudience(env) !== "off";
}

/*
 * 하루 전체 합계(모든 손님) — 값이 드는 호출의 안전판(lib/daily-usage.ts 'landing-ai-photos-all'). 계정마다의 상한은 lib/payments/domain.ts HOMEPAGE_AI_PHOTOS_DAILY_LIMIT.
 * HOMEPAGE_AI_PHOTOS_DAILY_TOTAL 로 바꾼다(0 = 모두 막기). 숫자가 아니거나 너무 크면 기본값.
 */
export const HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_ENV = "HOMEPAGE_AI_PHOTOS_DAILY_TOTAL";
export const HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_DEFAULT = 150;
export function homepageAiPhotosDailyTotal(env: Env = process.env): number {
  const raw = env[HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_ENV]?.trim() ?? "";
  if (!/^\d{1,6}$/.test(raw)) return HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_DEFAULT;
  return Number(raw);
}

/** 사용량 기록 · 페이지 기록에 남길 모델 이름 */
export function homepageImageModel(env: Env = process.env): string {
  return env[HOMEPAGE_IMAGE_MODEL_ENV]?.trim() || HOMEPAGE_IMAGE_DEFAULT_MODEL;
}

/* ── 가짜 엔진: 한 가지 색으로 칠한 작은 PNG(압축 없는 deflate 한 덩어리) ── */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0;
  for (const byte of bytes) { a = (a + byte) % 65521; b = (b + a) % 65521; }
  return ((b << 16) | a) >>> 0;
}
const be32 = (value: number) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
function chunk(name: string, data: number[]): number[] {
  const typed = [...name].map((char) => char.charCodeAt(0)).concat(data);
  return [...be32(data.length), ...typed, ...be32(crc32(Uint8Array.from(typed)))];
}
/** 같은 글이면 같은 색(무작위 없음) */
function colorOf(text: string): [number, number, number] {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.codePointAt(0)!, 16777619) >>> 0;
  /* 너무 어둡거나 하얗지 않게 96~223 사이 */
  return [96 + (h & 0x7f), 96 + ((h >>> 8) & 0x7f), 96 + ((h >>> 16) & 0x7f)];
}
const FAKE_SIZE: Record<ImageShape, [number, number]> = { square: [16, 16], portrait: [16, 20], landscape: [16, 9] };
export function solidPng(width: number, height: number, [r, g, b]: [number, number, number]): Uint8Array {
  const raw: number[] = [];
  for (let y = 0; y < height; y += 1) { raw.push(0); for (let x = 0; x < width; x += 1) raw.push(r, g, b); }
  const length = raw.length;
  const zlib = [0x78, 0x01, 0x01, length & 0xff, (length >>> 8) & 0xff, ~length & 0xff, (~length >>> 8) & 0xff, ...raw, ...be32(adler32(Uint8Array.from(raw)))];
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk("IHDR", [...be32(width), ...be32(height), 8, 2, 0, 0, 0]),
    ...chunk("IDAT", zlib),
    ...chunk("IEND", []),
  ]);
}

export const fakePngImageEngine: ImageEngine = {
  name: "fake-png",
  async generate({ prompt, title, shape }) {
    const [width, height] = FAKE_SIZE[shape] ?? FAKE_SIZE.square;
    return { ok: true, mime: "image/png", bytes: solidPng(width, height, colorOf(`${title} ${prompt}`)) };
  },
};

/*
 * 운영인가 — 저장소의 관례(lib/persistence.ts)대로 NODE_ENV 가 production 이고 합성 미리보기(lib/synthetic-preview.ts)가 아닐 때.
 * 운영에서는 HOMEPAGE_IMAGE_ENGINE=fake 가 잘못 들어가도 무시한다(손님 홈페이지에 색 조각이 사진으로 저장되지 않게).
 * 기본 env 일 때 NODE_ENV 는 process.env.NODE_ENV 를 그대로 쓴 식으로 읽는다 — 빌드 때 값이 박혀, Cloudflare 새 isolate 의
 * 첫 요청에서 process.env 가 비어 있어도 판정이 흔들리지 않는다(lib/payments/production-runtime.ts 와 같은 이유).
 */
function productionRuntime(env: Env): boolean {
  const nodeEnv = env === process.env ? process.env.NODE_ENV : env.NODE_ENV;
  return nodeEnv === "production" && !syntheticPreviewEnabled(env);
}

/** 쓸 엔진 — synthetic: 합성 미리보기인가(열쇠가 있어도 가짜). fake 는 운영이 아닐 때만 듣는다 */
export function homepageImageEngine(env: Env = process.env, synthetic = false, fetchImpl?: typeof fetch): ImageEngine | null {
  if (synthetic) return fakePngImageEngine;
  if (env[HOMEPAGE_IMAGE_ENGINE_ENV]?.trim() === "fake" && !productionRuntime(env)) return fakePngImageEngine;
  const key = env[HOMEPAGE_IMAGE_KEY_ENV]?.trim();
  if (homepageAiPhotosEnabled(env) && key) return geminiImageEngine({ key, model: homepageImageModel(env), fetch: fetchImpl });
  return null;
}

/**
 * 사진 만들기를 쓸 수 있는가 — '쓸 엔진이 있다'와 같은 말(한 곳 판정). 글 채우기가 사진 지시문(photos)을 부탁할지, 화면에 사진 만들기를 이을지,
 * 만드는 길을 열지가 모두 이것을 본다. 운영 기본(스위치 꺼짐)은 false — 채우기 프롬프트가 예전과 한 글자도 다르지 않다.
 * 합성 미리보기는 스위치 없이도 가짜 엔진이 있어 true(흐름을 0원으로 본다). synthetic 을 넘기지 않으면 env 로 스스로 알아본다.
 */
export function homepageAiPhotosAvailable(env: Env = process.env, synthetic: boolean = syntheticPreviewEnabled(env)): boolean {
  return homepageImageEngine(env, synthetic) !== null;
}

type Who = { email?: string | null } | null | undefined;

/**
 * 이 계정에게 열렸는가 — 스위치가 "operators" 일 때만 계정을 본다(운영자 = lib/landing/editor-preview.ts 의 판정 하나, 이메일을 여기 적지 않는다).
 * 운영자가 아니면(로그인 전 포함) 꺼진 것과 똑같이 다룬다 — 길은 404, 글 채우기는 사진 지시문을 부탁하지 않는다.
 */
export function homepageAiPhotosOpenTo(who: Who, env: Env = process.env): boolean {
  return homepageAiPhotosAudience(env) !== "operators" || isEditorPreviewAccount(who?.email);
}

/** 이 계정이 지금 쓸 수 있는가 — 엔진이 있고(homepageAiPhotosAvailable) 이 계정에게 열렸다. 글 채우기 · 내 계정 동의 줄이 본다. 규칙 시험: scripts/homepage-pick-three.test.ts ⑦ */
export function homepageAiPhotosFor(who: Who, env: Env = process.env, synthetic: boolean = syntheticPreviewEnabled(env)): boolean {
  return homepageAiPhotosAvailable(env, synthetic) && homepageAiPhotosOpenTo(who, env);
}
