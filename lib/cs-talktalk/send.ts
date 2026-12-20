import { TALKTALK_LIMITS, talktalkSendUrl } from "./config";

/*
 * 톡톡 보내기 API 한 번 — 사장님이 [톡톡으로 보내기]를 눌렀을 때만 부른다(우리가 혼자 보내지 않는다).
 * 키는 Authorization 머리말로만 보내고 기록(로그) · 오류 글에 넣지 않는다. 다른 주소로 넘어가지 않는다 — redirect: manual 로 받고 3xx 는 실패로 본다
 * (Cloudflare Workers 는 redirect: error 를 받지 않는다 — 운영에서 부를 때마다 실패한다).
 * 결과(문서 오류 명세): 00 성공 · 01 키가 틀렸거나 지났음 · 02 보낸 글 모양이 틀림 · 그 밖 실패.
 * 시간이 넘으면 '갔는지 모름'(unknown) — 다시 보내라고 하지 않는다(손님에게 두 번 갈 수 있다).
 */
type Env = Record<string, string | undefined>;
export type SendOutcome = { ok: true } | { ok: false; code: "key_invalid" | "bad_request" | "failed" | "unknown" };

export async function sendTalkText(
  input: { key: string; user: string; text: string },
  deps: { fetch?: typeof fetch; env?: Env } = {},
): Promise<SendOutcome> {
  const doFetch = deps.fetch ?? fetch;
  let response: Response;
  try {
    response = await doFetch(talktalkSendUrl(deps.env), {
      method: "POST",
      headers: { "Content-Type": "application/json;charset=UTF-8", Authorization: input.key },
      body: JSON.stringify({ event: "send", user: input.user, textContent: { text: input.text } }),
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
  if (data?.resultCode === "01" || response.status === 401 || response.status === 403) return { ok: false, code: "key_invalid" };
  if (data?.resultCode === "02") return { ok: false, code: "bad_request" };
  return { ok: false, code: "failed" };
}
