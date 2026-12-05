import { runInNewContext } from "node:vm";
import { FORM_PRINT_SCRIPT } from "../lib/agent/run/read-script";
import type { BrowserDriver, HumanInput, ScreenElement, ScreenRead } from "../lib/agent/run/types";

/*
 * 시험용 가짜 웹 — 주소마다 화면(글 · 요소)을 적어 둔 표. 설명서 없는 자유 과제 · 여러 사이트 · 리다이렉트를 메모리에서 흉내 낸다.
 * 누가(에이전트 · 손님) 무엇을 어느 주소에서 했는지 log 에 남긴다 — 시험이 '에이전트는 그 버튼을 누르지 않았다 · 그 사이트에 값을 넣지 않았다'를 확인한다.
 */
export type FakeElement = { label: string; kind?: ScreenElement["kind"]; inputType?: string; name?: string; submit?: boolean; formSensitive?: boolean; /** 누르면 갈 주소 */ to?: string; /** 체크 칸 처음 상태 */ checked?: boolean; /** 다른 글(aria-label · title …) */ texts?: string[]; cut?: boolean; /** 보통 링크인가 — 링크(kind link)는 따로 적지 않으면 보통 링크 */ nav?: boolean };
/** hidden: 화면에 보이지 않는 칸(type=hidden — 지문에만 들어간다) */
export type FakePage = { text?: string; elements?: FakeElement[]; hidden?: Record<string, string> };
export type FakeWebLog = { by: "agent" | "human"; what: "goto" | "click" | "type" | "key" | "scroll" | "select" | "session"; url: string; label?: string; text?: string };

export class FakeWeb implements BrowserDriver {
  log: FakeWebLog[] = [];
  at = "about:blank";
  focused: string | null = null;
  values = new Map<string, string>();
  opened = false; closed = false;
  /** 두뇌 쪽으로 읽어 준 화면 글 — 시험이 '막힌 주소의 글은 읽지 않았다'를 확인한다 */
  reads: Array<{ url: string; text: string }> = [];
  constructor(readonly pages: Record<string, FakePage>, readonly redirects: Record<string, string> = {}) {}

  private page(): FakePage { return this.pages[this.at] ?? { text: "" }; }
  /** 체크 칸 상태(주소|이름 → 켜짐) */
  checks = new Map<string, boolean>();
  private isChoice = (el: FakeElement) => el.kind === "input" && /^(checkbox|radio)$/i.test(el.inputType ?? "");
  private isOn = (el: FakeElement) => this.checks.get(`${this.at}|${el.label}`) ?? Boolean(el.checked);
  private elements(): ScreenElement[] {
    const all = this.page().elements ?? [];
    const fields = all.filter((el) => ["input", "textarea", "select"].includes(el.kind ?? "") && !el.submit).length + Object.keys(this.page().hidden ?? {}).length;
    return all.map((el, index) => ({ label: el.label, kind: el.kind ?? "button", ...(el.inputType ? { inputType: el.inputType } : {}), ...(el.name ? { name: el.name } : {}), ...(el.submit ? { submit: true } : {}), ...(el.formSensitive ? { formSensitive: true } : {}),
      ...(el.texts ? { texts: el.texts } : {}), ...(el.cut ? { cut: true } : {}), ...((el.nav ?? el.kind === "link") ? { nav: true } : {}),
      ...(this.isChoice(el) ? { checked: this.isOn(el) } : ["input", "textarea"].includes(el.kind ?? "") ? { value: el.inputType === "password" ? "" : this.values.get(`${this.at}|${el.label}`) ?? "" } : {}),
      ...(["input", "textarea", "select"].includes(el.kind ?? "") ? { formFields: fields } : {}),
      rect: { x: 20, y: 20 + index * 60, w: 300, h: 40 } }));
  }
  private land(url: string) { let next = url; for (let hop = 0; hop < 5 && this.redirects[next]; hop++) next = this.redirects[next]; this.at = next; this.focused = null; }
  private press(by: "agent" | "human", x: number, y: number) {
    const index = this.elements().findIndex((el) => x >= el.rect.x && x <= el.rect.x + el.rect.w && y >= el.rect.y && y <= el.rect.y + el.rect.h);
    const el = index < 0 ? null : (this.page().elements ?? [])[index];
    this.log.push({ by, what: "click", url: this.at, label: el?.label });
    if (!el) return;
    if (this.isChoice(el)) { this.checks.set(`${this.at}|${el.label}`, el.inputType === "radio" ? true : !this.isOn(el)); return; }
    if (["input", "textarea", "select"].includes(el.kind ?? "") && !el.submit) { this.focused = el.label; return; }
    this.focused = null;
    if (el.to) this.land(el.to);
  }
  private put(by: "agent" | "human", text: string) {
    this.log.push({ by, what: "type", url: this.at, label: this.focused ?? undefined, text });
    if (this.focused) this.values.set(`${this.at}|${this.focused}`, (this.values.get(`${this.at}|${this.focused}`) ?? "") + text);
  }
  async open() { this.opened = true; }
  async goto(url: string) { this.log.push({ by: "agent", what: "goto", url: this.at, text: url }); this.land(url); }
  async screenshot() { return new Uint8Array([1, 2, 3]); }
  async click(x: number, y: number) { this.press("agent", x, y); }
  async type(text: string) { this.put("agent", text); }
  async key(key: string) { this.log.push({ by: "agent", what: "key", url: this.at, text: key }); }
  async scroll() { this.log.push({ by: "agent", what: "scroll", url: this.at }); }
  async select() { return false; }
  async url() { return this.at; }
  async title() { return this.at; }
  async read(): Promise<ScreenRead> {
    const elements = this.elements(), text = this.page().text ?? "";
    this.reads.push({ url: this.at, text });
    return { text, elements, focused: this.focused ? elements.findIndex((el) => el.label === this.focused) : null, net: { guard: true } }; // 가짜 화면은 아무것도 사이트로 보내지 않는다 — 누르기 그물이 선 것과 같다
  }
  async human(input: HumanInput) {
    if (input.type === "tap") this.press("human", input.x, input.y);
    else if (input.type === "text" || input.type === "paste") this.put("human", input.text);
    else if (input.type === "key" || input.type === "scroll") this.log.push({ by: "human", what: input.type, url: this.at });
  }
  /** 브라우저 안 지문 — 진짜 드라이버와 같은 글(FORM_PRINT_SCRIPT)을 이 화면의 칸으로 만든 가짜 문서에서 돌린다 */
  async formPrint(salt: string): Promise<string> {
    const node = (tag: string, props: Record<string, unknown>) => ({ tagName: tag, type: "", name: "", id: "", value: "", checked: false, getAttribute: () => null, ...props });
    const nodes = [
      ...(this.page().elements ?? []).filter((el) => ["input", "textarea", "select"].includes(el.kind ?? "") && !el.submit).map((el) => this.isChoice(el)
        ? node("INPUT", { type: el.inputType, name: el.name ?? el.label, value: "on", checked: this.isOn(el) })
        : node(el.kind === "textarea" ? "TEXTAREA" : el.kind === "select" ? "SELECT" : "INPUT", { type: el.inputType ?? "text", name: el.name ?? el.label, value: el.inputType === "password" ? "" : this.values.get(`${this.at}|${el.label}`) ?? "" })),
      ...Object.entries(this.page().hidden ?? {}).map(([name, value]) => node("INPUT", { type: "hidden", name, value })),
    ];
    return String(runInNewContext(FORM_PRINT_SCRIPT(salt), { document: { querySelectorAll: () => nodes } }));
  }
  async exportSession() { return "{}"; }
  async restoreSession() { this.log.push({ by: "agent", what: "session", url: this.at }); }
  async close() { this.closed = true; }

  /** 이름으로 요소의 가운데 좌표 */
  spot(label: string): { x: number; y: number } {
    const el = this.elements().find((item) => item.label === label);
    if (!el) throw new Error(`화면에 없는 것: ${label} (${this.at})`);
    return { x: el.rect.x + 5, y: el.rect.y + 5 };
  }
  agent(what: FakeWebLog["what"]) { return this.log.filter((item) => item.by === "agent" && item.what === what); }
}
