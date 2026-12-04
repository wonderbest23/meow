import puppeteer, { type Browser, type CDPSession, type Frame, type KeyInput, type Page } from "puppeteer-core";
import { sensitiveField } from "../../lib/agent/run/guard";
import { keyAllowed, PLAIN_KEYS } from "../../lib/agent/remote/input";
import type { BrowserDriver, HumanInput, ScreenElement, ScreenRead } from "../../lib/agent/run/types";

/*
 * 이 Mac 의 크롬을 띄우는 드라이버(개발용) — 나중에 클라우드 브라우저 드라이버로 갈아 끼운다(같은 BrowserDriver 모양).
 *   · 손님별 분리 프로필 폴더(userDataDir). 사장님 크롬 · 손님 폰의 로그인 · 방문 기록과 섞이지 않는다
 *   · 위장하지 않는다: 자동화 표시 숨기기 · 사용자 에이전트 바꾸기 · 스텔스 플러그인 없음. 크롬이 스스로 알리는 것(자동화 표시 · 사용자 에이전트)을 그대로 둔다
 *   · 기본은 창 없는(headless) 크롬. headless: false 면 화면 있는 보통 크롬을 그대로 띄운다(서버에서는 가상 화면 Xvfb 위 — remote/display.ts).
 *     창 없는 크롬을 막는 사이트(쿠팡 판매자센터 …)가 있어서다. 그래도 막는 사이트는 열지 않는다(lib/agent/connections.ts 의 blocked)
 *   · 디버그 포트를 열지 않는다(pipe) — 다른 크롬(9333)과 겹치지 않는다
 *   · 화면 프레임(JPEG)과 손님 입력은 메모리로만 흐른다. 디스크 · 로그에 쓰지 않는다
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
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/* 화면 안에서 도는 읽기 — 글자와, 누르거나 입력할 수 있는 것들. 글로 넘긴다(번들러가 함수에 끼워 넣는 도우미가 화면에는 없다) */
/*
 * MODE: "visible" 화면에 보이는 것만(기본) · "all" 화면 밖(옆 · 아래로 넘친 곳)에 있는 것까지 — 그런 것은 offscreen 표시와 손잡이(at: 차례 번호)가 붙는다 ·
 *       { act, at } 은 '차례 번호 at 인 것을 화면 안으로 데려오기(reveal)' 또는 '데려와서 입력 자리로 삼기(focus)' — 값을 넣거나 누르지 않는다
 */
const READ_SCRIPT = (mode: "visible" | "all" | { act: "reveal" | "focus"; at: number }) => `(() => {
  const MODE = ${JSON.stringify(mode)};
  const vw = innerWidth, vh = innerHeight;
  const clean = s => (s || "").replace(/\\s+/g, " ").trim().slice(0, 80);
  const labelOf = el => {
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      if (["submit", "button", "image", "reset"].includes(el.type)) return clean(el.value || el.alt || el.getAttribute("aria-label") || el.title);
      const own = el.labels && el.labels[0] ? el.labels[0].innerText : "";
      const by = (el.getAttribute("aria-labelledby") || "").split(/\\s+/).map(id => { const n = document.getElementById(id); return n ? n.innerText : ""; }).join(" ");
      let near = "";
      const cell = el.closest("td");
      if (cell && cell.previousElementSibling) near = cell.previousElementSibling.innerText;
      return clean(own || el.getAttribute("aria-label") || by || el.placeholder || el.title || near);
    }
    const img = el.querySelector && el.querySelector("img[alt]");
    return clean(el.innerText || el.getAttribute("aria-label") || el.title || (img ? img.alt : "") || el.value);
  };
  const out = [];
  const nodes = new Set(document.querySelectorAll("a, button, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=tab], [onclick]"));
  // 누를 수 있게 꾸민 것(손가락 커서) 가운데 가장 바깥 것도 넣는다 — 링크 · 버튼 꼬리표 없이 만든 사이트가 많다
  for (const el of document.body ? document.body.querySelectorAll("div, span, li, img, p, em, strong, label") : []) {
    if (getComputedStyle(el).cursor !== "pointer" || (el.parentElement && getComputedStyle(el.parentElement).cursor === "pointer")) continue;
    if (!el.closest("a, button, [role=button], [role=link], [onclick]")) nodes.add(el);
  }
  let at = -1;
  for (const el of nodes) {
    at++;
    if (typeof MODE === "object") { if (at === MODE.at) { el.scrollIntoView({ block: "center", inline: "center" }); if (MODE.act === "focus") el.focus(); return { text: "", elements: [], revealed: MODE.act === "reveal" || document.activeElement === el }; } continue; }
    const r = el.getBoundingClientRect();
    const outside = r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw;
    if (r.width < 4 || r.height < 4 || (outside && MODE !== "all")) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0 || el.disabled) continue;
    // 화면에 보이는 부분만 — 가운데를 누르면 늘 화면 안이다
    const cx = (Math.max(r.left, 0) + Math.min(r.right, vw)) / 2, cy = (Math.max(r.top, 0) + Math.min(r.bottom, vh)) / 2;
    const top = outside ? null : document.elementFromPoint(cx, cy);
    const covered = !!(top && top !== el && !el.contains(top) && !top.contains(el) && !(el.labels && [...el.labels].some(l => l.contains(top))));
    // 다른 것에 가려진 것은 건너뛴다 — 'all' 에서는 화면 밖에 있는 것처럼 다룬다(데려오면 보일 수 있다)
    if (covered && MODE !== "all") continue;
    const tag = el.tagName;
    const isSubmit = (tag === "BUTTON" && el.form && (el.type === "submit" || !el.getAttribute("type"))) || (tag === "INPUT" && (el.type === "submit" || el.type === "image"));
    const kind = tag === "A" || el.getAttribute("role") === "link" ? "link" : tag === "SELECT" ? "select" : tag === "TEXTAREA" ? "textarea"
      : tag === "INPUT" ? (["submit", "button", "image", "reset"].includes(el.type) ? "button" : "input") : tag === "BUTTON" || el.getAttribute("role") === "button" ? "button" : "other";
    const item = { label: labelOf(el), kind, rect: { x: Math.round(Math.max(r.left, 0)), y: Math.round(Math.max(r.top, 0)), w: Math.round(Math.min(r.right, vw) - Math.max(r.left, 0)), h: Math.round(Math.min(r.bottom, vh) - Math.max(r.top, 0)) } };
    if (tag === "INPUT") item.inputType = el.type;
    if (el.name) item.name = String(el.name).slice(0, 60);
    if (el.autocomplete) item.autocomplete = el.autocomplete;
    if (kind === "input" || kind === "textarea" || kind === "select") item.value = el.type === "password" ? "" : String(el.value || "").slice(0, 200);
    if (tag === "SELECT") item.options = [...el.options].map(o => clean(o.text)).filter(Boolean).slice(0, 40);
    if (isSubmit) item.submit = true;
    if (tag === "INPUT" && (el.type === "checkbox" || el.type === "radio")) item.checked = !!el.checked;
    if (MODE === "all") { item.at = at; if (outside || covered) item.offscreen = true; }
    if (el.form && el.form.querySelector("input[type=password]")) item.formSensitive = true;
    if (document.activeElement === el) item.focusedHere = true;
    out.push(item);
  }
  return { text: (document.body ? document.body.innerText : "").replace(/[ \\t]+/g, " ").slice(0, 6000), elements: out.slice(0, 400) };
})()`;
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
    void this.gateRequests(page);
  }

  /** 문서 요청(페이지 이동 · 틀)마다 주소 규칙을 묻는다 — 그림 · 글꼴 같은 딸린 요청은 그대로 둔다 */
  private async gateRequests(page: Page) {
    const allow = this.opts.allowRequest;
    if (!allow) return;
    try {
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        if (request.isInterceptResolutionHandled()) return;
        const url = request.url();
        if (request.resourceType() !== "document" || url === "about:blank") { void request.continue().catch(() => {}); return; }
        void Promise.resolve().then(() => allow(url)).catch(() => false).then((ok) => (ok ? request.continue() : request.abort("blockedbyclient"))).catch(() => {});
      });
    } catch { /* 창이 바로 닫힌 경우 */ }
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
  async type(text: string) { await this.page.keyboard.type(text); }
  async key(key: string) { await this.page.keyboard.press(key as KeyInput); await this.settle(); }
  async scroll(dy: number) { await this.page.mouse.wheel({ deltaY: dy }); await sleep(150); }
  /** 고르는 칸 — 맥 크롬은 선택지 목록을 화면 밖 창으로 띄워 그림에 나오지 않고 키로도 바뀌지 않는다. 사람이 고른 것과 같게 값과 바뀜 알림(input · change)을 준다 */
  async select(x: number, y: number, option: string) {
    const done = await this.page.evaluate((px: number, py: number, text: string) => {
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
    }, x, y, option).catch(() => false);
    await this.settle();
    return done;
  }
  async url() { return this.page.url(); }
  async title() { return this.page.title().catch(() => ""); }

  /** 누른 뒤 화면이 바뀔 틈 — 이동이 시작됐으면 문서가 뜰 때까지 */
  private async settle() {
    await sleep(250);
    await this.page.waitForFunction("document.readyState !== 'loading'", { timeout: 15_000 }).catch(() => {});
  }

  async read(): Promise<ScreenRead> { return this.readWith("visible"); }
  /** 화면 밖(옆 · 아래로 넘친 곳)에 있는 것까지 읽는다 — 그런 것에는 offscreen 과 손잡이(handle)가 붙는다. reveal(handle) 로 화면 안으로 데려온 뒤 다시 read 한다 */
  async readAll(): Promise<ScreenRead> { return this.readWith("all"); }
  /** 손잡이가 가리키는 것을 화면 안으로 데려온다(스크롤만 — 누르거나 값을 넣지 않는다) */
  async reveal(handle: string): Promise<boolean> { return this.bring("reveal", handle); }
  /** 손잡이가 가리키는 칸을 화면 안으로 데려와 입력 자리로 삼는다 — 다른 것에 가려져 누를 수 없는 칸(좁은 화면에서 겹친 창)에 쓴다. 값은 넣지 않는다 */
  async focus(handle: string): Promise<boolean> { return this.bring("focus", handle); }
  private async bring(act: "reveal" | "focus", handle: string): Promise<boolean> {
    const [frameAt, at] = handle.split(":").map(Number);
    const frame = this.frames()[frameAt];
    if (!frame || !Number.isInteger(at)) return false;
    const done = await frame.evaluate(READ_SCRIPT({ act, at })).catch(() => null) as { revealed?: boolean } | null;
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
    const texts: string[] = [];
    const elements: ScreenElement[] = [];
    let focused: number | null = null;
    const walk = async (frame: Frame, dx: number, dy: number, depth: number) => {
      const part = await frame.evaluate(mode === "all" ? READ_SCRIPT("all") : READ).catch(() => null) as { text: string; elements: Array<ScreenElement & { focusedHere?: boolean; at?: number }> } | null;
      if (!part) return;
      texts.push(part.text);
      for (const { focusedHere, at, ...el } of part.elements) {
        if (at !== undefined) el.handle = `${order.indexOf(frame)}:${at}`;
        el.rect = { ...el.rect, x: el.rect.x + dx, y: el.rect.y + dy };
        // 민감한 칸의 값은 읽지 않는다
        if (sensitiveField(el)) el.value = "";
        if (focusedHere && (el.kind === "input" || el.kind === "textarea" || el.kind === "select")) focused = elements.length;
        elements.push(el);
      }
      if (depth >= 2) return;
      for (const child of frame.childFrames()) {
        const host = await child.frameElement().catch(() => null);
        const box = host ? await host.boundingBox().catch(() => null) : null;
        // 화면 밖 프레임은 boundingBox 가 없을 수 있다 — 'all' 에서는 자리 없이도 읽는다(그 안의 것은 모두 offscreen)
        if (box && box.width > 20 && box.height > 20) await walk(child, Math.round(box.x), Math.round(box.y), depth + 1);
        else if (mode === "all" && host) await walk(child, 100_000, 100_000, depth + 1);
      }
    };
    await walk(page.mainFrame(), 0, 0, 0);
    return { text: texts.join("\n").slice(0, 8000), elements, focused };
  }

  /**
   * 손님 넘겨받기 — 받은 그대로 브라우저에 넣고 아무것도 남기지 않는다(진짜 입력 — 남의 페이지에 스크립트로 사건을 쏘지 않는다).
   *   down · move · up = 마우스(왼쪽 단추) · scroll = 그 자리로 옮긴 뒤 휠 · text = 영문 · 숫자는 키 입력(keyboard.type), 그 밖(한글)은 Input.insertText
   *   paste = Input.insertText 한 번(입력 자리에 그대로) · key = 허용 키, 조합은 누른 채로(Ctrl · Shift)
   */
  async human(input: HumanInput) {
    const page = this.page;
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
    for (const frame of this.frames()) if (await frame.evaluate(FOCUSED_SECRET).catch(() => false) === true) return true;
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
    const browser = this.browser; this.browser = null; this.pages = []; this.cast = null; this.lastFrame = null;
    if (!browser) return;
    // 닫기가 5초 안에 끝나지 않으면 프로세스를 바로 끝낸다 — 크롬이 남아 메모리를 잡고 있지 않게
    const child = browser.process();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([browser.close().catch(() => {}), new Promise<void>((resolve) => { timer = setTimeout(resolve, 5000); })]);
    clearTimeout(timer);
    if (child && child.exitCode === null && child.signalCode === null) { try { child.kill("SIGKILL"); } catch { /* 이미 끝남 */ } }
  }
}
