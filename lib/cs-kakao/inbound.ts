import { csReplyEnabled } from "../cs-reply/config";
import { defaultReplyStore, type ReplyStore } from "../cs-reply/store";
import { landingSiteNameById } from "../landing/repository";
import { checkRateLimit } from "../rate-limit";
import { KAKAO_LIMITS, csKakaoEnabled } from "./config";
import { KAKAO_CUSTOMER } from "./copy";
import { decideKakaoEvent, isKakaoReplyRequest, readKakaoEvent, skillResponse, type SkillResponse } from "./events";
import { kakaoNoticeText } from "./notice";
import { defaultKakaoStore, type KakaoStore } from "./store";

/*
 * 카카오 챗봇 스킬 요청 받기(app/api/inbound/kakao/[token]) — 로그인 없는 공개 길이다. 카카오는 같은 요청에 5초 안에 스킬 응답 2.0 을 기다린다(고정).
 *   검증 둘(카카오는 서명을 붙이지 않는다): ① 주소 끝의 열쇠(무작위 32바이트) ② 스킬 '헤더값 입력'에 넣은 가게별 비밀 값(머리말 x-oneulstart-key).
 *     저장소에는 둘 다 해시만(그대로는 사장님에게 다시 보여 줄 봉인 사본뿐). 어느 하나라도 틀리면 404(있는지도 알리지 않는다).
 *     ③ 처음 받은 봇 번호(bot.id — 끝의 '!'를 뗀 꼴)를 연결에 잡아 두고, 그 뒤 다른 봇의 요청은 404. 관리자센터 봇 테스트는 대화를 만들지 않고 연결 한 줄만.
 *   스위치가 꺼졌거나 열쇠 모양이 틀리면 404 — 길은 몸을 읽기 전에 kakaoInboundOpen 으로 먼저 본다.
 *   이 길은 AI 를 부르지 않는다 — 정해 둔 말(접수 한 줄 · 안내 + 단추 · 동의 확인 · 거절 확인 · 보낸 답 다시 내주기)만 돌려준다.
 *   (scripts/rule-kakao-channel.test.ts 가 가져오기 그래프로 본다.) 손님 글 · 사용자 값 · 열쇠 · 비밀 값은 기록(로그)에 남기지 않는다.
 *   보낸 답 내주기(이벤트 블록 요청) — 그 답이 이때 '보냄'이 되고 대화는 답한 것으로(보내기 시작 뒤 손님 새 말이 없을 때). 이 요청에서 무엇이든 실패하면
 *     200 이 아닌 값(500)으로 답한다 — 200 + 안내 글이면 카카오가 그 글을 사장님 답으로 손님에게 보내고 돈이 나간다.
 *   한계: 안내는 응답 몸에 실은 때 '보냄'으로 친다 — 카카오가 그 응답을 손님에게 실제로 보였는지(5초를 넘겼는지)는 우리가 알 수 없다.
 *     그래서 동의는 그 안내의 단추로 온 값(extra)일 때만 잡고, 단추를 다는 응답에는 늘 안내 글을 다시 싣는다(events.ts — 안내 없는 단추는 없다).
 */
type Env = Record<string, string | undefined>;
export type KakaoInboundDeps = {
  env?: Env;
  now?: () => number;
  store?: KakaoStore;
  replyStore?: ReplyStore;
  siteName?: (siteId: string) => Promise<string | null>;
  /** 연결마다 1분 한도 — 넘으면 false(적지 않고 '잠시 뒤' 한 줄) */
  allow?: (connectionId: string) => Promise<boolean>;
};
export type KakaoInboundResult = { status: 200 | 400 | 404 | 500; body: SkillResponse | null };

/** 받는 주소 끝 열쇠 · 헤더 비밀 값 — 32바이트 base64url(43자) */
export const KAKAO_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

async function sha256(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export const kakaoTokenHash = (token: string) => sha256(`oneulstart:kakao:token:v1:${token}`);
export const kakaoSecretHash = (secret: string) => sha256(`oneulstart:kakao:secret:v1:${secret}`);
/** 같은 길이 해시 비교 — 앞에서 틀린 자리를 시간으로 알리지 않는다 */
function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

/** 받는 길이 몸을 읽기 전에 — 스위치가 꺼졌거나 열쇠 모양이 틀리면 무엇을 보내도 404 */
export function kakaoInboundOpen(token: string, env: Env = process.env): boolean {
  return csKakaoEnabled(env) && KAKAO_TOKEN_PATTERN.test(token);
}

const iso = (now: number) => new Date(now).toISOString();
const defaultAllow = async (connectionId: string) => (await checkRateLimit("kakao-in", connectionId, { limit: KAKAO_LIMITS.eventsPerMinute, windowMs: 60_000 })).ok;

export async function handleKakaoInbound(token: string, secret: string | null, body: unknown, deps: KakaoInboundDeps = {}): Promise<KakaoInboundResult> {
  const env = deps.env ?? process.env;
  const hidden: KakaoInboundResult = { status: 404, body: null };
  if (!csKakaoEnabled(env) || !KAKAO_TOKEN_PATTERN.test(token)) return hidden;
  // 답 내주기 요청인지는 손님 글을 보지 않는 값싼 읽기로 먼저 안다(그 요청의 실패는 200 이 아니게). 손님 글 판정은 열쇠 · 헤더 확인 뒤에만
  const replyRequest = isKakaoReplyRequest(body);
  try {
    return await inboundAfterOpen(token, secret, body, deps, env);
  } catch (error) {
    if (replyRequest) return { status: 500, body: null };
    throw error;
  }
}

async function inboundAfterOpen(token: string, secret: string | null, body: unknown, deps: KakaoInboundDeps, env: Env): Promise<KakaoInboundResult> {
  const hidden: KakaoInboundResult = { status: 404, body: null };
  const store = deps.store ?? defaultKakaoStore();
  const connection = await store.connectionByToken(await kakaoTokenHash(token));
  if (!connection) return hidden;
  // 헤더 비밀 값 — 모양이 틀려도 해시를 재서 비교한다(틀린 까닭을 시간으로 가르지 않는다)
  if (!sameHash(await kakaoSecretHash(typeof secret === "string" ? secret.trim() : ""), connection.secretHash) || !KAKAO_TOKEN_PATTERN.test((secret ?? "").trim())) return hidden;
  // 손님 글 판정(주소뿐 · 거절 · 민감)은 열쇠 · 헤더가 맞은 요청에서만 — 모두 글 길이에 비례하는 시간
  const event = readKakaoEvent(body);
  if (event.kind === "ignore") return { status: 400, body: null };
  const now = (deps.now ?? Date.now)();
  const touch = async () => { if (!connection.lastEventAt || now - Date.parse(connection.lastEventAt) > KAKAO_LIMITS.touchEveryMs) await store.updateConnection(connection.id, { lastEventAt: iso(now) }, now).catch(() => null); };
  // 관리자센터 봇 테스트 — 손님 대화를 만들지 않고 봇 번호도 잡지 않는다(테스트 봇 번호가 운영 봇 자리를 차지하지 않게 — 대조 #966 2차 a9). 연결됨 표시만
  if (event.kind === "test") { await touch(); return { status: 200, body: skillResponse({ texts: [KAKAO_CUSTOMER.builderTest], buttons: false }) }; }
  // 처음 받은 봇만 — 다른 봇이 같은 주소 · 값을 쓰면 받지 않는다(번호는 끝의 '!'를 뗀 꼴 — events.ts)
  if (!(await store.claimBot(connection.id, event.bot))) return hidden;
  await touch();

  // 사장님이 보낸 답 다시 내주기 — 이벤트 블록이 우리 스킬을 부름. 같은 손님 대화의 보낸 답 · 내주는 시간 안의 것만(손님 말로 적지 않는다)
  if (event.kind === "reply") {
    const thread = await store.threadByUser(connection.id, event.user);
    const message = thread ? await store.messageById(thread.id, event.replyId) : null;
    if (!thread || !message || message.dir !== "out" || message.state === "failed" || now - Date.parse(message.createdAt) > KAKAO_LIMITS.replyServeMs) return hidden;
    // 카카오가 그 답을 그리러 왔다 — 보내는 중 · 갔는지 모름이던 줄은 이때 보냄(조건부 — 처음 한 번만 대화를 고친다).
    //   순서(대조 #966 2차 a5 · b1): 말 목록 읽기 → 상태 바꾸기 → 대화 고치기. 대화 고치기가 실패하면 상태를 옛 상태로 되돌리고(조건부) 던진다 —
    //   500 을 준 줄은 보냄이 아니고, 카카오가 다시 부르면 그때 제대로 보냄 · 답함이 된다.
    if (message.state !== "done") {
      // 보내기를 시작한 뒤 손님 새 말이 있으면 답한 것으로 적지 않는다(톡톡과 같은 기준)
      const later = (await store.listMessages(thread.id)).some((item) => item.dir === "in" && item.seq > message.seq);
      if (await store.setMessageState(message.id, thread.id, "done", ["sending", "unknown"])) {
        try {
          await store.patchOwner(thread.id, connection.siteId, later ? { lastOutAt: iso(now) } : { lastOutAt: iso(now), answeredAt: iso(now) }, now);
        } catch (error) {
          await store.setMessageState(message.id, thread.id, message.state, ["done"]).catch(() => false);
          throw error;
        }
      }
    }
    return { status: 200, body: skillResponse({ texts: [message.text], buttons: false }) };
  }

  if (!(await (deps.allow ?? defaultAllow)(connection.id).catch(() => false))) return { status: 200, body: skillResponse({ texts: [KAKAO_CUSTOMER.busy], buttons: false }) };
  const existing = await store.threadByUser(connection.id, event.user);
  // AI 답 초안이 켜진 홈페이지일 때만 안내를 보낸다(안내가 없으면 동의 단추도 없고, 그 손님 말은 AI 에 가지 않는다)
  const aiOn = csReplyEnabled(env) && (await (deps.replyStore ?? defaultReplyStore()).readSite(connection.siteId).catch(() => null))?.enabled === true;
  // 고르기 전이고 AI 답 초안이 켜진 홈페이지면 안내 글을 늘 만든다 — 단추를 다는 응답에는 안내 글이 함께 간다(events.ts)
  const choosing = aiOn && (existing?.aiChoice ?? "none") === "none";
  const notice = choosing ? kakaoNoticeText((await (deps.siteName ?? landingSiteNameById)(connection.siteId).catch(() => null)) ?? "") : "";
  const facts = existing ? { noticeAt: existing.noticeAt, aiChoice: existing.aiChoice, consentAt: existing.consentAt, lastOutAt: existing.lastOutAt } : null;
  const decision = decideKakaoEvent(event, facts, { aiOn, now: iso(now), notice });
  // 빈 발화 · 안내할 것 없음 — 대화를 만들지도 적지도 않는다
  if (!decision.ensureThread) return { status: 200, body: skillResponse(decision.reply) };
  const thread = existing ?? await store.ensureThread(connection.id, connection.siteId, event.user, now);
  // 순서: ① 잡기(안내 · 동의 · 거절 — 조건부라 하나만) ② 대화 줄(받은 때 · 마지막 글) ③ 말 ④ 잡은 쪽만 안내 · 확인
  const won = decision.claim === "notice" ? await store.claimNotice(thread.id, now)
    : decision.claim === "consent" ? await store.claimConsent(thread.id, now)
      : decision.claim === "refuse" ? await store.claimRefusal(thread.id, now) : false;
  if (decision.thread) await store.patchInbound(thread.id, decision.thread, now);
  for (const message of decision.messages) await store.addMessage(thread.id, message, now);
  const claimed = won ? decision.claimed : undefined;
  for (const message of claimed?.messages ?? []) await store.addMessage(thread.id, message, now);
  // 동의를 잡지 못한 동의 단추 말(이미 거절 · 동의함)도 대화에 남긴다 — AI 재료는 아니다
  if (decision.claim === "consent" && !won) await store.addMessage(thread.id, { dir: "in", text: event.text, aiOk: false }, now);
  return { status: 200, body: skillResponse(claimed?.reply ?? decision.reply) };
}
