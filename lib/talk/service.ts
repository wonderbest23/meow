import { TALK_LIMITS } from "./config";
import { accountLimit } from "../account-limits";
import { talkGate, type TalkGate, type TalkIdentity } from "./gate";
import { dailyLimitLine } from "./limits";
import { TALK_MESSAGES, type TalkHistoryTurn, type TalkRequest } from "./protocol";
import { ATTACH_REFUSED, parseTalkAttachments } from "./attach";
import { talkExtrasOn } from "./extras";
import { siteFront } from "./result-link";

/*
 * /api/talk 가 AI 를 부르기 전에 거치는 문과 상한 — next 전용 기능을 쓰지 않아 시험이 그대로 돈다(scripts/talk-engine.test.ts).
 * 순서: 문(꺼짐 404 · 로그인 401 · 운영자 403 — 손님에게 열기를 켜면 손님도 통과) → 요청 모양(400) → AI 연결 없음(503) → 사업별 AI 비용 상한(429) → 하루 말 횟수(429, 여기서 한 번 센다 · 운영자/손님 한도가 다르다).
 * 거절된 말 · 같은 번호로 다시 보낸 말은 하루 횟수에 세지 않는다. 한도 문구에는 다시 차는 시각을 넣는다(lib/talk/limits.ts). 상한에 닿으면 "오늘은 여기까지"라고 정직하게 답한다.
 */
export type TalkAdmissionDeps = {
  env?: Record<string, string | undefined>;
  isOperator(email: string | null): boolean;
  /** AI 연결(열쇠)이 있는가 */
  modelReady(): boolean;
  /** 이 사업의 무료 AI 비용 상한에 닿았는가(lib/llm/plan-cost-cap.ts) */
  planCapReached(planId: string | undefined): Promise<boolean>;
  /** 오늘 말 횟수를 하나 올리고, 상한 안이면 true(기존 공유 한도 카운터). 넘었으면 다시 차기까지 남은 초를 함께 */
  countDailyTurn(userId: string, limit: number): Promise<boolean | { ok: boolean; retryAfterSeconds: number }>;
  /** 이 말 번호(clientMsgId)를 오늘 처음 받는가 — 같은 말을 다시 보낸 것이면 false(하루 횟수를 두 번 세지 않는다). 없으면 언제나 처음 */
  firstMessage?(userId: string, clientMsgId: string): Promise<boolean>;
  now?(): number;
};
export type TalkRefusal = { ok: false; status: number; code: string; message: string };
export type TalkAdmission = { ok: true; identity: TalkIdentity; request: TalkRequest } | TalkRefusal;

const PLAN_ID = /^[^\s\u0000-\u001f]{1,120}$/;
const refuse = (status: number, code: string, message: string): TalkRefusal => ({ ok: false, status, code, message });

export function parseTalkRequest(body: unknown): TalkRequest | null {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
  const message = typeof input?.message === "string" ? input.message.trim() : "";
  // 사진 · 파일(lib/talk/attach.ts) — 모양이 틀리면 말 전체를 받지 않는다. 첨부가 있으면 글 없이도 보낼 수 있다
  const attached = parseTalkAttachments(input?.attachments);
  if (!input || !attached.ok || (!message && !attached.items.length) || message.length > TALK_LIMITS.message) return null;
  if (input.planId !== undefined && input.planId !== null && (typeof input.planId !== "string" || !PLAN_ID.test(input.planId))) return null;
  const history: TalkHistoryTurn[] = (Array.isArray(input.history) ? input.history : []).flatMap((item) => {
    const turn = (item ?? {}) as Record<string, unknown>;
    return (turn.role === "user" || turn.role === "assistant") && typeof turn.text === "string" && turn.text.trim() ? [{ role: turn.role as TalkHistoryTurn["role"], text: turn.text.slice(0, TALK_LIMITS.historyText) }] : [];
  }).slice(-TALK_LIMITS.historyTurns);
  const shown = (Array.isArray(input.shown) ? input.shown : []).filter((choice): choice is string => typeof choice === "string" && choice.length > 0 && choice.length <= 60).slice(0, 6);
  const runId = typeof input.runId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(input.runId) ? input.runId : "";
  const reported = (input.report ?? {}) as Record<string, unknown>;
  // site: 결과 링크 카드의 사이트 — 첫 화면 주소로만 받는다(경로 · 쿼리는 버린다 — lib/talk/result-link.ts)
  const site = siteFront(reported.site);
  const report = typeof reported.runId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(reported.runId) ? { runId: reported.runId, ...(site ? { site } : {}) } : null;
  const clientMsgId = typeof input.clientMsgId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(input.clientMsgId) ? input.clientMsgId : "";
  // 줄 세웠던 부탁을 다시 보낸 숨은 차례(lib/talk/tools.ts WORK_ONE_AT_A_TIME.queued) — 처음 보낸 말 번호만. 결과 차례와 함께 오면 결과 차례로 본다
  const againOf = ((input.again ?? {}) as Record<string, unknown>).of;
  const again = !report && typeof againOf === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(againOf) ? { of: againOf } : null;
  const replied = (input.replyTo ?? {}) as Record<string, unknown>;
  const quote = typeof replied.text === "string" ? replied.text.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  // 앞 차례 보기 칩과 같은 말 = 그 칩을 눌러 보낸 말(명세 02 §2-2 context — 어느 단추인지)
  const choice = shown.indexOf(message);
  return { ...(clientMsgId ? { clientMsgId } : {}), ...(choice >= 0 ? { context: { kind: "choice" as const, index: choice } } : {}), ...(quote ? { replyTo: { text: quote, role: replied.role === "user" ? "user" as const : "assistant" as const } } : {}), ...(typeof input.planId === "string" ? { planId: input.planId } : {}), message, history, ...(shown.length ? { shown } : {}), ...(runId ? { runId } : {}), ...(report ? { report } : {}), ...(again ? { again } : {}), ...(attached.items.length ? { attachments: attached.items } : {}), ...(input.channel === "voice" ? { channel: "voice" as const } : {}), ...(input.deviceBrowser === true ? { deviceBrowser: true as const } : {}) };
}

export async function admitTalkTurn(identity: TalkIdentity | null, body: unknown, deps: TalkAdmissionDeps): Promise<TalkAdmission> {
  const gate: TalkGate = talkGate(identity, deps);
  if (!gate.ok) return refuse(gate.status, gate.code, gate.message);
  // 첨부를 받을 수 없는 까닭은 따로 알린다(개수 · 형식 · 크기) — 글은 입력창으로 돌아간다
  const attached = parseTalkAttachments((body as { attachments?: unknown } | null)?.attachments);
  if (!attached.ok) return refuse(400, "TALK_BAD_ATTACHMENT", ATTACH_REFUSED[attached.why]);
  if (attached.items.length && !talkExtrasOn(gate.sees, deps.env)) return refuse(403, "TALK_ATTACH_CLOSED", "사진 · 파일 보내기는 아직 준비 중이에요.");
  const request = parseTalkRequest(body);
  if (!request) return refuse(400, "TALK_BAD_REQUEST", "보낸 말을 읽지 못했어요. 조금 짧게 다시 보내 주세요.");
  if (!deps.modelReady()) return refuse(503, "TALK_NOT_READY", TALK_MESSAGES.closed);
  if (await deps.planCapReached(request.planId).catch(() => false)) return refuse(429, "TALK_PLAN_CAP", TALK_MESSAGES.planCap);
  // 계정 한도 표(lib/account-limits.ts, 내 설정과 같은 값) — 모두에게 열기(기본 켜짐)면 로그인한 모두가 운영자 값 TALK_DAILY_TURN_LIMIT, 닫으면 손님은 TALK_CUSTOMER_DAILY_TURNS
  const limit = accountLimit("talk-turns", gate.operator, deps.env);
  if (limit <= 0) return refuse(429, "TALK_DAILY_LIMIT", TALK_MESSAGES.dailyLimit);
  // 같은 말을 다시 보낸 것(보내기 실패 뒤 [다시 보내기])이면 세지 않는다
  const first = request.clientMsgId && deps.firstMessage ? await deps.firstMessage(gate.identity.userId, request.clientMsgId).catch(() => true) : true;
  if (first) {
    const counted = await deps.countDailyTurn(gate.identity.userId, limit);
    const ok = typeof counted === "boolean" ? counted : counted.ok;
    if (!ok) return refuse(429, "TALK_DAILY_LIMIT", typeof counted === "boolean" || !counted.retryAfterSeconds ? TALK_MESSAGES.dailyLimit : dailyLimitLine(counted.retryAfterSeconds, deps.now?.() ?? Date.now()));
  }
  return { ok: true, identity: gate.identity, request };
}
