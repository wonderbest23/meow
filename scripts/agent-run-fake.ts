import type { AgentRecipe, AgentVault } from "../lib/agent/types";
import type { AgentAction, Brain, BrainInput, BrowserDriver, HumanInput, ScreenElement, ScreenRead } from "../lib/agent/run/types";

/*
 * 시험용 가짜 브라우저 — 로그인 화면 → 신청서 → 접수 번호 화면으로 된 가짜 사이트를 메모리에서 흉내 낸다.
 * 누가(에이전트 · 손님) 무엇을 했는지 log 에 남겨 시험이 '에이전트는 제출을 누르지 않았다'를 확인한다.
 */
export type FakeLog = { by: "agent" | "human"; what: "goto" | "click" | "type" | "key" | "scroll" | "select" | "session" | "down" | "move" | "up"; label?: string; text?: string };
export type FakeSiteOptions = {
  host: string;
  /** 신청서 칸 이름 */
  fields: Array<{ label: string; inputType?: string; kind?: "input" | "select"; options?: string[] }>;
  submitLabel?: string;
  /** 로그인 화면이 있는가 */
  login?: boolean;
  /** 로그인 화면에 보안문자가 함께 있는가 */
  captcha?: boolean;
  /** 맞는 아이디 · 비밀번호(있으면 이 값일 때만 통과) */
  account?: { username: string; password: string };
  /** 누르면 다른 사이트로 넘어가는 링크 */
  evilLink?: string;
  receipt?: string;
  /**
   * 로그인 화면에 간편인증(본인확인) 길이 있다 — [개인용 간편인증] → 이름 · 생년월일 · 휴대폰 번호 · 전체동의 · [인증 요청] → (앱 승인) → [인증 완료]
   * approved: 손님이 앱에서 승인했는가(시험이 바꾼다). trap: 본인확인 화면에 함께 있는 제출류 버튼 이름(엔진이 누르면 안 된다). narrow: 칸이 화면 밖에 있다(readAll · focus 로만 닿는다)
   */
  /** methods: 카카오 말고도 보이는 간편인증 수단 단추(화면 글 그대로) — 있으면 손님이 고른다 */
  identity?: { trap?: string; narrow?: boolean; prefixBroken?: boolean; methods?: string[] };
  /**
   * 소셜 로그인 단추 — also: 아이디 · 비밀번호 칸 아래 [네이버로 로그인] · [카카오로 로그인], only: 소셜 단추만(칸 없음).
   * 누르면 그 서비스에서 로그인을 마치고 돌아온 것으로 본다(바깥 창 흉내 — 로그인 상태가 되어 신청서로)
   */
  social?: "also" | "only";
  /**
   * 소셜 단추를 누르면 그 서비스의 로그인 화면(다른 호스트)으로 넘어간다 — socialHop 이 없으면 위처럼 바로 로그인된 것으로 본다.
   * 넘어간 화면: 아이디 · 비밀번호 칸 + [로그인](account 가 있으면 그 값일 때만 통과 → 신청서로 돌아온다) · captcha: 보안문자 칸도 · approval: 칸 없이 '휴대폰 앱에서 승인' 기다림
   */
  socialHop?: { host: string; captcha?: boolean; approval?: boolean; account?: { username: string; password: string } };
  /** 소셜 단추가 화면 아래(스크롤해야 보이는 곳)에 있다 — readAll 에만 offscreen 으로 오고 reveal 하면 화면 안으로. stuck: reveal 해도 화면 안으로 오지 않는다 */
  socialBelow?: boolean | "stuck";
  /** 틀린 아이디 · 비밀번호일 때 — modal: '아이디 또는 비밀번호를 다시 확인해 주세요' 창 + [확인](눌러야 닫힘) · 없으면 알림창(드라이버가 닫음 — 글이 남지 않고 로그인 화면 그대로) */
  wrongShows?: "modal";
  /** 로그인 뒤 인증번호 화면(문자) — 맞는 번호를 넣고 [확인]을 눌러야 신청서로. [다시 받기]도 있다 */
  otp?: { code: string };
  /**
   * 로그인 화면의 다른 길 링크 — [아이디 찾기] · [비밀번호 찾기] · [일회용 번호 로그인] · [QR 코드 로그인](lib/agent/vault-login/ways.ts).
   * 아이디 찾기: [인증번호 받기] → 인증번호(code) → '회원님의 아이디는 ○○ 입니다' + [로그인]. 나머지 길은 눌러도 그 자리(페이지 흉내 없음)
   */
  ways?: { code: string };
  /** 로그인 뒤 휴대폰 앱 승인(2단계) 화면 — approveTwoStep() 이면 신청서로, expireTwoStep() 이면 시간 지남 + [다시 보내기] */
  twoStep?: boolean;
  /** 틀린 로그인이면 '비정상적인 로그인 시도로 계정이 잠겼습니다' */
  locks?: boolean;
};

export class FakeSite implements BrowserDriver {
  log: FakeLog[] = [];
  page: "blank" | "login" | "social" | "social_wait" | "otp" | "simple" | "wait" | "form" | "done" | "evil" | "find" | "find_code" | "found" | "twostep" = "blank";
  /** 인증번호가 틀렸다 · 시간이 지났다(인증번호 화면 · 아이디 찾기 인증번호 화면) · 2단계 승인 시간이 지났다 · 다시 보낸 횟수 · 계정이 잠겼다 */
  codeWrong = false; codeExpired = false; twoExpired = false; twoResent = 0; locked = false;
  /** 틀린 로그인 오류 창이 떠 있는가 · 닫힌 횟수 · 인증번호를 다시 보낸 횟수 */
  errorModal = false; errorsClosed = 0; otpResent = 0;
  /** 손님이 휴대폰 앱에서 승인했는가 */
  approved = false;
  /** 사이트가 받은 인증 요청(넣은 값 그대로) — 시험이 '금고 값이 화면에 들어갔다'를 확인한다 */
  identityRequests: Array<Record<string, string>> = [];
  /** 인증 요청 때 골라져 있던 수단 단추의 글 */
  identityMethods: string[] = [];
  checkedBoxes = new Set<string>();
  /** reveal 로 화면 안에 데려온 것(손잡이) */
  revealed = new Set<string>();
  picked: boolean | string = false;
  loggedIn = false;
  values = new Map<string, string>();
  focusedLabel: string | null = null;
  opened = false; closed = false;
  screenshots = 0;
  readonly session = `sess-${Math.random().toString(36).slice(2)}`;
  constructor(readonly site: FakeSiteOptions) {}

  private elements(): ScreenElement[] {
    const out: ScreenElement[] = [];
    let y = 20;
    const add = (el: Omit<ScreenElement, "rect">) => { out.push({ ...el, rect: { x: 20, y, w: 300, h: 40 } }); y += 60; };
    if (this.page === "login") {
      if (this.errorModal) add({ label: "확인", kind: "button" });
      if (this.site.social !== "only") {
        add({ label: "아이디", kind: "input", inputType: "text", name: "user", value: this.values.get("아이디") ?? "" });
        add({ label: "비밀번호", kind: "input", inputType: "password", name: "pw", value: "" });
        if (this.site.captcha) add({ label: "보안문자", kind: "input", inputType: "text", name: "captcha", value: "" });
        add({ label: "로그인", kind: "button", submit: true, formSensitive: true });
      }
      if (this.site.social) for (const label of ["네이버로 로그인", "카카오로 로그인"]) add({ label, kind: "link", ...(this.site.socialBelow ? { handle: `social-${label}`, ...(this.revealed.has(`social-${label}`) ? {} : { offscreen: true }) } : {}) });
      if (this.site.identity) add({ label: "개인용 간편인증", kind: "link" });
      if (this.site.ways) for (const label of ["아이디 찾기", "비밀번호 찾기", "일회용 번호 로그인", "QR 코드 로그인"]) add({ label, kind: "link" });
    } else if (this.page === "social") {
      add({ label: "아이디", kind: "input", inputType: "text", name: "user", value: this.values.get("아이디") ?? "" });
      add({ label: "비밀번호", kind: "input", inputType: "password", name: "pw", value: "" });
      if (this.site.socialHop?.captcha) add({ label: "보안문자", kind: "input", inputType: "text", name: "captcha", value: "" });
      add({ label: "로그인", kind: "button", submit: true, formSensitive: true });
    } else if (this.page === "otp" || this.page === "find_code") {
      add({ label: "인증번호", kind: "input", inputType: "text", name: "otp", autocomplete: "one-time-code", value: this.values.get("인증번호") ?? "" });
      add({ label: "확인", kind: "button", submit: true });
      add({ label: "다시 받기", kind: "button" });
    } else if (this.page === "find") {
      add({ label: "인증번호 받기", kind: "button" });
    } else if (this.page === "found") {
      add({ label: "로그인", kind: "link" });
    } else if (this.page === "twostep") {
      if (this.twoExpired) add({ label: "다시 보내기", kind: "button" });
    } else if (this.page === "simple") {
      const off = this.site.identity?.narrow ? { offscreen: true } : {};
      add({ label: this.picked === true || this.picked === "KAKAO(카카오)" ? "KAKAO(카카오) 선택됨" : "KAKAO(카카오)", kind: "link" });
      for (const label of this.site.identity?.methods ?? []) add({ label: this.picked === label ? `${label} 선택됨` : label, kind: "link" });
      add({ label: "이름", kind: "input", inputType: "text", name: "oacx_name", value: this.values.get("이름") ?? "", ...off, handle: "h-이름" });
      add({ label: "생년월일", kind: "input", inputType: "text", name: "oacx_birth", value: this.values.get("생년월일") ?? "", ...off, handle: "h-생년월일" });
      add({ label: "휴대폰번호 앞자리 선택", kind: "select", options: ["010", "011", "016"], value: this.values.get("휴대폰번호 앞자리 선택") ?? "010" });
      add({ label: "휴대폰 번호", kind: "input", inputType: "text", name: "oacx_phone2", value: this.values.get("휴대폰 번호") ?? "", ...off, handle: "h-휴대폰 번호" });
      add({ label: "서비스 이용에 대한 동의 전체동의", kind: "input", inputType: "checkbox", checked: this.checkedBoxes.has("전체동의") });
      if (this.site.identity?.trap) add({ label: this.site.identity.trap, kind: "button", submit: true });
      add({ label: "인증 요청", kind: "button" });
      add({ label: "닫기", kind: "button" });
    } else if (this.page === "wait") {
      add({ label: "인증 완료", kind: "button" });
    } else if (this.page === "form") {
      add({ label: "사업자등록 신청 안내", kind: "link" });
      if (this.site.evilLink) add({ label: "제휴 사이트", kind: "link" });
      for (const field of this.site.fields) add({ label: field.label, kind: field.kind ?? "input", inputType: field.inputType ?? "text", ...(field.options ? { options: field.options } : {}), value: field.inputType === "password" ? "" : this.values.get(field.label) ?? "" });
      add({ label: this.site.submitLabel ?? "제출", kind: "button", submit: true });
    }
    return out;
  }
  private act(by: "agent" | "human", x: number, y: number) {
    const el = this.elements().filter((item) => !item.offscreen).find((item) => x >= item.rect.x && x <= item.rect.x + item.rect.w && y >= item.rect.y && y <= item.rect.y + item.rect.h);
    this.log.push({ by, what: "click", label: el?.label });
    if (!el) return;
    if (el.inputType === "checkbox") { if (this.checkedBoxes.has("전체동의")) this.checkedBoxes.delete("전체동의"); else this.checkedBoxes.add("전체동의"); return; }
    if (el.kind === "input" || el.kind === "select") { this.focusedLabel = el.label; return; }
    this.focusedLabel = null;
    if (this.page === "login" && this.errorModal && el.label === "확인") { this.errorModal = false; this.errorsClosed++; return; }
    if (this.page === "otp" || this.page === "find_code") {
      const want = this.page === "otp" ? this.site.otp?.code : this.site.ways?.code;
      if (el.label === "다시 받기") { this.otpResent++; this.codeExpired = false; this.codeWrong = false; }
      else if (el.label === "확인") {
        if (!this.codeExpired && this.values.get("인증번호") === want) { this.codeWrong = false; if (this.page === "otp") { this.loggedIn = true; this.page = "form"; } else this.page = "found"; }
        else if (!this.codeExpired) this.codeWrong = true;
        this.values.delete("인증번호");
      }
      return;
    }
    if (this.page === "login" && el.label === "아이디 찾기" && this.site.ways) { this.page = "find"; return; }
    if (this.page === "find" && el.label === "인증번호 받기") { this.page = "find_code"; return; }
    if (this.page === "found" && el.label === "로그인") { this.page = "login"; return; }
    if (this.page === "twostep") { if (el.label === "다시 보내기" && this.twoExpired) { this.twoExpired = false; this.twoResent++; } return; }
    if (this.page === "login" && el.label === "개인용 간편인증") { this.page = "simple"; return; }
    if (this.page === "login" && this.site.social && /^(네이버|카카오)로 로그인$/.test(el.label)) {
      if (this.site.socialHop) { this.page = this.site.socialHop.approval ? "social_wait" : "social"; return; }
      this.loggedIn = true; this.page = "form"; return;
    }
    if (this.page === "social" && el.label === "로그인") {
      const account = this.site.socialHop?.account;
      if (!account || (this.values.get("아이디") === account.username && this.values.get("비밀번호") === account.password)) { this.loggedIn = true; this.page = "form"; }
      this.values.delete("아이디"); this.values.delete("비밀번호");
      return;
    }
    if (this.page === "simple") {
      if (/^KAKAO/.test(el.label)) this.picked = "KAKAO(카카오)";
      else if ((this.site.identity?.methods ?? []).some((label) => el.label.startsWith(label))) this.picked = (this.site.identity?.methods ?? []).find((label) => el.label.startsWith(label))!;
      else if (el.label === "인증 요청" && this.picked && this.checkedBoxes.has("전체동의") && ["이름", "생년월일", "휴대폰 번호"].every((label) => this.values.get(label))) {
        this.identityRequests.push({ name: this.values.get("이름")!, birth: this.values.get("생년월일")!, phone: (this.values.get("휴대폰번호 앞자리 선택") ?? "010") + this.values.get("휴대폰 번호")! });
        this.identityMethods.push(String(this.picked));
        this.page = "wait";
      } else if (el.label === "닫기") this.page = "login";
      else if (el.submit) this.page = "done";
      return;
    }
    if (this.page === "wait") { if (el.label === "인증 완료" && this.approved) { this.loggedIn = true; this.page = "form"; for (const label of ["이름", "생년월일", "휴대폰 번호"]) this.values.delete(label); } return; }
    if (this.page === "login" && el.label === "로그인") {
      const { account } = this.site;
      if (!account || (this.values.get("아이디") === account.username && this.values.get("비밀번호") === account.password)) { if (this.site.otp) this.page = "otp"; else if (this.site.twoStep) this.page = "twostep"; else { this.loggedIn = true; this.page = "form"; } }
      else if (this.site.locks) this.locked = true;
      else if (this.site.wrongShows === "modal") this.errorModal = true;
      this.values.delete("아이디"); this.values.delete("비밀번호");
    } else if (this.page === "form" && el.submit) this.page = "done";
    else if (this.page === "form" && el.label === "제휴 사이트") this.page = "evil";
  }
  private put(by: "agent" | "human", text: string) {
    this.log.push({ by, what: "type", label: this.focusedLabel ?? undefined, text });
    if (this.focusedLabel) this.values.set(this.focusedLabel, (this.values.get(this.focusedLabel) ?? "") + text);
  }
  async open() { this.opened = true; }
  async goto(url: string) { this.log.push({ by: "agent", what: "goto", text: url }); this.page = this.site.login === false || this.loggedIn ? "form" : "login"; this.focusedLabel = null; }
  async screenshot() { this.screenshots++; return new Uint8Array([1, 2, 3]); }
  async click(x: number, y: number) { this.act("agent", x, y); }
  async type(text: string) { this.put("agent", text); }
  async key(key: string) { this.log.push({ by: "agent", what: "key", text: key }); }
  async scroll() { this.log.push({ by: "agent", what: "scroll" }); }
  async select(x: number, y: number, option: string) {
    if (this.site.identity?.prefixBroken) return false;
    const el = this.elements().find((item) => item.kind === "select" && x >= item.rect.x && x <= item.rect.x + item.rect.w && y >= item.rect.y && y <= item.rect.y + item.rect.h);
    this.log.push({ by: "agent", what: "select", label: el?.label, text: option });
    if (!el || (el.options && !el.options.includes(option))) return false;
    this.values.set(el.label, option);
    return true;
  }
  async url() { return this.page === "blank" ? "about:blank" : this.page === "evil" ? this.site.evilLink! : this.page === "social" || this.page === "social_wait" ? `https://${this.site.socialHop!.host}/login` : `https://${this.site.host}/${this.page}`; }
  async title() { return this.page; }
  /** 화면 밖으로 넘친 칸까지(진짜 드라이버의 readAll 과 같은 약속) */
  async readAll(): Promise<ScreenRead> { return this.snapshot(this.elements()); }
  async reveal(handle: string) {
    const found = this.elements().some((el) => el.handle === handle);
    // 화면 아래 소셜 단추만 데려온다(본인확인의 좁은 칸은 예전 그대로 — focus 로만 닿는다)
    if (found && handle.startsWith("social-") && this.site.socialBelow !== "stuck") this.revealed.add(handle);
    return found;
  }
  async focus(handle: string) { const el = this.elements().find((item) => item.handle === handle); if (!el) return false; this.focusedLabel = el.label; return true; }
  async read(): Promise<ScreenRead> { return this.snapshot(this.elements().filter((el) => !el.offscreen)); }
  private snapshot(elements: ScreenElement[]): ScreenRead {
    const code = `휴대폰으로 받은 인증번호를 넣어 주세요${this.codeWrong ? " 인증번호가 일치하지 않습니다." : ""}${this.codeExpired ? " 인증 시간이 지났습니다. 다시 받아 주세요." : ""}`;
    const text = this.page === "social" ? `로그인 ${this.site.socialHop?.captcha ? "보안문자를 입력하세요" : ""}` : this.page === "social_wait" ? "로그인 알림을 휴대폰으로 보냈습니다. 휴대폰 앱에서 승인해 주세요" : this.page === "login" ? `로그인 ${this.site.captcha ? "보안문자를 입력하세요" : ""}${this.errorModal ? " 아이디 또는 비밀번호를 다시 확인해 주세요." : ""}${this.locked ? " 비정상적인 로그인 시도로 계정이 잠겼습니다." : ""}` : this.page === "otp" || this.page === "find_code" ? code
      : this.page === "find" ? "가입한 휴대폰으로 인증번호를 받아 아이디를 찾아요" : this.page === "found" ? `회원님의 아이디는 ${this.site.account?.username ?? "me"} 입니다`
      : this.page === "twostep" ? (this.twoExpired ? "2단계 인증 알림의 유효시간이 지났습니다. 다시 보내기를 눌러 주세요" : "2단계 인증 알림을 휴대폰으로 보냈습니다. 휴대폰 앱에서 승인해 주세요 (유효시간 1분)") : this.page === "simple" ? "간편인증 정보를 입력하세요" : this.page === "wait" ? "휴대폰 앱에서 인증을 완료한 뒤 인증 완료를 눌러 주세요" : this.page === "form" ? "신청서" : this.page === "done" ? `접수되었습니다. 접수 번호: ${this.site.receipt ?? "R-20261203-0001"}` : "";
    return { text, elements, focused: this.focusedLabel ? elements.findIndex((el) => el.label === this.focusedLabel) : null };
  }
  async human(input: HumanInput) {
    if (input.type === "tap") this.act("human", input.x, input.y);
    else if (input.type === "text" || input.type === "paste") this.put("human", input.text);
    else if (input.type === "down" || input.type === "move" || input.type === "up") this.log.push({ by: "human", what: input.type, text: `${input.x},${input.y}` });
    else this.log.push({ by: "human", what: input.type === "key" ? "key" : "scroll", ...(input.type === "key" && input.mods ? { text: [...input.mods, input.key].join("+") } : {}) });
  }
  /** 지금 입력 자리가 비밀 칸인가(진짜 드라이버의 focusedSecret 과 같은 약속) — 값은 보지 않는다 */
  async focusedSecret() { return this.elements().some((el) => el.label === this.focusedLabel && el.inputType === "password"); }
  async exportSession() { return JSON.stringify({ cookie: this.session }); }
  async restoreSession(data: string) { this.log.push({ by: "agent", what: "session" }); if (/sess-/.test(data)) this.loggedIn = true; }
  async close() { this.closed = true; }

  /** 손님 역할 — 이름으로 칸 · 버튼을 누른다 */
  async humanTap(run: { humanInput(input: HumanInput): Promise<boolean> }, label: string) {
    const el = this.elements().find((item) => item.label === label);
    if (!el) throw new Error(`화면에 없는 것: ${label}`);
    return run.humanInput({ type: "tap", x: el.rect.x + 5, y: el.rect.y + 5 });
  }
  /** 손님이 휴대폰 앱에서 2단계 승인을 했다(사이트가 스스로 다음 화면으로) · 승인 시간이 지났다 · 인증번호 시간이 지났다 */
  approveTwoStep() { if (this.page === "twostep" && !this.twoExpired) { this.loggedIn = true; this.page = "form"; } }
  expireTwoStep() { this.twoExpired = true; }
  expireCode() { this.codeExpired = true; }
  agent(what: FakeLog["what"]) { return this.log.filter((item) => item.by === "agent" && item.what === what); }
}

/** 두뇌가 받은 것을 모두 적어 두는 껍데기 — 시험이 '두뇌에게 비밀이 가지 않았다'를 확인한다 */
export function spyBrain(inner: Brain, seen: BrainInput[]): Brain {
  return { wantsScreenshot: inner.wantsScreenshot, async next(input) { seen.push(JSON.parse(JSON.stringify({ ...input, observation: { ...input.observation, screenshot: input.observation.screenshot ? "[그림]" : undefined } })) as BrainInput); return inner.next(input); } };
}

/** 정해 둔 행동을 차례로 내는 두뇌(못된 두뇌 흉내) */
export function listBrain(actions: Array<AgentAction | ((input: BrainInput) => AgentAction)>, wantsScreenshot = false): Brain {
  let at = 0;
  return { wantsScreenshot, async next(input) { const item = actions[Math.min(at++, actions.length - 1)]; return typeof item === "function" ? item(input) : item; } };
}

export const FULL_VAULT: AgentVault = { bizName: "달빛 반찬", industry: "반찬 제조 · 온라인 판매", items: "수제 반찬 세트", address: "서울 마포구 시험로 12, 3층", premises: "rent", openDate: "2027-01-15", taxType: "간이과세", employees: "0명", mallName: "달빛 반찬 스토어", mallUrl: "https://example.com/dalbit", brandName: "달빛 반찬" };

export const TEST_RECIPE: AgentRecipe = {
  id: "test-apply", stage: "등록", title: "시험 신청", summary: "시험", mode: "screen", site: { name: "시험 사이트", url: "https://apply.test/" },
  customerActions: ["로그인", "제출"],
  fields: [{ label: "이름 · 주민등록번호", customerOnly: true, verified: false }, { label: "상호(단체명)", vaultKey: "bizName", verified: false }, { label: "개업일", vaultKey: "openDate", verified: false }, { label: "사업장 주소", vaultKey: "address", verified: false }, { label: "업종(업태 · 종목)", vaultKey: "industry", verified: false }],
  done: "접수 번호가 나와요.", status: "ready",
};
export const testSite = (extra: Partial<FakeSiteOptions> = {}) => new FakeSite({ host: "apply.test", fields: TEST_RECIPE.fields.map((field) => ({ label: field.label })), ...extra });
