import { KeyUnavailableError, keyUnavailableReason } from "./key-unavailable";
import { DeviceGoneError } from "./device-gone";
import type { AgentRecipe, AgentVault } from "../types";
import { fillAllowed, scopeHost } from "../vault-login/scope";
import { SOCIAL_HOP, socialLoginLabel, socialWays, vaultCardFits } from "../vault-login/other-way";
import { LOGIN_LOOK_MS, LOGIN_MAX_FAILS, loginOutcome, pressesLogin, type LoginTrial } from "../vault-login/login-watch";
import { loginWays, wayKind, wayNames, waysHint, type LoginWayKind } from "../vault-login/ways";
import { APPROVAL_APP, approvalShown, CODE_WRONG, codeShown, DEMAND_SAY, demandCell, demandLine, demandOf, foundIdIn, isCodeField, qrLoginShown, resendButton, TIME_PASSED } from "./demands";
import { connectionForSite } from "../connections";
import { prepareFields } from "../fill";
import { findIdentityElement, formatIdentity, IDENTITY_APPROVED_LABEL, IDENTITY_METHODS, IDENTITY_PICK_MESSAGE, identityMethodsOn, identityPickedLine, identityScreenShown, type IdentityStep } from "../identity";
import { activityFor, thinking } from "./activity";
import { normalizeAutonomy, type AutonomyLevel } from "../../prefs/autonomy";
import type { ConnectionPermissionTable } from "../connection-settings";
import { approveOptions, askMessage, checkAction, elementAt, elementKey, HANDOFF_STEP, identityButton, irreversibleButton, kindForReason, pressTarget, pressTier, stepKey, urlAllowed, type GuardAsk } from "./guard";
import { approvalButton, approvalPairs, approvalSite, declineCloses, declinedLine, pressedStep } from "./approval";
import { valuesChanged, valuesStamp, VALUES_CHANGED_MESSAGE, VALUES_CHANGED_STEP } from "./approved-values";
import { PAYMENT_CHECK_FIRST, PAYMENT_ERROR_CHECK, PAYMENT_TWICE_STOP, PaymentGuard, readPaymentScreen, tipBlock, type PaymentDecision, type PaymentSnapshot } from "./payment-guard";
import { checkUrl, onSites, privateAddress, siteName, type UrlGate } from "./net-guard";
import { chosenLabel, RequestBook, type AgentRequest, type RequestAnswer, type RequestSpec } from "./requests";
import { defaultAnswerMessage, requestCardEnabled } from "./request-card";
import { loginSaveAllowed } from "./site-policy";
import { blockedLine, detectSiteBlock, withSubject } from "./site-block";
import { FAIL_KINDS, failLine, hostLookupKind, resolvedKind, type FailKind } from "./fail-kinds";
import { groundNumbers, NumberBook, UNCHECKED_NOTE, valuesGrounded } from "./number-guard";
import { routeFor, routeOrDefault } from "../site-routes";
import { clickStep, scrollStep, selectStep, typeStep } from "./step-names";
import { publishButton, publishDone, publishScreen, type PostProgress } from "./prepared-post";
import { cleanFinishWords, FINISH_FALLBACK } from "./finish-words";
import type { AgentAction, AgentTask, Brain, BrowserDriver, HistoryItem, HumanInput, HumanReason, Observation, RunActivity, RunState, ScreenElement, ScreenRead, SealedAccess, SealedRefView } from "./types";

/*
 * 한 걸음씩 도는 상태 기계: 주소 확인 → 화면 읽기 → 두뇌에게 묻기 → 안전 검사(guard) → 드라이버로 실행 → 기록.
 *   running → needs_human(승인 요청 카드가 대기 중) → answer() → running → … → done | failed | stopped
 *
 * 과제(task): 일은 미리 적어 둔 작업 설명서가 없어도 된다 — 목표 문장과 처음 열 주소만 있으면 돈다. 작업 설명서(recipe)는 있으면 참고하는 메모다
 *   (칸 표 · 손님 몫 · 본인확인 단계). 안전은 설명서의 허용 사이트 목록이 아니라 일반 규칙이 지킨다(guard.ts · net-guard.ts · scripts/agent-general.test.ts).
 *   주소        가기 전(이동) · 닿은 뒤(누르다가 넘어감 · 리다이렉트) 모두 본다. 내부 주소에 닿았으면 화면을 읽지 않고 떠난다. 이름이 내부 주소로 풀리는지도 묻는다(resolveHost)
 *   승인 요청   손님에게 넘기는 일은 모두 한 틀(requests.ts)이다 — login · otp · browser · approve · choice. 새 요청이 오면 옛 카드는 무효, 답은 대기 중인 카드에만 먹는다
 *   되돌리기 어려운 버튼   approve 카드로 묻는다. 승인하면: 표(guard.ts pressTier)의 hand(결제 · 송금 · 탈퇴 · 서명 · 발행 · 정부 사이트)는 화면을 넘기고(browser), press(최종 제출 · 신청 · 담기 · 보내기 …)는 승인한 값 그대로일 때 엔진이 그 버튼 하나만 누른다. 거절하면 다시 묻지 않는다
 *   단계        손님이 고른 '어디까지 알아서 할까요'(autonomy — 없거나 이상하면 기본 ask_irreversible)를 안전 검사에 넘긴다. 단계 때문에 묻는 걸음은 승인하면
 *               엔진이 그 걸음 하나만 한다(같은 화면 · 같은 걸음일 때만, 다른 규칙은 다시 본다). 거절하면 그 걸음을 다시 묻지 않는다
 *   상태 한 줄   지금 하는 일(activity)이 걸음마다 바뀐다 — 손님 화면은 서버 화면 대신 이 한 줄을 보여 준다
 * 손님이 앱을 꺼도 이 기계는 서버에서 계속 돈다 — 화면(카드)은 상태를 구독할 뿐이다.
 * 넘겨받기 중의 입력(humanInput)은 드라이버로 바로 가고 어디에도 남지 않는다. 기록에는 '직접 처리했어요' 한 줄만.
 *
 * 저장된 로그인 상태(앱 · 서비스 연결 — lib/agent/connections.ts):
 *   시작할 때   이 일의 사이트에 속한 로그인 상태가 금고에 있으면 두뇌에게 묻지 않고 먼저 되돌린다(값은 금고 → 드라이버로만 흐른다)
 *   되돌렸는데도 로그인 화면이라 손님이 다시 로그인했으면, 이어 갈 때 새 로그인 상태로 갈아 넣는다(이미 맡기기로 한 사이트라 다시 묻지 않는다)
 *   연결하기 작업(connect)은 끝날 때(done) 로그인 상태를 금고에 넣는다 — 연결이 곧 동의라 '다음부터 자동으로 로그인'을 따로 묻지 않는다
 *   금고 저장소가 잠깐 안 돼도 작업은 이어진다('저장하지 못했어요' 한 줄)
 *
 * 본인확인 단계(작업 설명서의 identity — lib/agent/identity.ts):
 *   금고에 본인확인 정보가 있고 본인확인 화면이 보이면, 두뇌에게 묻지 않고 엔진이 금고 → 브라우저로 값을 넣고 [인증 요청]까지 누른다.
 *   그다음은 손님 차례(승인 요청 카드 login · 앱 승인) — 화면에서 할 일은 없고, 휴대폰 앱에서 승인한 뒤 [인증했어요]를 누른다. 이어 갈 때 [인증 완료]가 있으면 누른다.
 *   그 화면에 있는 동안 두뇌는 화면 그림과 그 칸의 값을 받지 않는다. 기록 · 상태에는 '넣었어요 · 요청을 보냈어요'만 남는다.
 *   엔진이 누르는 버튼은 인증 요청 · 인증 완료 모양뿐(guard.ts identityButton) — 제출 · 결제는 이 길로도 누르지 않는다.
 *   화면을 못 찾거나 넣다가 막히면(금고 오류 · 칸이 없음 · 사이트가 막음) 손님에게 화면을 넘긴다. 한 실행에 한 번만 시도한다.
 */
export const IDENTITY_APPROVED_STEP = IDENTITY_APPROVED_LABEL;
export const IDENTITY_FALLBACK = "본인 정보를 대신 넣지 못했어요. 화면에서 직접 인증해 주세요";
/** [인증했어요]를 눌렀는데 아직 승인 전이면 다시 기다리는 횟수 — 넘으면 화면을 넘긴다 */
export const IDENTITY_MAX_RETRY = 2;
/**
 * 기기 길 로그인 카드(휴대폰 안 브라우저 — 값은 휴대폰 안에서만 넣는다 · lib/agent/device/card-login.ts)를 같은 사이트에 여는 최대 횟수.
 * 넘으면(같은 사이트 카드가 네 번째로 필요하면) 카드 대신 화면 넘겨받기 — 손님이 화면에서 직접 마친다. 규칙 시험: scripts/device-login-card.test.ts
 */
export const DEVICE_CARD_MAX = 3;
/** 손님이 기기 안 브라우저를 직접 만져 에이전트가 멈췄을 때 — 카드 · 화면 한 줄 */
export const HUMAN_TOOK_MESSAGE = "직접 하시는 동안 멈췄어요. 다 하시면 [다 했어요]를 눌러 주세요";

export type RunLimits = {
  /** 걸음 수 상한 */
  maxSteps: number;
  /** 에이전트가 움직인 시간 상한(손님을 기다린 시간은 세지 않는다) */
  maxActiveMs: number;
  /** 같은 화면에서 같은 행동을 이만큼 되풀이하면 멈춘다 */
  maxRepeat: number;
  /** 안전 검사에 이만큼 막히면 멈춘다 */
  maxBlocked: number;
};
export const DEFAULT_LIMITS: RunLimits = { maxSteps: 60, maxActiveMs: 5 * 60_000, maxRepeat: 3, maxBlocked: 3 };

/** 사진 붙이기 · 글 넣기가 그 자리에서 되지 않았다 — 실패가 아니라 두뇌가 다른 자리를 고르게 알린다 */
class PostMiss extends Error {}

export type RunOptions = {
  id: string;
  /** 과제 — 없으면 작업 설명서(recipe)에서 만든다(목표 = 그 일의 이름) */
  task?: AgentTask;
  goal?: string;
  /** 참고 메모(작업 설명서) — 없어도 된다 */
  recipe?: AgentRecipe;
  vault: AgentVault;
  brain: Brain;
  driver: BrowserDriver;
  /** 과제의 사이트(손님 정보를 넣어도 되는 곳)에 더할 것 — '127.0.0.1:포트' 모양은 내 컴퓨터의 시험 사이트로도 열린다 */
  allow?: readonly string[];
  /** 주소 규칙에 더할 것(우리 주소 · 시험 사이트) */
  gate?: UrlGate;
  /** 한 사이트에 묶인 일(연결하기) — 과제의 사이트 밖으로 나가면 멈춘다 */
  pin?: boolean;
  /** 이름이 어느 주소로 풀리는지 — 있으면 가기 전에 묻고, 내부 주소로 풀리는 이름은 막는다(작업 서버는 DNS 로 답한다) */
  resolveHost?: (host: string) => Promise<string[]>;
  /** 손님이 고른 단계(lib/prefs/autonomy.ts) — 없거나 이상하면 기본(ask_irreversible = 이 기능 전과 같은 동작) */
  autonomy?: AutonomyLevel | string | null;
  /** 결제 지킴이(payment-guard.ts) — 작업 서버 스위치 AGENT_PAYMENT_GUARD=1 일 때만 true(기본 꺼짐 = 이 기능 전과 같은 동작) */
  payment?: boolean;
  /** 연결별 권한 표(lib/agent/connection-settings.ts) — 없으면 예전 그대로 단계 표만. 있으면 연결 사이트의 걸음은 이 표가 정한다(guard.ts 6) */
  connectionModes?: ConnectionPermissionTable | null;
  /** 어디서 열렸는가 — device: 손님 휴대폰 안 브라우저(lib/agent/device). 엔진은 이것으로 아무것도 바꾸지 않고 상태에만 싣는다(손님 화면이 넘겨받기 대신 기기 화면을 연다) */
  where?: "device";
  /**
   * 서버 브라우저 일인데 손님 휴대폰 안 브라우저가 이어받을 수 있다(앱 손님 + 기기 문 + 지금 보는 일 — lib/agent/where.ts phoneCanTakeOver, 작업 서버가 넘긴다).
   * 기기 일(where:"device")에는 작업 서버가 싣지 않는다. 이때 QR 찍기 로그인 화면을 만나면 넘기지 않고 끝내며 blocked{kind:"app_login"} 을 남긴다 → 대화가 휴대폰 안에서 이어 간다. 없으면 예전 그대로(웹 손님은 PC 로 찍을 수 있다)
   */
  phoneNext?: boolean;
  /** 봉인된 금고 창구(손님 한 명) — 없으면 금고 없이 돈다 */
  sealed?: SealedAccess;
  /** 금고형 로그인 카드로 묻는가(작업 서버가 금고형 로그인을 받을 수 있을 때 — 스위치 AGENT_VAULT_LOGIN_ENABLED). 로그인 화면에서 저장한 로그인이 없으면 화면 넘겨받기 대신 카드 */
  vaultLogin?: boolean;
  /** 금고형 로그인 카드로 막 받은 값(작업 서버 메모리) — 사이트가 로그인을 받아 준 뒤에만 금고에 저장한다(lib/agent/vault-login/trial.ts). 없으면 예전처럼 카드 값이 곧바로 금고에 */
  trial?: LoginTrial;
  /** 연결하기 작업 — 끝날 때 로그인 상태를 금고의 이 자리(site)에 넣는다. cookieSite 는 쿠키가 속한 주소(없으면 site) */
  connect?: { site: string; label: string; cookieSite?: string };
  /** 시작할 때 되돌릴 로그인 상태 고르기 — 없으면 '작업 설명서의 사이트에 속한 금고 줄'. cookieSite 는 그 줄의 쿠키가 속한 주소(없으면 자리 이름 그대로) */
  sessions?: { matches(ref: SealedRefView): boolean; cookieSite?(site: string): string };
  limits?: Partial<RunLimits>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /**
   * 준비된 게시물(prepared-post.ts) — 손님이 우리 화면에서 본 사진 파일(작업 서버의 그 일 임시 폴더)과 글. 엔진만 쥔다: 두뇌 · 기록 · 상태에는 넣지 않는다.
   * 있으면 사진 붙이기 · 글 넣기 걸음이 열리고, 다 들어간 뒤의 올리기 단추 하나를 묻지 않고 누른다
   */
  post?: { files: readonly string[]; caption: string };
  /** 걸음 사이 쉬는 시간 — 손님이 화면을 따라 볼 수 있게(시험은 0) */
  stepDelayMs?: number;
  /** [인증 완료]를 누른 뒤 사이트가 넘어갈 틈(시험은 0) */
  identityWaitMs?: number;
  /** 상태가 바뀔 때마다 */
  onChange?: (state: RunState) => void;
  /** 끝난 뒤 정리(프로필 폴더 · 파일 작업 공간 지우기) */
  onEnd?: (state: RunState) => void | Promise<void>;
};

const LOCAL_TEST = /^(127\.0\.0\.1|localhost):\d{2,5}$/;
/** 일부 페이지가 막혔을 때 열리는 다른 페이지로 돌아가는 횟수(한 실행) */
const MAX_DETOURS = 1;
/** 카드 제목 — 목표 문장을 한 줄로 줄인다 */
export function taskTitle(goal: string): string {
  const one = goal.replace(/\s+/g, " ").trim();
  return one.length > 22 ? `${one.slice(0, 22)}…` : one || "맡긴 일";
}
/** 승인받은 버튼 — 엔진이 그 버튼 하나만 누를 수 있게 어디의 무엇인지 적어 둔다(손님 화면으로 가지 않는다) */
type PendingPress = { requestId: string; url: string; x: number; y: number; key: string | null; reason: HumanReason; tier: "hand" | "press"; label: string; /** 단계 때문에 물은 걸음 — 승인하면 이 걸음 하나만 한다 */ step?: { key: string; action: AgentAction }; /** 결제 승인 카드에 보인 내용 — 승인하면 이것이 동의 금액 */ payment?: PaymentSnapshot; /** 카드를 열 때 화면 입력값의 도장(approved-values.ts) — 누르기 직전과 다르면 다시 묻는다 */ values?: string };

export class AgentRun {
  private readonly opts: RunOptions;
  private readonly task: AgentTask;
  private readonly hint: AgentRecipe | null;
  private readonly title: string;
  /** 과제의 사이트 — 손님 정보(사업 정보 · 금고 값)를 넣어도 되는 곳 */
  private readonly sites: string[];
  private readonly gate: UrlGate;
  private readonly book: RequestBook;
  private press: PendingPress | null = null;
  /** 승인받고 엔진이 누르려는 단추 — 누르기 전에 손님이 멈추면(승인한 카드 아래 [멈추기]) 누르지 않고 '…않고 …닫았어요' 한 줄로 끝낸다. verb 는 그 카드의 단추 글 */
  private pressing: { press: PendingPress; verb?: string } | null = null;
  /** 손님이 누르지 말라고 한 버튼 */
  private readonly declined = new Set<string>();
  /** 이름 풀이 결과(이 실행 동안) — null 이면 열어도 된다, 아니면 열지 않는 까닭의 종류 */
  private readonly hosts = new Map<string, FailKind | null>();
  private readonly limits: RunLimits;
  private readonly autonomy: AutonomyLevel;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly data: RunState;
  private history: HistoryItem[] = [];
  private pumping = false;
  private opened = false;
  private closed = false;
  private activeMs = 0;
  private segmentStart = 0;
  private actions = 0;
  /** 준비된 게시물이 어디까지 갔는가 — 없으면 그런 일이 아니다. 글이 빈 게시물은 글 넣기가 이미 끝난 것으로 친다 */
  private post: PostProgress | null = null;
  private blocked = 0;
  private lastSignature = "";
  private repeats = 0;
  /** 이 일에서 엔진이 읽은 화면 글의 숫자 열쇠 — 글은 남기지 않고 메모리에만(맺음 글 대조 · number-guard.ts) */
  private readonly numbers = new NumberBook();
  private humanTouched = false;
  /** 금고의 로그인을 넣은 화면 주소 — 그 화면에서만 에이전트가 로그인 버튼을 누른다 */
  private pouredLoginUrl: string | null = null;
  /** 금고 로그인(카드 값 · 저장해 둔 값)을 넣어 사이트가 받아 줬다 — 연결하기도 그 뒤의 인증번호 · 앱 승인 화면은 표대로 카드로 낸다(demandStep) */
  private cardLoggedIn = false;
  /** 금고 값을 '가려지지 않는 칸'에 넣은 화면 — 이 화면에 있는 동안 두뇌에게 화면 그림을 주지 않고 그 칸의 값을 지운다 */
  private tainted: { url: string; keys: Set<string> } | null = null;
  private sealedRefs: SealedRefView[] = [];
  /** 금고의 로그인을 넣고 누른 뒤 사이트가 받아 줬는지 지켜보는 중(vault-login/login-watch.ts) — site: 금고 자리 · trial: 카드로 막 받은 시험 값인가 */
  private login: { site: string; host: string; trial: boolean; pressed: boolean; looks: number } | null = null;
  /** 사이트(묶음 호스트)마다 로그인이 틀린 횟수 — 세 번째면 카드 대신 화면 넘겨받기 */
  private readonly loginFails = new Map<string, number>();
  /** 이 일에서 로그인이 된 적이 있는가(되돌린 로그인 상태 · 엔진이 확인한 로그인 · 손님이 화면에서 한 로그인) — 다시 로그인 화면이면 '로그인이 풀렸어요' · 마지막 로그인 카드가 화면 넘겨받기였는가 */
  private loggedIn = false;
  private lastLoginScreen = false;
  /**
   * 기기 길 로그인 카드 — 사이트(묶음 호스트)마다 연 횟수 · 지금 떠 있는 기기 카드의 요청 번호 · 손님이 그 카드로 휴대폰 안 화면에 값을 넣고 돌려준 주소.
   * 그 주소에 있는 동안 두뇌에게 입력칸 값 · 화면 그림을 주지 않는다(값은 휴대폰 안에만 — 엔진은 넣은 값을 모르지만 화면에 남은 값을 읽어 넘기지도 않는다)
   */
  private readonly deviceCards = new Map<string, number>();
  private deviceCardId: string | null = null;
  private cardTyped: string | null = null;
  /*
   * 손님에게 넘기는 장면 표(lib/rules/human-demands.json · demands.ts)의 진행 — 두뇌에게 묻기 전에 엔진이 화면을 읽고 카드로 넘긴다(AI 0번)
   *   code      인증번호 카드를 낸 화면 · 손님이 마쳤다고 했나     approval  앱 승인 기다림 · 승인했다고 했나 · 다시 물은 횟수
   *   resend    시간이 지나 '다시 받기 / 그만두기'를 물은 카드      way       손님이 고른 로그인 화면의 다른 길(찾기 페이지에서 돌아올 로그인 화면)
   */
  private code: { url: string; answered: boolean } | null = null;
  private approval: { answered: boolean; retries: number } | null = null;
  private resend: { requestId: string; what: "code" | "approval"; label: string } | null = null;
  private way: { kind: LoginWayKind; from: string } | null = null;
  /**
   * 손님이 카드에서 고른 소셜 단추를 엔진이 누른 직후의 넘어감 — 그 서비스의 로그인 화면(다른 호스트)으로 가는 동안만 열린다(landed).
   *   home: 누르기 전의 이 일의 사이트들 · left: 밖으로 나갔다 · looks: 나가기 전 원래 사이트에서 본 화면 수 · added: 더한 호스트 수
   * 넘어가서 닿은 호스트는 이 일의 사이트에 더한다(연결하기의 사이트 묶음 · 금고 카드 값 넣기가 그 화면에서 되도록). 상한은 SOCIAL_HOP(other-way.ts) 한 곳.
   * 닫히는 때: 원래 사이트로 돌아옴 · looks 번 안에 안 나감 · 호스트 상한을 넘음 · 두뇌의 걸음이 실행됨(기다리기 빼고) · 손님이 카드에 답함 · 일이 끝남.
   * 닫혀도 이미 더한 호스트는 남는다(그 안의 금고 카드 로그인 · 원래 사이트로 돌아오기는 그대로) — 새 호스트만 더하지 않는다
   */
  private hop: { home: string[]; left: boolean; looks: number; added: number } | null = null;
  /** 손님이 소셜 단추를 고르기 전 이 일의 사이트 — 그 밖(넘어간 서비스)에서 내는 금고 카드는 안내 한 줄도 그 서비스 이름으로 쓴다(pause) */
  private before: string[] | null = null;
  /** 시작할 때 되돌린 로그인 상태의 자리 — 손님이 다시 로그인하면 이 자리에 새로 넣는다 */
  private restored: { site: string; label: string; cookieSite: string } | null = null;
  /** 본인확인 단계 — tried: 이번 실행에서 이미 시도했다(한 번만) · opened: 이미 누른 '여는 길' · poured: 값을 넣은 화면이 아직 떠 있다(두뇌에게 그림 · 값을 주지 않는다) · retries: 승인을 다시 기다린 횟수 */
  /*
   * 본인확인 — method: 고른 수단(표 lib/rules/identity-methods.json 의 id) · pick: 대기 중인 수단 고르기 카드 · sent: 인증 요청을 보냈는가.
   * 화면에 수단이 둘 이상 보이면 손님에게 고르기 카드로 묻고, 그 카드를 닫거나(보내지 마) 일을 멈추면 인증 요청을 보내지 않고 끝낸다(identity_not_sent).
   */
  private identity = { tried: false, opened: new Set<string>(), poured: false, retries: 0, method: null as string | null, pick: null as { requestId: string; ids: Record<string, string> } | null, reached: false, sent: false };
  /** 바로 앞 걸음이 주소 열기였으면 그 첫 문서의 HTTP 번호(site-block.ts) · 사람 확인 화면을 손님에게 넘긴 횟수(잇달아 두 번째면 막힘) */
  private navStatus: number | null = null;
  private gateChecks = 0;
  /** 막히지 않고 열린 사이트(주소의 호스트)와 그 사이트에서 마지막으로 열린 주소 · 일부 페이지가 막혀 다른 페이지로 돌아간 횟수 */
  private readonly openedSites = new Map<string, string>();
  private detoursUsed = 0;
  /** 결제 지킴이 — 스위치가 꺼져 있으면 null */
  private readonly payment: PaymentGuard | null;

  constructor(opts: RunOptions) {
    this.opts = opts;
    this.limits = { ...DEFAULT_LIMITS, ...opts.limits };
    this.autonomy = normalizeAutonomy(opts.autonomy);
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.hint = opts.recipe ?? null;
    if (opts.post) this.post = { attached: false, texted: opts.post.caption.length === 0, shared: false, confirmed: false };
    const goal = (opts.task?.goal ?? opts.goal ?? this.hint?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    this.task = { ...opts.task, goal, ...(opts.task?.start ?? this.hint?.site?.url ? { start: opts.task?.start ?? this.hint!.site!.url } : {}) };
    this.title = opts.task?.title ?? this.hint?.title ?? taskTitle(goal);
    const local = (opts.allow ?? []).filter((item) => LOCAL_TEST.test(item.trim().toLowerCase()));
    this.gate = { ...opts.gate, local: [...(opts.gate?.local ?? []), ...local] };
    this.sites = [...new Set([...(opts.allow ?? []), ...(opts.task?.sites ?? []), this.task.start ? siteName(this.task.start) : "", this.hint?.site ? siteName(this.hint.site.url) : ""].map((item) => item.trim().toLowerCase()).filter(Boolean))];
    this.book = new RequestBook(this.now);
    this.payment = opts.payment ? new PaymentGuard(goal) : null;
    // 손님이 부탁에 적은 숫자(날짜 · 개수 · 금액)는 손님 말이라 확인된 수로 본다
    this.numbers.add(goal);
    this.data = { id: opts.id, recipeId: this.hint?.id ?? "", title: this.title, goal, ...(opts.where ? { where: opts.where } : {}), status: "running", activity: null, request: null, requests: [], steps: [], handoff: null, result: null, ended: null, startedAt: this.now(), endedAt: null };
  }

  /** 요청 장부 → 상태. handoff 는 대기 중인 카드에서 만든다(요청 장부를 모르는 예전 화면이 읽는다) */
  private sync() {
    if (this.post) this.data.post = { ...this.post };
    const pending = this.book.pending;
    this.data.request = pending ? { ...pending } : null;
    this.data.requests = this.book.list();
    this.data.handoff = pending && this.data.status === "needs_human"
      ? { reason: pending.reason, message: pending.message, since: pending.since, offerSave: pending.offerSave === true, ...(pending.retry ? { retry: true } : {}), ...(pending.kind === "login" && pending.app ? { approve: { app: pending.app } } : {}) }
      : null;
  }

  /** 지금 상태의 사본 — 그대로 직렬화해 손님 화면에 보낸다 */
  get state(): RunState {
    this.sync();
    return JSON.parse(JSON.stringify(this.data)) as RunState;
  }

  /** 시작 — 사람이 필요한 순간이나 끝까지 돈 뒤 돌아온다 */
  async start(): Promise<RunState> {
    if (!this.opened) {
      this.opened = true;
      this.segmentStart = this.now();
      try { await this.opts.driver.open(); } catch { await this.finish("failed", failLine("browser_open")); return this.state; }
      this.record("system", `${this.title} 작업을 시작했어요`);
      await this.restoreSaved();
    }
    await this.pump();
    return this.state;
  }

  /**
   * 손님이 승인 요청 카드에 답했다(단추든 채팅 말이든 같은 길) — 대기 중인 그 카드이고 종류에 맞는 답일 때만 먹는다(true). 아니면 아무것도 바뀌지 않는다(false).
   * saveLogin: '다음부터 자동으로 로그인'에 동의했을 때만 true.
   */
  async answer(requestId: string, answer: RequestAnswer, choice: { saveLogin?: boolean } = {}): Promise<boolean> {
    if (this.data.status !== "needs_human") return false;
    const pending = this.book.pending;
    if (!pending || pending.id !== requestId) return false;
    const request = this.book.answer(requestId, answer);
    if (!request) return false;
    // 손님이 카드에 답했다 — 앞서 연 넘어감은 닫는다(소셜 단추를 고른 답이면 takeWay 가 새로 연다)
    this.hop = null;
    const press = this.press?.requestId === request.id ? this.press : null;
    this.press = null;
    // 답을 받은 순간부터 다시 에이전트 차례다 — 이어 가기 전의 확인(주소 · 저장)이 도는 동안 '카드 없는 대기'로 보이지 않게
    this.data.status = "running"; this.segmentStart = this.now();
    // 로그인 카드에서 화면의 다른 길(아이디 찾기 · 일회용 번호 …)을 골랐다 — 엔진이 그 링크를 누르고 이어서(ways.ts)
    if (request.kind === "login" && answer.action === "choose") { await this.takeWay(request, answer); return true; }
    // 닫음 · 하지 않기 — 표의 '거절 · 닫음 · 답 없음' 칸 한 줄로 멈춘다
    if (answer.action === "dismiss" && request.kind !== "approve" && request.kind !== "choice") { this.code = null; this.approval = null; this.way = null; await this.finish("stopped", failLine(this.declinedLine(request))); return true; }
    if (request.kind === "approve") {
      const label = press?.label || "그 버튼";
      if (answer.action !== "approve" || !press) {
        // 거절 — 누르지 않고, 같은 버튼을 다시 묻지도 않는다
        if (press?.key) this.declined.add(press.key);
        if (press?.step) this.declined.add(press.step.key);
        this.record("human", `'${label}'은(는) 누르지 않기로 했어요`);
        this.history.push({ by: "customer", said: "declined", label });
        // 되돌리기 어려운 단추의 카드 — [취소] = 그 단추를 누르지 않고 브라우저를 닫고 끝(참고 앱 실측 2026-12-06 상황 2-다). 무엇을 안 했고 무엇을 닫았는지 한 줄.
        // 단계 카드(열기 · 누르기 · 채우기)는 그 걸음만 하지 않고 이어 간다
        if (!press?.step && declineCloses(request.verb)) { await this.finish("stopped", declinedLine(request.verb, press?.url ? routeFor(press.url)?.name : undefined)); return true; }
        await this.carryOn();
      } else if (press.step) await this.stepApproved(press, press.step);
      else if (press.payment && this.payment) {
        // 결제 승인 — 카드에 보인 상품 · 합계 · 예약 조건을 동의한 내용으로 기록하고, 결제 버튼은 손님이 누른다
        this.payment.agree(press.payment); this.payment.handed(press.payment, await this.paymentPage());
        this.history.push({ by: "customer", said: "handed", label });
        this.open({ kind: "browser", reason: "payment", message: `화면에서 '${label}' 버튼을 직접 눌러 주세요` });
      }
      else if (press.tier === "hand") {
        // 승인했지만 이 단계에서는 에이전트가 누르지 않는다 — 화면을 넘긴다
        this.history.push({ by: "customer", said: "handed", label });
        this.open({ kind: "browser", reason: press.reason, message: `화면에서 '${label}' 버튼을 직접 눌러 주세요` });
      } else await this.pressApproved(press, request.verb);
      return true;
    }
    if (request.kind === "choice" && this.resend?.requestId === request.id) { await this.resendChosen(request, answer); return true; }
    if (request.kind === "choice" && this.identity.pick?.requestId === request.id) { await this.identityChosen(request, answer); return true; }
    if (request.kind === "choice") {
      const option = answer.action === "choose" ? chosenLabel(request, answer) || "(고르지 않음)" : "(고르지 않음)";
      this.record("human", answer.action === "choose" ? `'${option}'을(를) 골랐어요` : "고르지 않았어요");
      this.history.push({ by: "customer", said: "chose", option });
      await this.carryOn();
      return true;
    }
    if (request.kind === "login" && request.app && this.approval) {
      // 앱 승인 기다림(2단계) — 손님이 승인했다고 했다. 엔진이 화면을 다시 본다(지나갔으면 이어서 · 아직이면 같은 카드 · 시간 지남이면 다시 보낼지)
      this.record("human", DEMAND_SAY.approvedByHuman);
      this.approval.answered = true;
      await this.carryOn();
      return true;
    }
    if (request.kind === "login" && request.app) { await this.resumeApproved(); return true; }
    await this.handedBack(request, choice);
    return true;
  }

  /** 예전 화면의 [다 했어요] — 대기 중인 카드를 '직접 마쳤어요'로 닫는다. 승인 · 선택 카드였으면 손님이 화면에서 직접 한 것으로 본다(에이전트는 누르지 않는다) */
  async resume(choice: { saveLogin?: boolean } = {}): Promise<RunState> {
    const pending = this.data.status === "needs_human" ? this.book.pending : null;
    if (!pending) return this.state;
    if (pending.kind === "approve" || pending.kind === "choice") {
      this.book.answer(pending.id, { action: "dismiss" });
      this.press = null;
      // 수단 고르기 카드였으면 손님이 화면에서 직접 본인확인을 한 것으로 본다 — 엔진은 다시 넣지 않는다
      if (this.identity.pick?.requestId === pending.id) { this.identity.pick = null; this.identity.tried = true; }
      this.data.status = "running"; this.segmentStart = this.now();
      await this.handedBack(pending, choice);
    } else await this.answer(pending.id, { action: "done" }, choice);
    return this.state;
  }

  /** 다시 돌기 시작한다 */
  private async carryOn() {
    this.data.status = "running";
    this.humanTouched = false;
    this.lastSignature = ""; this.repeats = 0;
    this.segmentStart = this.now();
    this.changed();
    await this.pump();
  }

  /** 손님이 화면에서 직접 마치고 돌려줬다(login · otp · browser) */
  private async handedBack(request: AgentRequest, choice: { saveLogin?: boolean }) {
    const { reason } = request, offerSave = request.offerSave === true;
    // 손님이 화면을 넘겨받아 직접 했다 — 카드로 받은 시험 값이 그대로 들어갔는지 확인할 수 없으니 버린다(확인되지 않은 값은 저장하지 않는다). 금고 카드에 답한 것은 그대로
    if (!request.vault) { this.login = null; await this.opts.trial?.dropAll(); }
    // 화면에서 손님이 로그인했다 — 그 뒤 로그인 화면이 다시 오면 '로그인이 풀렸어요'. 금고 카드에 답한 것은 엔진이 로그인을 확인한 뒤에(loginLook)
    if (request.kind === "login" && !request.app) { this.lastLoginScreen = !request.vault; if (!request.vault) this.loggedIn = true; }
    // 인증번호 카드 — 손님이 마쳤다고 했다. 아직 인증번호 화면이면 표의 '값이 틀림' 칸(demandStep)
    if (request.kind === "otp" && this.code) this.code.answered = true;
    let url = "";
    try { url = await this.opts.driver.url(); } catch { /* 아래에서 실패 처리 */ }
    if (!(await this.addressOk(url)).ok) { await this.finish("failed", failLine("off_site")); return; }
    // 기기 길 로그인 카드에 답했다 — 손님이 휴대폰 안 화면에 값을 넣었다. 그 주소에 있는 동안 입력칸 값 · 화면 그림은 두뇌에게 가지 않는다(observe)
    if (this.deviceCardId === request.id) { this.deviceCardId = null; this.cardTyped = url; }
    this.record("human", HANDOFF_STEP);
    this.history.push({ by: "human", reason });
    if (reason === "payment" && this.payment?.state === "handed" && await this.paymentChecked()) return;
    // 사이트별 표(site-policy.ts)가 받지 않는 사이트면 저장하라는 답이 와도 무시한다
    if (choice.saveLogin && offerSave && loginSaveAllowed(url) && this.opts.sealed) {
      // 동의한 경우에만 — 로그인 상태(쿠키 묶음)를 드라이버에서 금고로 바로 옮긴다. 엔진은 내용을 보관하지 않는다
      // 연결 목록에 있는 서비스면 그 자리 이름으로 넣는다 — '앱 · 서비스 연결' 화면에 연결됨으로 보인다
      const site = connectionForSite(url)?.site ?? siteOf(url);
      try {
        const own = Boolean(this.hint?.site) && urlAllowed(url, [siteOf(this.hint!.site!.url).replace(/^www\./, "")]);
        await this.opts.sealed.saveSession(site, `${own ? this.hint!.site!.name : site} 로그인`, await this.opts.driver.exportSession(site));
        this.record("system", "다음부터 자동으로 로그인하도록 저장했어요");
      } catch { this.record("system", "로그인을 저장하지 못했어요. 다음에도 직접 로그인해 주세요"); }
    }
    else if (reason === "login" && this.restored && this.opts.sealed && loginSaveAllowed(url)) {
      // 되돌린 로그인 상태가 더는 통하지 않아 손님이 다시 로그인했다 — 같은 자리에 새 상태로 갈아 넣는다
      const { site, label, cookieSite } = this.restored;
      try { await this.opts.sealed.saveSession(site, label, await this.opts.driver.exportSession(cookieSite)); this.record("system", "로그인 상태를 새로 저장했어요"); }
      catch { this.record("system", "로그인을 저장하지 못했어요. 다음에도 직접 로그인해 주세요"); }
    }
    await this.carryOn();
  }

  /** 손님이 승인한 그 버튼 하나를 엔진이 누른다 — 같은 화면 · 같은 자리 · 같은 버튼일 때만. 아니면 누르지 않고 두뇌가 화면을 다시 본다 */
  private async pressApproved(press: PendingPress, verb?: string) {
    const { driver } = this.opts;
    this.data.status = "running";
    this.segmentStart = this.now();
    let pressed = false;
    this.pressing = { press, ...(verb ? { verb } : {}) };
    try {
      const url = await driver.url();
      // 두뇌가 본 화면과 같은 방식으로 읽는다(observe — 금고 값 · 본인확인 칸은 비운 것) — 카드를 열 때 찍은 값 도장과 견주려고
      const observation = url === press.url ? await this.observe(url) : null;
      const el = observation ? elementAt(observation.elements, press.x, press.y) : null;
      if (observation && el && elementKey(el) === press.key && irreversibleButton(el) === press.reason && pressTier(el, press.reason, url) === "press") {
        // 승인한 뒤 화면의 값이 바뀌었다 — 누르지 않고 바뀐 값으로 승인 카드를 다시 연다(approved-values.ts · 사장님 결정 D4)
        if (valuesChanged(press.values, observation.elements)) { this.pressing = null; await this.reaskChanged(press, observation); return; }
        // 누르기 직전 — 그사이 손님이 멈췄으면(승인한 카드 아래 [멈추기]) 누르지 않는다
        if (!this.running()) return;
        // 여기서부터는 누른다 — 이 뒤에 온 멈춤은 '누르지 않았다'고 적지 않는다
        this.pressing = null;
        await driver.click(press.x, press.y);
        this.actions++;
        pressed = true;
      }
    } catch { /* 누르지 못했다 — 아래에서 두뇌에게 알린다 */ }
    finally { this.pressing = null; }
    // 누르는 그 순간 손님이 화면을 넘겨받았다(기기 안 브라우저를 만짐) — 누르지 않은 것을 '눌렀어요'라고 적지 않는다. 이어 가기는 손님의 [다 했어요] 뒤에
    if (!this.running()) return;
    if (pressed) { this.record("agent", pressedStep(press.label)); this.history.push({ by: "engine", did: "pressed", label: press.label }); }
    else { this.record("system", "화면이 바뀌어서 누르지 않았어요"); this.history.push({ by: "agent", action: { kind: "click", x: press.x, y: press.y }, outcome: "blocked", reason: "the screen changed after the customer approved, so nothing was pressed - look at the screen again" }); }
    await this.carryOn();
  }

  /** 승인한 뒤 값이 바뀐 단추 — 누르지 않고, 지금 화면의 값으로 같은 단추의 승인 카드를 다시 연다(다시 승인하면 그 값이 새 기준) */
  private async reaskChanged(press: PendingPress, observation: Observation) {
    if (!this.running()) return;
    this.record("system", VALUES_CHANGED_STEP);
    const action: AgentAction = { kind: "click", x: press.x, y: press.y };
    this.history.push({ by: "agent", action, outcome: "asked", reason: "the values on the screen changed after the customer approved, so nothing was pressed - asking again with the new values" });
    const verdict = checkAction(action, this.guardContext(observation));
    if (verdict.verdict === "ask" && verdict.ask.kind === "approve") await this.pause({ ...verdict.ask, message: VALUES_CHANGED_MESSAGE }, observation, action);
    else await this.pause({ kind: "approve", reason: press.reason, label: press.label, tier: press.tier, message: VALUES_CHANGED_MESSAGE }, observation, action);
  }

  /** 단계 때문에 물은 걸음을 손님이 승인했다 — 같은 화면에서 같은 걸음일 때만, 다른 안전 규칙을 다시 지나서 그 걸음 하나만 한다 */
  private async stepApproved(press: PendingPress, step: { key: string; action: AgentAction }) {
    this.data.status = "running";
    this.segmentStart = this.now();
    let done = false;
    try {
      const url = await this.opts.driver.url();
      if (url === press.url && (await this.addressOk(url)).ok) {
        const observation = await this.observe(url);
        if (stepKey(step.action, observation) === step.key && checkAction(step.action, { ...this.guardContext(observation), approved: step.key }).verdict === "allow") {
          if (step.action.kind === "navigate" && !(await this.addressOk(step.action.url)).ok) throw new Error("address");
          await this.execute(step.action, observation);
          // 그 순간 손님이 넘겨받았다 — 한 것으로 적지 않는다(pressApproved · 걸음 고리와 같다)
          if (!this.running()) return;
          this.actions++;
          this.history.push({ by: "agent", action: step.action, outcome: "ok" });
          this.record("agent", describe(step.action, observation, this.sealedRefs, this.hiddenWords()));
          done = true;
        }
      }
    } catch { /* 하지 못했다 — 아래에서 두뇌에게 알린다 */ }
    if (!done) { this.record("system", "화면이 바뀌어서 하지 않았어요"); this.history.push({ by: "agent", action: scrub(step.action), outcome: "blocked", reason: "the screen changed after the customer approved, so nothing was done - look at the screen again" }); }
    await this.carryOn();
  }

  /** 승인 요청 카드를 연다 — 대기 중이던 옛 카드는 무효가 된다. 작업은 손님 답을 기다린다 */
  private open(spec: RequestSpec): AgentRequest {
    if (this.data.status === "running") this.activeMs += this.now() - this.segmentStart;
    // 넓힌 카드 칸(request-card.ts) — 작업 서버의 스위치 AGENT_REQUEST_CARD_ENABLED 가 켜졌을 때만: 서비스 이름 · 답한 뒤 대화에 남길 말
    const service = this.hint?.site?.name?.slice(0, 20), answerMessage = defaultAnswerMessage(spec.kind, service);
    const request = this.book.open(requestCardEnabled() ? { ...(service ? { service } : {}), ...(answerMessage ? { answerMessage } : {}), ...spec } : spec);
    this.data.status = "needs_human";
    this.data.activity = null;
    this.record("system", request.message);
    return request;
  }

  /** 손님이 멈췄다 — 서버가 닫을 때(기다림 상한 · 다시 시작)는 까닭을 넘긴다 */
  async stop(reason = "멈췄어요"): Promise<RunState> {
    // 본인확인 화면까지 왔지만 인증 요청은 아직 — 손님이 멈췄으면 보내지 않았다는 한 줄로 끝낸다(서버가 닫는 까닭은 그대로)
    if (reason === "멈췄어요" && this.identity.reached && !this.identity.sent) reason = failLine("identity_not_sent");
    // 승인한 단추를 엔진이 아직 누르기 전 — 누르지 않고 끝낸다. 무엇을 안 했고 무엇을 닫았는지 한 줄([취소] 뒤 한 줄과 같은 꼴 — 결과 차례가 AI 없이 전한다)
    if (reason === "멈췄어요" && this.pressing) { const { press, verb } = this.pressing; reason = declinedLine(verb ?? press.label, press.url ? routeFor(press.url)?.name : undefined); }
    if (this.data.status === "running" || this.data.status === "needs_human") await this.finish("stopped", reason);
    return this.state;
  }

  /**
   * 손님이 에이전트 차례에 화면을 직접 만졌다(기기 안 브라우저) — 곧바로 멈추고 손님 차례로 넘긴다(화면 넘겨받기 요청 하나). 손님이 [다 했어요]면 이어서 한다.
   * 돌던 걸음은 다음 확인(running)에서 멈춘다. 손님 차례 · 끝난 작업이면 아무것도 하지 않는다(false)
   */
  /**
   * 서버 크롬이 문서 이동 하나를 막았다(scripts/agent-runner/request-gate.ts) — 손님이 넘겨받은 화면이어도 크롬 오류 화면만 남기지 않고
   * 까닭 한 줄(실패 종류 표 page_blocked)을 일의 기록에 적는다. 상태 · 카드는 바꾸지 않는다. 같은 줄을 잇따라 두 번 적지 않는다
   */
  pageBlocked(why: string) {
    if (this.data.status !== "running" && this.data.status !== "needs_human") return;
    const line = failLine("page_blocked", why.replace(/[\s.]+$/, "").slice(0, 60));
    const last = this.data.steps[this.data.steps.length - 1];
    if (last?.by === "system" && last.text === line) return;
    // 손님 차례면 카드의 한 줄도 그 까닭으로 — 크롬 오류 화면만 남지 않게(막다른 곳 없음)
    if (this.data.status === "needs_human") this.book.renote(line);
    this.record("system", line);
  }

  humanTook(message = HUMAN_TOOK_MESSAGE): boolean {
    if (this.data.status !== "running") return false;
    this.press = null;
    this.open({ kind: "browser", reason: "confirm", message });
    return true;
  }

  /** 넘겨받기 입력 — 사람이 필요한 순간에만 받는다. 아무것도 기록하지 않는다 */
  async humanInput(input: HumanInput): Promise<boolean> {
    if (this.data.status !== "needs_human") return false;
    this.humanTouched = true;
    await this.opts.driver.human(input);
    return true;
  }

  private changed() { this.opts.onChange?.(this.state); }
  private doing(next: RunActivity | null) { if (!next || this.data.activity?.label === next.label) return; this.data.activity = next; this.changed(); }

  /**
   * 화면을 읽기 전 닿은 주소 — 넘어감(hop)이 열려 있을 때만 본다. 원래 사이트 밖이면(주소 규칙은 통과한 것만) 그 호스트를 이 일의 사이트에 더한다(SOCIAL_HOP.hosts 개까지).
   * 원래 사이트로 돌아오거나, 나가지 않은 채 SOCIAL_HOP.looks 번이 지나거나, 상한을 넘으면 닫는다. 두뇌의 걸음 · 손님의 답 · 일의 끝도 닫는다(위 hop 설명)
   */
  private landed(url: string) {
    const hop = this.hop;
    if (!hop || url === "about:blank" || !checkUrl(url, this.gate).ok) return;
    if (urlAllowed(url, hop.home)) { if (hop.left || ++hop.looks >= SOCIAL_HOP.looks) this.hop = null; return; }
    hop.left = true;
    if (urlAllowed(url, this.sites)) return;
    const host = siteName(url);
    if (!host || hop.added >= SOCIAL_HOP.hosts) { this.hop = null; return; }
    this.sites.push(host); hop.added++;
  }

  /**
   * 이 주소에 있어도 되는가 — 주소 규칙(글자) → 묶인 일이면 그 사이트 안 → 이름이 내부 주소로 풀리지 않는가.
   * 이름을 풀지 못한 주소도 열지 않는다(가장 엄격하게). 다만 까닭은 실패 종류 표(fail-kinds.ts)로 나눈다: 없는 이름 · 잠깐 못 풂 · 내부 주소로 풀림
   */
  private async addressOk(url: string): Promise<{ ok: true } | { ok: false; why: string; fail?: FailKind }> {
    const verdict = checkUrl(url, this.gate);
    if (!verdict.ok) return verdict;
    if (this.opts.pin && !urlAllowed(url, this.sites)) return { ok: false, why: "이 일의 사이트가 아니에요" };
    const resolve = this.opts.resolveHost;
    if (!resolve || url === "about:blank") return { ok: true };
    let host = "";
    try { const parsed = new URL(url); if (parsed.protocol === "http:") return { ok: true }; host = parsed.hostname.toLowerCase(); } catch { return { ok: false, why: "주소를 읽지 못했어요" }; }
    if (/^[\d.]+$/.test(host) || host.startsWith("[")) return { ok: true }; // 숫자 주소는 위에서 이미 봤다
    let bad = this.hosts.get(host);
    if (bad === undefined) {
      try { bad = resolvedKind(await resolve(host), privateAddress); } catch (error) { bad = hostLookupKind(error); }
      // 잠깐 못 푼 이름은 기억하지 않는다(다음에 다시 풀어 본다 — 그때까지는 열지 않는다)
      if (bad !== "host_lookup") this.hosts.set(host, bad);
    }
    return bad ? { ok: false, why: FAIL_KINDS[bad].why, fail: bad } : { ok: true };
  }

  /** 닿으면 안 되는 주소에 닿았다(누르다가 넘어감 · 리다이렉트) — 화면을 읽지 않고 떠난다 */
  private async leave(why: string) {
    try { await this.opts.driver.goto("about:blank"); } catch { /* 떠나지 못해도 아래에서 멈출 수 있다 */ }
    this.history.push({ by: "engine", did: "left", reason: why });
    this.record("system", "열면 안 되는 주소로 넘어가서 돌아왔어요");
    if (++this.blocked >= this.limits.maxBlocked) await this.finish("failed", failLine("safety_blocked", why));
  }

  /** 금고 목록 — 저장소가 잠깐 안 되면 빈 목록으로 이어 간다(작업을 멈추지 않는다) */
  private async refs(): Promise<SealedRefView[]> {
    if (!this.opts.sealed) return [];
    try { return await this.opts.sealed.refs(); } catch { return []; }
  }

  /** 시작할 때 — 이 일의 사이트에 속한 로그인 상태가 있으면 되돌린다. 못 되돌리면 손님이 직접 로그인하면 된다 */
  private async restoreSaved() {
    const { sealed, driver, sessions } = this.opts, start = this.task.start;
    if (!sealed || this.opts.connect) return;
    // 이 일이 시작하는 사이트에 속한 로그인 상태만 — 쿠키는 그 사이트에만 되돌려진다
    const matches = sessions?.matches ?? ((ref: SealedRefView) => Boolean(start) && urlAllowed(start!, [ref.site]));
    const ref = (await this.refs()).find((item) => item.kind === "session" && matches(item));
    if (!ref) return;
    const cookieSite = sessions?.cookieSite?.(ref.site) ?? ref.site;
    try {
      // 평문은 이 콜백 안, 드라이버에 넣는 순간에만 있다
      await sealed.use(ref.id, "session", (plain) => driver.restoreSession(plain, cookieSite));
      this.restored = { site: ref.site, label: ref.label, cookieSite };
      this.history.push({ by: "agent", action: { kind: "use_secret", ref: ref.id, part: "session" }, outcome: "ok" });
      this.record("agent", `저장해 둔 ${ref.label}을(를) 불러왔어요`);
    } catch { /* 되돌리지 못했다 — 로그인 화면이 나오면 손님에게 넘어간다 */ }
  }

  /** 연결하기 작업의 끝 — 로그인 상태를 금고에 넣는다. saved: 넣었다 · skipped: 받지 않는 사이트 · failed: 넣지 못했다 */
  private async saveConnection(url: string): Promise<"saved" | "skipped" | "failed"> {
    const { connect, sealed, driver } = this.opts;
    if (!connect) return "skipped";
    // 사이트별 표가 받지 않는 사이트(정부)는 연결하기에서도 넣지 않는다
    if (!loginSaveAllowed(connect.site) || !loginSaveAllowed(url)) return "skipped";
    if (!sealed) return "failed";
    try { await sealed.saveSession(connect.site, connect.label, await driver.exportSession(connect.cookieSite ?? connect.site)); return "saved"; }
    catch { return "failed"; }
  }

  /** 걸음 이름에 새면 안 되는 글 — 이 일에서 넣은 글 · 내 사업 정보 값(step-names.ts safeName) */
  private hiddenWords(): string[] {
    const typed = this.history.flatMap((item) => (item.by === "agent" && item.action.kind === "type" && !/^\(\d+자\)$/.test(item.action.text) ? [item.action.text] : []));
    const vault = Object.values(this.opts.vault ?? {}).filter((value): value is string => typeof value === "string");
    return [...typed, ...vault].filter((word) => word.trim().length >= 2);
  }

  private record(by: "agent" | "human" | "system", text: string) {
    // 같은 말이 잇따르면 한 줄로(기다림 · 내려 보기)
    const last = this.data.steps[this.data.steps.length - 1];
    if (last && by === "agent" && last.by === by && last.text === text) { last.at = this.now(); this.changed(); return; }
    this.data.steps.push({ n: this.data.steps.length + 1, at: this.now(), by, text });
    this.changed();
  }

  private async finish(status: "done" | "failed" | "stopped", ended: string | null) {
    if (this.data.endedAt) return;
    this.data.status = status;
    this.book.closeAll(); this.press = null; this.hop = null;
    this.data.activity = null;
    this.data.ended = ended;
    this.data.endedAt = this.now();
    if (ended) this.data.steps.push({ n: this.data.steps.length + 1, at: this.now(), by: "system", text: ended });
    this.changed();
    if (!this.closed) { this.closed = true; try { await this.opts.driver.close(); } catch { /* 닫기 실패는 정리 단계에서 다시 */ } }
    try { await this.opts.onEnd?.(this.state); } catch { /* 정리 실패가 결과를 바꾸지 않는다 */ }
  }

  private running() { return this.data.status === "running"; }

  /**
   * 사이트가 서버 브라우저를 막았는가(lib/agent/run/site-block.ts) — 뚫지 않는다(위장 · 주소 바꾸기 · 캡차 풀이 없음).
   *   blocked · install  이 길은 여기서 끝: blocked 를 적고 '○○가 제가 대신 열지 못하게 해 두었어요'로 끝낸다 → 대화가 다음 길(site-routes.ts)로 넘어간다
   *   check              사람 확인 화면 — 손님에게 그 화면을 넘긴다. 손님이 마쳤다고 한 뒤에도 같은 화면이면 막힌 것으로 본다
   */
  private async siteWall(observation: Observation): Promise<"go" | "stop" | "paused" | "detour"> {
    const found = detectSiteBlock({ url: observation.url, title: observation.title, text: observation.text ?? "", status: this.navStatus });
    this.navStatus = null;
    const site = siteName(observation.url);
    if (!found) { this.gateChecks = 0; if (site && /^https?:\/\//i.test(observation.url)) this.openedSites.set(site, observation.url); return "go"; }
    if (found.kind === "check" && this.gateChecks++ < 1) {
      await this.pause({ kind: "browser", reason: "captcha", message: "사람인지 확인하는 화면이에요. 화면에서 직접 확인해 주세요" }, observation);
      return "paused";
    }
    const kind = found.kind === "install" ? "install" : "blocked";
    /*
     * 같은 사이트의 다른 페이지는 이미 열렸다 — 그 페이지만 막힌 것(참고 앱 실측: 쿠팡 검색 결과가 막히자 열리는 베스트셀러 목록으로 대신 모으고, 답 끝에 제한을 한 줄로 밝힘).
     * 마지막으로 열린 페이지로 돌려놓고 두뇌에게 '그 페이지는 막혔으니 열리는 다른 페이지로'라고 알린다. 한 실행에 한 번 — 또 막히면 길 끝
     */
    const back = this.openedSites.get(site);
    if (kind === "blocked" && back && this.detoursUsed < MAX_DETOURS) {
      this.detoursUsed++;
      if (!(this.data.detours ?? []).some((item) => item.site === site)) this.data.detours = [...(this.data.detours ?? []), { site }];
      this.record("system", "이 페이지는 막혀 있어서 열리는 다른 페이지로 볼게요");
      this.history.push({ by: "engine", did: "detour", site });
      try { await this.opts.driver.goto(back); } catch { /* 못 돌아가도 다음 걸음에서 주소부터 다시 본다 */ }
      return "detour";
    }
    this.data.blocked = { site, kind, signal: found.kind === "check" ? "사람 확인이 계속됨" : found.signal };
    await this.finish("failed", blockedLine(routeFor(observation.url)?.name ?? site, kind));
    return "stop";
  }

  /**
   * QR 찍기 로그인 화면(demands.ts qrLoginShown) — 서버 브라우저 일 + 휴대폰이 이어받을 수 있음(opts.phoneNext)일 때만.
   * 화면을 넘기지 않고(찍을 수 없는 QR) 두뇌도 다시 부르지 않고 끝낸다. 막힌 자리는 이 일이 처음 연 사이트(로그인 사이트가 아님) — 대화가 거기서 휴대폰 안으로 다시 시작한다
   */
  private async phoneLogin(observation: Observation): Promise<boolean> {
    // 기기 일에는 작업 서버가 phoneNext 를 싣지 않는다(core.ts — 엔진은 where 로 갈래를 타지 않는다)
    if (!this.opts.phoneNext || this.opts.connect || !qrLoginShown(observation)) return false;
    const here = siteName(observation.url);
    const first = [...this.openedSites.keys()].find((site) => site !== here) ?? here;
    if (!first) return false;
    this.data.blocked = { site: first, kind: "app_login", signal: "QR 로그인" };
    await this.finish("failed", failLine("login_needs_phone", withSubject(routeOrDefault(`https://${first}/`).name)));
    return true;
  }

  private async observe(known?: string): Promise<Observation> {
    const { driver, brain } = this.opts;
    const [url, title, read] = [known ?? await driver.url(), await driver.title(), await driver.read()];
    if (this.tainted && this.tainted.url !== url) this.tainted = null;
    if (this.cardTyped && this.cardTyped !== url) this.cardTyped = null;
    const keys = this.tainted?.keys;
    // 본인확인 정보를 넣은 화면이 아직 떠 있는가(화면 밖으로 넘친 칸까지 본다) — 떠 있는 동안 그 칸의 값과 화면 그림을 두뇌에게 주지 않는다
    const step = this.hint?.identity;
    if (this.identity.poured && step) { const all = await this.everything(); if (!step.fields.some((field) => findIdentityElement(all.elements, field.label, "field"))) this.identity.poured = false; }
    const hidden = this.identity.poured && step ? new Set(step.fields.map((field) => findIdentityElement(read.elements, field.label, "field")).filter(Boolean)) : null;
    const typed = this.cardTyped !== null;
    const elements = keys || hidden || typed ? read.elements.map((el) => keys?.has(elementKey(el)) || hidden?.has(el) || (typed && (el.kind === "input" || el.kind === "textarea")) ? { ...el, value: "" } : el) : read.elements;
    const observation: Observation = { url, title, text: read.text, elements, focused: read.focused };
    // 올리기를 누른 뒤 — 올라갔다는 글을 화면에서 봤을 때만 '올렸어요'가 된다(prepared-post.ts)
    if ((this.post?.shared || this.post?.maybe) && !this.post.confirmed && publishDone(url, read.text)) this.post.confirmed = true;
    // 읽은 화면의 숫자 열쇠를 모은다(가린 칸 값은 이미 비었다) — 맺음 글 · 결과의 숫자는 이 일에서 읽은 화면에 있던 수만 나간다
    this.numbers.add(title); this.numbers.add(read.text);
    for (const el of elements) { this.numbers.add(el.label); this.numbers.add(el.value); }
    // 금고 값을 가려지지 않는 칸에 넣은 화면이면 그림을 주지 않는다
    if (brain.wantsScreenshot && !this.tainted && !this.identity.poured && !this.cardTyped) {
      observation.screenshot = await driver.screenshot();
      // 기기가 빈 그림(한 색)이라 그림 대신 까닭을 보냈다 — 두뇌는 그림 없이 요소 목록으로 일하고, 호출 기록에 까닭 blank
      if (!observation.screenshot.length && driver.lastShotWhy === "blank") observation.screenshotWhy = "blank";
    }
    return observation;
  }

  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.running()) {
        const spent = this.activeMs + (this.now() - this.segmentStart);
        if (this.actions >= this.limits.maxSteps) { await this.finish("failed", failLine("too_many_steps")); break; }
        if (spent >= this.limits.maxActiveMs) { await this.finish("failed", failLine("too_long")); break; }

        // 화면을 읽기 전에 주소부터 — 누르다가(또는 리다이렉트로) 닿으면 안 되는 곳에 닿았으면 그 화면은 읽지도 않는다
        const here = await this.opts.driver.url();
        this.landed(here);
        const address = await this.addressOk(here);
        if (!this.running()) break;
        if (!address.ok) {
          if (this.opts.pin) { await this.finish("failed", failLine("off_site")); break; }
          await this.leave(address.why);
          continue;
        }
        const observation = await this.observe(here);
        if (!this.running()) break;
        // 사이트가 서버 브라우저를 막았는가 — 막았으면 다음 길로 넘기게 끝내고, 사람 확인 화면이면 손님에게 넘긴다(site-block.ts)
        const wall = await this.siteWall(observation);
        if (wall === "detour") continue;
        if (wall !== "go") break;
        if (this.pouredLoginUrl && this.pouredLoginUrl !== observation.url) this.pouredLoginUrl = null;
        this.sealedRefs = await this.refs();
        // 결제 지킴이 — 결제됐는지 모르는 동안 화면마다 확인 번호 · '내역 없음'을 본다
        if (this.payment) this.paymentWatch(observation);

        // 금고의 로그인을 넣고 누른 뒤 — 사이트가 받아 줬는지 엔진이 먼저 본다(AI 를 부르지 않는다). 틀렸으면 같은 카드를 다시, 맞았으면 그때 저장
        if (this.login?.pressed) {
          const look = await this.loginLook(observation);
          if (look === "paused") break;
          if (look === "again") continue;
        }

        // QR 찍기 로그인 — 서버 브라우저에서는 같은 휴대폰을 든 손님이 찍을 수 없다. 휴대폰이 이어받을 수 있으면 여기서 끝내고 휴대폰 안으로(phoneLogin)
        if (await this.phoneLogin(observation)) break;

        // 손님만 가진 것을 요구하는 화면(인증번호 · 앱 승인 · 찾은 아이디) — 두뇌에게 묻기 전에 엔진이 표대로 넘긴다(demands.ts)
        const demand = await this.demandStep(observation);
        if (demand === "paused") break;
        if (demand === "acted") { if (this.opts.stepDelayMs) await this.sleep(this.opts.stepDelayMs); continue; }
        if (!this.running()) break;

        // 본인확인 단계 — 두뇌에게 묻기 전에 엔진이 한다(두뇌는 그 값을 보지 못한다)
        const did = await this.identityStep(observation);
        if (did === "paused") break;
        if (did === "acted") { if (this.opts.stepDelayMs) await this.sleep(this.opts.stepDelayMs); continue; }
        if (!this.running()) break;

        // 준비된 게시물 — 올라갔다는 글을 봤으면 두뇌에게 더 묻지 않고 끝낸다(AI 0번 · 같은 글을 두 번 올리지 않는다)
        if (this.post?.confirmed) { this.data.result = { summary: "게시물을 올렸어요" }; await this.finish("done", null); break; }

        this.doing(thinking());
        const action = await this.opts.brain.next({ goal: this.task.goal, task: this.task, ...(this.hint ? { recipe: this.hint } : {}), vault: this.opts.vault, sealed: this.sealedRefs, observation, ...(this.post ? { post: { photos: this.opts.post!.files.length, attached: this.post.attached, texted: this.post.texted, shared: this.post.shared } } : {}), history: this.history.slice(-40) });
        if (!this.running()) break;
        this.actions++;

        if (action.kind === "done") {
          // 끝말 거름 — 두뇌 자신의 도구 · 능력 이야기는 손님에게 보내지 않는다(finish-words.ts · 지시문 FINISH_WORDS_RULE)
          let summary = cleanFinishWords(action.summary, FINISH_FALLBACK);
          if (this.opts.connect) {
            const saved = await this.saveConnection(observation.url);
            if (saved === "failed") { await this.finish("failed", "로그인 상태를 저장하지 못했어요. 잠시 뒤 다시 연결해 주세요"); break; }
            if (saved === "skipped") summary = "이 사이트는 로그인 상태를 저장하지 않아요. 쓸 때마다 직접 로그인해 주세요";
            else this.record("system", "로그인 상태를 안전하게 저장했어요");
          }
          // 결제 뒤 확인 번호를 봤으면 결과에 싣는다(두뇌가 다른 결과를 적었으면 그대로)
          const paid = !action.result && this.payment?.confirmation ? { label: "확인 번호", value: this.payment.confirmation } : action.result;
          // 맺음 글 · 결과의 숫자 대조(판정은 코드 — number-guard.ts): 이 일에서 읽은 화면에 없는 숫자가 든 줄은 빼고 한 마디, 기록에는 뺀 줄 수만
          const checked = groundNumbers(summary, this.numbers);
          const receiptOk = !paid?.value || !groundNumbers(paid.value, this.numbers, { note: false }).dropped;
          // 결과 표도 같은 규칙 — 칸 하나라도 확인 못 한 숫자면 표를 싣지 않는다(지은 값이 든 표는 반쯤 맞아도 나가지 않게)
          const compareOk = !action.compare || valuesGrounded(action.compare, this.numbers);
          const unchecked = checked.dropped + (receiptOk ? 0 : 1) + (compareOk ? 0 : 1);
          // 번호 · 표만 뺐으면(요약은 그대로) 요약 끝에 한 마디
          const told = (receiptOk && compareOk) || checked.dropped ? checked.text : `${checked.text} ${UNCHECKED_NOTE}`;
          this.data.result = { summary: told, label: receiptOk ? paid?.label : undefined, value: receiptOk ? paid?.value : undefined, ...(action.compare && compareOk ? { compare: action.compare } : {}), ...(unchecked ? { unchecked } : {}) };
          await this.finish("done", null); break;
        }
        if (action.kind === "fail") { await this.finish("failed", cleanFinishWords(action.reason, "더 진행하지 못해서 멈췄어요")); break; }
        // 넘겨받기 글 · 고르기 질문도 끝말과 같은 그물(손님 카드에 도구 · 한계 이야기 없음 — 2026-12-07 운영 '화면이 보이지 않아')
        if (action.kind === "ask_human") { await this.pause({ kind: kindForReason(action.reason), reason: action.reason, message: action.message ? cleanFinishWords(action.message, askMessage(action.reason)) : askMessage(action.reason) }, observation); break; }
        if (action.kind === "ask_choice") {
          const options = [...new Set(action.options.map((option) => option.replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean))].slice(0, 5);
          const asked = action.question.replace(/\s+/g, " ").trim();
          const question = asked ? cleanFinishWords(asked, "어느 쪽으로 할까요?").slice(0, 200) : "";
          if (options.length < 2 || !question) { this.history.push({ by: "agent", action, outcome: "blocked", reason: "a choice needs a question and at least two options" }); if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", failLine("safety_blocked", "물어볼 보기가 없어요")); break; } continue; }
          this.history.push({ by: "agent", action, outcome: "asked" });
          this.open({ kind: "choice", reason: "confirm", message: question, options });
          break;
        }

        // 결제 지킴이 — 팁은 손님 몫(손님이 보기에서 고른 값만)
        const tip = this.payment ? tipBlock(action, observation, this.history) : null;
        if (tip) {
          this.history.push({ by: "agent", action: scrub(action), outcome: "blocked", reason: tip });
          if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", failLine("safety_blocked", "팁은 손님이 정해요")); break; }
          continue;
        }
        const verdict = checkAction(action, this.guardContext(observation));
        if (verdict.verdict === "ask") {
          const paid = this.payment && verdict.ask.reason === "payment" && verdict.ask.kind === "approve" ? this.payment.decide(readPaymentScreen(observation)) : null;
          if (paid?.kind === "check_first") {
            // 앞 결제가 됐는지 모른다 — 결제 버튼을 넘기지 않고 두뇌에게 먼저 확인하게 한다
            this.record("system", PAYMENT_CHECK_FIRST);
            this.history.push({ by: "agent", action: scrub(action), outcome: "blocked", reason: paid.why });
            if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", "결제됐는지 확인하지 못해 멈췄어요. 결제 내역을 직접 확인해 주세요"); break; }
            continue;
          }
          this.history.push({ by: "agent", action, outcome: "asked", reason: verdict.why });
          if (paid?.kind === "hand") {
            // 이미 동의한 내용 · 맡긴 내용 그대로 — 승인 카드를 다시 띄우지 않는다. 그래도 결제 버튼은 손님이 누른다
            this.payment!.handed(paid.snapshot, { text: observation.text ?? "", url: observation.url });
            this.open({ kind: "browser", reason: "payment", message: paid.message });
            break;
          }
          await this.pause(verdict.ask, observation, action, paid ?? undefined);
          break;
        }
        // 이름이 내부 주소로 풀리는 곳으로는 가지 않는다
        const resolved = verdict.verdict === "allow" && action.kind === "navigate" ? await this.addressOk(action.url) : null;
        if (!this.running()) break;
        const stop: { why: string; fail?: FailKind } | null = verdict.verdict === "block" ? verdict : resolved && !resolved.ok ? resolved : null;
        if (stop) {
          this.history.push({ by: "agent", action: scrub(action), outcome: "blocked", reason: stop.why, ...(stop.fail ? { fail: stop.fail } : {}) });
          // 막힌 까닭의 종류를 알면 그 종류의 손님 말로(없는 주소를 '안전 규칙'으로 말하지 않는다) — 종류가 없는 안전 막힘은 표의 safety_blocked 에 까닭을 실어
          if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", stop.fail ? failLine(stop.fail) : failLine("safety_blocked", stop.why)); break; }
          continue;
        }
        this.doing(activityFor(action));

        // 같은 화면에서 같은 행동만 되풀이하면 멈춘다
        const screen = (observation.elements ?? []).map((item) => `${item.label}@${item.rect.x},${item.rect.y}=${(item.value ?? "").length}`).join(";");
        const signature = `${observation.url}|${JSON.stringify(scrub(action))}|${screen}`;
        this.repeats = signature === this.lastSignature ? this.repeats + 1 : 1;
        this.lastSignature = signature;
        if (this.repeats > this.limits.maxRepeat) { await this.finish("failed", failLine("repeat_loop")); break; }

        // 준비된 게시물 — 누르기 '전에' 적는다(누르다 오류가 나도 올라갔을 수 있다). 올리기 단추면 다시는 누르지 않고(guard.ts), 사진 · 글이 다 들어간 뒤 만들기 창의 다른 누르기도 '올라갔을 수 있음'
        if (this.post && this.post.attached && (action.kind === "click" || action.kind === "key")) {
          // 올리기 단추 판정은 만들기 창에서만 — 그 밖의 누르기는 화면 글 판정과 상관없이 '올라갔을 수 있음'(창 제목 글이 바뀌어도 실패로 닫지 않는다)
          if (this.post.texted && publishScreen(observation.url, observation.text) && publishButton(pressTarget(action, observation), observation.url)) this.post.shared = true;
          else if (action.kind === "click" || pressTarget(action, observation)) this.post.maybe = true;
        }
        try { await this.execute(action, observation); }
        catch (error) {
          // 이 브라우저에서 못 쓰는 키 — 일을 죽이지 않고 두뇌에게 알린다(같은 화면에서 같은 키만 되풀이하면 위의 되풀이 검사가 멈춘다)
          if (error instanceof KeyUnavailableError && this.running()) { this.history.push({ by: "agent", action, outcome: "unavailable", reason: keyUnavailableReason(error) }); continue; }
          // 사진 붙이기 · 글 넣기가 그 자리에서 안 됐다(파일 고르기 창이 안 떴다 · 입력 자리가 글 칸이 아니다) — 일을 죽이지 않고 두뇌에게 알린다(되풀이는 위 검사가 멈춘다)
          if (error instanceof PostMiss && this.running()) { this.history.push({ by: "agent", action, outcome: "unavailable", reason: error.message }); continue; }
          // 휴대폰 안 브라우저가 떠났다(앱 닫힘 · 통로 끊김) — 화면 오류로 뭉개지 않고 까닭 한 줄로(scripts/server-first-device-life.test.ts 3)
          await this.finish("failed", error instanceof DeviceGoneError ? failLine("device_gone") : failLine("screen_error")); break;
        }
        if (!this.running()) break;
        this.history.push({ by: "agent", action, outcome: "ok" });
        // 두뇌의 걸음이 실행됐다 — 그 뒤로는 새 호스트를 더하지 않는다(기다리기는 아무 데도 가지 않아 빼고 — 넘어가는 중의 느린 화면을 기다릴 수 있게)
        if (action.kind !== "wait") this.hop = null;
        if (this.login && !this.login.pressed && pressesLogin(action, action.kind === "click" ? elementAt(observation.elements, action.x, action.y) : null, (el) => irreversibleButton(el) === "login")) this.login.pressed = true;
        this.record("agent", describe(action, observation, this.sealedRefs, this.hiddenWords()));
        if (this.opts.stepDelayMs) await this.sleep(this.opts.stepDelayMs);
      }
    } catch (error) {
      // 오류 내용은 기록하지 않는다(화면 글 · 값이 섞여 있을 수 있다). 휴대폰 안 브라우저가 떠났으면(화면 읽기 중) 그 까닭 한 줄
      if (this.running()) await this.finish("failed", error instanceof DeviceGoneError ? failLine("device_gone") : failLine("engine_error"));
    } finally {
      this.pumping = false;
    }
  }

  /** 안전 검사에 넘길 것 — 과제의 사이트 · 넣어도 되는 값 · 손님이 거절한 버튼 */
  private guardContext(observation: Observation) {
    const { vault } = this.opts;
    // 칸 표가 있는 일(메모)은 표의 값만 넣는다. 표가 없는 자유 과제는 사업 정보 값 그대로 + 찾는 말 같은 글
    const table = this.hint && this.hint.fields.length > 0;
    const allowedTexts = table ? prepareFields(this.hint!, vault).filter((field) => field.state === "filled").map((field) => field.value) : Object.values(vault).filter((value): value is string => typeof value === "string" && value.trim().length > 0);
    const privateTexts = [vault.bizName, vault.brandName, vault.address, vault.mallName, vault.mallUrl].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
    return { observation, allow: this.sites, gate: this.gate, pin: this.opts.pin, allowedTexts, privateTexts, typing: table ? "facts" as const : "free" as const, post: this.post, sealed: this.sealedRefs, pouredLogin: this.pouredLoginUrl === observation.url, declined: this.declined, autonomy: this.autonomy, connectionModes: this.opts.connectionModes ?? null };
  }

  /** 손님에게 넘긴다 — 승인 요청 카드 하나를 연다. approve 면 어느 버튼이었는지 적어 둔다(승인하면 그 버튼 하나만 누른다) */
  private async pause(ask: GuardAsk, observation: Observation, action?: AgentAction, paid?: Extract<PaymentDecision, { kind: "ask" }>) {
    const { reason } = ask;
    const hasSession = Boolean(this.restored) || this.sealedRefs.some((ref) => ref.kind === "session" && urlAllowed(observation.url, [ref.site]));
    // 손님이 방금 같은 까닭으로 넘겨받았는데 곧바로 다시 넘어왔다 — 화면이 '아직 끝나지 않은 것 같아요'를 보여 준다
    const last = this.history[this.history.length - 1];
    const retry = last?.by === "human" && last.reason === reason && ask.kind !== "approve";
    // 로그인 화면으로 다시 왔다 — 손님이 방금 마쳤다고 했으면 '아직 안 됐어요'(같은 화면 다시), 로그인된 적이 있으면 '로그인이 풀렸어요'(실패 종류 표 — 막다른 곳 없음)
    const loginAgain = ask.kind === "login" && reason === "login" ? (retry ? "login_not_yet" : this.loggedIn || this.restored ? demandLine("credentials", "lost") : null) : null;
    if (loginAgain) ask = { ...ask, message: failLine(loginAgain) };
    // 연결하기 작업은 저장을 따로 묻지 않는다(연결이 곧 동의) — 끝날 때 넣는다
    const offerSave = ask.kind === "login" && Boolean(this.opts.sealed) && !this.opts.connect && !hasSession && loginSaveAllowed(observation.url);
    /*
     * 승인 카드의 자료(참고 앱 실측 — 저장소 밖 명세 09 §3): 사이트 주소 한 줄 · 지금 화면에 채워진 칸의 이름–값 · 단추 동사 한 단어.
     * 이름–값은 두뇌가 본 화면(observe — 금고 값 · 본인확인 칸은 이미 비워 둔 것)에서 읽고, 민감한 칸 · 값은 approval.ts 가 뺀다. 다른 사이트를 여는 걸음이면 그 사이트의 주소
     */
    const verb = ask.kind === "approve" ? ask.verb ?? approvalButton(ask.label ?? "", reason, ask.tier ?? "hand") : "";
    // 결제 승인 카드(결제 지킴이)는 이름–값이 상품 · 합계 · 예약 조건, 글이 '차이 먼저' 한 줄
    const approval = ask.kind === "approve" ? { options: approveOptions(verb), verb, site: approvalSite(action?.kind === "navigate" && ask.autonomy ? action.url : observation.url), pairs: paid ? paid.pairs : action?.kind === "navigate" && ask.autonomy ? [] : approvalPairs(observation.elements) } : {};
    // 금고형 로그인 카드 — 이 사이트(묶음)에 저장한 로그인이 없을 때만. 값은 카드 → 금고로 가고, 손님이 [로그인]을 누르면 엔진이 금고에서 채운다
    // 연결하기도 같은 카드다(2026-12-08 사장님: 연결의 로그인도 대화 안에서) — 연결은 다시 연결하려고 연 일이라 예전 로그인 상태가 있어도 카드를 낸다. 단 비밀번호 칸이 보이는 화면에서만(2단계 인증 화면은 화면 넘겨받기)
    // 로그인 화면의 소셜 로그인 단추(이름 그대로) — 카드 아래 단추로 싣는다. 누르면 엔진이 그 요소를 누른다(takeWay · vault-login/other-way.ts)
    // 화면 아래(스크롤해야 보이는 곳)까지 본다 — 작은 서버 화면에서는 소셜 단추 · 다른 길이 로그인 단추 아래로 잘린다(loginScreen)
    const all = ask.kind === "login" && reason === "login" ? await this.loginScreen(observation) : observation.elements ?? [];
    const socials = ask.kind === "login" && reason === "login" ? socialWays(all) : [];
    // 소셜 로그인 단추만 있는 화면 · 부탁에 소셜 가입이라고 한 일은 아이디 · 비밀번호 칸이 소용없다 — 단추가 읽혔으면 칸 없는 단추 카드, 안 읽혔으면 처음부터 화면 넘겨받기
    const fits = vaultCardFits({ elements: all, goal: this.task.goal });
    const passwordShown = (observation.elements ?? []).some((element) => element.inputType === "password");
    const serverCard = ask.kind === "login" && reason === "login" && this.opts.vaultLogin && this.opts.sealed && (this.opts.connect ? passwordShown || socials.length > 0 : !hasSession) && loginSaveAllowed(observation.url)
      && !this.sealedRefs.some((ref) => ref.kind === "login" && fillAllowed(ref.site, siteOf(observation.url)))
      && (fits || socials.length > 0)
      // 손님이 화면에서 로그인하고 마쳤다고 했는데 아직 로그인 화면 — 같은 화면을 다시(카드로 바꾸지 않는다)
      && !(retry && this.lastLoginScreen);
    /*
     * 기기 길(휴대폰 안 브라우저) 로그인 카드 — 금고 · 잠근 상자 없이 같은 카드를 연다. 값은 앱 안 카드 → 앱 부품 → 휴대폰 안 화면으로만 가고(lib/agent/device/card-login.ts),
     * 작업 서버에는 값 없는 [다 했어요]만 온다. 기기가 그 걸음을 한다고 알렸을 때(드라이버 cardLogin — 새 앱 빌드)만, 비밀번호 칸 · 소셜 단추가 보일 때만.
     * 예전 앱 · 보안문자 · QR · 2단계 인증(비밀번호 칸 없음) · 같은 사이트 카드가 DEVICE_CARD_MAX 번을 넘음 → 지금처럼 화면 넘겨받기([열기])
     */
    const cardHost = scopeHost(siteOf(observation.url));
    const deviceCard = !serverCard && ask.kind === "login" && reason === "login" && this.opts.driver.cardLogin === true && loginSaveAllowed(observation.url)
      && ((passwordShown && fits) || socials.length > 0)
      && !(retry && this.lastLoginScreen)
      && Boolean(cardHost) && (this.deviceCards.get(cardHost) ?? 0) < DEVICE_CARD_MAX;
    const vaultSite = serverCard ? cardHost : deviceCard ? cardHost : "";
    // 금고 카드를 낼 때 로그인 화면의 다른 길(아이디 찾기 · 일회용 번호 · QR …)이 보이면 — 카드의 보기로 싣고, 처음 카드면 한 줄에 미리 알린다(ways.ts)
    const ways = vaultSite && fits ? loginWays(all) : [];
    const options = vaultSite ? cardOptions(ways, socials) : [];
    // 소셜 단추로 넘어간 서비스의 카드 — 두뇌의 한 줄은 앞 서비스 이름이라, 카드가 가리키는 서비스 이름으로 바꾼다
    const elsewhere = vaultSite && !loginAgain && this.before && !urlAllowed(observation.url, this.before) ? `${vaultSite}에 로그인해 주세요` : "";
    const said = paid?.message || elsewhere || ask.message || askMessage(reason);
    const message = ways.length && !loginAgain ? `${said.replace(/[.\s]+$/, "")}.${waysHint(ways)}` : said;
    const request = this.open({ kind: ask.kind, reason, message, ...(options.length ? { options } : {}), ...approval, ...(offerSave && !vaultSite ? { offerSave: true } : {}), ...(vaultSite ? { vault: vaultSite, screen: false, ...(fits && (!deviceCard || passwordShown) ? {} : { socialOnly: true }) } : {}), ...(retry ? { retry: true } : {}), ...(!vaultSite && requestCardEnabled() && ask.kind === "login" && (observation.elements ?? []).some((element) => element.inputType === "password") ? { password: true } : {}) });
    this.deviceCardId = null;
    if (deviceCard) { this.deviceCards.set(cardHost, (this.deviceCards.get(cardHost) ?? 0) + 1); this.deviceCardId = request.id; }
    if (ask.kind === "approve" && ask.autonomy && action) {
      // 단계 때문에 물은 걸음 — 버튼 하나가 아니라 걸음 하나(열기 · 누르기 · 채우기)를 적어 둔다
      this.press = { requestId: request.id, url: observation.url, x: 0, y: 0, key: null, reason, tier: "press", label: ask.label ?? "", step: { key: ask.autonomy.step, action } };
    } else if (ask.kind === "approve") {
      // 누르는 요소 — 클릭한 자리, 또는 포커스된 단추 · 링크에서 Enter · Space(guard.ts pressTarget — 같은 판정 길). 키로 물은 단추도 승인하면 그 단추 하나를 같은 방법(클릭)으로 누른다
      const el = action ? pressTarget(action, observation) : null;
      const spot = action?.kind === "click" ? { x: action.x, y: action.y } : el ? center(el) : { x: 0, y: 0 };
      this.press = { requestId: request.id, url: observation.url, x: spot.x, y: spot.y, key: el ? elementKey(el) : null, reason, tier: el ? ask.tier ?? "hand" : "hand", label: ask.label || el?.label.replace(/\s+/g, " ").trim().slice(0, 20) || "", ...(paid ? { payment: paid.snapshot } : {}), values: valuesStamp(observation.elements) };
    }
  }

  /** 닫은 카드의 '거절 · 닫음 · 답 없음' 칸 한 줄(표에 줄이 없으면 같은 뜻의 기본 줄) */
  private declinedLine(request: AgentRequest): FailKind {
    return demandCell(demandOf(request, Boolean(this.approval)), "declined").line ?? "human_declined";
  }

  /**
   * 손님만 가진 것을 요구하는 화면 — 엔진이 표(lib/rules/human-demands.json)대로 카드를 낸다. AI 를 부르지 않는다. 엔진은 인증번호 칸에 넣지 않는다(guard.ts 그대로).
   *   찾은 아이디   고른 길이 아이디 찾기였고 '아이디는 ○○' 이 보이면 — 대화에 한 줄 알리고 로그인 화면으로 돌아간다(그다음은 늘 쓰던 로그인 카드)
   *   인증번호     보냈다는 글 + 빈 인증번호 칸 → otp 카드 · 손님이 마쳤다는데 그대로면 '값이 틀림' · 시간 지남이면 '다시 받을까요?'
   *   앱 승인      입력칸 없이 '앱에서 승인해 주세요' → 앱 승인 카드(화면 안 펼침) · 승인했다는데 그대로면 같은 카드 · 시간 지남이면 '다시 보낼까요?' · 화면이 지나가면 한 줄 + 이어서
   */
  private async demandStep(observation: Observation): Promise<"none" | "acted" | "paused"> {
    // 연결하기는 금고 카드로 넣은 로그인이 받아들여진 뒤에만(그다음 인증번호 · 앱 승인 화면) — 손님이 화면에서 직접 하는 연결은 예전 그대로
    if (this.opts.connect && !this.cardLoggedIn) return "none";
    const text = observation.text ?? "";
    if (this.way?.kind === "find_id") {
      const id = foundIdIn(text);
      if (id) {
        const from = this.way.from;
        this.way = null;
        this.record("system", DEMAND_SAY.foundId(id));
        if (!from || !(await this.addressOk(from)).ok) return "none";
        await this.opts.driver.goto(from);
        this.actions++;
        this.history.push({ by: "agent", action: { kind: "navigate", url: from, note: "로그인 화면으로 돌아갔어요" }, outcome: "ok" });
        this.record("agent", "로그인 화면으로 돌아갔어요");
        return "acted";
      }
    }
    // 인증번호 — 카드를 낸 그 화면에 칸이 남아 있으면(보냈다는 글이 사라져도) 같은 화면으로 본다
    const codeField = codeShown(observation) ?? (this.code?.url === observation.url ? (observation.elements ?? []).find((el) => !el.offscreen && isCodeField(el)) ?? null : null);
    if (codeField) {
      const asked = this.code?.url === observation.url ? this.code : null;
      if (TIME_PASSED.test(text)) { this.code = { url: observation.url, answered: false }; this.askResend("code", observation); return "paused"; }
      if (!asked) { this.code = { url: observation.url, answered: false }; this.open({ kind: "otp", reason: "login", message: DEMAND_SAY.codeAsk }); return "paused"; }
      if (asked.answered) { asked.answered = false; this.open({ kind: "otp", reason: "login", message: failLine(CODE_WRONG.test(text) ? demandLine("code", "wrong") : "code_not_yet"), retry: true }); return "paused"; }
      return "none";
    }
    this.code = null;
    // 앱 승인(2단계) — 본인확인 단계가 연 승인 기다림은 그 단계가 맡는다
    const expired = this.approval !== null && TIME_PASSED.test(text);
    if (!this.identity.tried && (approvalShown(observation) || expired)) {
      if (expired || (TIME_PASSED.test(text) && resendButton(observation.elements))) { this.approval = { answered: false, retries: this.approval?.retries ?? 0 }; this.askResend("approval", observation); return "paused"; }
      if (!this.approval) { this.approval = { answered: false, retries: 0 }; this.open({ kind: "login", reason: "login", message: failLine("approval_wait"), screen: false, app: APPROVAL_APP }); return "paused"; }
      if (this.approval.answered) {
        this.approval.answered = false;
        // 몇 번은 같은 카드로 다시 기다리고, 그래도 그대로면 화면을 넘긴다(손님이 직접 마친다)
        if (++this.approval.retries <= IDENTITY_MAX_RETRY) this.open({ kind: "login", reason: "login", message: failLine(demandLine("app_approval", "wrong")), screen: false, app: APPROVAL_APP, retry: true });
        else { this.approval = null; this.open({ kind: "login", reason: "login", message: failLine(demandLine("app_approval", "wrong")), retry: true }); }
        return "paused";
      }
      return "none";
    }
    if (this.approval) { this.approval = null; this.record("system", DEMAND_SAY.approvalPassed); }
    return "none";
  }

  /** 시간이 지났다 — '다시 받기(화면의 단추 이름) / 그만두기' 고르기 카드(표의 '시간 지남' 칸) */
  private askResend(what: "code" | "approval", observation: Observation) {
    const button = resendButton(observation.elements);
    const label = button?.label.replace(/\s+/g, " ").trim().slice(0, 20) || DEMAND_SAY.resendFallback;
    const request = this.open({ kind: "choice", reason: "confirm", message: failLine(demandLine(what === "code" ? "code" : "app_approval", "expired")), options: [label, DEMAND_SAY.stopOption] });
    this.resend = { requestId: request.id, what, label };
  }

  /** '다시 받기'를 골랐으면 엔진이 화면의 그 단추를 한 번 누르고 같은 카드를 다시, 그만두기 · 닫음이면 한 줄로 멈춘다 */
  private async resendChosen(request: AgentRequest, answer: RequestAnswer) {
    const resend = this.resend!;
    this.resend = null;
    const picked = answer.action === "choose" ? chosenLabel(request, answer) : "";
    if (picked !== resend.label) {
      this.record("human", picked ? `'${picked}'을(를) 골랐어요` : "고르지 않았어요");
      this.code = null; this.approval = null;
      await this.finish("stopped", failLine(demandLine(resend.what === "code" ? "code" : "app_approval", "declined")));
      return;
    }
    this.record("human", `'${picked}'을(를) 골랐어요`);
    const { driver } = this.opts;
    try {
      const elements = (await driver.read()).elements;
      const button = elements.find((el) => !el.offscreen && (el.kind === "button" || el.kind === "link") && el.label.replace(/\s+/g, " ").trim().slice(0, 20) === resend.label) ?? resendButton(elements);
      if (button) {
        const at = center(button);
        await driver.click(at.x, at.y);
        this.actions++;
        this.history.push({ by: "agent", action: { kind: "click", x: at.x, y: at.y, note: `'${resend.label}'을(를) 눌렀어요` }, outcome: "ok" });
        this.record("agent", `'${resend.label}'을(를) 눌렀어요`);
      } else this.record("system", "화면에 다시 받는 버튼이 없어서 누르지 않았어요");
    } catch { this.record("system", "화면이 바뀌어서 누르지 않았어요"); }
    if (!this.running()) return;
    // 다시 보냈다 — 새 카드로 처음부터 기다린다
    if (resend.what === "code") this.code = null; else this.approval = null;
    await this.carryOn();
  }

  /** 로그인 카드에서 고른 다른 길 — 화면의 그 링크를 엔진이 누른다(되돌리기 어려운 단추가 아닌 낱말 표의 길만 · ways.ts). 카드로 받은 시험 값은 버린다 */
  private async takeWay(request: AgentRequest, answer: RequestAnswer) {
    const label = chosenLabel(request, answer);
    this.record("human", `'${label}'을(를) 골랐어요`);
    this.login = null;
    await this.opts.trial?.dropAll();
    // 다른 길(낱말 표) 또는 소셜 로그인 단추(같은 판정 — other-way.ts). 둘 다 아니면 누르지 않는다(보기는 엔진이 실은 것뿐이지만 한 번 더)
    const { driver } = this.opts, kind = wayKind(label), social = !kind && socialLoginLabel(label);
    let url = "";
    try {
      url = await driver.url();
      const same = (item: ScreenElement) => !item.submit && (item.kind === "link" || item.kind === "button" || item.kind === "other") && item.label.replace(/\s+/g, " ").trim() === label;
      let el = (await driver.read()).elements.find((item) => !item.offscreen && same(item));
      // 화면 아래(스크롤해야 보이는 곳)에 있으면 — 드라이버의 reveal 로 화면 안에 데려온 뒤 다시 읽어 같은 이름을 찾는다(못 데려오면 누르지 않는다)
      if (!el && driver.readAll && driver.reveal) {
        const off = (await driver.readAll()).elements.find((item) => item.handle && same(item));
        if (off?.handle && await driver.reveal(off.handle)) el = (await driver.read()).elements.find((item) => !item.offscreen && same(item));
      }
      if (el && (kind || social)) {
        const at = center(el);
        await driver.click(at.x, at.y);
        this.actions++;
        this.history.push({ by: "agent", action: { kind: "click", x: at.x, y: at.y, note: `'${label}'을(를) 눌렀어요` }, outcome: "ok" });
        this.record("agent", `'${label}'을(를) 눌렀어요`);
        if (kind) this.way = { kind, from: url };
        // 소셜 단추 — 그 서비스의 로그인 화면으로 넘어간다. 닿는 호스트를 이 일의 사이트에 더한다(landed)
        else { this.before ??= [...this.sites]; this.hop = { home: [...this.sites], left: false, looks: 0, added: 0 }; }
      } else this.record("system", "화면이 바뀌어서 누르지 않았어요");
    } catch { this.record("system", "화면이 바뀌어서 누르지 않았어요"); }
    if (!this.running()) return;
    await this.carryOn();
  }

  /**
   * 로그인을 누른 뒤의 화면 — 엔진이 본다(vault-login/login-watch.ts). AI 를 부르지 않는다.
   *   맞았다: 카드로 받은 시험 값이면 이때 금고에 저장하고 한 줄 · 틀렸다: 사이트의 오류 창을 닫고, 시험 값은 버리고(옛 값은 그대로), 같은 카드를 까닭 한 줄과 다시(세 번째면 화면 넘겨받기)
   */
  private async loginLook(observation: Observation): Promise<"paused" | "again" | "go"> {
    const watch = this.login!;
    const seen = loginOutcome(observation, ++watch.looks);
    if (seen.kind === "wait") { await this.sleep(LOGIN_LOOK_MS); return "again"; }
    this.login = null;
    if (seen.kind === "hand") { if (watch.trial) await this.opts.trial?.drop(watch.site); return "go"; }
    if (seen.kind === "blocked") { if (watch.trial) await this.opts.trial?.drop(watch.site); await this.finish("stopped", failLine(demandLine("credentials", "blocked"))); return "paused"; }
    if (seen.kind === "ok") {
      this.loginFails.delete(watch.host); this.loggedIn = true; this.cardLoggedIn = true;
      // 카드로 받은 값은 사이트가 받아 준 뒤 + 손님이 카드에서 '저장'을 골랐을 때만 금고에. 고르지 않았으면 이 실행의 메모리에서 버린다
      if (watch.trial && this.opts.trial) {
        if (this.opts.trial.remembers(watch.site)) this.record("system", await this.opts.trial.confirm(watch.site) ? "로그인 정보를 저장했어요" : "로그인은 됐지만 로그인 정보를 저장하지 못했어요. 다음에 다시 넣어 주세요");
        else await this.opts.trial.drop(watch.site);
      }
      return "go";
    }
    if (seen.close) { try { const at = center(seen.close); await this.opts.driver.click(at.x, at.y); this.actions++; } catch { /* 닫지 못해도 카드는 띄운다 */ } }
    if (watch.trial) await this.opts.trial?.drop(watch.site);
    const fails = (this.loginFails.get(watch.host) ?? 0) + 1;
    this.loginFails.set(watch.host, fails);
    const card = fails < LOGIN_MAX_FAILS && this.opts.vaultLogin && this.opts.sealed && loginSaveAllowed(observation.url) && Boolean(watch.host);
    const offerSave = Boolean(this.opts.sealed) && !this.opts.connect && loginSaveAllowed(observation.url);
    // 같은 금고 카드 — 로그인 화면에 다른 길이 보이면 그 이름을 보기로 싣고 한 줄에 함께(표 credentials.wrong)
    const all = card ? await this.loginScreen(observation) : [];
    const ways = card ? loginWays(all) : [];
    const options = card ? cardOptions(ways, socialWays(all)) : [];
    this.open(card
      ? { kind: "login", reason: "login", message: ways.length ? failLine(demandLine("credentials", "wrong", true), wayNames(ways)) : failLine(demandLine("credentials", "wrong")), vault: watch.host, screen: false, retry: true, ...(options.length ? { options } : {}) }
      : { kind: "login", reason: "login", message: failLine(fails >= LOGIN_MAX_FAILS ? "login_wrong_thrice" : "login_wrong_screen"), ...(offerSave ? { offerSave: true } : {}), retry: true });
    return "paused";
  }

  /* ── 결제 지킴이(payment-guard.ts) ── */

  /** 지금 결제 화면의 글 · 주소 — 못 읽으면 빈 화면(증거 없음 = '모름') */
  private async paymentPage(): Promise<{ text: string; url: string }> {
    try { const [read, url] = await Promise.all([this.opts.driver.read(), this.opts.driver.url()]); return { text: read.text ?? "", url }; }
    catch { return { text: "", url: "" }; }
  }

  /** 결제됐는지 모르는 동안 화면마다 — 확인 번호 · 완료 글이면 확인, '내역 없음'이면 다시 해 볼 수 있다 */
  private paymentWatch(observation: Observation) {
    const seen = this.payment!.watch({ text: observation.text ?? "", url: observation.url });
    if (seen === "confirmed") { this.record("system", this.payment!.confirmation ? `결제를 확인했어요 — 확인 번호 ${this.payment!.confirmation}` : "결제를 확인했어요"); this.history.push({ by: "engine", did: "payment", state: "confirmed", note: this.payment!.confirmation ?? "" }); }
    if (seen === "cleared") this.record("system", "결제되지 않은 것을 확인했어요");
  }

  /** 손님이 결제 화면을 돌려줬다 — 확인 번호를 보고, 오류면 횟수를 센다(같은 오류 두 번이면 멈춤). 멈췄으면 true */
  private async paymentChecked(): Promise<boolean> {
    const after = this.payment!.afterHandback(await this.paymentPage());
    if (after.kind === "confirmed") {
      this.record("system", after.number ? `결제를 확인했어요 — 확인 번호 ${after.number}` : "결제를 확인했어요");
      this.history.push({ by: "engine", did: "payment", state: "confirmed", note: after.number ?? "" });
      return false;
    }
    if (after.kind === "error") {
      if (after.stop) { await this.finish("failed", PAYMENT_TWICE_STOP); return true; }
      // 오류 글만으로는 결제가 안 됐다고 하지 않는다 — '모름'으로 두고 주문 내역부터(결제 버튼은 '내역 없음'을 본 뒤에만 다시 넘긴다)
      this.record("system", PAYMENT_ERROR_CHECK);
      this.history.push({ by: "engine", did: "payment", state: "error", note: after.line });
      return false;
    }
    // 화면이 끊겼거나 확인 번호가 안 보인다 — 다시 결제하지 않고 결제됐는지 먼저 확인한다
    this.record("system", PAYMENT_CHECK_FIRST);
    this.history.push({ by: "engine", did: "payment", state: "unknown", note: "" });
    return false;
  }

  /* ── 본인확인 단계 ── */

  /** 로그인 카드에 실을 것(소셜 단추 · 다른 길)을 고를 화면 — 화면 아래(스크롤해야 보이는 곳)까지(드라이버가 할 수 있으면). 숨긴 것(보이지 않음 · 크기 0 · 꺼짐)은 드라이버가 읽지 않는다(read-script.ts) */
  private async loginScreen(observation: Observation): Promise<ScreenElement[]> {
    if (!this.opts.driver.readAll) return observation.elements ?? [];
    try { return (await this.opts.driver.readAll()).elements; } catch { return observation.elements ?? []; }
  }

  /** 화면 밖으로 넘친 것까지 읽는다(드라이버가 할 수 있으면) */
  private async everything(): Promise<ScreenRead> {
    const { driver } = this.opts;
    return driver.readAll ? driver.readAll() : driver.read();
  }

  /** 누르거나 고를 것을 화면 안에서 찾는다 — 화면 밖에 있으면 데려온 뒤 다시 읽는다. 없으면 null */
  private async bring(source: string, what: "select" | "check" | "press"): Promise<ScreenElement | null> {
    const { driver } = this.opts;
    const seen = findIdentityElement((await driver.read()).elements, source, what);
    if (seen || !driver.readAll || !driver.reveal) return seen;
    const off = findIdentityElement((await driver.readAll()).elements, source, what);
    if (!off?.handle || !await driver.reveal(off.handle)) return null;
    return findIdentityElement((await driver.read()).elements, source, what);
  }

  /** 글자 칸을 입력 자리로 삼는다 — 보이면 누르고, 가려졌거나 화면 밖이면 드라이버의 focus 로. 그 칸에 입력 자리가 온 것을 확인하지 못하면 던진다 */
  private async focusField(source: string): Promise<void> {
    const { driver } = this.opts;
    const on = (read: ScreenRead) => { const el = read.focused === null ? null : read.elements[read.focused]; return Boolean(el && findIdentityElement([el], source, "field")); };
    const seen = findIdentityElement((await driver.read()).elements, source, "field");
    if (seen) { await driver.click(center(seen).x, center(seen).y); if (on(await driver.read())) return; }
    if (driver.readAll && driver.focus) {
      const off = findIdentityElement((await driver.readAll()).elements, source, "field");
      if (off?.handle && await driver.focus(off.handle) && on(await driver.readAll())) return;
    }
    throw new Error("field");
  }

  /**
   * none: 할 일 없음(두뇌에게 묻는다) · acted: 한 걸음 했다(화면을 다시 본다) · paused: 손님 차례(앱 승인 또는 화면 넘김)
   * 값은 금고 → 드라이버로만 흐른다(sealed.use 의 sink). 이 함수의 변수 · 기록 · 오류에는 값이 없다.
   */
  private async identityStep(observation: Observation): Promise<"none" | "acted" | "paused"> {
    const { driver, sealed } = this.opts, step = this.hint?.identity;
    if (!step || !sealed || this.opts.connect || this.identity.tried) return "none";
    // 본인확인 정보는 과제의 사이트에만 넣는다 — 다른 사이트에 닮은 화면이 떠도 넣지 않는다
    if (!onSites(observation.url, this.sites)) return "none";
    const ref = this.sealedRefs.find((item) => item.kind === "identity");
    if (!ref) return "none";
    const site = this.hint?.site?.name ?? "사이트";
    if (!identityScreenShown(step, (await this.everything()).elements)) {
      // 본인확인 화면을 여는 길 — 이동일 뿐인 것만 누른다(같은 것을 두 번 누르지 않는다)
      for (const source of step.open ?? []) {
        if (this.identity.opened.has(source)) continue;
        const el = findIdentityElement(observation.elements ?? [], source, "press");
        if (!el || irreversibleButton(el)) continue;
        this.identity.opened.add(source);
        await driver.click(center(el).x, center(el).y);
        this.actions++;
        this.record("agent", `${site} 본인확인 화면을 여는 중이에요`);
        return "acted";
      }
      return "none";
    }
    this.identity.reached = true;
    // 인증 수단 — 화면에 보이는 수단(표의 낱말)이 둘 이상이면 손님이 고른다. 하나면 그것, 없으면 설명서의 기본 수단
    let methodAt: ScreenElement | null = null;
    if (!this.identity.method) {
      const on = identityMethodsOn((await this.everything()).elements);
      if (on.length >= 2) { this.askIdentityMethod(on.map((item) => item.method)); return "paused"; }
      this.identity.method = on[0]?.method.id ?? step.method;
      methodAt = on[0] ? await this.bringMethod(on[0].method.id) : null;
    } else methodAt = await this.bringMethod(this.identity.method);
    this.identity.tried = true;
    this.actions++;
    this.record("agent", `${site}에 본인 정보를 넣는 중이에요`);
    try {
      this.identity.poured = true;
      // 수단 누르기 — 화면에서 찾은 수단이 있으면 그것, 없으면 설명서가 가리키는 인증 회사(예전 길)
      const pick = methodAt ?? (step.provider ? await this.bring(step.provider, "press") : null);
      if (pick && !irreversibleButton(pick) && !identityButton(pick)) await driver.click(center(pick).x, center(pick).y);
      for (const field of step.fields) {
        if (field.prefix) {
          // 휴대폰 앞자리(010 …)를 고르는 칸 — 이미 맞으면 그대로 둔다
          const select = await this.bring(field.prefix, "select");
          if (select) await sealed.use(ref.id, field.part, async (plain) => { const prefix = plain.slice(0, 3); if ((select.value ?? "") !== prefix && !await driver.select(center(select).x, center(select).y, prefix)) throw new Error("prefix"); });
        }
        await this.focusField(field.label);
        // 평문은 이 콜백 안, 드라이버에 넣는 순간에만 있다
        await sealed.use(ref.id, field.part, (plain) => driver.type(formatIdentity(field, plain)));
      }
      for (const source of step.agree ?? []) { const box = await this.bring(source, "check"); if (box && box.checked !== true) await driver.click(center(box).x, center(box).y); }
      // 넣은 칸이 비어 있지 않은지만 본다(값은 견주지 않는다)
      const filled = (await this.everything()).elements;
      if (step.fields.some((field) => !(findIdentityElement(filled, field.label, "field")?.value ?? ""))) throw new Error("empty");
      const button = await this.bring(step.request, "press");
      if (!button || !identityButton(button)) throw new Error("button");
      await driver.click(center(button).x, center(button).y);
    } catch {
      // 오류 내용은 버린다(값이 섞였을 수 있다) — 손님에게 화면을 넘긴다
      await this.pause({ kind: "login", reason: "login", message: IDENTITY_FALLBACK }, observation);
      return "paused";
    }
    this.identity.sent = true;
    this.record("agent", "인증 요청을 보냈어요");
    this.pauseApprove(step, false);
    return "paused";
  }

  /** 화면에 수단이 여럿 — 손님에게 고르기 카드(표 순서 · 앱 이름). 고르면 그 수단으로 넣고 인증 요청, 닫으면(보내지 마) 보내지 않고 멈춘다 */
  private askIdentityMethod(methods: ReadonlyArray<{ id: string; app: string }>) {
    // 카드 보기는 여섯까지(장부 규칙) — 표 순서로 앞의 것
    const shown = methods.slice(0, 6);
    const request = this.open({ kind: "choice", reason: "login", message: IDENTITY_PICK_MESSAGE, options: shown.map((method) => method.app) });
    this.identity.pick = { requestId: request.id, ids: Object.fromEntries((request.options ?? []).map((option, index) => [option.id, shown[index].id])) };
  }

  private async identityChosen(request: AgentRequest, answer: RequestAnswer) {
    const pick = this.identity.pick!;
    this.identity.pick = null;
    const method = answer.action === "choose" && answer.optionId ? pick.ids[answer.optionId] : undefined;
    if (!method || !IDENTITY_METHODS[method]) {
      // 닫음 · 보내지 마 — 인증 요청을 보내지 않고 멈춘다
      this.record("human", "인증 요청을 보내지 않기로 했어요");
      await this.finish("stopped", failLine("identity_not_sent"));
      return;
    }
    this.identity.method = method;
    this.record("human", identityPickedLine(chosenLabel(request, answer) || IDENTITY_METHODS[method].app));
    await this.carryOn();
  }

  /** 고른 수단의 단추 · 링크를 지금 화면에서 다시 찾는다(화면 밖이면 보이게) */
  private async bringMethod(id: string): Promise<ScreenElement | null> {
    const { driver } = this.opts;
    const seen = identityMethodsOn((await driver.read()).elements).find((item) => item.method.id === id)?.element ?? null;
    if (seen || !driver.readAll || !driver.reveal) return seen;
    const off = identityMethodsOn((await driver.readAll()).elements).find((item) => item.method.id === id)?.element;
    if (!off?.handle || !await driver.reveal(off.handle)) return null;
    return identityMethodsOn((await driver.read()).elements).find((item) => item.method.id === id)?.element ?? null;
  }

  /** 손님 차례 — 화면에서 할 일은 없다. 휴대폰 앱에서 승인하고 [인증했어요] */
  private pauseApprove(step: IdentityStep, retry: boolean) {
    const method = IDENTITY_METHODS[this.identity.method ?? step.method] ?? IDENTITY_METHODS[step.method];
    this.open({ kind: "login", reason: "login", message: method.approve, screen: false, app: method.app, ...(retry ? { retry: true } : {}) });
  }

  /** 손님이 [인증했어요]를 눌렀다 — [인증 완료]가 있으면 누르고, 아직 본인확인 화면이면(승인 전) 다시 기다린다 */
  private async resumeApproved(): Promise<RunState> {
    const { driver } = this.opts, step = this.hint!.identity!;
    let url = "";
    try { url = await driver.url(); } catch { /* 아래에서 실패 처리 */ }
    if (!(await this.addressOk(url)).ok) { await this.finish("failed", failLine("off_site")); return this.state; }
    this.record("human", IDENTITY_APPROVED_STEP);
    this.data.status = "running";
    this.lastSignature = ""; this.repeats = 0;
    this.segmentStart = this.now();
    this.changed();
    let still = false;
    try {
      if (step.complete) {
        const button = await this.bring(step.complete, "press");
        if (button && identityButton(button)) { await driver.click(center(button).x, center(button).y); this.actions++; this.record("agent", "인증 완료를 눌렀어요"); await this.sleep(this.opts.identityWaitMs ?? 1500); }
      }
      still = identityScreenShown(step, (await this.everything()).elements) || Boolean(step.complete && findIdentityElement((await this.everything()).elements, step.complete, "press"));
    } catch { still = true; }
    if (!this.running()) return this.state;
    if (still) {
      // 아직 승인 전 — 몇 번은 다시 기다리고, 그래도 안 되면 화면을 넘긴다(손님이 직접 마친다)
      if (++this.identity.retries <= IDENTITY_MAX_RETRY) this.pauseApprove(step, true);
      else { const observation = await this.observe(); await this.pause({ kind: "login", reason: "login", message: "인증을 확인하지 못했어요. 화면에서 직접 마쳐 주세요" }, observation); }
      return this.state;
    }
    this.history.push({ by: "engine", did: "identity" });
    await this.pump();
    return this.state;
  }

  private async execute(action: AgentAction, observation: Observation) {
    const { driver } = this.opts;
    this.navStatus = null;
    switch (action.kind) {
      case "navigate": await driver.goto(action.url); this.navStatus = typeof driver.lastStatus === "number" ? driver.lastStatus : null; break;
      case "click": await driver.click(action.x, action.y); break;
      case "type": await driver.type(action.text); break;
      case "key": await driver.key(action.key); break;
      case "scroll": await driver.scroll(action.dy); break;
      case "select": if (!await driver.select(action.x, action.y, action.option)) throw new Error("select"); break;
      case "attach": {
        if (!this.post || !this.opts.post) throw new PostMiss("there is no prepared post in this job");
        if (!driver.attach) throw new PostMiss("this browser cannot attach files");
        if (!await driver.attach(action.x, action.y, this.opts.post.files)) throw new PostMiss("no file picker opened there - use the button that opens the photo picker (for example 'Select from computer')");
        this.post.attached = true;
        break;
      }
      case "put_post_text": {
        if (!this.post || !this.opts.post) throw new PostMiss("there is no prepared post in this job");
        if (!driver.putText) throw new PostMiss("this browser cannot put the prepared text");
        if (!await driver.putText(this.opts.post.caption)) throw new PostMiss("the keyboard focus is not in a text box - click the caption box first");
        this.post.texted = true;
        break;
      }
      case "wait": await this.sleep(Math.min(Math.max(action.ms, 0), 5000)); break;
      case "use_secret": {
        const ref = this.sealedRefs.find((item) => item.id === action.ref)!;
        // 평문은 이 콜백 안, 드라이버에 넣는 순간에만 있다
        if (action.part === "session") await this.opts.sealed!.use(ref.id, "session", (plain) => driver.restoreSession(plain, ref.site));
        else {
          const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused];
          if (focused && focused.inputType !== "password") {
            if (!this.tainted || this.tainted.url !== observation.url) this.tainted = { url: observation.url, keys: new Set() };
            this.tainted.keys.add(elementKey(focused));
          }
          // 지금 페이지의 호스트를 함께 준다 — 금고가 그 사이트 · 하위 주소 · 같은 서비스 묶음이 아니면 열지 않는다(lib/agent/vault-login/scope.ts)
          await this.opts.sealed!.use(ref.id, action.part, (plain) => driver.type(plain), { host: siteOf(observation.url) });
          this.pouredLoginUrl = observation.url;
          // 비밀번호를 넣었다 — 로그인을 누르면 사이트가 받아 줬는지 지켜본다(저장해 둔 값이든 카드로 막 받은 값이든)
          if (action.part === "password" && ref.kind === "login") this.login = { site: ref.site, host: scopeHost(siteOf(observation.url)), trial: this.opts.trial?.owns(ref.id) ?? false, pressed: false, looks: 0 };
        }
        break;
      }
      default: break;
    }
  }
}

/** 금고 카드의 보기 — 로그인 화면의 다른 길(ways.ts) 다음에 소셜 단추(other-way.ts). 장부가 여섯까지 받는다 */
const cardOptions = (ways: ReadonlyArray<{ label: string }>, socials: ReadonlyArray<{ label: string }>): string[] => [...ways, ...socials].map((item) => item.label).slice(0, 6);

const center = (el: ScreenElement) => ({ x: Math.round(el.rect.x + el.rect.w / 2), y: Math.round(el.rect.y + el.rect.h / 2) });

/** 주소에서 금고에 적을 사이트 이름(포트가 있으면 포트까지) */
export function siteOf(url: string): string {
  try { const parsed = new URL(url); return parsed.port ? parsed.host : parsed.hostname; } catch { return ""; }
}

/** 기록 · 되풀이 비교에 쓰는 모양 — 입력한 글은 넣지 않는다 */
function scrub(action: AgentAction): AgentAction {
  return action.kind === "type" ? { kind: "type", text: `(${action.text.length}자)` } : action;
}


/** 손님에게 보일 쉬운 말 한 줄 */
function describe(action: AgentAction, observation: Observation, sealed: SealedRefView[], hidden: readonly string[] = []): string {
  // 넣은 글은 기록에 남기지 않는다 — 두뇌의 말(note)에 그 글이 섞여 있을 수 있어 채우기는 늘 칸 이름만(규칙 시험 scripts/device-browser.test.ts '기록에 값 없음')
  if ("note" in action && action.note && action.kind !== "type") return action.note;
  const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused];
  switch (action.kind) {
    case "navigate": return "사이트에 접속했어요";
    // 누른 요소의 이름 · 종류로(단추 · 링크) — 손님 값이 든 이름은 쓰지 않는다(step-names.ts)
    case "click": return clickStep(elementAt(observation.elements, action.x, action.y), hidden);
    case "type": return typeStep(focused, hidden);
    case "key": return "키를 눌렀어요";
    case "select": return selectStep(action.option, hidden);
    case "attach": return "준비한 사진을 넣었어요";
    case "put_post_text": return "준비한 글을 넣었어요";
    case "scroll": return scrollStep(action.dy);
    case "wait": return "화면이 뜨기를 기다렸어요";
    case "use_secret": { const ref = sealed.find((item) => item.id === action.ref); return action.part === "session" ? `저장해 둔 ${ref?.label ?? "로그인"}을(를) 불러왔어요` : action.part === "totp" ? "2단계 인증 코드를 넣었어요" : `저장해 둔 ${action.part === "username" ? "아이디" : "비밀번호"}를 넣었어요`; }
    default: return "한 단계 진행했어요";
  }
}
