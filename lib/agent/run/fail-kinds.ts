/*
 * 실패 종류 표 — 일이 막히거나 멈춘 까닭을 한 곳에서 나눈다(2026-12-06 실물 시험: 없는 주소를 '내부 주소'로, 400 오류를 'AI 에 연결하지 못해서'로 잘못 말했다).
 *   why       엔진 기록 · 지난 걸음의 까닭(짧은 한국어)
 *   brain     두뇌에게 돌려주는 설명(영어) — 이 실패 뒤 무엇을 할지
 *   customer  손님에게 보이는 한 줄 — 구체 까닭 한 문장 + 대신할 길이 있으면 물음 하나(참고 앱 실측: 까닭만 말하거나, 까닭 + 다른 길을 물음으로)
 *   ask       customer 가 물음으로 끝나는가(대신할 길이 있는가)
 *   safety    안전 규칙이 막은 것인가 — 이것만 '안전 · 내부 주소'라고 말한다. 없는 주소 · AI 오류를 안전 탓으로 말하지 않는다
 * 내부 주소 차단은 그대로다: 이름을 풀지 못한 주소도(없는 이름 · 잠깐 못 풂) 열지 않는다 — 까닭만 따로 말한다(규칙 시험: scripts/agent-fail-kinds.test.ts).
 * 이 파일은 아무것도 가져오지 않는다(작업 서버 · 웹 어디서 불러도 같다).
 */
export type FailKind = "no_such_host" | "host_lookup" | "internal_address" | "page_blocked" | "login_wrong" | "login_wrong_screen" | "login_wrong_thrice" | "login_lost" | "login_not_yet" | "login_wrong_ways" | "login_blocked" | "code_wrong" | "code_not_yet" | "code_expired" | "approval_wait" | "approval_not_yet" | "approval_expired" | "human_declined" | "handoff_timeout" | "browser_gone" | "site_blocked" | "site_install" | "ai_request" | "ai_auth" | "ai_busy" | "ai_down" | "ai_network" | "identity_not_sent";

export type FailEntry = { why: string; brain: string; customer: string; ask: boolean; safety: boolean };

/** {subject} 자리에는 사이트 이름 + 이/가 가 들어간다(site-block.ts 의 withSubject) */
export const FAIL_KINDS: Readonly<Record<FailKind, FailEntry>> = {
  no_such_host: {
    why: "없는 주소예요(이름을 찾을 수 없어요)",
    brain: "Not opened: this address could not be found (no DNS record for the name). The site probably does not exist or the address is misspelled. This is not a safety block. Do not open it again. If the customer's goal can be met another way (for example a public web search for the right address), try that; otherwise call give_up and tell the customer in one line that the address could not be found.",
    customer: "이 주소를 찾을 수 없어요. 없는 사이트이거나 주소가 틀린 것 같아요.",
    ask: false, safety: false,
  },
  host_lookup: {
    why: "주소를 지금 확인하지 못했어요(이름 풀이 오류)",
    brain: "Not opened: the address could not be looked up right now (a temporary name-lookup error), so it was not opened. You may try it once more later; if it still fails, call give_up and say the site could not be reached right now.",
    customer: "지금 이 사이트 주소를 확인하지 못해서 열지 못했어요. 잠시 뒤 다시 해 드릴까요?",
    ask: true, safety: false,
  },
  internal_address: {
    why: "내부 주소는 열지 않아요",
    brain: "Blocked by the safety layer and not done: this address is internal, private, or local, and this browser never opens such addresses. Do not try it again in any form; choose a different step.",
    customer: "내부망 주소라서 열지 않았어요. 공개된 사이트 주소를 알려 주시겠어요?",
    ask: true, safety: true,
  },
  // 서버 크롬의 문서 문지기(scripts/agent-runner/request-gate.ts)가 이동 하나를 막았다 — 크롬 오류 화면만 남기지 않고 이 한 줄을 일의 기록에. {subject} 자리에는 문지기의 까닭
  page_blocked: {
    why: "주소 규칙이 이 페이지 이동을 막았어요",
    brain: "The browser did not open that page: the address rule blocked this navigation (for example an internal or private address, or our own service). Do not try to open it again in any form; go back and choose a different step.",
    customer: "이 주소는 열 수 없어요 — {subject}. 화면에서 뒤로 가서 다른 길로 해 주세요.",
    ask: false, safety: true,
  },
  // 엔진이 금고의 로그인을 넣고 눌렀는데 사이트가 받지 않았다(vault-login/login-watch.ts) — 같은 카드를 다시(세 번째면 화면 넘겨받기). 틀린 값은 저장하지 않는다
  login_wrong: {
    why: "사이트가 아이디나 비밀번호가 맞지 않다고 했어요",
    brain: "The site did not accept the login the service entered (wrong ID or password). The customer is asked to enter it again on the login card. Do not type a password yourself and do not press the login button again.",
    customer: "아이디나 비밀번호가 맞지 않아요. 다시 입력해 주세요.",
    ask: false, safety: false,
  },
  login_wrong_screen: {
    why: "사이트가 아이디나 비밀번호가 맞지 않다고 했어요(카드를 쓸 수 없는 일)",
    brain: "The site did not accept the login the service entered (wrong ID or password). The customer will log in on the live screen. Do not type a password yourself.",
    customer: "아이디나 비밀번호가 맞지 않아요. 화면에서 직접 로그인해 주세요.",
    ask: false, safety: false,
  },
  login_wrong_thrice: {
    why: "같은 사이트에서 로그인이 세 번 맞지 않았어요",
    brain: "The login failed three times on this site. The customer will log in on the live screen. Do not try the login again yourself.",
    customer: "세 번 맞지 않았어요. 화면에서 직접 로그인해 주세요.",
    ask: false, safety: false,
  },
  // 막다른 곳 없음(2026-12-06 사장님 "안 되거나 로그인이 풀리면 거기에 상응하는 답변도 없어") — 넘겨받은 화면 · 도는 일이 막히면 무엇이 · 왜 · 다음에 할 것 하나를 한 줄로(scripts/dead-ends.test.ts)
  login_lost: {
    why: "로그인했던 사이트가 다시 로그인 화면을 보여요(로그인 풀림 · 만료)",
    brain: "The site logged the customer out or the saved login expired (it shows the login screen again). The customer is asked to log in again. Do not type a password yourself.",
    customer: "로그인이 풀렸어요. 다시 로그인해 주세요.",
    ask: false, safety: false,
  },
  login_not_yet: {
    why: "손님이 마쳤다고 했는데 아직 로그인 화면이에요",
    brain: "The customer said they finished, but the site still shows the login screen. The customer is asked to log in again (the same kind of card as before). Do not type a password yourself.",
    customer: "아직 로그인이 안 됐어요. 다시 로그인해 주세요.",
    ask: false, safety: false,
  },
  // 손님에게 넘기는 장면 표(lib/rules/human-demands.json)의 칸이 쓰는 줄 — 엔진은 표에서 이 이름을 읽는다(scripts/human-demands.test.ts)
  login_wrong_ways: {
    why: "사이트가 아이디나 비밀번호가 맞지 않다고 했어요(화면에 다른 로그인 길이 있음)",
    brain: "The site did not accept the login. The customer is asked to enter it again on the card, or to pick one of the other ways the login screen shows (find ID, one-time number, QR). Do not type a password yourself.",
    customer: "아이디나 비밀번호가 맞지 않아요. 카드에 다시 넣거나 {subject} 가운데 골라 말해 주세요.",
    ask: false, safety: false,
  },
  login_blocked: {
    why: "사이트가 로그인을 막았어요(계정 잠김 · 비정상 접근)",
    brain: "The site locked the account or refused the login as unusual access. Do not try to get past it and do not try the login again.",
    customer: "사이트가 로그인을 막았어요(잠김 · 비정상 접근). 사이트에서 푼 뒤 다시 시작해 주세요.",
    ask: false, safety: false,
  },
  code_wrong: {
    why: "사이트가 인증번호가 맞지 않다고 했어요",
    brain: "The site did not accept the verification code the customer typed. The customer is asked to type it again on the screen. Never type a code yourself.",
    customer: "인증번호가 맞지 않아요. 화면에 다시 넣어 주세요.",
    ask: false, safety: false,
  },
  code_not_yet: {
    why: "손님이 마쳤다고 했는데 아직 인증번호 화면이에요",
    brain: "The customer said they finished, but the site still shows the verification code screen. The customer is asked to type the code and confirm it on the screen. Never type a code yourself.",
    customer: "아직 인증번호 확인이 안 됐어요. 화면에 넣고 확인까지 눌러 주세요.",
    ask: false, safety: false,
  },
  code_expired: {
    why: "인증번호 유효시간이 지났어요",
    brain: "The verification code expired. The customer is asked whether to get a new code; if they agree the service presses the site's resend button once.",
    customer: "인증 시간이 지났어요. 인증번호를 다시 받을까요?",
    ask: true, safety: false,
  },
  approval_wait: {
    why: "사이트가 휴대폰 앱 승인을 기다려요(2단계 인증)",
    brain: "The site accepted the password and now waits for the customer to approve a sign-in notification in their phone app. Wait for the customer; do not press anything on this screen.",
    customer: "로그인은 통과했고 휴대폰 앱으로 승인 알림이 갔어요. 앱에서 승인한 뒤 알려 주세요.",
    ask: false, safety: false,
  },
  approval_not_yet: {
    why: "손님이 승인했다고 했는데 아직 승인을 기다리는 화면이에요",
    brain: "The customer said they approved, but the site still waits for the phone app approval. The customer is asked to approve it in the app again.",
    customer: "아직 승인이 안 됐어요. 휴대폰 앱에서 승인한 뒤 다시 알려 주세요.",
    ask: false, safety: false,
  },
  approval_expired: {
    why: "앱 승인 유효시간이 지났어요",
    brain: "The phone app approval request expired. The customer is asked whether to send it again; if they agree the service presses the site's resend button once.",
    customer: "승인 시간이 지났어요. 알림을 다시 보낼까요?",
    ask: true, safety: false,
  },
  identity_not_sent: {
    why: "손님이 인증 요청을 보내지 말라고 했어요(본인확인 앞에서 멈춤)",
    brain: "The customer told the service not to send the identity verification request, so the task stopped right before it. Nothing was sent to the verification app.",
    customer: "인증 요청을 보내기 전에 멈췄어요. 다시 하려면 말씀해 주세요.",
    ask: false, safety: false,
  },
  human_declined: {
    why: "손님이 하지 않기로 했어요(카드를 닫음)",
    brain: "The customer closed the request and chose not to do it, so the task stopped. There is nothing more to do in this task.",
    customer: "하지 않기로 하셔서 멈췄어요. 다시 하려면 말씀해 주세요.",
    ask: false, safety: false,
  },
  handoff_timeout: {
    why: "손님 차례를 기다리는 시간이 지났어요",
    brain: "The customer did not finish on the screen in time, so the task was closed. There is nothing more to do in this task.",
    customer: "기다리는 시간이 지나서 닫았어요. 다시 시작해 주세요",
    ask: false, safety: false,
  },
  browser_gone: {
    why: "서버 브라우저가 스스로 닫혔어요",
    brain: "The server browser closed by itself, so the task stopped. There is nothing more to do in this task.",
    customer: "서버 브라우저가 닫혀서 멈췄어요. 다시 시작해 주세요",
    ask: false, safety: false,
  },
  site_blocked: {
    why: "사이트가 서버 브라우저 접속을 막았어요",
    brain: "This site refuses automated visits from this browser. Do not try to get past it.",
    customer: "{subject} 서버 브라우저 접속을 막았어요",
    ask: false, safety: false,
  },
  site_install: {
    why: "사이트가 보안 프로그램 설치를 요구해요",
    brain: "This site requires a security program to be installed, which this browser cannot do.",
    customer: "{subject} 보안 프로그램을 깔아야 해서 서버 브라우저로는 열 수 없어요",
    ask: false, safety: false,
  },
  ai_request: {
    why: "AI 가 요청을 받지 않았어요(요청 모양 오류)",
    brain: "",
    customer: "저희 쪽 요청 오류로 AI 가 답하지 못해서 멈췄어요.",
    ask: false, safety: false,
  },
  ai_auth: {
    why: "AI 이용 설정 오류",
    brain: "",
    customer: "저희 쪽 AI 이용 설정에 문제가 있어서 멈췄어요.",
    ask: false, safety: false,
  },
  ai_busy: {
    why: "AI 가 붐벼서 답하지 않았어요",
    brain: "",
    customer: "지금 AI 를 쓰는 분이 많아 답을 받지 못해서 멈췄어요. 잠시 뒤 다시 해 드릴까요?",
    ask: true, safety: false,
  },
  ai_down: {
    why: "AI 서비스 쪽 오류",
    brain: "",
    customer: "AI 서비스 쪽에 오류가 나서 멈췄어요. 잠시 뒤 다시 해 드릴까요?",
    ask: true, safety: false,
  },
  ai_network: {
    why: "AI 에 연결하지 못했어요",
    brain: "",
    customer: "AI 에 연결하지 못해서 멈췄어요. 잠시 뒤 다시 해 드릴까요?",
    ask: true, safety: false,
  },
};

export const FAIL_KIND_NAMES = Object.keys(FAIL_KINDS) as FailKind[];

/** 손님에게 보이는 한 줄 — {subject} 가 있으면 채운다 */
export function failLine(kind: FailKind, subject = "그 사이트가"): string {
  return FAIL_KINDS[kind].customer.replace("{subject}", subject);
}

/** 이 글이 표의 손님 말인가({subject} 자리는 무엇이든) — 화면이 그 앞에 다른 머리말('아직 끝나지 않은 것 같아요')을 덧붙이지 않게 */
export function isFailLine(text: string): boolean {
  const escape = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return FAIL_KIND_NAMES.some((kind) => new RegExp(`^${FAIL_KINDS[kind].customer.split("{subject}").map(escape).join(".+")}$`).test(text.trim()));
}

/** 없는 이름을 뜻하는 이름 풀이 오류 부호(Node dns.lookup · getaddrinfo) */
const NO_SUCH_NAME = new Set(["ENOTFOUND", "ENODATA", "EAI_NONAME", "EAI_NODATA", "NXDOMAIN"]);

/** 이름 풀이가 실패했을 때 — 없는 이름인가, 잠깐 못 푼 것인가. 어느 쪽이든 그 주소는 열지 않는다 */
export function hostLookupKind(error: unknown): "no_such_host" | "host_lookup" {
  const code = typeof (error as { code?: unknown })?.code === "string" ? (error as { code: string }).code : "";
  return NO_SUCH_NAME.has(code.toUpperCase()) ? "no_such_host" : "host_lookup";
}

/** 이름이 풀린 결과 — 하나도 없으면 없는 이름, 하나라도 내부 주소면 내부 주소(가장 엄격하게), 아니면 null(열어도 된다) */
export function resolvedKind(addresses: readonly string[], isPrivate: (ip: string) => boolean): "no_such_host" | "internal_address" | null {
  if (addresses.length === 0) return "no_such_host";
  return addresses.some((ip) => isPrivate(ip)) ? "internal_address" : null;
}

/** AI 호출 오류 → 종류. 400 · 413 · 422 는 우리 요청이 잘못된 것(다시 해도 같다) · 401 · 403 설정 · 429 · 529 붐빔 · 5xx 서비스 · 부호 없음 연결 */
export function aiFailKind(error: unknown): "ai_request" | "ai_auth" | "ai_busy" | "ai_down" | "ai_network" {
  const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : null;
  if (status === null) return "ai_network";
  if (status === 401 || status === 403) return "ai_auth";
  if (status === 429 || status === 529) return "ai_busy";
  if (status >= 500) return "ai_down";
  if (status >= 400) return "ai_request";
  return "ai_network";
}
