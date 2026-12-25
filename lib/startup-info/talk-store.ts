import { startupInfoAvailable } from "./config";
import { startupInfoSnapshot } from "./service";
import { supportFinderTool, supportProfileState, type SupportProfileStore } from "./talk";

/*
 * 지원사업 찾기 도구의 운영 연결 — 조건은 손님의 사업 저장 줄(plan_states jsonb 의 supportProfile 칸 · 마이그레이션 없음), 공고는 받아 둔 목록(메모리 · 보관함 — service.ts startupInfoSnapshot).
 * 도구는 스위치 + 열쇠(또는 개발 · 미리보기의 가짜 엔진)가 있을 때만 AI 에게 간다(config.ts startupInfoAvailable — 찾아보기 '창업 정보' 탭과 같은 판정).
 * 저장 모듈(plan-server-store — 서버 전용 server-only)은 부를 때 들인다 — 대화 도구 표(lib/talk/tools.ts)를 들이는 시험 · 모듈이 서버 저장소까지 끌고 오지 않게.
 * 규칙 시험: scripts/rule-support-finder.test.ts
 */
const planStore = () => import("../plan-builder/plan-server-store");
export const supportProfileStore: SupportProfileStore = {
  async load(ownerHash) {
    const state = await (await planStore()).loadPlanState(ownerHash);
    return { profile: state.supportProfile ?? {}, businessRegion: state.business.region };
  },
  async save(ownerHash, profile) {
    try { await (await planStore()).saveSupportProfile(ownerHash, profile); return true; } catch { return false; }
  },
};

export const SUPPORT_TOOLS = [supportFinderTool({ available: () => startupInfoAvailable(), snapshot: () => startupInfoSnapshot(), profiles: supportProfileStore })];

/** 대화 상태 덩어리의 조건 줄 — 도구가 꺼져 있거나 저장된 조건이 없으면 빈 글. 읽기에 실패해도 빈 글(대화는 이어진다) */
export async function supportStateLine(ownerHash: string): Promise<string> {
  if (!startupInfoAvailable()) return "";
  const loaded = await supportProfileStore.load(ownerHash).catch(() => null);
  return loaded ? supportProfileState(loaded.profile, loaded.businessRegion) : "";
}
