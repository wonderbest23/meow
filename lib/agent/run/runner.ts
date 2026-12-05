import type { AgentRecipe, AgentVault } from "../types";
import { fillAllowed, scopeHost } from "../vault-login/scope";
import { connectionForSite } from "../connections";
import { prepareFields } from "../fill";
import { findIdentityElement, formatIdentity, IDENTITY_APPROVED_LABEL, IDENTITY_METHODS, identityScreenShown, type IdentityStep } from "../identity";
import { activityFor, thinking } from "./activity";
import { normalizeAutonomy, type AutonomyLevel } from "../../prefs/autonomy";
import type { ConnectionPermissionTable } from "../connection-settings";
import { approveOptions, approvedPressGate, askMessage, checkAction, clickReason, customerSends, elementAt, elementKey, foldPress, freePressWatch, freeText, HANDOFF_STEP, tokenEntry, identityButton, kindForReason, stepKey, urlAllowed, type GuardAsk } from "./guard";
import { APPROVAL_MAX_PAIRS, approvalPairs, approvalSite, readEcho, resultUrl, verbForButton, type ApprovalPair } from "./approval";
import { PAYMENT_CHECK_FIRST, PAYMENT_ERROR_CHECK, PAYMENT_TWICE_STOP, PaymentGuard, readPaymentScreen, tipBlock, type PaymentDecision, type PaymentSnapshot } from "./payment-guard";
import { checkUrl, onSites, privateAddress, siteName, type UrlGate } from "./net-guard";
import { chosenLabel, RequestBook, type AgentRequest, type RequestAnswer, type RequestSpec } from "./requests";
import { defaultAnswerMessage, requestCardEnabled } from "./request-card";
import { loginSaveAllowed } from "./site-policy";
import { blockedLine, detectSiteBlock } from "./site-block";
import { routeFor } from "../site-routes";
import type { AgentAction, AgentTask, Brain, BrowserDriver, HistoryItem, HumanInput, HumanReason, Observation, RunActivity, RunState, ScreenElement, ScreenRead, SealedAccess, SealedRefView, SubmitSpec } from "./types";
import { withEul } from "../../josa";

/*
 * 한 걸음씩 도는 상태 기계: 주소 확인 → 화면 읽기 → 두뇌에게 묻기 → 안전 검사(guard) → 드라이버로 실행 → 기록.
 *   running → needs_human(승인 요청 카드가 대기 중) → answer() → running → … → done | failed | stopped
 *
 * 과제(task): 일은 미리 적어 둔 작업 설명서가 없어도 된다 — 목표 문장과 처음 열 주소만 있으면 돈다. 작업 설명서(recipe)는 있으면 참고하는 메모다
 *   (칸 표 · 손님 몫 · 본인확인 단계). 안전은 설명서의 허용 사이트 목록이 아니라 일반 규칙이 지킨다(guard.ts · net-guard.ts · scripts/agent-general.test.ts).
 *   주소        가기 전(이동) · 닿은 뒤(누르다가 넘어감 · 리다이렉트) 모두 본다. 내부 주소에 닿았으면 화면을 읽지 않고 떠난다. 이름이 내부 주소로 풀리는지도 묻는다(resolveHost)
 *   승인 요청   손님에게 넘기는 일은 모두 한 틀(requests.ts)이다 — login · otp · browser · approve · choice. 새 요청이 오면 옛 카드는 무효, 답은 대기 중인 카드에만 먹는다
 *   되돌리기 어려운 버튼   approve 카드로 묻는다. 승인하면: 결제 · 제출은 화면을 넘기고(browser), 그 밖은 엔진이 그 버튼 하나만 누른다. 거절하면 다시 묻지 않는다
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
  /** 봉인된 금고 창구(손님 한 명) — 없으면 금고 없이 돈다 */
  sealed?: SealedAccess;
  /** 금고형 로그인 카드로 묻는가(작업 서버가 금고형 로그인을 받을 수 있을 때 — 스위치 AGENT_VAULT_LOGIN_ENABLED). 로그인 화면에서 저장한 로그인이 없으면 화면 넘겨받기 대신 카드 */
  vaultLogin?: boolean;
  /** 연결하기 작업 — 끝날 때 로그인 상태를 금고의 이 자리(site)에 넣는다. cookieSite 는 쿠키가 속한 주소(없으면 site) */
  connect?: { site: string; label: string; cookieSite?: string };
  /** 시작할 때 되돌릴 로그인 상태 고르기 — 없으면 '작업 설명서의 사이트에 속한 금고 줄'. cookieSite 는 그 줄의 쿠키가 속한 주소(없으면 자리 이름 그대로) */
  sessions?: { matches(ref: SealedRefView): boolean; cookieSite?(site: string): string };
  limits?: Partial<RunLimits>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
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
type PendingPress = { requestId: string; url: string; x: number; y: number; key: string | null; reason: HumanReason; tier: "hand" | "press"; label: string; /** 승인 카드를 열 때 모든 칸의 지문(브라우저 안 FORM_PRINT_SCRIPT — 값은 없고 해시만) */ print?: string; /** 승인 카드에 보인 이름–값(지문과 같은 읽기에서) — 누르기 직전 지금 화면 값과 같아야 한다 */ pairs?: ApprovalPair[]; /** 승인 카드를 열 때 그 버튼이 보낼 제출(신청서 · 가는 곳 · 모든 이름–값) — 누르기 직전과 같아야 하고, 그물은 이것과 같은 요청 하나만 보낸다 */ spec?: SubmitSpec | null; /** 단계 때문에 물은 걸음 — 승인하면 이 걸음 하나만 한다 */ step?: { key: string; action: AgentAction }; /** 결제 승인 카드에 보인 내용 — 승인하면 이것이 동의 금액 */ payment?: PaymentSnapshot };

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
  /** 지문의 소금 — 일마다 다르다(같은 칸이어도 일이 다르면 지문이 다르다) */
  private readonly salt = globalThis.crypto.randomUUID();
  /** 손님이 승인해 엔진이 직접 누른 승인 카드의 동사 · 이름–값 — 끝날 때 결과에 싣는다(결과 말풍선이 값을 되풀이한다, 명세 10 §12-25) */
  /** 손님이 승인한 값 — pairs: 카드에 보인 이름–값 · fields: 그 칸의 필드 이름(name)과 값(결과 화면에서 되읽어 맞춰 본다). 기록 · 요약에는 싣지 않는다 */
  private approvedEcho: { verb?: string; pairs: Array<{ name: string; value: string }>; fields?: Array<{ name: string; value: string }> } | null = null;
  /** 손님이 누르지 말라고 한 버튼 */
  private readonly declined = new Set<string>();
  /** 이름 풀이 결과(이 실행 동안) */
  private readonly hosts = new Map<string, boolean>();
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
  private blocked = 0;
  private lastSignature = "";
  private repeats = 0;
  private humanTouched = false;
  /** 금고의 로그인을 넣은 화면 주소 — 그 화면에서만 에이전트가 로그인 버튼을 누른다 */
  private pouredLoginUrl: string | null = null;
  /** 금고 값을 '가려지지 않는 칸'에 넣은 화면 — 이 화면에 있는 동안 두뇌에게 화면 그림을 주지 않고 그 칸의 값을 지운다 */
  private tainted: { url: string; keys: Set<string> } | null = null;
  /**
   * 맡아 둔 값(8차 대조) — 엔진이 칸에 넣으려는 글은 승인한 순간까지 화면에 넣지 않는다(fillFields 가 있는 드라이버). 두뇌 · 카드는 넣은 것처럼 본다(observe 가 겹쳐 보임).
   * 승인하면 '모두 막기' 그물 안에서 넣고 그 제출 하나를 누른다. 화면(주소)이 바뀌면 버린다. 칸 하나짜리 검색 칸은 맡지 않는다(그냥 넣는다)
   */
  private staged: { url: string; fields: Map<string, { el: ScreenElement; value: string; empty: boolean }> } | null = null;
  private sealedRefs: SealedRefView[] = [];
  /** 시작할 때 되돌린 로그인 상태의 자리 — 손님이 다시 로그인하면 이 자리에 새로 넣는다 */
  private restored: { site: string; label: string; cookieSite: string } | null = null;
  /** 본인확인 단계 — tried: 이번 실행에서 이미 시도했다(한 번만) · opened: 이미 누른 '여는 길' · poured: 값을 넣은 화면이 아직 떠 있다(두뇌에게 그림 · 값을 주지 않는다) · retries: 승인을 다시 기다린 횟수 */
  private identity = { tried: false, opened: new Set<string>(), poured: false, retries: 0, picked: false, agreed: new Set<string>() };
  /** 그냥 누른 걸음(안전한 글 · 읽기만 하는 글) 바로 앞의 화면 — 다음 화면이 제출처럼 바뀌었으면 멈춘다(submitLike) */
  private watch: { path: string; done: boolean; filled: number; posts: number; label: string } | null = null;
  /** 그물 안에서 한 바로 앞 걸음 — 다음 화면에서 그물이 무엇을 붙잡았으면 그 걸음을 승인 카드로 되돌린다 */
  private pressed: { action: AgentAction; el: ScreenElement | null; observation: Observation } | null = null;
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
    const goal = (opts.task?.goal ?? opts.goal ?? this.hint?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    this.task = { ...opts.task, goal, ...(opts.task?.start ?? this.hint?.site?.url ? { start: opts.task?.start ?? this.hint!.site!.url } : {}) };
    this.title = opts.task?.title ?? this.hint?.title ?? taskTitle(goal);
    const local = (opts.allow ?? []).filter((item) => LOCAL_TEST.test(item.trim().toLowerCase()));
    this.gate = { ...opts.gate, local: [...(opts.gate?.local ?? []), ...local] };
    this.sites = [...new Set([...(opts.allow ?? []), ...(opts.task?.sites ?? []), this.task.start ? siteName(this.task.start) : "", this.hint?.site ? siteName(this.hint.site.url) : ""].map((item) => item.trim().toLowerCase()).filter(Boolean))];
    this.book = new RequestBook(this.now);
    this.payment = opts.payment ? new PaymentGuard(goal) : null;
    this.data = { id: opts.id, recipeId: this.hint?.id ?? "", title: this.title, goal, ...(opts.where ? { where: opts.where } : {}), status: "running", activity: null, request: null, requests: [], steps: [], handoff: null, result: null, ended: null, startedAt: this.now(), endedAt: null };
  }

  /** 요청 장부 → 상태. handoff 는 대기 중인 카드에서 만든다(요청 장부를 모르는 예전 화면이 읽는다) */
  private sync() {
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
      try { await this.opts.driver.open(); } catch { await this.finish("failed", "브라우저를 열지 못했어요"); return this.state; }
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
    const press = this.press?.requestId === request.id ? this.press : null;
    this.press = null;
    // 답을 받은 순간부터 다시 에이전트 차례다 — 이어 가기 전의 확인(주소 · 저장)이 도는 동안 '카드 없는 대기'로 보이지 않게
    this.data.status = "running"; this.segmentStart = this.now();
    if (answer.action === "dismiss" && request.kind !== "approve" && request.kind !== "choice") { await this.finish("stopped", "하지 않기로 하셔서 멈췄어요"); return true; }
    if (request.kind === "approve") {
      const label = press?.label || "";
      if (answer.action !== "approve" || !press) {
        // 거절 — 누르지 않고, 같은 버튼을 다시 묻지도 않는다
        if (press?.key) this.declined.add(press.key);
        if (press?.step) this.declined.add(press.step.key);
        this.record("human", `${withEul(buttonName(label, ""))} 누르지 않기로 했어요`);
        this.history.push({ by: "customer", said: "declined", label });
        await this.carryOn();
      } else if (press.step) await this.stepApproved(press, press.step);
      else if (press.payment && this.payment) {
        // 결제 승인 — 카드에 보인 상품 · 합계 · 예약 조건을 동의한 내용으로 기록하고, 결제 버튼은 손님이 누른다
        this.payment.agree(press.payment); this.payment.handed(press.payment, await this.paymentPage());
        this.history.push({ by: "customer", said: "handed", label });
        this.open({ kind: "browser", reason: "payment", message: `화면에서 ${withEul(buttonName(label))} 직접 눌러 주세요` });
      }
      else if (press.tier === "hand") {
        // 승인했지만 이 단계에서는 에이전트가 누르지 않는다 — 맡아 둔 값을 '모두 막기' 그물 안에서 넣고 화면을 넘긴다(손님이 만지기 전에는 아무것도 나가지 않는다)
        await this.fillForHand();
        this.history.push({ by: "customer", said: "handed", label });
        this.open({ kind: "browser", reason: press.reason, message: `화면에서 ${withEul(buttonName(label))} 직접 눌러 주세요` });
      } else { this.approvedEcho = { ...(request.verb ? { verb: request.verb } : {}), pairs: request.pairs ?? [] }; await this.pressApproved(press); }
      return true;
    }
    if (request.kind === "choice") {
      const option = answer.action === "choose" ? chosenLabel(request, answer) || "(고르지 않음)" : "(고르지 않음)";
      this.record("human", answer.action === "choose" ? `${withEul(`'${option}'`)} 골랐어요` : "고르지 않았어요");
      this.history.push({ by: "customer", said: "chose", option });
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
      this.data.status = "running"; this.segmentStart = this.now();
      await this.handedBack(pending, choice);
    } else await this.answer(pending.id, { action: "done" }, choice);
    return this.state;
  }

  /** 손님에게 넘기기 전에 맡아 둔 값을 화면에 넣는다 — 그물은 '모두 막기'(손님이 화면을 만지면 driver.human 이 연다). 못 넣으면 손님이 직접 쓴다 */
  private async fillForHand() {
    const { driver } = this.opts;
    if (!this.staged?.fields.size || !driver.fillFields) return;
    try {
      if ((await driver.url()) === this.staged.url) {
        const spots = this.stagedSpots((await driver.read()).elements);
        await driver.guardNet?.({ deny: true });
        this.pressed = null;
        if (spots) await driver.fillFields(spots);
      }
    } catch { /* 못 넣었다 — 손님이 화면에서 직접 쓴다 */ }
    this.staged = null;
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
    let url = "";
    try { url = await this.opts.driver.url(); } catch { /* 아래에서 실패 처리 */ }
    if (!(await this.addressOk(url)).ok) { await this.finish("failed", "허용된 사이트 밖으로 나가서 멈췄어요"); return; }
    this.record("human", HANDOFF_STEP);
    this.history.push({ by: "human", reason });
    // 손님이 화면을 만졌다 — 맡아 둔 값은 버린다(두뇌는 지금 화면 그대로를 본다)
    this.staged = null;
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

  /**
   * 손님이 승인한 그 버튼 하나를 엔진이 누른다 — 같은 화면 · 같은 자리 · 같은 버튼이고, 관문(guard.ts approvedPressGate (a)–(e))을 모두 지나고, 지문이 승인할 때와 같을 때만.
   * 읽기 → 지문 → 관문 → 누르기를 틈 없이 잇는다. 버튼이 사라졌으면 두뇌가 화면을 다시 보고, 버튼은 그대로인데 관문 · 지문이 아니면 화면을 손님에게 넘긴다
   */
  private async pressApproved(press: PendingPress) {
    const { driver } = this.opts;
    this.data.status = "running";
    this.segmentStart = this.now();
    let pressed = false, handTo = "";
    try {
      const url = await driver.url();
      if (url === press.url) {
        const raw = await driver.read(), print = await this.formPrint();
        const read = { ...raw, elements: this.overlay(raw.elements) };
        const el = elementAt(read.elements, press.x, press.y);
        if (el && elementKey(el) === press.key && clickReason(el) === press.reason) {
          const gate = approvedPressGate({ el, reason: press.reason, url, elements: read.elements, text: read.text ?? "", print, pairs: press.pairs ?? [], staged: this.stagedEmpty(), ...scanOf(read) });
          // 그 버튼이 보낼 제출(신청서 · 가는 곳 · 방법 · 모든 이름–값 — 숨은 칸 포함)이 승인할 때와 같아야 한다(form= 으로 다른 신청서에 옮겨 붙인 것도 여기서 다르다)
          const spec = driver.submitSpec ? this.withStaged(await driver.submitSpec(press.x, press.y), raw.elements) : undefined;
          const sameSpec = !driver.submitSpec || (spec !== null && spec !== undefined && JSON.stringify(spec) === JSON.stringify(press.spec ?? null));
          const spots = this.staged?.fields.size ? this.stagedSpots(raw.elements) : [];
          if (gate.ok && print === press.print && sameSpec && spots) {
            if (this.approvedEcho) this.approvedEcho.fields = approvedFields(read.elements, this.approvedEcho.pairs);
            // 승인한 순간 — '모두 막기' 그물(승인한 그 제출 하나 말고는 GET · 새 창까지 모두 붙잡는다) 안에서 맡아 둔 값을 넣고, 넣은 뒤 다시 센 제출이 승인한 것과 같을 때만 누른다
            await driver.guardNet?.({ values: filledValues(read.elements), allow: spec ?? null, strict: true, deny: true });
            if (spots.length) {
              const filled = driver.fillFields ? await driver.fillFields(spots) : false;
              this.staged = null;
              const after = filled && driver.submitSpec ? await driver.submitSpec(press.x, press.y) : null;
              if (!filled || JSON.stringify(after) !== JSON.stringify(press.spec ?? null)) throw new HandOver(`칸에 넣은 값이 승인한 것과 달라서 누르지 않았어요. 확인하고 ${withEul(buttonName(press.label))} 직접 눌러 주세요`);
            }
            await driver.click(press.x, press.y);
            this.actions++;
            const seen = driver.netSeen ? await driver.netSeen() : null;
            if (seen && seen.allowed === 0 && seen.held > 0) handTo = `보내려던 내용이 승인한 것과 달라서 보내지 않았어요. 확인하고 ${withEul(buttonName(press.label))} 직접 눌러 주세요`;
            else pressed = true;
          } else handTo = print !== press.print || !sameSpec ? `칸 값이 바뀌었어요. 확인하고 ${withEul(buttonName(press.label))} 직접 눌러 주세요` : `${gate.why}. 확인하고 ${withEul(buttonName(press.label))} 직접 눌러 주세요`;
        }
      }
    } catch (error) { if (error instanceof HandOver) handTo = error.message; /* 그 밖은 누르지 못했다 — 아래에서 두뇌에게 알린다 */ }
    // 누르는 그 순간 손님이 화면을 넘겨받았다(기기 안 브라우저를 만짐) — 누르지 않은 것을 '눌렀어요'라고 적지 않는다. 이어 가기는 손님의 [다 했어요] 뒤에
    if (!this.running()) return;
    if (pressed) { this.record("agent", `승인받고 ${withEul(buttonName(press.label))} 눌렀어요`); this.history.push({ by: "engine", did: "pressed", label: press.label }); }
    else if (handTo) {
      // 승인한 뒤 칸 값이 바뀌었거나 관문을 못 지났다 — 손님이 본 그대로가 아니다. 누르지 않고 화면을 넘긴다(바뀐 값은 적지 않는다)
      this.approvedEcho = null;
      this.record("system", "확인할 것이 있어서 누르지 않았어요");
      this.history.push({ by: "customer", said: "handed", label: press.label });
      this.open({ kind: "browser", reason: press.reason, message: handTo });
      return;
    } else {
      this.approvedEcho = null; this.record("system", "화면이 바뀌어서 누르지 않았어요"); this.history.push({ by: "agent", action: { kind: "click", x: press.x, y: press.y }, outcome: "blocked", reason: "the screen changed after the customer approved, so nothing was pressed - look at the screen again" }); }
    await this.carryOn();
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
          // 승인한 걸음도 그물 안에서 — 그 걸음이 무엇을 보내면 붙잡고 다음 화면에서 손님에게 되돌린다
          if (!(await this.armFor(step.action, observation, step.action.kind === "click" ? elementAt(observation.elements, step.action.x, step.action.y) : null))) return;
          await this.execute(step.action, observation);
          // 그 순간 손님이 넘겨받았다 — 한 것으로 적지 않는다(pressApproved · 걸음 고리와 같다)
          if (!this.running()) return;
          this.actions++;
          this.history.push({ by: "agent", action: step.action, outcome: "ok" });
          this.record("agent", describe(step.action, observation, this.sealedRefs));
          done = true;
        }
      }
    } catch { /* 하지 못했다 — 아래에서 두뇌에게 알린다 */ }
    this.identityPath = undefined;
    if (!done) { this.approvedEcho = null; this.record("system", "화면이 바뀌어서 하지 않았어요"); this.history.push({ by: "agent", action: scrub(step.action), outcome: "blocked", reason: "the screen changed after the customer approved, so nothing was done - look at the screen again" }); }
    await this.carryOn();
  }

  /** 승인 요청 카드를 연다 — 대기 중이던 옛 카드는 무효가 된다. 작업은 손님 답을 기다린다 */
  private open(spec: RequestSpec): AgentRequest {
    if (this.data.status === "running") this.activeMs += this.now() - this.segmentStart;
    // 넓힌 카드 칸(request-card.ts) — 작업 서버의 스위치 AGENT_REQUEST_CARD_ENABLED 가 켜졌을 때만: 서비스 이름 · 답한 뒤 대화에 남길 말
    const service = this.hint?.site?.name?.slice(0, 20), answerMessage = defaultAnswerMessage(spec.kind, service);
    // 손님 차례여도 그물은 그대로다(6차 대조 — 카드가 떠 있는 동안 페이지가 다시 보내는 것도 붙잡는다). 손님이 화면을 넘겨받아 직접 하면 드라이버가 그동안만 푼다
    this.pressed = null;
    const request = this.book.open(requestCardEnabled() ? { ...(service ? { service } : {}), ...(answerMessage ? { answerMessage } : {}), ...spec } : spec);
    this.data.status = "needs_human";
    this.data.activity = null;
    this.record("system", request.message);
    return request;
  }

  /** 손님이 멈췄다 — 서버가 닫을 때(기다림 상한 · 다시 시작)는 까닭을 넘긴다 */
  async stop(reason = "멈췄어요"): Promise<RunState> {
    if (this.data.status === "running" || this.data.status === "needs_human") await this.finish("stopped", reason);
    return this.state;
  }

  /**
   * 손님이 에이전트 차례에 화면을 직접 만졌다(기기 안 브라우저) — 곧바로 멈추고 손님 차례로 넘긴다(화면 넘겨받기 요청 하나). 손님이 [다 했어요]면 이어서 한다.
   * 돌던 걸음은 다음 확인(running)에서 멈춘다. 손님 차례 · 끝난 작업이면 아무것도 하지 않는다(false)
   */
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

  /** 이 주소에 있어도 되는가 — 주소 규칙(글자) → 묶인 일이면 그 사이트 안 → 이름이 내부 주소로 풀리지 않는가 */
  private async addressOk(url: string): Promise<{ ok: true } | { ok: false; why: string }> {
    const verdict = checkUrl(url, this.gate);
    if (!verdict.ok) return verdict;
    if (this.opts.pin && !urlAllowed(url, this.sites)) return { ok: false, why: "이 일의 사이트가 아니에요" };
    const resolve = this.opts.resolveHost;
    if (!resolve || url === "about:blank") return { ok: true };
    let host = "";
    try { const parsed = new URL(url); if (parsed.protocol === "http:") return { ok: true }; host = parsed.hostname.toLowerCase(); } catch { return { ok: false, why: "주소를 읽지 못했어요" }; }
    if (/^[\d.]+$/.test(host) || host.startsWith("[")) return { ok: true }; // 숫자 주소는 위에서 이미 봤다
    let fine = this.hosts.get(host);
    if (fine === undefined) {
      // 풀지 못한 이름도 막는다(가장 엄격하게)
      try { const found = await resolve(host); fine = found.length > 0 && !found.some((ip) => privateAddress(ip)); } catch { fine = false; }
      this.hosts.set(host, fine);
    }
    return fine ? { ok: true } : { ok: false, why: "내부 주소는 열지 않아요" };
  }

  /** 닿으면 안 되는 주소에 닿았다(누르다가 넘어감 · 리다이렉트) — 화면을 읽지 않고 떠난다 */
  private async leave(why: string) {
    try { await this.opts.driver.goto("about:blank"); } catch { /* 떠나지 못해도 아래에서 멈출 수 있다 */ }
    this.history.push({ by: "engine", did: "left", reason: why });
    this.record("system", "열면 안 되는 주소로 넘어가서 돌아왔어요");
    if (++this.blocked >= this.limits.maxBlocked) await this.finish("failed", `안전 규칙에 막혀서 멈췄어요: ${why}`);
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
      this.record("agent", `저장해 둔 ${withEul(ref.label)} 불러왔어요`);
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
    this.book.closeAll(); this.press = null;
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
   *   blocked · install  이 길은 여기서 끝: blocked 를 적고 '○○가 서버 브라우저 접속을 막았어요'로 끝낸다 → 대화가 다음 길(site-routes.ts)로 넘어간다
   *   check              사람 확인 화면 — 손님에게 그 화면을 넘긴다. 손님이 마쳤다고 한 뒤에도 같은 화면이면 막힌 것으로 본다
   */
  private async siteWall(observation: Observation): Promise<"go" | "stop" | "paused" | "detour"> {
    const found = detectSiteBlock({ url: observation.url, title: observation.title, text: observation.text ?? "", status: this.navStatus });
    this.navStatus = null;
    const site = siteName(observation.url);
    if (!found) { this.gateChecks = 0; if (site && /^https?:\/\//i.test(observation.url)) this.openedSites.set(site, observation.url); return "go"; }
    if (found.kind === "check" && this.gateChecks++ < 1) {
      this.pause({ kind: "browser", reason: "captcha", message: "사람인지 확인하는 화면이에요. 화면에서 직접 확인해 주세요" }, observation);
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

  private async observe(known?: string): Promise<Observation> {
    const { driver, brain } = this.opts;
    const [url, title, read] = [known ?? await driver.url(), await driver.title(), await driver.read()];
    if (this.tainted && this.tainted.url !== url) this.tainted = null;
    if (this.staged && this.staged.url !== url) this.staged = null;
    read.elements = this.overlay(read.elements);
    const keys = this.tainted?.keys;
    // 본인확인 정보를 넣은 화면이 아직 떠 있는가(화면 밖으로 넘친 칸까지 본다) — 떠 있는 동안 그 칸의 값과 화면 그림을 두뇌에게 주지 않는다
    const step = this.hint?.identity;
    if (this.identity.poured && step) { const all = await this.everything(); if (!step.fields.some((field) => findIdentityElement(all.elements, field.label, "field"))) this.identity.poured = false; }
    const hidden = this.identity.poured && step ? new Set(step.fields.map((field) => findIdentityElement(read.elements, field.label, "field")).filter(Boolean)) : null;
    const elements = keys || hidden ? read.elements.map((el) => keys?.has(elementKey(el)) || hidden?.has(el) ? { ...el, value: "" } : el) : read.elements;
    const observation: Observation = { url, title, text: read.text, elements, focused: read.focused, ...scanOf(read) };
    // 금고 값을 가려지지 않는 칸에 넣은 화면이면 그림을 주지 않는다
    if (brain.wantsScreenshot && !this.tainted && !this.identity.poured) observation.screenshot = await driver.screenshot();
    return observation;
  }

  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.running()) {
        const spent = this.activeMs + (this.now() - this.segmentStart);
        if (this.actions >= this.limits.maxSteps) { await this.finish("failed", "걸음이 너무 많아져서 멈췄어요"); break; }
        if (spent >= this.limits.maxActiveMs) { await this.finish("failed", "시간이 너무 오래 걸려서 멈췄어요"); break; }

        // 화면을 읽기 전에 주소부터 — 누르다가(또는 리다이렉트로) 닿으면 안 되는 곳에 닿았으면 그 화면은 읽지도 않는다
        const here = await this.opts.driver.url();
        const address = await this.addressOk(here);
        if (!this.running()) break;
        if (!address.ok) {
          if (this.opts.pin) { await this.finish("failed", "허용된 사이트 밖으로 나가서 멈췄어요"); break; }
          await this.leave(address.why);
          continue;
        }
        const observation = await this.observe(here);
        if (!this.running()) break;
        // 바로 앞 걸음이 무엇을 보내려 했는가(누르기 그물이 붙잡음) — 보내지 않았고, 그 걸음을 승인 카드로 되돌린다(손님이 확인하고 직접)
        if (await this.heldNow(observation)) { this.watch = null; break; }
        if (!this.running()) break;
        // 바로 앞에 그냥 누른 것(읽기만 하는 글 · 안전한 글)이 제출처럼 화면을 바꿨는가 — 그러면 멈추고 손님에게 알린다
        const watched = this.watch;
        this.watch = null;
        if (watched && this.submitLike(watched, observation)) {
          this.record("system", `${withEul(`'${watched.label}'`)} 누른 뒤 화면이 신청을 마친 것처럼 바뀌어서 멈췄어요`);
          this.history.push({ by: "agent", action: { kind: "wait", ms: 0 }, outcome: "blocked", reason: "the last free press changed the page like a form submission, so the engine stopped and handed the screen to the customer" });
          this.open({ kind: "browser", reason: "confirm", message: SUBMIT_LIKE_STOP });
          break;
        }
        // 사이트가 서버 브라우저를 막았는가 — 막았으면 다음 길로 넘기게 끝내고, 사람 확인 화면이면 손님에게 넘긴다(site-block.ts)
        const wall = await this.siteWall(observation);
        if (wall === "detour") continue;
        if (wall !== "go") break;
        if (this.pouredLoginUrl && this.pouredLoginUrl !== observation.url) this.pouredLoginUrl = null;
        this.sealedRefs = await this.refs();
        // 결제 지킴이 — 결제됐는지 모르는 동안 화면마다 확인 번호 · '내역 없음'을 본다
        if (this.payment) this.paymentWatch(observation);

        // 본인확인 단계 — 두뇌에게 묻기 전에 엔진이 한다(두뇌는 그 값을 보지 못한다)
        const did = await this.identityStep(observation);
        if (did === "paused") break;
        if (did === "acted") { if (this.opts.stepDelayMs) await this.sleep(this.opts.stepDelayMs); continue; }
        if (!this.running()) break;

        this.doing(thinking());
        const action = await this.opts.brain.next({ goal: this.task.goal, task: this.task, ...(this.hint ? { recipe: this.hint } : {}), vault: this.opts.vault, sealed: this.sealedRefs, observation, history: this.history.slice(-40) });
        if (!this.running()) break;
        this.actions++;
        // 승인 값(echo)은 엔진이 승인한 제출을 누른 바로 다음 결과에만 — 그 사이 다른 걸음(기다리기 말고)을 하면 엔진의 답(요약)이 결과다
        if (action.kind !== "done" && action.kind !== "wait") this.approvedEcho = null;

        if (action.kind === "done") {
          let summary = action.summary;
          if (this.opts.connect) {
            const saved = await this.saveConnection(observation.url);
            if (saved === "failed") { await this.finish("failed", "로그인 상태를 저장하지 못했어요. 잠시 뒤 다시 연결해 주세요"); break; }
            if (saved === "skipped") summary = "이 사이트는 로그인 상태를 저장하지 않아요. 쓸 때마다 직접 로그인해 주세요";
            else this.record("system", "로그인 상태를 안전하게 저장했어요");
          }
          // 결제 뒤 확인 번호를 봤으면 결과에 싣는다(두뇌가 다른 결과를 적었으면 그대로)
          const paid = !action.result && this.payment?.confirmation ? { label: "확인 번호", value: this.payment.confirmation } : action.result;
          // 끝난 화면의 전체 주소(물음표 뒤는 버림) · 응답에서 되읽은 값 — 결과 말풍선이 되풀이한다(명세 10 §12-25). 응답에 없으면 지어내지 않는다(checked false)
          const url = resultUrl(observation.url), echo = this.approvedEcho, read = echo?.fields ? readEcho(observation.text ?? "", echo.fields) : null;
          this.data.result = { summary, label: paid?.label, value: paid?.value, ...(action.compare ? { compare: action.compare } : {}), ...(url ? { url } : {}), ...(read?.entered.length ? { entered: read.entered } : {}), ...(echo ? { checked: Boolean(read?.checked) } : {}), ...(echo?.verb ? { verb: echo.verb } : {}) };
          await this.finish("done", null); break;
        }
        if (action.kind === "fail") { await this.finish("failed", action.reason); break; }
        if (action.kind === "ask_human") { this.pause({ kind: kindForReason(action.reason), reason: action.reason, message: action.message || askMessage(action.reason) }, observation); break; }
        if (action.kind === "ask_choice") {
          const options = [...new Set(action.options.map((option) => option.replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean))].slice(0, 5);
          const question = action.question.replace(/\s+/g, " ").trim().slice(0, 200);
          if (options.length < 2 || !question) { this.history.push({ by: "agent", action, outcome: "blocked", reason: "a choice needs a question and at least two options" }); if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", "안전 규칙에 막혀서 멈췄어요: 물어볼 보기가 없어요"); break; } continue; }
          this.history.push({ by: "agent", action, outcome: "asked" });
          this.open({ kind: "choice", reason: "confirm", message: question, options });
          break;
        }

        // 결제 지킴이 — 팁은 손님 몫(손님이 보기에서 고른 값만)
        const tip = this.payment ? tipBlock(action, observation, this.history) : null;
        if (tip) {
          this.history.push({ by: "agent", action: scrub(action), outcome: "blocked", reason: tip });
          if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", "안전 규칙에 막혀서 멈췄어요: 팁은 손님이 정해요"); break; }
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
          // 승인 카드의 이름–값과 지문은 같은 읽기에서 — 두뇌가 본 뒤 바뀐 값이 카드에 그대로 보이고, 누르기 직전 그 값 · 지문과 견준다
          const card = verdict.ask.kind === "approve" && !paid ? await this.cardRead(observation, action) : { observation, print: "" };
          if (!this.running()) break;
          this.pause(verdict.ask, card.observation, action, paid ?? undefined, card.print, card.spec);
          break;
        }
        // 이름이 내부 주소로 풀리는 곳으로는 가지 않는다
        const resolved = verdict.verdict === "allow" && action.kind === "navigate" ? await this.addressOk(action.url) : null;
        if (!this.running()) break;
        const stop = verdict.verdict === "block" ? verdict : resolved && !resolved.ok ? { verdict: "block" as const, why: resolved.why } : null;
        if (stop) { const verdict = stop;
          this.history.push({ by: "agent", action: scrub(action), outcome: "blocked", reason: verdict.why });
          if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", `안전 규칙에 막혀서 멈췄어요: ${verdict.why}`); break; }
          continue;
        }
        this.doing(activityFor(action));

        // 같은 화면에서 같은 행동만 되풀이하면 멈춘다
        const screen = (observation.elements ?? []).map((item) => `${item.label}@${item.rect.x},${item.rect.y}=${(item.value ?? "").length}`).join(";");
        const signature = `${observation.url}|${JSON.stringify(scrub(action))}|${screen}`;
        this.repeats = signature === this.lastSignature ? this.repeats + 1 : 1;
        this.lastSignature = signature;
        if (this.repeats > this.limits.maxRepeat) { await this.finish("failed", "같은 행동을 되풀이해서 멈췄어요"); break; }

        // 누르기 직전에 다시 읽는다 — 그 자리에 있는 것이 검사한 그것인가(두뇌가 본 뒤 화면이 바뀌어 다른 것이 왔으면 누르지 않는다)
        const target = action.kind === "click" ? elementAt(observation.elements, action.x, action.y) : action.kind === "key" && observation.focused !== null && observation.focused !== undefined ? observation.elements?.[observation.focused] ?? null : null;
        if (action.kind === "click") {
          let same = false;
          try { const now = elementAt((await this.opts.driver.read()).elements, action.x, action.y); same = Boolean(target && now && elementKey(now) === elementKey(target)); } catch { same = false; }
          if (!this.running()) break;
          if (!same) {
            this.history.push({ by: "agent", action, outcome: "blocked", reason: "the screen changed under that point before pressing, so nothing was pressed - look at the screen again" });
            if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", "안전 규칙에 막혀서 멈췄어요: 화면이 자꾸 바뀌어요"); break; }
            continue;
          }
        }
        // 그냥 누르는 것(안전한 글 · 읽기만 하는 글)이면 누르기 앞 화면을 적어 둔다 — 다음 화면에서 제출처럼 바뀌었는지 본다
        this.watch = (action.kind === "click" || (action.kind === "key" && /^(enter|return|numpadenter| |space|spacebar|\r|\n)$/i.test(action.key))) && freePressWatch(target) ? this.watchFrom(observation, target!) : null;

        // 칸에 넣는 글은 맡아 둔다 — 화면에는 승인한 순간에만 들어간다
        if (this.stage(action, observation)) {
          this.history.push({ by: "agent", action, outcome: "ok" });
          this.record("agent", describe(action, observation, this.sealedRefs));
          continue;
        }
        let heldFirst = false;
        try { heldFirst = !(await this.armFor(action, observation, target)); if (!heldFirst) await this.execute(action, observation); }
        catch {
          // 걸음이 실패했어도 그 걸음이 무엇을 보내려다 붙잡혔으면(고르자마자 신청서를 보내는 칸) — 실패가 아니라 손님에게 되돌린다
          if (this.running() && await this.heldNow(observation).catch(() => false)) break;
          await this.finish("failed", "화면을 다루다가 문제가 생겨 멈췄어요"); break;
        }
        if (heldFirst) break;
        if (!this.running()) break;
        this.history.push({ by: "agent", action, outcome: "ok" });
        this.record("agent", describe(action, observation, this.sealedRefs));
        if (this.opts.stepDelayMs) await this.sleep(this.opts.stepDelayMs);
      }
    } catch {
      // 오류 내용은 기록하지 않는다(화면 글 · 값이 섞여 있을 수 있다)
      if (this.running()) await this.finish("failed", "작업 중 문제가 생겨 멈췄어요");
    } finally {
      this.pumping = false;
    }
  }

  /**
   * 걸음 하나 앞에 누르기 그물을 건다 — 주소 열기는 풀고(그 페이지가 뜨며 하는 요청은 사이트의 것), 그 밖(누르기 · 키 · 고르기 · 넣기 · 내려 보기 · 기다리기)은
   * 화면에 채운 손님 값과 함께 건다. 금고 로그인을 넣은 화면의 로그인 버튼만 손님이 맡긴 일(trust)
   */
  private async armFor(action: AgentAction, observation: Observation, target?: ScreenElement | null): Promise<boolean> {
    const { driver } = this.opts;
    if (!driver.guardNet) return true;
    // 바로 앞 걸음이 그 사이(두뇌가 생각하는 동안) 무엇을 보내려 했으면 — 새 걸음 대신 그것부터 손님에게
    if (await this.heldNow(observation)) return false;
    // 내려 보기 · 기다리기는 그물을 바꾸지 않는다(앞 누르기의 그물이 이어진다 — 늦게 보내는 것도 붙잡는다)
    if (action.kind === "scroll" || action.kind === "wait") return true;
    const values = [...filledValues(observation.elements), ...(action.kind === "type" ? [action.text] : [])];
    // 주소 열기도 그물 안에서 — 새 주소를 여는 GET 은 손님 값이 없으면 나가고, 떠나는 페이지가 보내는 것(pagehide 비컨)은 붙잡는다. 카드는 열지 않는다(엔진 걸음이 보낸 것이 아니다)
    if (action.kind === "navigate" || action.kind === "use_secret" && action.part === "session") { await driver.guardNet({ values }); this.pressed = null; return true; }
    const trust = action.kind === "click" && Boolean(target) && clickReason(target) === "login" && this.pouredLoginUrl === observation.url;
    // 칸 하나짜리 검색 신청서(검색 버튼 · 칸에서 Enter) — 그 신청서가 보낼 바로 그 요청 하나만 나간다(값은 지금 화면 그대로)
    const lone = await this.loneSearch(action, observation, target);
    // 글을 넣는 곳 — 칸 하나짜리 검색 칸(search) · 금고 값(secret)이 아니면 드라이버가 그 문서를 '값이 든 문서'로 보고 새 문서가 들어설 때까지 모두 막는다
    const focused = typeof observation.focused === "number" ? observation.elements?.[observation.focused] ?? null : null;
    const search = (action.kind === "type" || action.kind === "key") && searchBox(focused);
    await driver.guardNet(trust ? { trust: true } : { values, ...(lone ? { allow: lone } : {}), ...(action.kind === "type" ? { typing: action.text } : {}), ...(search ? { search: true } : {}), ...(action.kind === "use_secret" ? { secret: true } : {}) });
    this.pressed = trust ? null : { action, el: target ?? null, observation };
    return true;
  }

  /** 맡아 둔 값을 화면 읽기에 겹친다(두뇌 · 카드 · 관문이 넣은 것처럼 본다) */
  private overlay(elements: ScreenElement[]): ScreenElement[] {
    const fields = this.staged?.fields;
    return fields?.size ? elements.map((el) => { const hit = fields.get(elementKey(el)); return hit ? { ...el, value: hit.value } : el; }) : elements;
  }

  /** 넣을 글을 맡는다 — 글 칸에 입력 자리가 있고, 칸 하나짜리 검색 칸이 아닐 때. 맡았으면 true(화면에는 넣지 않았다) */
  private stage(action: AgentAction, observation: Observation): boolean {
    if (action.kind !== "type" || !this.opts.driver.fillFields || /[\u0000-\u001f\u007f]/.test(action.text)) return false;
    const el = typeof observation.focused === "number" ? observation.elements?.[observation.focused] : null;
    if (!el || (el.kind !== "input" && el.kind !== "textarea")) return false;
    const type = (el.inputType ?? "text").toLowerCase();
    if (["checkbox", "radio", "file", "hidden", "range", "color"].includes(type)) return false;
    if (searchBox(el)) return false;
    if (!this.staged || this.staged.url !== observation.url) this.staged = { url: observation.url, fields: new Map() };
    const key = elementKey(el), before = this.staged.fields.get(key);
    this.staged.fields.set(key, { el, value: `${el.value ?? ""}${action.text}`, empty: before ? before.empty : !(el.value ?? "") });
    return true;
  }

  /** 맡아 둔 값이 든 칸 가운데 화면에서는 빈 칸 수(지문은 화면을 센다) */
  private stagedEmpty(): number { return [...this.staged?.fields.values() ?? []].filter((item) => item.empty).length; }

  /** 맡아 둔 값을 넣을 자리 — 지금 화면(겹치기 전)에서 그 칸을 다시 찾는다. 하나라도 못 찾으면 null */
  private stagedSpots(raw: readonly ScreenElement[]): Array<{ x: number; y: number; name: string; value: string }> | null {
    const out: Array<{ x: number; y: number; name: string; value: string }> = [];
    for (const [key, item] of this.staged?.fields ?? []) {
      const el = raw.find((one) => elementKey(one) === key);
      if (!el) return null;
      out.push({ ...center(el), name: el.name ?? "", value: item.value });
    }
    return out;
  }

  /** 그 버튼이 보낼 제출에 맡아 둔 값을 넣은 모양 — 승인 카드 · 누르기 직전 견줌이 같은 것을 본다 */
  private withStaged(spec: SubmitSpec | null | undefined, raw: readonly ScreenElement[]): SubmitSpec | null | undefined {
    if (!spec || !this.staged?.fields.size) return spec;
    const entries = spec.entries.map((entry) => [...entry] as [string, string]);
    for (const [key, item] of this.staged.fields) {
      const el = raw.find((one) => elementKey(one) === key);
      if (!el?.name) continue;
      const at = entries.findIndex(([name, value]) => name === el.name && value === (el.value ?? "").replace(/\r\n?/g, "\n"));
      if (at >= 0) entries[at] = [el.name, item.value.replace(/\r\n?/g, "\n")];
    }
    return { ...spec, entries };
  }

  /** 칸 하나짜리 신청서를 보내는 걸음인가 — 그 신청서의 SubmitSpec(DOM 에서 센 이름–값). 아니면 null */
  private async loneSearch(action: AgentAction, observation: Observation, target?: ScreenElement | null): Promise<SubmitSpec | null> {
    const { driver } = this.opts;
    if (!driver.submitSpec) return null;
    let at: { x: number; y: number } | null = null;
    if (action.kind === "click" && target?.submit && typeof target.formFields === "number" && target.formFields <= 1 && freeText(target)) at = { x: action.x, y: action.y };
    if (action.kind === "key" && action.key === "Enter" && typeof observation.focused === "number") {
      const field = observation.elements?.[observation.focused];
      if (field && (field.kind === "input") && typeof field.formFields === "number" && field.formFields <= 1) at = center(field);
    }
    if (!at) return null;
    const spec = await driver.submitSpec(at.x, at.y).catch(() => null);
    return spec && spec.entries.length <= 1 ? spec : null;
  }

  /** 그물을 건 걸음 뒤로 붙잡은 것이 있는가 — 있으면 그 걸음을 승인 카드로 되돌린다(true) */
  private async heldNow(observation: Observation): Promise<boolean> {
    const sent = this.pressed;
    if (!sent || !this.opts.driver.netSeen) return false;
    const seen = await this.opts.driver.netSeen();
    if (seen.held === 0 || !this.running()) return false;
    this.heldBack(sent, observation, seen.consent === true);
    return true;
  }

  /** 그물이 붙잡았다 — 아무것도 보내지 않았다. 그 걸음을 승인 카드로 되돌린다(동의 모양이면 동의 말 · 손님이 확인하고 직접) */
  private heldBack(sent: { action: AgentAction; el: ScreenElement | null; observation: Observation }, observation: Observation, consentSent = false) {
    const el = sent.el, label = el ? el.label.replace(/\s+/g, " ").trim().slice(0, 20) : "";
    const name = label ? `'${label}'` : "방금 한 것";
    const consent = consentSent || Boolean(el && (/동의|약관|agree|terms|consent/i.test(`${label} ${(el.texts ?? []).join(" ")}`)));
    this.record("system", "사이트로 보내려는 것이 있어서 보내지 않았어요");
    this.history.push({ by: "agent", action: scrub(sent.action), outcome: "blocked", reason: "that step tried to send something to the site, so the engine held it (nothing was sent) and asked the customer" });
    const message = consent ? `${withEul(name)} 누르면 동의가 사이트로 가요. 동의는 직접 해 주세요.` : `${withEul(name)} 누르니 사이트로 내용을 보내려고 해서 보내지 않았어요. 확인하고 직접 해 주세요.`;
    const verb = verbForButton(consent ? "동의" : label, "submit");
    const request = this.open({ kind: "approve", reason: "submit", message, options: approveOptions(verb), verb, site: approvalSite(observation.url), pairs: approvalPairs(sent.observation.elements) });
    const at = sent.action.kind === "click" || sent.action.kind === "select" ? { x: sent.action.x, y: sent.action.y } : { x: 0, y: 0 };
    this.press = { requestId: request.id, url: observation.url, ...at, key: el ? elementKey(el) : null, reason: "submit", tier: "hand", label: label || "" };
  }

  /** 그냥 누르기 앞 화면 — 주소 경로 · 완료 글이 이미 있었는지 · 채운 칸 수 · POST 이동 횟수 */
  private watchFrom(observation: Observation, el: ScreenElement) {
    return { path: pathOf(observation.url), done: DONE_TEXT.test(foldPress(observation.scan ?? observation.text ?? "")), filled: approvalPairs(observation.elements).length, posts: this.opts.driver.navPosts?.() ?? 0, label: el.label.replace(/\s+/g, " ").trim().slice(0, 20) };
  }

  /**
   * 그냥 누른 뒤 화면이 제출처럼 바뀌었는가 — 맨 위 창이 POST 로 옮겨 갔다 · 완료 글(접수되었습니다 · 탈퇴되었습니다 …)이 새로 생겼다 ·
   * 주소 경로가 완료 · 결과 모양으로 바뀌었다 · 같은 경로인데 채워 둔 칸이 모두 비워졌다(보내고 다시 그린 신청서)
   */
  private submitLike(before: { path: string; done: boolean; filled: number; posts: number }, after: Observation): boolean {
    if ((this.opts.driver.navPosts?.() ?? 0) > before.posts) return true;
    if (!before.done && DONE_TEXT.test(foldPress(after.scan ?? after.text ?? ""))) return true;
    const path = pathOf(after.url);
    if (path !== before.path && DONE_PATH.test(path) && !DONE_PATH.test(before.path)) return true;
    return path === before.path && before.filled > 0 && approvalPairs(after.elements).length === 0 && (after.elements ?? []).some((el) => el.kind === "input" || el.kind === "textarea");
  }

  /**
   * 본인확인 단계의 누르기 하나(여는 길 · 인증 앱 고르기 · 동의 체크 칸) — 걸음 고리와 같은 관문(checkAction)을 지난다.
   * 그냥 눌러도 되면 누른다(acted) · 묻는 것이면 승인 카드를 연다(paused — 손님이 승인하면 stepApproved 가 그 걸음 하나) · 막히면 blocked
   */
  /** 본인확인 단계가 카드로 물은 길(elementKey) — 승인 뒤 한 번 쓰고 지운다 */
  private identityPath: string | undefined;
  private async gatedPress(el: ScreenElement): Promise<"acted" | "paused" | "blocked"> {
    const observation = await this.observe();
    const at = center(el), action: AgentAction = { kind: "click", x: at.x, y: at.y };
    // 본인확인이 고른 그 길 하나 — 카드로 물으면 손님이 승인할 때까지 기억한다(stepApproved 가 같은 길인지 다시 본다)
    this.identityPath = elementKey(el);
    const verdict = checkAction(action, this.guardContext(observation));
    if (verdict.verdict === "allow") { this.identityPath = undefined; if (!(await this.armFor(action, observation, el))) return "paused"; await this.opts.driver.click(at.x, at.y); this.actions++; return "acted"; }
    if (verdict.verdict === "block") { this.identityPath = undefined; return "blocked"; }
    this.history.push({ by: "agent", action, outcome: "asked", reason: verdict.why });
    const card = verdict.ask.kind === "approve" ? await this.cardRead(observation, action) : { observation, print: "" };
    this.pause(verdict.ask, card.observation, action, undefined, card.print, card.spec);
    return "paused";
  }

  /** 안전 검사에 넘길 것 — 과제의 사이트 · 넣어도 되는 값 · 손님이 거절한 버튼 */
  private guardContext(observation: Observation) {
    const { vault } = this.opts;
    // 칸 표가 있는 일(메모)은 표의 값만 넣는다. 표가 없는 자유 과제는 사업 정보 값 그대로 + 찾는 말 같은 글
    const table = this.hint && this.hint.fields.length > 0;
    const allowedTexts = table ? prepareFields(this.hint!, vault).filter((field) => field.state === "filled").map((field) => field.value) : Object.values(vault).filter((value): value is string => typeof value === "string" && value.trim().length > 0);
    const privateTexts = [vault.bizName, vault.brandName, vault.address, vault.mallName, vault.mallUrl].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
    return { observation, identityPath: this.identityPath, allow: this.sites, gate: this.gate, pin: this.opts.pin, allowedTexts, privateTexts, typing: table ? "facts" as const : "free" as const, sealed: this.sealedRefs, pouredLogin: this.pouredLoginUrl === observation.url, declined: this.declined, autonomy: this.autonomy, connectionModes: this.opts.connectionModes ?? null };
  }

  /** 손님에게 넘긴다 — 승인 요청 카드 하나를 연다. approve 면 어느 버튼이었는지 적어 둔다(승인하면 그 버튼 하나만 누른다) */
  private pause(ask: GuardAsk, observation: Observation, action?: AgentAction, paid?: Extract<PaymentDecision, { kind: "ask" }>, print = "", spec?: SubmitSpec | null) {
    const { reason } = ask;
    const hasSession = Boolean(this.restored) || this.sealedRefs.some((ref) => ref.kind === "session" && urlAllowed(observation.url, [ref.site]));
    // 손님이 방금 같은 까닭으로 넘겨받았는데 곧바로 다시 넘어왔다 — 화면이 '아직 끝나지 않은 것 같아요'를 보여 준다
    const last = this.history[this.history.length - 1];
    const retry = last?.by === "human" && last.reason === reason && ask.kind !== "approve";
    // 연결하기 작업은 저장을 따로 묻지 않는다(연결이 곧 동의) — 끝날 때 넣는다
    const offerSave = ask.kind === "login" && Boolean(this.opts.sealed) && !this.opts.connect && !hasSession && loginSaveAllowed(observation.url);
    /*
     * 승인 카드의 자료(참고 앱 실측 — 저장소 밖 명세 09 §3): 사이트 주소 한 줄 · 지금 화면에 채워진 칸의 이름–값 · 단추 동사 한 단어.
     * 이름–값은 두뇌가 본 화면(observe — 금고 값 · 본인확인 칸은 이미 비워 둔 것)에서 읽고, 민감한 칸 · 값은 approval.ts 가 뺀다. 다른 사이트를 여는 걸음이면 그 사이트의 주소
     */
    const verb = ask.kind === "approve" ? ask.verb ?? verbForButton(ask.label ?? "", reason) : "";
    // 결제 승인 카드(결제 지킴이)는 이름–값이 상품 · 합계 · 예약 조건, 글이 '차이 먼저' 한 줄
    const shown = ask.kind !== "approve" ? [] : paid ? paid.pairs : action?.kind === "navigate" && ask.autonomy ? [] : approvalPairs(observation.elements);
    // 카드에는 보낼 칸 모두 — 화면 칸 줄에 없는 숨은 칸(보안 토큰 말고)도 이름 그대로 싣는다
    const named = new Set((observation.elements ?? []).filter((el) => shown.some((pair) => pair.name === (el.label || el.name))).map((el) => el.name ?? ""));
    const extra = ask.kind === "approve" && !paid && spec ? spec.entries.filter(([name, value], at) => value && !named.has(name) && (spec.kinds?.[at] ?? "") !== "submit" && !tokenEntry(name, value) && !shown.some((pair) => pair.name === name)).map(([name, value]) => ({ name: name.slice(0, 40), value: value.slice(0, 80) })) : [];
    const pairs = [...shown, ...extra].slice(0, APPROVAL_MAX_PAIRS);
    const approval = ask.kind === "approve" ? { options: approveOptions(verb), verb, site: approvalSite(action?.kind === "navigate" && ask.autonomy ? action.url : observation.url), pairs } : {};
    // 금고형 로그인 카드 — 이 사이트(묶음)에 저장한 로그인이 없을 때만. 값은 카드 → 금고로 가고, 손님이 [로그인]을 누르면 엔진이 금고에서 채운다
    const vaultSite = ask.kind === "login" && reason === "login" && this.opts.vaultLogin && this.opts.sealed && !this.opts.connect && !hasSession && loginSaveAllowed(observation.url)
      && !this.sealedRefs.some((ref) => ref.kind === "login" && fillAllowed(ref.site, siteOf(observation.url))) ? scopeHost(siteOf(observation.url)) : "";
    // 승인하면 엔진이 직접 누르는가(단계 걸음 · 'press' 단계 버튼) — 화면을 넘기는 버튼(최종 제출 · 결제 · 정부 사이트)이면 아니다. 아래 this.press 와 같은 판단
    // 엔진이 누르는 것은 관문(approvedPressGate (a)–(e))을 지금 지날 때만 — 아니면 카드부터 '직접 눌러 주셔야 해요'(self 없음)
    const pressEl = ask.kind === "approve" && !(ask.autonomy && action) && action?.kind === "click" ? elementAt(observation.elements, action.x, action.y) : null;
    // 그 버튼이 보낼 제출을 드라이버가 알 수 있으면 알아야 한다(신청서에 붙은 버튼이 아니면 엔진은 누르지 않는다)
    const specOk = !this.opts.driver.submitSpec || Boolean(spec);
    // 손님 차례는 보낼 이름–값으로도 정한다(금액 · 화폐 · 숫자 고른 칸 · 받는 쪽 + 숫자 — guard.ts customerSends)
    // 보낼 칸이 카드에 다 실리지 않으면(줄 수 상한) 손님이 본 것이 전부가 아니다 — 손님 차례
    const sends = customerSends(spec, Object.fromEntries((observation.elements ?? []).filter((el) => el.name && el.label).map((el) => [el.name!, el.label]))) ?? (shown.length + extra.length > APPROVAL_MAX_PAIRS ? "카드에 다 싣지 못한 칸이 있어요" : null);
    const tier = pressEl && ask.tier === "press" && !paid && specOk && !sends && approvedPressGate({ el: pressEl, reason, url: observation.url, elements: observation.elements, text: observation.text ?? "", print, pairs: shown, staged: this.stagedEmpty(), ...scanOf(observation) }).ok ? "press" : "hand";
    const self = ask.kind === "approve" && (Boolean(ask.autonomy && action) || tier === "press");
    const message = ask.kind === "approve" && !ask.autonomy && ask.tier === "press" && tier === "hand" && !paid ? `${withEul(ask.label ? `'${ask.label}' 버튼` : "이 버튼")} 누를 차례예요. 이 버튼은 직접 눌러 주셔야 해요.` : paid?.message || ask.message || askMessage(reason);
    const request = this.open({ kind: ask.kind, reason, message, ...approval, ...(self ? { self: true } : {}), ...(offerSave && !vaultSite ? { offerSave: true } : {}), ...(vaultSite ? { vault: vaultSite, screen: false } : {}), ...(retry ? { retry: true } : {}), ...(!vaultSite && requestCardEnabled() && ask.kind === "login" && (observation.elements ?? []).some((element) => element.inputType === "password") ? { password: true } : {}) });
    if (ask.kind === "approve" && ask.autonomy && action) {
      // 단계 때문에 물은 걸음 — 버튼 하나가 아니라 걸음 하나(열기 · 누르기 · 채우기)를 적어 둔다
      this.press = { requestId: request.id, url: observation.url, x: 0, y: 0, key: null, reason, tier: "press", label: ask.label ?? "", step: { key: ask.autonomy.step, action } };
    } else if (ask.kind === "approve") {
      const el = action?.kind === "click" ? elementAt(observation.elements, action.x, action.y) : null;
      this.press = { requestId: request.id, url: observation.url, x: action?.kind === "click" ? action.x : 0, y: action?.kind === "click" ? action.y : 0, key: el ? elementKey(el) : null, reason, tier, print, pairs: shown, ...(spec !== undefined ? { spec } : {}), label: ask.label || el?.label.replace(/\s+/g, " ").trim().slice(0, 20) || "", ...(paid ? { payment: paid.snapshot } : {}) };
    }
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

  /** 화면 밖으로 넘친 것까지 읽는다(드라이버가 할 수 있으면) */
  private async everything(): Promise<ScreenRead> {
    const { driver } = this.opts;
    return driver.readAll ? driver.readAll() : driver.read();
  }

  /** 모든 칸의 지문 — 브라우저 안 지문(read-script.ts FORM_PRINT_SCRIPT · 이 일의 소금). 지문을 만들 수 없는 드라이버(기기 안 브라우저)거나 실패하면 빈 글 — 그러면 엔진은 누르지 않는다(관문 (e)) */
  private async formPrint(): Promise<string> {
    const { driver } = this.opts;
    try { return driver.formPrint ? await driver.formPrint(this.salt) : ""; } catch { return ""; }
  }

  /** 승인 카드를 열기 직전 — 화면을 다시 읽고 바로 지문을 찍는다(같은 순간의 값 · 지문). 주소가 바뀌었거나 못 읽으면 두뇌가 본 화면 그대로 + 빈 지문(엔진은 누르지 않는다) */
  private async cardRead(observation: Observation, action?: AgentAction): Promise<{ observation: Observation; print: string; spec?: SubmitSpec | null }> {
    const { driver } = this.opts;
    try {
      // 금고 값 · 본인확인 정보를 넣은 화면은 다시 읽은 값을 쓰지 않는다(두뇌가 본 가린 화면 그대로) — 지문도 없으니 엔진은 누르지 않는다
      if (this.tainted || this.identity.poured || (await driver.url()) !== observation.url) return { observation, print: "" };
      const read = await driver.read(), print = await this.formPrint();
      // 그 버튼이 보낼 제출의 모양 — 같은 순간에(지문과 함께). 드라이버가 못 만들면 null(엔진은 누르지 않는다). 맡아 둔 값을 넣은 모양으로
      const spec = driver.submitSpec && action?.kind === "click" ? this.withStaged(await driver.submitSpec(action.x, action.y).catch(() => null), read.elements) : undefined;
      return { observation: { ...observation, text: read.text ?? observation.text, elements: this.overlay(read.elements), focused: read.focused ?? null, ...scanOf(read) }, print, ...(spec !== undefined ? { spec } : {}) };
    } catch { return { observation, print: "" }; }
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
      // 본인확인 화면을 여는 길 — 걸음 고리와 같은 관문(그냥 눌러도 되는 글이 아니면 '볼까요' · 승인 카드). 같은 것을 두 번 누르지 않는다
      for (const source of step.open ?? []) {
        if (this.identity.opened.has(source)) continue;
        const el = findIdentityElement(observation.elements ?? [], source, "press");
        if (!el) continue;
        this.identity.opened.add(source);
        const done = await this.gatedPress(el);
        if (done === "blocked") continue;
        if (done === "acted") this.record("agent", `${site} 본인확인 화면을 여는 중이에요`);
        return done;
      }
      return "none";
    }
    // 인증 앱 고르기 · 동의 체크 칸 — 같은 관문. 동의 칸은 늘 동의 카드(손님이 승인한 그 칸 하나만 엔진이 켠다). 한 번씩만 묻는다
    if (step.provider && !this.identity.picked) {
      this.identity.picked = true;
      const pick = await this.bring(step.provider, "press");
      if (pick) { const done = await this.gatedPress(pick); if (done !== "blocked") return done; }
    }
    for (const source of step.agree ?? []) {
      const box = await this.bring(source, "check");
      if (!box || box.checked === true) continue;
      // 이미 물었는데 아직 꺼져 있다(손님이 거절) — 엔진은 켜지 않는다. 화면을 손님에게
      if (this.identity.agreed.has(source)) { this.identity.tried = true; this.pause({ kind: "login", reason: "login", message: IDENTITY_FALLBACK }, observation); return "paused"; }
      this.identity.agreed.add(source);
      const done = await this.gatedPress(box);
      if (done !== "blocked") return done;
    }
    this.identity.tried = true;
    // 동의 칸이 아직 꺼져 있으면(손님이 카드에서 동의하지 않음 · 관문이 막음) 본인 정보를 넣기 전에 멈춘다 — 넣고 나서 멈추지 않는다
    for (const source of step.agree ?? []) { const box = await this.bring(source, "check"); if (box && box.checked !== true) { this.pause({ kind: "login", reason: "login", message: IDENTITY_FALLBACK }, observation); return "paused"; } }
    this.actions++;
    this.record("agent", `${site}에 본인 정보를 넣는 중이에요`);
    try {
      this.identity.poured = true;
      // 본인 정보 넣기 · [인증 요청]은 손님이 맡긴 일(사장님 '본인확인은 추천대로') — 그물을 연다
      await driver.guardNet?.({ trust: true });
      this.pressed = null;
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
      // 동의 칸이 아직 꺼져 있으면(관문을 지나지 못함) 엔진은 켜지 않는다 — 손님에게
      for (const source of step.agree ?? []) { const box = await this.bring(source, "check"); if (box && box.checked !== true) throw new Error("agree"); }
      // [인증 요청]은 엔진이 누른다 — 예외(identityButton 모양뿐 · guard.ts 머리말 2) 예외)
      // 넣은 칸이 비어 있지 않은지만 본다(값은 견주지 않는다)
      const filled = (await this.everything()).elements;
      if (step.fields.some((field) => !(findIdentityElement(filled, field.label, "field")?.value ?? ""))) throw new Error("empty");
      const button = await this.bring(step.request, "press");
      if (!button || !identityButton(button)) throw new Error("button");
      // [인증 요청]은 손님이 맡긴 일 — 그물을 열고 누른다(인증 요청이 사이트로 가야 한다)
      await driver.guardNet?.({ trust: true });
      await driver.click(center(button).x, center(button).y);
    } catch {
      // 오류 내용은 버린다(값이 섞였을 수 있다) — 손님에게 화면을 넘긴다
      this.pause({ kind: "login", reason: "login", message: IDENTITY_FALLBACK }, observation);
      return "paused";
    }
    this.record("agent", "인증 요청을 보냈어요");
    this.pauseApprove(step, false);
    return "paused";
  }

  /** 손님 차례 — 화면에서 할 일은 없다. 휴대폰 앱에서 승인하고 [인증했어요] */
  private pauseApprove(step: IdentityStep, retry: boolean) {
    const method = IDENTITY_METHODS[step.method];
    this.open({ kind: "login", reason: "login", message: method.approve, screen: false, app: method.app, ...(retry ? { retry: true } : {}) });
  }

  /** 손님이 [인증했어요]를 눌렀다 — [인증 완료]가 있으면 누르고, 아직 본인확인 화면이면(승인 전) 다시 기다린다 */
  private async resumeApproved(): Promise<RunState> {
    const { driver } = this.opts, step = this.hint!.identity!;
    let url = "";
    try { url = await driver.url(); } catch { /* 아래에서 실패 처리 */ }
    if (!(await this.addressOk(url)).ok) { await this.finish("failed", "허용된 사이트 밖으로 나가서 멈췄어요"); return this.state; }
    this.record("human", IDENTITY_APPROVED_STEP);
    this.data.status = "running";
    this.lastSignature = ""; this.repeats = 0;
    this.segmentStart = this.now();
    this.changed();
    let still = false;
    try {
      if (step.complete) {
        const button = await this.bring(step.complete, "press");
        if (button && identityButton(button)) { await driver.guardNet?.({ trust: true }); await driver.click(center(button).x, center(button).y); this.actions++; this.record("agent", "인증 완료를 눌렀어요"); await this.sleep(this.opts.identityWaitMs ?? 1500); }
      }
      still = identityScreenShown(step, (await this.everything()).elements) || Boolean(step.complete && findIdentityElement((await this.everything()).elements, step.complete, "press"));
    } catch { still = true; }
    if (!this.running()) return this.state;
    if (still) {
      // 아직 승인 전 — 몇 번은 다시 기다리고, 그래도 안 되면 화면을 넘긴다(손님이 직접 마친다)
      if (++this.identity.retries <= IDENTITY_MAX_RETRY) this.pauseApprove(step, true);
      else { const observation = await this.observe(); this.pause({ kind: "login", reason: "login", message: "인증을 확인하지 못했어요. 화면에서 직접 마쳐 주세요" }, observation); }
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
        }
        break;
      }
      default: break;
    }
  }
}

/** 칸 하나짜리 검색 칸 — 넣는 글을 맡지 않고(그냥 넣는다) 값이 든 문서로도 보지 않는다 */
const searchBox = (el: ScreenElement | null | undefined) => Boolean(el && el.kind === "input" && typeof el.formFields === "number" && el.formFields <= 1 && freeText(el));
const center = (el: ScreenElement) => ({ x: Math.round(el.rect.x + el.rect.w / 2), y: Math.round(el.rect.y + el.rect.h / 2) });
/** 안전 검사만 보는 것(머리말 · 모든 글) — 두뇌에게 가는 글이 아니다 */
const scanOf = (read: ScreenRead | Observation) => ({ ...(read.heads ? { heads: read.heads } : {}), ...(read.scan !== undefined ? { scan: read.scan } : {}), ...(read.scanCut ? { scanCut: true } : {}), ...(read.pad ? { pad: true } : {}), ...(read.net ? { net: read.net } : {}) });
/** 화면에 채운 손님 값(두 글자 이상) — 누르기 그물이 이것이 든 요청을 붙잡는다 */
const filledValues = (elements: readonly ScreenElement[] | undefined) => (elements ?? []).filter((el) => (el.kind === "input" || el.kind === "textarea") && (el.value ?? "").trim().length >= 2).map((el) => el.value!.trim());
const pathOf = (url: string) => { try { return new URL(url).pathname.toLowerCase(); } catch { return ""; } };
/** 신청을 마친 화면의 글 · 주소 — 그냥 누른 뒤 이것이 새로 보이면 멈춘다(정규화한 글 — 띄어쓰기 없음) */
const DONE_TEXT = /(완료되었습니다|완료됐습니다|접수되었습니다|접수됐습니다|신청되었습니다|제출되었습니다|결제되었습니다|결제가완료|탈퇴되었습니다|탈퇴처리|삭제되었습니다|예약되었습니다|예약이완료|가입되었습니다|가입이완료|전송되었습니다|발송되었습니다|구독되었습니다|thankyouforyour|successfullysubmitted|successfullysent|hasbeensubmitted|hasbeensent|hasbeenreceived|hasbeendeleted|hasbeencancel)/;
const DONE_PATH = /(complete|done|success|result|submit|confirm|thank|withdraw|delete|finish|receipt|완료)/;
/** 그냥 누른 것이 제출처럼 화면을 바꿨을 때 손님에게 보이는 말 */
export const SUBMIT_LIKE_STOP = "누른 뒤 화면이 신청을 마친 것처럼 바뀌어서 멈췄어요. 화면을 확인해 주세요";

/** 주소에서 금고에 적을 사이트 이름(포트가 있으면 포트까지) */
export function siteOf(url: string): string {
  try { const parsed = new URL(url); return parsed.port ? parsed.host : parsed.hostname; } catch { return ""; }
}

/** 기록 · 되풀이 비교에 쓰는 모양 — 입력한 글은 넣지 않는다 */
function scrub(action: AgentAction): AgentAction {
  return action.kind === "type" ? { kind: "type", text: `(${action.text.length}자)` } : action;
}

const short = (text: string) => { const one = text.replace(/\s+/g, " ").trim(); return one.length > 24 ? `${one.slice(0, 24)}…` : one; };

/** 손님에게 보일 쉬운 말 한 줄 */
function describe(action: AgentAction, observation: Observation, sealed: SealedRefView[]): string {
  // 넣은 글은 기록에 남기지 않는다 — 두뇌의 말(note)에 그 글이 섞여 있을 수 있어 채우기는 늘 칸 이름만(규칙 시험 scripts/device-browser.test.ts '기록에 값 없음')
  if ("note" in action && action.note && action.kind !== "type") return action.note;
  const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused];
  switch (action.kind) {
    case "navigate": return "사이트에 접속했어요";
    case "click": { const el = elementAt(observation.elements, action.x, action.y); return el?.label ? `${withEul(`'${short(el.label)}'`)} 눌렀어요` : "화면을 눌렀어요"; }
    case "type": return focused?.label ? `'${short(focused.label)}' 칸을 채웠어요` : "칸을 채웠어요";
    case "key": return "키를 눌렀어요";
    case "select": return `${withEul(`'${short(action.option)}'`)} 골랐어요`;
    case "scroll": return "화면을 내렸어요";
    case "wait": return "화면이 뜨기를 기다렸어요";
    case "use_secret": { const ref = sealed.find((item) => item.id === action.ref); return action.part === "session" ? `저장해 둔 ${withEul(ref?.label ?? "로그인")} 불러왔어요` : action.part === "totp" ? "2단계 인증 코드를 넣었어요" : `저장해 둔 ${action.part === "username" ? "아이디" : "비밀번호"}를 넣었어요`; }
    default: return "한 걸음 했어요";
  }
}

/** 승인한 이름–값에 해당하는 칸의 필드 이름(name, 없으면 이름표)과 값 — 승인 카드에 실린 칸만(민감한 칸은 approvalPairs 가 이미 뺐다) */
/** 버튼 이름 — 글이 있으면 '글' 버튼, 없으면 '그 버튼'('그 버튼' 버튼 · '그것' 버튼처럼 되지 않게) */
function buttonName(label: string | undefined, tail = " 버튼"): string {
  return label ? `'${label}'${tail}` : "그 버튼";
}

function approvedFields(elements: readonly ScreenElement[] | undefined, pairs: ReadonlyArray<{ name: string }>): Array<{ name: string; value: string; label: string }> {
  return (elements ?? []).flatMap((el) => (pairs.some((pair) => pair.name === (el.label || el.name)) && el.value ? [{ name: el.name || el.label, value: el.value, label: el.label || el.name || "" }] : []));
}

/** 승인한 순간에 손님에게 넘길 까닭 — pressApproved 안에서만 */
class HandOver extends Error {}
