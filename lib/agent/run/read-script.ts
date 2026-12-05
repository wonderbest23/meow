/*
 * 화면 읽기 스크립트 — 서버 브라우저(scripts/agent-runner/local-chrome-driver.ts)와 손님 휴대폰 안 브라우저(lib/agent/device/page-agent.ts)가 같은 글을 쓴다.
 * 그래서 두뇌 · 안전 검사(guard)가 받는 화면 요약(ScreenRead)의 모양이 어디서 열렸든 같다(규칙 시험 scripts/device-browser.test.ts '프로토콜 같음').
 * 브라우저 · 네트워크를 쓰지 않는다 — 화면 안에서 돌 글(문자열)만 만든다.
 */
/* 화면 안에서 도는 읽기 — 글자와, 누르거나 입력할 수 있는 것들. 글로 넘긴다(번들러가 함수에 끼워 넣는 도우미가 화면에는 없다) */
/*
 * MODE: "visible" 화면에 보이는 것만(기본) · "all" 화면 밖(옆 · 아래로 넘친 곳)에 있는 것까지 — 그런 것은 offscreen 표시와 손잡이(at: 차례 번호)가 붙는다 ·
 *       { act, at } 은 '차례 번호 at 인 것을 화면 안으로 데려오기(reveal)' 또는 '데려와서 입력 자리로 삼기(focus)' — 값을 넣거나 누르지 않는다
 */
export const READ_SCRIPT = (mode: "visible" | "all" | { act: "reveal" | "focus"; at: number }) => `(() => {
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
  const SENSITIVE = /비밀|password|passwd|암호|카드|card|cvc|cvv|유효\s*기간|expir|계좌|account|인증|otp|one-time|code|보안\s*문자|주민|금액|amount|price|결제|송금|이체|pay/i;
  const forms = new Map();
  const sensitiveForm = form => {
    if (!forms.has(form)) forms.set(form, [...form.elements].some(f => f.type === "password" || /^(cc-|one-time-code|current-password|new-password)/.test(f.autocomplete || "") || SENSITIVE.test([f.name, f.id, f.placeholder, f.getAttribute && f.getAttribute("aria-label"), f.autocomplete, f.labels && f.labels[0] ? f.labels[0].innerText : ""].join(" "))));
    return forms.get(form);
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
    // 신청서에 비밀번호 · 카드 · 계좌 · 인증번호 · 보안문자 · 금액 칸이 있다 — 그 신청서의 버튼은 엔진이 누르지 않는다(guard.ts screenSafe)
    if (el.form && sensitiveForm(el.form)) item.formSensitive = true;
    if (el.form) item.formFields = [...el.form.elements].filter(f => (f.tagName === "INPUT" && !["submit", "button", "image", "reset"].includes(f.type)) || f.tagName === "SELECT" || f.tagName === "TEXTAREA").length;
    else if (kind === "input" || kind === "select" || kind === "textarea") item.formFields = 0;
    // 보이는 이름 말고 다른 글(aria-label · title · value · alt · 안의 글) — 누르기 관문이 모두 본다. 80자를 넘으면 잘렸다(cut)
    if (kind !== "input" && kind !== "select" && kind !== "textarea") {
      const img = el.querySelector && el.querySelector("img[alt]");
      const raws = [el.innerText, el.getAttribute("aria-label"), el.title, el.value, el.alt, img ? img.alt : ""].map(t => (t == null ? "" : String(t)).replace(/\s+/g, " ").trim()).filter(Boolean);
      if (raws.some(t => t.length > 80)) item.cut = true;
      const texts = [...new Set(raws.map(t => t.slice(0, 80)))].filter(t => t !== item.label).slice(0, 6);
      if (texts.length) item.texts = texts;
      if (tag === "A" && /^https?:/i.test(el.href || "") && !el.getAttribute("onclick") && el.getAttribute("role") !== "button" && !el.hasAttribute("download")) item.nav = true;
      if (el.getAttribute("role") === "tab") item.tab = true;
    }
    if (document.activeElement === el) item.focusedHere = true;
    out.push(item);
  }
  return { text: (document.body ? document.body.innerText : "").replace(/[ \\t]+/g, " ").slice(0, 6000), elements: out.slice(0, 400) };
})()`;

/*
 * 모든 칸의 지문 — 승인 카드를 열 때와 엔진이 누르기 직전에 견준다(runner.ts formPrint). 화면 안에서 해시만 만들어 돌려주고, 값은 화면 밖으로 나가지 않는다.
 * 문서 전체 + 열린 shadow DOM 안을 모두 본다: input(type=hidden · 화면 아래 칸 · 비밀번호 칸 — 값은 해시에만) · select(고른 것 모두 — selectedOptions) · textarea · contenteditable,
 * 신청서 주소(form.action) · 버튼의 formaction 까지. 값은 자르지 않고 통째로. 버튼 모양 input(submit · button · image · reset)의 글은 칸 값이 아니라서 뺀다.
 * salt: 일마다 다른 소금(runner — 같은 칸이어도 일이 다르면 지문이 다르다 · 지문에서 값을 거꾸로 맞혀 볼 수 없다).
 * 돌려주는 모양 "p2:<채운 칸 수>:<모든 칸 수>:<해시 16자>" — 채운 칸 수는 승인 카드가 숨긴 칸이 없는지(guard.ts approvedPressGate (d))에 쓴다.
 * 못 보는 것(솔직히): 다른 출처의 프레임은 드라이버가 틀마다 따로 돌리고 실패하면 "?" — 그러면 엔진은 누르지 않는다. 닫힌 shadow DOM 은 읽지 못한다.
 */
export const FORM_PRINT_SCRIPT = (salt: string) => `(() => {
  let a = 0x811c9dc5 >>> 0, b = 0x9e3779b9 >>> 0, total = 0, filled = 0;
  const eat = (text) => {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      a = Math.imul(a ^ code, 0x01000193) >>> 0;
      b = Math.imul(b ^ code, 0x85ebca6b) >>> 0; b = (b ^ (b >>> 13)) >>> 0;
    }
  };
  eat(${JSON.stringify(String(salt))});
  const str = (v) => (v == null ? "" : String(v));
  const attr = (el, name) => (el.getAttribute ? str(el.getAttribute(name)) : "");
  const field = (kind, el, value, on) => { total++; if (on) filled++; eat("\\u0001" + kind + "\\u0002" + str(el.type) + "\\u0002" + str(el.name) + "\\u0002" + str(el.id) + "\\u0002" + value + "\\u0002" + (on ? 1 : 0)); };
  const roots = [document];
  for (let r = 0; r < roots.length && r < 200; r++) {
    for (const el of roots[r].querySelectorAll("*")) {
      const tag = str(el.tagName).toUpperCase(), type = str(el.type).toLowerCase();
      if (el.shadowRoot) roots.push(el.shadowRoot);
      if (tag === "FORM") { eat("\\u0003form\\u0002" + str(el.action) + "\\u0002" + attr(el, "action") + "\\u0002" + attr(el, "method")); continue; }
      if (tag === "BUTTON" || (tag === "INPUT" && ["submit", "button", "image", "reset"].includes(type))) { eat("\\u0003act\\u0002" + attr(el, "formaction") + "\\u0002" + attr(el, "formmethod")); continue; }
      if (tag === "INPUT") {
        if (type === "checkbox" || type === "radio") field("input", el, str(el.value), !!el.checked);
        else { const v = str(el.value); field("input", el, v, v !== ""); }
      } else if (tag === "SELECT") {
        const picked = el.selectedOptions ? Array.prototype.map.call(el.selectedOptions, (o) => str(o.value)) : [str(el.value)];
        const v = picked.join("\\u0004"); field("select", el, v, picked.some((x) => x !== ""));
      } else if (tag === "TEXTAREA") { const v = str(el.value); field("textarea", el, v, v !== ""); }
      else if (el.isContentEditable && !(el.parentElement && el.parentElement.isContentEditable)) { const v = str(el.innerText); field("editable", el, v, v.trim() !== ""); }
    }
  }
  return "p2:" + filled + ":" + total + ":" + a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
})()`;
