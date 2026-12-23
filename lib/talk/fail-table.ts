import { AI_CONSENT_DECLINED_CODE, AI_CONSENT_MESSAGES, AI_CONSENT_REQUIRED_CODE } from "../consent/ai-routes";
import { ENTRY_MESSAGES } from "../entry/gate";
import { ATTACH_REFUSED } from "./attach";
import { TALK_OWNER_CHANGED_CODE } from "./device-owner";
import { TALK_MESSAGES } from "./protocol";

/*
 * 대화 실패 표 — 손님 말이 답이 되지 못한 모든 까닭을 한 곳에서 '손님에게 보이는 한 줄 + 다음 행동'으로(뼈대 3번 결과와 실패, 2026-12-06).
 *   참고 앱(앱 코드 사실): 보내기 실패 코드마다 다른 한 줄, 표에 없는 코드는 기본 한 줄('보내지 못했어요' 꼴), 다시 하면 되는 실패(서버 · 통신)는 저절로 다시,
 *   AI 회사가 거절한 답은 '다른 요청을 해 주세요'로 따로(그냥 끊긴 답과 다르게). 문구는 우리 말로 새로 썼다.
 *   kind     종류 이름(우리 것)
 *   codes    이 종류로 떨어지는 오류 코드 — 서버 거절(HTTP 몸의 error.code) · 흐름 속 error 사건의 code(AI 호출 실패 이름 lib/llm/complete.ts LLMFailure)
 *   line     손님에게 보이는 한 줄(해요체 · 무엇이 안 됐나 + 할 일). 도구 이름 · 오류 코드 · 영어 오류 글은 싣지 않는다
 *   next     다음 행동 — auto: 화면이 같은 말 번호로 저절로 다시 보낸다(말풍선 '전송 안 됨') · continue: 답 아래 [이어서 해 줘] 칩
 *            · resend · wait · later · tomorrow · login · invite · usage · shorter · attach · consent · reopen: 손님이 할 일(띠에 한 줄 · 쓴 말은 입력창으로)
 *            · other: 같은 부탁을 다시 해도 같다(칩 없음 — 다른 부탁을)
 *   link     띠 글 끝에 붙는 안쪽 링크(손님이 할 일이 한 화면에 있을 때) — 동의 안 함 → 내 설정의 AI 동의 화면. 주소는 내 설정 표(lib/prefs/settings-menu.ts MY_SUB_SCREENS.aiConsent)와 같다
 *            (이 파일은 아무것도 더 가져오지 않으려고 글로 적고, 규칙 시험 scripts/rule-press-feel.test.ts 8 이 같은지 본다). 하루 한도의 [사용량 보기]는 서버가 실어 준다(lib/talk/daily-limit.ts)
 *   server   서버가 보낸 한 줄을 쓸 수 있나(같은 종류인데 때 · 크기가 들어간 문장 — 하루 한도 '○시에 다시', 첨부 '5MB까지'). 그래도 손님 말 검사(customerLine)를 지나야 한다
 * 표에 없는 코드 · 코드 없는 실패는 빠짐없이 기본 줄로 떨어진다(코드 없는 실패는 상태 번호로: 응답 없음 · 408 · 5xx = 저절로 다시, 429 = 붐빔, 그 밖 = unknown).
 * 서버(엔진 · 대화 길)는 이 표로 문장을 만들고, 화면(app/plan/talk/Talk.tsx)은 받은 코드를 이 표로 다시 읽는다 — 서버 글을 그대로 믿지 않는다.
 * 규칙 시험: scripts/talk-fail-table.test.ts(서버 길의 모든 코드 · AI 실패 이름이 표에 있다 · 표에 없는 코드는 기본 줄 · 줄 꼴 · 화면 · 엔진이 표를 거친다)
 * 이 파일은 순수 함수뿐이다(화면 · 서버 · 시험 어디서 불러도 같다). 맡긴 일(서버 브라우저)의 실패 까닭 표는 lib/agent/run/fail-kinds.ts 따로다.
 */
export type TalkFailNext = "auto" | "continue" | "resend" | "wait" | "later" | "tomorrow" | "login" | "invite" | "usage" | "shorter" | "attach" | "consent" | "reopen" | "other";
export type TalkFailKind =
  | "offline" | "server_down" | "closed" | "login" | "consent" | "consent_declined" | "invite" | "crowded" | "busy" | "daily_limit" | "plan_cap"
  | "bad_request" | "attach" | "attach_closed" | "in_progress" | "report_not_ready" | "forbidden" | "owner_changed"
  | "ai_failed" | "ai_busy" | "ai_timeout" | "ai_refused" | "ai_cut" | "unknown";
export type TalkFailLink = { href: string; label: string };
export type TalkFailRow = { codes: readonly string[]; line: string; next: TalkFailNext; server?: true; link?: TalkFailLink };
/** 동의 안 함 띠의 링크 — 띠 글이 말하는 '내 설정'의 그 화면(스위치를 켜면 동의 창이 열린다 · components/ai-consent/AiConsentSetting.tsx) */
const AI_CONSENT_LINK: TalkFailLink = Object.freeze({ href: "/plan/my/ai-consent", label: "동의하기" });
export type TalkFailure = { kind: TalkFailKind; line: string; next: TalkFailNext };

export const TALK_FAIL_TABLE: Readonly<Record<TalkFailKind, TalkFailRow>> = {
  // 응답이 오지 않음(통신) — 말풍선은 남고 연결되면 저절로 다시(참고 앱: 통신 실패는 다시 시도)
  offline: { codes: [], line: TALK_MESSAGES.unsent, next: "auto" },
  // 서버가 코드 없이 5xx(앞단 오류 화면 등) — 다시 하면 되는 실패라 저절로 다시. 손님에게는 연결 실패와 같은 띠
  server_down: { codes: [], line: TALK_MESSAGES.unsent, next: "auto" },
  closed: { codes: ["TALK_CLOSED", "TALK_NOT_OPEN", "TALK_NOT_READY"], line: TALK_MESSAGES.closed, next: "later" },
  login: { codes: ["ACCOUNT_LOGIN_REQUIRED"], line: TALK_MESSAGES.login, next: "login" },
  consent: { codes: [AI_CONSENT_REQUIRED_CODE], line: AI_CONSENT_MESSAGES.required, next: "consent", link: AI_CONSENT_LINK },
  consent_declined: { codes: [AI_CONSENT_DECLINED_CODE], line: AI_CONSENT_MESSAGES.declined, next: "consent", link: AI_CONSENT_LINK },
  invite: { codes: ["ENTRY_INVITE_REQUIRED"], line: ENTRY_MESSAGES.invite, next: "invite" },
  crowded: { codes: ["ENTRY_CROWDED"], line: ENTRY_MESSAGES.crowded, next: "later" },
  busy: { codes: ["RATE_LIMITED"], line: TALK_MESSAGES.busy, next: "resend" },
  // 하루 한도 — 서버가 '○시에 다시'를 넣은 문장을 보낸다(lib/talk/limits.ts dailyLimitLine)
  daily_limit: { codes: ["TALK_DAILY_LIMIT"], line: TALK_MESSAGES.dailyLimit, next: "usage", server: true },
  // 대화별 오늘 AI 비용 상한(lib/talk/plan-cap.ts) — '내일 다시' 줄은 다음 날 정말 다시 차는 한도에서만(scripts/rule-tomorrow-resets.test.ts)
  plan_cap: { codes: ["TALK_PLAN_CAP"], line: TALK_MESSAGES.planCap, next: "tomorrow" },
  bad_request: { codes: ["TALK_BAD_REQUEST"], line: "보낸 말을 읽지 못했어요. 조금 짧게 다시 보내 주세요.", next: "shorter" },
  // 첨부 — 개수 · 형식 · 크기 · 모두 크기 · 모양 문장이 따로다(lib/talk/attach.ts ATTACH_REFUSED)
  attach: { codes: ["TALK_BAD_ATTACHMENT"], line: ATTACH_REFUSED.shape, next: "attach", server: true },
  attach_closed: { codes: ["TALK_ATTACH_CLOSED"], line: "사진 · 파일 보내기는 아직 준비 중이에요. 글로 보내 주세요.", next: "attach" },
  in_progress: { codes: ["TALK_IN_PROGRESS"], line: "앞서 보낸 말에 아직 답하는 중이에요. 답이 오면 이어서 보내 주세요.", next: "wait" },
  report_not_ready: { codes: ["TALK_REPORT_NOT_READY"], line: "아직 결과를 읽지 못했어요. 잠시 뒤에 결과를 다시 물어봐 주세요.", next: "resend" },
  forbidden: { codes: ["FORBIDDEN"], line: "이 화면에서 보낸 말을 받지 못했어요. 앱을 닫았다가 다시 열어 주세요.", next: "reopen" },
  // 화면이 그려진 뒤 로그인이 다른 계정으로 바뀌었다 — 그 화면에 있던 말을 지금 계정으로 받지 않는다(lib/talk/owner-refusal.ts). 화면은 서버 확인을 다시 받아 스스로 새로 고친다(lib/talk/history-sync.ts talkWrite)
  owner_changed: { codes: [TALK_OWNER_CHANGED_CODE], line: "로그인 계정이 바뀌었어요. 화면을 새로 고쳐 주세요.", next: "reopen" },
  // 흐름 속 AI 호출 실패(lib/llm/complete.ts LLMFailure) — 다시 하면 될 수 있는 것은 [이어서 해 줘]
  ai_failed: { codes: ["failed", "unavailable", "invalid_json", "invalid_response", "invalid_request", "authentication", "quota_exhausted", "cancelled"], line: TALK_MESSAGES.failed, next: "continue" },
  ai_busy: { codes: ["rate_limited"], line: "지금 AI 를 쓰는 분이 많아 답하지 못했어요. 잠시 뒤에 다시 보내 주세요.", next: "continue" },
  ai_timeout: { codes: ["timeout"], line: "답을 만드는 데 너무 오래 걸려 멈췄어요. 잠시 뒤에 다시 보내 주세요.", next: "continue" },
  // 참고 앱: AI 회사가 답을 거절하면 그냥 끊긴 답과 따로 — 같은 부탁을 다시 하라고 하지 않는다
  ai_refused: { codes: ["refusal"], line: "이 부탁에는 답할 수 없어요. 다른 부탁을 해 주세요.", next: "other" },
  ai_cut: { codes: ["output_limit"], line: "답이 너무 길어져 중간에 멈췄어요. 범위를 좁혀서 다시 말씀해 주세요.", next: "continue" },
  // 표에 없는 코드 — 기본 줄
  unknown: { codes: [], line: "지금은 처리하지 못했어요. 잠시 뒤에 다시 보내 주세요.", next: "resend" },
};

export const TALK_FAIL_KINDS = Object.keys(TALK_FAIL_TABLE) as TalkFailKind[];

const BY_CODE: ReadonlyMap<string, TalkFailKind> = new Map(TALK_FAIL_KINDS.flatMap((kind) => TALK_FAIL_TABLE[kind].codes.map((code) => [code, kind] as const)));

/** 손님에게 그대로 보여도 되는 서버 문장인가 — 한국어 해요체 한두 문장, 오류 코드 · 영어 오류 글 · 틀 자리 없음 */
export function customerLine(text: unknown): text is string {
  if (typeof text !== "string") return false;
  const line = text.trim();
  if (!line || line.length > 200 || !/[가-힣]/.test(line)) return false;
  if (/[{}<>`]|\b(?:undefined|null|NaN|Error|Exception|error|failed|http)\b|[A-Za-z]+_[A-Za-z]|[A-Z]{4,}/.test(line)) return false;
  // 영어 낱말 셋 이상이 이어지면 오류 글이다(형식 이름 'jpg · png' 같은 가운뎃점 목록은 된다)
  if (/[A-Za-z]+(?:\s+[A-Za-z]+){2,}/.test(line)) return false;
  return /(?:요|다)[.?!]?$/.test(line);
}

/**
 * 실패 하나 → 표의 한 줄. code 가 표에 있으면 그 줄(server 줄만 서버 문장을 검사해 쓴다), 없으면 상태 번호로 기본 줄.
 * status: HTTP 상태(응답이 없었으면 0 · 흐름 속 error 사건이면 생략)
 */
export function talkFailure(input: { code?: unknown; status?: number; message?: unknown }): TalkFailure {
  const code = typeof input.code === "string" ? input.code : "";
  const known = code ? BY_CODE.get(code) : undefined;
  // 코드 없는 응답 없음 · 5xx 는 다시 하면 되는 실패(참고 앱: 5xx · 통신은 다시 시도, 4xx 는 문구). 모르는 코드를 단 실패는 기본 줄 — 같은 실패를 5초마다 되풀이하지 않게
  const kind: TalkFailKind = known ?? (input.status === undefined || code ? (code ? "unknown" : "ai_failed")
    : input.status === 0 || input.status === 408 || input.status >= 500 ? "server_down"
    : input.status === 429 ? "busy"
    : "unknown");
  const row = TALK_FAIL_TABLE[kind];
  const line = row.server && customerLine(input.message) ? input.message.trim() : row.line;
  return { kind, line, next: row.next };
}

/** 띠 글 → 그 띠에 붙는 링크(표의 link) — 띠에 남는 것은 글뿐이라(다시 열었을 때 포함) 글로 찾는다. 링크 없는 줄 · 표에 없는 글은 null */
export function talkFailBandLink(line: string): TalkFailLink | null {
  const plain = line.trim();
  if (!plain) return null;
  return TALK_FAIL_KINDS.map((kind) => TALK_FAIL_TABLE[kind]).find((row) => row.link && row.line === plain)?.link ?? null;
}

/** 서버가 만드는 줄 — 코드 하나로(엔진 · 대화 길의 error 사건) */
export const talkFailLine = (code: string) => talkFailure({ code }).line;

/** 답 말풍선 글의 끝이 표의 줄인가 — 그 종류(화면이 칩을 고를 때) */
export function talkFailOfText(text: string): TalkFailKind | null {
  const plain = text.trim();
  if (!plain) return null;
  // 같은 줄을 쓰는 종류가 여럿이면 표 차례의 앞 것(다음 행동이 같다 — 시험이 확인한다)
  return TALK_FAIL_KINDS.find((kind) => plain.endsWith(TALK_FAIL_TABLE[kind].line)) ?? null;
}

/**
 * 끝난 답 아래 칩 — 실패 · 끊긴 답이면 표의 다음 행동으로: continue(또는 표에 없는 실패 글)면 [이어서 해 줘], 다른 행동이면 칩 없음(다른 부탁을).
 * 실패가 아니면 그 답의 보기 칩
 */
export function talkFailChips(message: { text: string; failed?: boolean; cut?: boolean; choices?: string[]; next?: string[] }, again: string): string[] | null {
  if (message.failed || message.cut) {
    const kind = talkFailOfText(message.text);
    return !kind || TALK_FAIL_TABLE[kind].next === "continue" ? [again] : null;
  }
  // 보기 칩이 먼저, 없으면 다음 말 제안(lib/talk/next-say.ts) — 칩 줄은 하나
  return message.choices?.length ? message.choices : message.next?.length ? message.next : null;
}
