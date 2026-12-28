/*
 * 옛 방식으로 쓴 계획서 넷 — 손님에게는 보이지 않는다(2026-12-29 예시에서 뺐다. 까닭은 lib/plan-builder/sample-id.ts).
 * 그때 만든 손님의 계획서도 이런 모양이라, 문서를 그리는 시험이 지금 예시와 함께 읽는다.
 */
import { FLOWER_ANSWERS } from "../lib/plan-builder/sample-answers-flower";
import { SAMPLE_ANSWERS as COFFEE_ANSWERS } from "../lib/plan-builder/sample-answers";
import type { SampleDoc } from "../lib/plan-builder/samples";
import { SAMPLE as COFFEE } from "../lib/plan-builder/samples/coffee";
import { SAMPLE as FLOWER_FM } from "../lib/plan-builder/samples/flower-fm";
import { SAMPLE as FLOWER_PSST } from "../lib/plan-builder/samples/flower-psst";
import { SAMPLE as PILATES, SAMPLE_ANSWERS as PILATES_ANSWERS } from "../lib/plan-builder/samples/pilates";

export const OLD_PLAN_DOCS = ([[PILATES, "수업·예약", PILATES_ANSWERS], [COFFEE, "카페·음식점", COFFEE_ANSWERS], [FLOWER_PSST, "매장·소매", FLOWER_ANSWERS], [FLOWER_FM, "매장·소매", FLOWER_ANSWERS]] as const)
  .map(([doc, industry, answers]) => ({ id: doc.id, title: doc.title, planType: doc.planType, sections: doc.sections, industry, answers })) as unknown as SampleDoc[];
