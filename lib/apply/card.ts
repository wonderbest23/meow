import { APPLY_TITLE } from "./copy";
import { cleanPrefill } from "./domain";
import { isApplyKind, type ApplyKind } from "./fields";

/*
 * 신청 카드(kind "apply")의 모양 · 저장 · 기록 한 곳 — 공유 파일(protocol · storage · TalkCards)에는 이 함수를 부르는 한 줄씩만.
 *   prefill  대화에서 채운 칸(표의 대화 칸 · 검사 통과한 값만). 이름 · 휴대폰 · 이메일은 카드에 없다
 *   상태     카드에 적지 않는다 — 열 때마다 서버(/api/apply?card=)에 묻는다(서버가 정본 · 이 기기 기록이 지워져도 그대로)
 *   기록     AI 에게 다시 보내는 줄에는 종류만(값 없음)
 */
/** 카드 글은 제목 · 칸 · 단추뿐 — '대화에서 들은 내용을 채워 뒀어요. 확인만 해 주세요.' 줄은 칸이 이미 보여 주는 것을 되풀이해 뺐다(2026-12-11 · data/talk/card-text.json) */
export type TalkApplyCard = { kind: "apply"; id: string; apply: ApplyKind; title: string; line: ""; prefill: Record<string, string> };

export function applyCard(id: string, kind: ApplyKind, prefill: Record<string, string>): TalkApplyCard {
  return { kind: "apply", id, apply: kind, title: APPLY_TITLE[kind], line: "", prefill };
}

/** 저장 · 불러오기 때 다시 거른다 — 날짜 칸(시작일)은 대화 칸이 아니라 시계와 상관없다 */
export function cleanApplyCard(card: Record<string, unknown>): TalkApplyCard | null {
  if (card.kind !== "apply" || typeof card.id !== "string" || !/^[A-Za-z0-9_-]{6,120}$/.test(card.id) || !isApplyKind(card.apply)) return null;
  return applyCard(card.id, card.apply, cleanPrefill(card.apply, card.prefill, new Date()));
}

export const applyHistory = (card: TalkApplyCard) => `(신청 카드: ${APPLY_TITLE[card.apply]} — 손님이 신청서에서 확인하고 직접 신청한다. 값은 싣지 않음)`;
