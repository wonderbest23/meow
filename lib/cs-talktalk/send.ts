import { TALKTALK_LIMITS, talktalkSendUrl } from "./config";

/*
 * 톡톡 보내기 API 한 번 — 사장님이 [톡톡으로 보내기]를 눌렀을 때만 부른다(우리가 혼자 보내지 않는다).
 * 키는 Authorization 머리말로만 보내고 기록(로그) · 오류 글에 넣지 않는다. 다른 주소로 넘어가지 않는다 — redirect: manual 로 받고 3xx 는 실패로 본다
 * (Cloudflare Workers 는 redirect: error 를 받지 않는다 — 운영에서 부를 때마다 실패한다).
 * 결과(문서 오류 명세 '공통 오류 코드표'): 00 성공 · 01 키(Authorization)가 틀렸거나 지났음 · 02 보낸 글 모양이 틀림 · 99 그 밖 실패.
 *   키를 '틀림'으로 바꾸는 것은 01 하나뿐 — 401 · 403 같은 응답 번호만으로는 바꾸지 않는다(문서에 없는 뜻이다).
 * 시간이 넘으면 '갔는지 모름'(unknown) — 다시 보내라고 하지 않는다(손님에게 두 번 갈 수 있다).
 * notify: 사장님 답처럼 손님이 대화창을 떠난 뒤 가는 말은 알림을 붙인다(문서 'send 이벤트' — 챗봇이 특정 사건으로 보내는 세 번째 경우,
 *   options.notification). 손님 말에 바로 답하는 안내 · 거절 확인(같은 응답 몸)에는 붙이지 않는다.
 */
type Env = Record<string, string | undefined>;
export type SendOutcome = { ok: true } | { ok: false; code: "key_invalid" | "bad_request" | "failed" | "unknown" };

export async function sendTalkText(
  input: { key: string; user: string; text: string; notify?: boolean },
  deps: { fetch?: typeof fetch; env?: Env } = {},
): Promise<SendOutcome> {
  const doFetch = deps.fetch ?? fetch;
  let response: Response;
  try {
    response = await doFetch(talktalkSendUrl(deps.env), {
      method: "POST",
      headers: { "Content-Type": "application/json;charset=UTF-8", Authorization: input.key },
      body: JSON.stringify({ event: "send", user: input.user, textContent: { text: input.text }, ...(input.notify ? { options: { notification: true } } : {}) }),
      signal: AbortSignal.timeout(TALKTALK_LIMITS.sendTimeoutMs),
      redirect: "manual",
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { ok: false, code: name === "TimeoutError" || name === "AbortError" ? "unknown" : "failed" };
  }
  // 다른 주소로 넘기려는 답(3xx)은 따라가지 않고 실패로 본다 — 키를 다른 곳에 보내지 않는다
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) return { ok: false, code: "failed" };
  const data = await response.json().catch(() => null) as { success?: unknown; resultCode?: unknown } | null;
  if (response.ok && data?.success === true && data.resultCode === "00") return { ok: true };
  if (data?.resultCode === "01") return { ok: false, code: "key_invalid" };
  if (data?.resultCode === "02") return { ok: false, code: "bad_request" };
  return { ok: false, code: "failed" };
}
