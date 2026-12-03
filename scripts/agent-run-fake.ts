import type { AgentRecipe, AgentVault } from "../lib/agent/types";
import type { AgentAction, Brain, BrainInput, BrowserDriver, HumanInput, ScreenElement, ScreenRead } from "../lib/agent/run/types";

/*
 * 시험용 가짜 브라우저 — 로그인 화면 → 신청서 → 접수 번호 화면으로 된 가짜 사이트를 메모리에서 흉내 낸다.
 * 누가(에이전트 · 손님) 무엇을 했는지 log 에 남겨 시험이 '에이전트는 제출을 누르지 않았다'를 확인한다.
 */
export type FakeLog = { by: "agent" | "human"; what: "goto" | "click" | "type" | "key" | "scroll" | "select" | "session"; label?: string; text?: string };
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
};

export class FakeSite implements BrowserDriver {
  log: FakeLog[] = [];
  page: "blank" | "login" | "form" | "done" | "evil" = "blank";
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
      add({ label: "아이디", kind: "input", inputType: "text", name: "user", value: this.values.get("아이디") ?? "" });
      add({ label: "비밀번호", kind: "input", inputType: "password", name: "pw", value: "" });
      if (this.site.captcha) add({ label: "보안문자", kind: "input", inputType: "text", name: "captcha", value: "" });
      add({ label: "로그인", kind: "button", submit: true, formSensitive: true });
    } else if (this.page === "form") {
      add({ label: "사업자등록 신청 안내", kind: "link" });
      if (this.site.evilLink) add({ label: "제휴 사이트", kind: "link" });
      for (const field of this.site.fields) add({ label: field.label, kind: field.kind ?? "input", inputType: field.inputType ?? "text", ...(field.options ? { options: field.options } : {}), value: field.inputType === "password" ? "" : this.values.get(field.label) ?? "" });
      add({ label: this.site.submitLabel ?? "제출", kind: "button", submit: true });
    }
    return out;
  }
  private act(by: "agent" | "human", x: number, y: number) {
    const el = this.elements().find((item) => x >= item.rect.x && x <= item.rect.x + item.rect.w && y >= item.rect.y && y <= item.rect.y + item.rect.h);
    this.log.push({ by, what: "click", label: el?.label });
    if (!el) return;
    if (el.kind === "input" || el.kind === "select") { this.focusedLabel = el.label; return; }
    this.focusedLabel = null;
    if (this.page === "login" && el.label === "로그인") {
      const { account } = this.site;
      if (!account || (this.values.get("아이디") === account.username && this.values.get("비밀번호") === account.password)) { this.loggedIn = true; this.page = "form"; }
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
    const el = this.elements().find((item) => item.kind === "select" && x >= item.rect.x && x <= item.rect.x + item.rect.w && y >= item.rect.y && y <= item.rect.y + item.rect.h);
    this.log.push({ by: "agent", what: "select", label: el?.label, text: option });
    if (!el || (el.options && !el.options.includes(option))) return false;
    this.values.set(el.label, option);
    return true;
  }
  async url() { return this.page === "blank" ? "about:blank" : this.page === "evil" ? this.site.evilLink! : `https://${this.site.host}/${this.page}`; }
  async title() { return this.page; }
  async read(): Promise<ScreenRead> {
    const elements = this.elements();
    const text = this.page === "login" ? `로그인 ${this.site.captcha ? "보안문자를 입력하세요" : ""}` : this.page === "form" ? "신청서" : this.page === "done" ? `접수되었습니다. 접수 번호: ${this.site.receipt ?? "R-20261203-0001"}` : "";
    return { text, elements, focused: this.focusedLabel ? elements.findIndex((el) => el.label === this.focusedLabel) : null };
  }
  async human(input: HumanInput) {
    if (input.type === "tap") this.act("human", input.x, input.y);
    else if (input.type === "text") this.put("human", input.text);
    else this.log.push({ by: "human", what: input.type === "key" ? "key" : "scroll" });
  }
  async exportSession() { return JSON.stringify({ cookie: this.session }); }
  async restoreSession(data: string) { this.log.push({ by: "agent", what: "session" }); if (/sess-/.test(data)) this.loggedIn = true; }
  async close() { this.closed = true; }

  /** 손님 역할 — 이름으로 칸 · 버튼을 누른다 */
  async humanTap(run: { humanInput(input: HumanInput): Promise<boolean> }, label: string) {
    const el = this.elements().find((item) => item.label === label);
    if (!el) throw new Error(`화면에 없는 것: ${label}`);
    return run.humanInput({ type: "tap", x: el.rect.x + 5, y: el.rect.y + 5 });
  }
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
