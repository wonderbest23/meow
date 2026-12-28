import { STATUS_WORDS } from "../agent/status-words";
import type { TalkMessage } from "./protocol";
import type { TalkTool } from "./tools";
import { CARD_LEAD } from "./card-text";

/*
 * 대화 카드 나머지 — 참고 앱 카드 종류(앱 코드 명세 00 §카드 종류 · 02 §카드 제목 규칙: login · otp · payment_card · connections · suggestions + 상태 answered · superseded).
 * 값(크기 · 색)은 lib/talk/cards-rest-values.json 한 곳, 그리는 부품은 components/talk-rest-cards.tsx. 여기는 자료 · 규칙만(크롬 없이 시험이 돈다).
 *   login        금고형 로그인 카드(실측 10 §12-10). 값은 엔진의 금고 카드와 한 길(2026-12-08 전수조사 ⑤ — 예전에는 받은 값을 버렸다):
 *                [로그인]은 값을 이 기기에서 작업 서버 공개키로 잠근 상자로만 /api/agent/vault-login 에 보낸다(forRun · WAITING_RUN_SITE) → 작업 서버가 이 손님의 일 가운데
 *                금고 카드를 기다리는 일의 시험 자리에 넣고 [다 했어요]를 대신 보낸다(값은 대화 · AI · 기록에 가지 않는다 · 사이트가 받아 준 뒤 + '저장'을 골랐을 때만 금고에) → 손님 말 REST_SAID.loginSent.
 *                기다리는 일이 없으면 값은 어디에도 남지 않고(작업 서버가 받지 않는다) 예전처럼 손님 말 REST_SAID.login → AI 가 서버 브라우저를 넘겨 손님이 직접 넣는다
 *   otp          인증 코드 카드(대입: 로그인 카드 틀). 코드도 같은 길 — 칸의 값은 버리고 넘겨받기에서 직접
 *   payment      결제 카드 등록(실측 12-20: 흰 카드 · 방패 · 설명 2줄 · 검정 알약). 카드 번호는 받지 않는다 → [카드 정보 입력] = 결제 화면(/plan/pay — 시험 결제 길)까지
 *   connections  연결된 앱 및 서비스(실측 12-19: 회색 묶음 · 머리 줄 더보기 › · 앱마다 흰 줄 + 파란 [연결하기]) → 연결 화면
 *   suggestions  제안 카드(실측 10 §12-14) — 줄을 누르면 그 글이 손님 말로 간다(선택지 · 보기 칩과 같은 onSay 길)
 * 답한 카드 = 그 카드 뒤에 손님이 카드의 말(said)을 했다(대화 기록에서 계산 — 따로 저장하지 않아 새로 열어도 같다). 답한 뒤 = 회색 알약(✓ + 결과 한 줄, 실측 12-1-e).
 * 대체된 카드 = 답하기 전에 같은 종류의 새 카드가 왔다(실측 12-13 — 대체는 같은 종류일 때만, 제안 카드가 와도 로그인 카드는 그대로).
 * 운영자 + TALK_CARDS_REST_ENABLED 일 때만 AI 에게 도구가 보인다(context.restCards — /api/talk 가 넣는다). 규칙 시험: scripts/talk-cards-rest.test.ts · 화면 규칙 ㉒
 */
/** 스위치 — 운영자이고 TALK_CARDS_REST_ENABLED 가 "1" 일 때만(기본 꺼짐) */
export const restCardsOn = (operator: boolean, env: Record<string, string | undefined> = process.env) => operator && env.TALK_CARDS_REST_ENABLED === "1";
export type RestRequestKind = "login" | "otp" | "payment";
export type RestCard =
  | { kind: "login"; id: string; title: string; line: string; site: string }
  | { kind: "otp"; id: string; title: string; line: string; service: string }
  | { kind: "payment"; id: string; title: string; line: string; planId: string }
  /**
   * 연결 카드 — 서비스가 하나면 카드 한 장([연결하기] 하나 + 안내 한 문장), 여럿이면 목록 카드(줄마다 [연결하기]). 생김새는 apps 수로 정한다(components/talk-rest-cards.tsx).
   * ids: apps 와 같은 차례의 우리 연결 표 id(모르면 빈 글) · then: 카드 바로 뒤 말풍선 — 연결하면 바로 해 줄 일(날짜는 풀어서, lib/talk/connect-need.ts). 연결 · 미룸과 상관없이 늘 '대기'(살아 있다)
   */
  | { kind: "connections"; id: string; title: string; line: string; planId?: string; apps: string[]; ids?: string[]; then?: string }
  | { kind: "suggestions"; id: string; title: string; line: string; items: { emoji: string; label: string }[] };

export const REST_LIMITS = { site: 60, service: 40, head: 120, label: 80, items: 4, minItems: 2, apps: 4, app: 30, then: 200 } as const;
/** 카드 제목(앱 코드 B/bh.java 의 규칙을 우리 말로) */
export const REST_TITLE = {
  login: (name: string) => `${name} 로그인`,
  otp: (name: string) => `${name} 인증 코드`,
  payment: "결제 카드 등록",
  connections: "연결된 앱 및 서비스",
} as const;
/** 카드가 보내는 손님 말 — 이것이 대화에 있으면 그 카드는 답한 것이다 */
export const REST_SAID = {
  login: "직접 로그인할게요. 로그인 화면을 넘겨 주세요.",
  loginSent: "로그인 정보를 넣었어요. 이어서 해 주세요.",
  loginForgotId: "아이디가 기억나지 않아요.",
  loginForgotPassword: "비밀번호를 모르겠어요.",
  otp: "인증번호를 직접 넣을게요. 화면을 넘겨 주세요.",
} as const;
/** 답한 뒤 알약의 결과 한 줄 */
export const REST_DONE = {
  login: "직접 로그인하기로 했어요",
  loginSent: "로그인 정보를 받았어요",
  loginForgot: "로그인 정보를 찾기로 했어요",
  otp: "인증번호를 직접 입력하기로 했어요",
  payment: "결제 화면을 열었어요",
} as const;
/** 대체된 카드 꼬리(실측 12-13 — 자리가 모자라면 … 만 보인다) */
export const REST_SUPERSEDED_TAIL = "가장 최근 카드에 답해 주세요";
export const REST_LOGIN_HINT = { id: "아이디, 이메일 또는 전화번호", password: "비밀번호", otp: "인증번호 6자리", safe: "로그인 정보는 이 기기에서 지우고, AI도 볼 수 없어요" } as const;
export const REST_OTP_WAIT = "인증번호는 보통 1분 안에 도착해요";

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const PLAN_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** 우리 연결 표 id 모양(lib/agent/connections.ts · connection-catalog.ts) — 아니면 빈 글(연결 화면 목록으로) */
const CONNECTION_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** 이모지 한 글자(글자 · 숫자 · 기호 묶음이 아닌 것)만 — 아니면 기본 ✨ */
const emojiOf = (value: unknown) => { const text = clip(value, 16); return text && !/[\p{L}\p{N}]/u.test(text) && [...text].length <= 4 ? text : "✨"; };

/** 저장소 · 도구 입력 → 카드(거른 값만). 모양이 틀리면 null */
export function cleanRestCard(raw: unknown): RestCard | null {
  const card = (raw ?? {}) as Record<string, unknown>;
  const id = clip(card.id, 120);
  if (!id) return null;
  if (card.kind === "login") { const site = clip(card.site, REST_LIMITS.site); return site ? { kind: "login", id, title: REST_TITLE.login(site), line: "로그인이 필요해요", site } : null; }
  if (card.kind === "otp") { const service = clip(card.service, REST_LIMITS.service); return service ? { kind: "otp", id, title: REST_TITLE.otp(service), line: REST_OTP_WAIT, service } : null; }
  if (card.kind === "payment") { const planId = clip(card.planId, 80); return PLAN_ID.test(planId) ? { kind: "payment", id, title: REST_TITLE.payment, line: "카드 정보는 결제 화면에서 직접 넣어요. AI는 볼 수 없어요", planId } : null; }
  if (card.kind === "connections") {
    const planId = clip(card.planId, 80), rawIds = Array.isArray(card.ids) ? card.ids : [];
    const pairs = (Array.isArray(card.apps) ? card.apps : []).map((app, at) => ({ app: clip(app, REST_LIMITS.app), id: clip(rawIds[at], 40) })).filter((pair) => pair.app);
    const kept = pairs.filter((pair, at) => pairs.findIndex((other) => other.app === pair.app) === at).slice(0, REST_LIMITS.apps);
    const apps = kept.map((pair) => pair.app), ids = kept.map((pair) => (CONNECTION_ID.test(pair.id) ? pair.id : ""));
    const then = clip(card.then, REST_LIMITS.then);
    return { kind: "connections", id, title: REST_TITLE.connections, line: apps.length ? apps.join(" · ") : "연결한 앱을 보고 더하거나 끊어요", ...(PLAN_ID.test(planId) ? { planId } : {}), apps, ...(ids.some(Boolean) ? { ids } : {}), ...(then ? { then } : {}) };
  }
  if (card.kind === "suggestions") {
    const title = clip(card.title, REST_LIMITS.head);
    const seen = new Set<string>();
    const items = (Array.isArray(card.items) ? card.items : []).flatMap((item) => {
      const row = (item ?? {}) as Record<string, unknown>, label = clip(row.label, REST_LIMITS.label);
      if (!label || seen.has(label)) return [];
      seen.add(label);
      return [{ emoji: emojiOf(row.emoji), label }];
    }).slice(0, REST_LIMITS.items);
    return title && items.length >= REST_LIMITS.minItems ? { kind: "suggestions", id, title, line: items.map((item) => item.label).join(" · ").slice(0, 300), items } : null;
  }
  return null;
}
export const isRestCard = (card: { kind: string }): card is RestCard => ["login", "otp", "payment", "connections", "suggestions"].includes(card.kind);

/** 이 카드가 보내는 손님 말들 */
export function restSaid(card: RestCard): string[] {
  if (card.kind === "login") return [REST_SAID.login, REST_SAID.loginSent, REST_SAID.loginForgotId, REST_SAID.loginForgotPassword];
  if (card.kind === "otp") return [REST_SAID.otp];
  if (card.kind === "suggestions") return card.items.map((item) => item.label);
  return [];
}

export type RestState = { state: "waiting" } | { state: "answered"; said: string } | { state: "superseded" };
/**
 * 카드마다 상태 — 대화 기록만 보고 계산한다.
 *   답함: 카드가 나온 말 뒤에 손님이 그 카드의 말을 했다(결제 카드는 결제 화면을 연 기록 = 이 기기의 opened 표시)
 *   대체: 답하지 않았는데 뒤에 같은 종류(login · otp · payment)의 카드가 또 왔다
 */
export function restStates(messages: readonly Pick<TalkMessage, "role" | "text" | "cards">[], opened: ReadonlySet<string> = new Set()): Map<string, RestState> {
  const out = new Map<string, RestState>();
  const placed: { card: RestCard; at: number }[] = [];
  messages.forEach((message, at) => { for (const raw of message.cards ?? []) { if (isRestCard(raw)) placed.push({ card: raw as RestCard, at }); } });
  placed.forEach(({ card, at }, index) => {
    const said = restSaid(card);
    // 답을 찾는 곳은 같은 종류의 다음 카드가 나오기 전까지 — 그 뒤의 말은 새 카드의 답이다
    const nextSame = placed.slice(index + 1).find((other) => other.card.kind === card.kind && other.at > at)?.at ?? messages.length;
    const reply = said.length ? messages.slice(at + 1, nextSame).find((message) => message.role === "user" && said.includes(message.text.trim())) : undefined;
    if (reply) { out.set(card.id, { state: "answered", said: reply.text.trim() }); return; }
    if (card.kind === "payment" && opened.has(card.id)) { out.set(card.id, { state: "answered", said: "" }); return; }
    const newer = (card.kind === "login" || card.kind === "otp" || card.kind === "payment") && placed.slice(index + 1).some((other) => other.card.kind === card.kind);
    out.set(card.id, newer ? { state: "superseded" } : { state: "waiting" });
  });
  return out;
}
/** 답한 알약의 결과 한 줄 */
export function restDoneLine(card: RestCard, said: string): string {
  if (card.kind === "login") return said === REST_SAID.login ? REST_DONE.login : said === REST_SAID.loginSent ? REST_DONE.loginSent : REST_DONE.loginForgot;
  if (card.kind === "otp") return REST_DONE.otp;
  if (card.kind === "payment") return REST_DONE.payment;
  return said;
}

/** 연결 카드를 낸 차례의 기록 표시 — 손님이 바로 뒤에 '나중에'라고 하면 서버가 AI 없이 한 줄로 받는다(lib/talk/connect-need.ts connectDeferReply) */
export const CONNECT_CARD_MARK = "(연결 카드:";
/** AI 에게 다음 차례에 보이는 한 줄(값 · 비밀은 원래 없다) */
export function restHistoryLine(card: RestCard): string {
  if (card.kind === "login") return `(로그인 카드: ${card.title} — 너는 칸에 비밀번호를 넣지 않는다(값은 너에게 오지 않는다). 손님이 '${REST_SAID.loginSent}'라고 하면 기다리던 서버 일이 그 값으로 이어 간다. '${REST_SAID.login}'라고 하면 서버 브라우저를 넘겨 직접 로그인하게 한다)`;
  if (card.kind === "otp") return `(인증 코드 카드: ${card.title} — 손님이 '${REST_SAID.otp}'라고 하면 화면을 넘긴다)`;
  if (card.kind === "payment") return `(결제 카드 등록 카드 — 카드 번호는 받지 않는다. 손님은 결제 화면에서 직접 넣는다)`;
  if (card.kind === "connections") return `${CONNECT_CARD_MARK} ${card.apps.join(" · ") || "연결 목록"} — 손님이 위 카드의 [연결하기]로 직접 연결한다(비밀번호는 받지 않는다 · 연결됐는지는 need_connection 이 다시 본다)${card.then ? ` · 연결하면 할 일: ${card.then.replace(/\*\*/g, "")}` : ""})`;
  return `(제안 카드: ${card.title} — ${card.items.map((item) => item.label).join(" · ")})`;
}

/** 도구 — 카드를 낸다. 값은 위의 cleanRestCard 를 거친 것만 */
export const REST_CARD_TOOLS: TalkTool[] = [{
  name: "show_request_card", status: "ready", activity: STATUS_WORDS.command,
  available: (context) => Boolean(context.restCards),
  ends: (result) => (result as { shown?: unknown } | null)?.shown === "login" || (result as { shown?: unknown } | null)?.shown === "otp",
  when: "a site needs the founder's login or a verification code, the founder must register a payment method, the founder wants to see connected apps, or you want to offer 2-4 next things they can tap",
  description: "Show one card in the chat. `kind`: `login` (pass `site` — the site name; the founder will log in directly in the handed-over server browser, you never receive the password), `otp` (pass `service`; the founder types the code directly in the handed-over browser), `payment_card` (opens the payment screen; card numbers never reach you), `connections` (pass `apps` — 1-4 app or service names the founder may connect, e.g. 구글 캘린더; each row opens the connected apps screen), `suggestions` (pass `head` — one short Korean line — and `items`: 2-4 objects {emoji, label}; tapping one sends its label as the founder's message). A newer card of the same kind replaces an unanswered older one.",
  input_schema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["login", "otp", "payment_card", "connections", "suggestions"] },
      site: { type: "string" }, service: { type: "string" }, head: { type: "string" }, apps: { type: "array", items: { type: "string" } },
      items: { type: "array", items: { type: "object", properties: { emoji: { type: "string" }, label: { type: "string" } }, required: ["label"] } },
    },
    required: ["kind"],
  },
  async run(context, input, callId) {
    if (!context.restCards) return { error: "these cards are not available for this account" };
    const kind = input.kind === "payment_card" ? "payment" : input.kind;
    const card = cleanRestCard({ kind, id: callId, site: input.site, service: input.service, title: input.head, items: input.items, apps: input.apps, planId: context.planId });
    if (!card) return { error: kind === "payment" ? "there is no business yet - payment needs a business" : kind === "suggestions" ? "suggestions need a head and 2-4 distinct items" : "the site or service name is missing" };
    context.emit({ type: "card", card });
    if (card.kind === "login") context.turn?.say.push(CARD_LEAD.login);
    if (card.kind === "otp") context.turn?.say.push(CARD_LEAD.otp);
    return { shown: card.kind, note: card.kind === "login" || card.kind === "otp" ? "Wait for the founder. Your turn ends here." : "Shown." };
  },
}];
