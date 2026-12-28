import type { ApprovalPair } from "./approval";
import type { AgentAction, HistoryItem, Observation, ScreenElement } from "./types";

/*
 * 결제 지킴이 — 결제 전 승인 · 금액 기록 · 금액 다름 다시 묻기 · 팁은 손님 몫 · 상품 · 시간 바뀜 · 맡긴 내용은 다시 안 묻기 · 결제 뒤 확인 · 재결제 막기 · 같은 오류 두 번 멈춤.
 * 근거: 저장소 밖 명세 03 「결제 전 승인」(참고 앱 웹 도움말 tasks/confirm-before-payment · faq)와 R22, 승인 카드 모양은 09 5-1 · 10 12-9 실측
 *   (왼쪽 썸네일 + 오른쪽 이름–값 4쌍, 마지막 쌍 = 상태). 썸네일은 기존 승인 카드 부품이 화면 그림으로 붙이고, 이 파일은 이름–값 세 쌍(상품 · 합계 · 예약 조건)만 만든다
 *   — 네 번째 쌍 '상태'는 기존 부품(approval.ts approvalStatusPair)이 붙인다.
 *   대입: 예약 조건이 없는 결제의 세 번째 쌍 → 금액이 바뀐 경우 '달라진 금액'(12-9 실측 카드의 이름–값 한 쌍 틀 그대로).
 *
 * 이 파일은 순수 함수와 상태 하나(PaymentGuard)뿐이다 — 브라우저 · 네트워크 · 시계를 쓰지 않는다. 엔진(runner.ts)은 스위치(AGENT_PAYMENT_GUARD=1)가 켜졌을 때만 짧게 잇는다.
 * 지키는 것(scripts/agent-payment-guard.test.ts):
 *   1) 결제 버튼 앞에서는 상품 · 합계 · 예약 조건을 승인 카드로 묻고, 승인한 내용을 기록한다
 *   2) 결제 화면 금액이 승인 금액과 다르면(크든 작든, 1원이라도) 차이를 먼저 보여 주고 다시 묻는다 — "6,000원 늘었어요"
 *   3) 팁처럼 얼마를 더 낼지는 손님 몫 — 에이전트는 팁 칸을 누르거나 채우지 않는다(손님이 보기에서 고른 값만). 팁 칸이 보이면 '맡긴 내용'이어도 카드로 묻는다
 *   4) 상품 · 시간이 바뀌면 다시 묻는다
 *   5) 무엇을 얼마에 살지 정해 맡겼으면(목표 문장에 상품과 금액) 화면이 그와 같을 때 승인 카드를 다시 띄우지 않는다 — 그래도 결제 버튼은 손님이 누른다
 *   6) 결제 뒤 확인 번호(주문 · 예약 · 승인 번호)를 확인한다 — 결제 버튼을 넘기기 직전 화면(글 · 주소)을 찍어 두고, 그 화면에 없던 완료 글 · 확인 번호만 증거로 친다
 *      (결제 화면에는 결제 전에도 '결제 완료 후 취소 불가' · 미리 매긴 '주문번호'가 있다). 화면이 끊기거나 확인이 안 되면 결제 버튼을 다시 누르게 하지 않고 결제됐는지 먼저 확인한다
 *   7) 오류 글만으로 '결제 안 됨'이라 하지 않는다 — '모름 → 주문 내역 먼저 확인'(내역 없음을 본 뒤에만 다시). 같은 결제 오류가 두 번이면 멈춘다
 */

/** 켜는 값은 '1' 하나 — 기본 꺼짐. 작업 서버 자체가 운영자 계정에게만 열려 있다(lib/agent/remote/service.ts NOT_OPEN) */
export const PAYMENT_GUARD_ENV = "AGENT_PAYMENT_GUARD";
export const readPaymentSwitch = (env: Record<string, string | undefined>): boolean => env[PAYMENT_GUARD_ENV] === "1";

/** 결제 화면에서 읽은 것 */
export type PaymentScreen = {
  /** 합계(원) — 못 읽었으면 null */
  total: number | null;
  /** 상품 이름(보이는 그대로, 짧게) */
  items: string[];
  /** 예약 조건(날짜 · 시간) — 없으면 null */
  time: string | null;
  /** 팁 · 수수료처럼 합계에 붙은 줄(이름 금액) — 차이를 설명할 때만 */
  extras: string[];
  /** 손님이 정해야 하는 팁 칸이 있는가 */
  tipChoice: boolean;
  /** 결제 뒤 확인 번호 · 완료 글 · 오류 글 · '내역 없음' 글 */
  confirmation: string | null;
  completed: boolean;
  error: string | null;
  noRecord: boolean;
};
/** 승인 카드에 보인 내용 = 손님이 동의한 내용 */
export type PaymentSnapshot = { total: number | null; items: string[]; time: string | null };
/** 목표 문장에서 읽은 '무엇을 얼마에' — 둘 다 있을 때만 */
export type PaymentPreset = { amount: number; cap: boolean; goal: string };

export const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
const one = (text: string) => text.replace(/\s+/g, " ").trim();
const cut = (text: string, max: number) => { const line = one(text); return line.length > max ? `${line.slice(0, max - 1)}…` : line; };

/** 글 속 금액 하나 → 원. '31,000원' · '₩31,000' · '3만 1천원' · '25000 원' */
export function parseWon(text: string): number | null {
  const man = text.match(/(\d+)\s*만\s*(?:(\d+)\s*천)?\s*원/);
  if (man) return Number(man[1]) * 10_000 + Number(man[2] ?? 0) * 1_000;
  const plain = text.match(/₩\s*([\d,]+)|([\d,]+)\s*원/);
  const digits = (plain?.[1] ?? plain?.[2] ?? "").replace(/,/g, "");
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
}

/** 합계 이름 — 앞의 것일수록 '최종'에 가깝다 */
const TOTAL_WORDS: RegExp[] = [/최종\s*결제\s*금액|최종\s*금액|총\s*결제\s*금액|결제\s*예정\s*금액|amount\s*due|grand\s*total/i, /결제\s*금액|총\s*금액|총액|합계|total/i];
const ITEM_WORDS = /^(?:주문\s*)?(?:상품명?|품목|메뉴|item|product)\s*[:：]?\s*(?!\s*(?:금액|가격|합계|수량|price|amount|total))(.+)$/i;
const TIME_WORDS = /^(?:예약\s*(?:일시|시간|날짜)|방문\s*(?:일시|시간)|이용\s*(?:일시|시간)|픽업\s*시간|배송\s*(?:예정\s*)?일|일시)\s*[:：]?\s*(.+)$/;
/** 손님이 정하는 팁(배달팁 · 수수료는 가게가 정한 값이라 아니다) */
const TIP_WORDS = /(?<!배달\s?)팁|\btip\b|gratuity|봉사료/i;
const EXTRA_WORDS = /^(배달\s*팁|팁|봉사료|수수료|서비스\s*요금|배송비|tip|fee|service\s*charge)\s*[:：]?\s*/i;
const CONFIRM_WORDS = /(?:주문|확인|예약|승인|결제)\s*번호\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,23})|(?:order|confirmation)\s*(?:no\.?|number|code|#)\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,23})/i;
/** 완료 글 — 조건 · 안내 말('결제 완료 후 취소 불가' · '주문 완료 시 문자 발송')은 완료가 아니다 */
const DONE_WORDS = /(?:결제\s*(?:가\s*)?완료|주문\s*(?:이\s*)?완료|예약\s*(?:이\s*)?(?:완료|확정))(?!\s*(?:후|시|뒤|전|이후|되면|하면|되시면|하시면|까지))|payment\s*(?:successful|complete)(?!\s*(?:after|when|before))|thank\s*you\s*for\s*your\s*order/i;
const ERROR_WORDS = /결제\s*(?:에\s*)?(?:실패|오류|에러)|결제가\s*(?:실패|취소)|승인\s*(?:거절|실패)|오류가\s*발생|payment\s*(?:failed|declined|error)|card\s*declined/i;
const NO_RECORD_WORDS = /(?:주문|결제|예약)\s*내역이\s*없|no\s*(?:orders|payments)\s*(?:yet|found)/i;

/** 결제 버튼을 넘기기 직전 · 돌려받은 화면 — 글과 주소 */
export type PaymentPage = { text: string; url: string };
const pageLines = (text: string) => text.split(/\n|(?<=원)\s{2,}/).map(one).filter(Boolean);
const confirmNumbers = (text: string) => [...text.matchAll(new RegExp(CONFIRM_WORDS.source, "gi"))].map((hit) => (hit[1] ?? hit[2] ?? "").toUpperCase()).filter(Boolean);

/**
 * 넘기기 전 화면에 없던 결제 증거만 — 완료 글은 그 화면에 없던 줄, 확인 번호는 그 화면에 없던 번호.
 * 결제 전 화면에 이미 있던 '결제 완료 후 취소 불가' · 미리 매긴 '주문번호 …'는 증거가 아니다(그대로면 '모름 → 내역 먼저')
 */
export function freshProof(before: PaymentPage, after: PaymentPage): { completed: boolean; confirmation: string | null } {
  const seen = new Set(pageLines(before.text));
  const seenNumbers = new Set(confirmNumbers(before.text));
  const unchanged = before.url === after.url && one(before.text) === one(after.text);
  if (unchanged) return { completed: false, confirmation: null };
  return {
    completed: pageLines(after.text).some((line) => DONE_WORDS.test(line) && !seen.has(line)),
    confirmation: confirmNumbers(after.text).find((number) => !seenNumbers.has(number)) ?? null,
  };
}

/** 날짜 · 시간을 사람 말로 — '2026-12-24 19:00' 처럼 숫자만인 모양은 '12월 24일 19:00'(숫자 덩어리는 승인 카드가 민감한 값으로 보고 지운다) */
export function tidyTime(raw: string): string {
  const text = one(raw);
  const iso = text.match(/^(?:\d{4}[-./])?(\d{1,2})[-./](\d{1,2})(?:\s+(\d{1,2}:\d{2}))?/);
  if (iso) return `${Number(iso[1])}월 ${Number(iso[2])}일${iso[3] ? ` ${iso[3]}` : ""}`;
  return cut(text, 30);
}

/** 결제 화면 읽기 — 드라이버가 읽은 글과 요소에서 */
export function readPaymentScreen(observation: Pick<Observation, "text" | "elements">): PaymentScreen {
  const text = observation.text ?? "";
  const lines = pageLines(text);
  let total: number | null = null;
  for (const words of TOTAL_WORDS) {
    // 같은 이름이 여러 번이면 마지막 것(화면 아래의 최종 합계)
    const found = lines.filter((line) => words.test(line)).map((line) => parseWon(line.replace(words, " ").replace(/^.*?(?=[₩\d])/, ""))).filter((value): value is number => value !== null);
    if (found.length) { total = found[found.length - 1]; break; }
  }
  const items = [...new Set(lines.map((line) => line.match(ITEM_WORDS)?.[1]).filter((item): item is string => Boolean(item)).map((item) => cut(item.replace(/\s*[₩\d,]+\s*원?\s*$/, ""), 30)).filter(Boolean))].slice(0, 3);
  const timeLine = lines.map((line) => line.match(TIME_WORDS)?.[1]).find(Boolean);
  const extras = lines.filter((line) => EXTRA_WORDS.test(line) && parseWon(line) !== null).map((line) => cut(line.replace(/\s*[:：]\s*/, " "), 24)).slice(0, 3);
  const tipChoice = (observation.elements ?? []).some((el) => tipElement(el));
  const confirm = text.match(CONFIRM_WORDS);
  const error = lines.find((line) => ERROR_WORDS.test(line));
  return {
    total, items, time: timeLine ? tidyTime(timeLine) : null, extras, tipChoice,
    confirmation: confirm ? (confirm[1] ?? confirm[2] ?? "").toUpperCase() : null,
    completed: DONE_WORDS.test(text), error: error ? cut(error, 60) : null, noRecord: NO_RECORD_WORDS.test(text),
  };
}

/** 손님이 얼마를 더 낼지 정하는 칸 · 보기(팁) — 배달팁 · 수수료 같은 가게 몫은 아니다 */
export function tipElement(el: ScreenElement | null | undefined): boolean {
  if (!el || !["input", "select", "button", "other"].includes(el.kind)) return false;
  return TIP_WORDS.test(`${el.label} ${el.name ?? ""}`) && !/배달\s*팁/.test(el.label);
}

/**
 * 팁 칸을 건드리는 걸음인가 — 손님이 보기에서 고른 값(지난 일의 '골랐어요')과 같은 글이면 된다. 아니면 막을 까닭(두뇌에게 가는 영어 한 줄)
 */
export function tipBlock(action: AgentAction, observation: Observation, history: readonly HistoryItem[]): string | null {
  const els = observation.elements ?? [];
  const at = (x: number, y: number) => els.find((el) => x >= el.rect.x && x <= el.rect.x + el.rect.w && y >= el.rect.y && y <= el.rect.y + el.rect.h) ?? null;
  const target = action.kind === "click" || action.kind === "select" ? at(action.x, action.y) : action.kind === "type" && observation.focused != null ? els[observation.focused] ?? null : null;
  if (!tipElement(target)) return null;
  const said = action.kind === "select" ? action.option : action.kind === "type" ? action.text : target!.label;
  const chose = history.some((item) => item.by === "customer" && item.said === "chose" && one(item.option).includes(one(said)) && one(said).length > 0);
  return chose ? null : "how much tip to add is the customer's choice - do not set it yourself; ask the customer with ask_choice (for example the amounts on screen and 'no tip') and use only the option they pick";
}

/** 목표 문장의 '무엇을 얼마에' — 금액('25,000원에' · '3만원까지')과 사는 말이 함께 있을 때만. 까지 · 이하 · 이내 · 넘지 = 상한 */
export function presetFromGoal(goal: string): PaymentPreset | null {
  const text = one(goal);
  if (!/사\s*(줘|주세요|다\s*줘)|구매|주문|결제|예약|예매|buy|order|pay/i.test(text)) return null;
  const hit = text.match(/((?:\d+\s*만\s*(?:\d+\s*천)?|[\d,]+)\s*원)\s*(에|으로|까지|이하|이내|안에서|넘지)/);
  const amount = hit ? parseWon(hit[1]) : null;
  if (!hit || amount === null || amount <= 0) return null;
  // 금액만 있고 무엇을 살지가 없으면 맡긴 것이 아니다 — 금액 · 사는 말을 뺀 낱말이 남아야 한다
  const rest = text.replace(hit[0], " ").replace(/사\s*(줘|주세요|다\s*줘)|구매|주문|결제|예약|예매|해\s*(줘|주세요)|진행|하고|으로|에서|[을를이가은는도]\b/g, " ");
  if (!/[가-힣A-Za-z]{2,}/.test(rest)) return null;
  return { amount, cap: /까지|이하|이내|안에서|넘지/.test(hit[2]), goal: text };
}

/** 낱말(두 글자 이상) */
const words = (text: string) => (text.toLowerCase().match(/[가-힣a-z0-9]{2,}/g) ?? []);
/** 화면의 상품이 목표 문장에 적힌 것인가 — 상품마다 낱말 하나 이상이 목표에 있어야 한다 */
const itemsInGoal = (items: readonly string[], goal: string) => items.length > 0 && items.every((item) => words(item).some((word) => goal.toLowerCase().includes(word)));
const sameItems = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item, index) => one(item) === one(b[index]));

/** 차이 한 줄 — 크든 작든(1원이라도) */
export function diffLine(agreed: number, now: number): string {
  const gap = now - agreed;
  return gap > 0 ? `${won(gap)} 늘었어요` : `${won(-gap)} 줄었어요`;
}

/** 승인 카드의 이름–값(상품 · 합계 · 예약 조건 또는 달라진 금액) — 네 번째 '상태'는 기존 부품이 붙인다 */
export function paymentPairs(screen: PaymentScreen, agreed: number | null = null): ApprovalPair[] {
  const pairs: ApprovalPair[] = [];
  if (screen.items.length) pairs.push({ name: "상품", value: cut(screen.items.join(", "), 40) });
  if (screen.total !== null) pairs.push({ name: "결제 금액", value: won(screen.total) });
  if (screen.time) pairs.push({ name: "예약 조건", value: screen.time });
  else if (agreed !== null && screen.total !== null && agreed !== screen.total) pairs.push({ name: "변경 금액", value: `${won(agreed)} → ${won(screen.total)}` });
  return pairs.slice(0, 3);
}

/** 결제 버튼 앞에서 엔진이 할 일 */
export type PaymentDecision =
  /** 승인 카드로 묻는다(처음 · 금액 · 상품 · 시간이 바뀜 · 팁 칸 · 합계를 못 읽음) */
  | { kind: "ask"; why: "first" | "amount" | "items" | "time" | "tip" | "unread"; message: string; pairs: ApprovalPair[]; snapshot: PaymentSnapshot }
  /** 이미 동의한 내용 · 맡긴 내용과 같다 — 카드를 다시 띄우지 않고 결제 버튼만 손님에게 넘긴다 */
  | { kind: "hand"; why: "same" | "preset"; message: string; snapshot: PaymentSnapshot }
  /** 앞 결제가 됐는지 모른다 — 결제 버튼을 넘기지 않고 먼저 확인한다 */
  | { kind: "check_first"; why: string };

export const PAYMENT_HAND_MESSAGE = "승인하신 내용 그대로예요. 결제 버튼은 화면에서 직접 눌러 주세요";
export const PAYMENT_PRESET_MESSAGE = "맡기신 상품 · 금액 그대로예요. 결제 버튼은 화면에서 직접 눌러 주세요";
export const PAYMENT_CHECK_FIRST = "결제됐는지 먼저 확인할게요";
/** 오류 글이 보였다 — 결제 안 됨이 아니라 '모름'. 다시 결제하지 않고 주문 내역부터 */
export const PAYMENT_ERROR_CHECK = "오류 글이 보였지만 결제됐을 수도 있어요. 다시 결제하지 않고 주문 내역부터 확인할게요";
export const PAYMENT_TWICE_STOP = "같은 결제 오류가 두 번 나서 멈췄어요. 결제 내역을 직접 확인해 주세요";
const TIP_NOTE = "팁은 정하지 않았어요. 화면에서 직접 골라 주세요";

/** 결제 뒤 화면을 본 결과 */
export type PaymentAfter =
  | { kind: "confirmed"; number: string | null }
  | { kind: "error"; line: string; stop: boolean }
  | { kind: "unknown" };

/** 한 작업의 결제 기록 — 동의한 내용 · 결제 버튼을 손님에게 넘겼는가 · 결제됐는지 모름 · 오류 횟수 */
export class PaymentGuard {
  consent: PaymentSnapshot | null = null;
  state: "idle" | "handed" | "unknown" | "confirmed" = "idle";
  confirmation: string | null = null;
  /** 결제 버튼을 넘기기 직전 화면 — 결제 뒤 증거는 이 화면에 없던 것만 */
  private before: PaymentPage | null = null;
  private readonly errors = new Map<string, number>();
  readonly preset: PaymentPreset | null;
  constructor(goal: string) { this.preset = presetFromGoal(goal); }

  /** 결제 버튼 앞 */
  decide(screen: PaymentScreen): PaymentDecision {
    if (this.state === "unknown" || this.state === "handed") return { kind: "check_first", why: "the last payment may already have gone through - check the order or payment history on this site first and do not press a payment button until you know" };
    const snapshot: PaymentSnapshot = { total: screen.total, items: [...screen.items], time: screen.time };
    const tip = screen.tipChoice ? ` ${TIP_NOTE}` : "";
    const ask = (why: Extract<PaymentDecision, { kind: "ask" }>["why"], message: string, agreed: number | null = null): PaymentDecision => ({ kind: "ask", why, message: `${message}${tip}`.slice(0, 300), pairs: paymentPairs(screen, agreed), snapshot });
    if (screen.total === null) return ask("unread", "결제 화면에서 금액을 읽지 못했어요. 금액을 직접 확인하고 결제해 주세요");
    const total = screen.total, extra = screen.extras.length ? `(${screen.extras.join(" · ")})` : "";
    const consent = this.consent;
    if (consent) {
      if (consent.total !== null && consent.total !== total) return ask("amount", `${diffLine(consent.total, total)} — 승인하신 ${won(consent.total)} → 결제 화면 ${won(total)}${extra}. 이대로 결제할까요?`, consent.total);
      if (screen.items.length && consent.items.length && !sameItems(consent.items, screen.items)) return ask("items", `상품이 바뀌었어요 — ${cut(consent.items.join(", "), 30)} → ${cut(screen.items.join(", "), 30)}. 이대로 결제할까요?`);
      if ((consent.time ?? "") !== (screen.time ?? "")) return ask("time", `예약 조건이 바뀌었어요 — ${consent.time ?? "없음"} → ${screen.time ?? "없음"}. 이대로 결제할까요?`);
      // 이미 확인 번호까지 본 결제와 같은 내용 — 두 번 결제하지 않는다
      if (this.state === "confirmed") return { kind: "check_first", why: "this payment is already confirmed - do not pay for the same thing again; finish and report the confirmation number" };
      if (screen.tipChoice) return ask("tip", `승인하신 ${won(total)} 그대로예요.`);
      return { kind: "hand", why: "same", message: PAYMENT_HAND_MESSAGE, snapshot };
    }
    const preset = this.preset;
    if (preset) {
      const fits = preset.cap ? total <= preset.amount : total === preset.amount;
      if (!fits) return ask("amount", `${diffLine(preset.amount, total)} — 말씀하신 ${won(preset.amount)} → 결제 화면 ${won(total)}${extra}. 이대로 결제할까요?`, preset.amount);
      const timeFits = !screen.time || words(screen.time).every((word) => preset.goal.includes(word) || !/\d/.test(word));
      if (itemsInGoal(screen.items, preset.goal) && timeFits && !screen.tipChoice) return { kind: "hand", why: "preset", message: PAYMENT_PRESET_MESSAGE, snapshot };
    }
    return ask("first", `${won(total)}을 결제하려고 해요. 상품 · 결제 금액을 확인해 주세요. 결제 버튼은 승인하시면 화면에서 직접 눌러 주세요`);
  }

  /** 손님이 승인 카드에서 승인했다 — 그 내용을 기록한다 */
  agree(snapshot: PaymentSnapshot) { this.consent = { total: snapshot.total, items: [...snapshot.items], time: snapshot.time }; }
  /** 결제 버튼을 손님에게 넘겼다(맡긴 내용이면 그것이 동의) — 넘기기 직전 화면(글 · 주소)을 찍어 둔다 */
  handed(snapshot: PaymentSnapshot, page: PaymentPage) { if (!this.consent) this.agree(snapshot); this.state = "handed"; this.before = { text: page.text, url: page.url }; }

  /**
   * 손님이 결제 화면을 돌려줬다 — 넘기기 전 화면에 없던 확인 번호 · 완료 글이면 확인.
   * 오류 글은 '결제 안 됨'의 증거가 아니다(결제는 됐는데 그 뒤 화면이 오류일 수 있다) — '모름'으로 두고 주문 내역부터 보게 한다. 같은 오류 두 번이면 멈춤
   */
  afterHandback(page: PaymentPage): PaymentAfter {
    if (this.state !== "handed") return { kind: "unknown" };
    const proof = freshProof(this.before ?? { text: "", url: "" }, page);
    if (proof.confirmation || proof.completed) { this.state = "confirmed"; this.confirmation = proof.confirmation; return { kind: "confirmed", number: proof.confirmation }; }
    this.state = "unknown";
    const error = readPaymentScreen({ text: page.text }).error;
    if (error) {
      const key = error.replace(/[\d\s]/g, "");
      const count = (this.errors.get(key) ?? 0) + 1;
      this.errors.set(key, count);
      return { kind: "error", line: error, stop: count >= 2 };
    }
    return { kind: "unknown" };
  }

  /** 결제됐는지 모를 때 화면마다 — 넘기기 전 화면에 없던 확인 번호 · 완료 글이면 확인, '내역 없음'이면 결제되지 않은 것(그때만 다시 해 볼 수 있다) */
  watch(page: PaymentPage): "confirmed" | "cleared" | null {
    if (this.state !== "unknown") return null;
    const proof = freshProof(this.before ?? { text: "", url: "" }, page);
    if (proof.confirmation || proof.completed) { this.state = "confirmed"; this.confirmation = proof.confirmation; return "confirmed"; }
    if (readPaymentScreen({ text: page.text }).noRecord) { this.state = "idle"; return "cleared"; }
    return null;
  }
}
