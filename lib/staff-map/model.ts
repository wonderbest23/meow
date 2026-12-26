import { priceFor } from "../llm/cost";
import { modelFor } from "../llm/models";
import { STAFF_MAP_LIMITS, type StaffMapLimits } from "./config";

// config.ts 가 아니라 여기 있는 까닭: 일 지도 화면이 config.ts 를 가져다 써서, 요금표가 손님 화면에 실리지 않게 나눈다(규칙 시험 rule-model-map).
/** 분류 모델 — 요금표(lib/llm/cost.ts)에 있는 것만(사용량 · 비용 상한이 센다) */
export const STAFF_MAP_MODEL = modelFor("staffMap");

/**
 * 한 번 훑기의 AI 비용 상한(원) — 상한 값만으로 계산한다(실제는 이보다 적다).
 * 입력 = 지시문 + 묶음마다(설명 줄 + 대표 자료 글자) · 한국어 한 글자를 토큰 하나로 넉넉히 잡는다. 답 = 상한 토큰 전부.
 */
export function staffMapCostCeiling(limits: StaffMapLimits = STAFF_MAP_LIMITS, krwPerUsd = 1400) {
  const price = priceFor(STAFF_MAP_MODEL)?.price;
  if (!price) return null;
  const inputPerCall = limits.systemCharsMax + limits.clustersPerCall * (limits.clusterMetaChars + limits.samplesPerCluster * limits.sampleChars);
  const usdPerCall = (inputPerCall * price.input + limits.aiOutputTokens * price.output) / 1_000_000;
  return { calls: limits.aiCallsMax, inputPerCall, usdPerCall, usd: usdPerCall * limits.aiCallsMax, krw: Math.ceil(usdPerCall * limits.aiCallsMax * krwPerUsd) };
}
