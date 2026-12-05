/*
 * 승인 요청 카드 자료 넓히기 · 제목 규칙 · 기기 답 기록 — 참고 앱 앱 코드(저장소 밖 명세 02 §4-2 ~ §4-4)를 그대로 옮긴 것.
 *
 *   스위치 AGENT_REQUEST_CARD_ENABLED=1(기본 꺼짐 · 운영자만 — 작업 기능 자체가 운영자에게만 열려 있다).
 *     꺼져 있으면 오늘창업 서버(lib/agent/remote/service.ts)가 아래 칸을 손님 화면으로 넘기지 않고, 작업 서버(runner.ts)도 싣지 않는다 — 지금 그대로.
 *   켜면
 *     ① 카드 자료 — recommended(추천 보기 순번) · multiple(여러 개 고르기) · 보기의 icon · emoji · service(서비스 이름) · username(미리 채울 아이디)
 *        · password(비밀번호 칸이 필요한가 — 값이 아니라 표시) · title(extra.title) · answerMessage(답한 뒤 대화에 남길 말 한 개)
 *     ② 제목 requestTitle — extra.title → otp "○○ 인증 코드" · login "○○ 로그인"(service, 없으면 site) · browser "○○의 브라우저" · connections "연결된 앱 및 서비스" · 나머지 질문(message)
 *     ③ 표에 없는 kind — 버리지 않고 "질문 한 줄 + 닫기"(kind other · 받는 답은 dismiss 하나)
 *     ④ 답 — action 에 참고 앱 값 dismissed(= dismiss) · done, inCall(통화 중 답) · item{dataset, name}(목록 항목) 칸
 *     ⑤ 답 기록 — 누르는 즉시 '내가 답했다'를 적고(card_answer_overlay — 이 탭 메모리, 기기 저장 없음), 오래된 것은 시각으로 지우고, 보이는 상태는 기록 > 서버 상태 > pending
 *     ⑥ answerMessage 는 대화에 한 번만(요청 번호로 중복 제거 — 기기 기록의 said)
 *
 *   대입(값이 앱 코드에 없는 것): 기기 기록 보관 시간 7일(lib/talk 첫 화면 기록 보관과 같은 값) · 카드 모양은 #576 실측 승인 · 선택지 카드 그대로.
 * 규칙 시험: scripts/talk-request-card.test.ts
 */

export const REQUEST_CARD_SWITCH = "AGENT_REQUEST_CARD_ENABLED";
export function requestCardEnabled(env?: Record<string, string | undefined>): boolean {
  const source = env ?? (typeof process !== "undefined" ? process.env : {});
  return source[REQUEST_CARD_SWITCH] === "1";
}

/** 참고 앱 카드 종류 가운데 우리 표(login · otp · browser · approve · choice)에 없는 것 — 버리지 않고 '질문 + 닫기'로 그린다 */
export const OTHER_KIND = "other";

export type RequestOptionLook = { icon?: string; emoji?: string };
export type RequestCardExtras = {
  /** 스위치가 켜진 서버가 보낸 카드 — 화면은 이것이 있을 때만 넓힌 모양(제목 · 추천 · 여러 개 · 기기 기록)을 쓴다 */
  rich?: true;
  /** 추천 보기의 순번(0부터) */
  recommended?: number;
  /** 여러 개 고르기 — 답은 optionIds */
  multiple?: boolean;
  service?: string;
  /** 미리 채울 아이디(손님 자기 것 — 비밀번호가 아니다) */
  username?: string;
  /** 비밀번호 칸이 필요한가 — 값은 오지 않는다(형이 bool) */
  password?: boolean;
  /** extra.title — 있으면 제목 */
  title?: string;
  /** 표에 없던 원래 kind(connections · card · payment_card · suggestions …) — 제목을 고르는 데만 */
  rawKind?: string;
  /** 답한 뒤 대화에 남길 말 한 개 — 답함(answered) 상태에서만 넘긴다 */
  answerMessage?: string;
};

const short = (value: unknown, max: number): string | undefined => typeof value === "string" && value.replace(/\s+/g, " ").trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : undefined;
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** 보기 하나의 모양 칸 — icon 은 이름 글(그림 주소 · 경로는 받지 않는다), emoji 는 글자 하나 묶음 */
export function cleanOptionLook(raw: unknown): RequestOptionLook {
  const input = isObject(raw) ? raw : {};
  const icon = typeof input.icon === "string" && /^[a-z0-9_-]{1,30}$/i.test(input.icon) ? input.icon : undefined;
  const emoji = typeof input.emoji === "string" && input.emoji.length <= 8 && !/[A-Za-z0-9<>]/.test(input.emoji) && input.emoji.trim() ? input.emoji.trim() : undefined;
  return { ...(icon ? { icon } : {}), ...(emoji ? { emoji } : {}) };
}

/** 작업 서버가 실어 보낸 넓힌 칸 — 아는 것만, 길이 제한. optionCount 로 recommended 가 보기 안을 가리키는지 본다 */
export function cleanRequestExtras(raw: unknown, optionCount: number, status: string): RequestCardExtras {
  const input = isObject(raw) ? raw : {};
  const extra = isObject(input.extra) ? input.extra : {};
  const recommended = Number.isInteger(input.recommended) && (input.recommended as number) >= 0 && (input.recommended as number) < optionCount ? input.recommended as number : undefined;
  const title = short(extra.title ?? input.title, 40), service = short(input.service, 20), username = short(input.username, 60), rawKind = typeof input.rawKind === "string" && /^[a-z_]{1,30}$/.test(input.rawKind) ? input.rawKind : undefined;
  const answerMessage = status === "answered" ? short(input.answerMessage, 120) : undefined;
  return {
    rich: true, ...(recommended !== undefined ? { recommended } : {}), ...(input.multiple === true && optionCount > 1 ? { multiple: true } : {}),
    ...(service ? { service } : {}), ...(username ? { username } : {}), ...(input.password === true ? { password: true } : {}),
    ...(title ? { title } : {}), ...(rawKind ? { rawKind } : {}), ...(answerMessage ? { answerMessage } : {}),
  };
}

/** 사이트 주소에서 이름으로 쓸 호스트(www. 뗌) */
const siteName = (site: string | undefined): string | undefined => site ? site.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/:]/)[0] || undefined : undefined;

/**
 * 카드 제목 — 참고 앱 B/bh.java:156-330 그대로의 순서.
 *   extra.title → otp "○○ 인증 코드" · login "○○ 로그인"(service, 없으면 site) · browser "○○의 브라우저" · connections "연결된 앱 및 서비스" · 나머지 질문
 * 이름이 하나도 없으면(서비스 · 사이트 · 앱 이름 없음) 질문 글.
 */
export function requestTitle(request: { kind: string; message: string; title?: string; service?: string; site?: string; app?: string; rawKind?: string }): string {
  if (request.title) return request.title;
  const name = request.service ?? siteName(request.site) ?? request.app;
  if (request.kind === "otp" && name) return `${name} 인증 코드`;
  if (request.kind === "login" && name) return `${name} 로그인`;
  if (request.kind === "browser" && name) return `${name}의 브라우저`;
  if (request.rawKind === "connections") return "연결된 앱 및 서비스";
  return request.message;
}

/* ── 답 ── */

/** 참고 앱 답의 action 값을 우리 값으로 — dismissed → dismiss. 나머지는 그대로(모르는 값은 cleanAnswer 가 버린다) */
export const answerAction = (raw: unknown): unknown => raw === "dismissed" ? "dismiss" : raw;
export type AnswerItem = { dataset: string; name: string };
/** item{dataset, name} — 목록 항목을 고른 답. 둘 다 짧은 글일 때만 */
export function cleanAnswerItem(raw: unknown): AnswerItem | undefined {
  if (!isObject(raw)) return undefined;
  const dataset = typeof raw.dataset === "string" && /^[a-z0-9_.-]{1,40}$/i.test(raw.dataset) ? raw.dataset : undefined, name = short(raw.name, 80);
  return dataset && name ? { dataset, name } : undefined;
}

/* ── 기기 답 기록(card_answer_overlay) ── */

/** 대입: 보관 7일 — 참고 앱은 시각 기준으로 지우나(B/oa2.java:22) 값은 앱 코드에 없음 */
export const OVERLAY_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export type OverlayState = "answered" | "dismissed";
export type OverlayEntry = { run: string; request: string; state: OverlayState; at: number; optionId?: string; optionIds?: string[]; /** answerMessage 를 대화에 이미 붙였다 */ said?: boolean };
export type Overlay = Record<string, OverlayEntry>;
const overlayId = (run: string, request: string) => `${run}:${request}`;

/** 누르는 즉시 적는다 — dismiss 면 dismissed, 아니면 answered(참고 앱 J/j32.java 와 같은 둘) */
export function overlayAnswer(overlay: Overlay, run: string, request: string, answer: { action: string; optionId?: string; optionIds?: string[] }, now: number): Overlay {
  const state: OverlayState = answer.action === "dismiss" ? "dismissed" : "answered";
  const prev = overlay[overlayId(run, request)];
  return { ...overlay, [overlayId(run, request)]: { run, request, state, at: now, ...(answer.optionId ? { optionId: answer.optionId } : {}), ...(answer.optionIds?.length ? { optionIds: [...answer.optionIds] } : {}), ...(prev?.said ? { said: true } : {}) } };
}
/** 서버가 받지 못했다 — 적은 것을 되돌린다 */
export function overlayForget(overlay: Overlay, run: string, request: string): Overlay { const next = { ...overlay }; delete next[overlayId(run, request)]; return next; }
/** 오래된 기록은 시각으로 지운다 */
export function overlayPrune(overlay: Overlay, now: number): Overlay { return Object.fromEntries(Object.entries(overlay).filter(([, entry]) => now - entry.at <= OVERLAY_KEEP_MS)); }

/** 보이는 상태 = 기기 기록 > 서버 상태 > pending(참고 앱 B/g7f.java:355-380). 서버가 이미 닫은 다른 상태(superseded · expired)는 서버 것 */
export function shownStatus(device: OverlayEntry | undefined, server: string | undefined): string {
  if (server && server !== "pending" && server !== "answered" && server !== "dismissed") return server;
  return device?.state ?? server ?? "pending";
}
export const overlayEntry = (overlay: Overlay, run: string, request: string): OverlayEntry | undefined => overlay[overlayId(run, request)];

/**
 * answerMessage — 대화에 한 번만. 아직 붙이지 않은 것(기기 기록의 said 가 없는 것)만 돌려주고, 붙였다고 적은 새 기록을 함께 준다.
 * 다시 들어와도(새로 고침) 같은 말이 두 번 붙지 않는다.
 */
export function takeAnswerMessages(overlay: Overlay, run: string, requests: ReadonlyArray<{ id: string; status: string; answerMessage?: string }>, now: number): { messages: Array<{ request: string; text: string }>; overlay: Overlay } {
  let next = overlay;
  const messages: Array<{ request: string; text: string }> = [];
  for (const request of requests) {
    if (request.status !== "answered" || !request.answerMessage || !request.id) continue;
    const entry = next[overlayId(run, request.id)];
    if (entry?.said) continue;
    messages.push({ request: request.id, text: request.answerMessage });
    next = { ...next, [overlayId(run, request.id)]: { run, request: request.id, state: "answered", at: entry?.at ?? now, ...(entry?.optionId ? { optionId: entry.optionId } : {}), ...(entry?.optionIds ? { optionIds: entry.optionIds } : {}), said: true } };
  }
  return { messages, overlay: next };
}

/*
 * 이 탭 메모리의 답 기록 — 카드가 다시 그려져도(접었다 펼침 · 같은 작업 카드가 새로 붙음) '답함'이 그대로이고 answerMessage 가 두 번 붙지 않는다.
 * 기기 저장(localStorage)은 쓰지 않는다 — 카드는 이 기기에 아무것도 남기지 않는다는 규칙(scripts/agent-api · talk-general 시험)을 지킨다.
 *   새로 고침 뒤까지 남기려면(참고 앱은 기기에 남긴다) 그 규칙에 '번호만 남기는 기록' 예외를 둘지 사장님이 정한다 — PR 본문.
 */
let memory: Overlay = {};
export function rememberAnswer(run: string, request: string, answer: { action: string; optionId?: string; optionIds?: string[] }) { memory = overlayAnswer(overlayPrune(memory, Date.now()), run, request, answer, Date.now()); }
export function forgetAnswer(run: string, request: string) { memory = overlayForget(memory, run, request); }
export const rememberedAnswer = (run: string, request: string): OverlayEntry | undefined => overlayEntry(memory, run, request);
/** answerMessage 를 대화에 한 번만 — 아직 붙이지 않은 말들(붙였다고 적는다) */
export function freshAnswerMessages(run: string, requests: ReadonlyArray<{ id: string; status: string; answerMessage?: string }>): string[] {
  const taken = takeAnswerMessages(memory, run, requests, Date.now());
  memory = taken.overlay;
  return taken.messages.map((message) => message.text);
}

/* ── 작업 서버(runner.ts)가 카드를 열 때 싣는 칸 ── */

/** 대입: 답한 뒤 남길 말 — 참고 앱 예("로그인을 마쳤어요" [추정])와 같은 꼴. 종류별 한 줄, 이름이 있으면 앞에 */
export function defaultAnswerMessage(kind: string, name: string | undefined): string | undefined {
  if (kind === "login") return name ? `${name} 로그인을 마쳤어요` : "로그인을 마쳤어요";
  if (kind === "otp") return "인증 코드를 넣었어요";
  if (kind === "browser") return "화면에서 직접 마쳤어요";
  return undefined;
}
