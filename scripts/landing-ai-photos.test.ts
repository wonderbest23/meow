import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fakeImageEngine, geminiImageEngine, imageEngineFrom, type ImageRequest } from "../lib/artifacts/image";
import { ARTIFACT_LIMITS } from "../lib/artifacts/config";
import { fakePngImageEngine, homepageAiPhotosEnabled, homepageImageEngine, HOMEPAGE_IMAGE_DEFAULT_MODEL } from "../lib/landing/ai-photos-config";
import { applyHomepageCopy, cleanPhotoPlan, homepageCopySchema, homepageFillPrompt, isMedicalBusinessText, isMedicalPhotoTexts, medicalPhotoReason, normalizeHomepageCopy, PHOTO_SHOP_KINDS, photoGuardContext, sanitizeScene, type HomepageCopy } from "../lib/landing/ai-fill";
import { AI_PHOTO_LOGO_ID, applyAiPhotos, photoIndustryEn, photoJobsToMake, photoPrompt, photoZeroReason, planPhotoJobs, planPhotoMood, type PhotoJob } from "../lib/landing/ai-photos";
import { PHOTO_SLOTS } from "../lib/landing/photo-library";
import { landingDraftFromPlan } from "../lib/landing/from-plan";
import { landingDraftSchema, type LandingDraft } from "../lib/landing/domain";
import { landingPageDataSchema } from "../lib/landing/page-data";
import { createBusinessTemplate } from "../lib/landing/brainwave/business-content";
import { HOMEPAGE_AI_FILL_DAILY_LIMIT, HOMEPAGE_AI_PHOTOS_DAILY_LIMIT } from "../lib/payments/domain";
import { memoryDailyUsageStore, reserveDailyUsage } from "../lib/daily-usage";
import { IMAGE_USD_PER_IMAGE, imageCostUsd, imageUsageModel, isImageRow, priceFor, rowCostUsd, summarizeUsage, USAGE_KIND_LABELS } from "../lib/llm/cost";
import { FEATURE_SWITCHES } from "../ops/feature-switches";

/*
 * 홈페이지 사진 · 로고를 그림 AI(구글 Gemini 이미지 모델)로 만드는 서버 부품의 규칙 — 실제 AI 0번(가짜 fetch 만) · 운영 접속 없음.
 *   ① 엔진: 요청 모양(주소 · 헤더 셋 · 본문)이 문서와 같다. 답은 steps 의 model_output → image 칸에서 꺼낸다
 *   ② 엔진 실패는 모두 { ok: false, message } — 그림 없음 · 깨진 base64 · SVG/HTML 바이트 · 크기 초과 · 4xx/429/5xx · 타임아웃. 열쇠는 어디에도 나오지 않는다
 *   ③ 쓸 엔진 고르기 다섯 갈래 — 합성 미리보기 · fake · 켜짐+열쇠 · 켜짐+열쇠 없음 · 꺼짐
 *   ④ 스위치가 꺼져 있으면(운영 기본) 채우기 프롬프트는 한 글자도 다르지 않다 · 옛 답도 그대로 통과한다 · 저장되는 글 모양도 같다
 *   ⑤ 사진 지시문 다듬기(상호 · 금지어 · 메뉴 개수)
 *   ⑥ 디자인마다 만들 일 목록 — 병원 디자인 · 의료 업종은 0장
 *   ⑦ 사진 프롬프트 — 상호 없음 · 사람/글자 금지 문장 있음 · 크기와 형식
 *   ⑧ 적용 — 사장님 사진은 그대로 · 부분 실패 · 로고 규칙 · 기록
 *   ⑨ 값 — 장당 단가 한 곳 · 하루 상한 · 스위치 표
 *   필수1 · 필수2 · nit — 독립 검토(2026-12-17) 반례: 넓은 의료 판정 0장 · 구글에 가는 지시문 거르기(전화 · 주소 · 이름 · 숫자) · 운영에서 fake 무시 · 허용 호스트
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}

const KEY = "test-key-NEVER-SHOW-0123456789";
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 2, 3, 4, 5]);
const imageBody = (data: string) => ({ id: "i1", steps: [{ type: "thought", content: [{ type: "text", text: "..." }] }, { type: "model_output", content: [{ type: "text", text: "here" }, { type: "image", mime_type: "image/jpeg", data }] }] });
type Call = { url: string; init: RequestInit };
function fakeFetch(reply: (call: Call) => Response | Promise<Response>): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const impl = (async (url: unknown, init?: RequestInit) => { const call = { url: String(url), init: init ?? {} }; calls.push(call); return reply(call); }) as typeof fetch;
  return { fetch: impl, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const REQUEST: ImageRequest = { prompt: "A bowl of soup on a wooden table", title: "", shape: "landscape", size: "2K", format: "jpeg" };

/* ── 계획서 · 초안 ── */
const SHOP = "골목빵집";
const plan = { title: SHOP, answers: {} as Record<string, Record<string, unknown>>, sections: { "market/products": { markdown: "소금빵과 식빵을 굽습니다." } } };
/* 꺼짐 프롬프트 지문 — 이 PR 을 만들기 전(main fcbd37e7)의 homepageFillPrompt(plan) 를 그대로 찍은 값. 채우기 규칙을 일부러 고칠 때만 함께 바꾼다 */
const OFF_PROMPT_SYSTEM_SHA = "464c3c62d4aaa444e396f2584baf58d7224d43de5c9f8975e6f8f427d91e652e";
const OFF_PROMPT_USER_SHA = "9031b7b6f4cf1f7591de15aa01dc2eb273c76caaa4c9d95a5c27093d5ee7ca97";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

function draftFor(page: string, title = SHOP): LandingDraft {
  const base = landingDraftFromPlan({ planTitle: title, business: {}, answers: {} });
  return { ...base, pageData: { ...base.pageData!, brainwave: createBusinessTemplate(base.pageData!.businessContent!, page) } };
}
const PHOTOS = {
  hero: "나무 도마 위에 갓 구운 소금빵 여러 개",
  menu: ["흰 접시에 담긴 소금빵", "종이 봉투에 담긴 식빵", "유리병에 담긴 딸기잼"],
  cards: ["밀가루가 묻은 나무 밀대", "오븐에서 나온 빵 판", "빵을 담는 손만", "창가에 놓인 빵 바구니"],
  mood: "아침 햇살이 드는 따뜻한 분위기",
  logo: { symbol: "둥근 빵 모양 도형", color: "갈색" },
};
const RAW_COPY = {
  tagline: "아침마다 굽는 동네 빵", cardsTitle: "이렇게 구워요", cardsIntro: "매일 아침 구워요.",
  cards: [{ title: "소금빵", body: "버터를 넣어 구워요." }, { title: "식빵", body: "우유로 반죽해요." }, { title: "딸기잼", body: "직접 졸여요." }],
  process: { title: "이용 순서", steps: ["① 고르기 — 진열대에서 골라요", "② 받기 — 봉투에 담아 드려요"] },
  closing: "오늘 구운 빵을 만나 보세요", closingSub: "편하게 들러 주세요.", cta: "문의하기",
  menu: { title: "메뉴", intro: "", items: [{ name: "소금빵", price: "문의" }, { name: "식빵", price: "문의" }] },
};

async function main() {
  /* 운영에서 그림이 실패하면 이유를 기록으로 남긴다(2026-12-18 운영 시험: 운영에서만 실패 — 이유가 남지 않아 알 수 없었다) */
  await rule("①-기록 실패 이유 — 업체가 거절하면 상태 · 구글 오류 글을 한 줄 남기고 열쇠는 남기지 않는다", async () => {
    const lines: string[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
    try {
      const refused = fakeFetch(() => new Response(JSON.stringify({ error: { code: 400, message: "User location is not supported for the API use.", status: "FAILED_PRECONDITION" } }), { status: 400 }));
      const failed = await geminiImageEngine({ key: KEY, fetch: refused.fetch }).generate(REQUEST);
      assert.equal(failed.ok, false);
      const thrown = fakeFetch(() => { throw new TypeError("network down"); });
      assert.equal((await geminiImageEngine({ key: KEY, fetch: thrown.fetch }).generate(REQUEST)).ok, false);
      const fine = fakeFetch(() => json(imageBody(b64(JPEG))));
      assert.ok((await geminiImageEngine({ key: KEY, fetch: fine.fetch }).generate(REQUEST)).ok);
    } finally {
      console.warn = warn;
    }
    assert.equal(lines.length, 2, "실패 두 번에 한 줄씩 · 성공은 남기지 않는다");
    assert.match(lines[0], /gemini-image/);
    assert.match(lines[0], /400/);
    assert.match(lines[0], /User location is not supported/);
    assert.match(lines[1], /TypeError/);
    assert.ok(lines.every((line) => !line.includes(KEY) && line.length <= 600), "열쇠를 남기지 않고 길이를 줄인다");
  });

  /* ───────── ① 엔진 요청 · 답 ───────── */
  await rule("① 요청 모양 — 주소 · 헤더 셋 · 본문(모델 · 글 · 그림 형식 · 비율 · 크기 · 생각 최소)", async () => {
    const { fetch: f, calls } = fakeFetch(() => json(imageBody(b64(JPEG))));
    const result = await geminiImageEngine({ key: KEY, fetch: f }).generate(REQUEST);
    assert.ok(result.ok, "가짜 답으로 성공");
    assert.equal(result.ok && result.mime, "image/jpeg");
    assert.deepEqual(result.ok && [...result.bytes], [...JPEG]);
    assert.equal(calls.length, 1, "한 장에 한 번만 부른다(다시 시도 없음 — 값이 드는 호출)");
    assert.equal(calls[0].url, "https://generativelanguage.googleapis.com/v1beta/interactions");
    assert.equal(calls[0].init.method, "POST");
    const headers = new Headers(calls[0].init.headers);
    assert.equal(headers.get("x-goog-api-key"), KEY);
    assert.equal(headers.get("Content-Type"), "application/json");
    assert.equal(headers.get("Api-Revision"), "2026-05-20");
    assert.equal([...headers.keys()].length, 3, "헤더는 셋뿐");
    assert.ok(!calls[0].url.includes(KEY), "열쇠를 주소에 싣지 않는다");
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
      model: "gemini-nano-banana-3",
      input: [{ type: "text", text: REQUEST.prompt }],
      response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: "16:9", image_size: "2K" },
      generation_config: { thinking_level: "minimal" },
    });
    assert.ok(calls[0].init.signal instanceof AbortSignal, "타임아웃 신호");
  });

  await rule("① 모양 → 비율(1:1 · 4:5 · 16:9) · 기본값(1K · jpeg) · png · 모델 바꾸기", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { fetch: f } = fakeFetch((call) => { seen.push(JSON.parse(String(call.init.body))); return json(imageBody(b64(JPEG))); });
    const engine = geminiImageEngine({ key: KEY, fetch: f, model: "other-image-model" });
    await engine.generate({ prompt: "a", title: "", shape: "square" });
    await engine.generate({ prompt: "a", title: "", shape: "portrait", format: "png" });
    await engine.generate({ prompt: "a", title: "T", shape: "landscape", size: "1K" });
    assert.deepEqual(seen.map((body) => (body.response_format as Record<string, string>).aspect_ratio), ["1:1", "4:5", "16:9"]);
    assert.deepEqual(seen.map((body) => (body.response_format as Record<string, string>).image_size), ["1K", "1K", "1K"]);
    assert.deepEqual(seen.map((body) => (body.response_format as Record<string, string>).mime_type), ["image/jpeg", "image/png", "image/jpeg"]);
    assert.ok(seen.every((body) => body.model === "other-image-model"));
    assert.deepEqual(seen[2].input, [{ type: "text", text: "T\na" }], "제목이 있으면 글 앞에");
  });

  /* ───────── ② 실패 ───────── */
  await rule("② 실패는 모두 { ok: false, message } — 열쇠는 메시지 · 기록(console)에 없다", async () => {
    const logged: string[] = [];
    const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
    const capture = (...args: unknown[]) => { logged.push(args.map((item) => (item instanceof Error ? `${item.message} ${item.stack}` : typeof item === "string" ? item : JSON.stringify(item))).join(" ")); };
    const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const HTML = new TextEncoder().encode("<!doctype html><html><body>hi</body></html>");
    const big = new Uint8Array(ARTIFACT_LIMITS.image + 1); big.set(JPEG);
    const cases: Array<{ name: string; reply: () => Response | Promise<Response>; request?: Partial<ImageRequest>; timeoutMs?: number }> = [
      { name: "그림 칸 없음(글만)", reply: () => json({ steps: [{ type: "model_output", content: [{ type: "text", text: "sorry" }] }] }) },
      { name: "steps 없음", reply: () => json({}) },
      { name: "그림이 model_output 밖에만", reply: () => json({ steps: [{ type: "thought", content: [{ type: "image", data: b64(JPEG) }] }] }) },
      { name: "data 가 글자가 아님", reply: () => json(imageBody(42 as unknown as string)) },
      { name: "깨진 base64", reply: () => json(imageBody("@@@not-base64@@@")) },
      { name: "SVG 바이트", reply: () => json(imageBody(b64(SVG))) },
      { name: "HTML 바이트", reply: () => json(imageBody(b64(HTML))) },
      { name: "빈 바이트", reply: () => json(imageBody("")) },
      { name: "크기 초과(기본 상한)", reply: () => json(imageBody(b64(big))) },
      { name: "크기 초과(부르는 쪽 상한)", reply: () => json(imageBody(b64(JPEG))), request: { maxBytes: JPEG.length - 1 } },
      { name: "400", reply: () => json({ error: { code: 400, status: "INVALID_ARGUMENT", message: `API key ${KEY} bad` } }, 400) },
      { name: "403", reply: () => json({ error: { message: `key=${KEY}` } }, 403) },
      { name: "429", reply: () => json({ error: { message: `quota for ${KEY}` } }, 429) },
      { name: "500", reply: () => new Response(`upstream ${KEY}`, { status: 500 }) },
      { name: "503", reply: () => new Response("", { status: 503 }) },
      { name: "JSON 이 아님", reply: () => new Response(`<html>${KEY}</html>`, { status: 200 }) },
      { name: "연결 끊김(오류에 열쇠가 있어도)", reply: () => { throw new Error(`fetch failed for key ${KEY}`); } },
      { name: "타임아웃", reply: () => new Promise<Response>(() => {}), timeoutMs: 20 },
    ];
    try {
      console.log = capture; console.warn = capture; console.error = capture; console.info = capture;
      for (const item of cases) {
        const hanging = item.timeoutMs !== undefined;
        const impl = (hanging
          ? ((_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => { init?.signal?.addEventListener("abort", () => reject(init.signal!.reason ?? new Error("aborted"))); }))
          : (async () => item.reply())) as typeof fetch;
        /* AbortSignal.timeout 의 시계는 프로세스를 붙잡지 않는다 — 시험이 조용히 끝나 버리지 않게 기다리는 동안 시계를 하나 둔다 */
        const keepAlive = setTimeout(() => {}, 10_000);
        const result = await geminiImageEngine({ key: KEY, fetch: impl, timeoutMs: item.timeoutMs }).generate({ ...REQUEST, ...item.request }).finally(() => clearTimeout(keepAlive));
        assert.equal(result.ok, false, `${item.name}: 실패로 돌려준다`);
        assert.ok(!result.ok && result.message.trim().length > 0, `${item.name}: 한 줄 메시지`);
        assert.ok(!JSON.stringify(result).includes(KEY), `${item.name}: 결과에 열쇠가 없다`);
      }
    } finally { Object.assign(console, original); }
    assert.ok(!logged.join("\n").includes(KEY), "기록에 열쇠가 없다");
    assert.ok(logged.every((line) => line.startsWith("gemini-image failed:")), "엔진이 남기는 기록은 실패 이유 한 줄뿐(①-기록)");
  });

  await rule("② 받은 바이트는 머리로 다시 본다 — png · webp 도 받고, 형식은 실제 바이트를 따른다. 부르는 쪽 상한이 기본보다 크면 그만큼 받는다", async () => {
    const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const asPng = await geminiImageEngine({ key: KEY, fetch: fakeFetch(() => json(imageBody(b64(PNG)))).fetch }).generate(REQUEST);
    assert.equal(asPng.ok && asPng.mime, "image/png", "jpeg 를 부탁했어도 받은 것이 png 면 png 로");
    const big = new Uint8Array(ARTIFACT_LIMITS.image + 1); big.set(JPEG);
    const roomy = await geminiImageEngine({ key: KEY, fetch: fakeFetch(() => json(imageBody(b64(big)))).fetch }).generate({ ...REQUEST, maxBytes: ARTIFACT_LIMITS.image * 2 });
    assert.equal(roomy.ok && roomy.bytes.length, big.length);
    // 문서의 짧은 길(output_image.data)만 온 답도 읽는다
    const short = await geminiImageEngine({ key: KEY, fetch: fakeFetch(() => json({ output_image: { data: b64(JPEG), mime_type: "image/jpeg" } })).fetch }).generate(REQUEST);
    assert.equal(short.ok && short.mime, "image/jpeg");
  });

  await rule("② 기존 엔진은 그대로 — imageEngineFrom 은 새 열쇠 · 새 스위치를 보지 않는다", async () => {
    const env = { HOMEPAGE_AI_PHOTOS_ENABLED: "1", GEMINI_API_KEY: KEY, HOMEPAGE_IMAGE_ENGINE: "fake" };
    assert.equal(imageEngineFrom(env, false), null, "보관함 그림 엔진은 새 설정으로 켜지지 않는다");
    assert.equal(imageEngineFrom({ ...env, ARTIFACT_IMAGE_ENGINE: "fake" }, false), fakeImageEngine);
    assert.equal(imageEngineFrom(env, true), fakeImageEngine);
    const old = await fakeImageEngine.generate({ prompt: "p", title: "t", shape: "square" });
    assert.equal(old.ok && old.mime, "image/svg+xml", "기존 가짜 엔진은 그대로 SVG");
  });

  /* ───────── ③ 엔진 고르기 ───────── */
  await rule("③ 쓸 엔진 다섯 갈래 — 합성 미리보기 · fake · 켜짐+열쇠 · 켜짐+열쇠 없음 · 꺼짐", async () => {
    assert.equal(homepageAiPhotosEnabled({}), false, "기본 꺼짐");
    assert.equal(homepageAiPhotosEnabled({ HOMEPAGE_AI_PHOTOS_ENABLED: "true" }), false, "\"1\" 만 켜짐");
    assert.equal(homepageAiPhotosEnabled({ HOMEPAGE_AI_PHOTOS_ENABLED: "1" }), true);
    const on = { HOMEPAGE_AI_PHOTOS_ENABLED: "1", GEMINI_API_KEY: KEY };
    // 1) 합성 미리보기 — 열쇠가 있어도 가짜
    assert.equal(homepageImageEngine(on, true), fakePngImageEngine);
    // 2) fake — 스위치 · 열쇠와 상관없이 가짜
    assert.equal(homepageImageEngine({ ...on, HOMEPAGE_IMAGE_ENGINE: "fake" }, false), fakePngImageEngine);
    assert.equal(homepageImageEngine({ HOMEPAGE_IMAGE_ENGINE: "fake" }, false), fakePngImageEngine);
    // 3) 켜짐 + 열쇠 — gemini(기본 모델 · 모델 바꾸기 · 넘긴 fetch 를 쓴다)
    const { fetch: f, calls } = fakeFetch(() => json(imageBody(b64(JPEG))));
    const real = homepageImageEngine(on, false, f);
    assert.equal(real?.name, "gemini");
    assert.ok((await real!.generate(REQUEST)).ok);
    assert.equal(JSON.parse(String(calls[0].init.body)).model, HOMEPAGE_IMAGE_DEFAULT_MODEL);
    assert.equal(HOMEPAGE_IMAGE_DEFAULT_MODEL, "gemini-nano-banana-3");
    assert.equal(new Headers(calls[0].init.headers).get("x-goog-api-key"), KEY);
    await homepageImageEngine({ ...on, HOMEPAGE_IMAGE_MODEL: " custom-model " }, false, f)!.generate(REQUEST);
    assert.equal(JSON.parse(String(calls[1].init.body)).model, "custom-model");
    // 4) 켜짐 + 열쇠 없음
    assert.equal(homepageImageEngine({ HOMEPAGE_AI_PHOTOS_ENABLED: "1" }, false), null);
    assert.equal(homepageImageEngine({ HOMEPAGE_AI_PHOTOS_ENABLED: "1", GEMINI_API_KEY: "  " }, false), null);
    // 5) 꺼짐 — 열쇠가 있어도 없다
    assert.equal(homepageImageEngine({ GEMINI_API_KEY: KEY }, false), null);
    assert.equal(homepageImageEngine({ HOMEPAGE_AI_PHOTOS_ENABLED: "0", GEMINI_API_KEY: KEY }, false), null);
  });

  await rule("③ 가짜 엔진 — 진짜 PNG(머리 · 조각 CRC) · 같은 글이면 같은 그림 · 다른 글이면 다른 색 · 무작위 없음", async () => {
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (bytes: Uint8Array) => { let c = 0xffffffff; for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const a = await fakePngImageEngine.generate({ prompt: "soup", title: "", shape: "square" });
    const again = await fakePngImageEngine.generate({ prompt: "soup", title: "", shape: "square" });
    const other = await fakePngImageEngine.generate({ prompt: "bread", title: "", shape: "square" });
    const wide = await fakePngImageEngine.generate({ prompt: "soup", title: "", shape: "landscape" });
    assert.ok(a.ok && again.ok && other.ok && wide.ok);
    if (!a.ok || !again.ok || !other.ok || !wide.ok) return;
    assert.equal(a.mime, "image/png");
    assert.deepEqual([...a.bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.deepEqual([...a.bytes], [...again.bytes], "같은 글 → 같은 바이트");
    assert.notDeepEqual([...a.bytes], [...other.bytes], "다른 글 → 다른 색");
    assert.ok(a.bytes.length < 4096, "작다");
    // 조각을 따라가며 CRC 를 본다 — IHDR · IDAT · IEND 가 순서대로
    const view = new DataView(a.bytes.buffer, a.bytes.byteOffset, a.bytes.byteLength);
    const names: string[] = [];
    let at = 8, idat: Uint8Array | null = null, width = 0, height = 0;
    while (at < a.bytes.length) {
      const length: number = view.getUint32(at);
      const typed: Uint8Array = a.bytes.subarray(at + 4, at + 8 + length);
      const name = String.fromCharCode(...typed.subarray(0, 4));
      names.push(name);
      assert.equal(view.getUint32(at + 8 + length), crc(typed), `${name} CRC`);
      if (name === "IHDR") { width = view.getUint32(at + 8); height = view.getUint32(at + 12); }
      if (name === "IDAT") idat = typed.subarray(4);
      at += 12 + length;
    }
    assert.deepEqual(names, ["IHDR", "IDAT", "IEND"]);
    assert.ok(width > 0 && width === height, "정사각");
    const { inflateSync } = await import("node:zlib");
    assert.equal(inflateSync(idat!).length, height * (1 + width * 3), "IDAT 가 풀린다(줄마다 거르개 1 + RGB)");
    const wideView = new DataView(wide.bytes.buffer, wide.bytes.byteOffset, wide.bytes.byteLength);
    assert.ok(wideView.getUint32(16) > wideView.getUint32(20), "가로 모양은 가로가 길다");
  });

  /* ───────── ④ 꺼짐이면 그대로 ───────── */
  await rule("④ 스위치 꺼짐 — 채우기 프롬프트가 한 글자도 다르지 않다(main 의 지문과 같다 · photos 낱말 없음)", () => {
    const off = homepageFillPrompt(plan);
    assert.equal(sha(off.system), OFF_PROMPT_SYSTEM_SHA, "system 이 main 과 다르다");
    assert.equal(sha(off.user), OFF_PROMPT_USER_SHA, "user 가 main 과 다르다");
    assert.deepEqual(homepageFillPrompt(plan, { photos: false }), off);
    assert.deepEqual(homepageFillPrompt(plan, {}), off);
    assert.ok(!/photos/i.test(off.system) && !/photos/i.test(off.user), "꺼짐 프롬프트에 photos 가 없다");
    assert.ok(!off.system.includes("사진을 만드는 AI"));
    const on = homepageFillPrompt(plan, { photos: true });
    assert.equal(on.user, off.user, "사업 정보 · 발췌는 같다");
    assert.notEqual(on.system, off.system);
    for (const line of off.system.split("\n").slice(0, -1)) assert.ok(on.system.includes(line), `켜져도 기존 규칙은 그대로: ${line.slice(0, 30)}`);
    for (const must of ["photos", "손님에게 보이지 않", "가게 건물", "menu.items 와 같은 순서", "손만", "글자 없는 단순한 도형", "색 이름 하나", "photos 는 모두 빈 값으로 둡니다"]) assert.ok(on.system.includes(must), `켜짐 규칙: ${must}`);
    const example = JSON.parse(on.system.split("\n").at(-1)!) as Record<string, unknown>;
    assert.deepEqual(Object.keys(example.photos as object).sort(), ["cards", "hero", "logo", "menu", "mood", "shopKind"]); // shopKind: 필수1-미용 — 글 채우기 AI 가 꼭 골라 쓰는 가게 종류 칸
    assert.ok(!("photos" in (JSON.parse(off.system.split("\n").at(-1)!) as object)));
    assert.equal(on.system.split("\n").at(-2), "JSON 객체 하나만 출력합니다:", "JSON 안내 줄은 그대로 마지막 앞");
  });

  await rule("④ 스키마 — 옛 답(photos 없음)도 통과 · 꺼짐이면 저장되는 글에 photos 칸이 생기지 않는다 · 켜지면 칸 크기로 다듬는다", () => {
    assert.ok(homepageCopySchema.safeParse(RAW_COPY).success, "옛 답 통과");
    const partial = homepageCopySchema.parse({ ...RAW_COPY, photos: { hero: "빵" } });
    assert.deepEqual(partial.photos, { hero: "빵", menu: [], cards: [], mood: "", logo: { symbol: "", color: "" } }, "빈 칸은 기본값");
    assert.deepEqual(homepageCopySchema.parse({ ...RAW_COPY, photos: {} }).photos, { hero: "", menu: [], cards: [], mood: "", logo: { symbol: "", color: "" } });
    const off = normalizeHomepageCopy({ ...RAW_COPY, photos: PHOTOS });
    assert.ok(off && !("photos" in off), "꺼짐 — 모델이 보내도 읽지 않는다");
    assert.deepEqual(normalizeHomepageCopy(RAW_COPY), off, "옛 답과 같은 결과");
    const on = normalizeHomepageCopy({ ...RAW_COPY, photos: { ...PHOTOS, hero: "가".repeat(300), menu: [...PHOTOS.menu, "넷째", "다섯째"], cards: [1, null, "셋째 카드"], logo: "글자" } }, { photos: true });
    assert.ok(on?.photos);
    assert.ok(on!.photos!.hero.length <= 120);
    assert.equal(on!.photos!.menu.length, 3);
    assert.deepEqual(on!.photos!.cards, ["", "", "셋째 카드"], "자리(순서)는 지킨다");
    assert.deepEqual(on!.photos!.logo, { symbol: "", color: "" });
    assert.ok(normalizeHomepageCopy(RAW_COPY, { photos: true })?.photos, "켜졌는데 모델이 안 보내면 빈 지시문");
    assert.equal(normalizeHomepageCopy(RAW_COPY, { photos: true })!.photos!.hero, "");
  });

  /* ───────── ⑤ 지시문 다듬기 ───────── */
  await rule("⑤ cleanPhotoPlan — 상호 제거 · 금지어 줄은 빈 값 · menu 길이는 menu.items 에", () => {
    const copy = normalizeHomepageCopy({ ...RAW_COPY, photos: {
      hero: `${SHOP} 진열대 위 소금빵`,
      menu: ["접시 위 소금빵", "가게 간판 아래 식빵", "남는 셋째"],
      cards: ["웃는 사람 얼굴", "빵을 든 손만", "시술 before after 비교", "연예인 포스터"],
      mood: `${SHOP}의 따뜻한 아침`,
      logo: { symbol: "빵 모양 로고 도형", color: "갈색" },
    } }, { photos: true })!;
    const clean = cleanPhotoPlan(copy, SHOP).photos!;
    assert.ok(!JSON.stringify(clean).includes(SHOP), "상호가 남지 않는다");
    assert.equal(clean.hero, "진열대 위 소금빵");
    assert.deepEqual(clean.menu, ["접시 위 소금빵", ""], "간판 줄은 비우고, 메뉴 둘에 맞춘다");
    assert.deepEqual(clean.cards, ["", "빵을 든 손만", "", ""]);
    assert.ok(clean.mood.includes("따뜻한 아침"));
    assert.equal(clean.logo.symbol, "빵 모양 로고 도형", "로고 도형 설명의 '로고' 낱말은 막지 않는다");
    for (const word of ["얼굴", "인물", "초상", "연예인", "간판", "로고", "상표", "전후", "before", "After", "시술", "수술"]) {
      const one = cleanPhotoPlan({ ...copy, photos: { ...copy.photos!, hero: `접시와 ${word} 장면` } }, SHOP).photos!;
      assert.equal(one.hero, "", `금지어 '${word}'`);
    }
    assert.equal(cleanPhotoPlan({ ...copy, photos: { ...copy.photos!, logo: { symbol: "가게 간판 모양", color: "빨강" } } }, SHOP).photos!.logo.symbol, "", "로고 도형에도 나머지 금지어는 건다");
    // 메뉴가 없으면 menu 지시문도 없다 · 모자라면 빈 칸으로 채운다
    assert.deepEqual(cleanPhotoPlan({ ...copy, menu: { ...copy.menu, items: [] } }, SHOP).photos!.menu, []);
    assert.deepEqual(cleanPhotoPlan({ ...copy, photos: { ...copy.photos!, menu: ["하나"] } }, SHOP).photos!.menu, ["하나", ""]);
    // photos 가 없는 글(꺼짐 · 옛 글)은 손대지 않는다
    const plain = normalizeHomepageCopy(RAW_COPY)!;
    assert.equal(cleanPhotoPlan(plain, SHOP), plain);
    // 상호가 비었거나 한 글자면 지우지 않는다(글이 통째로 사라지지 않게)
    assert.equal(cleanPhotoPlan({ ...copy, photos: { ...copy.photos!, hero: "빵 바구니" } }, "빵").photos!.hero, "빵 바구니");
  });

  /* ───────── ⑥ 만들 일 목록 ───────── */
  const kinds = (jobs: PhotoJob[]) => jobs.map((job) => job.kind);
  await rule("⑥ planPhotoJobs — 디자인 여섯 가지(자리 id 는 PHOTO_SLOTS) · 병원 디자인 0장", () => {
    for (const page of ["0-2226", "1-2226"]) {
      const jobs = planPhotoJobs(draftFor(page), plan, PHOTOS);
      assert.deepEqual(kinds(jobs), ["hero", "menu", "menu", "menu", "logo"], page);
      assert.deepEqual(jobs.map((job) => job.id), [PHOTO_SLOTS[page].hero, ...PHOTO_SLOTS[page].cards.slice(0, 3), AI_PHOTO_LOGO_ID], page);
      assert.deepEqual(jobs.slice(1, 4).map((job) => job.scene), PHOTOS.menu, `${page}: 메뉴 지시문`);
      const noMenu = planPhotoJobs(draftFor(page), plan, { ...PHOTOS, menu: [] });
      assert.deepEqual(noMenu.slice(1, 4).map((job) => job.scene), PHOTOS.cards.slice(0, 3), `${page}: 메뉴가 없으면 카드 지시문`);
      assert.deepEqual(kinds(noMenu), ["hero", "card", "card", "card", "logo"]);
    }
    const consult = planPhotoJobs(draftFor("0-290"), plan, PHOTOS);
    assert.deepEqual(kinds(consult), ["hero", "card", "card", "card", "card", "logo"]);
    assert.deepEqual(consult.map((job) => job.id), [PHOTO_SLOTS["0-290"].hero, ...PHOTO_SLOTS["0-290"].cards, AI_PHOTO_LOGO_ID]);
    const flow = planPhotoJobs(draftFor("0-1102"), plan, PHOTOS);
    /* 흐름형은 카드가 여섯까지 그려지고 지시문은 넷 — 넷째 카드 사진까지 만든다(자리: aiCardSlots · 규칙 시험 scripts/rule-ai-photos-no-stock-mix.test.ts ①) */
    assert.deepEqual(kinds(flow), ["hero", "card", "card", "card", "card", "logo"]);
    assert.deepEqual(flow.map((job) => job.id), [PHOTO_SLOTS["0-1102"].hero, ...PHOTO_SLOTS["0-1102"].cards, "0:1347/0/0", AI_PHOTO_LOGO_ID]);
    assert.deepEqual(flow.slice(1, 5).map((job) => job.scene), PHOTOS.cards, "흐름형: 카드 지시문 넷이 차례대로");
    const gallery = planPhotoJobs(draftFor("0-421"), plan, PHOTOS);
    assert.deepEqual(gallery.map((job) => job.id), [PHOTO_SLOTS["0-421"].hero, AI_PHOTO_LOGO_ID], "갤러리형 — 작업 사례는 사장님 사진");
    assert.deepEqual(planPhotoJobs(draftFor("0-2385"), plan, PHOTOS), [], "병원 디자인 0장");
    assert.equal(consult.at(-1)!.color, PHOTOS.logo.color);
    assert.equal(consult.at(-1)!.scene, PHOTOS.logo.symbol);
  });

  await rule("⑥ planPhotoJobs — 의료 업종은 어느 디자인이든 0장 · 빈 지시문 자리는 뺀다 · 지시문이 없으면 0장", () => {
    const clinicPlan = { title: "튼튼정형외과의원", answers: {}, sections: {} };
    for (const page of ["0-2226", "1-2226", "0-290", "0-1102", "0-421", "0-2385"]) assert.deepEqual(planPhotoJobs(draftFor(page, "튼튼정형외과의원"), clinicPlan, PHOTOS), [], `의료 ${page}`);
    assert.deepEqual(planPhotoJobs(draftFor("0-290", "새봄약국"), { answers: {} }, PHOTOS), [], "약국");
    const sparse = planPhotoJobs(draftFor("0-2226"), plan, { ...PHOTOS, hero: " ", menu: ["첫째", "", "셋째"], logo: { symbol: "", color: "파랑" } });
    assert.deepEqual(sparse.map((job) => job.id), [PHOTO_SLOTS["0-2226"].cards[0], PHOTO_SLOTS["0-2226"].cards[2]], "빈 자리는 빼고, 남은 자리는 제 순서 자리에");
    assert.deepEqual(planPhotoJobs(draftFor("0-2226"), plan, undefined), []);
    assert.deepEqual(planPhotoJobs(draftFor("0-2226"), plan, { hero: "", menu: [], cards: [], mood: "", logo: { symbol: "", color: "" } }), []);
    assert.deepEqual(planPhotoJobs({ ...draftFor("0-2226"), pageData: null }, plan, PHOTOS), [], "옮긴 디자인이 아니면 0장");
  });

  /* ───────── 검토 반례(2026-12-17): 의료 0장 보장 · 구글에 가는 지시문 거르기 ───────── */
  const coachPlan = (business: Partial<{ name: string; description: string; industry: string; role: string }>, fields: Array<{ key: string; value: string }> = [], title = "") => ({
    title,
    answers: { __business_coach: { state: { version: "t", revision: 1, stage: "startup", depth: "quick", messages: [], ready: true, suggestions: [],
      fields: fields.map((field) => ({ ...field, basis: "user", quote: "", messageId: "" })),
      business: { name: "", description: "", role: "", industry: "", region: "", stage: "사업 기획", ...business } } } } as Record<string, Record<string, unknown>>,
  });
  const MEDICAL_WORDS = ["산부인과", "성형외과", "한방 클리닉", "비뇨기과", "정신건강의학과 상담", "동물병원", "이비인후과", "한의원", "통증의학과", "재활의학과", "요양원", "건강검진 센터", "피부과", "소아청소년과", "약국", "튼튼내과", "밝은안과", "미소치과", "신경외과", "가정의학과", "리프팅 시술", "수의사 진료", "마취통증 클리닉", "도수치료", "메디컬 스킨케어"];
  const PLAIN_WORDS = ["피부관리", "네일", "미용실", "필라테스", "치킨과 맥주", "김치과 반찬", "매장 안과 밖 청소", "실내과 야외 좌석", "편안과 휴식을 주는 찻집", "재활용 수거", "한방에 해결하는 청소", "런치과 디너 코스", "위치과 영업시간", "설치과 수리", "정형화되지 않은 꽃다발", "다수의 단골", "강한 의지", "국회의원 회관 앞 도시락"];
  await rule("필수1 isMedicalBusinessText — 진료과 · 한방 · 클리닉 · 동물병원은 의료, '과'가 조사인 말 · 미용 · 운동은 의료가 아니다", () => {
    for (const word of MEDICAL_WORDS) assert.equal(isMedicalBusinessText(word), true, `의료: ${word}`);
    for (const word of PLAIN_WORDS) assert.equal(isMedicalBusinessText(word), false, `비의료: ${word}`);
    assert.equal(isMedicalBusinessText(""), false);
  });
  await rule("필수1 planPhotoJobs — 의료가 상호 · 업종 · 사업 설명 · 대표 상품 어디에 있든 0장(동물병원 포함)", () => {
    const filler = "동네에서 오래 일했습니다. ".repeat(20); // 설명 200자 뒤에 있어도 걸린다
    for (const word of ["산부인과", "성형외과", "한방 클리닉", "비뇨기과", "정신건강의학과 상담", "동물병원"]) {
      for (const page of ["0-2226", "0-290", "0-1102", "0-421"]) {
        assert.deepEqual(planPhotoJobs(draftFor(page, `새봄 ${word}`), { answers: {} }, PHOTOS), [], `상호 ${word} ${page}`);
      }
      assert.deepEqual(planPhotoJobs(draftFor("0-290", "새봄"), coachPlan({ industry: word }), PHOTOS), [], `업종 ${word}`);
      assert.deepEqual(planPhotoJobs(draftFor("0-290", "새봄"), coachPlan({ name: `새봄 ${word}` }), PHOTOS), [], `계획서 상호 ${word}`);
      assert.deepEqual(planPhotoJobs(draftFor("0-290", "새봄"), { answers: {}, title: `새봄 ${word}` }, PHOTOS), [], `계획서 제목 ${word}`);
      assert.deepEqual(planPhotoJobs(draftFor("0-290", "새봄"), coachPlan({ description: `${filler}${word} 을 엽니다.` }), PHOTOS), [], `사업 설명 ${word}`);
      assert.deepEqual(planPhotoJobs(draftFor("0-290", "새봄"), coachPlan({}, [{ key: "offer", value: `${word} 예약` }]), PHOTOS), [], `대표 상품(계획서) ${word}`);
      const base = draftFor("0-290", "새봄");
      const withOffer: LandingDraft = { ...base, pageData: { ...base.pageData!, businessContent: { ...base.pageData!.businessContent!, offer: `${word} 예약` } } };
      assert.deepEqual(planPhotoJobs(withOffer, { answers: {} }, PHOTOS), [], `대표 상품(홈페이지) ${word}`);
    }
  });
  await rule("필수1 planPhotoJobs — 비의료(피부관리 · 네일 · 미용실 · 필라테스 · '치킨과 맥주')는 막히지 않는다", () => {
    for (const word of ["피부관리", "네일", "미용실", "필라테스", "치킨과 맥주", "김치과 반찬", "매장 안과 밖 청소"]) {
      assert.ok(planPhotoJobs(draftFor("0-290", `새봄 ${word}`), { answers: {} }, PHOTOS).length > 0, `상호 ${word}`);
      assert.ok(planPhotoJobs(draftFor("0-290", "새봄"), coachPlan({ industry: word, description: `${word} 가게를 엽니다.` }, [{ key: "offer", value: word }]), PHOTOS).length > 0, `업종 · 설명 · 상품 ${word}`);
    }
  });
  /*
   * 필수1-미용 — '시술'은 미용 가게(네일 · 속눈썹 · 왁싱 · 헤어)도 쓰는 말이다. 낱말 규칙으로는 가를 수 없어(독립 대조 세 번이 규칙 세 가지를 뚫음)
   * 읽는 일은 글 채우기 AI 가 한다: photos.beautyOnly 가 true 일 때만 풀리고, 그래도 아는 의료 시술 말이 어느 칸에든 있으면 막는다(코드 바닥).
   * 판정이 없는 옛 글 · false 는 예전 그대로 0장. 한 줄 판정(isMedicalBusinessText)도 예전 그대로다.
   * (2026-12-24 운영: 망원동 1인 네일숍이 '젤네일 기본 시술' 한마디로 AI 사진 0장. 대조가 찾은 새는 사례를 모두 아래에 고정)
   */
  const sisulJobs = (beautyOnly: boolean | undefined, name: string, ...texts: string[]) => planPhotoJobs(draftFor("0-290", name), coachPlan({ description: texts[0] ?? "" }, texts.slice(1).map((value, index) => ({ key: index % 2 ? "business" : "offer", value }))), beautyOnly === undefined ? PHOTOS : { ...PHOTOS, beautyOnly });
  const BEAUTY_SHOPS: Array<[string, ...string[]]> = [
    ["망원동 1인 네일숍", "퇴근길에 들러 손끝을 정리하는 동네 네일숍", "젤네일 기본 시술 75,000원", "대표가 혼자 시술해요. 하루 최대 5명까지만 예약을 받아 한 분 한 분 차분하게 해 드려요"],
    ["망원동 1인 네일숍", "군더더기 없이 깔끔한 젤네일 기본 시술 하나에 집중해요", "지금은 젤네일 기본 시술을 하고 있어요", "매장에서 젤네일 기본 시술을 받아요"],
    ["새봄 속눈썹", "", "속눈썹 연장 시술", "예약제 시술"],
    ["새봄 왁싱", "브라질리언 왁싱 시술", "당일 시술"],
    ["동네 미용실", "헤어 펌 시술", "염색 시술 · 커트"],
    ["새봄 네일", "젤네일시술 전문", "[젤네일] 시술"],
  ];
  const MEDICAL_SHOPS: Array<[string, ...string[]]> = [
    /* 미용 낱말이 없는 '시술' · 피부관리실 */
    ["새봄", "", "시술 예약"], ["새봄", "", "기본 시술"], ["새봄에스테틱", "피부관리실. 왁싱과 리쥬란, 쥬베룩", "당일 시술"], ["뷰티샵", "왁싱, 하이푸, 피코토닝", "예약제 시술"],
    ["모발이식 센터", "헤어라인 디자인", "시술 상담"], ["헤어스트로크 눈썹", "", "당일 시술"], ["헤어라인 도트", "헤어 시술"],
    /* 미용 가게여도 의료 시술 말이 어느 칸에든 있으면 */
    ["새봄 네일", "문제성 발톱 · 티눈 관리", "예약제 시술"], ["새봄 속눈썹", "속눈썹 연장 시술", "눈썹 콤보 · 퍼머넌트 메이크업"], ["새봄 속눈썹", "속눈썹 펌 시술 · PMU 눈썹"], ["새봄 속눈썹", "속눈썹 연장 시술 · 콤보눈썹 · 자연눈썹 결눈썹"], ["새봄 속눈썹", "속눈썹 연장 시술, 입술 립블러쉬"],
    ["새봄 속눈썹", "속눈썹 반영구 시술"], ["새봄 속눈썹", "반 영구 속눈썹 시술"], ["새봄 속눈썹", "속눈썹 이식 시술"], ["새봄 속눈썹", "눈썹 엠보 시술 · 속눈썹 연장"], ["새봄 속눈썹", "세미퍼머넌트 눈썹 시술"], ["새봄 속눈썹", "아이라인 시술"], ["새봄 속눈썹", "입술 틴팅 시술"], ["새봄 속눈썹", "쌍꺼풀 매몰 시술"], ["새봄 속눈썹", "속눈썹 영양제 라티쎄 속눈썹 연장 시술"],
    ["새봄 네일", "내성발톱 시술"], ["새봄 네일", "발톱 무좀 시술"], ["새봄 네일", "네일 조갑백선 케어 시술"], ["새봄 네일", "네일 · 파고드는 발톱 맞춤 시술"], ["새봄 네일", "치아미백 당일 시술"], ["새봄 네일", "귀 뚫기 피어싱 당일 시술"], ["새봄 네일", "침 뜸 부항 기본 시술"], ["새봄 네일", "네일 레이저 시술"],
    ["동네 미용실", "미용실 보톡스 시술"], ["동네 미용실", "헤어 필러 시술"], ["동네 미용실", "헤어라인 문신 시술"], ["동네 미용실", "헤어라인 SMP 시술"], ["동네 미용실", "탈모 시술 헤어라인 전문"], ["동네 미용실", "PRP 시술 헤어"], ["동네 미용실", "헤어라인 모발이식 시술"],
    ["새봄 왁싱", "울쎄라 써마지 시술"], ["새봄 왁싱", "왁싱 · 울세라 당일 시술"], ["새봄 왁싱", "왁싱 · 서마지 당일 시술"], ["새봄 왁싱", "인모드 슈링크 시술"], ["새봄 왁싱", "스킨부스터 시술과 왁싱"], ["새봄 왁싱", "물광 시술 · 왁싱"], ["새봄 왁싱", "IPL 제모 시술"], ["새봄 왁싱", "왁싱과 영구제모 당일 시술"], ["새봄 왁싱", "점 제거 시술"], ["새봄 왁싱", "지방분해 시술"],
    ["새봄 왁싱", "왁싱 · 하이푸 당일 시술"], ["새봄 왁싱", "왁싱 HIFU 당일 시술"], ["새봄 왁싱", "왁싱 · 리쥬란 · 당일 시술"], ["새봄 왁싱", "왁싱 · 쥬베룩 · 맞춤 시술"], ["새봄 왁싱", "왁싱 · 엑소좀 당일 시술"], ["새봄 왁싱", "왁싱 · 피코토닝 당일 시술"], ["새봄 왁싱", "왁싱 · 포텐자 · 당일 시술"], ["새봄 왁싱", "왁싱 · 실리프트 당일 시술"], ["새봄 왁싱", "왁싱 · 톡신 당일 시술"], ["새봄 왁싱", "왁싱 · 안면거상 예약 시술"], ["새봄 왁싱", "왁싱 · 쿨스컬프팅 맞춤 시술"],
    ["새봄 왁싱", "왁싱 · 의사가 직접 시술"], ["새봄 왁싱", "피부 전문의가 직접 시술 · 왁싱"], ["새봄 왁싱", "왁싱 · 사마귀 쥐젖 제거 당일 시술"], ["새봄 왁싱", "왁싱 · 비립종 제거 당일 시술"], ["새봄 왁싱", "색소 · 왁싱 · 기미 잡티 제거 당일 시술"], ["새봄 왁싱", "왁싱 · 삭센다 위고비 맞춤 시술"], ["새봄 왁싱", "왁싱 · 링거 예약 시술"], ["새봄 왁싱", "왁싱 · 추나 예약 시술"], ["새봄 왁싱", "왁싱 · 카이로프랙틱 예약 시술"], ["새봄 왁싱", "botox 왁싱 기본 시술"], ["새봄 왁싱", "filler laser lifting 왁싱 당일 시술"],
    /* 세 번째 대조가 찾은 것 — 피부관리실 · '시술' 뒤나 다른 문장에 놓인 기기 이름 · 질환 */
    ["새봄스킨", "1인 피부관리실. 올리지오 · 볼뉴머", "당일 시술"], ["새봄스킨", "피부관리실에서 온다와 튠페이스", "예약제 시술"], ["새봄 왁싱", "시술: 올리지오, 볼뉴머"], ["새봄 왁싱", "당일 시술 가능 - 올리지오 · 텐써마"], ["새봄 왁싱", "볼뉴머. 당일 시술"], ["새봄 네일", "당뇨발 환자 네일 케어 시술"], ["새봄 네일", "발톱 감염 염증 페디큐어 시술"], ["새봄 왁싱", "필링 · 박피 · 왁싱 시술"], ["새봄 왁싱", "셀룰라이트 · 고주파 · 왁싱 시술"], ["새봄 왁싱", "아토피 완화 왁싱 시술"], ["동네 미용실", "비절개 헤어 시술"], ["동네 미용실", "두피 재생 줄기세포 · 헤어 케어 시술"], ["새봄 헤어 살롱", "두피 앰플 약침 펌 시술"],
    /* 표에 없는 이름 — 코드 바닥은 모른다. 글 채우기 AI 의 판정이 막는다(AI_ONLY) */
    ["새봄 왁싱", "올리지오 시술 왁싱"], ["새봄 왁싱", "왁싱 · 올리지오 · 예약 시술"], ["새봄 왁싱", "왁싱 [볼뉴머] 시술"], ["새봄 왁싱", "왁싱 텐써마+시술"], ["새봄 네일", "네일숍 티타늄 시술"], ["새봄 속눈썹", "속눈썹 연장 · 신상 기기 당일 맞춤 시술"],
    /* 다른 의료 말은 그대로 */
    ["새봄 네일", "네일숍 옆 피부과 시술"], ["새봄 네일", "네일 클리닉 시술"], ["동네 미용실", "헤어 성형 시술"],
  ];
  await rule("필수1-미용 isMedicalBusinessText — 한 줄 판정은 그대로: '시술'이면 의료(미용 낱말이 곁에 있어도)", () => {
    for (const word of ["젤네일 기본 시술", "속눈썹 연장 시술", "시술 예약", "리프팅 시술"]) assert.equal(isMedicalBusinessText(word), true, word);
  });
  /* 코드 바닥에 걸리지 않는 것 — 아는 의료 말이 없어 글 채우기 AI 의 판정(false)만이 막는다. 판정을 잰 기록(2026-12-24 · 가게 8곳 · 같은 지시문을 따로따로 답하게 함: 순수 미용 3곳만 true, 새 기기 이름 · 숨은 반영구 · 문제성 발톱 · 두피 바늘 5곳은 false)은 PR 987 본문 */
  const AI_ONLY = new Set(["새봄 / 시술 예약", "새봄 / 기본 시술", "새봄 네일 / 네일숍 티타늄 시술", "새봄 속눈썹 / 속눈썹 연장 · 신상 기기 당일 맞춤 시술", "헤어라인 도트 / 헤어 시술"]);
  await rule("필수1-미용 planPhotoJobs — AI 판정(beautyOnly)이 true 인 미용 가게만 사진 일이 나온다 · 판정이 없거나 false 면 예전 그대로 0장", () => {
    for (const [name, ...texts] of BEAUTY_SHOPS) {
      assert.ok(sisulJobs(true, name, ...texts).length > 0, `true: ${name} / ${texts.join(" / ")}`);
      assert.deepEqual(sisulJobs(false, name, ...texts), [], `false: ${name}`);
      assert.deepEqual(sisulJobs(undefined, name, ...texts), [], `판정 없음(옛 글): ${name}`);
    }
    const nail = coachPlan({ name: "새봄", industry: "네일" }, [{ key: "offer", value: "젤네일 기본 시술" }]);
    for (const page of ["0-2226", "0-290", "0-1102", "0-421"]) assert.ok(planPhotoJobs(draftFor(page, "새봄"), nail, { ...PHOTOS, beautyOnly: true }).length > 0, `네일 ${page}`);
    assert.notEqual(planPhotoMood(draftFor("0-290", "새봄"), nail, { ...PHOTOS, beautyOnly: true }), "", "분위기 줄도 풀린다");
    assert.equal(planPhotoMood(draftFor("0-290", "새봄"), nail, PHOTOS), "", "판정 없으면 분위기 줄도 막힌다");
  });
  await rule("필수1-미용 planPhotoJobs — 판정이 없으면 대조가 찾은 사례 전부 0장 · AI 가 true 라 해도 아는 의료 말이 어느 칸에든 있으면 0장(코드 바닥)", () => {
    for (const [name, ...texts] of MEDICAL_SHOPS) {
      const label = `${name} / ${texts.filter(Boolean).join(" / ")}`;
      assert.deepEqual(sisulJobs(undefined, name, ...texts), [], `판정 없음: ${label}`);
      assert.deepEqual(sisulJobs(false, name, ...texts), [], `false: ${label}`);
      if (!AI_ONLY.has(label)) assert.deepEqual(sisulJobs(true, name, ...texts), [], `true 여도 바닥: ${label}`);
    }
    for (const label of AI_ONLY) assert.ok(MEDICAL_SHOPS.some(([name, ...texts]) => `${name} / ${texts.filter(Boolean).join(" / ")}` === label), `AI_ONLY 가 표에 있다: ${label}`);
    /* '시술'이 아닌 의료 말은 판정과 상관없이 막는다 */
    for (const word of ["산부인과", "피부과", "한방 클리닉", "동물병원"]) assert.deepEqual(planPhotoJobs(draftFor("0-290", `새봄 ${word}`), { answers: {} }, { ...PHOTOS, beautyOnly: true }), [], `true 여도 ${word}`);
  });
  await rule("필수1-미용 판정 읽기 — 가게 종류(shopKind)가 미용 넷 가운데 하나일 때만 미용 가게로 읽는다 · 다른 값 · 빈 값 · 없음은 아니다 · 다듬어도 남는다", () => {
    const base = RAW_COPY;
    const read = (photos: Record<string, unknown>) => normalizeHomepageCopy({ ...base, photos: { hero: "도마 위 빵", ...photos } }, { photos: true })?.photos;
    for (const kind of ["nail", "lash", "hair", "wax", " Nail ", "HAIR"]) assert.equal(read({ shopKind: kind })?.beautyOnly, true, `미용 가게: ${kind}`);
    for (const kind of ["other", "", "nail|lash|hair|wax|other", "네일", "skin", "true", 1, true, null, undefined, {}, ["nail"]]) assert.notEqual(read({ shopKind: kind })?.beautyOnly, true, `미용 가게가 아니다: ${String(kind)}`);
    /* 종류를 골랐으면 그 답이 이긴다 — 옛 칸(beautyOnly)이 같이 와도 other 는 other */
    assert.notEqual(read({ shopKind: "other", beautyOnly: true })?.beautyOnly, true);
    /* 종류 칸에 못 읽을 값이 오면 판정 없음 — 옛 칸이 같이 와도 풀지 않는다 */
    for (const kind of ["skin", "", "nail|lash", null, 1, {}]) assert.notEqual(read({ shopKind: kind, beautyOnly: true })?.beautyOnly, true, `못 읽을 종류 + 옛 칸: ${String(kind)}`);
    /* 987 때 저장된 글(종류 칸 없이 beautyOnly 만)은 그대로 읽는다 · 정확히 true 일 때만 */
    assert.equal(read({ beautyOnly: true })?.beautyOnly, true);
    for (const value of ["true", 1, "yes", null, undefined, false, {}]) assert.notEqual(read({ beautyOnly: value })?.beautyOnly, true, `읽지 않는다: ${String(value)}`);
    assert.equal(read({ shopKind: "nail" })?.shopKind, "nail", "고른 종류를 남긴다(까닭 기록용)");
    assert.equal(read({ shopKind: "other" })?.shopKind, "other");
    assert.equal(read({ shopKind: "skin" })?.shopKind, undefined, "모르는 값은 남기지 않는다");
    const copy = normalizeHomepageCopy({ ...base, photos: { hero: "도마 위 빵", shopKind: "nail" } }, { photos: true });
    assert.ok(copy, "글을 읽는다");
    const cleaned = cleanPhotoPlan(copy!, "새봄").photos;
    assert.equal(cleaned?.beautyOnly, true, "다듬어도 남는다");
    assert.equal(cleaned?.shopKind, "nail", "다듬어도 종류가 남는다");
    /* 저장했다 다시 읽어도(같은 읽기 함수) 남는다 */
    assert.equal(read({ ...cleaned })?.beautyOnly, true);
  });
  await rule("일반 규칙 — 답 모양 예시는 AI 가 판정할 칸에 고를 수 있는 답을 미리 써 두지 않는다(예시를 베끼면 판정이 되어 버린다 — 2026-12-24 운영 네일숍이 예시의 false 를 두 번 받았다)", () => {
    const system = homepageFillPrompt(plan, { photos: true }).system;
    const example = JSON.parse(system.split("\n").at(-1)!) as { photos: Record<string, unknown> };
    const bools: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (typeof value === "boolean") bools.push(path);
      else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`);
    };
    walk(example, "");
    assert.deepEqual(bools, [], "예시에 참 · 거짓 값이 없다");
    assert.ok(!PHOTO_SHOP_KINDS.includes(example.photos.shopKind as never), "예시의 종류 칸은 고를 수 있는 값이 아니다");
    assert.equal(normalizeHomepageCopy({ ...RAW_COPY, photos: example.photos }, { photos: true })?.photos?.beautyOnly, undefined, "예시를 그대로 베낀 답은 미용 가게가 아니다(막힌 쪽)");
    assert.equal(Object.keys(example.photos)[0], "shopKind", "종류를 먼저 고르고 사진 줄을 쓴다");
  });
  await rule("필수1-미용 프롬프트 — shopKind 줄이 다섯 가운데 꼭 하나를 고르게 하고 · 언제 other 인지 · 헷갈리면 other 라고 말한다", () => {
    const system = homepageFillPrompt(plan, { photos: true }).system;
    const line = system.split("\n").find((text) => text.startsWith("- photos.shopKind 는")) ?? "";
    for (const must of ["꼭", "nail", "lash", "hair", "wax", "other", "네일", "속눈썹", "왁싱", "헤어", "의료 기기", "피부 기기", "처음 보는 기기", "주사", "반영구", "문신", "이식", "문제성", "피부관리실", "헷갈리면 other", "빈 값으로 두지"]) assert.ok(line.includes(must), `shopKind 줄: ${must}`);
    assert.ok(!system.includes("beautyOnly"), "옛 칸 이름은 지시문에 없다");
  });
  await rule("사진 0장 까닭 — 판정 함수와 같은 길로 한 낱말을 낸다(의료 말 · 판정 없음 · 판정 other · 바닥 낱말 · 막히지 않음)", () => {
    const nail = ["망원동 1인 네일숍", "젤네일 기본 시술 75,000원"];
    assert.equal(medicalPhotoReason(nail, { beautyOnly: true, shopKind: "nail" }), null);
    assert.equal(medicalPhotoReason(nail, {}), "sisul-no-verdict");
    assert.equal(medicalPhotoReason(nail, { shopKind: "other" }), "sisul-verdict-other");
    assert.equal(medicalPhotoReason([...nail, "문제성 발톱 관리"], { beautyOnly: true, shopKind: "nail" }), "sisul-floor-word");
    assert.equal(medicalPhotoReason(["새봄 피부과"], { beautyOnly: true }), "medical-word");
    assert.equal(medicalPhotoReason(["동네 빵집"], {}), null);
    for (const [texts, verdict] of [[nail, {}], [nail, { beautyOnly: true }], [["새봄 피부과"], { beautyOnly: true }], [["동네 빵집"], {}], [[...nail, "레이저"], { beautyOnly: true }]] as const) {
      assert.equal(isMedicalPhotoTexts([...texts], (verdict as { beautyOnly?: boolean }).beautyOnly === true), medicalPhotoReason([...texts], verdict) !== null, "판정과 까닭은 한 길");
    }
    /* 글 채우기 길이 사진 일이 0개일 때 그 까닭을 한 줄 남긴다(글 · 이름은 싣지 않는다) */
    const route = readFileSync(new URL("../app/api/projects/[projectId]/landing/ai-fill/route.ts", import.meta.url), "utf8");
    assert.ok(route.includes("photoZeroReason(saved.draft, plan)"), "라우트가 까닭을 센다");
    /* 끝에서 끝까지 — AI 답(종류)을 홈페이지에 넣고 저장 모양으로 다시 읽어 사진 일 수와 까닭을 센다 */
    const nailPlan = coachPlan({ name: "망원동 1인 네일숍", industry: "네일", description: "퇴근길에 들르는 동네 네일숍. 대표가 혼자 시술한다." });
    const filled = (photos: Record<string, unknown>) => {
      const copy = cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, photos }, { photos: true })!, "망원동 1인 네일숍");
      const draft = applyHomepageCopy(draftFor("0-290", "망원동 1인 네일숍"), copy, { industry: "네일", businessType: "네일", description: "" });
      return landingDraftSchema.parse(JSON.parse(JSON.stringify(draft)));
    };
    const scenes = { hero: "나무 탁자 위 손톱 손질 도구", menu: ["젤 병 여러 개"], cards: ["밝은 매장 한쪽"], mood: "따뜻한 낮 빛" };
    assert.ok(photoJobsToMake(filled({ shopKind: "nail", ...scenes }), nailPlan).length > 0, "네일 가게는 사진 일이 나온다");
    assert.equal(photoZeroReason(filled({ shopKind: "nail", ...scenes }), nailPlan), null);
    assert.equal(photoZeroReason(filled({ shopKind: "other", ...scenes }), nailPlan), "sisul-verdict-other");
    assert.equal(photoZeroReason(filled({ shopKind: "", ...scenes }), nailPlan), "sisul-no-verdict");
    assert.equal(photoZeroReason(filled({ shopKind: "nail", hero: "", menu: [], cards: [], mood: "" }), nailPlan), "no-open-jobs", "판정은 풀렸는데 사진 줄이 비면 그 까닭이 따로 나온다");
    for (const photos of [{ shopKind: "other", ...scenes }, { shopKind: "", ...scenes }, { shopKind: "nail", hero: "", menu: [], cards: [], mood: "" }]) assert.equal(photoJobsToMake(filled(photos), nailPlan).length, 0);
    assert.ok(/console\.info\("\[landing-ai-fill\]", JSON\.stringify\(\{ event: "photo_jobs_zero", reason \}\)\)/.test(route), "기록은 까닭 낱말 하나뿐");
  });
  await rule("필수1 프롬프트 — 의료 문장이 같은 범위를 말한다(진료과 · 한방 · 클리닉 · 동물병원 · 시술)", () => {
    const line = homepageFillPrompt(plan, { photos: true }).system.split("\n").find((text) => text.includes("photos 는 모두 빈 값")) ?? "";
    for (const must of ["병원", "의원", "치과", "약국", "한의원", "한방", "클리닉", "동물병원", "성형외과", "산부인과", "비뇨기과", "정신건강의학과", "시술", "검진", "재활", "요양"]) assert.ok(line.includes(must), `의료 문장: ${must}`);
    /* 미용 가게 예외가 돌고 돌지 않게 — 종류를 먼저 고르고, 미용 넷이면 '시술'이 있어도 의료가 아니라는 말이 '빈 값' 말보다 앞에 온다(2026-12-24 대조: '시술이면 빈 값 · 다만 종류가 미용이면'은 네일숍을 other 로 민다) */
    const first = line.indexOf("먼저 아래 줄대로 photos.shopKind 를 고릅니다");
    const beauty = line.indexOf("'시술'이라는 말이 있어도 의료 업종이 아니고 photos 를 씁니다");
    const empty = line.indexOf("photos 는 모두 빈 값");
    assert.ok(first === 2 && first < beauty && beauty < empty, "종류 먼저 → 미용 넷은 의료 아님 → 그 밖의 의료는 빈 값");
    assert.ok(line.slice(empty).includes("shopKind 만 other"), "의료 업종도 종류 칸은 other 로 쓴다");
  });

  const BLOCKED_SCENES = [
    "010-1234-5678 로 전화하는 손", "문의 02 123 4567", "전화 02)123-456", "01012345678", "０１０－１２３４－５６７８",
    "bread@naver.com 으로 받는 주문서", "www.bread.co.kr 화면", "https://bread.kr 주소", "bread.kr 화면", "@bread_shop 계정 사진",
    "서울시 마포구 망원동 골목의 빵", "마포구 망원로 12 앞 진열대", "성남시 분당구 정자동 작업실", "망원동 123번지 앞", "상가 101호 앞 화분", "테헤란로 12번길 모퉁이", "서울특별시 어느 골목",
    "2024 달력이 걸린 벽", "12345", "1,000 이라고 적힌 종이",
  ];
  const PASSING_SCENES = ["소금빵 세 개가 놓인 도마", "접시에 담긴 소금빵 2개", "앞접시 위로 김이 오르는 국", "다시 새로 구운 식빵", "필라테스 소도구 운동 매트", "제주 감귤 세 알", "나무 도마 위 식빵 3장", "2호 케이크 상자", "큰 접시 가운데로 모은 반찬", "친구 선물용 꽃다발", "가구 위 화분"];
  await rule("필수2 sanitizeScene — 전화 · 이메일 · URL · @ · 주소 · 4자리 숫자 · 금지어 줄은 빈 값, 수량은 통과", () => {
    for (const text of BLOCKED_SCENES) assert.equal(sanitizeScene(text), "", `막는다: ${text}`);
    for (const text of PASSING_SCENES) assert.equal(sanitizeScene(text), text, `통과: ${text}`);
    for (const word of ["얼굴", "인물", "초상", "연예인", "간판", "로고", "상표", "전후", "before", "After", "시술", "수술"]) assert.equal(sanitizeScene(`접시와 ${word} 장면`), "", `금지어 ${word}`);
    assert.equal(sanitizeScene("  접시   위  빵 "), "접시 위 빵", "빈칸은 한 칸으로");
    assert.equal(sanitizeScene(undefined), "");
  });
  await rule("필수2 sanitizeScene — 상호(띄어쓰기 변형)는 그 낱말만 빼고, 대표자 · 담당자 이름이 든 줄은 통째로 비운다", () => {
    assert.equal(sanitizeScene("골목 빵집 진열대 위 소금빵", { names: [SHOP] }), "진열대 위 소금빵", "띄어 쓴 상호");
    assert.equal(sanitizeScene("골 목 빵 집의 따뜻한 아침", { names: [SHOP] }), "따뜻한 아침", "글자마다 띄운 상호 + 토씨");
    assert.equal(sanitizeScene(`진열대 위 ${SHOP} 소금빵`, { names: ["다른이름", SHOP] }), "진열대 위 소금빵", "이름 여럿");
    assert.equal(sanitizeScene(SHOP, { names: [SHOP] }), "", "상호뿐이면 빈 값");
    assert.equal(sanitizeScene("빵 바구니", { names: ["빵"] }), "빵 바구니", "한 글자 상호는 지우지 않는다");
    assert.equal(sanitizeScene("김민수 대표가 굽는 빵", { people: ["김민수"] }), "");
    assert.equal(sanitizeScene("김 민수 씨의 작업대", { people: ["김민수"] }), "", "띄어 쓴 이름");
    assert.equal(sanitizeScene("작업대 위 밀대", { people: ["김민수"] }), "작업대 위 밀대");
    assert.equal(sanitizeScene("수 놓인 천", { people: ["수"] }), "수 놓인 천", "한 글자 이름은 보지 않는다");
  });
  await rule("필수2 photoGuardContext — 계획서 답 · 초안에서 상호와 대표자 · 담당자 이름을 모은다", () => {
    const base = draftFor("0-2226");
    const guard = photoGuardContext(coachPlan({ name: "망원 골목빵집", description: "대표자 이름: 김민수. 동네에서 빵을 굽습니다. 담당자 성명은 박서연입니다." }, [{ key: "experience", value: "제 이름은 이도윤이고 제빵 10년" }], "골목빵집 계획서"), { ...base, businessRepresentative: "최하늘" });
    for (const name of [SHOP, "망원 골목빵집"]) assert.ok(guard.names.includes(name), `상호 ${name}`);
    for (const person of ["김민수", "박서연", "이도윤", "최하늘"]) assert.ok(guard.people.includes(person), `이름 ${person}`);
    const plainGuard = photoGuardContext(coachPlan({ description: "대표 메뉴는 소금빵이고 담당자 연락처는 따로 적습니다. 대표 상품: 식빵" }), base);
    assert.deepEqual(plainGuard.people, [], "'대표 메뉴 · 대표 상품 · 담당자 연락처'는 이름이 아니다");
  });
  await rule("필수2 cleanPhotoPlan — 모델 답의 전화 · 주소 · 이름 · 숫자 줄을 비운다(mood · 로고 포함)", () => {
    const copy = normalizeHomepageCopy({ ...RAW_COPY, photos: {
      hero: "서울시 마포구 망원동 골목 진열대",
      menu: ["접시 위 소금빵 2개", "010-1234-5678 이 적힌 봉투"],
      cards: ["김민수 대표의 작업대", "빵을 든 손만", "bread@naver.com 주문서", "골목 빵집 앞 바구니"],
      mood: "2024 년 겨울 아침 분위기",
      logo: { symbol: "숫자 1988 모양", color: "@갈색" },
    } }, { photos: true })!;
    const clean = cleanPhotoPlan(copy, SHOP, { people: ["김민수"] }).photos!;
    assert.equal(clean.hero, "");
    assert.deepEqual(clean.menu, ["접시 위 소금빵 2개", ""]);
    assert.deepEqual(clean.cards, ["", "빵을 든 손만", "", "앞 바구니"]);
    assert.equal(clean.mood, "", "mood 에도 건다");
    assert.deepEqual(clean.logo, { symbol: "", color: "" });
  });
  await rule("필수2 planPhotoJobs — 저장된 옛 photos · 손으로 고친 값도 다시 거른다(다듬기를 거치지 않아도)", () => {
    const base = draftFor("0-2226");
    const dirty = { hero: "010-1234-5678 로 주문받는 진열대", menu: ["접시 위 소금빵 2개", "bread@naver.com 주문서", "마포구 망원로 12 앞 식빵"], cards: PHOTOS.cards, mood: PHOTOS.mood, logo: { symbol: "1988 숫자 모양", color: "갈색" } };
    const jobs = planPhotoJobs(base, plan, dirty);
    assert.deepEqual(jobs.map((job) => job.id), [PHOTO_SLOTS["0-2226"].cards[0]], "걸린 자리는 일이 없다(고정 사진)");
    assert.equal(jobs[0].scene, "접시 위 소금빵 2개");
    const flow = planPhotoJobs(draftFor("0-1102"), plan, { ...PHOTOS, cards: ["www.bread.co.kr 화면", "밀가루가 묻은 밀대", "얼굴이 보이는 손님"] });
    assert.deepEqual(flow.map((job) => job.id), [PHOTO_SLOTS["0-1102"].hero, PHOTO_SLOTS["0-1102"].cards[1], AI_PHOTO_LOGO_ID]);
    // 띄어 쓴 상호 · 계획서의 상호(초안과 다른 이름)도 뺀다
    const spaced = planPhotoJobs(base, coachPlan({ name: "망원베이커리" }), { ...PHOTOS, hero: "골목 빵집 진열대와 망원 베이커리 빵 바구니" });
    assert.equal(spaced[0].kind, "hero");
    assert.ok(!/골목\s*빵집|망원\s*베이커리/.test(spaced[0].scene), spaced[0].scene);
    assert.ok(spaced[0].scene.includes("진열대") && spaced[0].scene.includes("빵 바구니"));
    // 대표자 이름 — 초안의 대표자 칸 · 계획서 답
    const named = planPhotoJobs({ ...base, businessRepresentative: "최하늘" }, coachPlan({ description: "대표자 이름: 김민수" }), { ...PHOTOS, hero: "최하늘 대표의 작업대", menu: ["김민수 씨가 굽는 소금빵", "종이 봉투에 담긴 식빵", ""] });
    assert.deepEqual(named.map((job) => job.id), [PHOTO_SLOTS["0-2226"].cards[1], AI_PHOTO_LOGO_ID]);
    // 로고 색 칸에 다른 것이 오면 색 없이
    const logo = planPhotoJobs(base, plan, { ...PHOTOS, logo: { symbol: "둥근 빵 모양 도형", color: "010-1234-5678" } }).at(-1)!;
    assert.deepEqual([logo.kind, logo.color], ["logo", ""]);
    // 어떤 일의 장면에도 4자리 숫자 · @ 가 남지 않는다
    for (const job of [...jobs, ...flow, ...spaced, ...named]) assert.ok(!/\d{4,}|@/.test(`${job.scene}${job.color ?? ""}`), job.scene);
  });
  await rule("필수2 mood — planPhotoMood 가 거르고, photoPrompt 도 걸리는 mood 는 싣지 않는다", () => {
    const base = draftFor("0-2226");
    assert.equal(planPhotoMood(base, plan, PHOTOS), PHOTOS.mood);
    for (const mood of ["010-1234-5678 분위기", "서울시 마포구 망원동 느낌", `${SHOP}`, "간판이 보이는 저녁", "bread@naver.com"]) {
      assert.equal(planPhotoMood(base, plan, { ...PHOTOS, mood }), "", mood);
    }
    assert.equal(planPhotoMood(base, plan, { ...PHOTOS, mood: "골목 빵집의 따뜻한 아침 빛" }), "따뜻한 아침 빛");
    assert.equal(planPhotoMood({ ...base, businessRepresentative: "최하늘" }, plan, { ...PHOTOS, mood: "최하늘 대표의 손길" }), "");
    assert.equal(planPhotoMood(base, plan, undefined), "");
    assert.equal(planPhotoMood(draftFor("0-290", "새봄 산부인과"), { answers: {} }, PHOTOS), "", "의료는 mood 도 없다");
    const job = planPhotoJobs(base, plan, PHOTOS)[0];
    const leaked = photoPrompt(job, { industryEn: "a small neighborhood bakery", mood: "010-1234-5678 분위기" });
    assert.ok(!leaked.prompt.includes("010") && !leaked.prompt.includes("Shared mood"), "걸리는 mood 는 프롬프트에 없다");
    assert.ok(photoPrompt(job, { industryEn: "a small neighborhood bakery", mood: PHOTOS.mood }).prompt.includes(PHOTOS.mood));
  });
  await rule("nit(a) 가짜 엔진 — 운영(NODE_ENV production · 합성 미리보기 아님)에서는 HOMEPAGE_IMAGE_ENGINE=fake 를 무시한다", async () => {
    const on = { HOMEPAGE_AI_PHOTOS_ENABLED: "1", GEMINI_API_KEY: KEY };
    assert.equal(homepageImageEngine({ HOMEPAGE_IMAGE_ENGINE: "fake", NODE_ENV: "production" }, false), null, "운영 + 꺼짐 — 가짜도 없다");
    assert.equal(homepageImageEngine({ ...on, HOMEPAGE_IMAGE_ENGINE: "fake", NODE_ENV: "production" }, false)?.name, "gemini", "운영 + 켜짐 + 열쇠 — 진짜 엔진");
    assert.equal(homepageImageEngine({ HOMEPAGE_AI_PHOTOS_ENABLED: "1", HOMEPAGE_IMAGE_ENGINE: "fake", NODE_ENV: "production" }, false), null, "운영 + 열쇠 없음");
    // 합성 미리보기(운영과 같은 빌드) — 인자로 알려 주거나 환경 세 조건이 맞으면 가짜
    assert.equal(homepageImageEngine({ ...on, HOMEPAGE_IMAGE_ENGINE: "fake", NODE_ENV: "production" }, true), fakePngImageEngine);
    assert.equal(homepageImageEngine({ HOMEPAGE_IMAGE_ENGINE: "fake", NODE_ENV: "production", SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "local" }, false), fakePngImageEngine);
    assert.equal(homepageImageEngine({ HOMEPAGE_IMAGE_ENGINE: "fake", NODE_ENV: "production", SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory" }, false), null, "세 조건 중 하나라도 빠지면 운영");
    // 개발 · 시험
    for (const nodeEnv of ["development", "test"]) assert.equal(homepageImageEngine({ HOMEPAGE_IMAGE_ENGINE: "fake", NODE_ENV: nodeEnv }, false), fakePngImageEngine, nodeEnv);
  });
  await rule("nit(b) applyAiPhotos — 부르는 쪽이 넘긴 허용 호스트 판정(allowHost)에 걸린 주소는 넣지 않는다", () => {
    const page = "0-290";
    const slots = PHOTO_SLOTS[page];
    const base = draftFor(page);
    const ours = (url: string) => new URL(url).hostname === "files.example.com";
    const results = [{ id: slots.hero, ok: true, url: "https://evil.example.net/h.jpg" }, { id: slots.cards[0], ok: true, url: "https://files.example.com/ai/c0.jpg" }, { id: AI_PHOTO_LOGO_ID, ok: true, url: "https://files.example.com.evil.net/logo.png" }];
    const next = applyAiPhotos(base, results, { allowHost: ours });
    assert.equal(next.pageData!.brainwave!.images[slots.cards[0]], "https://files.example.com/ai/c0.jpg");
    assert.notEqual(next.pageData!.brainwave!.images[slots.hero], "https://evil.example.net/h.jpg");
    assert.deepEqual(next.pageData!.aiPhotos!.images, { [slots.cards[0]]: "https://files.example.com/ai/c0.jpg" });
    assert.equal(next.logoImageUrl, base.logoImageUrl, "허용하지 않은 호스트의 로고는 넣지 않는다");
    assert.equal(applyAiPhotos(base, results, { allowHost: () => false }), base, "모두 거절 — 같은 초안");
    assert.equal(applyAiPhotos(base, results, { allowHost: () => { throw new Error("x"); } }), base, "판정이 던지면 거절로 본다");
    assert.equal(applyAiPhotos(base, results).pageData!.brainwave!.images[slots.hero], "https://evil.example.net/h.jpg", "판정을 넘기지 않으면 예전처럼 https 주소면 받는다");
  });

  /* ───────── ⑦ 사진 프롬프트 ───────── */
  await rule("⑦ photoPrompt — 상호 없음 · 사람/글자 금지 문장 · 수수한 동네 가게 · 크기와 형식", () => {
    const draft = draftFor("0-2226");
    const jobs = planPhotoJobs(draft, plan, PHOTOS);
    const context = { industryEn: photoIndustryEn(draft, plan), mood: PHOTOS.mood };
    assert.ok(/bakery/i.test(context.industryEn), "빵집은 영어 업종 말이 빵집");
    assert.ok(photoIndustryEn(draftFor("0-290", "무엇이든상회"), { answers: {} }).length > 0, "못 알아보는 업종도 빈 말이 아니다");
    const byKind = Object.fromEntries(jobs.map((job) => [job.kind, photoPrompt(job, context)])) as Record<PhotoJob["kind"], ImageRequest>;
    assert.deepEqual([byKind.hero.shape, byKind.hero.size, byKind.hero.format], ["landscape", "2K", "jpeg"]);
    assert.deepEqual([byKind.menu.shape, byKind.menu.size, byKind.menu.format], ["square", "1K", "jpeg"]);
    assert.deepEqual([byKind.logo.shape, byKind.logo.size, byKind.logo.format], ["square", "1K", "png"]);
    const card = photoPrompt(planPhotoJobs(draftFor("0-290"), plan, PHOTOS)[1], context);
    assert.deepEqual([card.shape, card.size, card.format], ["square", "1K", "jpeg"]);
    for (const job of jobs) {
      const request = photoPrompt(job, context);
      assert.ok(!`${request.title}${request.prompt}`.includes(SHOP), `${job.kind}: 상호가 없다`);
      assert.equal(request.title, "", "제목 칸은 비운다(엔진이 글 앞에 붙인다)");
      assert.ok(request.prompt.includes(job.scene), `${job.kind}: 한국어 장면이 들어 있다`);
      assert.ok(request.maxBytes && request.maxBytes > 0, "크기 상한");
      if (job.kind === "logo") continue;
      assert.ok(/no people/i.test(request.prompt) && /no faces/i.test(request.prompt), `${job.kind}: 사람 · 얼굴 없음`);
      for (const word of ["text", "numbers", "signs", "labels", "logos", "watermarks"]) assert.ok(new RegExp(`\\b${word}\\b`, "i").test(request.prompt), `${job.kind}: ${word} 없음 문장`);
      assert.ok(request.prompt.includes("not styled for advertising"));
      assert.ok(/Korea/.test(request.prompt));
      assert.ok(request.prompt.includes(PHOTOS.mood), "공통 분위기");
      assert.ok(request.prompt.includes(context.industryEn));
    }
    assert.ok(byKind.logo.prompt.includes("no letters, no characters, no numbers"));
    assert.ok(/white background/i.test(byKind.logo.prompt) && /single (?:flat )?color/i.test(byKind.logo.prompt));
    assert.ok(byKind.logo.prompt.includes(PHOTOS.logo.color));
    // 상호가 지시문에 끼어 와도(다듬기를 건너뛴 경우) 일 목록을 만드는 쪽이 다시 뺀다
    const leaked = planPhotoJobs(draft, plan, { ...PHOTOS, hero: `${SHOP} 앞 빵 바구니` });
    assert.ok(!photoPrompt(leaked[0], context).prompt.includes(SHOP));
    // 가격표가 될 숫자 · 원화 글자가 프롬프트 틀에 없다
    assert.ok(!/\d\s*원/.test(byKind.hero.prompt));
  });

  /* ───────── ⑧ 적용 ───────── */
  await rule("⑧ applyAiPhotos — 사장님 사진 보존 · 부분 실패 · 견본/지난 AI 사진만 교체 · 기록", () => {
    const page = "0-2226";
    const slots = PHOTO_SLOTS[page];
    const base = draftFor(page);
    const bw = base.pageData!.brainwave!;
    const STOCK = "https://images.example.com/stock-hero.jpg", OWNER = "https://cdn.example.com/owner-upload.jpg";
    const draft: LandingDraft = {
      ...base, heroImageUrl: STOCK, logoImageUrl: "",
      pageData: {
        ...base.pageData!,
        brainwave: { ...bw, images: { ...bw.images, [slots.hero]: STOCK, [slots.cards[0]]: OWNER, [slots.cards[1]]: "", [slots.cards[2]]: "/brainwave/sample.png" }, hidden: [...bw.hidden, slots.cards[1]] },
        aiFill: { at: "2026-12-01T00:00:00.000Z", texts: {}, images: { [slots.hero]: STOCK } },
      },
    };
    const url = (name: string) => `https://files.example.com/ai/${name}.jpg`;
    const NOW = "2026-12-17T03:00:00.000Z";
    const next = applyAiPhotos(draft, [
      { id: slots.hero, ok: true, url: url("hero") },
      { id: slots.cards[0], ok: true, url: url("card0") },
      { id: slots.cards[1], ok: true, url: url("card1") },
      { id: slots.cards[2], ok: false },
      { id: AI_PHOTO_LOGO_ID, ok: true, url: url("logo") },
      { id: "9:9999", ok: true, url: url("stranger") },
    ], { now: NOW, model: "gemini-nano-banana-3" });
    const images = next.pageData!.brainwave!.images;
    assert.equal(images[slots.hero], url("hero"), "지난 AI 채우기 사진은 바꾼다");
    assert.equal(images[slots.cards[0]], OWNER, "사장님이 올린 사진은 그대로");
    assert.equal(images[slots.cards[1]], url("card1"), "빈 자리는 채운다");
    assert.equal(images[slots.cards[2]], "/brainwave/sample.png", "실패한 자리는 그대로");
    assert.ok(!("9:9999" in images), "이 디자인의 사진 자리가 아닌 id 는 받지 않는다");
    assert.equal(next.heroImageUrl, url("hero"), "첫 화면 사진을 바꾸면 초안의 대표 사진도(견본이었을 때)");
    assert.equal(next.logoImageUrl, url("logo"), "빈 로고 자리에 넣는다");
    assert.ok(!next.pageData!.brainwave!.hidden.includes(slots.cards[1]), "사진을 넣은 자리는 연다");
    assert.deepEqual(next.pageData!.aiPhotos, { at: NOW, images: { [slots.hero]: url("hero"), [slots.cards[1]]: url("card1") }, logo: url("logo"), model: "gemini-nano-banana-3" });
    assert.deepEqual(next.pageData!.aiFill, draft.pageData!.aiFill, "AI 채우기 기록은 건드리지 않는다");
    assert.deepEqual(next.pageData!.brainwave!.texts, bw.texts, "글은 건드리지 않는다");
    assert.ok(landingDraftSchema.safeParse(next).success, "저장할 수 있는 모양");
    assert.equal(draft.pageData!.brainwave!.images[slots.hero], STOCK, "넘긴 초안을 고치지 않는다");

    // 두 번째 — 지난 AI 사진(aiPhotos 기록과 같은 값)은 새로 바꾸고, 그 사이 사장님이 바꾼 자리는 그대로
    const edited: LandingDraft = { ...next, logoImageUrl: OWNER, pageData: { ...next.pageData!, brainwave: { ...next.pageData!.brainwave!, images: { ...images, [slots.cards[1]]: OWNER } } } };
    const second = applyAiPhotos(edited, [
      { id: slots.hero, ok: true, url: url("hero2") },
      { id: slots.cards[1], ok: true, url: url("card1b") },
      { id: slots.cards[2], ok: true, url: url("card2b") },
      { id: AI_PHOTO_LOGO_ID, ok: true, url: url("logo2") },
    ], { now: "2026-12-18T00:00:00.000Z", model: "m2" });
    assert.equal(second.pageData!.brainwave!.images[slots.hero], url("hero2"));
    assert.equal(second.heroImageUrl, url("hero2"), "지난 AI 대표 사진도 따라 바뀐다");
    assert.equal(second.pageData!.brainwave!.images[slots.cards[1]], OWNER, "그 사이 사장님이 올린 사진");
    assert.equal(second.pageData!.brainwave!.images[slots.cards[2]], url("card2b"), "견본 사진은 바꾼다");
    assert.equal(second.logoImageUrl, OWNER, "사장님 로고는 그대로");
    assert.equal(second.pageData!.aiPhotos!.logo, url("logo"), "쓰지 않은 로고는 기록을 바꾸지 않는다");
    assert.deepEqual(second.pageData!.aiPhotos!.images, { [slots.hero]: url("hero2"), [slots.cards[1]]: url("card1"), [slots.cards[2]]: url("card2b") }, "기록은 겹쳐 쌓는다");
    assert.equal(second.pageData!.aiPhotos!.model, "m2");
    // 지난 AI 로고와 같으면 새 로고로
    const relogo = applyAiPhotos(next, [{ id: AI_PHOTO_LOGO_ID, ok: true, url: url("logo3") }], { now: NOW });
    assert.equal(relogo.logoImageUrl, url("logo3"));
    assert.equal(relogo.pageData!.aiPhotos!.logo, url("logo3"));
    assert.equal(relogo.pageData!.aiPhotos!.model, "gemini-nano-banana-3", "모델을 안 넘기면 지난 기록");
  });

  await rule("⑧ applyAiPhotos — 사장님 대표 사진은 그대로 · 전부 실패면 초안 그대로 · https 주소만 · 옮긴 디자인이 아니면 그대로", () => {
    const page = "0-290";
    const slots = PHOTO_SLOTS[page];
    const base = draftFor(page);
    const OWNER = "https://cdn.example.com/owner-hero.jpg";
    const owned: LandingDraft = { ...base, heroImageUrl: OWNER };
    const next = applyAiPhotos(owned, [{ id: slots.hero, ok: true, url: "https://files.example.com/ai/h.jpg" }], { now: "2026-12-17T00:00:00.000Z" });
    assert.equal(next.pageData!.brainwave!.images[slots.hero], "https://files.example.com/ai/h.jpg", "빈 첫 화면 자리는 채운다");
    assert.equal(next.heroImageUrl, OWNER, "사장님이 정한 대표 사진(초안)은 바꾸지 않는다");
    const ownerSlot: LandingDraft = { ...base, pageData: { ...base.pageData!, brainwave: { ...base.pageData!.brainwave!, images: { [slots.hero]: OWNER } } } };
    assert.equal(applyAiPhotos(ownerSlot, [{ id: slots.hero, ok: true, url: "https://files.example.com/ai/h.jpg" }]).pageData!.brainwave!.images[slots.hero], OWNER);
    assert.equal(applyAiPhotos(base, [{ id: slots.hero, ok: false }, { id: AI_PHOTO_LOGO_ID, ok: false }]), base, "전부 실패 — 같은 초안(기록도 없다)");
    assert.equal(applyAiPhotos(base, []), base);
    for (const bad of ["http://files.example.com/a.jpg", "javascript:alert(1)", "data:text/html;base64,AAAA", "", `https://x.example/${"a".repeat(2100)}`]) {
      assert.equal(applyAiPhotos(base, [{ id: slots.hero, ok: true, url: bad }, { id: AI_PHOTO_LOGO_ID, ok: true, url: bad }]), base, `받지 않는 주소: ${bad.slice(0, 24)}`);
    }
    const noPage: LandingDraft = { ...base, pageData: null };
    assert.equal(applyAiPhotos(noPage, [{ id: slots.hero, ok: true, url: "https://files.example.com/ai/h.jpg" }]), noPage);
  });

  await rule("⑧ 스키마 — aiPhotos 는 없어도 되고(옛 초안), 있으면 그대로 읽힌다", () => {
    const base = draftFor("0-290");
    assert.equal(landingPageDataSchema.parse(base.pageData).aiPhotos, undefined);
    const withRecord = landingPageDataSchema.parse({ ...base.pageData, aiPhotos: { at: "2026-12-17T00:00:00.000Z" } });
    assert.deepEqual(withRecord.aiPhotos, { at: "2026-12-17T00:00:00.000Z", images: {}, logo: "", model: "" });
  });

  /* ───────── ⑨ 값 · 상한 · 스위치 ───────── */
  await rule("⑨ 장당 단가 — 한 표 · 사용량 한 줄(model '<모델>:<크기>' · output_tokens 칸 = 장수) → 달러", () => {
    const CENTS = 10_000;
    assert.equal(Math.round(IMAGE_USD_PER_IMAGE["gemini-nano-banana-3:1K"] * CENTS), 336);
    assert.equal(Math.round(IMAGE_USD_PER_IMAGE["gemini-nano-banana-3:2K"] * CENTS), 504);
    assert.equal(imageUsageModel("gemini-nano-banana-3", "2K"), "gemini-nano-banana-3:2K");
    const row = (model: string, count: number, extra: Record<string, unknown> = {}) => ({ kind: "landing-ai-photos", model, ok: true, input_tokens: 0, output_tokens: count, created_at: "2026-12-17T01:00:00Z", ...extra });
    assert.ok(isImageRow(row("gemini-nano-banana-3:1K", 1)));
    assert.ok(!isImageRow({ model: "claude-opus-5-5" }) && !isImageRow({ model: null }));
    const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
    near(rowCostUsd(row("gemini-nano-banana-3:1K", 4)), 4 * IMAGE_USD_PER_IMAGE["gemini-nano-banana-3:1K"]);
    near(rowCostUsd(row("gemini-nano-banana-3:2K", 1)), IMAGE_USD_PER_IMAGE["gemini-nano-banana-3:2K"]);
    near(imageCostUsd("gemini-nano-banana-3:1K", 3), 3 * IMAGE_USD_PER_IMAGE["gemini-nano-banana-3:1K"]);
    assert.equal(rowCostUsd(row("gemini-nano-banana-3:1K", -2)), 0, "음수 장수는 0");
    assert.equal(rowCostUsd(row("gemini-nano-banana-3:4K", 1)), null, "표에 없는 크기는 값을 지어내지 않는다(요금 미확인)");
    assert.equal(rowCostUsd(row("gemini-nano-banana-3", 1)), null);
    assert.equal(priceFor("gemini-nano-banana-3:1K"), null, "토큰 요금표에 섞이지 않는다");
    // 합계 — 값과 호출 수는 세고, 장수를 토큰으로 읽지 않는다
    const tokenRow = { kind: "landing-ai-fill", model: "claude-opus-5-5", ok: true, input_tokens: 1000, output_tokens: 1000, created_at: "2026-12-17T01:00:00Z", plan_id: "p1" };
    const both = summarizeUsage([tokenRow, row("gemini-nano-banana-3:1K", 4, { plan_id: "p1" }), row("gemini-nano-banana-3:2K", 1, { plan_id: "p1", ok: false })], 1400);
    const only = summarizeUsage([tokenRow], 1400);
    assert.equal(both.total.outputTokens, only.total.outputTokens, "장수는 토큰이 아니다");
    assert.equal(both.total.calls, only.total.calls + 2, "그림 줄은 호출로 센다");
    assert.equal(both.total.failed, only.total.failed + 1);
    assert.equal(both.total.unpriced, 0);
    near(both.total.usd - only.total.usd, 4 * IMAGE_USD_PER_IMAGE["gemini-nano-banana-3:1K"] + IMAGE_USD_PER_IMAGE["gemini-nano-banana-3:2K"]);
    near(both.byPlan[0]!.usd, both.total.usd);
    assert.ok(USAGE_KIND_LABELS["landing-ai-photos"], "관리자 화면 이름");
    // 기존 줄의 셈은 그대로
    near(rowCostUsd(tokenRow), (1000 * 4 + 1000 * 20) / 1_000_000);
  });

  await rule("⑨ 하루 상한 — 한 상수 · 새 종류 두 가지로 자리를 잡는다 · 스위치는 표에(꺼짐: 비밀값 대기)", async () => {
    assert.equal(HOMEPAGE_AI_PHOTOS_DAILY_LIMIT, 2);
    assert.ok(Number.isInteger(HOMEPAGE_AI_FILL_DAILY_LIMIT), "채우기 상한은 그대로 따로");
    const store = memoryDailyUsageStore();
    const first = await reserveDailyUsage("landing-ai-photos", "owner-a", HOMEPAGE_AI_PHOTOS_DAILY_LIMIT, { store });
    const second = await reserveDailyUsage("landing-ai-photos", "owner-a", HOMEPAGE_AI_PHOTOS_DAILY_LIMIT, { store });
    const third = await reserveDailyUsage("landing-ai-photos", "owner-a", HOMEPAGE_AI_PHOTOS_DAILY_LIMIT, { store });
    assert.ok(first.ok && second.ok && !third.ok, "하루 두 번까지");
    assert.ok((await reserveDailyUsage("landing-ai-photos-all", "all", 1, { store })).ok, "전체 합계 종류는 따로 센다");
    assert.ok((await reserveDailyUsage("landing-ai-fill", "owner-a", 1, { store })).ok, "채우기 자리와 섞이지 않는다");
    const row = FEATURE_SWITCHES.find((item) => item.env === "HOMEPAGE_AI_PHOTOS_ENABLED");
    assert.ok(row, "스위치 표에 있다");
    assert.equal(row!.state, "secret");
    assert.deepEqual(row!.secrets, ["GEMINI_API_KEY"]);
  });

  await rule("④ 저장되는 글 — photos 는 켜졌을 때만 copy 에 실린다(꺼짐이면 저장 모양이 예전과 같다)", async () => {
    const { applyHomepageCopy, homepageCopyOf } = await import("../lib/landing/ai-fill");
    const off = applyHomepageCopy(draftFor("0-2226"), normalizeHomepageCopy({ ...RAW_COPY, photos: PHOTOS })!, { now: "2026-12-17T00:00:00.000Z" });
    assert.ok(!("photos" in (off.pageData!.aiFill!.copy as object)), "꺼짐 — 저장된 글에 photos 가 없다");
    assert.equal(off.pageData!.aiPhotos, undefined);
    const onCopy = cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, photos: PHOTOS }, { photos: true })!, SHOP);
    const on = applyHomepageCopy(draftFor("0-2226"), onCopy, { now: "2026-12-17T00:00:00.000Z" });
    assert.deepEqual((on.pageData!.aiFill!.copy as HomepageCopy).photos, onCopy.photos, "켜짐 — 지시문이 저장돼 다음 걸음(사진 만들기)이 읽는다");
    assert.deepEqual(homepageCopyOf(on.pageData)!.photos, onCopy.photos, "디자인을 바꿔도 지시문이 따라간다");
    assert.ok(!("photos" in homepageCopyOf(off.pageData)!));
    // 사진 지시문이 있든 없든 화면에 들어가는 글 · 사진은 같다
    assert.deepEqual(on.pageData!.brainwave, off.pageData!.brainwave);
    assert.deepEqual(on.pageData!.aiFill!.texts, off.pageData!.aiFill!.texts);
  });

  finished = true;
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nlanding-ai-photos: all rules passed");
}
/* 끝까지 가지 못하고 프로세스가 끝나면(풀리지 않는 약속) 통과로 읽히지 않게 */
let finished = false;
process.on("exit", (code) => { if (!finished && code === 0) { console.log("FAIL 시험이 끝까지 돌지 않았다"); process.exitCode = 1; } });
main();
