/*
 * 자율 채팅 화면 ↔ 서버가 주고받는 모양(둘 다 이 파일만 본다). 서버는 상태를 두지 않는다 — 대화 기록은 손님 기기에 사업별로 둔다(lib/talk/storage.ts).
 *   화면 → 서버   POST /api/talk { planId?, clientMsgId?: 말 번호(다시 보내도 한 번만 센다), replyTo?: { text, role } 답장한 말풍선, message, history: [{ role, text }], shown?: [바로 앞 차례의 보기 칩], runId?: 지금 돌고 있는 서버 작업, report?: { runId } 끝난 작업의 결과 차례, deviceBrowser?: true 앱에 휴대폰 안 브라우저 부품이 있음 }
 *   서버 → 화면   한 줄에 JSON 하나(NDJSON): activity(지금 하는 일 한 줄) · text(글 조각) · card(카드) · choices(보기 칩) · plan(사업이 생겼거나 이름이 바뀜) · done(끝) · error
 *   activity      { state: thinking | tool | retrying, label } — 쌓이지 않고 바뀌는 한 줄. label 은 참고 앱 실측 다섯 가지 표(lib/agent/status-words.ts)의 글뿐이다.
 *                 화면은 글 조각이 오거나 차례가 끝나면 지운다. 모르는 state 가 오면 지운다
 * 카드는 도구 결과로만 생긴다(AI 가 말로 단추를 지어내지 않는다). 카드마다 제목 · 한 줄 · 단추 하나.
 */
import type { TalkThinking } from "./thinking";
import type { WorkCard } from "../work/checklist";
import type { TalkArtifactCard } from "../artifacts/types";
import type { TalkCompare } from "./compare";
import type { SettingsLinkCard } from "../agent/connection-settings";
import type { TalkOutboundCard } from "../integrations/card";
import type { TalkApplyCard } from "../apply/card";
import type { TalkRegionCard } from "../providers/region-card";
import type { TalkAttachment, TalkFileMeta } from "./attach";
import type { TalkFrom } from "./from";
import type { TalkReaction } from "./reactions";
import type { TalkStreamEvent } from "./stream-events";
import type { RestCard } from "./cards-rest";
import type { ContactMethodId } from "./contact";
import type { TalkAcceptedEvent } from "./seq";
import type { TalkAgain, TalkQueued } from "./work-line-keep";
import type { TalkFailKind } from "./fail-table";

export type TalkRow = { label: string; value: string; guess?: boolean };
export type TalkCard =
  /**
   * 일 카드 — 말 한마디로 시작한 서버 작업(lib/talk/tools.ts start_work). 시작 단추가 없다: 카드가 나올 때 일은 이미 시작됐다(runId).
   * 본인확인이 필요한 일만 runId 없이 나와 전용 입력 카드를 한 번 거친 뒤 화면이 시작한다(identity). 값은 이 카드 · 대화에 없다.
   * at: 이 카드에서 손님에게 마지막으로 무슨 일이 있었던 때(새 승인 요청 · 끝) — 화면이 대화를 시간 순서대로 놓는 데 쓴다
   */
  | { kind: "work"; id: string; planId?: string; title: string; line: string; goal: string; startUrl?: string; recipeId?: string; runId?: string; identity?: { app: string }; at?: number; outcome?: TalkTaskOutcome; /** 승인 카드 제목 앞의 이모지(AI 가 고른 것 — start_work emoji) */ emoji?: string; /** 대화 안 생각하는 중 덩어리 — 이 일의 걸음(lib/talk/thinking.ts) */ thinking?: TalkThinking }
  /** (예전 대화에 남은 카드) 값 요약 — 지금은 만들지 않는다. 화면은 시작 단추 없이 내용만 보인다 */
  /** 작업 카드 — 대신 해 드리는 일의 값 요약. startable 이면 [시작하기](채팅 안에서 서버 브라우저가 펼쳐진다), 아니면 [넣을 내용 보기] */
  | { kind: "task"; id: string; planId: string; recipeId: string; title: string; line: string; rows: TalkRow[]; startable: boolean; href: string; /** 본인확인이 있는 일 — [시작하기]를 누르면 전용 입력 카드가 이름 · 생년월일 · 휴대폰 번호를 한 번 받는다(이미 맡겼으면 건너뛴다). 값은 이 카드 · 대화에 없다 */ identity?: { app: string }; /** 서버 작업이 끝난 뒤의 결과 — 화면이 적어 둔다(새로 열어도 완료 카드로 남는다) */ outcome?: TalkTaskOutcome }
  /** 확인 카드 — 비용이 큰 일은 손님이 단추를 눌러야 시작한다 */
  | { kind: "confirm-plan"; id: string; planId: string; title: string; line: string; revision: number; /** 고르는 옵션 카드(lib/talk/plan-optional.ts) — 값을 먼저 보인다 */ optional?: true }
  /** 결과물 카드 — [열기]를 누르면 아래에서 시트가 올라온다(입력창은 남는다) */
  | { kind: "result"; id: string; planId: string; what: TalkResultKind; title: string; line: string; href: string }
  /**
   * 서류 카드 — 세무사 글에서 뽑은 준비할 서류 목록(도구 prepare_documents · bundle_documents, lib/talk/documents.ts). 내용은 lib/work/checklist.ts boardCard 그대로.
   * 단추는 많아야 하나(준비된 서류가 있을 때만 [보내기 · 저장]). note: 묶었을 때 세무사에게 보낼 안내 글(손님이 직접 보낸다)
   */
  | { kind: "documents"; id: string; title: string; line: string; card: WorkCard; note?: string }
  /**
   * 답한 승인 카드 — 화면이 남긴다(서버가 만들지 않는다). 손님이 승인 카드에 답하면 그 카드가 회색 + ✓ 로 대화에 남고 손님 말풍선이 붙는다(참고 앱 실측 §4).
   * 화면 썸네일은 저장하지 않는다(이 기기 메모리에서만 보인다). pairs 는 민감한 값을 뺀 이름–값(lib/agent/run/approval.ts)
   */
  | { kind: "approval"; id: string; title: string; line: string; emoji?: string; site?: string; pairs: { name: string; value: string }[]; verb: string; question: string; chosen: "approve" | "decline" }
  /** 답한 선택지 카드 — 화면이 남긴다. 고른 줄 ✓ · 나머지 흐림으로 대화에 남고 손님 말풍선(고른 보기 글)이 붙는다(참고 앱 실측 명세 10 §4-2) */
  | { kind: "choice"; id: string; title: string; line: string; question: string; options: { id: string; label: string }[]; chosen: string }
  /** 끝난 서버 브라우저 카드(화면 넘겨받기) — 화면이 남긴다. '만료' 모양(흐린 썸네일 · 흰 알약)으로 남는다(명세 10 §4-3). 썸네일은 저장하지 않는다. line = 넘겨받을 때의 안내 한 줄.
   * workId: 이 카드를 낸 일 카드 · ended: 넘길 때 일이 이미 끝났으면 그 끝 — 끝난 일의 카드는 끝 상태 한 줄로만 그린다(lib/talk/browser-card.ts) */
  | { kind: "browser"; id: string; title: string; line: string; emoji?: string; workId?: string; ended?: TalkTaskOutcome["status"] }
  /** 금고형 로그인 카드가 남긴 알약 — 화면이 남긴다. saved: 금고에 저장함(✓ 회색 알약) · superseded: 새 카드가 와서 대체됨(흐린 알약, 누를 수 없음). 값은 없다(components/agent-vault-login-card.tsx) */
  | { kind: "vault_login"; id: string; title: string; line: string; site: string; state: "saved" | "sent" | "superseded" }
  /** 전화 대행 카드 — 도구 place_call 이 낸다(lib/phone/tool.ts). 승인 카드로 그리고, 답과 통화 진행은 화면이 적어 둔다(lib/talk/call-card.ts — chosen · live · ended) */
  | TalkCallCard
  /** 연락 방법 고르기 — 도구 contact_counterpart 가 낸다(lib/talk/contact-tool.ts). 확인된 값의 방법(전화 · 문자 · 인스타 DM · 메일)을 한 카드에 나란히, 손님이 고르면 그 방법의 확인 단계(lib/talk/contact-card.ts) */
  | TalkContactCard
  /** 바깥 연동 카드 — 문자 · 알림톡 · 서명 요청 승인 카드와 연결 안내(lib/integrations/card.ts · tools.ts). 답 · 결과는 화면이 적어 둔다 */
  | TalkOutboundCard
  /** 신청 카드 — 사무실 계약 신청 · 세무사 상담 신청(lib/apply · APPLY_REQUEST_ENABLED). 상태는 서버(/api/apply)가 정본 */
  | TalkApplyCard
  /** 지역 고르기 카드 — 동네에서 찾는 일인데 지역을 모를 때 묻는 한 줄 아래(lib/providers/region-card.ts). 누르면 그 지역이 손님 말로 간다 */
  | TalkRegionCard
  /** 예약 확인 카드 — AI 가 쓴 초안(draft_schedule). 손님이 [예약하기]를 눌러야 확정된다(lib/schedule/tool.ts · 실측 선택지 카드 모양) */
  | { kind: "schedule"; id: string; scheduleId: string; title: string; line: string; question: string; options: { id: string; label: string }[] }
  /** 결과물 카드 — 문서 · 그림 · 미니앱을 만들었거나 고쳤다(lib/artifacts/talk.ts). 생김새는 참고 앱 실측 대기 */
  | TalkArtifactCard
  /** 비교 카드 — 맡긴 일의 결과가 여러 개를 견준 것이면 작업 서버 자료로 코드가 만든다(AI 말이 아니다 — lib/talk/compare.ts · 참고 앱 실측 명세 16 §2) */
  | { kind: "compare"; id: string; title: string; line: string; compare: TalkCompare }
  /** 링크 카드 — 끝난 맡긴 일의 결과 사이트 첫 화면 주소 하나(코드가 놓는다 · AI 는 주소를 모른다 — lib/talk/result-link.ts). 누르면 앱 밖 브라우저 */
  | { kind: "link"; id: string; title: string; line: string; url: string }
  /** 설정 여는 카드 — AI 가 바꿀 수 없는 설정(금고 · 연결 권한 · 공유 · 공개 범위 · 계정 보호)을 바꿔 달라고 하면 그 화면을 여는 카드만(lib/talk/settings-tool.ts) */
  | SettingsLinkCard
  /** 대화 카드 나머지 — 금고 로그인 · 인증 코드 · 결제 카드 · 연결 · 제안(lib/talk/cards-rest.ts · 운영자 + TALK_CARDS_REST_ENABLED) */
  | RestCard;
export type TalkCallCard = { kind: "call"; id: string; title: string; line: string; counterpart: string; number: string; questions: string[]; disclosure: string; /** 서버가 서명한 통화표(승인 전) */ ticket: string; chosen?: "approve" | "decline"; /** 건 뒤의 통화표 */ live?: string; /** 끝 — 결과 · 끝난 때 · 받은 때 · 확정된 받아쓰기(통화 방 — lib/talk/call-rooms.ts. AI 에게는 보내지 않는다) */ ended?: { outcome: string; at: number; from?: number; lines?: TalkCallLine[] } };
/**
 * 연락 방법 카드 — methods: 표(data/talk/contact-methods.json) 순서대로 확인된 값의 방법 · call: AI 가 대신 걸 수 있을 때의 통화표(그때만 — 고르면 예전 전화 카드가 된다) ·
 * picked: 손님이 고른 방법(확인 단계) · opened: 손님이 앱을 연 방법. 서버는 아무것도 보내지 않는다(문자 · 메일 · DM 은 손님 휴대폰의 앱에서 손님이 보낸다)
 */
export type TalkContactCard = { kind: "contact"; id: string; title: string; line: string; counterpart: string; questions: string[]; message: string; methods: { id: ContactMethodId; value: string }[]; call?: { number: string; disclosure: string; ticket: string }; picked?: ContactMethodId; opened?: ContactMethodId[] };
/** 통화 받아쓰기 한 줄 — me = 우리 쪽(오늘창업 AI) · them = 상대 */
export type TalkCallLine = { side: "me" | "them"; text: string };
export type TalkResultKind = "plan" | "direction" | "tasks" | "homepage" | "files";
export type TalkTaskOutcome = { status: "done" | "failed" | "stopped"; line: string; label?: string; value?: string };

export type TalkActivityState = "thinking" | "tool" | "retrying";
export type TalkEvent =
  /** typing · toolUsed · seg · retract · assistant · system — lib/talk/stream-events.ts */
  | { type: "activity"; state: TalkActivityState; label: string; typing?: boolean; toolUsed?: boolean; /** 도는 도구 이름 — 화면이 생각하는 중 덩어리의 한 줄로(lib/talk/thinking.ts 표) */ tool?: string }
  | { type: "text"; text: string; seg?: number }
  | TalkAcceptedEvent
  | { type: "card"; card: TalkCard }
  | { type: "choices"; options: string[] }
  /** 다음 말 제안 — 손님이 눌러야 할 것이 없는 답 끝에 손님이 다음에 할 만한 말 2~3개(lib/talk/next-say.ts). 보기 칩과 같은 칩 줄에, 보기 칩이 없을 때만 */
  | { type: "next"; says: string[] }
  | { type: "plan"; planId: string; title: string }
  | { type: "done"; reason: TalkEndReason; steps: number }
  | { type: "error"; code: string; message: string }
  /** 말로 멈춘 일 — 화면이 그 일 카드에 '멈춤' 결과를 바로 적는다(lib/talk/stop.ts) */
  | { type: "stopped"; runId: string; line: string }
  /**
   * 앞 일이 도는 중(또는 이 차례에 막 시작)이라 이 부탁은 줄 세웠다 — 화면이 그 일의 결과 차례 뒤에 goal 만 숨은 차례로 다시 보낸다(lib/talk/work-line.ts · lib/talk/queued-asks.ts).
   * goal: 그 일의 목표 문장(120자 안팎) · order: 이 차례에서 줄 선 순서(1부터). 화면에 그리는 것은 없다
   */
  | { type: "queued"; runId: string; goal?: string; order: number }
  | TalkStreamEvent;
/** end: 다 말함 · asked: 질문으로 끝남 · steps: 걸음 상한 · failed: AI 호출 실패 */
export type TalkEndReason = "end" | "asked" | "steps" | "failed";

export type TalkHistoryTurn = { role: "user" | "assistant"; text: string };
/** shown: 바로 앞 AI 차례에 화면에 보인 보기 칩(같은 보기를 잇달아 내지 않으려고 함께 보낸다) */
export type TalkRequest = { planId?: string; message: string; history: TalkHistoryTurn[]; shown?: string[]; /** 지금 돌고 있는 서버 작업 — 대기 중인 승인 요청을 손님 말로 답할 수 있게 */ runId?: string; /** 결과 차례 — 이 작업이 끝났다. 서버가 작업 서버에서 결과를 읽어 AI 가 말로 전한다(lib/talk/report.ts). message 는 쓰지 않는다. site: 그 일 카드의 결과 사이트 첫 화면 주소(링크 카드 — 서버가 다시 거른다, lib/talk/result-link.ts) */ report?: { runId: string; site?: string }; /** 화면이 붙인 말 번호 — 같은 말을 다시 보내도 하루 횟수를 한 번만 센다 */ clientMsgId?: string; /** 말풍선 하나에 답장 — 그 말풍선 글(200자까지) */ replyTo?: TalkReply; /** 이번 말에 붙인 사진 · 파일(lib/talk/attach.ts) */ attachments?: TalkAttachment[]; /** 음성 대화에서 한 말(명세 02 사실: channel chat | voice) — voice 일 때만 */ channel?: "voice"; /** 앞 차례 보기 칩을 눌러 보낸 말 — 몇 번째 칩(명세 02 §2-2 context, lib/talk/service.ts) */ context?: { kind: "choice"; index: number }; /** 앱이 휴대폰 안 브라우저 부품을 갖고 있다(lib/agent/device/bridge.ts) — 서버는 스위치 · 운영자와 함께 본다(lib/talk/continue.ts talkDeviceBrowser) */ deviceBrowser?: true; /** 줄 세웠던 부탁을 앞 일이 끝난 뒤 다시 보낸 차례 — 처음 보낸 말 번호(+ 다시 보낸 항목 열쇠). 기록에 숨은 줄로 남는다(손님 말풍선은 처음 그 말 하나) */ again?: TalkAgain };
/** 답장 — 길게 눌러 고른 말풍선 하나의 글과 누구의 말인지 */
export type TalkReply = { text: string; role: "user" | "assistant" };

/** 손님 기기에 남기는 말 하나 */
/** report: 화면이 보낸 숨은 결과 차례(말풍선으로 그리지 않는다) — 같은 작업의 결과를 두 번 묻지 않게 기록에 남긴다 */
/** sendError: 손님 말이 서버에 닿지 못했다(연결) — 말풍선은 남고 아래 '전송 안 됨', 연결되면 화면이 같은 번호로 저절로 다시 보낸다(단추 없음 — 참고 앱 실측 3-9). replyTo: 답장한 말풍선 */
/** cut: 글이 조금 나오다 끊긴 AI 답(서버 기록의 '끊김') — 끝에 [이어서 해 줘] 칩. 글이 하나도 없이 끊겼으면 failed */
export type TalkMessage = { id: string; role: "user" | "assistant"; text: string; at: number; cards?: TalkCard[]; choices?: string[]; failed?: boolean; cut?: boolean; report?: { runId: string; site?: string }; sendError?: string; /** 못 보낸 까닭의 종류(실패 표 lib/talk/fail-table.ts) — 다시 열어도 까닭을 지키고, 연결 실패만 저절로 다시 보낸다(lib/talk/send-fail.ts) */ sendFail?: TalkFailKind; replyTo?: TalkReply; /** 붙인 사진 · 파일의 이름 · 종류 · 크기(첨부 자체는 남기지 않는다) */ files?: TalkFileMeta[]; /** 말풍선 반응 — 손님이 길게 눌러 고른 이모지(lib/talk/reactions.ts) */ reactions?: TalkReaction[]; /** 음성 대화에서 오간 말(lib/voice/talk-lines.ts) */ channel?: "voice"; /** 확정 답의 말풍선 자르는 위치(lib/talk/stream-events.ts) */ parts?: number[]; /** 서버 기록 번호(lib/talk/seq.ts) — 서버가 받은 말에만 */ seq?: number; /** 다음 말 제안(AI 답에만 — lib/talk/next-say.ts). 마지막 답의 것만 칩으로 보인다 */ next?: string[]; /** 대화 안 생각하는 중 덩어리 — AI 답에만(lib/talk/thinking.ts) */ thinking?: TalkThinking; /** 손님 말의 출처 — 말풍선 위 꼬리표 한 줄(둘러보기 [시작] · lib/talk/from.ts). 이 기기에만 */ from?: TalkFrom; /** 줄 세웠던 부탁을 앞 일이 끝난 뒤 화면이 다시 보낸 숨은 차례(말풍선으로 그리지 않는다) — 처음 보낸 말 번호(+ 다시 보낸 항목 열쇠) */ again?: TalkAgain; /** 이 말에서 줄 선 부탁들 — 앱을 닫았다 열어도 줄이 남게(lib/talk/work-line-keep.ts) */ queued?: TalkQueued[] };

export const TALK_MESSAGES = {
  closed: "아직 준비 중이라 대화를 열지 못했어요. 잠시 뒤에 다시 와 주세요.",
  login: "로그인하지 않아 대화를 열지 못했어요. 로그인해 주세요.",
  dailyLimit: "오늘 쓸 수 있는 대화를 다 써서 보내지 못했어요. 내일 다시 채워지니 그때 보내 주세요.",
  planCap: "이 대화는 오늘 쓸 수 있는 만큼 다 써서 답하지 못했어요. 내일 다시 채워지니 그때 보내 주세요.",
  busy: "말이 너무 빨리 이어졌어요. 잠시 뒤에 다시 보내 주세요.",
  failed: "지금은 답하지 못했어요. 잠시 뒤에 다시 보내 주세요.",
  /** 손님 말이 서버에 닿지 못했다(연결) — 입력창 위 회색 띠. 말풍선은 남고 연결되면 저절로 보낸다 */
  unsent: "연결이 끊겨 보내지 못했어요. 보낸 말은 그대로 있어요. 연결되면 바로 보내니 잠시 기다려 주세요.",
  steps: "여기까지 하고 잠깐 멈출게요. 이어서 할 일을 말씀해 주세요.",
} as const;
