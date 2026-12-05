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

/*
 * 모든 칸의 지문 — 승인 카드를 열 때와 엔진이 누르기 직전에 견준다(runner.ts formPrint). 화면 안에서 해시만 만들어 돌려주고, 값은 화면 밖으로 나가지 않는다.
 * 문서의 input · select · textarea 를 모두 본다: type=hidden 칸, 화면 아래(밖) 칸, 비밀번호 칸(값은 해시에만 섞이고 나가지 않는다)까지. 값은 자르지 않고 통째로.
 * 버튼 모양 input(submit · button · image · reset)의 글은 칸 값이 아니라서 뺀다.
 * 못 보는 것(솔직히): 다른 출처의 프레임 · 닫힌 shadow DOM 안 칸 · input 이 아닌 꾸민 칸(contenteditable · 사이트가 그린 고르기)은 읽지 못한다.
 */
export const FORM_PRINT_SCRIPT = `(() => {
  let a = 0x811c9dc5 >>> 0, b = 0x9e3779b9 >>> 0, count = 0;
  const eat = (text) => {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      a = Math.imul(a ^ code, 0x01000193) >>> 0;
      b = Math.imul(b ^ code, 0x85ebca6b) >>> 0; b = (b ^ (b >>> 13)) >>> 0;
    }
  };
  for (const el of document.querySelectorAll("input, select, textarea")) {
    const tag = String(el.tagName || "").toUpperCase(), type = String(el.type || "").toLowerCase();
    if (tag === "INPUT" && ["submit", "button", "image", "reset"].includes(type)) continue;
    count++;
    eat("\\u0001" + tag + "\\u0002" + type + "\\u0002" + (el.name || "") + "\\u0002" + (el.id || "") + "\\u0002" + String(el.value == null ? "" : el.value) + "\\u0002" + (el.checked ? 1 : 0) + "\\u0002" + (typeof el.selectedIndex === "number" ? el.selectedIndex : ""));
  }
  return "p1:" + count + ":" + a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
})()`;
