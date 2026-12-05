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
/** 두뇌가 보는 화면 글의 길이 · 안전 검사가 보는 글의 길이 */
export const TEXT_CAP = 6000;
export const SCAN_CAP = 200_000;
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
      // 체크 칸 · 동그라미에 이름표가 없으면 옆 글(바로 다음 형제 · 감싼 문단)을 이름 후보로 — 승인 카드에 무엇을 켜는지 보이게
      if (!own && !el.getAttribute("aria-label") && !by && (el.type === "checkbox" || el.type === "radio")) {
        const next = el.nextElementSibling && !/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(el.nextElementSibling.tagName) ? el.nextElementSibling.innerText : "";
        const box = el.parentElement && el.parentElement.querySelectorAll("input, select, textarea").length === 1 ? el.parentElement.innerText : "";
        near = near || next || box;
      }
      return clean(own || el.getAttribute("aria-label") || by || el.placeholder || el.title || near);
    }
    const img = el.querySelector && el.querySelector("img[alt]");
    return clean(el.innerText || el.getAttribute("aria-label") || el.title || (img ? img.alt : "") || el.value);
  };
  const SENSITIVE = /비밀|password|passwd|암호|카드|card|cvc|cvv|유효\\s*기간|expir|계좌|account|인증|otp|one-time|code|보안\\s*문자|주민|금액|amount|price|결제|송금|이체|pay/i;
  const forms = new Map();
  const sensitiveForm = form => {
    if (!forms.has(form)) forms.set(form, [...form.elements].some(f => f.type === "password" || /^(cc-|one-time-code|current-password|new-password)/.test(f.autocomplete || "") || SENSITIVE.test([f.name, f.id, f.placeholder, f.getAttribute && f.getAttribute("aria-label"), f.autocomplete, f.labels && f.labels[0] ? f.labels[0].innerText : ""].join(" "))));
    return forms.get(form);
  };
  const headOf = (form) => {
    const inner = form.querySelector("legend, h1, h2, h3, h4");
    if (inner) return clean(inner.innerText);
    for (let n = form, i = 0; n && n !== document.body && i < 8; n = n.parentElement, i++) {
      for (let p = n.previousElementSibling, j = 0; p && j < 12; p = p.previousElementSibling, j++) {
        if (/^H[1-4]$/.test(p.tagName)) return clean(p.innerText);
        const h = p.querySelectorAll ? p.querySelectorAll("h1, h2, h3, h4") : [];
        if (h.length) return clean(h[h.length - 1].innerText);
      }
    }
    return "";
  };
  const out = [];
  const nodes = new Set(document.querySelectorAll("a, button, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=tab], [role=checkbox], [role=switch], [role=radio], [aria-checked], [onclick]"));
  // 누를 수 있게 꾸민 것(손가락 커서) 가운데 가장 바깥 것도 넣는다 — 링크 · 버튼 꼬리표 없이 만든 사이트가 많다
  for (const el of document.body ? document.body.querySelectorAll("div, span, li, img, p, em, strong, label") : []) {
    if (getComputedStyle(el).cursor !== "pointer" || (el.parentElement && getComputedStyle(el.parentElement).cursor === "pointer")) continue;
    if (!el.closest("a, button, [role=button], [role=link], [role=checkbox], [role=switch], [role=radio], [aria-checked], [onclick]")) nodes.add(el);
  }
  // 닫힌 shadow DOM 을 품은 것(드라이버가 문서가 뜨기 전에 attachShadow 를 지켜본 것) — 안의 글을 읽을 수 없다
  const CLOSED = window[Symbol.for("oneul.closedShadow")];
  // CSS ::before · ::after 로 그린 글이 있는가(그 요소와 안쪽 12개까지)
  const pseudoText = (el) => [el, ...[...el.querySelectorAll("*")].slice(0, 12)].some(n => ["::before", "::after"].some(p => { const c = getComputedStyle(n, p).content; return !!c && c !== "none" && c !== "normal" && /[\\p{L}\\p{N}]/u.test(c); }));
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
    const over = (hit) => !!(hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !(el.labels && [...el.labels].some(l => l.contains(hit))));
    const top = outside ? null : document.elementFromPoint(cx, cy);
    // 가운데 + 네 모서리(3px 안쪽) — 모서리는 위에 띄운 것(fixed · absolute · sticky)이 덮을 때만 가린 것으로 본다(줄바꿈된 글 링크 옆 글은 아니다)
    const lifted = (hit) => { for (let n = hit, i = 0; n && n !== document.body && i < 4; n = n.parentElement, i++) if (/^(fixed|absolute|sticky)$/.test(getComputedStyle(n).position)) return true; return false; };
    const L = Math.max(r.left, 0) + 3, R = Math.min(r.right, vw) - 3, T = Math.max(r.top, 0) + 3, B = Math.min(r.bottom, vh) - 3;
    const corners = outside || R <= L || B <= T ? [] : [[L, T], [R, T], [L, B], [R, B]];
    const covered = over(top) || corners.some(([x, y]) => { const hit = document.elementFromPoint(x, y); return over(hit) && lifted(hit); });
    // 다른 것에 가려진 것은 건너뛴다 — 'all' 에서는 화면 밖에 있는 것처럼 다룬다(데려오면 보일 수 있다)
    if (covered && MODE !== "all") continue;
    const tag = el.tagName;
    const isSubmit = (tag === "BUTTON" && el.form && (el.type === "submit" || !el.getAttribute("type"))) || (tag === "INPUT" && (el.type === "submit" || el.type === "image"));
    const role = el.getAttribute("role");
    // role=checkbox · switch · radio · aria-checked 로 꾸민 체크 칸 — 체크 칸으로 읽는다(엔진이 스스로 켜지 않는다 · 동의 칸이면 동의 카드)
    const fakeChoice = tag !== "INPUT" && (role === "checkbox" || role === "switch" || role === "radio" || el.hasAttribute("aria-checked"));
    const kind = fakeChoice ? "input" : tag === "A" || role === "link" ? "link" : tag === "SELECT" ? "select" : tag === "TEXTAREA" ? "textarea"
      : tag === "INPUT" ? (["submit", "button", "image", "reset"].includes(el.type) ? "button" : "input") : tag === "BUTTON" || el.getAttribute("role") === "button" ? "button" : "other";
    const item = { label: labelOf(el), kind, rect: { x: Math.round(Math.max(r.left, 0)), y: Math.round(Math.max(r.top, 0)), w: Math.round(Math.min(r.right, vw) - Math.max(r.left, 0)), h: Math.round(Math.min(r.bottom, vh) - Math.max(r.top, 0)) } };
    if (tag === "INPUT") item.inputType = el.type;
    if (fakeChoice) { item.inputType = role === "radio" ? "radio" : "checkbox"; item.role = role === "radio" ? "radio" : "checkbox"; item.checked = el.getAttribute("aria-checked") === "true"; }
    if (el.name) item.name = String(el.name).slice(0, 60);
    if (el.autocomplete) item.autocomplete = el.autocomplete;
    if ((kind === "input" && !fakeChoice) || kind === "textarea" || kind === "select") item.value = el.type === "password" ? "" : String(el.value || "").slice(0, 200);
    if (tag === "SELECT") item.options = [...el.options].map(o => clean(o.text)).filter(Boolean).slice(0, 40);
    if (isSubmit) item.submit = true;
    if (tag === "INPUT" && (el.type === "checkbox" || el.type === "radio")) item.checked = !!el.checked;
    if (MODE === "all") { item.at = at; if (outside || covered) item.offscreen = true; }
    // 신청서에 비밀번호 · 카드 · 계좌 · 인증번호 · 보안문자 · 금액 칸이 있다 — 그 신청서의 버튼은 엔진이 누르지 않는다(guard.ts screenSafe)
    if (el.form && sensitiveForm(el.form)) item.formSensitive = true;
    // 신청서 안이거나 신청서에 이어진 것(form 속성) — 읽기만 하는 글(guard.ts readOnlyIntent)이어도 그냥 누르지 않는다
    const form = el.form || (el.closest && el.closest("form"));
    if (form) {
      item.inForm = true;
      // 신청서가 가는 곳(경로만)과 신청서의 제목 — 버튼 글이 '제출'뿐이어도 탈퇴 · 예약 화면이면 엔진이 누르지 않는다(guard.ts classifyPress)
      const raw = (el.getAttribute && el.getAttribute("formaction")) || form.getAttribute("action") || "";
      // 주소로 풀리지 않으면(about:blank 위 상대 주소) 적힌 글 그대로 — 그것도 없으면 '?'(모름 = 엔진은 누르지 않는다)
      try { item.formAt = new URL(raw || location.href, location.href).pathname.slice(0, 120); } catch (e) { item.formAt = raw ? raw.split(/[?#]/)[0].slice(0, 120) : (location.protocol === "about:" ? "" : "?"); }
      item.formHead = headOf(form);
    }
    if (el.form) item.formFields = [...el.form.elements].filter(f => (f.tagName === "INPUT" && !["submit", "button", "image", "reset"].includes(f.type)) || f.tagName === "SELECT" || f.tagName === "TEXTAREA").length;
    else if (kind === "input" || kind === "select" || kind === "textarea") item.formFields = 0;
    // 보이는 이름 말고 다른 글(aria-label · title · value · alt · 안의 글) — 누르기 관문이 모두 본다. 80자를 넘으면 잘렸다(cut)
    if (kind !== "input" && kind !== "select" && kind !== "textarea") {
      const img = el.querySelector && el.querySelector("img[alt]");
      // 열린 shadow DOM 을 품은 것 — 보이는 글이 innerText 에 없다. 그 안 글도 모으고, 엔진은 이런 것을 그냥 누르지 않는다(shadow)
      const hosts = [el, ...[...el.querySelectorAll("*")].slice(0, 200)].filter(n => n.shadowRoot);
      if (hosts.length || (CLOSED && (CLOSED.has(el) || [...el.querySelectorAll("*")].slice(0, 200).some(n => CLOSED.has(n))))) item.shadow = true;
      if (pseudoText(el)) item.pseudo = true;
      const raws = [el.innerText, el.getAttribute("aria-label"), el.title, el.value, el.alt, img ? img.alt : "", ...hosts.map(h => h.shadowRoot.textContent)].map(t => (t == null ? "" : String(t)).replace(/\\s+/g, " ").trim()).filter(Boolean);
      if (raws.some(t => t.length > 80)) item.cut = true;
      const texts = [...new Set(raws.map(t => t.slice(0, 80)))].filter(t => t !== item.label).slice(0, 6);
      if (texts.length) item.texts = texts;
      // 진짜 다른 화면으로 가는 링크만 nav — href 가 '#' · 'javascript:' · 빈 글이 아니고 누르기 처리(onclick)가 없을 때. addEventListener 는 여기서 볼 수 없다 — 그래서 nav 도 그냥 누르는 표시가 아니다(guard.ts)
      const href = (el.getAttribute("href") || "").trim();
      if (tag === "A" && href && !/^(#|javascript:)/i.test(href) && /^https?:/i.test(el.href || "") && !el.getAttribute("onclick") && el.getAttribute("role") !== "button" && !el.hasAttribute("download")) item.nav = true;
      // 이름표 · 체크 칸을 품은 것(이름표를 누르면 칸이 켜진다) — 읽기만 하는 글이어도 그냥 누르지 않는다
      if (tag === "LABEL" || (el.querySelector && el.querySelector("input, select, textarea"))) item.control = true;
      if (el.getAttribute("role") === "tab") item.tab = true;
    }
    if (document.activeElement === el) item.focusedHere = true;
    out.push(item);
  }
  // 두뇌가 보는 글은 앞 6000자 — 돈 · 위험한 낱말 검사(guard.ts screenSafe)는 그 뒤(rest, 20만 자까지)도 본다. 그보다 길면 restCut — 엔진은 누르지 않는다
  const all = (document.body ? document.body.innerText : "").replace(/[ \\t]+/g, " ");
  const heads = [document.title, ...[...document.querySelectorAll("h1, h2")].slice(0, 6).map(h => h.innerText)].map(clean).filter(Boolean);
  // 서명 패드 — 넓은 그림판(canvas) 또는 이름 · 꼬리표에 sign · 서명이 든 것. 전자 서명은 손님만(guard.ts customerOnly)
  const pad = [...document.querySelectorAll("canvas")].some(c => { const r = c.getBoundingClientRect(); return r.width >= 120 && r.height >= 50; }) || [...document.querySelectorAll("[id], [class], [name]")].slice(0, 3000).some(el => /sign(ature)?[-_ ]?pad|signature|서명/i.test(String(el.id || "") + " " + String(el.getAttribute("class") || "") + " " + String(el.getAttribute("name") || "")));
  const read = { text: all.slice(0, ${TEXT_CAP}), elements: out.slice(0, 400), heads, pad };
  if (all.length > ${TEXT_CAP}) { read.rest = all.slice(${TEXT_CAP}, ${SCAN_CAP}); if (all.length > ${SCAN_CAP}) read.restCut = true; }
  return read;
})()`;

/*
 * 모든 칸의 지문 — 승인 카드를 열 때와 엔진이 누르기 직전에 견준다(runner.ts formPrint). 화면 안에서 해시만 만들어 돌려주고, 값은 화면 밖으로 나가지 않는다.
 * 문서 전체 + 열린 shadow DOM 안을 모두 본다: input(type=hidden · 화면 아래 칸 · 비밀번호 칸 — 값은 해시에만) · select(고른 것 모두 — selectedOptions) · textarea · contenteditable,
 * 신청서 주소(form.action) · 버튼의 formaction 까지. 값은 자르지 않고 통째로. 버튼 모양 input(submit · button · image · reset)의 글은 칸 값이 아니라서 뺀다.
 * salt: 일마다 다른 소금(runner — 같은 칸이어도 일이 다르면 지문이 다르다 · 지문에서 값을 거꾸로 맞혀 볼 수 없다).
 * 돌려주는 모양 "p2:<채운 칸 수>:<모든 칸 수>:<해시 16자>" — 채운 칸 수는 승인 카드가 숨긴 칸이 없는지(guard.ts approvedPressGate (d))에 쓴다.
 * 못 보는 것(솔직히): 다른 출처의 프레임은 드라이버가 틀마다 따로 돌리고 실패하면 "?" — 그러면 엔진은 누르지 않는다. 닫힌 shadow DOM 은 읽지 못한다.
 */
/** 숨은 위조 방지 칸의 이름 — 이 이름의 hidden 칸만 채운 칸 수에서 뺀다(guard.ts approvedPressGate (d)) */
export const CSRF_NAME = /^(_?csrf(_?token)?|_?xsrf(_?token)?|_?token|authenticity_token|csrfmiddlewaretoken|__requestverificationtoken)$/i;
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
  const TOKEN = ${CSRF_NAME.toString()};
  const roots = [document];
  for (let r = 0; r < roots.length && r < 200; r++) {
    for (const el of roots[r].querySelectorAll("*")) {
      const tag = str(el.tagName).toUpperCase(), type = str(el.type).toLowerCase();
      if (el.shadowRoot) roots.push(el.shadowRoot);
      if (tag === "FORM") { eat("\\u0003form\\u0002" + str(el.action) + "\\u0002" + attr(el, "action") + "\\u0002" + attr(el, "method")); continue; }
      // 버튼이 어느 신청서에 붙었는가(form= 속성 · 풀린 신청서의 차례) — 승인 뒤 버튼을 다른 신청서로 옮기면 지문이 달라진다
      if (tag === "BUTTON" || (tag === "INPUT" && ["submit", "button", "image", "reset"].includes(type))) { eat("\\u0003act\\u0002" + attr(el, "formaction") + "\\u0002" + attr(el, "formmethod") + "\\u0002" + attr(el, "form") + "\\u0002" + attr(el, "formenctype") + "\\u0002" + (el.form ? Array.prototype.indexOf.call(document.forms, el.form) : -1)); continue; }
      if (tag === "INPUT") {
        // 숨은 위조 방지 표(csrf · token)는 값만 지문에 넣고 칸 수에는 세지 않는다 — 값이 바뀌면 지문이 달라진다(승인 뒤 바뀜 = 누르지 않음)
        if (type === "hidden" && TOKEN.test(str(el.name))) { eat("\\u0005token\\u0002" + str(el.name) + "\\u0002" + str(el.value)); continue; }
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

/*
 * 그 자리 버튼이 보낼 제출의 모양 — 신청서(button.form · form= 속성까지 풀린 것) · 가는 곳(formaction 우선) · 방법 · 인코딩 · 모든 칸 이름–값(숨은 칸 · 위조 방지 표 포함, new FormData(form, button)).
 * 승인 카드를 열 때와 누르기 직전에 같아야 하고, 드라이버의 누르기 그물은 이것과 똑같은 요청 하나만 내보낸다(scripts/agent-runner/local-chrome-driver.ts).
 * 버튼이 아니거나 신청서에 붙지 않았으면 null — 그러면 엔진은 누르지 않는다(손님이).
 */
export const SUBMIT_SPEC_SCRIPT = (x: number, y: number) => `(() => {
  // 신청서가 보낼 이름–값을 DOM 에서 직접 센다 — new FormData 는 페이지의 formdata 사건을 깨워 페이지가 값을 덧붙일 수 있으므로 쓰지 않는다(6차 대조 n12)
  const hit = document.elementFromPoint(${Number(x)}, ${Number(y)});
  const btn = hit && hit.closest ? hit.closest("button, input[type=submit], input[type=image]") : null;
  const field = !btn && hit && hit.closest ? hit.closest("input") : null;
  const form = btn ? btn.form : field ? field.form : null;
  if (!form || (btn && btn.tagName === "BUTTON" && btn.type !== "submit")) return null;
  const entries = [], kinds = [];
  const add = (name, value, kind) => { entries.push([name, value]); kinds.push(kind); };
  for (const el of Array.from(form.elements)) {
    const name = el.getAttribute("name");
    if (!name || el.disabled || el.closest("fieldset[disabled]")) continue;
    const tag = el.tagName, type = String(el.type || "").toLowerCase();
    if (tag === "BUTTON" || type === "submit" || type === "image" || type === "button" || type === "reset") { if (el === btn) add(name, String(el.value || ""), "submit"); continue; }
    if (type === "checkbox" || type === "radio") { if (el.checked) add(name, el.hasAttribute("value") ? String(el.value) : "on", type); continue; }
    if (type === "file") { const files = Array.from(el.files || []); if (!files.length) add(name, "file:", "file"); for (const f of files) add(name, "file:" + f.name, "file"); continue; }
    if (tag === "SELECT") { for (const o of Array.from(el.options)) if (o.selected && !o.disabled) add(name, String(o.value), "select"); continue; }
    if (tag === "OBJECT" || tag === "OUTPUT" || tag === "FIELDSET") continue;
    add(name, String(el.value || "").replace(/\\r\\n?/g, "\\n"), tag === "TEXTAREA" ? "textarea" : type || "text");
  }
  const by = btn || null;
  return { method: String((by && by.getAttribute("formmethod")) || form.getAttribute("method") || "get").toLowerCase(), action: String(by && by.hasAttribute("formaction") ? by.formAction : form.action), enctype: String(by && by.hasAttribute("formenctype") ? by.formEnctype : form.enctype || ""), form: Array.prototype.indexOf.call(document.forms, form), entries, kinds, charset: String(form.getAttribute("accept-charset") || "") };
})()`;
