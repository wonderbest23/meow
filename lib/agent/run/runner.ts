import type { AgentRecipe, AgentVault } from "../types";
import { connectionForSite } from "../connections";
import { prepareFields } from "../fill";
import { findIdentityElement, formatIdentity, IDENTITY_APPROVED_LABEL, IDENTITY_METHODS, identityScreenShown, type IdentityStep } from "../identity";
import { askMessage, checkAction, elementAt, HANDOFF_STEP, identityButton, irreversibleButton, urlAllowed } from "./guard";
import { loginSaveAllowed } from "./site-policy";
import type { AgentAction, Brain, BrowserDriver, HistoryItem, HumanInput, HumanReason, Observation, RunState, ScreenElement, ScreenRead, SealedAccess, SealedRefView } from "./types";

/*
 * 한 걸음씩 도는 상태 기계: 화면 읽기 → 두뇌에게 묻기 → 안전 검사(guard) → 드라이버로 실행 → 기록.
 *   running → needs_human(사람이 필요한 순간) → resume() → running → … → done | failed | stopped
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
 *   그다음은 손님 차례(handoff.approve) — 화면에서 할 일은 없고, 휴대폰 앱에서 승인한 뒤 [인증했어요]를 누른다. 이어 갈 때 [인증 완료]가 있으면 누른다.
 *   그 화면에 있는 동안 두뇌는 화면 그림과 그 칸의 값을 받지 않는다. 기록 · 상태에는 '넣었어요 · 요청을 보냈어요'만 남는다.
 *   엔진이 누르는 버튼은 인증 요청 · 인증 완료 모양뿐(guard.ts identityButton) — 제출 · 결제는 이 길로도 누르지 않는다.
 *   화면을 못 찾거나 넣다가 막히면(금고 오류 · 칸이 없음 · 사이트가 막음) 손님에게 화면을 넘긴다. 한 실행에 한 번만 시도한다.
 */
export const IDENTITY_APPROVED_STEP = IDENTITY_APPROVED_LABEL;
export const IDENTITY_FALLBACK = "본인 정보를 대신 넣지 못했어요. 화면에서 직접 인증해 주세요";
/** [인증했어요]를 눌렀는데 아직 승인 전이면 다시 기다리는 횟수 — 넘으면 화면을 넘긴다 */
export const IDENTITY_MAX_RETRY = 2;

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
  goal?: string;
  recipe: AgentRecipe;
  vault: AgentVault;
  brain: Brain;
  driver: BrowserDriver;
  /** 띄울 수 있는 사이트 목록 */
  allow: readonly string[];
  /** 봉인된 금고 창구(손님 한 명) — 없으면 금고 없이 돈다 */
  sealed?: SealedAccess;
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

const elementKey = (el: ScreenElement) => `${el.kind}|${el.name ?? ""}|${el.label}`;

export class AgentRun {
  private readonly opts: RunOptions;
  private readonly limits: RunLimits;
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
  private sealedRefs: SealedRefView[] = [];
  /** 시작할 때 되돌린 로그인 상태의 자리 — 손님이 다시 로그인하면 이 자리에 새로 넣는다 */
  private restored: { site: string; label: string; cookieSite: string } | null = null;
  /** 본인확인 단계 — tried: 이번 실행에서 이미 시도했다(한 번만) · opened: 이미 누른 '여는 길' · poured: 값을 넣은 화면이 아직 떠 있다(두뇌에게 그림 · 값을 주지 않는다) · retries: 승인을 다시 기다린 횟수 */
  private identity = { tried: false, opened: new Set<string>(), poured: false, retries: 0 };

  constructor(opts: RunOptions) {
    this.opts = opts;
    this.limits = { ...DEFAULT_LIMITS, ...opts.limits };
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.data = { id: opts.id, recipeId: opts.recipe.id, status: "running", steps: [], handoff: null, result: null, ended: null, startedAt: this.now(), endedAt: null };
  }

  /** 지금 상태의 사본 — 그대로 직렬화해 손님 화면에 보낸다 */
  get state(): RunState {
    return JSON.parse(JSON.stringify(this.data)) as RunState;
  }

  /** 시작 — 사람이 필요한 순간이나 끝까지 돈 뒤 돌아온다 */
  async start(): Promise<RunState> {
    if (!this.opened) {
      this.opened = true;
      this.segmentStart = this.now();
      try { await this.opts.driver.open(); } catch { await this.finish("failed", "브라우저를 열지 못했어요"); return this.state; }
      this.record("system", `${this.opts.recipe.title} 작업을 시작했어요`);
      await this.restoreSaved();
    }
    await this.pump();
    return this.state;
  }

  /** 손님이 넘겨받은 일을 마쳤다 — 이어 간다. saveLogin: '다음부터 자동으로 로그인'에 동의했을 때만 true */
  async resume(choice: { saveLogin?: boolean } = {}): Promise<RunState> {
    if (this.data.status !== "needs_human" || !this.data.handoff) return this.state;
    if (this.data.handoff.approve) return this.resumeApproved();
    const { reason, offerSave } = this.data.handoff;
    let url = "";
    try { url = await this.opts.driver.url(); } catch { /* 아래에서 실패 처리 */ }
    if (!urlAllowed(url, this.opts.allow)) { await this.finish("failed", "허용된 사이트 밖으로 나가서 멈췄어요"); return this.state; }
    this.record("human", HANDOFF_STEP);
    this.history.push({ by: "human", reason });
    // 사이트별 표(site-policy.ts)가 받지 않는 사이트면 저장하라는 답이 와도 무시한다
    if (choice.saveLogin && offerSave && loginSaveAllowed(url) && this.opts.sealed && this.opts.recipe.site) {
      // 동의한 경우에만 — 로그인 상태(쿠키 묶음)를 드라이버에서 금고로 바로 옮긴다. 엔진은 내용을 보관하지 않는다
      // 연결 목록에 있는 서비스면 그 자리 이름으로 넣는다 — '앱 · 서비스 연결' 화면에 연결됨으로 보인다
      const site = connectionForSite(url)?.site ?? siteOf(url);
      try {
        const own = urlAllowed(url, [siteOf(this.opts.recipe.site.url).replace(/^www\./, "")]);
        await this.opts.sealed.saveSession(site, `${own ? this.opts.recipe.site.name : site} 로그인`, await this.opts.driver.exportSession(site));
        this.record("system", "다음부터 자동으로 로그인하도록 저장했어요");
      } catch { this.record("system", "로그인을 저장하지 못했어요. 다음에도 직접 로그인해 주세요"); }
    }
    else if (reason === "login" && this.restored && this.opts.sealed && loginSaveAllowed(url)) {
      // 되돌린 로그인 상태가 더는 통하지 않아 손님이 다시 로그인했다 — 같은 자리에 새 상태로 갈아 넣는다
      const { site, label, cookieSite } = this.restored;
      try { await this.opts.sealed.saveSession(site, label, await this.opts.driver.exportSession(cookieSite)); this.record("system", "로그인 상태를 새로 저장했어요"); }
      catch { this.record("system", "로그인을 저장하지 못했어요. 다음에도 직접 로그인해 주세요"); }
    }
    this.data.handoff = null;
    this.data.status = "running";
    this.humanTouched = false;
    this.lastSignature = ""; this.repeats = 0;
    this.segmentStart = this.now();
    this.changed();
    await this.pump();
    return this.state;
  }

  /** 손님이 멈췄다 — 서버가 닫을 때(기다림 상한 · 다시 시작)는 까닭을 넘긴다 */
  async stop(reason = "멈췄어요"): Promise<RunState> {
    if (this.data.status === "running" || this.data.status === "needs_human") await this.finish("stopped", reason);
    return this.state;
  }

  /** 넘겨받기 입력 — 사람이 필요한 순간에만 받는다. 아무것도 기록하지 않는다 */
  async humanInput(input: HumanInput): Promise<boolean> {
    if (this.data.status !== "needs_human") return false;
    this.humanTouched = true;
    await this.opts.driver.human(input);
    return true;
  }

  private changed() { this.opts.onChange?.(this.state); }

  /** 금고 목록 — 저장소가 잠깐 안 되면 빈 목록으로 이어 간다(작업을 멈추지 않는다) */
  private async refs(): Promise<SealedRefView[]> {
    if (!this.opts.sealed) return [];
    try { return await this.opts.sealed.refs(); } catch { return []; }
  }

  /** 시작할 때 — 이 일의 사이트에 속한 로그인 상태가 있으면 되돌린다. 못 되돌리면 손님이 직접 로그인하면 된다 */
  private async restoreSaved() {
    const { sealed, recipe, driver, sessions } = this.opts;
    if (!sealed || this.opts.connect) return;
    const matches = sessions?.matches ?? ((ref: SealedRefView) => Boolean(recipe.site) && urlAllowed(recipe.site!.url, [ref.site]));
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
    this.data.handoff = null;
    this.data.ended = ended;
    this.data.endedAt = this.now();
    if (ended) this.data.steps.push({ n: this.data.steps.length + 1, at: this.now(), by: "system", text: ended });
    this.changed();
    if (!this.closed) { this.closed = true; try { await this.opts.driver.close(); } catch { /* 닫기 실패는 정리 단계에서 다시 */ } }
    try { await this.opts.onEnd?.(this.state); } catch { /* 정리 실패가 결과를 바꾸지 않는다 */ }
  }

  private running() { return this.data.status === "running"; }

  private async observe(): Promise<Observation> {
    const { driver, brain } = this.opts;
    const [url, title, read] = [await driver.url(), await driver.title(), await driver.read()];
    if (this.tainted && this.tainted.url !== url) this.tainted = null;
    const keys = this.tainted?.keys;
    // 본인확인 정보를 넣은 화면이 아직 떠 있는가(화면 밖으로 넘친 칸까지 본다) — 떠 있는 동안 그 칸의 값과 화면 그림을 두뇌에게 주지 않는다
    const step = this.opts.recipe.identity;
    if (this.identity.poured && step) { const all = await this.everything(); if (!step.fields.some((field) => findIdentityElement(all.elements, field.label, "field"))) this.identity.poured = false; }
    const hidden = this.identity.poured && step ? new Set(step.fields.map((field) => findIdentityElement(read.elements, field.label, "field")).filter(Boolean)) : null;
    const elements = keys || hidden ? read.elements.map((el) => keys?.has(elementKey(el)) || hidden?.has(el) ? { ...el, value: "" } : el) : read.elements;
    const observation: Observation = { url, title, text: read.text, elements, focused: read.focused };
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

        const observation = await this.observe();
        if (!this.running()) break;
        // 누르다가 허용 목록 밖으로 넘어갔으면 거기서 아무것도 하지 않는다
        if (!urlAllowed(observation.url, this.opts.allow)) { await this.finish("failed", "허용된 사이트 밖으로 나가서 멈췄어요"); break; }
        if (this.pouredLoginUrl && this.pouredLoginUrl !== observation.url) this.pouredLoginUrl = null;
        this.sealedRefs = await this.refs();

        // 본인확인 단계 — 두뇌에게 묻기 전에 엔진이 한다(두뇌는 그 값을 보지 못한다)
        const did = await this.identityStep(observation);
        if (did === "paused") break;
        if (did === "acted") { if (this.opts.stepDelayMs) await this.sleep(this.opts.stepDelayMs); continue; }
        if (!this.running()) break;

        const action = await this.opts.brain.next({ goal: this.opts.goal ?? this.opts.recipe.title, recipe: this.opts.recipe, vault: this.opts.vault, sealed: this.sealedRefs, observation, history: this.history.slice(-40) });
        if (!this.running()) break;
        this.actions++;

        if (action.kind === "done") {
          let summary = action.summary;
          if (this.opts.connect) {
            const saved = await this.saveConnection(observation.url);
            if (saved === "failed") { await this.finish("failed", "로그인 상태를 저장하지 못했어요. 잠시 뒤 다시 연결해 주세요"); break; }
            if (saved === "skipped") summary = "이 사이트는 로그인 상태를 저장하지 않아요. 쓸 때마다 직접 로그인해 주세요";
            else this.record("system", "로그인 상태를 안전하게 저장했어요");
          }
          this.data.result = { summary, label: action.result?.label, value: action.result?.value };
          await this.finish("done", null); break;
        }
        if (action.kind === "fail") { await this.finish("failed", action.reason); break; }
        if (action.kind === "ask_human") { this.pause(action.reason, action.message, observation); break; }

        const allowedTexts = prepareFields(this.opts.recipe, this.opts.vault).filter((field) => field.state === "filled").map((field) => field.value);
        const verdict = checkAction(action, { observation, allow: this.opts.allow, allowedTexts, sealed: this.sealedRefs, pouredLogin: this.pouredLoginUrl === observation.url });
        if (verdict.verdict === "ask") {
          this.history.push({ by: "agent", action, outcome: "asked", reason: verdict.why });
          this.pause(verdict.action.reason, verdict.action.message, observation);
          break;
        }
        if (verdict.verdict === "block") {
          this.history.push({ by: "agent", action: scrub(action), outcome: "blocked", reason: verdict.why });
          if (++this.blocked >= this.limits.maxBlocked) { await this.finish("failed", `안전 규칙에 막혀서 멈췄어요: ${verdict.why}`); break; }
          continue;
        }

        // 같은 화면에서 같은 행동만 되풀이하면 멈춘다
        const screen = (observation.elements ?? []).map((item) => `${item.label}@${item.rect.x},${item.rect.y}=${(item.value ?? "").length}`).join(";");
        const signature = `${observation.url}|${JSON.stringify(scrub(action))}|${screen}`;
        this.repeats = signature === this.lastSignature ? this.repeats + 1 : 1;
        this.lastSignature = signature;
        if (this.repeats > this.limits.maxRepeat) { await this.finish("failed", "같은 행동을 되풀이해서 멈췄어요"); break; }

        try { await this.execute(action, observation); }
        catch { await this.finish("failed", "화면을 다루다가 문제가 생겨 멈췄어요"); break; }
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

  private pause(reason: HumanReason, message: string, observation: Observation) {
    this.activeMs += this.now() - this.segmentStart;
    const hasSession = Boolean(this.restored) || this.sealedRefs.some((ref) => ref.kind === "session" && urlAllowed(observation.url, [ref.site]));
    // 손님이 방금 같은 까닭으로 넘겨받았는데 곧바로 다시 넘어왔다 — 화면이 '아직 끝나지 않은 것 같아요'를 보여 준다
    const last = this.history[this.history.length - 1];
    const retry = last?.by === "human" && last.reason === reason;
    this.data.status = "needs_human";
    // 연결하기 작업은 저장을 따로 묻지 않는다(연결이 곧 동의) — 끝날 때 넣는다
    this.data.handoff = { reason, message: message || askMessage(reason), since: this.now(), offerSave: reason === "login" && Boolean(this.opts.sealed) && !this.opts.connect && !hasSession && loginSaveAllowed(observation.url), ...(retry ? { retry: true } : {}) };
    this.record("system", this.data.handoff.message);
  }

  /* ── 본인확인 단계 ── */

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
    const { driver, sealed, recipe } = this.opts, step = recipe.identity;
    if (!step || !sealed || this.opts.connect || this.identity.tried) return "none";
    const ref = this.sealedRefs.find((item) => item.kind === "identity");
    if (!ref) return "none";
    const site = recipe.site?.name ?? "사이트";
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
    this.identity.tried = true;
    this.actions++;
    this.record("agent", `${site}에 본인 정보를 넣는 중이에요`);
    try {
      this.identity.poured = true;
      if (step.provider) { const pick = await this.bring(step.provider, "press"); if (pick && !irreversibleButton(pick)) await driver.click(center(pick).x, center(pick).y); }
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
      this.pause("login", IDENTITY_FALLBACK, observation);
      return "paused";
    }
    this.record("agent", "인증 요청을 보냈어요");
    this.pauseApprove(step, false);
    return "paused";
  }

  /** 손님 차례 — 화면에서 할 일은 없다. 휴대폰 앱에서 승인하고 [인증했어요] */
  private pauseApprove(step: IdentityStep, retry: boolean) {
    this.activeMs += this.now() - this.segmentStart;
    const method = IDENTITY_METHODS[step.method];
    this.data.status = "needs_human";
    this.data.handoff = { reason: "login", message: method.approve, since: this.now(), offerSave: false, approve: { app: method.app }, ...(retry ? { retry: true } : {}) };
    this.record("system", method.approve);
  }

  /** 손님이 [인증했어요]를 눌렀다 — [인증 완료]가 있으면 누르고, 아직 본인확인 화면이면(승인 전) 다시 기다린다 */
  private async resumeApproved(): Promise<RunState> {
    const { driver, recipe } = this.opts, step = recipe.identity!;
    let url = "";
    try { url = await driver.url(); } catch { /* 아래에서 실패 처리 */ }
    if (!urlAllowed(url, this.opts.allow)) { await this.finish("failed", "허용된 사이트 밖으로 나가서 멈췄어요"); return this.state; }
    this.record("human", IDENTITY_APPROVED_STEP);
    this.data.handoff = null;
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
      else { const observation = await this.observe(); this.pause("login", "인증을 확인하지 못했어요. 화면에서 직접 마쳐 주세요", observation); }
      return this.state;
    }
    this.history.push({ by: "engine", did: "identity" });
    await this.pump();
    return this.state;
  }

  private async execute(action: AgentAction, observation: Observation) {
    const { driver } = this.opts;
    switch (action.kind) {
      case "navigate": await driver.goto(action.url); break;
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
          await this.opts.sealed!.use(ref.id, action.part, (plain) => driver.type(plain));
          this.pouredLoginUrl = observation.url;
        }
        break;
      }
      default: break;
    }
  }
}

const center = (el: ScreenElement) => ({ x: Math.round(el.rect.x + el.rect.w / 2), y: Math.round(el.rect.y + el.rect.h / 2) });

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
  if ("note" in action && action.note) return action.note;
  const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused];
  switch (action.kind) {
    case "navigate": return "사이트에 접속했어요";
    case "click": { const el = elementAt(observation.elements, action.x, action.y); return el?.label ? `'${short(el.label)}'을(를) 눌렀어요` : "화면을 눌렀어요"; }
    case "type": return focused?.label ? `'${short(focused.label)}' 칸을 채웠어요` : "칸을 채웠어요";
    case "key": return "키를 눌렀어요";
    case "select": return `'${short(action.option)}'을(를) 골랐어요`;
    case "scroll": return "화면을 내렸어요";
    case "wait": return "화면이 뜨기를 기다렸어요";
    case "use_secret": { const ref = sealed.find((item) => item.id === action.ref); return action.part === "session" ? `저장해 둔 ${ref?.label ?? "로그인"}을(를) 불러왔어요` : `저장해 둔 ${action.part === "username" ? "아이디" : "비밀번호"}를 넣었어요`; }
    default: return "한 걸음 했어요";
  }
}
