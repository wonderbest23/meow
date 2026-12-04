import { ARTIFACT_IMAGE_API_KEY_ENV, ARTIFACT_IMAGE_ENGINE_ENV, ARTIFACT_LIMITS } from "./config";
import type { ImageMime } from "./types";

/*
 * 그림 만들기 엔진 연결부 — 인터페이스 + 가짜 구현 + 실제 업체 하나(openai 그림 API). 실제 엔진은 열쇠가 들어오면 바로 돈다(사장님 차례: 열쇠 · 켜기).
 *   ImageEngine.generate({ prompt, title, shape }) → 그림 바이트(png · jpeg · webp · svg) 또는 실패 한 줄
 *   fakeImageEngine  AI 를 부르지 않는다. 부탁 글의 제목을 넣은 '미리보기 그림'(SVG)을 그린다 — 실제 그림이 아니라는 표시가 그림 안에 있다
 *   openaiImageEngine  POST /v1/images/generations(model ARTIFACT_IMAGE_MODEL · 기본 gpt-image-1) → b64 그림. 받은 바이트는 머리로 png · jpeg · webp 인지 다시 본다(SVG 는 받지 않는다)
 *   imageEngineFrom  ARTIFACT_IMAGE_ENGINE="openai" + ARTIFACT_IMAGE_API_KEY → 실제 엔진 · "fake" 이거나 합성 미리보기면 가짜 · 그 밖에는 null(도구가 '그림 만들기는 준비하고 있어요')
 * 열쇠는 ARTIFACT_IMAGE_API_KEY(워커 비밀값 — 값은 코드 · 기록에 남기지 않는다). 시험은 가짜 fetch 로만(scripts/artifacts-archive.test.ts).
 * 그림 주소는 우리 서버(/api/artifacts/[id]/file)에서만 나간다 — SVG 도 그 길이 sandbox 정책으로 보낸다(스크립트가 돌지 않는다).
 * 규칙 시험: scripts/artifacts.test.ts
 */
export type ImageShape = "square" | "portrait" | "landscape";
export type ImageRequest = { prompt: string; title: string; shape: ImageShape };
export type ImageResult = { ok: true; mime: ImageMime; bytes: Uint8Array } | { ok: false; message: string };
export type ImageEngine = { name: string; generate(request: ImageRequest): Promise<ImageResult> };

const SIZE: Record<ImageShape, [number, number]> = { square: [1080, 1080], portrait: [1080, 1350], landscape: [1600, 900] };
const esc = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** 같은 글이면 같은 색 — 시험이 결과를 견줄 수 있게(무작위 없음) */
function hue(text: string) { let h = 0; for (const char of text) h = (h * 31 + char.codePointAt(0)!) % 360; return h; }
/** 한 줄 글자 수로 끊는다(SVG 는 줄 바꿈을 스스로 하지 않는다) */
function lines(text: string, width: number, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.replace(/\s+/g, " ").trim().split(" ")) {
    if (!word) continue;
    if ((line ? `${line} ${word}` : word).length > width && line) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    while (line.length > width) { out.push(line.slice(0, width)); line = line.slice(width); }
  }
  if (line) out.push(line);
  return out.slice(0, max);
}

export const fakeImageEngine: ImageEngine = {
  name: "fake",
  async generate({ prompt, title, shape }) {
    const [w, h] = SIZE[shape] ?? SIZE.square;
    const base = hue(`${title} ${prompt}`);
    const heading = lines(title || prompt, 12, 3);
    const body = lines(prompt, 24, 4);
    const size = Math.round(w / 12), small = Math.round(w / 30);
    const top = h * 0.36;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${base},70%,88%)"/><stop offset="1" stop-color="hsl(${(base + 40) % 360},65%,72%)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>`
      + heading.map((text, index) => `<text x="${w / 2}" y="${top + index * size * 1.25}" font-family="sans-serif" font-size="${size}" font-weight="700" fill="#111" text-anchor="middle">${esc(text)}</text>`).join("")
      + body.map((text, index) => `<text x="${w / 2}" y="${top + heading.length * size * 1.25 + small * 1.6 + index * small * 1.5}" font-family="sans-serif" font-size="${small}" fill="#333" text-anchor="middle">${esc(text)}</text>`).join("")
      + `<text x="${w / 2}" y="${h - small * 1.6}" font-family="sans-serif" font-size="${small}" fill="#555" text-anchor="middle">미리보기 그림 · 실제 그림 AI 연결 전</text></svg>`;
    return { ok: true, mime: "image/svg+xml", bytes: new TextEncoder().encode(svg) };
  },
};

export const ARTIFACT_IMAGE_MODEL_ENV = "ARTIFACT_IMAGE_MODEL";
const OPENAI_SIZE: Record<ImageShape, string> = { square: "1024x1024", portrait: "1024x1536", landscape: "1536x1024" };
/** 바이트 머리로 그림 형식(png · jpeg · webp) — 업체가 무엇을 보내든 이것만 저장한다 */
function rasterMime(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** 실제 그림 엔진(openai 그림 API) — 열쇠는 부르는 쪽이 비밀값에서 넘긴다. 90초 넘으면 끊는다 */
export function openaiImageEngine(input: { key: string; model?: string; fetch?: typeof fetch; timeoutMs?: number }): ImageEngine {
  const call = input.fetch ?? fetch;
  return {
    name: "openai",
    async generate({ prompt, title, shape }) {
      const text = [title, prompt].filter(Boolean).join("\n").slice(0, 4000);
      try {
        const response = await call("https://api.openai.com/v1/images/generations", {
          method: "POST",
          headers: { Authorization: `Bearer ${input.key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: input.model || "gpt-image-1", prompt: text, size: OPENAI_SIZE[shape] ?? OPENAI_SIZE.square, n: 1 }),
          signal: AbortSignal.timeout(input.timeoutMs ?? 90_000),
        });
        if (!response.ok) return { ok: false, message: `그림 업체가 답하지 않았어요(${response.status}).` };
        const body = await response.json() as { data?: Array<{ b64_json?: unknown }> };
        const b64 = body.data?.[0]?.b64_json;
        if (typeof b64 !== "string") return { ok: false, message: "그림을 받지 못했어요." };
        const bytes = Uint8Array.from(atob(b64), (char) => char.charCodeAt(0));
        const mime = rasterMime(bytes);
        if (!mime || bytes.length > ARTIFACT_LIMITS.image) return { ok: false, message: "받은 그림 형식 · 크기가 맞지 않아요." };
        return { ok: true, mime, bytes };
      } catch {
        return { ok: false, message: "그림을 만들지 못했어요." };
      }
    },
  };
}

/** 쓸 엔진 — 없으면 null('준비 중'). synthetic: 합성 미리보기인가(부르는 쪽이 lib/synthetic-preview.ts 로 넘긴다) */
export function imageEngineFrom(env: Record<string, string | undefined> = process.env, synthetic = false, fetchImpl?: typeof fetch): ImageEngine | null {
  const name = env[ARTIFACT_IMAGE_ENGINE_ENV]?.trim();
  const key = env[ARTIFACT_IMAGE_API_KEY_ENV]?.trim();
  if (name === "openai" && key && !synthetic) return openaiImageEngine({ key, model: env[ARTIFACT_IMAGE_MODEL_ENV]?.trim(), fetch: fetchImpl });
  if (name === "fake" || synthetic) return fakeImageEngine;
  return null;
}
