import type { LLMConfig } from "../llm/complete";
import { withUsageContext } from "../llm/usage-context";
import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { aiArtifactAuthor, aiSvgWriter, fakeArtifactAuthor, type ArtifactAuthor } from "./author";
import { artifactsEnabled } from "./config";
import { imageEngineFrom } from "./image";
import type { ArtifactDeps } from "./service";
import { MemoryArtifactStore, SupabaseArtifactStore, type ArtifactStore } from "./store";
import type { TalkArtifacts } from "./talk";
import { hiddenBefore, visibleAt } from "../visibility/hidden-before";

/*
 * 결과물 서버 쪽 연결 — /api/talk(도구) · /api/artifacts/*(보관함 읽기 · 내려받기 · 저장 칸)가 같이 쓴다.
 *   문        스위치(TALK_ARTIFACTS_ENABLED) + 운영자 계정. 하나라도 아니면 도구를 AI 에게 주지 않고, 보관함 길은 404
 *   저장소    운영 DB 가 있으면 표(talk_artifacts · talk_artifact_versions), 없으면(개발 · 미리보기) 프로세스 메모리 하나
 *   내용      AI(기존 Anthropic 열쇠 · 자율 채팅 모델) — 사용량 기록에 지금 사업을 붙인다(사업별 AI 비용 상한이 이 길도 센다). 합성 미리보기는 정해진 가짜 내용(0원)
 *   그림      lib/artifacts/image.ts imageEngineFrom — 실제 엔진이 없으면 null('준비 중')
 */
const MEMORY_KEY = "__oneulstartArtifactMemory";

export function artifactStore(env: Record<string, string | undefined> = process.env): ArtifactStore {
  const supabase = getServerSupabase();
  if (supabase) return hideOldArtifacts(new SupabaseArtifactStore(supabase), hiddenBefore(env));
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: MemoryArtifactStore };
  return hideOldArtifacts((holder[MEMORY_KEY] ??= new MemoryArtifactStore()), hiddenBefore(env));
}

/**
 * 기준 시각(HIDE_BEFORE) 전에 만든 결과물은 보관함 목록 · 열기 · 판 · 저장 칸 · 고치기에서 없는 것과 같다(원본은 그대로 — 지우기도 막는다).
 * 기준이 없으면 저장소 그대로. 규칙 시험: scripts/hidden-before.test.ts
 */
export function hideOldArtifacts(store: ArtifactStore, cut: Date | null): ArtifactStore {
  if (!cut) return store;
  const shownId = async (ownerHash: string, id: string) => { const found = await store.read(ownerHash, id); return !!found && visibleAt(found.summary.createdAt, cut); };
  return {
    list: (ownerHash) => store.list(ownerHash).then((rows) => rows.filter((row) => visibleAt(row.createdAt, cut))),
    read: (ownerHash, id) => store.read(ownerHash, id).then((found) => (found && visibleAt(found.summary.createdAt, cut) ? found : null)),
    version: async (ownerHash, id, version) => ((await shownId(ownerHash, id)) ? store.version(ownerHash, id, version) : null),
    create: (ownerHash, input) => store.create(ownerHash, input),
    addVersion: async (ownerHash, id, input) => ((await shownId(ownerHash, id)) ? store.addVersion(ownerHash, id, input) : null),
    remove: async (ownerHash, id) => ((await shownId(ownerHash, id)) ? store.remove(ownerHash, id) : false),
    update: async (ownerHash, id, change) => ((await shownId(ownerHash, id)) ? store.update(ownerHash, id, change) : null),
    readState: async (ownerHash, id) => ((await shownId(ownerHash, id)) ? store.readState(ownerHash, id) : null),
    writeState: async (ownerHash, id, ops) => ((await shownId(ownerHash, id)) ? store.writeState(ownerHash, id, ops) : null),
  };
}

/** 이 계정이 결과물을 쓸 수 있는가 — 스위치만 본다. 대화에 들어온 계정이면 모두(2026-12-06 사장님: 운영자만 보이던 기능은 로그인한 모든 계정에 연다 — "관련된 것을 다 연결"). operator 는 부르는 쪽 모양을 지키려고 받기만 한다 */
export const artifactsOpen = (_operator: boolean, env: Record<string, string | undefined> = process.env) => artifactsEnabled(env);

/** 대화 도구에 넘길 것 — 문을 지나지 못하면 undefined(엔진이 도구를 AI 에게 주지 않는다) */
export function talkArtifacts(input: { operator: boolean; config: LLMConfig; context: { ownerHash: string; readonly planId: string | null }; signal: AbortSignal; business(): Promise<string>; base?: ArtifactDeps["base"]; env?: Record<string, string | undefined> }): TalkArtifacts | undefined {
  if (!artifactsOpen(input.operator, input.env)) return undefined;
  const ai = aiArtifactAuthor(input.config, { signal: input.signal });
  const scoped = <T>(work: () => Promise<T>) => withUsageContext({ planId: input.context.planId ?? undefined, ownerHash: input.context.ownerHash }, work);
  // 다른 가게 일이면(친구 카페의 메뉴판) 저장된 사업의 값을 어느 작성자에게도 넘기지 않는다
  const business = async () => (input.base?.()?.otherShop ? "" : input.business());
  // 미리보기의 문서 · 미니앱은 정해진 가짜 내용 — 일감 예시를 만들 때(scripts/task-samples/serve.sh)만 운영과 같은 길로 쓴다
  const author: ArtifactAuthor = syntheticPreviewEnabled() && process.env.SYNTHETIC_ARTIFACT_AUTHOR !== "service" ? fakeArtifactAuthor : { miniapp: (ask) => scoped(() => ai.miniapp(ask)), document: (ask) => scoped(() => ai.document(ask)) };
  return { store: artifactStore(), author, image: imageEngineFrom(input.env ?? process.env, syntheticPreviewEnabled(), undefined, (ask) => scoped(() => aiSvgWriter(input.config, { signal: input.signal, business })(ask))), business, ...(input.base ? { base: input.base } : {}) };
}
