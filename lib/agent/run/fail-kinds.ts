/*
 * 실패 종류 표 — 일이 막히거나 멈춘 까닭을 한 곳에서 나눈다(2026-12-06 실물 시험: 없는 주소를 '내부 주소'로, 400 오류를 'AI 에 연결하지 못해서'로 잘못 말했다).
 *   why       엔진 기록 · 지난 걸음의 까닭(짧은 한국어)
 *   brain     두뇌에게 돌려주는 설명(영어) — 이 실패 뒤 무엇을 할지
 *   reason    손님에게 보이는 까닭 한 문장(사실 — 무엇이 왜 안 됐나). {subject} 자리 = 사이트 이름 + 이/가, 또는 막은 까닭
 *   ways      대신할 길 두 가지 — 있으면 까닭 뒤에 "{첫째}, 아니면 {둘째}?" 물음 하나. 없으면 까닭만(참고 앱 실측: 까닭만 말하거나, 까닭 + 다른 길 두 가지를 한 물음으로)
 *   turn      손님 차례 카드가 다음 걸음인 줄(로그인 다시 · 화면에서 직접) — 까닭 뒤에 할 일 한 마디. 물음이 아니다
 *   safety    안전 규칙이 막은 것인가 — 이것만 '안전 · 내부 주소'라고 말한다. 없는 주소 · AI 오류를 안전 탓으로 말하지 않는다
 *   retry     두뇌 AI 호출이 이 종류로 실패하면 한 번 더 불러 볼 만한가(붐빔 · 서비스 오류 · 연결 실패). 요청 모양 · 설정 오류는 다시 해도 같다
 *   ends      일을 끝내는 줄 — 두뇌가 받지 않는다(brain 은 빈 글). 아니면 막힌 걸음의 까닭으로 두뇌에게 가므로 brain 설명이 꼭 있다
 * 손님 말(customer)은 이 칸들에서 코드가 만든다 — 줄마다 손으로 쓰지 않는다. 오류 부호(code)가 있으면 까닭 문장 끝 괄호에 그대로 싣는다.
 * 내부 주소 차단은 그대로다: 이름을 풀지 못한 주소도(없는 이름 · 잠깐 못 풂) 열지 않는다 — 까닭만 따로 말한다.
 * 규칙 시험: scripts/agent-fail-kinds.test.ts · scripts/engine-reply-shape.test.ts(줄마다 실패 답 꼴)
 * 이 파일은 아무것도 가져오지 않는다(작업 서버 · 웹 어디서 불러도 같다).
 */
export type FailKind =
  | "no_such_host" | "host_lookup" | "internal_address" | "page_blocked"
  | "login_wrong" | "login_wrong_screen" | "login_wrong_thrice" | "login_lost" | "login_not_yet" | "login_wrong_ways" | "login_blocked"
  | "code_wrong" | "code_not_yet" | "code_expired" | "approval_wait" | "approval_not_yet" | "approval_expired" | "human_declined"
  | "handoff_timeout" | "browser_gone" | "device_gone" | "browser_open" | "site_blocked" | "site_install" | "login_needs_phone"
  | "safety_blocked" | "off_site" | "too_many_steps" | "too_long" | "repeat_loop" | "screen_error" | "engine_error"
  | "ai_request" | "ai_auth" | "ai_busy" | "ai_down" | "ai_network" | "ai_refused" | "ai_cut" | "ai_no_tool" | "ai_stuck"
  | "identity_not_sent";

export type FailRow = { why: string; brain: string; reason: string; ways: readonly [string, string] | null; turn?: string; safety: boolean; retry: boolean; ends?: true };
export type FailEntry = FailRow & { /** 손님에게 보이는 한 줄(까닭 + 물음 · 할 일) — reason · ways · turn 에서 만든다 */ customer: string; /** customer 가 물음으로 끝나는가(대신할 길이 있는가) */ ask: boolean };

/** 대신할 길 — 여러 줄이 같은 길을 쓴다(말을 한 곳에서) */
const AGAIN_LATER = "잠시 뒤 다시 해 드릴까요";
const FROM_START = "같은 일을 처음부터 다시 해 드릴까요";
const OTHER_WAY = "다른 방법으로 다시 해 드릴까요";
const NARROWER = "범위를 좁혀서 다시 해 드릴까요";
const DIY = "직접 하실 수 있게 사이트 주소를 알려 드릴까요";
const OTHER_SITE = "같은 내용을 다른 사이트에서 찾아 드릴까요";

const ROWS: Readonly<Record<FailKind, FailRow>> = {
  no_such_host: {
    why: "없는 주소예요(이름을 찾을 수 없어요)",
    brain: "Not opened: this address could not be found (no DNS record for the name). The site probably does not exist or the address is misspelled. This is not a safety block. Do not open it again. If the customer's goal can be met another way (for example a public web search for the right address), try that; otherwise call give_up and tell the customer in one line that the address could not be found.",
    // 참고 앱 실측: 없는 주소는 까닭만(다음 제안 없음)
    reason: "주소를 찾을 수 없는 걸 보니 없는 사이트이거나 주소가 틀린 것 같아요.",
    ways: null, safety: false, retry: false,
  },
  host_lookup: {
    why: "주소를 지금 확인하지 못했어요(이름 풀이 오류)",
    brain: "Not opened: the address could not be looked up right now (a temporary name-lookup error), so it was not opened. You may try it once more later; if it still fails, call give_up and say the site could not be reached right now.",
    reason: "지금 이 사이트 주소를 확인하지 못해서 열지 못했어요.",
    ways: [AGAIN_LATER, OTHER_SITE], safety: false, retry: false,
  },
  internal_address: {
    why: "내부 주소는 열지 않아요",
    brain: "Blocked by the safety layer and not done: this address is internal, private, or local, and this browser never opens such addresses. Do not try it again in any form; choose a different step.",
    reason: "내부망 주소라서 열지 않았어요.",
    ways: ["공개된 사이트 주소를 알려 주시면 그 주소로 해 드릴까요", "웹 검색으로 같은 내용을 찾아 드릴까요"], safety: true, retry: false,
  },
  // 서버 크롬의 문서 문지기(scripts/agent-runner/request-gate.ts)가 이동 하나를 막았다 — 크롬 오류 화면만 남기지 않고 이 한 줄을 일의 기록에. {subject} 자리에는 문지기의 까닭
  page_blocked: {
    why: "주소 규칙이 이 페이지 이동을 막았어요",
    brain: "The browser did not open that page: the address rule blocked this navigation (for example an internal or private address, or our own service). Do not try to open it again in any form; go back and choose a different step.",
    reason: "이 주소는 열 수 없어요({subject}).",
    ways: null, turn: "화면에서 뒤로 가서 다른 길로 해 주세요.", safety: true, retry: false,
  },
  // 엔진이 금고의 로그인을 넣고 눌렀는데 사이트가 받지 않았다(vault-login/login-watch.ts) — 같은 카드를 다시(세 번째면 화면 넘겨받기). 틀린 값은 저장하지 않는다
  login_wrong: {
    why: "사이트가 아이디나 비밀번호가 맞지 않다고 했어요",
    brain: "The site did not accept the login the service entered (wrong ID or password). The customer is asked to enter it again on the login card. Do not type a password yourself and do not press the login button again.",
    reason: "아이디나 비밀번호가 맞지 않아요.",
    ways: null, turn: "다시 입력해 주세요.", safety: false, retry: false,
  },
  login_wrong_screen: {
    why: "사이트가 아이디나 비밀번호가 맞지 않다고 했어요(카드를 쓸 수 없는 일)",
    brain: "The site did not accept the login the service entered (wrong ID or password). The customer will log in on the live screen. Do not type a password yourself.",
    reason: "아이디나 비밀번호가 맞지 않아요.",
    ways: null, turn: "화면에서 직접 로그인해 주세요.", safety: false, retry: false,
  },
  login_wrong_thrice: {
    why: "같은 사이트에서 로그인이 세 번 맞지 않았어요",
    brain: "The login failed three times on this site. The customer will log in on the live screen. Do not try the login again yourself.",
    reason: "세 번 맞지 않았어요.",
    ways: null, turn: "화면에서 직접 로그인해 주세요.", safety: false, retry: false,
  },
  // 막다른 곳 없음(2026-12-06 사장님 "안 되거나 로그인이 풀리면 거기에 상응하는 답변도 없어") — 넘겨받은 화면 · 도는 일이 막히면 무엇이 · 왜 · 다음에 할 것 하나를 한 줄로(scripts/dead-ends.test.ts)
  login_lost: {
    why: "로그인했던 사이트가 다시 로그인 화면을 보여요(로그인 풀림 · 만료)",
    brain: "The site logged the customer out or the saved login expired (it shows the login screen again). The customer is asked to log in again. Do not type a password yourself.",
    reason: "로그인이 풀렸어요.",
    ways: null, turn: "다시 로그인해 주세요.", safety: false, retry: false,
  },
  login_not_yet: {
    why: "손님이 마쳤다고 했는데 아직 로그인 화면이에요",
    brain: "The customer said they finished, but the site still shows the login screen. The customer is asked to log in again (the same kind of card as before). Do not type a password yourself.",
    reason: "아직 로그인이 안 됐어요.",
    ways: null, turn: "다시 로그인해 주세요.", safety: false, retry: false,
  },
  // 손님에게 넘기는 장면 표(lib/rules/human-demands.json)의 칸이 쓰는 줄 — 엔진은 표에서 이 이름을 읽는다(scripts/human-demands.test.ts)
  login_wrong_ways: {
    why: "사이트가 아이디나 비밀번호가 맞지 않다고 했어요(화면에 다른 로그인 길이 있음)",
    brain: "The site did not accept the login. The customer is asked to enter it again on the card, or to pick one of the other ways the login screen shows (find ID, one-time number, QR). Do not type a password yourself.",
    reason: "아이디나 비밀번호가 맞지 않아요.",
    ways: null, turn: "카드에 다시 넣거나 {subject} 가운데 골라 말해 주세요.", safety: false, retry: false,
  },
  login_blocked: {
    why: "사이트가 로그인을 막았어요(계정 잠김 · 비정상 접근)",
    brain: "The site locked the account or refused the login as unusual access. Do not try to get past it and do not try the login again.",
    reason: "사이트에서 로그인이 잠겼어요(여러 번 틀렸거나 평소와 다른 로그인).",
    ways: null, turn: "사이트에서 푼 뒤 다시 시작해 주세요.", safety: false, retry: false,
  },
  code_wrong: {
    why: "사이트가 인증번호가 맞지 않다고 했어요",
    brain: "The site did not accept the verification code the customer typed. The customer is asked to type it again on the screen. Never type a code yourself.",
    reason: "인증번호가 맞지 않아요.",
    ways: null, turn: "화면에 다시 넣어 주세요.", safety: false, retry: false,
  },
  code_not_yet: {
    why: "손님이 마쳤다고 했는데 아직 인증번호 화면이에요",
    brain: "The customer said they finished, but the site still shows the verification code screen. The customer is asked to type the code and confirm it on the screen. Never type a code yourself.",
    reason: "아직 인증번호 확인이 안 됐어요.",
    ways: null, turn: "화면에 넣고 확인까지 눌러 주세요.", safety: false, retry: false,
  },
  code_expired: {
    why: "인증번호 유효시간이 지났어요",
    brain: "The verification code expired. The customer is asked whether to get a new code; if they agree the service presses the site's resend button once.",
    reason: "인증 시간이 지났어요.",
    ways: ["인증번호를 다시 받을까요", "그만둘까요"], safety: false, retry: false,
  },
  approval_wait: {
    why: "사이트가 휴대폰 앱 승인을 기다려요(2단계 인증)",
    brain: "The site accepted the password and now waits for the customer to approve a sign-in notification in their phone app. Wait for the customer; do not press anything on this screen.",
    reason: "로그인은 통과했고 휴대폰 앱으로 승인 알림이 갔어요.",
    ways: null, turn: "앱에서 승인한 뒤 알려 주세요.", safety: false, retry: false,
  },
  approval_not_yet: {
    why: "손님이 승인했다고 했는데 아직 승인을 기다리는 화면이에요",
    brain: "The customer said they approved, but the site still waits for the phone app approval. The customer is asked to approve it in the app again.",
    reason: "아직 승인이 안 됐어요.",
    ways: null, turn: "휴대폰 앱에서 승인한 뒤 다시 알려 주세요.", safety: false, retry: false,
  },
  approval_expired: {
    why: "앱 승인 유효시간이 지났어요",
    brain: "The phone app approval request expired. The customer is asked whether to send it again; if they agree the service presses the site's resend button once.",
    reason: "승인 시간이 지났어요.",
    ways: ["알림을 다시 보낼까요", "그만둘까요"], safety: false, retry: false,
  },
  identity_not_sent: {
    why: "손님이 인증 요청을 보내지 말라고 했어요(본인확인 앞에서 멈춤)",
    brain: "The customer told the service not to send the identity verification request, so the task stopped right before it. Nothing was sent to the verification app.",
    reason: "인증 요청을 보내기 전에 멈췄어요.",
    ways: null, turn: "다시 하려면 말씀해 주세요.", safety: false, retry: false,
  },
  human_declined: {
    why: "손님이 하지 않기로 했어요(카드를 닫음)",
    brain: "The customer closed the request and chose not to do it, so the task stopped. There is nothing more to do in this task.",
    reason: "하지 않기로 하셔서 멈췄어요.",
    ways: null, turn: "다시 하려면 말씀해 주세요.", safety: false, retry: false,
  },
  handoff_timeout: {
    why: "손님 차례를 기다리는 시간이 지났어요",
    brain: "The customer did not finish on the screen in time, so the task was closed. There is nothing more to do in this task.",
    reason: "화면을 넘겨 드린 뒤 기다리는 시간이 지나서 브라우저를 닫았어요.",
    ways: [FROM_START, DIY], safety: false, retry: false,
  },
  browser_gone: {
    why: "서버 브라우저가 스스로 닫혔어요",
    brain: "The server browser closed by itself, so the task stopped. There is nothing more to do in this task.",
    reason: "열어 둔 화면이 스스로 닫혀서 멈췄어요.",
    ways: [FROM_START, DIY], safety: false, retry: false,
  },
  // 휴대폰 안 일이 앱 닫힘 · 통로 끊김으로 다시 붙지 못했다(lib/agent/where.ts DEVICE_GONE) — 서버로 잇지 않고(로그인 상태가 휴대폰에만) 까닭 한 줄로 끝낸다
  device_gone: {
    why: "앱이 닫히거나 연결이 끊겨 휴대폰 안 브라우저가 떠났어요",
    brain: "",
    reason: "앱이 닫혀서 멈췄어요.",
    ways: [FROM_START, DIY], safety: false, retry: false, ends: true,
  },
  browser_open: {
    why: "브라우저를 열지 못했어요",
    brain: "",
    reason: "브라우저를 열지 못해서 시작하지 못했어요.",
    ways: [AGAIN_LATER, DIY], safety: false, retry: false, ends: true,
  },
  // 사이트가 서버 브라우저를 막음 · 보안 프로그램 — 다음 길은 사이트 길 표(lib/agent/site-routes.ts)가 이어서 말한다(lib/talk/report.ts blockedReport). 여기는 까닭만
  site_blocked: {
    why: "사이트가 제가 대신 열지 못하게 해 두었어요",
    brain: "This site refuses automated visits from this browser. Do not try to get past it.",
    reason: "{subject} 제가 대신 열지 못하게 해 두었어요.",
    ways: null, safety: false, retry: false,
  },
  site_install: {
    why: "사이트가 보안 프로그램 설치를 요구해요",
    brain: "This site requires a security program to be installed, which this browser cannot do.",
    reason: "{subject} 보안 프로그램을 깔아야 해서 제가 대신 열 수 없어요.",
    ways: null, safety: false, retry: false,
  },
  // 로그인이 QR 찍기라 서버 브라우저로는 손님이 할 수 없다(같은 휴대폰) — 결과 차례가 휴대폰 안 브라우저로 이어서 시작한다(lib/talk/continue.ts). 사이트가 막은 것이 아니다
  login_needs_phone: {
    why: "로그인이 휴대폰으로 QR 코드를 찍는 방식이에요",
    brain: "This login asks to scan a QR code with a phone. The founder is on that same phone, so it cannot be done here. Do not try to get past it.",
    reason: "{subject} 휴대폰으로 QR 코드를 찍어 로그인해야 해서 제가 대신 할 수 없어요.",
    ways: null, safety: false, retry: false,
  },
  // 안전 검사가 같은 일의 걸음을 상한만큼 막았다 — {subject} 자리에는 마지막으로 막은 까닭(guard.ts 의 한국어 한 줄). 예전 '안전 규칙에 막혀서 멈췄어요: …'
  safety_blocked: {
    why: "안전 규칙이 동작을 여러 번 막았어요",
    brain: "",
    reason: "안전 규칙에 여러 번 막혀서 멈췄어요({subject}).",
    ways: [OTHER_WAY, DIY], safety: true, retry: false, ends: true,
  },
  off_site: {
    why: "이 일의 사이트 밖으로 나갔어요",
    brain: "",
    reason: "이 일에 정해 둔 사이트 밖으로 나가게 돼서 멈췄어요.",
    ways: [FROM_START, DIY], safety: true, retry: false, ends: true,
  },
  too_many_steps: {
    why: "단계 수 한도에 도달했어요",
    brain: "",
    reason: "단계가 너무 많아져서 멈췄어요.",
    ways: [NARROWER, DIY], safety: false, retry: false, ends: true,
  },
  too_long: {
    why: "시간 상한에 닿았어요",
    brain: "",
    reason: "시간이 너무 오래 걸려서 멈췄어요.",
    ways: [NARROWER, DIY], safety: false, retry: false, ends: true,
  },
  repeat_loop: {
    why: "같은 화면에서 같은 행동을 되풀이했어요",
    brain: "",
    reason: "같은 화면에서 같은 행동만 되풀이하게 돼서 멈췄어요.",
    ways: [OTHER_WAY, DIY], safety: false, retry: false, ends: true,
  },
  screen_error: {
    why: "화면을 다루다가 오류가 났어요",
    brain: "",
    reason: "화면을 다루다가 문제가 생겨 멈췄어요.",
    ways: [FROM_START, DIY], safety: false, retry: false, ends: true,
  },
  engine_error: {
    why: "작업 중 오류가 났어요",
    brain: "",
    reason: "작업 중 문제가 생겨 멈췄어요.",
    ways: [FROM_START, DIY], safety: false, retry: false, ends: true,
  },
  ai_request: {
    why: "AI 가 요청을 받지 않았어요(요청 모양 오류)",
    brain: "",
    reason: "저희 쪽 요청 오류로 AI 가 답하지 못해서 멈췄어요.",
    ways: null, safety: false, retry: false, ends: true,
  },
  ai_auth: {
    why: "AI 이용 설정 오류",
    brain: "",
    reason: "저희 쪽 AI 이용 설정에 문제가 있어서 멈췄어요.",
    ways: null, safety: false, retry: false, ends: true,
  },
  ai_busy: {
    why: "AI 가 붐벼서 답하지 않았어요",
    brain: "",
    reason: "지금 AI 를 쓰는 분이 많아 답을 받지 못해서 멈췄어요.",
    ways: [AGAIN_LATER, DIY], safety: false, retry: true, ends: true,
  },
  ai_down: {
    why: "AI 서비스 쪽 오류",
    brain: "",
    reason: "AI 서비스 쪽에 오류가 나서 멈췄어요.",
    ways: [AGAIN_LATER, DIY], safety: false, retry: true, ends: true,
  },
  ai_network: {
    why: "AI 에 연결하지 못했어요",
    brain: "",
    reason: "AI 에 연결하지 못해서 멈췄어요.",
    ways: [AGAIN_LATER, DIY], safety: false, retry: true, ends: true,
  },
  ai_refused: {
    why: "AI 가 이 요청을 거절했어요",
    brain: "",
    reason: "AI 가 이 일은 진행할 수 없다고 해서 멈췄어요.",
    ways: null, safety: false, retry: false, ends: true,
  },
  ai_cut: {
    why: "AI 답이 길이 상한에서 잘렸어요",
    brain: "",
    reason: "AI 답이 길이 상한에서 잘려서 멈췄어요.",
    ways: [NARROWER, DIY], safety: false, retry: false, ends: true,
  },
  ai_no_tool: {
    why: "AI 가 도구를 쓰지 않고 끝냈어요",
    brain: "",
    reason: "AI 가 일을 끝맺지 못해서 멈췄어요.",
    ways: [FROM_START, DIY], safety: false, retry: false, ends: true,
  },
  ai_stuck: {
    why: "AI 가 같은 자리에서 맴돌았어요",
    brain: "",
    reason: "AI 가 다음 단계를 정하지 못해서 멈췄어요.",
    ways: [OTHER_WAY, DIY], safety: false, retry: false, ends: true,
  },
};

/** 물음 하나 — "{첫째}, 아니면 {둘째}?" */
export const waysQuestion = (ways: readonly [string, string]) => `${ways[0]}, 아니면 ${ways[1]}?`;
const compose = (row: FailRow) => [row.reason, row.ways ? waysQuestion(row.ways) : row.turn ?? ""].filter(Boolean).join(" ");

export const FAIL_KINDS: Readonly<Record<FailKind, FailEntry>> = Object.fromEntries(
  (Object.entries(ROWS) as Array<[FailKind, FailRow]>).map(([kind, row]) => [kind, { ...row, customer: compose(row), ask: Boolean(row.ways) }]),
) as Record<FailKind, FailEntry>;

export const FAIL_KIND_NAMES = Object.keys(FAIL_KINDS) as FailKind[];

/** 오류 부호 — 영문 · 숫자 · 밑줄만, 짧게(요청 내용 · 화면 글이 섞이지 않게) */
const cleanCode = (code: unknown) => (typeof code === "string" || typeof code === "number" ? String(code).replace(/[^A-Za-z0-9_]/g, "").slice(0, 24) : "");

/**
 * 손님에게 보이는 한 줄 — {subject} 가 있으면 채운다. code(오류 부호)가 있으면 까닭 문장 끝 괄호에 그대로 싣는다(참고 앱 실측: 오류 부호를 괄호로).
 * subject 는 사이트 이름 + 이/가, 또는 막은 까닭 한 줄
 */
export function failLine(kind: FailKind, subject = "그 사이트가", code?: string | number): string {
  const row = FAIL_KINDS[kind];
  // 자리 글(사이트 이름 · 막힌 까닭)은 한 문장 안 괄호에 들어간다 — 그 안의 괄호 · 문장 끝 부호는 풀어서 까닭이 한 문장으로 남게
  const slot = subject.replace(/\s+/g, " ").replace(/\s*\(([^()]*)\)/g, " · $1").replace(/[()]/g, "").replace(/[.?!]+(?=\s|$)/g, "").trim();
  // 빈 자리 — 괄호 자리는 지우고, 주어 자리는 '그 사이트가'
  const fill = (text: string) => (slot ? text.replace("{subject}", slot) : text.replace("({subject})", "").replace("{subject}", "그 사이트가"));
  const tag = cleanCode(code);
  const reason = tag ? fill(row.reason).replace(/([.?!])$/, `(오류 ${tag})$1`) : fill(row.reason);
  return [reason, row.ways ? waysQuestion(row.ways) : row.turn ? fill(row.turn) : ""].filter(Boolean).join(" ");
}

const escape = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 이 글이 표의 손님 말인가({subject} 자리는 무엇이든 · 오류 부호 괄호는 있어도 없어도) — 화면이 그 앞에 다른 머리말('아직 끝나지 않은 것 같아요')을 덧붙이지 않게 */
export function isFailLine(text: string): boolean {
  const plain = text.trim().replace(/\(오류 [A-Za-z0-9_]{1,24}\)(?=[.?!])/, "");
  // 빈 자리로 만든 줄(괄호 자리를 지운 꼴)도 표의 줄이다
  const as = (template: string) => new RegExp(`^${template.split("{subject}").map(escape).join(".+")}$`).test(plain);
  return FAIL_KIND_NAMES.some((kind) => as(FAIL_KINDS[kind].customer) || as(FAIL_KINDS[kind].customer.replace("({subject})", "")));
}

/**
 * 실패 답 꼴 — 까닭 한 문장 + (대신할 길이 있으면) 두 가지를 한 물음으로("…, 아니면 …?"), 또는 손님 차례 한 마디. 그 밖의 글은 없다.
 * 표의 줄은 늘 이 꼴이다. 두뇌가 쓴 give_up 글 · 손님 말을 이 꼴로 볼 수 있는지도 이것으로 가린다(결과 차례가 AI 없이 그대로 내보낼지).
 */
export function failShape(text: string): { line: string; reason: string; ways: [string, string] | null } | null {
  const plain = text.replace(/\s+/g, " ").trim();
  // 끝에 마침표가 빠진 한 줄(두뇌 글에 흔하다)은 마침표를 붙여 본다
  const line = plain && !/[.?!]$/.test(plain) ? `${plain}.` : plain;
  // 영어 오류 글(낱말 셋 이상 이어진 영어)은 손님 말이 아니다 — 사이트 이름 한 낱말 · 괄호 속 오류 부호는 된다
  if (!line || !/[가-힣]/.test(line) || /[{}]/.test(line) || /[A-Za-z]+(?:[\s:_-]+[A-Za-z]+){2,}/.test(line.replace(/\(오류 [A-Za-z0-9_]{1,24}\)/g, ""))) return null;
  const sentences = line.split(/(?<=[.?!])\s+/).filter(Boolean);
  if (sentences.length > 2) return null;
  const [reason, rest] = sentences;
  if (reason.endsWith("?")) return null;
  if (!rest) return { line, reason, ways: null };
  const ask = rest.match(/^(.+?), 아니면 (.+)\?$/);
  if (ask) return { line, reason, ways: [ask[1], ask[2]] };
  return rest.endsWith("?") ? null : { line, reason, ways: null };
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

/**
 * 두뇌 AI 호출 다시 시도 — 실패 종류가 retry 인 것만, 한 번 부를 때 perCall 번 · 한 실행에서 모두 perRun 번까지(비용이 두 배로 새지 않게).
 * 값은 실측 표(lib/measured/registry.json engine/brainRetry.*)와 같아야 한다 — 시험(scripts/engine-reply-shape.test.ts)이 맞춰 본다
 */
export const BRAIN_RETRY: Readonly<{ perCall: number; perRun: number }> = { perCall: 1, perRun: 2 };
