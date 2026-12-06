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
export type FailKind = "no_such_host" | "host_lookup" | "internal_address" | "page_blocked" | "site_blocked" | "site_install" | "ai_request" | "ai_auth" | "ai_busy" | "ai_down" | "ai_network";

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
