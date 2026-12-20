import { KAKAO_EVENT_NAME, KAKAO_LIMITS, KAKAO_REPLY_PARAM, kakaoEventOrigin } from "./config";

/*
 * 카카오 Event API 한 번 — 사장님이 [카카오로 보내기]를 눌렀을 때만 부른다(우리가 혼자 보내지 않는다).
 *   POST https://bot-api.kakao.com/v2/bots/{botId}/talk · Authorization: KakaoAK {REST API 키}(문서 그대로).
 *   글은 싣지 않는다 — 이벤트 블록이 우리 스킬을 다시 부르고(params 의 답 번호), 우리가 저장해 둔 사장님 글을 그대로 돌려준다(inbound.ts).
 *   받는 사람은 botUserKey 하나(문서: 요청당 100명까지 · 채널 친구에게만 · 1건 15원 — 성공 건만).
 * 키는 Authorization 머리말로만 보내고 기록(로그) · 오류 글에 넣지 않는다. 다른 주소로 넘어가지 않는다 — redirect: manual 로 받고 3xx 는 실패.
 * 결과(문서 '이벤트 블록 호출 API' 응답 status · FAIL 안내 문구표):
 *   SUCCESS → 요청을 받았음(taskId 를 돌려준다). 실제로 손님에게 갔는지는 이벤트 블록이 우리 스킬을 부를 때 · 발송 결과 조회 API 로 안다 — 그래서 '보냄'이 아니라 '보내는 중'.
 *   HTTP 401 · 403 → 몸과 상관없이 키 틀림(카카오 표준 오류 몸 {msg, code} 에는 status 가 없다).
 *   FAIL → 확실히 안 감. 안내 문구로 가른다: appKey(키) · 월렛(잔액 · 연결) · 봇 · 채널 · 이벤트 이름(설정) · 그 밖.
 *   ERROR · 5xx · 시간 넘음 · 끊김 · 2xx 인데 결과를 읽을 수 없음 → 갔는지 모름. 다시 보내라고 하지 않는다(손님에게 두 번 갈 수 있다).
 *   결과 없는 4xx · 3xx → 실패.
 */
type Env = Record<string, string | undefined>;
export type KakaoSendOutcome = { ok: true; taskId?: string } | { ok: false; code: "key_invalid" | "wallet" | "setup" | "failed" | "unknown" };
const TASK = /^[A-Za-z0-9_-]{1,128}$/;

const KEY_FAIL = /appkey|app key/i;
const WALLET_FAIL = /funds|wallet/i;
const SETUP_FAIL = /bot id|profile id|event name|not connected|dsp account|skill server ip/i;

export async function sendKakaoEvent(
  input: { key: string; bot: string; user: string; replyId: string },
  deps: { fetch?: typeof fetch; env?: Env } = {},
): Promise<KakaoSendOutcome> {
  const doFetch = deps.fetch ?? fetch;
  let response: Response;
  try {
    response = await doFetch(`${kakaoEventOrigin(deps.env)}/v2/bots/${encodeURIComponent(input.bot)}/talk`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `KakaoAK ${input.key}` },
      body: JSON.stringify({ event: { name: KAKAO_EVENT_NAME }, user: [{ type: "botUserKey", id: input.user }], params: { [KAKAO_REPLY_PARAM]: input.replyId } }),
      signal: AbortSignal.timeout(KAKAO_LIMITS.sendTimeoutMs),
      redirect: "manual",
    });
  } catch {
    return { ok: false, code: "unknown" };
  }
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) return { ok: false, code: "failed" };
  if (response.status === 401 || response.status === 403) return { ok: false, code: "key_invalid" };
  const data = await response.json().catch(() => null) as { status?: unknown; message?: unknown; taskId?: unknown } | null;
  const status = data && typeof data === "object" && typeof data.status === "string" ? data.status : null;
  const message = data && typeof data.message === "string" ? data.message : "";
  if (response.ok && status === "SUCCESS") return typeof data?.taskId === "string" && TASK.test(data.taskId) ? { ok: true, taskId: data.taskId } : { ok: true };
  if (status === "FAIL") {
    if (KEY_FAIL.test(message)) return { ok: false, code: "key_invalid" };
    if (WALLET_FAIL.test(message)) return { ok: false, code: "wallet" };
    if (SETUP_FAIL.test(message)) return { ok: false, code: "setup" };
    return { ok: false, code: "failed" };
  }
  if (status === "ERROR") return { ok: false, code: "unknown" };
  if (status === null && response.status >= 400 && response.status < 500) return { ok: false, code: "failed" };
  return { ok: false, code: "unknown" };
}
