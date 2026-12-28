import { commonBaseAsk, mustReminder, withCommonBase, type CommonBaseInput } from "../talk/common-base";
import { maskPii } from "../talk/pii";
import type { ArtifactAuthor } from "./author";
import { ARTIFACT_LIMITS } from "./config";
import { cleanDocSpec } from "./document";
import { CLAUDE_SVG_ENGINE, type ImageEngine, type ImageShape } from "./image";
import { cleanMiniappHtml } from "./miniapp";
import type { ArtifactStore } from "./store";
import { IMAGE_MIMES, type ArtifactContent, type ArtifactKind, type ArtifactSummary, type ArtifactVersion, type DocFormat, type DocSpec } from "./types";

/*
 * 결과물 만들기 · 고치기 — 대화 도구(lib/artifacts/talk.ts)가 부른다. next 전용 기능을 쓰지 않아 시험이 그대로 돈다.
 *   만들기   artifactId 가 없으면 새 결과물(1판), 있으면 그 결과물의 새 판(번호 +1 — 옛 판은 남는다). 남의 · 없는 번호면 not_found
 *   내용     미니앱 · 문서는 author(AI 또는 가짜)가 쓰고 여기서 고른다(lib/artifacts/miniapp.ts · document.ts). 그림은 엔진(lib/artifacts/image.ts) — 없으면 engine_off
 *   AI 로 가는 글  부탁 글 · 사업 메모는 개인 식별 정보 모양을 가린 뒤에만(lib/talk/pii.ts maskPii)
 * 규칙 시험: scripts/artifacts.test.ts
 */
export type ArtifactDeps = {
  store: ArtifactStore;
  author: ArtifactAuthor;
  /** 그림 엔진 — 없으면 그림 만들기는 '준비 중' */
  image: ImageEngine | null;
  /** 손님이 말한 사업 정보 몇 줄(없으면 빈 글) */
  business?: () => Promise<string>;
  /** 공통 기준의 재료 — 손님이 한 말 · 이번 차례에 찾은 곳 · 오늘(lib/talk/common-base.ts). 없으면 예전 그대로 */
  base?: () => CommonBaseInput;
};
export type MakeInput = { ownerHash: string; planId: string | null; title: string; brief: string; artifactId?: string | null };

/** 미니앱 아이콘 — 이모지 한 글자(글자 묶음 하나)만. 글자 · 숫자 · 기호 섞임이면 null */
export function artifactIcon(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 16) return null;
  const parts = [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(text)];
  return parts.length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text) && !/[\p{L}\p{N}]/u.test(text.replace(/\p{Regional_Indicator}/gu, "")) ? text : null;
}
export type MakeFailure = { ok: false; code: "not_found" | "author_failed" | "invalid" | "full" | "store_failed" | "engine_off" | "unchanged"; why?: string };
export type MakeResult = { ok: true; summary: ArtifactSummary; version: ArtifactVersion; created: boolean; /** 처음 만든 문서에 빠진 지킬 것 — 종이가 아니라 대화로 사장님께 알린다(lib/talk/common-base.ts mustReminder) */ remind?: string } | MakeFailure;

const line = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
export const artifactTitle = (value: unknown) => line(value, ARTIFACT_LIMITS.title);
export const artifactBrief = (value: unknown) => maskPii(line(value, ARTIFACT_LIMITS.brief));

/** 고칠 결과물 — 번호가 있으면 이 계정의 같은 종류여야 한다 */
async function target(deps: ArtifactDeps, input: MakeInput, kind: ArtifactKind): Promise<{ ok: true; previous: ArtifactVersion | null; title: string | null; icon: string | null } | MakeFailure> {
  if (!input.artifactId) return { ok: true, previous: null, title: null, icon: null };
  const found = await deps.store.read(input.ownerHash, input.artifactId).catch(() => null);
  if (!found || found.summary.kind !== kind) return { ok: false, code: "not_found" };
  return { ok: true, title: found.summary.title, icon: found.summary.icon ?? null, previous: await deps.store.version(input.ownerHash, input.artifactId).catch(() => null) };
}

async function save(deps: ArtifactDeps, input: MakeInput, kind: ArtifactKind, title: string, format: DocFormat | null, content: ArtifactContent, note: string, icon: string | null = null): Promise<MakeResult> {
  try {
    if (input.artifactId) {
      const next = await deps.store.addVersion(input.ownerHash, input.artifactId, { title, icon, format, content, note });
      return next ? { ok: true, ...next, created: false } : { ok: false, code: "not_found" };
    }
    const made = await deps.store.create(input.ownerHash, { kind, title, icon, planId: input.planId, format, content, note });
    return made === "full" ? { ok: false, code: "full" } : { ok: true, ...made, created: true };
  } catch { return { ok: false, code: "store_failed" }; }
}

/**
 * 고친 판이 앞 판과 같은가 — 같으면 저장하지 않고 'unchanged'(카드가 '고쳤어요'라고 하지 않게). 형식을 바꾼 것(워드 → PDF)은 고친 것이다.
 * 제목 · 아이콘 · 손님이 말한 체결일만 바꾼 것도 고친 것이다(독립 대조에서 그 셋이 버려졌다).
 * 2026-12-27: 근로계약서에 '4대보험이랑 근무 장소도 넣어 줘' → '2번째 판으로 고쳤어요.'인데 글이 한 자도 안 바뀌었다. 규칙 시험: scripts/rule-doc-edit-changes.test.ts
 */
const inOrder = (value: unknown): unknown => (Array.isArray(value) ? value.map(inOrder) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, inOrder(item)])) : value);
/** 칸 차례는 보지 않는다 — 저장소(jsonb)가 차례를 바꿔 돌려준다 */
const same = (before: unknown, after: unknown) => JSON.stringify(inOrder(before)) === JSON.stringify(inOrder(after));

/** 쓰는 AI 에게 넘길 네 가지 — 없으면 칸을 만들지 않는다 */
const baseAsk = (base: CommonBaseInput | null) => { const text = base ? commonBaseAsk(base) : ""; return text ? { base: text } : {}; };
/** 사업 메모 — 이 차례가 저장된 가게가 아닌 다른 가게의 일이면 넘기지 않는다(친구 카페 메뉴판에 우리 꽃집 값이 섞이지 않게) */
const businessNote = async (deps: ArtifactDeps, base: CommonBaseInput | null) => (base?.otherShop ? "" : maskPii((await deps.business?.().catch(() => "")) ?? "").slice(0, 2000));

export async function makeMiniapp(deps: ArtifactDeps, input: MakeInput & { icon?: unknown }): Promise<MakeResult> {
  const title = artifactTitle(input.title), brief = artifactBrief(input.brief);
  if (!title || !brief) return { ok: false, code: "invalid", why: "title and request are required" };
  const found = await target(deps, input, "miniapp");
  if (!found.ok) return found;
  const previous = found.previous?.content.kind === "miniapp" ? found.previous.content.html : undefined;
  const base = deps.base?.() ?? null;
  const raw = await deps.author.miniapp({ title, brief, ...(previous ? { previous } : {}), ...baseAsk(base), business: await businessNote(deps, base) }).catch(() => null);
  if (!raw) return { ok: false, code: "author_failed" };
  const cleaned = cleanMiniappHtml(raw);
  if (!cleaned.ok) return { ok: false, code: "invalid", why: cleaned.why };
  const icon = artifactIcon(input.icon);
  if (previous !== undefined && previous === cleaned.html && found.title === title && (!icon || icon === found.icon)) return { ok: false, code: "unchanged" };
  return save(deps, input, "miniapp", title, null, { kind: "miniapp", html: cleaned.html }, brief, icon);
}

/** fill: 작성자가 쓴 내용을 고른 뒤 코드가 칸 값을 넣는 곳(서명 문서의 칸 표 — lib/integrations/document-fields.ts applyFields · 2026-12-10 점검 15차 23) */
/** build: 문서 틀이 있는 종류(근로계약서)는 코드가 칸 값으로 문서를 쓴다 — 작성자(AI)를 부르지 않는다(lib/integrations/document-fields.ts templateDoc · 2026-12-10 점검 16차 23) */
/** name: 칸 표가 있는 종류(근로계약서)는 제목도 코드가 다 쓴 문서의 칸 값으로 쓴다('근로계약서 (김민지)' — lib/integrations/document-fields.ts kindTitle · 2026-12-10 점검 17차 23) */
export async function makeDocument(deps: ArtifactDeps, input: MakeInput & { format: DocFormat; fill?: (spec: DocSpec) => DocSpec; build?: (previous: DocSpec | undefined, sameDay?: boolean) => DocSpec | null; name?: (spec: DocSpec) => string }): Promise<MakeResult> {
  const title = artifactTitle(input.title), brief = artifactBrief(input.brief);
  if (!title || !brief) return { ok: false, code: "invalid", why: "title and request are required" };
  const found = await target(deps, input, "document");
  if (!found.ok) return found;
  const previous: DocSpec | undefined = found.previous?.content.kind === "document" ? found.previous.content.spec : undefined;
  const sameFormat = found.previous?.content.kind === "document" && found.previous.content.format === input.format;
  /** 코드가 정한 제목이 있으면 문서 머리와 저장 제목 모두 그 제목 */
  const named = (spec: DocSpec): { title: string; spec: DocSpec } => { const own = input.name ? artifactTitle(input.name(spec)) : ""; return own ? { title: own, spec: { ...spec, title: own } } : { title, spec }; };
  const built = input.build?.(previous) ?? null;
  if (built) {
    const checked = cleanDocSpec(built, title);
    if (!checked.ok) return { ok: false, code: "invalid", why: checked.why };
    const out = named(checked.spec);
    // 저장된 글과 견준다 — 손님 말 없이 계약 체결일(오늘)만 달라지는 것은 고친 것이 아니므로, 체결일을 앞 판에 적힌 날로 두고 쓴 글로 본다(lib/artifacts/talk.ts templateBuild).
    // 2026-12-27 독립 대조: 앞 판을 새 틀로 다시 쓴 글과 견주면, 새 틀에 생긴 칸(주휴수당)을 예전 계약서에 넣을 수 없었다
    const sameDay = previous && sameFormat ? cleanDocSpec(input.build?.(previous, true) ?? built, title) : null;
    if (sameDay?.ok && found.title === out.title && same(previous, named(sameDay.spec).spec)) return { ok: false, code: "unchanged" };
    return save(deps, input, "document", out.title, input.format, { kind: "document", format: input.format, spec: out.spec }, brief);
  }
  const base = deps.base?.() ?? null;
  const raw = await deps.author.document({ title, format: input.format, brief, ...(previous ? { previous } : {}), ...baseAsk(base), business: await businessNote(deps, base) }).catch(() => null);
  if (!raw) return { ok: false, code: "author_failed" };
  const cleaned = cleanDocSpec(raw, title);
  if (!cleaned.ok) return { ok: false, code: "invalid", why: cleaned.why };
  // 칸을 넣은 내용도 같은 검사를 지난다(넘치면 넣기 전 내용)
  const filled = input.fill ? cleanDocSpec(input.fill(cleaned.spec), title) : null;
  const written = filled?.ok ? filled.spec : cleaned.spec;
  // 처음 만든 문서에 찾은 곳이 빠졌으면 붙이고, 지킬 것이 빠졌으면 대화로 알린다. 고친 문서는 손님이 부탁한 것만 바뀐다(lib/talk/common-base.ts)
  const checked = base && !previous ? cleanDocSpec(withCommonBase(written, { ...base, title, brief, format: input.format }), title) : null;
  const out = named(checked?.ok ? checked.spec : written);
  if (sameFormat && found.title === out.title && same(previous, out.spec)) return { ok: false, code: "unchanged" };
  const saved = await save(deps, input, "document", out.title, input.format, { kind: "document", format: input.format, spec: out.spec }, brief), remind = base && !previous ? mustReminder(out.spec, { ...base, title, brief }) : "";
  return saved.ok && remind ? { ...saved, remind } : saved;
}

const toBase64 = (bytes: Uint8Array) => { let text = ""; for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000)); return btoa(text); };

export async function makeImage(deps: ArtifactDeps, input: MakeInput & { shape: ImageShape }): Promise<MakeResult> {
  if (!deps.image) return { ok: false, code: "engine_off" };
  const title = artifactTitle(input.title), brief = artifactBrief(input.brief);
  if (!title || !brief) return { ok: false, code: "invalid", why: "title and request are required" };
  const found = await target(deps, input, "image");
  if (!found.ok) return found;
  const out = await deps.image.generate({ prompt: brief, title, shape: input.shape }).catch(() => null);
  if (!out?.ok) return { ok: false, code: "author_failed" };
  if (!IMAGE_MIMES.includes(out.mime) || !out.bytes.length || out.bytes.length > ARTIFACT_LIMITS.image) return { ok: false, code: "invalid", why: "image" };
  // SVG(글 · 스크립트를 품을 수 있다)는 우리 가짜 엔진이 만든 것만 받는다 — 실제 엔진은 PNG · JPEG · WebP 만
  if (out.mime === "image/svg+xml" && deps.image.name !== "fake" && deps.image.name !== CLAUDE_SVG_ENGINE) return { ok: false, code: "invalid", why: "svg_from_engine" };
  return save(deps, input, "image", title, null, { kind: "image", mime: out.mime, prompt: brief, engine: deps.image.name, base64: toBase64(out.bytes) }, brief);
}
