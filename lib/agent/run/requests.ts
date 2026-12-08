import type { HandoffReason } from "../types";
import { scopeHost } from "../vault-login/scope";
import { cleanApprovalPairs, cleanApprovalSite, cleanApprovalVerb, type ApprovalPair } from "./approval";
import { answerAction, cleanAnswerItem, cleanOptionLook, cleanRequestExtras, OTHER_KIND, type AnswerItem, type RequestCardExtras, type RequestOptionLook } from "./request-card";

/*
 * 승인 요청 카드 — 에이전트가 손님에게 넘기는 일은 모두 이 한 틀이다(로그인 · 인증번호 · 화면 넘겨받기 · 되돌리기 어려운 행동 승인 · 선택지).
 * 예전의 handoff · needs_human · 본인확인 앱 승인 · 제출 넘김이 따로 놀던 것을 한 표로 모았다. 새 도구(문서 · 전화 · 예약 …)도 손님에게 물을 일이 생기면 이 틀로 묻는다.
 *
 *   종류(kind)
 *     login    로그인 · 본인인증. screen 이 true 면 화면에서 직접, false 면 휴대폰 앱에서 승인만(app 에 앱 이름)
 *     otp      문자 · 앱으로 온 인증번호를 화면에 직접 넣는다(에이전트는 그 칸에 입력하지 않는다)
 *     browser  화면 넘겨받기 — 보안문자 · 자동화 차단 · 결제 · 서명 · 정부 사이트 제출처럼(guard.ts pressTier 의 hand) 손님이 화면에서 직접 해야 하는 것
 *     approve  되돌리기 어려운 행동을 해도 되는지 — 답은 예/아니오. 카드 자료(사이트 주소 · 단추 동사 · 이름–값)는 approval.ts 가 만들고 거른다
 *     choice   선택지 — 답은 보기 가운데 하나
 *   상태(status)  pending → answered(답함) | dismissed(손님이 닫음) | superseded(새 요청이 와서 무효) | expired(기다리다 작업이 끝남) — 이 길로만 바뀐다
 *
 * 규칙(scripts/agent-general.test.ts 규칙 3): 대기 중(pending)인 카드는 언제나 하나. 새 요청이 오면 옛 카드는 superseded.
 * 답은 pending 인 그 카드에만, 그 종류에 맞는 답만 먹는다 — 옛 카드 · 이미 답한 카드(not_pending) · 맞지 않는 답은 버린다(null).
 * 답은 한 모양이다: { action, optionId?, optionIds?, value? }. 단추로도, 채팅 말로도 온다(대화 AI 의 answer_request 도구 — lib/talk/tools.ts). 어느 쪽이든 같은 answer() 로 들어온다.
 *   action   done(직접 마쳤어요 — 넘겨받기의 [다 했어요]) · approve / decline(승인 · 거절) · choose(보기 하나 — optionId, 또는 보기에 없는 짧은 답 value) · dismiss(하지 않을래요)
 *            로그인 카드의 choose 는 실어 둔 보기 번호로만 — 화면의 다른 길 · 소셜 로그인 단추를 엔진이 누른다(runner.ts takeWay)
 *   value    비밀번호 · 카드 번호 · 주민등록번호처럼 생긴 글은 받지 않는다(cleanAnswer 가 답 전체를 버린다 — 어디에도 남기지 않는다)
 * 이 파일은 손님이 넘겨받아 한 입력을 모른다(기록하지 않는다). 카드의 글에는 금고 값이 들어가지 않는다.
 */
/** other — 참고 앱 카드 종류 가운데 표에 없는 것(스위치 켰을 때 cleanRequest 만 만든다 · "질문 한 줄 + 닫기") — request-card.ts */
export type RequestKind = "login" | "otp" | "browser" | "approve" | "choice" | typeof OTHER_KIND;
export const REQUEST_KINDS: readonly RequestKind[] = ["login", "otp", "browser", "approve", "choice"];
export type RequestStatus = "pending" | "answered" | "dismissed" | "superseded" | "expired";
export const REQUEST_STATUSES: readonly RequestStatus[] = ["pending", "answered", "dismissed", "superseded", "expired"];
export type RequestOption = { id: string; label: string } & RequestOptionLook;
export type RequestAction = "done" | "approve" | "decline" | "choose" | "dismiss";
export const REQUEST_ACTIONS: readonly RequestAction[] = ["done", "approve", "decline", "choose", "dismiss"];

/** 답 한 모양 — optionIds 는 여러 개 고르는 보기를 위한 자리(지금 카드는 하나만 고른다) */
export type RequestAnswer = { action: RequestAction; optionId?: string; optionIds?: string[]; value?: string; /** 통화 중에 한 답 */ inCall?: boolean; /** 목록 항목을 고른 답 */ item?: AnswerItem };

export type AgentRequest = {
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  /** 왜 사람이 필요한가(예전 handoff 의 까닭) — 안내 문구를 고르는 데 쓴다 */
  reason: HandoffReason;
  /** 손님에게 보이는 한 줄 */
  message: string;
  since: number;
  /** 손님이 서버 화면을 직접 만져야 하는가 — true 면 카드가 화면을 펼친다 */
  screen: boolean;
  /** choice: 보기 · approve: [승인(id approve), 거절(id decline)] 단추 글 */
  options?: RequestOption[];
  /** login(앱 승인): 휴대폰 앱 이름 */
  app?: string;
  /** login: '다음부터 자동으로 로그인'을 물을 수 있는 자리 */
  offerSave?: boolean;
  /** 방금 마쳤다고 했는데 아직 끝나지 않아 다시 물었다 */
  retry?: boolean;
  /** approve: 카드의 사이트 주소 한 줄(호스트 + 경로 — approval.ts approvalSite) */
  site?: string;
  /** approve: 단추 동사 한 단어(제출 · 보내기 · 예약 …) */
  verb?: string;
  /** approve: 화면에 채워진 칸의 이름–값(민감한 칸 · 값은 뺀 것 — approval.ts approvalPairs) */
  pairs?: ApprovalPair[];
  /** login: 금고형 로그인 카드로 받는다 — 그 사이트(호스트). 손님이 카드에 넣은 값은 이 장부를 지나지 않고 금고로 간다(lib/agent/vault-login) */
  vault?: string;
  /** login(금고 카드): 아이디 · 비밀번호 칸 없이 소셜 단추(보기)만 보이는 카드 — 화면에 소셜 단추만 있거나 부탁에 소셜 가입이라고 했을 때(vault-login/other-way.ts) */
  socialOnly?: boolean;
  closedAt?: number;
} & RequestCardExtras;
export type RequestSpec = Pick<AgentRequest, "kind" | "reason" | "message"> & Partial<Pick<AgentRequest, "screen" | "app" | "offerSave" | "retry" | "site" | "verb" | "pairs" | "vault" | "socialOnly">> & Omit<RequestCardExtras, "rawKind" | "rich"> & { /** 보기의 글 — 번호(id)는 장부가 붙인다 */ options?: readonly string[] };

/** 종류마다 받는 답 — 표에 없는 답은 버린다 */
const ACCEPTS: Record<RequestKind, ReadonlyArray<RequestAction>> = {
  // login 의 choose — 금고 카드에 실은 로그인 화면의 다른 길(아이디 찾기 · 일회용 번호 … — vault-login/ways.ts) · 소셜 로그인 단추(vault-login/other-way.ts) 가운데 하나(보기 번호로만)
  login: ["done", "dismiss", "choose"], otp: ["done", "dismiss"], browser: ["done", "dismiss"], approve: ["approve", "decline", "dismiss"], choice: ["choose", "dismiss"], other: ["dismiss"],
};
/** 종류마다 손님이 화면을 만져야 하는가(기본값) — login 은 앱 승인이면 false 로 바꿔 연다 */
const SCREEN: Record<RequestKind, boolean> = { login: true, otp: true, browser: true, approve: false, choice: false, other: false };

/** 개인 식별 번호 · 비밀번호처럼 생긴 글 — 답의 value 로 받지 않는다 */
export function secretLooking(text: string): boolean {
  const digits = text.replace(/[\s-]/g, "");
  return /\d{6}-?[1-8]\d{6}/.test(text) || /^\d{9,19}$/.test(digits) || /비밀\s*번호|패스워드|password|passwd|주민\s*(등록)?\s*번호|카드\s*번호|cvc|cvv/i.test(text) || (/^\S{8,}$/.test(text) && /[A-Za-z]/.test(text) && /\d/.test(text) && /[^A-Za-z0-9가-힣]/.test(text));
}

export function answerFits(request: Pick<AgentRequest, "kind" | "options" | "multiple">, answer: RequestAnswer): boolean {
  if (!ACCEPTS[request.kind].includes(answer.action)) return false;
  if (answer.action !== "choose") return true;
  // 로그인 카드는 실어 둔 보기 번호로만 고른다(짧은 답 value 는 받지 않는다)
  if (request.kind === "login") return answer.optionId !== undefined && answer.optionIds === undefined && (request.options ?? []).some((option) => option.id === answer.optionId);
  // 여러 개 고르기 — multiple 카드에서만, 모두 보기 안의 번호
  if (answer.optionIds !== undefined) return request.multiple === true && answer.optionIds.length > 0 && answer.optionIds.every((id) => (request.options ?? []).some((option) => option.id === id));
  if (answer.optionId !== undefined) return (request.options ?? []).some((option) => option.id === answer.optionId);
  return typeof answer.value === "string" && answer.value.trim().length > 0;
}
/** 고른 보기의 글(또는 손님이 적은 짧은 답) */
export const chosenLabel = (request: Pick<AgentRequest, "options">, answer: RequestAnswer): string => (request.options ?? []).find((option) => option.id === answer.optionId)?.label ?? answer.value?.trim() ?? "";

/** 바깥(기기 · 대화 AI)에서 온 답 — 모양이 맞는 것만. 비밀번호 · 카드 · 주민등록번호처럼 생긴 value 가 있으면 답 전체를 버린다 */
export function cleanAnswer(raw: unknown): RequestAnswer | null {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const action = REQUEST_ACTIONS.find((item) => item === answerAction(input.action));
  if (!action) return null;
  const id = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9-]{1,20}$/.test(value);
  if (input.optionId !== undefined && !id(input.optionId)) return null;
  if (input.optionIds !== undefined && !(Array.isArray(input.optionIds) && input.optionIds.length <= 6 && input.optionIds.every(id))) return null;
  if (input.value !== undefined && (typeof input.value !== "string" || input.value.length > 80 || secretLooking(input.value))) return null;
  const value = typeof input.value === "string" ? input.value.replace(/\s+/g, " ").trim() : "";
  const item = cleanAnswerItem(input.item);
  if (item && secretLooking(item.name)) return null;
  return { action, ...(id(input.optionId) ? { optionId: input.optionId } : {}), ...(Array.isArray(input.optionIds) ? { optionIds: input.optionIds as string[] } : {}), ...(value ? { value } : {}), ...(input.inCall === true ? { inCall: true } : {}), ...(item ? { item } : {}) };
}

const cleanOptions = (raw: unknown, rich = false): RequestOption[] => (Array.isArray(raw) ? raw : []).flatMap((item) => { const option = (item ?? {}) as Record<string, unknown>; return typeof option.id === "string" && /^[a-z0-9-]{1,20}$/.test(option.id) && typeof option.label === "string" && option.label ? [{ id: option.id, label: option.label.slice(0, 80), ...(rich ? cleanOptionLook(option) : {}) }] : []; }).slice(0, 6);

/**
 * 손님 화면에 보낼 때 — 아는 칸만, 글 길이 제한(작업 서버가 다른 것을 실어 보내도 넘기지 않는다).
 * rich(스위치 AGENT_REQUEST_CARD_ENABLED — request-card.ts)일 때만 넓힌 칸(추천 · 여러 개 · 아이콘 · 서비스 · 제목 · 답한 뒤 말)을 넘기고, 표에 없는 kind 를 other(질문 + 닫기)로 남긴다
 */
export function cleanRequest(raw: unknown, rich = false): AgentRequest | null {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  if (!input || typeof input.id !== "string" || !/^req-\d{1,6}$/.test(input.id)) return null;
  const known = REQUEST_KINDS.find((item) => item === input.kind);
  const kind: RequestKind | undefined = known ?? (rich && typeof input.kind === "string" && /^[a-z_]{1,30}$/.test(input.kind) ? OTHER_KIND : undefined), status = REQUEST_STATUSES.find((item) => item === input.status);
  const reason = (["login", "captcha", "payment", "submit", "confirm"] as const).find((item) => item === input.reason);
  if (!kind || !status || !reason) return null;
  const options = kind === OTHER_KIND ? [] : cleanOptions(input.options, rich);
  const extras = rich ? cleanRequestExtras({ ...input, ...(kind === OTHER_KIND ? { rawKind: input.kind } : {}) }, options.length, status) : {};
  // 승인 카드의 자료(사이트 · 동사 · 이름–값) — 작업 서버가 걸러 보냈어도 여기서 한 번 더 거른다(민감한 값은 손님 화면으로도 가지 않는다)
  const site = kind === "approve" ? cleanApprovalSite(input.site) : undefined, verb = kind === "approve" ? cleanApprovalVerb(input.verb) : undefined, pairs = kind === "approve" ? cleanApprovalPairs(input.pairs) : [];
  return {
    id: input.id, kind, status, reason, message: String(input.message ?? "").slice(0, 300), since: Number(input.since) || 0, screen: input.screen === true,
    ...(options.length ? { options } : {}), ...(typeof input.app === "string" ? { app: input.app.slice(0, 20) } : {}), ...(input.offerSave === true ? { offerSave: true } : {}), ...(input.retry === true ? { retry: true } : {}),
    ...(site ? { site } : {}), ...(verb ? { verb } : {}), ...(pairs.length ? { pairs } : {}),
    ...(kind === "login" && typeof input.vault === "string" && scopeHost(input.vault) ? { vault: scopeHost(input.vault), ...(input.socialOnly === true ? { socialOnly: true } : {}) } : {}),
    ...(typeof input.closedAt === "number" ? { closedAt: input.closedAt } : {}), ...extras,
  };
}

/** 한 작업의 요청 장부 — 대기 중인 카드는 언제나 하나 */
export class RequestBook {
  private items: AgentRequest[] = [];
  private seq = 0;
  constructor(private readonly now: () => number = Date.now) {}

  /** 새 요청 — 대기 중이던 옛 카드는 superseded 로 닫힌다 */
  open(spec: RequestSpec): AgentRequest {
    const at = this.now();
    for (const item of this.items) if (item.status === "pending") { item.status = "superseded"; item.closedAt = at; }
    const request: AgentRequest = {
      id: `req-${++this.seq}`, kind: spec.kind, status: "pending", reason: spec.reason, message: spec.message, since: at, screen: spec.screen ?? SCREEN[spec.kind],
      // approve 는 [승인, 거절] 두 단추(id 가 곧 답) · choice 는 보기마다 번호
      ...(spec.options?.length ? { options: spec.options.slice(0, 6).map((label, index) => ({ id: spec.kind === "approve" ? (index === 0 ? "approve" : "decline") : `o${index + 1}`, label })) } : {}), ...(spec.app ? { app: spec.app } : {}), ...(spec.offerSave ? { offerSave: true } : {}), ...(spec.retry ? { retry: true } : {}),
      ...(spec.kind === "login" && spec.vault ? { vault: spec.vault, ...(spec.socialOnly ? { socialOnly: true } : {}) } : {}),
      ...(spec.kind === "approve" && spec.site ? { site: spec.site } : {}), ...(spec.kind === "approve" && spec.verb ? { verb: spec.verb } : {}), ...(spec.kind === "approve" && spec.pairs?.length ? { pairs: spec.pairs.map((pair) => ({ ...pair })) } : {}),
      // 넓힌 칸(request-card.ts — 작업 서버의 스위치가 켜졌을 때만 runner.ts 가 싣는다)
      ...(spec.recommended !== undefined ? { recommended: spec.recommended } : {}), ...(spec.multiple ? { multiple: true } : {}), ...(spec.service ? { service: spec.service } : {}), ...(spec.username ? { username: spec.username } : {}), ...(spec.password ? { password: true } : {}), ...(spec.title ? { title: spec.title } : {}), ...(spec.answerMessage ? { answerMessage: spec.answerMessage } : {}),
    };
    this.items.push(request);
    return request;
  }

  /** 답 — pending 인 그 카드이고 종류에 맞는 답일 때만 닫고 돌려준다. 아니면 null(아무것도 바뀌지 않는다) */
  answer(id: string, answer: RequestAnswer): AgentRequest | null {
    const request = this.items.find((item) => item.id === id);
    if (!request || request.status !== "pending" || !answerFits(request, answer)) return null;
    request.status = answer.action === "dismiss" ? "dismissed" : "answered";
    request.closedAt = this.now();
    return request;
  }

  /** 작업이 끝날 때(기다리다 시간이 지남 · 멈춤) — 대기 중이던 카드는 expired */
  closeAll() { const at = this.now(); for (const item of this.items) if (item.status === "pending") { item.status = "expired"; item.closedAt = at; } }

  get pending(): AgentRequest | null { return this.items.find((item) => item.status === "pending") ?? null; }
  /** 대기 중인 카드의 한 줄을 바꾼다 — 손님 차례 동안 막다른 까닭이 새로 생겼을 때(엔진만 부른다 · 번호 · 종류는 그대로) */
  renote(message: string) { const pending = this.pending; if (pending) pending.message = message; }
  /** 지난 카드까지(최근 20장) — 사본 */
  list(): AgentRequest[] { return this.items.slice(-20).map((item) => ({ ...item, ...(item.options ? { options: item.options.map((option) => ({ ...option })) } : {}), ...(item.pairs ? { pairs: item.pairs.map((pair) => ({ ...pair })) } : {}) })); }
}

/** 예전 작업 서버(요청 장부가 없던 때)의 handoff 를 같은 틀로 읽는다 — 화면이 한 가지 모양만 그리게 */
export function requestFromHandoff(handoff: { reason: HandoffReason; message: string; since: number; offerSave?: boolean; retry?: boolean; approve?: { app: string } } | null | undefined): AgentRequest | null {
  if (!handoff) return null;
  const kind: RequestKind = handoff.reason === "login" ? "login" : "browser";
  return { id: "", kind, status: "pending", reason: handoff.reason, message: handoff.message, since: handoff.since, screen: !handoff.approve, ...(handoff.approve ? { app: handoff.approve.app } : {}), ...(handoff.offerSave ? { offerSave: true } : {}), ...(handoff.retry ? { retry: true } : {}) };
}
