import raw from "../../data/providers/region-tree.json";
import { cleanRegionBenefit, type RegionBenefit } from "../facts/zones";

/*
 * 지역 고르기 카드(kind "region") — 동네에서 찾는 일(서비스 표의 regional · 전국 줄 페이지 없음)인데 손님 지역을 어디서도 모를 때,
 * 찾기 전에 지역을 묻는 한 줄(data/providers/services.json askRegion) 아래에 놓는 카드. 2026-12-22 사장님(운영 캡처): "소호오피스를 찾을 때 지역을 고르게 해 줘야 하는 거 아니야?"
 *   모양   시도 칩 17개(표 순서) → 누르면 그 시도의 시군구 목록이 시트로(맨 위 '○○ 전체') → 줄을 누르면 그 글이 손님 말로 간다(보기 칩과 같은 onSay 길 · 저장 단추 없음 — 누르면 곧바로)
 *          시군구가 없는 시도(세종)는 칩을 누르면 곧바로 간다
 *   보내는 글  '서울 마포구' · '서울 전체' · '세종' — 이 글은 손님이 친 말과 같은 길(lib/providers/region.ts regionInLine)로 다시 읽혀 그 지역이 된다.
 *          카드가 보낼 수 있는 모든 글이 같은 지역으로 읽히는지는 시험이 전부 본다(scripts/rule-region-pick.test.ts 2 — '보이는 것은 누르면 그대로')
 *   살아 있는 카드  그 카드 뒤에 손님 말이 없는 마지막 한 장만. 손님이 고르거나 다른 말을 하면 카드는 그리지 않는다(물음 말풍선 · 손님 답 말풍선이 이미 말한다 — 같은 말을 두 번 보이지 않는다)
 *   표     data/providers/region-tree.json(lib/korea-emd.json 에서 뽑음 — 시험이 원본과 같은지 본다). 낱말을 손으로 늘리지 않는다
 *   혜택   사업장 주소를 고르는 일(서비스 표 address — 사무실)이면 주소지별 세금 감면율을 함께 싣는다(benefit — 서버가 세금 표에서 계산 · lib/facts/benefits.ts regionBenefit):
 *          카드 아래 한 줄 · 창 맨 위 한 줄 · 줄마다 꼬리표. 2026-12-22 사장님: "사업자를 어디에 내야에 따라 … 디테일하게 우리가 알려줘야". 규칙 시험: scripts/rule-benefit-attach.test.ts
 * 공유 파일(protocol · storage · TalkCards)에는 이 파일의 함수를 부르는 한 줄씩만. 규칙 시험: scripts/rule-region-pick.test.ts
 */
export type TalkRegionCard = { kind: "region"; id: string; title: string; line: ""; /** 주소지별 혜택(있을 때만) */ benefit?: RegionBenefit };
/** 카드 이름 — 화면에는 칩만 보이고(물음은 바로 위 말풍선) 이 이름은 낭독기 · 기록이 쓴다 */
export const REGION_CARD_TITLE = "지역 고르기";
/** 시도 전체를 고른 글의 끝말 — 가격 글의 '서울 전체'(시도로 넓힌 카드 제목)와 같은 말 */
export const REGION_WHOLE = "전체";

const TABLE = raw as { tree: Record<string, string[]> };
/** 시도(표 순서) → 그 시도의 시 · 군 · 구(가나다순) */
export const REGION_TREE: ReadonlyArray<{ sido: string; units: readonly string[] }> = Object.entries(TABLE.tree).map(([sido, units]) => ({ sido, units }));
/** 시도 이름(표 순서) */
export const REGION_SIDOS: readonly string[] = REGION_TREE.map((item) => item.sido);

export const regionCard = (id: string, benefit?: RegionBenefit): TalkRegionCard => ({ kind: "region", id, title: REGION_CARD_TITLE, line: "", ...(benefit ? { benefit } : {}) });

/** 저장소 · 서버 답 → 카드(거른 값만). 모양이 틀리면 null. 혜택은 모양이 맞을 때만 남긴다(틀리면 혜택 없이 그린다) */
export function cleanRegionCard(value: unknown): TalkRegionCard | null {
  const card = (value ?? {}) as Record<string, unknown>;
  return card.kind === "region" && typeof card.id === "string" && /^[A-Za-z0-9_-]{6,120}$/.test(card.id) ? regionCard(card.id, cleanRegionBenefit(card.benefit)) : null;
}

/** AI 에게 다시 보내는 기록 한 줄 — 손님이 고른 지역은 바로 다음 손님 말에 있다 */
export const regionHistory = () => "(지역 고르기 카드를 보여 줬다 — 손님이 고르면 그 지역이 다음 손님 말로 온다)";

/** 고른 것 → 손님 말 — 시군구면 '시도 시군구', 시도 전체면 '시도 전체'(시군구가 없는 시도는 시도 이름만) */
export function regionPickSaid(sido: string, unit?: string): string {
  if (unit) return `${sido} ${unit}`;
  return REGION_TREE.find((item) => item.sido === sido)?.units.length ? `${sido} ${REGION_WHOLE}` : sido;
}

/** 카드가 보낼 수 있는 모든 것 — 시도마다 전체 하나 + 시군구마다 하나 */
export function regionPicks(): Array<{ sido: string; unit?: string; said: string }> {
  return REGION_TREE.flatMap(({ sido, units }) => [{ sido, said: regionPickSaid(sido) }, ...units.map((unit) => ({ sido, unit, said: regionPickSaid(sido, unit) }))]);
}

/** 살아 있는 지역 카드의 id — 뒤에 손님 말이 없는 마지막 한 장. 없으면 null */
export function liveRegionCard(messages: ReadonlyArray<{ role: string; cards?: ReadonlyArray<{ kind: string; id: string }> }>): string | null {
  for (let at = messages.length - 1; at >= 0; at--) {
    const message = messages[at]!;
    if (message.role === "user") return null;
    const card = [...(message.cards ?? [])].reverse().find((item) => item.kind === "region");
    if (card) return card.id;
  }
  return null;
}
