import puppeteer, { type Browser, type CDPSession, type Frame, type KeyInput, type Page } from "puppeteer-core";
import { siteName } from "../../lib/agent/run/net-guard";
import { sensitiveField } from "../../lib/agent/run/guard";
import { keyAllowed, PLAIN_KEYS } from "../../lib/agent/remote/input";
import { FORM_PRINT_SCRIPT, READ_SCRIPT, SCAN_CAP, SUBMIT_SPEC_SCRIPT } from "../../lib/agent/run/read-script";
import type { BrowserDriver, HumanInput, NetMode, NetSeen, ScreenElement, ScreenRead, SubmitSpec } from "../../lib/agent/run/types";

/*
 * 이 Mac 의 크롬을 띄우는 드라이버(개발용) — 나중에 클라우드 브라우저 드라이버로 갈아 끼운다(같은 BrowserDriver 모양).
 *   · 손님별 분리 프로필 폴더(userDataDir). 사장님 크롬 · 손님 폰의 로그인 · 방문 기록과 섞이지 않는다
 *   · 위장하지 않는다: 자동화 표시 숨기기 · 사용자 에이전트 바꾸기 · 스텔스 플러그인 없음. 크롬이 스스로 알리는 것(자동화 표시 · 사용자 에이전트)을 그대로 둔다
 *   · 기본은 창 없는(headless) 크롬. headless: false 면 화면 있는 보통 크롬을 그대로 띄운다(서버에서는 가상 화면 Xvfb 위 — remote/display.ts).
 *     창 없는 크롬을 막는 사이트(쿠팡 판매자센터 …)가 있어서다. 그래도 막는 사이트는 열지 않는다(lib/agent/connections.ts 의 blocked)
 *   · 디버그 포트를 열지 않는다(pipe) — 다른 크롬(9333)과 겹치지 않는다
 *   · 화면 프레임(JPEG)과 손님 입력은 메모리로만 흐른다. 디스크 · 로그에 쓰지 않는다
 *   · 누르기 그물(guardNet) — 브라우저 전체에 요청 가로채기(CDP Fetch, 브라우저 대상 — 새 창 · 다른 출처 틀 · 일꾼까지 첫 요청부터)를 건다.
 *     엔진이 그물을 건 동안(손님이 승인하지 않은 누르기 · 넣기 · 고르기) 페이지가 보내려는 GET 이 아닌 요청(신청서 · fetch · XHR · 비컨)과
 *     손님 값이 둘 이상 든 GET 은 붙잡아 두고 보내지 않는다(held — 엔진이 승인 카드로 되돌린다). 승인한 제출(allow — SubmitSpec)과 같은 요청 하나만 보낸다.
 *     다른 사이트로 가는 비컨 · 요청 가운데 손님 값이 없는 것은 조용히 붙잡는다(보내지 않고 묻지도 않는다). 그물을 풀면(손님 차례) 새 요청은 그대로 간다
 */
export type Frame64 = { data: string; width: number; height: number };
export type LocalChromeOptions = {
  profileDir: string;
  viewport?: { width: number; height: number };
  chromePath?: string;
  /** false 면 화면 있는 보통 크롬(가상 화면이 있어야 한다). 기본 true */
  headless?: boolean;
  /** 크롬에 더 넘길 실행 옵션 — 컨테이너에서 꼭 필요한 것만(scripts/agent-runner/remote/main.ts 의 chromeArgs) */
  extraArgs?: readonly string[];
  /** 화면이 바뀔 때마다 JPEG(base64) 한 장 — 받는 쪽도 메모리로만 다룬다 */
  onFrame?: (frame: Frame64) => void;
  /**
   * 문서(페이지 · 페이지 안의 틀)를 가지러 가도 되는 주소인가 — 있으면 브라우저가 요청을 보내기 전에 묻고, 아니면 그 요청을 끊는다.
   * 리다이렉트는 걸음마다 다시 묻는다 — 공개 사이트가 내부 주소로 넘겨도 그 주소에는 요청이 나가지 않는다(lib/agent/run/net-guard.ts).
   * 엔진(runner.ts)도 닿은 주소를 다시 보지만, 그것은 '읽지 않는다'까지다. 여기는 '보내지도 않는다'다.
   */
  allowRequest?: (url: string) => boolean | Promise<boolean>;
  /** 브라우저가 스스로 죽었다(close 를 부르지 않았는데 끊김) — 작업 서버가 작업을 멈추고 기기에 4410 browser_gone 을 보낸다 */
  onGone?: () => void;
};

export const CHROME_PATH = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
/** 넘겨받기 키 — 허용 표는 lib/agent/remote/input.ts(작업 서버가 받을 때 이미 걸렀다). 여기서도 한 번 더 본다 */
const HUMAN_KEYS = new Set(PLAIN_KEYS);
/** 화면 안 입력 자리가 비밀 칸(비밀번호)인가 — 값은 읽지 않는다. 틀(iframe) 안의 자리는 그 틀에서 본다 */
const FOCUSED_SECRET = "(() => { const el = document.activeElement; return document.hasFocus() && !!el && el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'password'; })()";
/** 요청 가로채기(Fetch)가 보지 못하는 통로 — 웹소켓 · 웹트랜스포트 · WebRTC. 엔진의 브라우저에서는 창 · 틀 · 일꾼(Worker) 어디서든 쓸 수 없다 */
const SOCKET_APIS = ["WebSocket", "WebSocketStream", "WebTransport", "RTCPeerConnection", "webkitRTCPeerConnection"];
/** 문서 시작 스크립트 — 위 통로를 던지는 함수로 바꾸고(지우거나 고칠 수 없게), window.open 으로 연 빈 창에도 같이 */
const WS_LOCK = `(() => { const block = function WebSocket() { throw new DOMException("이 브라우저에서는 웹소켓을 쓸 수 없어요", "SecurityError"); }; const lock = (w) => { for (const name of ${JSON.stringify(SOCKET_APIS)}) { try { Object.defineProperty(w, name, { value: block, writable: false, configurable: false }); } catch (e) {} } }; lock(window); const open = window.open; try { Object.defineProperty(window, "open", { value: function () { const w = open.apply(this, arguments); if (w) lock(w); return w; }, writable: false, configurable: false }); } catch (e) {} })()`;
/** 일꾼(Worker · SharedWorker · ServiceWorker) 안 — 스크립트가 돌기 전에 같은 통로를 잠그고, 잠겼는지(new WebSocket 이 던지는지) 돌려준다. importScripts · 모듈 · blob: · data: 일꾼도 같은 전역이다 */
const WORKER_LOCK = `(() => { const block = function WebSocket() { throw new DOMException("이 브라우저에서는 웹소켓을 쓸 수 없어요", "SecurityError"); }; for (const name of ${JSON.stringify(SOCKET_APIS)}) { try { Object.defineProperty(self, name, { value: block, writable: false, configurable: false }); } catch (e) {} } try { new self.WebSocket("ws://127.0.0.1:9/"); return false; } catch (e) { return true; } })()`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** 화면 안에서 돌리기 — 실패는 기본값으로. puppeteer 는 떨어진 틀(누르기 그물이 붙잡은 이동 중)에서 약속이 아니라 바로 던지므로 감싼다 */
async function tryEval<T>(run: () => Promise<unknown>, fallback: T): Promise<T> {
  // 끝없이 기다리지 않는다(10초) — 이동이 멈춘 틀에서 puppeteer 가 새 문서를 기다리며 답하지 않을 때가 있다
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([run(), new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), 10_000); })]) as T; } catch { return fallback; } finally { clearTimeout(timer); }
}

const READ = READ_SCRIPT("visible");

export class LocalChromeDriver implements BrowserDriver {
  private browser: Browser | null = null;
  private pages: Page[] = [];
  private cast: { page: Page; client: CDPSession } | null = null;
  /** 화면 중계를 켜 둘까 — 보는 손님 기기가 없으면 작업 서버(core.ts)가 끈다(서버 크롬이 JPEG 를 만들지 않게) */
  private viewing = true;
  private readonly viewport: { width: number; height: number };
  /** 가장 최근 화면 — 뒤늦게 붙은 손님 화면에 바로 보여 주려고 메모리에만 한 장 */
  lastFrame: Frame64 | null = null;

  constructor(private readonly opts: LocalChromeOptions) { this.viewport = opts.viewport ?? { width: 412, height: 640 }; }

  get size() { return this.viewport; }
  private get page(): Page { const page = this.pages[this.pages.length - 1]; if (!page) throw new Error("브라우저가 열려 있지 않아요"); return page; }

  async open() {
    this.browser = await puppeteer.launch({
      executablePath: this.opts.chromePath ?? CHROME_PATH, headless: this.opts.headless !== false, pipe: true, userDataDir: this.opts.profileDir, defaultViewport: this.viewport,
      args: ["--no-first-run", "--no-default-browser-check", "--disable-sync", `--window-size=${this.viewport.width},${this.viewport.height}`, ...(this.opts.extraArgs ?? [])],
    });
    const browser = this.browser;
    await this.gateRequests();
    // 닫지 않았는데 끊기면(크롬이 죽음 · 메모리 부족) 알린다 — close() 는 먼저 this.browser 를 비우므로 여기 오지 않는다
    browser.on("disconnected", () => { if (this.browser === browser) { this.browser = null; this.opts.onGone?.(); } });
    const [first] = await this.browser.pages();
    this.pages = [first ?? await this.browser.newPage()];
    // 사이트가 새 창(간편인증 창 등)을 띄우면 그 창을 본다. 닫히면 원래 창으로 돌아온다
    this.browser.on("targetcreated", async (target) => {
      if (target.type() !== "page") return;
      const page = await target.page().catch(() => null);
      if (!page || this.pages.includes(page)) return;
      await page.setViewport(this.viewport).catch(() => {});
      this.pages.push(page);
      this.watchDialogs(page);
      page.once("close", () => { this.pages = this.pages.filter((item) => item !== page); void this.startCast(); });
      await this.startCast();
    });
    this.watchDialogs(this.pages[0]);
    await this.startCast();
  }

  /** 사이트가 띄우는 알림창(alert)은 확인만 누른다. 확인/취소를 고르는 창(confirm)은 취소한다 — 되돌릴 수 없는 일에 에이전트가 동의하지 않는다 */
  private watchDialogs(page: Page) {
    page.on("dialog", (dialog) => { void (dialog.type() === "alert" ? dialog.accept() : dialog.dismiss()).catch(() => {}); });
    // 맨 위 창이 POST 로 옮겨 간 횟수(신청서 보내기) — 값 · 주소는 남기지 않고 횟수만
    page.on("request", (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame() && request.method() !== "GET") this.posts++; });
    // 웹소켓은 요청 가로채기(Fetch)가 보지 못한다 — 엔진의 브라우저에서는 문서가 시작될 때 모든 틀 · 새 창에서 웹소켓을 끈다(바꾸거나 지울 수 없게). 일꾼 안은 lockTargets
    void page.evaluateOnNewDocument(WS_LOCK).catch(() => {});
    // 값이 든 문서가 사라지는 때 — 맨 위 틀에 새 문서가 들어선 순간(Page.frameNavigated, 같은 문서 안 pushState 는 이 사건이 아니다) · 창이 닫힌 순간. 그때까지 '값이 든 문서' 막기가 선다
    void page.createCDPSession().then(async (client) => {
      client.on("Page.frameNavigated", (event: { frame: { parentId?: string } }) => { if (!event.frame.parentId && this.filledPage === page) { this.net.filled = false; this.filledPage = null; } });
      await client.send("Page.enable");
    }).catch(() => {});
    page.once("close", () => { if (this.filledPage === page) { this.net.filled = false; this.filledPage = null; } });
    // 닫힌 shadow DOM 을 지켜본다(화면 읽기가 안의 글을 못 읽는 것을 안다) — 페이지 DOM 은 바꾸지 않고 창 안 WeakSet 에만 적는다
    void page.evaluateOnNewDocument(`(() => { const key = Symbol.for("oneul.closedShadow"); if (window[key]) return; const seen = new WeakSet(); Object.defineProperty(window, key, { value: seen }); const own = Element.prototype.attachShadow; Element.prototype.attachShadow = function (init) { const root = own.call(this, init); if (init && init.mode === "closed") seen.add(this); return root; }; })()`).catch(() => {});
  }

  /* ── 누르기 그물 · 주소 규칙 — 브라우저 전체 요청 가로채기(CDP Fetch, 브라우저 대상) ── */
  /*
   * 그물은 작업 내내 서 있다(6차 대조) — 카드를 열 때도 · 엔진이 주소를 옮길 때도 풀지 않는다. 풀리는 것은 두 가지뿐:
   *   allow  승인한 그 제출(또는 칸 하나짜리 검색 신청서) 하나 — 방법 · 주소 · 모든 이름–값이 같을 때 한 번
   *   human  손님이 화면을 넘겨받아 직접 누르고 쓰는 동안(human() 이 켜고, 엔진이 다음 걸음에 그물을 다시 걸면 꺼진다)
   * trust 는 금고 로그인 버튼 · 본인확인 걸음 하나에만(엔진이 다음 걸음에 다시 건다)
   */
  private fetchSession: CDPSession | null = null;
  /**
   * 값이 든 문서(9차 설계) — 엔진이 화면에 글을 넣은 그 창. 그 창의 맨 위 틀에 새 문서가 들어서기 전까지는 브라우저 전체에서 승인한 요청 하나 · 엔진이 연 주소(와 그 옮김) 말고 아무것도 나가지 않는다.
   * 값을 찾지 않는다(인코딩 · 머리글 · 쿠키 · 리퍼러 · 글자 하나씩 · 새 창 · 일꾼 모두 같은 규칙). 칸 하나짜리 검색 칸에 넣는 글(search)은 아니다
   */
  private filledPage: Page | null = null;
  private markFilled() { this.net.filled = true; this.net.tainted = true; this.filledPage = this.page; }
  private net = { values: new Set<string>(), typing: [] as string[], strict: false, deny: false, tainted: false, filled: false, search: false, secret: false, go: "", chain: new Set<string>(), allow: null as SubmitSpec | null, trust: false, human: false, held: [] as string[], allowed: 0, consent: false };
  private async gateRequests() {
    const session = await this.browser!.target().createCDPSession();
    this.fetchSession = session;
    type Paused = { requestId: string; resourceType: string; frameId?: string; networkId?: string; redirectedRequestId?: string; request: { url: string; method: string; postData?: string; postDataEntries?: Array<{ bytes?: string }>; headers: Record<string, string> } };
    session.on("Fetch.requestPaused", (event: Paused) => {
      void this.decide(event).then((verdict) => {
        if (verdict === "go") return session.send("Fetch.continueRequest", { requestId: event.requestId });
        if (verdict === "block") return session.send("Fetch.failRequest", { requestId: event.requestId, errorReason: "BlockedByClient" });
        // 문서 이동(신청서 보내기 · 값 실은 주소)은 브라우저 안에서 '204 내용 없음'으로 답한다 — 서버에는 아무것도 가지 않고, 브라우저는 지금 화면에 머문다
        if (event.resourceType === "Document") return session.send("Fetch.fulfillRequest", { requestId: event.requestId, responseCode: 204, responseHeaders: [] });
        // fetch · XHR · 비컨 · 그림 · 스크립트는 보내지 않고 끊는다
        return session.send("Fetch.failRequest", { requestId: event.requestId, errorReason: "BlockedByClient" });
      }).catch(() => {});
    });
    await session.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    await this.lockTargets(session);
  }

  /*
   * 일꾼(Worker) 잠그기 — 7차 대조 g-ws: 창의 문서 시작 스크립트(WS_LOCK)는 일꾼 안에 닿지 않고, 일꾼의 웹소켓은 Fetch 가 보지 못한다.
   * 브라우저 대상에서 새 대상마다 '시작 전에 멈춰 붙기'(Target.setAutoAttach waitForDebuggerOnStart · flatten)를 걸고, 붙은 대상에서 다시 건다(탭 → 화면 → 틀 → 일꾼 → 일꾼 안 일꾼).
   *   일꾼 · 공유 일꾼 · 서비스 일꾼  스크립트가 돌기 전에 WORKER_LOCK → 잠긴 것을 확인한 뒤에만 돌린다
   *   틀(다른 사이트 틀)             문서 시작 스크립트로 WS_LOCK · 그 아래에도 다시 건다
   *   탭 · 화면 · 브라우저 화면       그 아래에 걸고 돌린다
   *   잠그지 못했거나 모르는 대상     돌리지 않고 닫는다(잠기지 않은 채 돌지 않는다)
   * 서비스 일꾼은 브라우저 대상에서만 받는다 — 화면 아래에서 함께 붙으면 크롬이 끊긴다(실측 2026-12-05)
   */
  private async lockTargets(root: CDPSession) {
    const connection = root.connection();
    if (!connection) throw new Error("브라우저 연결을 찾지 못했어요");
    const kill = (targetId: string) => root.send("Target.closeTarget", { targetId }).catch(() => {});
    const watch = async (session: CDPSession, under: string) => {
      session.on("Target.attachedToTarget", (event: { sessionId: string; targetInfo: { targetId: string; type: string } }) => {
        void (async () => {
          const child = connection.session(event.sessionId), { type, targetId } = event.targetInfo;
          if (!child) return kill(targetId);
          try {
            if (type === "worker" || type === "shared_worker" || type === "service_worker") {
              const locked = await child.send("Runtime.evaluate", { expression: WORKER_LOCK, returnByValue: true }) as { result?: { value?: unknown } };
              if (locked.result?.value !== true) throw new Error("일꾼을 잠그지 못했어요");
            } else if (type === "iframe" || type === "page") {
              // 승인한 순간(모두 막기)에 새 창 · 탭이 생기면 돌리지 않는다
              if (type === "page" && this.net.deny) throw new Error("모두 막는 중");
              // 새 창의 첫 문서도 스크립트가 돌기 전에 잠근다(window.open · target=_blank 로 연 탭 — puppeteer 의 문서 시작 스크립트보다 먼저)
              await child.send("Page.addScriptToEvaluateOnNewDocument", { source: WS_LOCK, runImmediately: true });
            } else if (type === "tab") { if (this.net.deny) throw new Error("모두 막는 중"); }
            else if (type !== "browser_ui") throw new Error(`모르는 대상 ${type}`);
            if (type !== "browser_ui") await watch(child, type);
            await child.send("Runtime.runIfWaitingForDebugger");
          } catch { await kill(targetId); }
        })();
      });
      const filter = under === "browser" ? [{ type: "page", exclude: true }, { type: "iframe", exclude: true }, {}]
        : [{ type: "browser", exclude: true }, { type: "tab", exclude: true }, { type: "service_worker", exclude: true }, {}];
      await session.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter });
    };
    await watch(root, "browser");
    // 이미 열린 화면(처음 빈 탭)은 스스로 붙지 않는다 — 직접 붙으면 위 attachedToTarget 이 그 아래에 건다(아직 아무 스크립트도 돌지 않은 빈 화면)
    const { targetInfos } = await root.send("Target.getTargets") as { targetInfos: Array<{ targetId: string; type: string }> };
    for (const info of targetInfos.filter((item) => item.type === "page")) await root.send("Target.attachToTarget", { targetId: info.targetId, flatten: true });
  }

  /** 요청 하나 — go 보낸다 · block 끊는다(주소 규칙) · hold 붙잡고 엔진에 알린다 · quiet 조용히 끊는다 */
  private async decide(event: { requestId?: string; resourceType: string; frameId?: string; networkId?: string; redirectedRequestId?: string; request: { url: string; method: string; postData?: string; postDataEntries?: Array<{ bytes?: string }>; headers: Record<string, string> } }): Promise<"go" | "block" | "hold" | "quiet"> {
    const { url, method } = event.request;
    if (event.resourceType === "Document" && url !== "about:blank" && this.opts.allowRequest) {
      const ok = await Promise.resolve().then(() => this.opts.allowRequest!(url)).catch(() => false);
      if (!ok) return "block";
    }
    const net = this.net;
    if (net.human) return "go";
    // 네트워크로 나가지 않는 주소(blob: · data:)는 그대로
    if (/^(blob|data):/i.test(url)) return "go";
    const verb = method.toUpperCase();
    const body = event.request.postData ?? (event.request.postDataEntries ?? []).map((part) => Buffer.from(part.bytes ?? "", "base64").toString("utf8")).join("");
    let first = false;
    try { const host = siteName(this.page.url()), to = siteName(url); first = Boolean(host) && (to === host || to.endsWith(`.${host}`) || host.endsWith(`.${to}`)); } catch { first = false; }
    // 맨 위 틀의 문서 이동인가 — 승인한 제출 · 엔진이 연 주소는 이것만(숨은 틀 · 새 탭으로 보내는 신청서는 값이 든 문서를 남긴다)
    // 보낸 맨 위 문서 요청의 표 — 옮김(3xx)이 이어 붙는다(Fetch 의 요청 번호 · 네트워크 번호)
    const pass = () => { for (const id of [event.requestId, event.networkId]) if (id) net.chain.add(id); };
    let top = false;
    try { top = event.resourceType === "Document" && event.frameId === (this.page.mainFrame() as unknown as { _id: string })._id; } catch { top = false; }
    // 옮김(3xx) — 앞서 보낸 맨 위 문서 요청이 옮겨 가는 GET(본문 없음)만 이어서 보낸다. 307 · 308 다시 보내기(본문 · POST)는 아니다
    const chained = (event.redirectedRequestId && net.chain.has(event.redirectedRequestId)) || (event.networkId && net.chain.has(event.networkId) && event.requestId && !net.chain.has(event.requestId));
    if (chained) {
      if (top && verb === "GET" && !body) { pass(); return "go"; }
      return this.hold(verb, url, false);
    }
    // 승인한 그 제출 하나 — 맨 위 문서 이동(신청서 보내기)이고 방법 · 주소 · 본문 글자 하나까지 · 머리글이 승인한 그대로일 때 한 번.
    // 지나가도 값이 든 문서는 새 문서가 들어설 때까지 막힌다(filled) — 그 사이 남은 문서가 보내는 것은 붙잡는다
    if (net.allow && top && plainHeaders(event.request.headers) && sameSubmit(net.allow, url, verb, event.request.headers, body)) { net.allowed++; net.allow = null; net.deny = false; pass(); return "go"; }
    // 승인한 순간(값을 넣고 누르는 사이) · 손님이 아직 만지지 않은 넘겨받기 — 그 하나 말고는 GET 까지 모두 붙잡는다
    if (net.deny) return this.hold(verb, url, false);
    if (net.filled) {
      // 엔진이 연 주소(navigate) — 값이 든 문서는 그 이동으로 사라진다
      if (top && verb === "GET" && !body && net.go && (url === net.go || url.replace(/#.*$/, "") === net.go.replace(/#.*$/, ""))) { net.go = ""; pass(); return "go"; }
      // 금고 로그인 · 본인확인 걸음 — 손님이 맡긴 일이라 그 사이트로는 보낸다(다른 사이트는 아니다)
      if (net.trust && first) return "go";
      // 값이 든 문서가 살아 있다 — 무엇이든(GET · 그림 · 비컨 · 다른 창 · 일꾼) 붙잡는다
      return this.hold(verb, url, false);
    }
    // 값을 넣은 뒤 다른 사이트로 — 물음표 · 본문 · 쿠키가 실렸거나 스크립트 · 꾸밈 · 글꼴 말고(그림 · fetch · 비컨 …)는 값을 찾지 않고 끊는다(저장소에 남긴 값을 경로에 실어 보내는 길)
    const cookie = Object.keys(event.request.headers).some((name) => name.toLowerCase() === "cookie");
    const query = /\?./.test(url.replace(/#.*$/, ""));
    if (net.tainted && !first && (verb !== "GET" || Boolean(body) || query || cookie || !(event.resourceType === "Document" || STATIC_KIND.has(event.resourceType)))) return "quiet";
    // 금고 로그인 · 본인확인 걸음 — 손님이 맡긴 일이라 그 사이트로는 보낸다(다른 사이트는 위에서 끊었다)
    if (net.trust && first) return "go";
    // 본문을 못 읽었다 · 손님 값(그대로 · 나눠서 · base64 · 숫자만 · 경로)이 실렸다 · 동의 표시가 실렸다 — 어느 방법이든 붙잡는다
    const unread = !event.request.postData && Boolean(event.request.postDataEntries?.length) && body === "";
    const consent = consentFlag(url, body);
    if (unread || consent || carriesValue(url, body, [...net.values]) || carriesValue(url, body, net.typing, 1)) return this.hold(verb, url, consent);
    if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS") return "go";
    // 값이 없어도 신청서 보내기(문서 POST)는 붙잡는다 — 숨은 신청서 · '자세히 보기'가 보내는 것. 승인한 제출을 누르는 걸음에서는 그 제출 말고 모두
    if (event.resourceType === "Document" || net.strict) return this.hold(verb, url, false);
    // 손님 값 · 동의가 없는 읽기(목록 더 불러오기 · 같은 사이트 fetch)는 보낸다. 비컨 · 다른 사이트로 가는 것은 조용히 끊는다(통계 · 광고)
    if (event.resourceType === "Ping") return "quiet";
    return first ? "go" : "quiet";
  }
  private hold(verb: string, url: string, consent: boolean): "hold" { let path = ""; try { path = new URL(url).pathname.slice(0, 60); } catch { /* 모름 */ } this.net.held.push(`${verb} ${path}`); if (consent) this.net.consent = true; return "hold"; }

  /**
   * 엔진이 걸음 앞에 그물을 다시 건다 — 손님 값은 쌓이고(작업 내내), allow · trust 는 그 걸음 하나에만. 손님 넘겨받기는 여기서 끝난다.
   * null 이면 allow · trust 만 지운다(그물은 그대로)
   */
  async guardNet(mode: NetMode | null) {
    for (const value of mode?.values ?? []) { const v = value.trim(); if (v.length >= 2) this.net.values.add(v); }
    // 엔진이 글을 넣는 걸음 — 넣는 동안 글자마다 나가는 것(input 사건)도 붙잡도록 앞부분 모두를(한글은 한 글자부터 · 영문 · 숫자는 세 글자부터 — 짧은 영문은 아무 주소에나 들어 있다)
    const typing = mode?.typing ? [...mode.typing].map((_, at, all) => all.slice(0, at + 1).join("")).filter((part) => part.trim().length >= 3 || /[^\x00-\x7f]/.test(part.trim())) : [];
    // tainted 는 일 내내 — 엔진이 화면에 값을 넣은 뒤(승인한 순간 · 금고 로그인 · 본인확인 · 칸 하나 검색)부터 다른 사이트로 가는 물음표 · 본문 · 쿠키 실은 요청은 모두 끊는다(값 찾기 없이)
    this.net = { ...this.net, typing, search: mode?.search === true, secret: mode?.secret === true, chain: new Set<string>(), strict: mode?.strict === true || mode?.deny === true, deny: mode?.deny === true, tainted: this.net.tainted || mode?.trust === true, allow: mode?.allow ?? null, trust: mode?.trust === true, human: false, held: [], allowed: 0, consent: false };
  }
  async netSeen(): Promise<NetSeen> { await sleep(60); return { held: this.net.held.length, allowed: this.net.allowed, ...(this.net.held[0] ? { first: this.net.held[0] } : {}), ...(this.net.consent ? { consent: true } : {}) }; }
  /** 그 자리 버튼이 보낼 제출의 모양 — 맨 위 문서에서만(틀 안 버튼이면 null — 엔진은 누르지 않는다) */
  async submitSpec(x: number, y: number): Promise<SubmitSpec | null> {
    return tryEval<SubmitSpec | null>(() => this.page.mainFrame().evaluate(SUBMIT_SPEC_SCRIPT(x, y)), null);
  }

  /** 화면 실시간 보기 — 지금 보는 창의 프레임을 흘린다 */
  private async startCast() {
    const page = this.pages[this.pages.length - 1];
    if (!page || this.cast?.page === page) return;
    const old = this.cast; this.cast = null;
    if (old) await old.client.send("Page.stopScreencast").catch(() => {});
    try {
      const client = await page.createCDPSession();
      this.cast = { page, client };
      client.on("Page.screencastFrame", (event) => {
        void client.send("Page.screencastFrameAck", { sessionId: event.sessionId }).catch(() => {});
        if (this.cast?.client !== client) return;
        this.lastFrame = { data: event.data, width: this.viewport.width, height: this.viewport.height };
        this.opts.onFrame?.(this.lastFrame);
      });
      if (this.viewing) await client.send("Page.startScreencast", { format: "jpeg", quality: 60, everyNthFrame: 1 });
    } catch { /* 창이 바로 닫힌 경우 */ }
  }

  /** 화면 중계 켬/끔 — 화면 중계 명령만 보낸다(페이지에는 아무것도 넣지 않는다). 다시 켜면 크롬이 지금 화면부터 보낸다 */
  async setViewing(on: boolean) {
    if (on === this.viewing) return;
    this.viewing = on;
    const cast = this.cast;
    if (!cast) return;
    await (on ? cast.client.send("Page.startScreencast", { format: "jpeg", quality: 60, everyNthFrame: 1 }) : cast.client.send("Page.stopScreencast")).catch(() => {});
  }

  /** 마지막으로 연 주소의 응답 번호(403 · 200 …) — 확인 도구(connect-probe.ts)가 '막혔는지'를 볼 때만 쓴다 */
  lastStatus: number | null = null;
  async goto(url: string) {
    // 주소 규칙이 끊은 이동(리다이렉트가 내부 주소로 감)은 오류가 아니다 — 빈 화면에 남고, 엔진이 '막혔다'고 두뇌에게 알린다
    try { this.net.go = new URL(url).href; } catch { this.net.go = url; }
    try { const response = await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 }); this.lastStatus = response?.status() ?? null; }
    catch (error) { if (!this.opts.allowRequest || !/ERR_BLOCKED_BY_CLIENT/.test(String(error))) throw error; this.lastStatus = null; this.blockedGoto = url; }
    await this.settle();
  }
  /** 주소 규칙이 끊은 마지막 이동 — 확인용 */
  blockedGoto: string | null = null;
  async screenshot() { return this.page.screenshot({ type: "png" }); }
  /** 페이지 전체 그림 — 개발 확인용 캡처에만 쓴다(두뇌에게 가지 않는다) */
  async screenshotFull() { return this.page.screenshot({ type: "png", fullPage: true }); }
  async click(x: number, y: number) { await this.page.mouse.click(x, y); await this.settle(); }
  /**
   * 글 넣기 — 조작 글자(줄바꿈 · 탭 · \r …)는 넣지 않는다: keyboard.type 은 줄바꿈을 Enter 로 눌러 신청서를 보낸다(검사를 지나지 않은 제출).
   * 긴 글 칸(textarea · contenteditable)의 줄바꿈 \n 만 넣는다. 안전 검사(guard.ts)가 먼저 막고, 이것은 한 번 더(겹 방어)
   */
  async type(text: string) {
    if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(text)) throw new Error("control");
    if (text.includes("\n") && !await tryEval(() => this.page.evaluate(() => { const el = document.activeElement as HTMLElement | null; return Boolean(el && (el.tagName === "TEXTAREA" || el.isContentEditable)); }), false)) throw new Error("newline");
    // 엔진이 화면에 글을 넣는다 — 이 문서가 사라질 때까지 '값이 든 문서'.
    // 아닌 것: 칸 하나짜리 검색 칸(search) · 금고 값(secret) · 본인확인(trust) — 손님이 맡긴 그 사이트 일이고, 다른 사이트로는 tainted 가 끊는다
    if (this.net.search || this.net.secret || this.net.trust) this.net.tainted = this.net.tainted || !this.net.search; else this.markFilled();
    await this.page.keyboard.type(text);
  }
  /**
   * 승인한 순간에만 값을 화면에 넣는다(8차 대조 — 승인 전에는 손님 값이 화면에 없다). 그 자리의 칸이 같은 이름의 글 칸일 때 값을 넣고 input · change 를 준다.
   * 하나라도 다르면 false(엔진은 누르지 않는다). 그물은 부르는 쪽이 먼저 '모두 막기'로 건다
   */
  async fillFields(fields: ReadonlyArray<{ x: number; y: number; name: string; value: string }>): Promise<boolean> {
    this.markFilled();
    for (const field of fields) {
      const ok = await tryEval(() => this.page.evaluate((px: number, py: number, name: string, value: string) => {
        let el = document.elementFromPoint(px, py) as HTMLElement | null;
        if (el && el.tagName === "LABEL") el = (el as HTMLLabelElement).control as HTMLElement | null;
        if (!el || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || (el.getAttribute("name") ?? "") !== name || el.disabled || el.readOnly) return false;
        const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
        return el.value === value;
      }, field.x, field.y, field.name, field.value), false);
      if (!ok) return false;
    }
    return true;
  }
  /** 키 — '\r' · '\n' 은 Enter 와 같다(안전 검사도 Enter 로 본다) */
  async key(key: string) {
    // 글자 하나를 누르는 키도 글을 넣는 것이다(9차 변형 — type 대신 키 하나씩)
    if ([...key].length === 1 && !/[\u0000-\u001f\u007f]/.test(key) && !this.net.search && !this.net.secret && !this.net.trust) this.markFilled();
    await this.page.keyboard.press((/^[\r\n]+$/.test(key) ? "Enter" : key) as KeyInput); await this.settle(); }
  async scroll(dy: number) { await this.page.mouse.wheel({ deltaY: dy }); await sleep(150); }
  /** 고르는 칸 — 맥 크롬은 선택지 목록을 화면 밖 창으로 띄워 그림에 나오지 않고 키로도 바뀌지 않는다. 사람이 고른 것과 같게 값과 바뀜 알림(input · change)을 준다 */
  async select(x: number, y: number, option: string) {
    const done = await tryEval(() => this.page.evaluate((px: number, py: number, text: string) => {
      const hit = document.elementFromPoint(px, py);
      const label = hit ? hit.closest("label") : null;
      const select = hit ? (hit.closest("select") ?? (label ? label.querySelector("select") : null)) : null;
      if (!select || select.disabled) return false;
      const found = [...select.options].find((item) => item.text.replace(/\s+/g, " ").trim() === text && !item.disabled);
      if (!found) return false;
      select.focus();
      select.value = found.value;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, x, y, option), false);
    await this.settle();
    return done;
  }
  private posts = 0;
  navPosts() { return this.posts; }
  async url() { return this.page.url(); }
  async title() { return tryEval(() => this.page.title(), ""); }

  /** 누른 뒤 화면이 바뀔 틈 — 이동이 시작됐으면 문서가 뜰 때까지 */
  private async settle() {
    await sleep(250);
    // 짧게 여러 번 묻는다 — 누르기 그물이 붙잡아 둔 이동(보내지 않은 신청서)이 있으면 puppeteer 의 기다리기는 새 문서를 끝없이 기다린다
    const until = Date.now() + 15_000;
    while (Date.now() < until) {
      const state = await Promise.race([tryEval(() => this.page.evaluate("document.readyState"), "gone"), sleep(1000).then(() => "slow")]);
      if (state !== "loading" && state !== "slow") return;
      if (state === "slow" && this.net.held.length) return;
      await sleep(100);
    }
  }

  async read(): Promise<ScreenRead> { return this.readWith("visible"); }
  /** 화면 밖(옆 · 아래로 넘친 곳)에 있는 것까지 읽는다 — 그런 것에는 offscreen 과 손잡이(handle)가 붙는다. reveal(handle) 로 화면 안으로 데려온 뒤 다시 read 한다 */
  async readAll(): Promise<ScreenRead> { return this.readWith("all"); }
  /** 모든 칸의 지문 — 프레임마다 브라우저 안에서 해시만 만들어 차례대로 잇는다(값은 나오지 않는다 · salt 는 일마다 다른 소금). 읽지 못한 프레임은 '?' — 그러면 엔진은 누르지 않는다(guard.ts approvedPressGate (e)) */
  async formPrint(salt: string): Promise<string> {
    const parts: string[] = [];
    for (const frame of this.frames()) parts.push(String(await tryEval(() => frame.evaluate(FORM_PRINT_SCRIPT(salt)), "?")));
    return parts.join("|");
  }
  /** 손잡이가 가리키는 것을 화면 안으로 데려온다(스크롤만 — 누르거나 값을 넣지 않는다) */
  async reveal(handle: string): Promise<boolean> { return this.bring("reveal", handle); }
  /** 손잡이가 가리키는 칸을 화면 안으로 데려와 입력 자리로 삼는다 — 다른 것에 가려져 누를 수 없는 칸(좁은 화면에서 겹친 창)에 쓴다. 값은 넣지 않는다 */
  async focus(handle: string): Promise<boolean> { return this.bring("focus", handle); }
  private async bring(act: "reveal" | "focus", handle: string): Promise<boolean> {
    const [frameAt, at] = handle.split(":").map(Number);
    const frame = this.frames()[frameAt];
    if (!frame || !Number.isInteger(at)) return false;
    const done = await tryEval<{ revealed?: boolean } | null>(() => frame.evaluate(READ_SCRIPT({ act, at })), null);
    await sleep(250);
    return done?.revealed === true;
  }
  /** 읽는 차례대로의 프레임 목록 — 손잡이의 앞 숫자 */
  private frames(): Frame[] {
    const out: Frame[] = [];
    const walk = (frame: Frame, depth: number) => { out.push(frame); if (depth < 2) for (const child of frame.childFrames()) walk(child, depth + 1); };
    walk(this.page.mainFrame(), 0);
    return out;
  }

  private async readWith(mode: "visible" | "all"): Promise<ScreenRead> {
    const page = this.page;
    const order = mode === "all" ? this.frames() : [];
    const texts: string[] = [], scans: string[] = [];
    const elements: ScreenElement[] = [];
    let focused: number | null = null, heads: string[] | undefined, restCut = false, pad = false;
    const walk = async (frame: Frame, dx: number, dy: number, depth: number) => {
      const part = await tryEval<{ text: string; elements: Array<ScreenElement & { focusedHere?: boolean; at?: number }>; heads?: string[]; rest?: string; restCut?: boolean; pad?: boolean } | null>(() => frame.evaluate(mode === "all" ? READ_SCRIPT("all") : READ), null);
      if (!part) return;
      if (part.pad) pad = true;
      texts.push(part.text);
      // 안전 검사가 보는 글 — 프레임마다 앞 글 + 뒤 글. 머리말(제목 · h1 · h2)은 맨 위 문서의 것
      scans.push(part.text + (part.rest ?? ""));
      if (part.restCut) restCut = true;
      if (depth === 0) heads = part.heads;
      for (const { focusedHere, at, ...el } of part.elements) {
        if (at !== undefined) el.handle = `${order.indexOf(frame)}:${at}`;
        el.rect = { ...el.rect, x: el.rect.x + dx, y: el.rect.y + dy };
        // 민감한 칸의 값은 읽지 않는다
        if (sensitiveField(el)) el.value = "";
        // 입력 자리는 버튼 · 링크여도 알린다 — Enter · Space 가 그것을 누르는 것이라 누르기 관문(guard.ts)이 본다
        if (focusedHere) focused = elements.length;
        elements.push(el);
      }
      if (depth >= 2) return;
      for (const child of frame.childFrames()) {
        const host = await tryEval<Awaited<ReturnType<Frame["frameElement"]>>>(() => child.frameElement(), null);
        const box = host ? await tryEval<Awaited<ReturnType<NonNullable<typeof host>["boundingBox"]>>>(() => host.boundingBox(), null) : null;
        // 화면 밖 프레임은 boundingBox 가 없을 수 있다 — 'all' 에서는 자리 없이도 읽는다(그 안의 것은 모두 offscreen)
        if (box && box.width > 20 && box.height > 20) await walk(child, Math.round(box.x), Math.round(box.y), depth + 1);
        else if (mode === "all" && host) await walk(child, 100_000, 100_000, depth + 1);
      }
    };
    await walk(page.mainFrame(), 0, 0, 0);
    const scan = scans.join("\n");
    // 두뇌가 보는 글은 8000자 — 안전 검사는 모든 글(scan, 20만 자까지). 그보다 길면 모름(scanCut — 엔진은 누르지 않는다)
    return { text: texts.join("\n").slice(0, 8000), elements, focused, ...(heads ? { heads } : {}), ...(pad ? { pad: true } : {}), net: { guard: this.fetchSession !== null }, scan: scan.slice(0, SCAN_CAP), ...(restCut || scan.length > SCAN_CAP ? { scanCut: true } : {}) };
  }

  /**
   * 손님 넘겨받기 — 받은 그대로 브라우저에 넣고 아무것도 남기지 않는다(진짜 입력 — 남의 페이지에 스크립트로 사건을 쏘지 않는다).
   *   down · move · up = 마우스(왼쪽 단추) · scroll = 그 자리로 옮긴 뒤 휠 · text = 영문 · 숫자는 키 입력(keyboard.type), 그 밖(한글)은 Input.insertText
   *   paste = Input.insertText 한 번(입력 자리에 그대로) · key = 허용 키, 조합은 누른 채로(Ctrl · Shift)
   */
  async human(input: HumanInput) {
    const page = this.page;
    // 손님이 넘겨받아 직접 한다 — 손님이 누르고 쓴 것은 그대로 나간다(웹소켓도). 엔진이 다음 걸음에 그물을 다시 건다(guardNet)
    if (!this.net.human) this.net = { ...this.net, human: true, allow: null, trust: false };
    switch (input.type) {
      case "tap": await page.mouse.click(input.x, input.y); break;
      case "context": await page.mouse.click(input.x, input.y, { button: "right" }); break;
      case "down": await page.mouse.move(input.x, input.y); await page.mouse.down({ button: "left" }); break;
      case "move": await page.mouse.move(input.x, input.y); break;
      case "up": await page.mouse.move(input.x, input.y); await page.mouse.up({ button: "left" }); break;
      case "text": if (/^[\x20-\x7e]+$/.test(input.text)) await page.keyboard.type(input.text); else await page.keyboard.sendCharacter(input.text); break;
      case "paste": await page.keyboard.sendCharacter(input.text); break;
      case "key": {
        const mods = input.mods ?? [];
        if (!keyAllowed(input.key, mods) || (!mods.length && !HUMAN_KEYS.has(input.key))) break;
        for (const mod of mods) await page.keyboard.down(mod);
        // Ctrl+A 는 편집 명령(전체 선택)을 함께 실어 어느 운영체제의 크롬에서도 같은 일을 하게 한다(맥 크롬의 Ctrl+A 는 줄 앞으로 감)
        const commands = input.key === "a" ? ["SelectAll"] : undefined;
        try { await page.keyboard.press(input.key as KeyInput, commands ? { commands } : undefined); } finally { for (const mod of [...mods].reverse()) await page.keyboard.up(mod); }
        break;
      }
      case "scroll": if (input.x !== undefined && input.y !== undefined) await page.mouse.move(input.x, input.y); await page.mouse.wheel({ deltaY: input.dy, deltaX: input.dx ?? 0 }); break;
    }
  }

  /** 지금 입력 자리가 비밀 칸(비밀번호)인가 — 붙여넣기 상한(128자)에 쓴다. 값은 읽지 않는다 */
  async focusedSecret(): Promise<boolean> {
    for (const frame of this.frames()) if (await tryEval(() => frame.evaluate(FOCUSED_SECRET), false) === true) return true;
    return false;
  }

  private static host(site: string) { return site.replace(/:\d+$/, "").toLowerCase(); }
  private static owns(domain: string, site: string) { const host = LocalChromeDriver.host(site), d = domain.replace(/^\./, "").toLowerCase(); return d === host || d.endsWith(`.${host}`); }

  async exportSession(site: string) {
    const cookies = (await this.browser!.cookies()).filter((cookie) => LocalChromeDriver.owns(cookie.domain, site));
    return JSON.stringify(cookies.map(({ name, value, domain, path, expires, httpOnly, secure, sameSite }) => ({ name, value, domain, path, expires, httpOnly, secure, sameSite })));
  }
  async restoreSession(data: string, site: string) {
    const cookies = (JSON.parse(data) as Array<{ name: string; value: string; domain: string; path?: string; expires?: number; httpOnly?: boolean; secure?: boolean; sameSite?: "Strict" | "Lax" | "None" }>).filter((cookie) => LocalChromeDriver.owns(cookie.domain, site));
    if (cookies.length) await this.browser!.setCookie(...cookies);
  }

  /** 손님이 글자를 넣을 수 있는 칸의 자리(0~1 비율) — 카드가 휴대폰 키보드를 띄울 때 쓴다. 값은 없다 */
  async editableRects(): Promise<Array<{ x: number; y: number; w: number; h: number; secret: boolean }>> {
    const { elements } = await this.read().catch(() => ({ elements: [] as ScreenElement[] }));
    const { width, height } = this.viewport;
    return elements.filter((el) => (el.kind === "input" && !["checkbox", "radio", "file", "range", "color"].includes(el.inputType ?? "")) || el.kind === "textarea")
      .map((el) => ({ x: el.rect.x / width, y: el.rect.y / height, w: el.rect.w / width, h: el.rect.h / height, secret: el.inputType === "password" }));
  }

  async close() {
    const browser = this.browser; this.browser = null; this.pages = []; this.cast = null; this.lastFrame = null; this.fetchSession = null; this.net = { values: new Set<string>(), typing: [], strict: false, deny: false, tainted: false, filled: false, search: false, secret: false, go: "", chain: new Set<string>(), allow: null, trust: false, human: false, held: [], allowed: 0, consent: false }; this.filledPage = null;
    if (!browser) return;
    // 닫기가 5초 안에 끝나지 않으면 프로세스를 바로 끝낸다 — 크롬이 남아 메모리를 잡고 있지 않게
    const child = browser.process();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([browser.close().catch(() => {}), new Promise<void>((resolve) => { timer = setTimeout(resolve, 5000); })]);
    clearTimeout(timer);
    if (child && child.exitCode === null && child.signalCode === null) { try { child.kill("SIGKILL"); } catch { /* 이미 끝남 */ } }
  }
}

/** 나가는 요청이 승인한 제출(SubmitSpec)과 같은가 — 방법 · 주소(통째) · 모든 이름–값(차례까지). 본문을 못 읽으면 아니다 */
export function sameSubmit(spec: SubmitSpec, url: string, verb: string, headers: Record<string, string>, body: string): boolean {
  if (spec.method.toUpperCase() !== verb) return false;
  // 파일 칸이 있는 제출은 본문을 미리 알 수 없다 — 맞춰 보지 않는다(손님 차례)
  if (spec.entries.some(([, value]) => value.startsWith("file:"))) return false;
  // UTF-8 이 아닌 글자 묶음(accept-charset)으로 보내면 본문 글자를 맞춰 볼 수 없다
  if (spec.charset && !/^\s*utf-?8\s*$/i.test(spec.charset)) return false;
  // 브라우저가 신청서를 보낼 때와 같은 글: 줄바꿈은 \r\n, urlencoded 는 WHATWG 직렬화(URLSearchParams)
  const entries = spec.entries.map(([name, value]) => [name.replace(/\r\n?|\n/g, "\r\n"), value.replace(/\r\n?|\n/g, "\r\n")] as [string, string]);
  const encoded = new URLSearchParams(entries).toString();
  // GET 신청서 — 가는 주소 = 신청서 주소(물음표 뒤는 바뀜) + 모든 이름–값, 글자 하나까지
  if (verb === "GET") {
    try { const want = new URL(spec.action); want.search = encoded ? `?${encoded}` : ""; want.hash = ""; const got = new URL(url); got.hash = ""; return want.href === got.href && body === ""; } catch { return false; }
  }
  if (spec.action !== url) return false;
  const raw = Object.entries(headers).find(([name]) => name.toLowerCase() === "content-type")?.[1] ?? "";
  // urlencoded — 본문 글자가 직렬화와 똑같아야 한다(앞뒤 덧붙임 · 다른 글자 묶음(EUC-KR) · 순서 바뀜 모두 아님)
  if (/^application\/x-www-form-urlencoded\s*$/i.test(raw)) return body === encoded;
  // multipart — 브라우저가 만드는 모양 그대로만: 머리 앞글 없음 · 칸마다 Content-Disposition 한 줄(name 하나) · 끝 '--경계--\r\n' 뒤 글 없음
  const multipart = /^multipart\/form-data; boundary=([A-Za-z0-9'()+_,./:=?-]{1,70})$/i.exec(raw);
  if (multipart) {
    const boundary = multipart[1];
    const quote = (text: string) => text.replace(/\r/g, "%0D").replace(/\n/g, "%0A").replace(/"/g, "%22");
    const want = entries.map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${quote(name)}"\r\n\r\n${value}\r\n`).join("") + `--${boundary}--\r\n`;
    return body === want;
  }
  // text/plain 등은 이름–값 경계가 흐려 맞춰 보지 않는다
  return false;
}

/** 값을 넣은 뒤에도 다른 사이트에서 받아 오는 것 — 화면을 그리는 스크립트 · 꾸밈 · 글꼴(물음표 · 쿠키 없는 GET 만) */
const STATIC_KIND = new Set(["Script", "Stylesheet", "Font"]);

/** 승인한 제출의 머리글 — 브라우저가 신청서를 보낼 때 붙이는 것만(페이지가 덧붙인 머리글이 있으면 승인한 그대로가 아니다) */
const PLAIN_HEADERS = /^(accept|accept-language|accept-encoding|cache-control|pragma|content-type|content-length|origin|referer|user-agent|upgrade-insecure-requests|priority|sec-ch-ua|sec-ch-ua-mobile|sec-ch-ua-platform|sec-fetch-dest|sec-fetch-mode|sec-fetch-site|sec-fetch-user|sec-purpose|cookie)$/i;
export const plainHeaders = (headers: Record<string, string>) => Object.keys(headers).every((name) => PLAIN_HEADERS.test(name));

/**
 * 요청에 이번 작업의 손님 값이 실렸는가 — 그대로 · URL 인코딩(두 번까지) · base64(URL 안전 포함, 풀어서 다시 URL 인코딩) · 경로 조각 · 숫자만(8자리 넘는 번호).
 * 값 하나만 실어도(나눠 보내기) 실린 것이다
 */
export function carriesValue(url: string, body: string, values: readonly string[], min = 2): boolean {
  const wanted = [...new Set(values.map((value) => value.trim()).filter((value) => value.length >= min))];
  if (!wanted.length) return false;
  const texts = new Set<string>();
  const decode = (text: string) => { try { return decodeURIComponent(text.replace(/\+/g, " ")); } catch { return text; } };
  for (const raw of [url, body]) { if (!raw) continue; const once = decode(raw); texts.add(raw); texts.add(once); texts.add(decode(once)); }
  for (const text of [...texts]) for (const token of (text.match(/[A-Za-z0-9+/_-]{8,}={0,2}/g) ?? []).slice(0, 60)) {
    const plain = Buffer.from(token.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    if (plain && !plain.includes("\uFFFD")) { texts.add(plain); texts.add(decode(plain)); }
  }
  const all = [...texts], digits = all.map((text) => text.replace(/\D/g, ""));
  return wanted.some((value) => {
    if (all.some((text) => text.includes(value))) return true;
    const number = value.replace(/\D/g, "");
    return number.length >= 8 && digits.some((text) => text.includes(number));
  });
}

const CONSENT_NAME = /agree|consent|terms|marketing|privacy|동의|약관/i;
const CONSENT_ON = /^(on|true|1|y|yes|all|agree|agreed|accept|accepted|checked|ok)$/i;
/** 요청에 동의 표시(agree=all · consent=on · 약관동의=Y …)가 실렸는가 — 주소 물음표 뒤 · 신청서 본문 · JSON 본문 첫 단계 */
export function consentFlag(url: string, body: string): boolean {
  const pairs: Array<[string, string]> = [];
  try { new URL(url).searchParams.forEach((value, name) => pairs.push([name, value])); } catch { /* 모름 */ }
  if (body) {
    try { const json = JSON.parse(body) as unknown; if (json && typeof json === "object") for (const [name, value] of Object.entries(json as Record<string, unknown>)) pairs.push([name, String(value)]); } catch { new URLSearchParams(body).forEach((value, name) => pairs.push([name, value])); }
  }
  return pairs.some(([name, value]) => CONSENT_NAME.test(name) && CONSENT_ON.test(value.trim()));
}
