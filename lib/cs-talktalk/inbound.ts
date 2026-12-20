import { csReplyEnabled } from "../cs-reply/config";
import { defaultReplyStore, type ReplyStore } from "../cs-reply/store";
import { landingSiteNameById } from "../landing/repository";
import { checkRateLimit } from "../rate-limit";
import { TALKTALK_LIMITS, csTalktalkEnabled } from "./config";
import { REFUSE_BUTTON, decideTalkEvent, inAfter, readTalkEvent, syncReplyBody } from "./events";
import { talkNoticeText } from "./notice";
import { defaultTalkStore, type TalkStore } from "./store";

/*
 * 톡톡이 우리 주소로 보내는 일 받기(app/api/inbound/talktalk/[token]) — 로그인 없는 공개 길이다.
 *   주소 끝의 열쇠(무작위 32바이트)로 연결을 찾는다. 저장소에는 열쇠의 해시만 있다(열쇠 그대로는 사장님에게 다시 보여 줄 봉인 사본뿐).
 *   스위치가 꺼졌거나 열쇠가 틀리면 404(있는지도 알리지 않는다 — 길은 몸을 읽기 전에 talkInboundOpen 으로 먼저 본다). 그 밖에는 늘 200 — 톡톡은 5초 안에 답을 기다린다.
 *   우리가 보낸 말의 echo 는 적지 않고, 보내는 중 · 갔는지 모름이던 그 줄을 보냄으로 바꾼다.
 *   손님 말 · 상담사 답을 적고, 할 일(events.ts)이 안내 · 거절 확인을 정하면 같은 응답에 싣는다(안내 아래에는 [AI 빼고] 빠른 답 단추). AI 는 부르지 않는다.
 *   안내 · 거절은 조건부 update 로 먼저 잡고(같은 손님의 일이 거의 동시에 둘 와도 한 번), 거절은 말보다 먼저 적는다(그 사이 연 초안이 AI 를 부르지 않게).
 *   한계(대조 7): 안내는 응답 몸에 실은 때 '보냄'으로 친다 — 톡톡이 그 몸을 손님에게 실제로 보였는지는 우리가 알 수 없다(5초를 넘기거나 버려져도).
 *     안내의 echo 로 확인하는 길은 쓰지 않는다(echo 가 안 오는 설정이면 영영 AI 를 못 쓴다). 그래서 거절은 단추 · 글 어느 쪽으로도 언제든 받는다.
 * 이 파일은 AI 를 부르는 코드를 가져오지 않는다(scripts/rule-talktalk.test.ts 가 가져오기 그래프로 본다).
 * 손님 글 · 사용자 값 · 열쇠는 기록(로그)에 남기지 않는다.
 */
type Env = Record<string, string | undefined>;
export type InboundDeps = {
  env?: Env;
  now?: () => number;
  store?: TalkStore;
  replyStore?: ReplyStore;
  siteName?: (siteId: string) => Promise<string | null>;
  /** 연결마다 1분 한도 — 넘으면 false(적지 않고 200) */
  allow?: (connectionId: string) => Promise<boolean>;
};
export type InboundResult = { status: 200 | 404; body: Record<string, unknown> | null };

/** 받는 주소 끝 열쇠 — 32바이트 base64url(43자) */
export const TALK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function talkTokenHash(token: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`oneulstart:talktalk:v1:${token}`)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 받는 길이 몸을 읽기 전에 — 스위치가 꺼졌거나 열쇠 모양이 틀리면 무엇을 보내도 404 */
export function talkInboundOpen(token: string, env: Env = process.env): boolean {
  return csTalktalkEnabled(env) && TALK_TOKEN_PATTERN.test(token);
}

/** 몸을 바이트로 재며 읽기 — 한도를 넘으면 더 읽지 않고 null(길이 머리말이 없어도) */
export async function readCappedText(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel().catch(() => undefined); return null; }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } catch {
    return "";
  }
}

const iso = (now: number) => new Date(now).toISOString();
const defaultAllow = async (connectionId: string) => (await checkRateLimit("talktalk-in", connectionId, { limit: TALKTALK_LIMITS.eventsPerMinute, windowMs: 60_000 })).ok;

export async function handleTalkInbound(token: string, body: unknown, deps: InboundDeps = {}): Promise<InboundResult> {
  const env = deps.env ?? process.env;
  const quiet: InboundResult = { status: 200, body: null };
  if (!csTalktalkEnabled(env) || !TALK_TOKEN_PATTERN.test(token)) return { status: 404, body: null };
  const store = deps.store ?? defaultTalkStore();
  const connection = await store.connectionByToken(await talkTokenHash(token));
  if (!connection) return { status: 404, body: null };
  const event = readTalkEvent(body);
  if (event.kind === "ignore") return quiet;
  if (!(await (deps.allow ?? defaultAllow)(connection.id).catch(() => false))) return quiet;

  const now = (deps.now ?? Date.now)();
  if (!connection.lastEventAt || now - Date.parse(connection.lastEventAt) > TALKTALK_LIMITS.touchEveryMs) await store.updateConnection(connection.id, { lastEventAt: iso(now) }, now).catch(() => null);
  const existing = await store.threadByUser(connection.id, event.user);
  // AI 답 초안이 켜진 홈페이지일 때만 안내를 보낸다(안내가 없으면 그 손님 말은 AI 에 가지 않는다)
  const aiOn = csReplyEnabled(env) && (await (deps.replyStore ?? defaultReplyStore()).readSite(connection.siteId).catch(() => null))?.enabled === true;
  const notice = aiOn && event.kind === "open" ? talkNoticeText((await (deps.siteName ?? landingSiteNameById)(connection.siteId).catch(() => null)) ?? "") : "";
  const recent = event.kind === "echo" && event.source !== "partner" && existing ? await store.listMessages(existing.id, 20) : [];
  const recentOut = recent.flatMap((message) => (message.dir === "out" || message.dir === "notice" || message.dir === "auto"
    ? [{ id: message.id, text: message.text, at: message.createdAt, state: message.state, echoed: message.echoed, inAfter: inAfter(recent, message.id) }]
    : []));
  const decision = decideTalkEvent(event, existing ? { noticeAt: existing.noticeAt, age: existing.age, aiChoice: existing.aiChoice, standby: existing.standby, lastInAt: existing.lastInAt, lastOutAt: existing.lastOutAt } : null, { aiOn, now: iso(now), notice, recentOut });
  if (decision.confirm && existing) {
    const { id, from, consume, answered } = decision.confirm;
    // 갔는지 모름이던 답이 보냄이 됐다 — 그 뒤 손님 말이 없으면 대화도 답한 것으로(목록의 '답할 문의'에서 빠진다)
    if (await store.confirmEcho(id, existing.id, from, consume) && answered) await store.patchInbound(existing.id, { lastOutAt: iso(now), answeredAt: iso(now) }, now);
  }
  if (!decision.ensureThread) return quiet;
  const thread = existing ?? await store.ensureThread(connection.id, connection.siteId, event.user, now);
  // 순서: ① 잡기(안내 · 거절 — 조건부라 하나만) ② 대화 줄(받은 때 · 마지막 글 — 말 적기가 실패해도 목록에 뜬다) ③ 말 ④ 잡은 쪽만 안내 · 확인
  const won = decision.claim === "notice" ? await store.claimNotice(thread.id, now) : decision.claim === "refuse" ? await store.claimRefusal(thread.id, now) : false;
  const claimed = won ? decision.claimed : undefined;
  const reply = claimed ? syncReplyBody(claimed.reply.text, claimed.reply.refuseButton ? [REFUSE_BUTTON] : []) : null;
  try {
    if (decision.thread) await store.patchInbound(thread.id, decision.thread, now);
    for (const message of decision.messages) await store.addMessage(thread.id, message, now);
    for (const message of claimed?.messages ?? []) await store.addMessage(thread.id, message, now);
  } catch (error) {
    // 안내 · 확인을 잡은 뒤 적기가 실패해도 그 몸은 돌려준다 — 몸이 곧 손님에게 가는 안내다(잡아 둔 '안내 보냄'이 거짓이 되지 않게).
    // 잡지 않은 일은 예전처럼 던진다(받는 길이 200 · 빈 몸으로 답한다)
    if (!reply) throw error;
    const code = error instanceof Error && /^[A-Z_]{3,40}$/.test(error.message) ? error.message : "unknown";
    console.warn("[cs-talktalk]", JSON.stringify({ event: "inbound_write_failed", code }));
  }
  return { status: 200, body: reply };
}
