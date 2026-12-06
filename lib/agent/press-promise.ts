import { IRREVERSIBLE_TABLE, type IrreversibleKind } from "./run/guard";
import { SITE_POLICIES } from "./run/site-policy";

/*
 * '누가 누르나' 약속 — 손님에게 하는 말(대화 지침 · start_work 설명 · 첫 대화 안내)은 되돌리기 어려운 상태 변경 표(run/guard.ts IRREVERSIBLE_TABLE)에서 만든다.
 *   tier hand   손님이 화면에서 직접 누른다 — AI 는 그 앞에서 멈추고, 승인해도 누르지 않는다(결제 · 송금 · 탈퇴 · 서명 · 발행)
 *   tier press  승인 카드로 여쭤본 뒤 AI 가 그 단추 하나만 누른다(최종 제출 · 신청 · 삭제 · 예약 · 담기 · 보내기 · 동의 — 승인한 값 그대로일 때만, run/approved-values.ts)
 *   손님이 모두 누르는 사이트  run/site-policy.ts 에서 pressAfterApproval: false 인 곳(정부 사이트)
 * 표(누가 누르는지)는 여기서 바꾸지 않는다 — 표가 바뀌면 문장이 따라 바뀐다. 2026-12-06 운영: AI 가 "제출은 승인을 받은 뒤에만 할게요"라고 했는데
 *   실제로는 제출 단추를 손님에게 넘겼다(지침의 "Never submit, pay … without their approval" 이 그 말을 낳았다).
 * 그 밖에 표와 다른 약속이 있는지는 promiseConflicts 가 본다 — 규칙 시험 scripts/press-promise.test.ts 가 지침 · 도구 · 첫 대화 · 자율 단계 문구를 모두 돌린다.
 */

/** 표의 종류마다 부르는 이름 — 표에 줄을 더하면 여기에도(시험이 본다) */
export const PRESS_NAMES: Readonly<Record<IrreversibleKind, { ko: string; en: string }>> = {
  pay: { ko: "결제", en: "pay or buy" },
  transfer: { ko: "송금", en: "transfer money" },
  leave: { ko: "탈퇴 · 해지", en: "close an account or unsubscribe" },
  sign: { ko: "서명 · 발행", en: "sign or issue (e-contracts, tax invoices)" },
  final: { ko: "제출", en: "final submit" },
  apply: { ko: "신청", en: "apply" },
  delete: { ko: "삭제", en: "delete" },
  book: { ko: "예약", en: "book" },
  cart: { ko: "담기", en: "add to cart" },
  send: { ko: "보내기", en: "send or post" },
  agree: { ko: "동의", en: "agree" },
};

const kinds = (tier: "hand" | "press") => IRREVERSIBLE_TABLE.filter((row) => row.tier === tier).map((row) => row.kind);
const enList = (tier: "hand" | "press") => kinds(tier).map((kind) => `${PRESS_NAMES[kind].en} (${PRESS_NAMES[kind].ko})`).join(", ");
const koList = (tier: "hand" | "press") => kinds(tier).map((kind) => PRESS_NAMES[kind].ko).join(" · ");
const handSites = () => SITE_POLICIES.filter((item) => !item.policy.pressAfterApproval).map((item) => item.suffix).join(", ");

/** AI 에게 가는 한 덩어리(영어 지침) — 대화 지침의 일 맡기기 줄 · start_work 설명이 이것을 쓴다 */
export function pressPromiseRule(): string {
  return `Who presses a button that is hard to undo is fixed by 오늘창업, and what you promise must match it. The founder presses these themselves on the screen - you stop right before them and never press them, not even after approval: ${enList("hand")}. You press these only after the founder approves them on an approval card: ${enList("press")}. On sites ending in ${handSites()} (government sites) the founder presses every one of them. So never promise to do a founder-pressed one "after approval" or "with approval": say you stop before it and that they press it (for example "결제 앞에서 멈출게요. 결제는 직접 눌러 주세요.").`;
}

/** 손님에게 보이는 한 줄(첫 대화 안내) */
export function pressPromiseKo(): string {
  return `${koList("hand")}은 직접 누르시게 그 앞에서 멈추고, ${koList("press")}는 먼저 여쭤본 뒤 제가 눌러요.`;
}

/*
 * 표와 다른 약속 찾기 — 만든 두 문장은 빼고, 남은 글을 마디(문장 · ';' · ' - ' · ', and' · '고,' …)로 나눠 본다.
 *   hand 줄의 낱말(표의 words) + 승인 · 여쭤 · 물어 = 'AI 가 승인 뒤 한다'는 약속 → 다르다
 *   press 줄의 낱말 + '손님이 직접 누른다' = 반대 약속 → 다르다
 * 낱말은 표의 words 를 그대로 쓴다(표에 낱말을 더하면 검사도 넓어진다).
 */
const APPROVAL = /approv|permission|승인|허락|허가|여쭤|여쭙|물어|묻고|묻는|확인\s*받|확인을\s*받/i;
const FOUNDER_PRESSES = /founder'?s?\s+(?:to\s+)?press|pressed\s+by\s+the\s+founder|presses\s+(?:it|them|these)\s+themselves|직접\s*(?:누르|눌러)|손님이\s*누르/i;
const CLAUSE = /(?<=[.!?。])\s+|\n+|;|\s-\s|—|,\s*(?:and|but|while|so)\s|(?:고|며|지만|는데),\s/;

export function promiseConflicts(text: string): string[] {
  let rest = text;
  for (const own of [pressPromiseRule(), pressPromiseKo()]) rest = rest.split(own).join(" ");
  const handRows = IRREVERSIBLE_TABLE.filter((row) => row.tier === "hand"), pressRows = IRREVERSIBLE_TABLE.filter((row) => row.tier === "press");
  return rest.split(CLAUSE).map((clause) => clause.trim()).filter(Boolean).filter((clause) =>
    (APPROVAL.test(clause) && handRows.some((row) => row.words.test(clause)))
    || (FOUNDER_PRESSES.test(clause) && pressRows.some((row) => row.words.test(clause))));
}
