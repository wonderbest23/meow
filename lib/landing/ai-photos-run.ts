import type { ImageEngine } from "../artifacts/image";
import type { DailyReserve, DailyUsageKind } from "../daily-usage";
import { withDailySlot } from "../daily-usage";
import { imageUsageModel } from "../llm/cost";
import { recordLlmUsage } from "../llm/usage";
import { homepageCopyOf } from "./ai-fill";
import { applyAiPhotos, openPhotoJobs, photoIndustryEn, photoPrompt, planPhotoJobs, planPhotoMood, type PhotoJob, type PhotoResult } from "./ai-photos";
import type { LandingDraft, LandingSiteRecord } from "./domain";
import { PHOTO_CONSENT_MESSAGE, PHOTO_CONSENT_REQUIRED_CODE } from "../consent/photo-consent";

/*
 * 홈페이지 사진 · 로고를 그림 AI 로 만드는 길의 순수 부분 — 라우트(app/api/projects/[projectId]/landing/ai-photos)가 신원 · 권한을 확인한 뒤 부른다.
 * AI · 저장소 · 한도 · DB 는 모두 넘겨받는다(deps) — 시험은 가짜를 넘긴다(scripts/landing-ai-photos-route.test.ts ③).
 *   순서   구글 전송 동의 없음 403 PHOTO_CONSENT_REQUIRED(가장 먼저 — 하루 자리 · AI · 저장 0. lib/consent/photo-consent.ts) → 초안 충돌 409 → 지시문 없음 400 → 만들 일 없음 200 {site, made:0} → 하루 자리(계정 → 전체) → 만들기(동시 4 · 전체 75초) →
 *          성공한 것만 저장소에 올림 → applyAiPhotos(우리 저장소 주소만) → 초안 저장(충돌이면 올린 파일을 지우고 409). 초안에 넣은 사진이 0장이면 저장하지 않는다(받은 사이트 그대로 · made 0)
 *   mode   auto(글 채우기 뒤 저절로) — 이미 만든 적이 있으면 다시 만들지 않는다(자리 0) · redo(사장님이 누름) — 다시 만든다
 *   한도   AI 를 부르기 직전에 markSpent — 그 뒤에는 실패 · 충돌이어도 자리를 돌려주지 않는다(글 채우기와 같은 규칙)
 *   기록   크기별 한 줄(model '<모델>:<크기>' · 장수), 실패는 ok:false 줄로 따로. 지시문 · 엔진 오류 글은 기록 · 답에 싣지 않는다
 * 지난 생성 사진 파일 정리는 여기서 하지 않는다 — 다시 만들면 예전 ai-*.jpg 가 버킷에 남는다. 공개 중인 판(landing_versions)이 아직
 * 그 주소를 쓸 수 있어 바로 지우면 손님 화면의 사진이 깨진다. 쓰이는지 확인하고 지우는 청소는 다음 걸음(사진 올리기의 '쓰이는 중' 확인과 같은 방식).
 */
export const AI_PHOTOS_USAGE_KIND = "landing-ai-photos";
export const AI_PHOTOS_PROVIDER = "google";
export const AI_PHOTOS_CONCURRENCY = 4;
export const AI_PHOTOS_BUDGET_MS = 75_000;

export const AI_PHOTOS_MESSAGES = {
  conflict: "다른 화면에서 초안이 바뀌었어요. 새로고침한 뒤 다시 시도해 주세요.",
  conflictAfter: "사진을 만드는 동안 초안이 바뀌었어요. 새로고침한 뒤 다시 시도해 주세요.",
  planRequired: "먼저 계획서로 홈페이지 글을 채워 주세요.",
  limit: (limit: number) => `사진 만들기는 하루 ${limit}번까지 쓸 수 있어요. 내일 다시 쓰거나, 내 사진을 직접 올릴 수 있어요.`,
  busy: "오늘은 사진 만들기 요청이 많아 더 만들 수 없어요. 내일 다시 쓰거나, 내 사진을 직접 올릴 수 있어요.",
  unavailable: "지금은 사진 만들기를 쓸 수 없어요. 잠시 후 다시 시도해 주세요.",
  notOpen: "지금은 사진 만들기를 쓸 수 없어요.",
  loginRequired: "로그인한 뒤에 쓸 수 있어요.",
  badRequest: "요청을 확인해 주세요.",
  planMissing: "계획서에서 만든 홈페이지만 사진을 만들 수 있어요.",
  planNotFound: "계획서를 찾을 수 없어요.",
  landingNotFound: "홈페이지를 찾을 수 없어요.",
  rateLimited: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
} as const;

export type AiPhotoUsageLine = { ok: boolean; /** imageUsageModel(모델, 크기) */ model: string; images: number; elapsedMs: number };

/** 사용량 한 줄 — recordLlmUsage 관례(웹 검색 줄과 같은 꼴): output_tokens 칸 = 장수, model = '<모델>:<크기>' */
export async function recordAiPhotoUsage(line: AiPhotoUsageLine, record: typeof recordLlmUsage = recordLlmUsage): Promise<void> {
  await record(AI_PHOTOS_USAGE_KIND, AI_PHOTOS_PROVIDER, line.ok, { inputTokens: 0, outputTokens: line.images }, { model: line.model, elapsedMs: line.elapsedMs });
}

type PlanLike = { title?: string; answers: Record<string, Record<string, unknown>> };
export type AiPhotosDeps = {
  engine: ImageEngine;
  /** 기록에 남길 모델 이름(lib/landing/ai-photos-config.ts homepageImageModel) */
  model: string;
  /** 이 계정이 구글로 보내는 데 동의했는가(lib/consent/photo-consent.ts photoConsentGiven) — 참이 아니면(거짓 · 던짐) 아무것도 하지 않고 403 */
  consented(): Promise<boolean>;
  limits: { /** 계정 하루 상한 */ account: number; /** 모든 손님 하루 합계 */ total: number };
  reserve(kind: DailyUsageKind, owner: string, limit: number): Promise<DailyReserve>;
  store(bytes: Uint8Array, mime: string, ownerId: string): Promise<{ url: string; path: string } | null>;
  remove(paths: string[]): Promise<void>;
  /** 우리 저장소의 공개 주소인가 */
  allowHost(url: string): boolean;
  /** 합성 미리보기 전용 data URL 을 받는가 — 운영 길은 false */
  allowDataUrl: boolean;
  /** 초안 저장 — 충돌이면 Error("LANDING_DRAFT_CONFLICT") 를 던진다(lib/landing/repository.ts saveLandingDraft) */
  save(draft: LandingDraft, expectedUpdatedAt: string): Promise<LandingSiteRecord>;
  record(line: AiPhotoUsageLine): Promise<void>;
  budgetMs?: number;
  concurrency?: number;
};
export type AiPhotosInput = { userId: string; ownerHash: string; site: LandingSiteRecord; plan: PlanLike; expectedUpdatedAt: string; mode: "auto" | "redo" };
export type AiPhotosReply = { status: number; body: Record<string, unknown> };

const fail = (status: number, code: string, message: string): AiPhotosReply => ({ status, body: { error: { code, message } } });
/** 전체 합계의 자리 이름(모든 손님이 한 줄을 같이 쓴다) */
export const AI_PHOTOS_TOTAL_OWNER = "all";

type Outcome = { job: PhotoJob; size: "1K" | "2K"; /** AI 를 불렀는가(예산이 끝나 시작하지 못한 일은 false) */ called: boolean; /** AI 가 그림을 돌려줬는가 */ generated: boolean; stored: { url: string; path: string } | null };

export async function runAiPhotos(input: AiPhotosInput, deps: AiPhotosDeps): Promise<AiPhotosReply> {
  const { site, plan } = input;
  /* 구글 전송 동의 — 가장 먼저. 없으면 하루 자리도 쓰지 않고 구글로 아무것도 보내지 않는다. 확인이 실패해도 보내지 않는다 */
  const consented = await deps.consented().catch(() => false);
  if (consented !== true) return fail(403, PHOTO_CONSENT_REQUIRED_CODE, PHOTO_CONSENT_MESSAGE);
  if (site.updatedAt !== input.expectedUpdatedAt) return fail(409, "LANDING_DRAFT_CONFLICT", AI_PHOTOS_MESSAGES.conflict);
  const draft = site.draft;
  const photos = homepageCopyOf(draft.pageData)?.photos;
  if (!photos) return fail(400, "AI_PHOTOS_PLAN_REQUIRED", AI_PHOTOS_MESSAGES.planRequired);
  /* 저절로 잇는 요청은 처음 한 번만 — 글을 다시 채울 때마다 사진 값이 또 나가지 않게. 다시 만들기는 사장님이 누른다(redo) */
  const jobs = input.mode === "auto" && draft.pageData?.aiPhotos ? [] : openPhotoJobs(draft, planPhotoJobs(draft, plan, photos));
  if (!jobs.length) return { status: 200, body: { site, made: 0 } };

  /* 하루 자리 — 계정 먼저, 그다음 전체 합계. 전체에서 막히면 계정 자리는 돌려준다(쓰지 않았다) */
  const mine = await deps.reserve("landing-ai-photos", input.ownerHash, deps.limits.account);
  if (!mine.ok) return mine.reason === "unavailable" ? fail(503, "AI_PHOTOS_UNAVAILABLE", AI_PHOTOS_MESSAGES.unavailable) : fail(429, "AI_PHOTOS_LIMIT", AI_PHOTOS_MESSAGES.limit(deps.limits.account));
  const all = await deps.reserve("landing-ai-photos-all", AI_PHOTOS_TOTAL_OWNER, deps.limits.total);
  if (!all.ok) {
    await mine.release();
    return all.reason === "unavailable" ? fail(503, "AI_PHOTOS_UNAVAILABLE", AI_PHOTOS_MESSAGES.unavailable) : fail(429, "AI_PHOTOS_BUSY", AI_PHOTOS_MESSAGES.busy);
  }
  const both = { release: async () => { await all.release(); await mine.release(); } };

  return withDailySlot(both, async (markSpent) => {
    const context = { industryEn: photoIndustryEn(draft, plan), mood: planPhotoMood(draft, plan, photos) };
    const started = Date.now();
    const deadline = started + (deps.budgetMs ?? AI_PHOTOS_BUDGET_MS);
    const queue = jobs.map((job) => ({ job, request: photoPrompt(job, context) }));
    const outcomes: Outcome[] = [];
    /* 예산이 끝났는가 — 호출 하나를 예산 때문에 끊은 순간에 정해진다. 그 뒤로는 시계를 다시 읽어 판단하지 않는다
       (타이머가 1ms 일찍 울리면 남은 시간이 양수로 읽혀, 곧 버려질 그림을 하나 더 부르고 값을 치른다) */
    let over = false;
    /* AI 를 부른 뒤에는 실패 · 충돌이어도 자리를 돌려주지 않는다(돌려주면 충돌을 일부러 내서 상한 없이 쓸 수 있다) */
    markSpent();
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { job, request } = next;
        const outcome: Outcome = { job, size: request.size ?? "1K", called: false, generated: false, stored: null };
        outcomes.push(outcome);
        const left = deadline - Date.now();
        if (over || left <= 0) continue;
        outcome.called = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          /* 전체 예산이 끝나면 기다리지 않는다 — 늦게 온 그림은 버린다(엔진에도 자기 타임아웃이 있다) */
          const result = await Promise.race([
            deps.engine.generate(request),
            new Promise<null>((resolve) => { timer = setTimeout(() => { over = true; resolve(null); }, left); }),
          ]);
          if (!result || !result.ok) continue;
          outcome.generated = true;
          outcome.stored = await deps.store(result.bytes, result.mime, input.userId);
        } catch {
          /* 엔진 · 저장이 던진 오류 글은 어디에도 싣지 않는다(열쇠가 섞여 나올 수 있다) */
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    };
    await Promise.allSettled(Array.from({ length: Math.max(1, Math.min(deps.concurrency ?? AI_PHOTOS_CONCURRENCY, queue.length)) }, () => worker()));
    /* 시작하지 못한 일(예산 끝) — 실패로 센다 */
    for (const rest of queue.splice(0)) outcomes.push({ job: rest.job, size: rest.request.size ?? "1K", called: false, generated: false, stored: null });

    /* 사용량 — 부른 호출만, 크기별로 성공 한 줄 · 실패 한 줄. 올리기에 실패한 그림도 AI 는 만들었다(성공 줄) */
    const elapsedMs = Date.now() - started;
    for (const size of ["1K", "2K"] as const) {
      for (const ok of [true, false]) {
        const images = outcomes.filter((item) => item.called && item.size === size && item.generated === ok).length;
        if (images) await deps.record({ ok, model: imageUsageModel(deps.model, size), images, elapsedMs }).catch(() => undefined);
      }
    }

    const paths = outcomes.map((item) => item.stored?.path ?? "");
    const results: PhotoResult[] = outcomes.map((item) => ({ id: item.job.id, ok: Boolean(item.stored), url: item.stored?.url }));
    const next = applyAiPhotos(draft, results, { model: deps.model, allowHost: deps.allowHost, allowDataUrl: deps.allowDataUrl });
    const remaining = Math.max(0, deps.limits.account - mine.used);
    /* 초안에 들어간 주소만 남기고, 넣지 못한 파일은 지운다 */
    const record = next.pageData?.aiPhotos;
    const used = new Set(next === draft ? [] : [...Object.values(record?.images ?? {}), next.logoImageUrl]);
    const kept = outcomes.filter((item) => item.stored && used.has(item.stored.url));
    /*
     * 만든 사진이 0장이면 저장하지 않고 받은 사이트(같은 updatedAt)를 그대로 돌려준다 — 화면(HomepageScreen)은 made 0 이면 답의 초안을 쓰지 않는다.
     * 그런데 저장을 하면 화면이 쥔 updatedAt 이 옛 것이 되어 다음 저장 · 공개가 충돌(409)한다. '저장했다 ⇔ made ≥ 1' 을 여기서 지킨다(규칙 시험 rule-ai-photos-no-stock-mix ⑩).
     */
    if (!kept.length) {
      await deps.remove(paths);
      return { status: 200, body: { site, made: 0, failed: jobs.length, remaining } };
    }
    await deps.remove(outcomes.filter((item) => item.stored && !used.has(item.stored.url)).map((item) => item.stored!.path));
    try {
      const saved = await deps.save(next, site.updatedAt);
      return { status: 200, body: { site: saved, made: kept.length, failed: jobs.length - kept.length, remaining } };
    } catch (error) {
      await deps.remove(kept.map((item) => item.stored!.path));
      if (error instanceof Error && error.message === "LANDING_DRAFT_CONFLICT") return fail(409, "LANDING_DRAFT_CONFLICT", AI_PHOTOS_MESSAGES.conflictAfter);
      throw error;
    }
  });
}
