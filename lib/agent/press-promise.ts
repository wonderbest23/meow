import { IRREVERSIBLE_TABLE, type IrreversibleKind } from "./run/guard";
import { SITE_POLICIES, sitePolicy } from "./run/site-policy";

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
  return `Who presses a button that is hard to undo is fixed by 오늘창업, and what you promise must match it. The founder presses these themselves on the screen - you stop right before them and never press them, not even after approval: ${enList("hand")}. You press these only after the founder approves them on an approval card: ${enList("press")}. On sites ending in ${handSites()} (government sites) the founder presses every one of them. So never promise to do a founder-pressed one "after approval" or "with approval": say you stop before it and that they press it (for example "결제 앞에서 멈출게요. 결제는 직접 눌러 주세요."). Say any of this only in a turn where the founder asks you to do such a step or a work card is on screen; when they only ask a question about one (for example whether a tax invoice can be issued), answer the question and say nothing about who presses it or where you stop.`;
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

/* ── 손님이 읽는 '누가 누르나' 문구 — 화면 · 안내 글도 표에서 만든다(규칙 시험 scripts/press-claims-match-table.test.ts) ── */

/** 표의 hand 줄 이름(한국어) — "결제 · 송금 · 탈퇴 · 해지 · 서명 · 발행" */
export const handNamesKo = (): string => koList("hand");
/** 모두 손님이 누르는 사이트인가(정부 사이트 — run/site-policy.ts pressAfterApproval: false) */
export const founderPressesAll = (url: string): boolean => !sitePolicy(url).pressAfterApproval;
/** 일 목록 화면 머리 한 줄 — 인증 + 표의 hand 줄은 늘 손님이, 정부 사이트는 제출까지 손님이(site-policy) */
export const pressBoardLineKo = (): string => `인증 · ${handNamesKo()}은 늘 직접 누르세요. 정부 사이트에서는 제출도 직접 눌러요.`;
/** 한 사이트의 일 화면 아래 한 줄 — 정부 사이트면 제출까지, 아니면 표의 hand 줄만 손님이 직접 */
export const sitePressLineKo = (site: { url: string }, name: string): string => (founderPressesAll(site.url) ? govSiteLine(name) : `${handNamesKo()}은 ${name}에서 직접 누르셔야 해요`);
const govSiteLine = (name: string) => /* 정부 사이트의 한 줄 — 제출까지 손님이 */ `제출은 ${name}에서 직접 누르셔야 해요`;

/** 정부 사이트(모두 손님이 누르는 곳)를 말하는 마디인가 — 이름은 site-policy 표의 까닭 글에서(띄어쓰기 무시) */
const GOV_NAMES = [...new Set(["정부사이트", "governmentsite", ...SITE_POLICIES.filter((item) => !item.policy.pressAfterApproval).flatMap((item) => [item.suffix, ...item.why.split(/[()·…,]/)])]
  .map((name) => name.replace(/\s+/g, "").toLowerCase()).filter((name) => name.length >= 2))];
export const govClause = (clause: string): boolean => { const flat = clause.replace(/\s+/g, "").toLowerCase(); return GOV_NAMES.some((name) => flat.includes(name)); };
/** 옛 정책(press 줄도 손님이)의 말 모양 — '…은 직접.' · '… 몫' · '…이 누름 · 한다' 꼴(주어는 손님 · 사람 · 사장님 · 본인) */
const OLD_FOUNDER = /직접\s*(?:누르|눌러|[.)]|$)|(?:손님|사람|사장님|본인|founder)\s*(?:의\s*)?몫|(?:손님|사람|사장님|본인)\s*(?:이|께서)\s*(?:직접|누르|누름|눌러|한다|해요|합니다)|always the founder'?s|founder'?s to press/i;
/** 옛 정책 말을 볼 때의 마디 — 문장 · 쉼표로 나누고 줄표로는 나누지 않는다(걸음 글 뒤에 줄표로 붙는 '누가' 꼬리표를 걸음과 한 마디로 본다) */
const OLD_CLAUSE = /(?<=[.!?。])\s+|\n+|;|,\s/;
/**
 * 손님이 읽는 글 · 안내의 '누가 누르나'가 표와 다른 마디 — promiseConflicts(지침 검사)에 옛 정책 말 모양을 더하고, 정부 사이트를 말하는 마디는 뺀다(그곳은 제출도 손님이 — site-policy).
 * site: 그 글이 한 사이트의 일이면 그 주소 — 정부 사이트면 '제출은 직접'이 맞는 말이다
 */
export function pressClaimConflicts(text: string, site?: string): string[] {
  const own = site && founderPressesAll(site) ? promiseConflicts(text).filter((clause) => !OLD_FOUNDER.test(clause) && !FOUNDER_PRESSES.test(clause)) : promiseConflicts(text);
  return [...new Set([...own, ...oldPolicyClaims(text, site)])].filter((clause) => !govClause(clause));
}
/** 옛 정책(press 줄도 손님이 누른다)의 말만 — 저장소 전체 검사가 쓴다. 정부 사이트 일 · 정부 사이트 마디는 맞는 말이라 뺀다 */
export function oldPolicyClaims(text: string, site?: string): string[] {
  if (site && founderPressesAll(site)) return [];
  const pressRows = IRREVERSIBLE_TABLE.filter((row) => row.tier === "press");
  // 따옴표 · 꺾쇠로 묶은 단추 이름은 단추 하나 — hand 낱말이 하나라도 섞였으면 그 단추 전체가 hand 다(guard.ts HAND_BUTTON 과 같은 판정)
  const handLabel = (label: string) => IRREVERSIBLE_TABLE.some((row) => row.tier === "hand" && row.words.test(label));
  const unquote = (clause: string) => clause.replace(/'([^']+)'|\[([^\]]+)\]/g, (whole, a?: string, b?: string) => (handLabel(a ?? b ?? "") ? " " : whole));
  return text.split(OLD_CLAUSE).map((clause) => clause.trim()).filter(Boolean).filter((clause) => OLD_FOUNDER.test(clause) && pressRows.some((row) => row.words.test(unquote(clause))) && !govClause(clause));
}

export function promiseConflicts(text: string): string[] {
  let rest = text;
  for (const own of [pressPromiseRule(), pressPromiseKo()]) rest = rest.split(own).join(" ");
  const handRows = IRREVERSIBLE_TABLE.filter((row) => row.tier === "hand"), pressRows = IRREVERSIBLE_TABLE.filter((row) => row.tier === "press");
  return rest.split(CLAUSE).map((clause) => clause.trim()).filter(Boolean).filter((clause) =>
    (APPROVAL.test(clause) && handRows.some((row) => row.words.test(clause)))
    || (FOUNDER_PRESSES.test(clause) && pressRows.some((row) => row.words.test(clause))));
}
