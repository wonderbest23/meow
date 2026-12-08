import { AGENT_CONNECTIONS, connectionStartable, findConnection, withObject } from "../agent/connections";
import { CONNECTION_CATALOG } from "../agent/connection-catalog";
import { STATUS_WORDS } from "../agent/status-words";
import { cleanRestCard, CONNECT_CARD_MARK, REST_LIMITS, type RestCard } from "./cards-rest";
import { detectPii } from "./pii";
import { spellDates } from "./spell-date";
import type { TalkTool, TalkToolContext } from "./tools";

/*
 * 연결이 필요한 일 — 한 흐름: 연결이 필요한 일 → 연결 카드 → 되말하기 → 미루면 한 줄(2026-12-06 행동 실측 규칙 9 · 10 · 11, 저장소 밖 기록).
 * 서비스마다 조건을 덧붙이지 않는다 — 서비스 이름은 우리 연결 표(lib/agent/connections.ts · connection-catalog.ts)로 읽고, 흐름은 여기 하나.
 *   ① 카드 먼저  손님 계정이 있어야 하는 일(메일 · 일정 · 주문 · 가게 관리 …)인데 연결이 없으면 사이트를 열지 않고(start_work 를 부르지 않고) 카드부터.
 *                서비스 하나 = 카드 한 장([연결하기] 하나 + 안내 한 문장), 여럿 = 목록 카드(줄마다 [연결하기]) — 같은 카드 종류(connections), 생김새는 줄 수로.
 *                카드를 낸 차례는 거기서 끝나고, 같은 차례의 start_work 는 거절된다(connectCardShown). 이미 연결된 서비스는 카드를 내지 않고 일을 잇게 한다
 *                카드의 [연결하기]는 늘 시작할 수 있다 — 연결 표에 없거나(id 가 빈 글) 시작할 수 없는(준비 중 · 막힘 · 로그인 상태를 받지 않는) 서비스는
 *                카드에 싣지 않는다(연결 표의 connectionStartable 한 곳만 본다). 하나도 남지 않으면 카드 없이 AI 에게 'start_work 로 바로 시작 — 사이트가
 *                로그인을 물으면 대화 안 로그인 카드가 뜬다'고 돌려준다(not_connectable). 2026-12-08 운영 '오늘의집 [연결하기]' → '아직 연결할 수 없어요' 막다른 길
 *                (규칙 시험 scripts/rule-connect-card-startable.test.ts)
 *   ② 되말하기   카드 바로 뒤 말풍선 = 연결하면 바로 해 줄 일(AI 가 준 then). 상대 날짜는 코드가 풀고(lib/talk/spell-date.ts) 처음 날짜를 한 번 굵게.
 *                말풍선은 카드가 들고 다녀(card.then) 카드 바로 뒤에만 그려진다 — AI 가 빠뜨리거나 다른 자리에 쓸 수 없다
 *   ③ 미루면     카드를 낸 바로 다음 말이 '나중에 할게'류면 서버가 AI 를 부르지 않고 한 줄로 받는다(connectDeferReply) — 다시 권하지 않고 다른 길도 말하지 않는다.
 *                카드는 그대로 살아 있다(답함 · 대체 상태가 없다 — lib/talk/cards-rest.ts restStates)
 * 비밀: 비밀번호 · 카드 번호 · 주민등록번호 모양은 서비스 이름 · 되말하기 어디에도 싣지 않는다. 카드는 연결 화면을 열 뿐 아무것도 받지 않는다(연결은 손님이 서버 브라우저에 직접 로그인 — lib/agent/connections.ts).
 * 안내 문구는 지킬 수 있는 것만: 로그인 정보는 암호화해서 다루고 손님이 저장을 고를 때만 남긴다 · AI 는 볼 수 없다(2026-12-08 대화 안 로그인 카드가 켜져 "비밀번호를 받지 않는다"는 말은 더는 맞지 않다). 열쇠가 운영자 쪽에 있으니 '오늘창업도 볼 수 없어요' 같은 말은 쓰지 않는다(overclaimed).
 * 손님에게 닿는 범위: 대화 카드 스위치 그대로(운영자 + TALK_CARDS_REST_ENABLED — context.restCards). 꺼져 있으면 도구가 AI 에게 안 보이고 미룸 판단도 하지 않는다.
 * 규칙 시험: scripts/talk-connect-card.test.ts
 */
export const NEED_CONNECTION = "need_connection";
/** 카드 한 장의 안내 한 문장 — 우리가 지킬 수 있는 것만(암호화해서 다룬다 · 저장은 손님이 고를 때만 · AI 는 못 본다) */
export const CONNECT_SAFE_LINE = "로그인 정보는 암호화해서 다루고 저장을 고르지 않으면 남기지 않으며, AI도 볼 수 없어요.";
/** '나중에'에 대한 한 줄 — 다시 권하지 않고 다른 길도 말하지 않는다 */
export const CONNECT_DEFER_REPLY = "알겠어요. 연결은 원하실 때 하시면 돼요.";

/** 지킬 수 없는 안심 문구 — 열쇠가 운영자 쪽에 있는 동안 '우리도 못 본다' · '누구나 검증' 이라고 말하지 않는다(규칙 connections-no-overclaim-copy) */
const OVERCLAIM = /(?:오늘\s*창업|저희|우리|운영자|회사|서비스)\s*(?:도|는|조차)\s*(?:절대\s*)?(?:볼|열어\s*볼|확인할|알)\s*수\s*(?:가\s*)?없|누구나\s*검증/;
export const overclaimed = (text: string): boolean => OVERCLAIM.test(text.replace(/\s+/g, " "));

const fold = (text: string) => text.normalize("NFC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
/** 우리 연결 표의 이름 → id(연결 표 먼저, 그다음 준비 중 목록). 긴 이름부터 견준다('네이버 캘린더' > '네이버') */
const KNOWN: ReadonlyArray<{ id: string; key: string }> = [
  ...AGENT_CONNECTIONS.map((item) => ({ id: item.id, key: fold(item.name) })),
  ...CONNECTION_CATALOG.flatMap((group) => group.items.map(([id, name]) => ({ id, key: fold(name) }))),
].filter((item) => item.key).sort((a, b) => b.key.length - a.key.length);
/** 서비스 이름 → 우리 연결 표 id. 그 이름이거나 그 이름으로 시작하면('네이버 메일' → 네이버). 모르면 빈 글 */
export function connectionIdFor(name: string): string {
  const said = fold(name);
  return said ? KNOWN.find((item) => said === item.key || said.startsWith(item.key))?.id ?? "" : "";
}

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/**
 * 카드 바로 뒤 말풍선 — '위 카드에서 ○○를 연결해 주시면 (then)'. then 은 AI 가 준 '연결하면 바로 해 줄 일'(부탁 내용 그대로).
 * 상대 날짜를 풀고 처음 날짜를 한 번 굵게. 비밀 모양 · 지킬 수 없는 안심 문구가 든 then 은 버리고 기본 문장으로
 */
export function connectRecap(input: { apps: readonly string[]; then: unknown; now: Date }): string {
  // AI 가 앞머리('위 카드에서 ○○를 연결해 주시면')까지 써 보냈으면 떼어 낸다 — 앞머리는 코드가 한 번만 붙인다
  const raw = clean(input.then, REST_LIMITS.then - 60).replace(/^위\s*카드에서\s*/, "").replace(/^.{0,30}?연결(?:해\s*주시면|하시면|되면|해\s*주면)\s*/, "");
  const usable = raw && !detectPii(raw) && !overclaimed(raw) ? raw : "";
  const then = usable ? spellDates(usable, input.now, { bold: true }).text : "말씀하신 일부터 바로 해 드릴게요";
  const end = /[.!?요]$/.test(then) ? (/요$/.test(then) ? `${then}.` : then) : `${then}.`;
  const who = input.apps.length === 1 ? withObject(input.apps[0]) : "쓰시는 것을 하나";
  return `위 카드에서 ${who} 연결해 주시면 ${end}`;
}

/** 손님 화면 기준 — 연결 상태를 물을 수 있으면 이미 연결된 서비스(id)를 돌려준다 */
type ConnectedRows = ReadonlyArray<{ id: string; connected: boolean }>;

export type ConnectionCardOutcome =
  | { ok: true; card: Extract<RestCard, { kind: "connections" }>; notice: string }
  | { ok: false; status: "no_service" | "already_connected" | "not_connectable"; connected?: string[]; services?: string[] };
/**
 * 연결 카드 한 장(서비스 하나) 또는 목록 카드(여럿) — 연결 표에서 시작할 수 있는 서비스만 싣고, 이미 연결된 서비스는 뺀다.
 * 남은 것이 없으면 카드를 내지 않는다: 시작할 수 있는 것이 다 연결돼 있으면 already_connected, 시작할 수 있는 것이 하나도 없으면 not_connectable
 */
export function needConnectionCard(input: { id: string; services: unknown; then: unknown; now: Date; planId?: string | null; connected?: ConnectedRows | null }): ConnectionCardOutcome {
  const names = [...new Set((Array.isArray(input.services) ? input.services : []).map((name) => clean(name, REST_LIMITS.app)).filter((name) => name && !detectPii(name)))].slice(0, REST_LIMITS.apps);
  if (!names.length) return { ok: false, status: "no_service" };
  const done = new Set((input.connected ?? []).filter((row) => row.connected).map((row) => row.id));
  const startable = names.map((name) => ({ name, id: connectionIdFor(name) })).filter((item) => connectionStartable(findConnection(item.id)));
  if (!startable.length) return { ok: false, status: "not_connectable", services: names };
  const open = startable.filter((item) => !done.has(item.id));
  if (!open.length) return { ok: false, status: "already_connected", connected: startable.map((item) => item.name) };
  const apps = open.map((item) => item.name);
  const card = cleanRestCard({ kind: "connections", id: input.id, apps, ids: open.map((item) => item.id), then: connectRecap({ apps, then: input.then, now: input.now }), planId: input.planId ?? undefined });
  if (!card || card.kind !== "connections") return { ok: false, status: "no_service" };
  return { ok: true, card, notice: apps.length === 1 ? `${apps[0]}${topic(apps[0])} 먼저 연결이 필요해요.` : "먼저 연결이 필요해요." };
}
const topic = (word: string) => { const code = word.trim().at(-1)?.charCodeAt(0) ?? 0; return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 === 0 ? "는" : "은"; };

/** 이 차례에 연결 카드를 냈는가 — 냈으면 같은 차례에 사이트를 열지 않는다(start_work 가 거절) */
const shownIn = new WeakSet<object>();
export const connectCardShown = (context: Pick<TalkToolContext, "turn">): boolean => Boolean(context.turn && shownIn.has(context.turn));
/** start_work 가 돌려주는 거절 — 연결 카드를 낸 차례 */
export const WORK_AFTER_CONNECT_CARD = { error: "a connection card was shown in this turn - do not open the site now; the job starts after the founder connects", started: false } as const;

export const CONNECT_NEED_TOOLS: TalkTool[] = [{
  name: NEED_CONNECTION, status: "ready", activity: STATUS_WORDS.command,
  available: (context) => Boolean(context.restCards),
  ends: (result) => (result as { status?: unknown } | null)?.status === "card_shown",
  when: "the job needs the founder's own account on a service (their mail, calendar, orders, store admin, bookings, messages) - call this FIRST, instead of start_work and without opening the site to check; it shows the connect card only for services in our connection table that can be connected ahead and are not connected yet; for any other service no card is shown and you start the job with start_work (if the site asks for a login, the in-chat login card appears)",
  description: "Show the connect card for the services a job needs the founder's account on. `services`: 1-4 service names in Korean as the founder would say them (one service → a single card with one [연결하기] button; several to choose from, for example calendars → a list card with [연결하기] on each row). `then`: ONE short Korean sentence in the founder's own terms saying what you will do right after they connect - their request as they said it, including the date and time they gave (for example \"다음 주 화요일 오후 3시 치과 일정을 바로 넣어 둘게요\"); relative dates are turned into calendar dates by the code. Before calling, write one short line that the job needs the connection first; do not write the after-connect promise yourself - it is shown right under the card from `then`. Nothing is opened and no password is ever asked: the founder connects by themselves from the card. Only services in our connection table that can be connected ahead get a card (others are left off it); if none of them can, or every one is already connected, no card is shown - start the job with start_work then (if the site asks for a login, the in-chat login card appears).",
  input_schema: { type: "object", properties: {
    services: { type: "array", items: { type: "string" }, description: "1-4 service names, e.g. [\"네이버 메일\"] or [\"구글 캘린더\", \"네이버 캘린더\"]." },
    then: { type: "string", description: "One short Korean sentence: what you will do right after they connect, in their words with their date and time." },
  }, required: ["services", "then"] },
  async run(context, input, callId) {
    if (!context.restCards) return { error: "these cards are not available for this account" };
    const connected = await context.connections?.().catch(() => null) ?? null;
    const out = needConnectionCard({ id: callId, services: input.services, then: input.then, now: context.now(), planId: context.planId, connected });
    if (!out.ok) {
      if (out.status === "already_connected") return { status: "already_connected", connected: out.connected, note: "These services are connected already - start the job now with start_work (the saved login is used). No card was shown." };
      if (out.status === "not_connectable") return { status: "not_connectable", services: out.services, note: "No card was shown - these services are not in our connection table, so they cannot be connected ahead. Start the job now with start_work; if the site asks for a login, the in-chat login card appears and the founder signs in there." };
      return { error: "pass 1-4 service names (no passwords or card numbers)" };
    }
    context.emit({ type: "card", card: out.card });
    if (context.turn) shownIn.add(context.turn);
    context.turn?.say.push(out.notice);
    return { status: "card_shown", services: out.card.apps, note: "The connect card is shown with what you will do once they connect. Nothing was opened. Your turn ends here." };
  },
}];

/** '나중에'류 — 짧고, 미루는 말이 있고, 새 부탁 · 물음 · 연결하겠다는 말이 없다 */
const DEFER = /나중에|다음에|이따|좀있다|지금은(?:말고|됐|괜찮|안|패스|싫)|됐어|됐습니다|괜찮아|괜찮습니다|안할래|안할게|안해도|패스|생각해볼게|생각해볼래/;
const NOT_DEFER = /연결할게|연결해줘|연결했|연결됐|연결할래|해줘|해주세요|알려|찾아|[?？]/;
export const DEFER_MAX_CHARS = 24;
/**
 * 연결 카드를 낸 바로 다음 말이 '나중에 할게'류인가 — 그렇면 AI 를 부르지 않고 한 줄(CONNECT_DEFER_REPLY). 아니면 null(AI 가 답한다).
 * 바로 앞 AI 차례(기록의 마지막 AI 말)에 연결 카드 표시(CONNECT_CARD_MARK)가 있을 때만 — 다른 때의 '나중에'는 AI 가 답한다
 */
export function connectDeferReply(turn: { message: string; history: ReadonlyArray<{ role: string; text: string }>; report?: unknown; attachments?: ReadonlyArray<unknown> }): string | null {
  if (turn.report || turn.attachments?.length) return null;
  const packed = turn.message.normalize("NFC").replace(/\s+/g, "");
  if (!packed || packed.length > DEFER_MAX_CHARS || !DEFER.test(packed) || NOT_DEFER.test(packed)) return null;
  const lastAi = [...turn.history].reverse().find((item) => item.role === "assistant");
  return lastAi?.text.includes(CONNECT_CARD_MARK) ? CONNECT_DEFER_REPLY : null;
}
