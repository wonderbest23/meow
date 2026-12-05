import type { IdentityPart } from "../identity";
import type { AgentRecipe, AgentVault, HandoffReason } from "../types";
import type { AgentRequest } from "./requests";

/*
 * 가상 브라우저 에이전트 엔진의 모양(docs/실행형-에이전트-가상브라우저-시제품-2026-12-03.md).
 * 갈아 끼우는 경계 세 곳이 여기서 정해진다:
 *   Brain          두뇌   — 대본(scripted-brain.ts) 또는 Claude(claude-brain.ts · 유료라 개발용 실행에서만). 같은 next() 모양
 *   BrowserDriver  브라우저 — 지금은 이 Mac 의 크롬(scripts/agent-runner), 나중은 클라우드 브라우저
 *   SealedVault    금고   — vault-zones.ts (이번에는 규칙과 모양만)
 * 이 폴더(lib/agent/run)는 브라우저 · 네트워크 · node 전용 기능을 쓰지 않는다 — 시험이 가짜 드라이버로 전부 돈다.
 */

/** 사람이 필요한 까닭 — 로그인(본인인증) · 보안문자 · 결제 · 제출 · 그 밖의 확인 */
export type HumanReason = HandoffReason;

/** 두뇌가 고르는 한 걸음. note 는 손님에게 보일 쉬운 말(없으면 엔진이 만든다) */
export type AgentAction =
  | { kind: "navigate"; url: string; note?: string }
  /** irreversible: 두뇌가 스스로 '되돌릴 수 없는 버튼'이라고 표시 — 표시하면 반드시 손님에게 넘어간다(표시하지 않아도 guard 가 버튼 글자로 잡는다) */
  | { kind: "click"; x: number; y: number; irreversible?: "submit" | "payment"; note?: string }
  | { kind: "type"; text: string; note?: string }
  | { kind: "key"; key: string; note?: string }
  /** 고르는 칸(드롭다운)에서 선택지 하나를 고른다 — 선택지 목록은 화면 그림에 나오지 않는 브라우저가 많아(맥 크롬) 누르기 · 키로는 못 고른다 */
  | { kind: "select"; x: number; y: number; option: string; note?: string }
  | { kind: "scroll"; dy: number; note?: string }
  | { kind: "wait"; ms: number; note?: string }
  /** 봉인된 금고의 값을 쓴다 — 두뇌는 손잡이(ref)만 말하고 값은 보지 못한다. 금고가 드라이버에 바로 넣는다 */
  | { kind: "use_secret"; ref: string; part: SecretPart; note?: string }
  | { kind: "ask_human"; reason: HumanReason; message: string }
  /** 손님에게 보기 가운데 하나를 고르게 한다(승인 요청 카드의 choice) — 고른 보기가 다음 걸음의 지난 일로 돌아온다 */
  | { kind: "ask_choice"; question: string; options: string[] }
  /** compare: 여러 개를 견준 결과(이름 · 값 · 상품 주소 · 그림) — 받는 쪽(lib/talk/compare.ts cleanCompare)이 다시 거른다 */
  | { kind: "done"; summary: string; result?: { label: string; value: string }; compare?: unknown }
  | { kind: "fail"; reason: string };

/** 화면에서 누르거나 입력할 수 있는 것 하나 — 드라이버가 읽어 준다. 안전 검사(guard)가 두뇌 말을 믿지 않고 이것으로 판단한다 */
export type ScreenElement = {
  /** 보이는 이름(버튼 글자 · 칸 이름표 · placeholder) */
  label: string;
  kind: "button" | "link" | "input" | "select" | "textarea" | "other";
  /** input 의 type(text · password · tel …) */
  inputType?: string;
  name?: string;
  autocomplete?: string;
  /** 지금 들어 있는 값 — 민감한 칸은 드라이버가 읽지 않는다(늘 빈 글) */
  value?: string;
  /** 고르는 칸의 선택지 글자(보이는 그대로) */
  options?: string[];
  /** 화면 좌표(픽셀) */
  rect: { x: number; y: number; w: number; h: number };
  /** 신청서를 보내는 버튼인가(form 의 submit) */
  submit?: boolean;
  /** 이 버튼이 속한 신청서에 비밀번호 같은 민감한 칸이 있는가 */
  formSensitive?: boolean;
  /** 체크 칸 · 고르는 동그라미가 켜져 있는가 */
  checked?: boolean;
  /** 화면 밖(옆 · 아래로 넘친 곳)에 있다 — readAll 에서만 온다. handle 로 화면 안에 데려온 뒤(reveal) 다시 읽어서 쓴다 */
  offscreen?: boolean;
  handle?: string;
  /** 보이는 이름 말고 이 요소의 다른 글(aria-label · title · value · alt · 안의 글 — 각 80자) — 누르기 관문(guard.ts)이 모두 함께 본다 */
  texts?: string[];
  /** 글 하나라도 80자를 넘어 잘렸다 — 엔진은 이런 버튼을 누르지 않는다 */
  cut?: boolean;
  /** 다른 화면으로 가기만 하는 보통 링크(a[href^=http] · 누르기 처리 · role=button 없음) — 주소 열기와 같다 */
  nav?: boolean;
  /** 탭(role=tab) */
  tab?: boolean;
  /** 이 요소가 속한 신청서의 칸 수(숨은 칸 포함 · 신청서가 없으면 0) — 찾는 칸 하나뿐인 신청서에서만 Enter 를 그냥 누른다 */
  formFields?: number;
  /** 신청서 안이거나 신청서에 이어진 것 — 읽기만 하는 글(guard.ts readOnlyIntent)이어도 그냥 누르지 않는다 */
  inForm?: boolean;
  /** 신청서가 가는 곳의 경로(form action · 버튼 formaction) · 신청서의 제목 — 버튼 글이 '제출'뿐이어도 탈퇴 · 예약 화면이면 엔진이 누르지 않는다 */
  formAt?: string;
  formHead?: string;
  /** 열린 shadow DOM 을 품었다 — 보이는 글을 다 믿을 수 없어 그냥 누르지 않는다 */
  shadow?: boolean;
  /** 이름표(label)거나 칸을 품었다 — 누르면 칸이 바뀐다 */
  control?: boolean;
  /** CSS ::before · ::after 로 글을 그린다(보이는 글이 DOM 글과 다를 수 있다) — 그냥 누르지도 엔진이 누르지도 않는다 */
  pseudo?: boolean;
  /** role=checkbox · switch · radio · aria-checked 로 꾸민 체크 칸(input 이 아님) — 체크 칸과 똑같이 늘 카드 */
  role?: "checkbox" | "radio";
};

/** 드라이버가 읽은 화면 글자와 요소 */
export type ScreenRead = { text: string; elements: ScreenElement[]; /** 지금 입력이 들어갈 칸(elements 의 순번) */ focused: number | null } & ScreenScan;
/**
 * 누르기 그물(드라이버가 할 수 있을 때) — 엔진이 누르는 동안 페이지가 보내려는 것(GET 이 아닌 요청 · 신청서 보내기 · fetch · XHR · 비컨 · 손님 값이 든 GET)을 붙잡아 보내지 않는다.
 *   guard: 이 화면에서 그물이 선다(없거나 false 면 엔진은 어떤 버튼도 그냥 누르지 않는다 — guard.ts pressRules)
 */
export type NetGuard = { guard: boolean };
/** 승인한 제출 하나의 모양 — 신청서(button.form)가 가는 곳 · 방법 · 모든 칸 이름–값(숨은 칸 포함). 승인 카드를 열 때와 누르기 직전이 같아야 하고, 나가는 요청도 이것과 같아야만 보낸다 */
export type SubmitSpec = { method: string; action: string; enctype: string; form: number; entries: Array<[string, string]>; /** 칸마다 종류(text · hidden · select · checkbox …) — 손님 차례 판단(보내는 값) */ kinds?: string[]; /** accept-charset — UTF-8 이 아니면 본문을 맞춰 볼 수 없다 */ charset?: string };
/** 그물을 거는 방법 — values: 화면에 채운 손님 값(이것이 든 요청은 붙잡는다) · allow: 승인한 제출 하나(같은 요청 한 번만 보낸다) · trust: 손님이 맡긴 일(금고 로그인 · 본인확인 [인증 요청]) */
export type NetMode = { values?: readonly string[]; allow?: SubmitSpec | null; trust?: boolean; /** 엔진이 이 걸음에 넣는 글 — 넣는 동안 앞부분이 나가는 것도 붙잡는다 */ typing?: string; /** 승인한 제출을 누르는 걸음 — 그 제출 말고는 값이 없어도 GET 아닌 것은 모두 붙잡는다 */ strict?: boolean; /** 모두 막기 — allow 하나 말고는 GET · 새 창까지 모두(승인한 순간 값을 넣고 누르는 사이 · 손님이 아직 만지지 않은 넘겨받기) */ deny?: boolean; /** 칸 하나짜리 검색 칸에 넣는 글 — 값이 든 문서로 보지 않는다 */ search?: boolean; /** 금고 값을 넣는 걸음 — 값이 든 문서로 보지 않는다(로그인은 그 사이트 일, 다른 사이트로는 끊는다) */ secret?: boolean };
/** 그물을 건 뒤 본 것 — held: 붙잡아 보내지 않은 것(엔진이 누른 것 때문) · allowed: 승인한 제출로 보낸 것 */
export type NetSeen = { held: number; allowed: number; first?: string; /** 붙잡은 것 가운데 동의 표시(agree · consent · 동의 …)가 실린 것이 있다 — 동의 카드로 */ consent?: boolean };
/**
 * 안전 검사만 보는 것(두뇌에게 가지 않는다) — heads: 문서 제목 · h1 · h2 / scan: 화면의 모든 글(20만 자까지 — 두뇌가 보는 text 는 앞부분만) / scanCut: 그보다 길었다.
 * 돈 · 위험한 낱말 검사는 scan 을 본다. scanCut 이거나 scan 이 없는데 text 가 꽉 찼으면(모름) 엔진은 누르지 않는다(guard.ts screenSafe)
 */
export type ScreenScan = { heads?: string[]; scan?: string; scanCut?: boolean; /** 서명 패드(넓은 canvas · sign 이름) — 전자 서명은 손님만(guard.ts customerOnly) */ pad?: boolean; /** 누르기 그물이 서는가(드라이버) */ net?: NetGuard };

/** 두뇌가 보는 화면 */
export type Observation = { url: string; title: string; screenshot?: Uint8Array; text?: string; elements?: ScreenElement[]; focused?: number | null } & ScreenScan;

/** 금고 값의 어느 부분 — 아이디 · 비밀번호(칸에 입력) · 로그인 상태(쿠키 묶음을 브라우저에 되돌림) */
/** totp: 사이트 2단계 키로 만든 6자리 코드(시드가 아니다 — lib/agent/vault-login/totp.ts). 이름은 금고 사용 기록의 칸 이름(username · password · totp)과 같다 */
export type SecretPart = "username" | "password" | "totp" | "session" | IdentityPart;
/**
 * 두뇌 · 기록이 볼 수 있는 금고 항목의 겉모습 — 값은 없다. identity: 본인확인 정보(이름 · 생년월일 · 휴대폰 — lib/agent/identity.ts).
 * 금고형 로그인 종류(totp · app_password · api_key · address · phone — lib/agent/vault-login/items.ts). text: 읽어도 되는 종류(주소 · 전화)만 한 줄
 */
export type SealedRefView = { id: string; site: string; kind: "login" | "session" | "identity" | "totp" | "app_password" | "api_key" | "address" | "phone"; label: string; text?: string };

/** 손님이 넘겨받아 하는 입력 — 좌표는 화면 픽셀. 엔진은 이것을 기록하지 않는다 */
/** 넘겨받기 입력(화면 픽셀) — 약속과 허용 표는 lib/agent/remote/input.ts. paste · text 의 글은 브라우저에 넣고 버린다(어디에도 남기지 않는다) */
export type HumanInput =
  | { type: "tap"; x: number; y: number }
  | { type: "down" | "move" | "up"; x: number; y: number }
  /** 오른쪽 클릭(두 손가락 톡) */
  | { type: "context"; x: number; y: number }
  | { type: "text"; text: string }
  | { type: "paste"; text: string }
  | { type: "key"; key: string; mods?: Array<"Control" | "Shift"> }
  | { type: "scroll"; dy: number; dx?: number; x?: number; y?: number };

/** 브라우저 — 구현을 갈아 끼운다(이 Mac 의 크롬 → 클라우드 브라우저) */
export interface BrowserDriver {
  open(): Promise<void>;
  goto(url: string): Promise<void>;
  screenshot(): Promise<Uint8Array>;
  click(x: number, y: number): Promise<void>;
  type(text: string): Promise<void>;
  key(key: string): Promise<void>;
  scroll(dy: number): Promise<void>;
  /** 좌표에 있는 고르는 칸에서 글자가 같은 선택지를 고른다 — 골랐으면 true */
  select(x: number, y: number, option: string): Promise<boolean>;
  url(): Promise<string>;
  title(): Promise<string>;
  /** 화면 글자와 요소 읽기 — 비밀번호 같은 민감한 칸의 값은 읽지 않는다 */
  read(): Promise<ScreenRead>;
  /** (있으면) 화면 밖으로 넘친 것까지 읽기 · 그것을 화면 안으로 데려오기 — 본인확인 창이 휴대폰 폭보다 넓은 사이트(홈택스)에서 쓴다 */
  readAll?(): Promise<ScreenRead>;
  /** (있으면) 모든 칸의 지문 — 브라우저 안에서 값 전체 · 숨은 칸 · 화면 아래 칸 · 열린 shadow DOM · contenteditable · 신청서 주소까지 해시만 만든다(read-script.ts FORM_PRINT_SCRIPT — 일마다 소금). 값은 돌려주지 않는다. 없으면 엔진은 승인한 제출도 누르지 않는다 */
  formPrint?(salt: string): Promise<string>;
  /** (있으면) 지금까지 맨 위 창이 GET 이 아닌 방법(신청서 POST)으로 옮겨 간 횟수 — 그냥 누른 것(읽기만 하는 글) 뒤에 제출처럼 바뀌었는지 엔진이 본다(runner.ts submitLike) */
  navPosts?(): number;
  /** (있으면) 누르기 그물을 건다(null 이면 푼다 — 손님 차례 · 주소 열기) */
  guardNet?(mode: NetMode | null): Promise<void>;
  /** (있으면) 그물을 건 뒤 붙잡은 것 · 승인한 제출로 보낸 것 */
  netSeen?(): Promise<NetSeen>;
  /** (있으면) 그 자리 버튼이 보낼 제출의 모양(SubmitSpec) — 신청서 버튼이 아니면 null */
  submitSpec?(x: number, y: number): Promise<SubmitSpec | null>;
  /** 승인한 순간에만 값을 화면에 넣는다 — 그 자리 · 그 이름의 글 칸. 하나라도 못 넣으면 false. 이것이 있는 드라이버에서는 엔진이 승인 전에 손님 값을 화면에 넣지 않는다(runner.ts 맡아 둔 값) */
  fillFields?(fields: ReadonlyArray<{ x: number; y: number; name: string; value: string }>): Promise<boolean>;
  reveal?(handle: string): Promise<boolean>;
  /** (있으면) 손잡이가 가리키는 칸을 입력 자리로 삼기 — 다른 것에 가려져 누를 수 없는 칸에 쓴다(값은 넣지 않는다) */
  focus?(handle: string): Promise<boolean>;
  /** 손님 넘겨받기 통로 — 두뇌 · 기록을 거치지 않고 브라우저로 바로 간다 */
  human(input: HumanInput): Promise<void>;
  /** 지금 로그인 상태(쿠키 묶음)를 글로 — 금고에 넣을 때만 부른다. site 에 속한 것만 */
  exportSession(site: string): Promise<string>;
  /** 금고에서 꺼낸 로그인 상태를 되돌린다 — site 에 속한 쿠키만 받아들인다 */
  restoreSession(data: string, site: string): Promise<void>;
  close(): Promise<void>;
  /** (있으면) 바로 앞 goto 의 첫 문서 HTTP 번호 — 사이트가 막았는지 알아채는 데만 쓴다(site-block.ts). 모르면 null */
  readonly lastStatus?: number | null;
}

/** 두뇌에게 건네는 지난 걸음 — 손님이 넘겨받은 동안의 일은 '넘겨받았다'는 사실만 있다 */
export type HistoryItem =
  | { by: "agent"; action: AgentAction; outcome: "ok" | "blocked" | "asked"; reason?: string }
  | { by: "human"; reason: HumanReason }
  /** 엔진이 두뇌에게 묻지 않고 한 일 — identity: 금고의 본인확인 정보를 넣고 인증 요청을 보냈고, 손님이 앱에서 승인했다(값은 없다) · pressed: 손님이 승인한 그 버튼 하나를 눌렀다 */
  | { by: "engine"; did: "identity" }
  | { by: "engine"; did: "pressed"; label: string }
  /** 손님이 승인 요청 카드에 답했다 — declined: 그 버튼을 누르지 말라고 했다 · chose: 보기 하나를 골랐다 · handed: 승인했지만 이 단계에서는 에이전트가 누르지 않아 화면을 넘겼다 */
  | { by: "customer"; said: "declined" | "handed"; label: string }
  | { by: "customer"; said: "chose"; option: string }
  /** 엔진이 주소 규칙 때문에 화면을 떠났다(리다이렉트로 내부 주소에 닿음) */
  | { by: "engine"; did: "left"; reason: string }
  /** 이 사이트의 다른 페이지는 열렸는데 이 페이지만 막혔다 — 엔진이 마지막으로 열린 페이지로 돌려놓았다(lib/agent/run/site-block.ts) */
  | { by: "engine"; did: "detour"; site: string }
  /** 결제 지킴이(payment-guard.ts)가 결제 뒤 화면을 봤다 — confirmed: 확인 번호 · 완료 글(note = 번호) · error: 결제 오류 글(note) · unknown: 결제됐는지 모름 */
  | { by: "engine"; did: "payment"; state: "confirmed" | "error" | "unknown"; note: string };

/**
 * 과제 — 작업 설명서가 없어도 되는 일의 모양. 두뇌는 목표를 보고 스스로 길을 찾는다. 작업 설명서는 '있으면 참고하는 메모'(BrainInput.recipe)일 뿐이다.
 *   goal   손님이 맡긴 일(한두 문장)
 *   start  처음 열 주소(없으면 메모의 사이트 주소)
 *   sites  과제의 사이트 — 손님 정보(사업 정보 · 금고 값)를 넣어도 되는 곳. 기본은 시작 주소와 메모의 사이트. 그 밖의 사이트는 읽기만 한다
 */
export type AgentTask = { goal: string; title?: string; start?: string; sites?: readonly string[] };

/** sealed: 금고 항목의 겉모습(값 없음) — 두뇌는 '이 손잡이를 써 달라'고만 할 수 있다. recipe: 참고 메모(없을 수 있다) */
export type BrainInput = { goal: string; task?: AgentTask; recipe?: AgentRecipe; vault: AgentVault; sealed: SealedRefView[]; observation: Observation; history: HistoryItem[] };

/**
 * 엔진이 쓰는 금고 창구 — 손님 한 명에게 묶여 있다(구현: lib/agent/vault-sealed).
 * use 는 값을 돌려주지 않는다. 받는 쪽(sink)이 드라이버에 넣는 그 순간에만 평문이 있다.
 */
export interface SealedAccess {
  refs(): Promise<SealedRefView[]>;
  /** at: 지금 페이지 — 주면 저장한 로그인은 그 사이트 · 하위 주소 · 같은 서비스 묶음에서만 열린다(lib/agent/vault-login/scope.ts) */
  use(refId: string, part: SecretPart, sink: (plain: string) => Promise<void>, at?: { host: string }): Promise<void>;
  /** 손님이 동의했을 때만 부른다 — 로그인 상태를 금고에 넣는다 */
  saveSession(site: string, label: string, data: string): Promise<void>;
}

/** 두뇌 — 가짜 두뇌와 나중의 Claude 두뇌가 같은 모양 */
export interface Brain {
  /** 화면 그림이 필요한 두뇌인가(Claude 는 true, 대본은 false — 그림을 찍지 않아 빠르다) */
  wantsScreenshot?: boolean;
  next(input: BrainInput): Promise<AgentAction>;
}

export type RunStatus = "running" | "needs_human" | "done" | "failed" | "stopped";

/** 한 걸음 기록 — 손님에게 보여 줄 쉬운 말 한 줄. 넘겨받기 중의 입력 내용은 절대 들어가지 않는다 */
export type RunStep = { n: number; at: number; by: "agent" | "human" | "system"; text: string };

/** 상태 한 줄 — 지금 무엇을 하는 중인지. 쌓이지 않고 바뀐다(lib/agent/run/activity.ts 의 표) */
export type RunActivity = { state: "thinking" | "tool" | "retrying"; label: string };

export type RunState = {
  id: string;
  /** 참고한 작업 설명서 — 없으면 빈 글(자유 과제) */
  recipeId: string;
  /** 어디서 열렸는가 — device: 손님 휴대폰 안 브라우저(lib/agent/device). 없으면 서버 브라우저 */
  where?: "device";
  /** 카드 제목(목표 요약 — 메모가 있으면 그 일의 이름) · 손님이 맡긴 목표 */
  title?: string;
  goal?: string;
  status: RunStatus;
  /** 지금 하는 일 한 줄 — 돌고 있을 때만 */
  activity?: RunActivity | null;
  /** 대기 중인 승인 요청 카드(needs_human 일 때) · 지난 카드까지(최근 것) — lib/agent/run/requests.ts */
  request?: AgentRequest | null;
  requests?: AgentRequest[];
  steps: RunStep[];
  /** 사람이 필요한 순간 — needs_human 일 때만. request 에서 만들어진다(요청 장부를 모르는 예전 화면이 읽는다) */
  handoff: { reason: HumanReason; message: string; since: number; /** '다음부터 자동으로 로그인할까요?'를 물을 수 있는 자리인가 */ offerSave: boolean; /** 손님이 방금 같은 까닭으로 마쳤다고 했는데 아직 끝나지 않아 다시 넘겼다 */ retry?: boolean; /** 화면에서 할 일이 없다 — 손님은 휴대폰의 이 앱에서 승인만 하고 [인증했어요]를 누른다(화면을 펼치지 않는다) */ approve?: { app: string } } | null;
  /** 끝났을 때 — 한 일 요약과 결과(접수 번호 등) */
  result: { summary: string; label?: string; value?: string; compare?: unknown;
    /** 끝난 화면의 전체 주소(물음표 뒤 없음 — approval.ts resultUrl) · 결과 화면에서 되읽은 이름–값(필드 이름: 값)과 동사(엔진이 승인한 버튼을 직접 눌렀을 때만). 결과 말풍선이 되풀이한다(명세 10 §12-25) */
    url?: string; entered?: Array<{ name: string; value: string }>; verb?: string; /** 응답에서 되읽은 값이 승인한 값과 모두 같았다 — 아닐 때 결과 말풍선은 "그대로"라고 하지 않는다 */ checked?: boolean } | null;
  /** 실패 · 중지 까닭(쉬운 말) */
  ended: string | null;
  /** 사이트가 서버 브라우저를 막아서 끝났을 때만 — 대화가 이것을 보고 다음 길(lib/agent/site-routes.ts)로 넘어간다. 글 · 화면 내용은 없다 */
  blocked?: { site: string; kind: "blocked" | "install"; signal: string } | null;
  /** 일부 페이지만 막혀 열리는 다른 페이지로 대신 본 사이트 — 결과를 전할 때 제한을 한 줄로 밝힌다(참고 앱 실측: 쿠팡 검색 결과) */
  detours?: Array<{ site: string }>;
  startedAt: number;
  endedAt: number | null;
};
