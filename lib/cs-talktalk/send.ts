import { TALKTALK_LIMITS, talktalkSendUrl } from "./config";

/*
 * 톡톡 보내기 API 한 번 — 사장님이 [톡톡으로 보내기]를 눌렀을 때만 부른다(우리가 혼자 보내지 않는다).
 * 키는 Authorization 머리말로만 보내고 기록(로그) · 오류 글에 넣지 않는다. 다른 주소로 넘어가지 않는다 — redirect: manual 로 받고 3xx 는 실패로 본다
 * (Cloudflare Workers 는 redirect: error 를 받지 않는다 — 운영에서 부를 때마다 실패한다).
 * 결과(문서 오류 명세 '공통 오류 코드표'): 00 성공 · 01 키(Authorization)가 틀렸거나 지났음 · 02 보낸 글 모양이 틀림 · 99 그 밖 실패.
 *   키를 '틀림'으로 바꾸는 것은 01 하나뿐 — 401 · 403 같은 응답 번호만으로는 바꾸지 않는다(문서에 없는 뜻이다).
 * '갔는지 모름'(unknown) — 보낸 뒤일 수 있는 실패: 시간 넘음 · 요청 중 끊김 · 5xx · 2xx 인데 결과를 읽을 수 없음. 다시 보내라고 하지 않는다(손님에게 두 번 갈 수 있다).
 * '실패'(failed · bad_request · key_invalid) — 확실히 안 간 것만: 결과 코드가 실패(01 · 02 · 99 …) · 결과 코드 없는 4xx · 3xx(따라가지 않음).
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
  } catch {
    // 시간 넘음 · 요청을 보낸 뒤 끊김 — 톡톡이 받았는지 알 수 없다(연결 전 실패와 가를 수 없으니 모두 '갔는지 모름')
    return { ok: false, code: "unknown" };
  }
  // 다른 주소로 넘기려는 답(3xx)은 따라가지 않고 실패로 본다 — 키를 다른 곳에 보내지 않는다(톡톡 보내기 API 는 처리하지 않았다)
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) return { ok: false, code: "failed" };
  const data = await response.json().catch(() => null) as { success?: unknown; resultCode?: unknown } | null;
  const resultCode = data && typeof data === "object" && typeof data.resultCode === "string" ? data.resultCode : null;
  if (response.ok && data?.success === true && resultCode === "00") return { ok: true };
  // 결과 코드가 실패라고 말한 것 — 확실히 안 갔다
  if (resultCode === "01") return { ok: false, code: "key_invalid" };
  if (resultCode === "02") return { ok: false, code: "bad_request" };
  if (resultCode !== null && resultCode !== "00") return { ok: false, code: "failed" };
  // 결과 코드 없이 4xx — 톡톡이 요청을 거절했다(처리하지 않았다)
  if (response.status >= 400 && response.status < 500) return { ok: false, code: "failed" };
  // 5xx · 2xx 인데 결과를 읽을 수 없음(JSON 아님 · 모양이 다름) — 처리한 뒤 답이 깨졌을 수 있다
  return { ok: false, code: "unknown" };
}
