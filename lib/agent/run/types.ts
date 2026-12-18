import type { IdentityPart } from "../identity";
import type { AgentRecipe, AgentVault, HandoffReason } from "../types";
import type { FailKind } from "./fail-kinds";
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
  /**
   * irreversible: 두뇌가 스스로 '되돌릴 수 없는 버튼'이라고 표시 — 표시하면 반드시 손님에게 넘어간다(표시하지 않아도 guard 가 버튼 글자로 잡는다)
   * hold: 손님이 하지 말라고 한 단계의 단추 — 누르지 않고 그 바로 앞에서 승인 카드를 연다(단계 · 연결 '알아서'와 상관없이 늘 묻는다 · 참고 앱 실측 2026-12-06 상황 2-나)
   */
  | { kind: "click"; x: number; y: number; irreversible?: "submit" | "payment"; hold?: true; note?: string }
  | { kind: "type"; text: string; note?: string }
  | { kind: "key"; key: string; note?: string }
  /** 고르는 칸(드롭다운)에서 선택지 하나를 고른다 — 선택지 목록은 화면 그림에 나오지 않는 브라우저가 많아(맥 크롬) 누르기 · 키로는 못 고른다 */
  | { kind: "select"; x: number; y: number; option: string; note?: string }
  /** 준비된 게시물의 사진 붙이기 — 그 자리를 눌러 뜨는 파일 고르기 창에 엔진이 쥔 사진을 넣는다(두뇌는 파일을 고르지 못한다 · prepared-post.ts) */
  | { kind: "attach"; x: number; y: number; note?: string }
  /** 준비된 게시물의 글 넣기 — 지금 입력 자리에 엔진이 쥔 글을 넣는다(두뇌는 글을 보지도 바꾸지도 못한다) */
  | { kind: "put_post_text"; note?: string }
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
};

/** 드라이버가 읽은 화면 글자와 요소 */
export type ScreenRead = { text: string; elements: ScreenElement[]; /** 지금 입력이 들어갈 칸(elements 의 순번) */ focused: number | null };

/** 두뇌가 보는 화면 */
/** screenshotWhy: 그림이 빈 까닭을 드라이버가 알 때 — blank(기기가 찍은 그림이 한 색이라 보내지 않음, lib/agent/device/protocol.ts SHOT_BLANK) */
export type Observation = { url: string; title: string; screenshot?: Uint8Array; screenshotWhy?: "blank"; text?: string; elements?: ScreenElement[]; focused?: number | null };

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
  /** (있으면) 그 자리를 눌러 뜨는 파일 고르기 창에 이 파일들을 넣는다 — 창이 뜨지 않으면 false */
  attach?(x: number, y: number, paths: readonly string[]): Promise<boolean>;
  /** (있으면) 지금 입력 자리(글 칸 · 글 쓰는 상자)에 글을 넣는다 — 입력 자리가 글 칸이 아니거나 가려지는 칸이면 false */
  putText?(text: string): Promise<boolean>;
  url(): Promise<string>;
  title(): Promise<string>;
  /** 화면 글자와 요소 읽기 — 비밀번호 같은 민감한 칸의 값은 읽지 않는다 */
  read(): Promise<ScreenRead>;
  /** (있으면) 화면 밖으로 넘친 것까지 읽기 · 그것을 화면 안으로 데려오기 — 본인확인 창이 휴대폰 폭보다 넓은 사이트(홈택스)에서 쓴다 */
  readAll?(): Promise<ScreenRead>;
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
  /** (있으면) 바로 앞 screenshot 이 빈 그림이었던 까닭 — 기기 안 브라우저가 한 색 그림 대신 보낸 blank. 모르면 null */
  readonly lastShotWhy?: "blank" | null;
  /** (있으면) 손님 휴대폰 안 브라우저가 대화 안 로그인 카드의 값을 휴대폰 안에서 넣을 수 있다 — 엔진이 기기 일에도 로그인 카드를 연다(lib/agent/device/card-login.ts). 값은 엔진을 지나지 않는다 */
  readonly cardLogin?: boolean;
}

/** 두뇌에게 건네는 지난 걸음 — 손님이 넘겨받은 동안의 일은 '넘겨받았다'는 사실만 있다 */
export type HistoryItem =
  /** fail: 막힌 까닭의 종류(fail-kinds.ts — 없는 주소 · 내부 주소 …). 있으면 두뇌에게 그 종류의 설명이 간다 */
  /** unavailable: 이 브라우저에서 못 쓰는 걸음이라 하지 않았다(휴대폰 안 브라우저의 일부 키 — key-unavailable.ts). 실패가 아니다 — 두뇌가 다른 길로 */
  | { by: "agent"; action: AgentAction; outcome: "ok" | "blocked" | "asked" | "unavailable"; reason?: string; fail?: FailKind }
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
/** post: 준비된 게시물 일일 때만 — 사진 수와 어디까지 했는지(파일 · 글은 없다) */
export type BrainInput = { goal: string; task?: AgentTask; recipe?: AgentRecipe; vault: AgentVault; sealed: SealedRefView[]; observation: Observation; history: HistoryItem[]; post?: { photos: number; attached: boolean; texted: boolean; shared: boolean } };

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
  result: { summary: string; label?: string; value?: string; compare?: unknown; /** 숫자 대조(number-guard.ts)로 뺀 줄 수 — 화면 글은 남기지 않고 이 수만(작업 서버 기록 · 로그) */ unchecked?: number } | null;
  /** 실패 · 중지 까닭(쉬운 말) */
  ended: string | null;
  /** 사이트가 서버 브라우저를 막아서 끝났을 때만 — 대화가 이것을 보고 다음 길(lib/agent/site-routes.ts)로 넘어간다. 글 · 화면 내용은 없다 */
  /** app_login: 사이트가 막은 것은 아니고, 로그인이 QR 찍기라 같은 휴대폰을 든 손님이 서버 브라우저로는 할 수 없다 — 휴대폰 안 브라우저로 이어 간다(runner.ts phoneLogin) */
  blocked?: { site: string; kind: "blocked" | "install" | "app_login"; signal: string } | null;
  /** 일부 페이지만 막혀 열리는 다른 페이지로 대신 본 사이트 — 결과를 전할 때 제한을 한 줄로 밝힌다(참고 앱 실측: 쿠팡 검색 결과) */
  detours?: Array<{ site: string }>;
  /** 준비된 게시물 일일 때만 — 어디까지 했는지. confirmed: 올라갔다는 글을 화면에서 봤다(이때만 '올렸어요') */
  post?: { attached: boolean; texted: boolean; shared: boolean; confirmed: boolean; maybe?: boolean };
  startedAt: number;
  endedAt: number | null;
};
