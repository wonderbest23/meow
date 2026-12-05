(function (op, args) {
  "use strict";
  args = args || {};
  var SECRET = new RegExp("비밀\\s*번호|패스워드|암호|주민\\s*(등록)?\\s*번호|외국인\\s*등록\\s*번호|카드\\s*번호|유효\\s*기간|cvc|cvv|계좌|인증\\s*번호|인증\\s*코드|보안\\s*(문자|코드|카드)|금액|송금|받는\\s*분\\s*계좌|otp|password|passwd|pwd|pin\\b|ssn|card|account|amount|captcha|one-time", "i");
  var AUTO = new RegExp("^(cc-|one-time-code|current-password|new-password)");
  var FIELD = ["input", "textarea", "select"];
  var secretItem = function (it) {
    if (!it || FIELD.indexOf(it.kind) < 0) return false;
    var words = (it.label || "") + " " + (it.name || "") + " " + (it.autocomplete || "");
    return it.inputType === "password" || AUTO.test(it.autocomplete || "") || SECRET.test(words);
  };
  var secretNode = function (el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && !el.isContentEditable) return false;
    var label = el.labels && el.labels[0] ? el.labels[0].innerText : "";
    var words = [label, el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("title"), el.getAttribute("name"), el.id, el.getAttribute("autocomplete")].join(" ");
    return String(el.type || "").toLowerCase() === "password" || AUTO.test(el.getAttribute("autocomplete") || "") || SECRET.test(words);
  };
  /* ── 누르기 그물 — 상태는 문서 꼭대기 속성에(두 세계가 함께 본다) ── */
  var NET_HOOK = function () {
    var d = document.documentElement;
    if (!d || window.__oneulNetHook) return;
    window.__oneulNetHook = true;
    var armed = function () { return Date.now() < Number(d.getAttribute("data-oneul-net-until") || 0); };
    var held = function () { d.setAttribute("data-oneul-net-held", String(Number(d.getAttribute("data-oneul-net-held") || 0) + 1)); };
    var quiet = function (m) { m = String(m || "GET").toUpperCase(); return m === "GET" || m === "HEAD"; };
    var of = window.fetch;
    if (of) window.fetch = function (input, init) { if (armed() && !quiet((init && init.method) || (input && input.method))) { held(); return new Promise(function () {}); } return of.apply(this, arguments); };
    var xo = XMLHttpRequest.prototype.open, xs = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m) { this.__oneulMethod = m; return xo.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function () { if (armed() && !quiet(this.__oneulMethod)) { held(); return; } return xs.apply(this, arguments); };
    if (navigator.sendBeacon) { var sb = navigator.sendBeacon; navigator.sendBeacon = function () { if (armed()) { held(); return true; } return sb.apply(navigator, arguments); }; }
    var fs = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function () { if (armed() && !quiet(this.method)) { held(); return; } return fs.apply(this, arguments); };
    window.addEventListener("submit", function (e) { var m = (e.submitter && e.submitter.getAttribute("formmethod")) || (e.target && e.target.method); if (armed() && !quiet(m)) { e.preventDefault(); e.stopImmediatePropagation(); held(); } }, true);
    d.setAttribute("data-oneul-net", "1");
  };
  var netArm = function () {
    var d = document.documentElement;
    if (!d) return;
    if (d.getAttribute("data-oneul-net") !== "1") {
      try { var sc = document.createElement("script"); sc.textContent = "(" + NET_HOOK.toString() + ")()"; (document.head || d).appendChild(sc); sc.remove(); } catch (e) { /* 막힘(CSP) — guard false */ }
    }
    // 이 세계에서도 — 신청서 보내기(submit 사건)는 두 세계가 같은 DOM 을 보므로 여기서도 막힌다
    if (!window.__oneulNetSubmit) {
      window.__oneulNetSubmit = true;
      window.addEventListener("submit", function (e) { var m = String((e.submitter && e.submitter.getAttribute("formmethod")) || (e.target && e.target.method) || "get").toUpperCase(); if (Date.now() < Number(d.getAttribute("data-oneul-net-until") || 0) && m !== "GET") { e.preventDefault(); e.stopImmediatePropagation(); d.setAttribute("data-oneul-net-held", String(Number(d.getAttribute("data-oneul-net-held") || 0) + 1)); } }, true);
    }
    d.setAttribute("data-oneul-net-until", String(Date.now() + 4000));
    d.setAttribute("data-oneul-net-held", "0");
  };
  var netState = function () { var d = document.documentElement; return { guard: !!d && d.getAttribute("data-oneul-net") === "1", held: d ? Number(d.getAttribute("data-oneul-net-held") || 0) : 0 }; };
  var readScreen = function () { return (() => {
  const MODE = "visible";
  const vw = innerWidth, vh = innerHeight;
  const clean = s => (s || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const labelOf = el => {
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      if (["submit", "button", "image", "reset"].includes(el.type)) return clean(el.value || el.alt || el.getAttribute("aria-label") || el.title);
      const own = el.labels && el.labels[0] ? el.labels[0].innerText : "";
      const by = (el.getAttribute("aria-labelledby") || "").split(/\s+/).map(id => { const n = document.getElementById(id); return n ? n.innerText : ""; }).join(" ");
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
  const SENSITIVE = /비밀|password|passwd|암호|카드|card|cvc|cvv|유효\s*기간|expir|계좌|account|인증|otp|one-time|code|보안\s*문자|주민|금액|amount|price|결제|송금|이체|pay/i;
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
  const pseudoText = (el) => [el, ...[...el.querySelectorAll("*")].slice(0, 12)].some(n => ["::before", "::after"].some(p => { const c = getComputedStyle(n, p).content; return !!c && c !== "none" && c !== "normal" && /[\p{L}\p{N}]/u.test(c); }));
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
      const raws = [el.innerText, el.getAttribute("aria-label"), el.title, el.value, el.alt, img ? img.alt : "", ...hosts.map(h => h.shadowRoot.textContent)].map(t => (t == null ? "" : String(t)).replace(/\s+/g, " ").trim()).filter(Boolean);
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
  const all = (document.body ? document.body.innerText : "").replace(/[ \t]+/g, " ");
  const heads = [document.title, ...[...document.querySelectorAll("h1, h2")].slice(0, 6).map(h => h.innerText)].map(clean).filter(Boolean);
  // 서명 패드 — 넓은 그림판(canvas) 또는 이름 · 꼬리표에 sign · 서명이 든 것. 전자 서명은 손님만(guard.ts customerOnly)
  const pad = [...document.querySelectorAll("canvas")].some(c => { const r = c.getBoundingClientRect(); return r.width >= 120 && r.height >= 50; }) || [...document.querySelectorAll("[id], [class], [name]")].slice(0, 3000).some(el => /sign(ature)?[-_ ]?pad|signature|서명/i.test(String(el.id || "") + " " + String(el.getAttribute("class") || "") + " " + String(el.getAttribute("name") || "")));
  const read = { text: all.slice(0, 6000), elements: out.slice(0, 400), heads, pad };
  if (all.length > 6000) { read.rest = all.slice(6000, 200000); if (all.length > 200000) read.restCut = true; }
  return read;
})(); };
  var read = function () {
    var part = readScreen() || { text: "", elements: [] };
    var elements = [], focused = null;
    for (var i = 0; i < part.elements.length; i++) {
      var it = part.elements[i], here = it.focusedHere === true;
      delete it.focusedHere;
      if (secretItem(it)) it.value = "";
      // 입력 자리는 버튼 · 링크여도 알린다 — Enter 가 그것을 누르는 것이라 안전 검사(guard.ts 누르기 관문)가 본다
      if (here) focused = elements.length;
      elements.push(it);
    }
    // 안전 검사만 보는 것 — 머리말(제목 · h1 · h2) · 모든 글(scan: 앞 글 + 뒤 글) · 너무 길어 다 못 봄(scanCut)
    return { url: location.href, title: document.title, text: part.text, elements: elements, focused: focused, vw: innerWidth, vh: innerHeight, heads: part.heads || [], scan: part.text + (part.rest || ""), scanCut: part.restCut === true, pad: part.pad === true, net: netState() };
  };
  var where = function () { return { url: location.href, title: document.title }; };
  var fire = function (target, type, x, y) {
    var init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, view: window };
    var Ctor = type.indexOf("pointer") === 0 && typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
    try { target.dispatchEvent(new Ctor(type, init)); } catch (e) { target.dispatchEvent(new MouseEvent(type.replace("pointer", "mouse"), init)); }
  };
  var click = function (a) {
    var hit = document.elementFromPoint(a.x, a.y);
    if (!hit) return { ok: false, why: "nothing" };
    var target = hit.closest("a, button, input, select, textarea, label, summary, [role=button], [role=link], [role=tab], [onclick]") || hit;
    fire(target, "pointerdown", a.x, a.y);
    fire(target, "mousedown", a.x, a.y);
    var focusable = hit.closest("input, textarea, select, button, a[href], [tabindex], [contenteditable=true], [contenteditable='']");
    if (focusable && typeof focusable.focus === "function") { try { focusable.focus({ preventScroll: true }); } catch (e) { focusable.focus(); } }
    fire(target, "pointerup", a.x, a.y);
    fire(target, "mouseup", a.x, a.y);
    if (typeof target.click === "function") target.click(); else fire(target, "click", a.x, a.y);
    return { ok: true };
  };
  var editable = function (el) { return !!el && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && ["button", "submit", "reset", "image", "checkbox", "radio", "file", "hidden", "range", "color"].indexOf(String(el.type).toLowerCase()) < 0)); };
  var put = function (el, next, data, kind) {
    var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, next);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: kind, data: data }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  var type = function (a) {
    var el = document.activeElement;
    if (!editable(el)) return { ok: false, why: "nofocus" };
    // 비밀번호 · 인증번호 · 카드 · 주민번호 칸은 손님이 직접 — 에이전트 글은 넣지 않는다
    if (secretNode(el)) return { ok: false, why: "secret" };
    if (el.readOnly || el.disabled) return { ok: false, why: "readonly" };
    var text = String(a.text);
    if (el.isContentEditable) { document.execCommand("insertText", false, text); return { ok: true }; }
    var value = el.value || "", start = value.length, end = value.length;
    try { if (typeof el.selectionStart === "number") { start = el.selectionStart; end = el.selectionEnd; } } catch (e) { /* 고를 수 없는 칸(email · number) — 끝에 붙인다 */ }
    var next = value.slice(0, start) + text + value.slice(end);
    if (el.maxLength > 0) next = next.slice(0, el.maxLength);
    put(el, next, text, "insertText");
    try { var caret = Math.min(start + text.length, next.length); el.setSelectionRange(caret, caret); } catch (e) { /* 위와 같음 */ }
    return { ok: true };
  };
  var tabbables = function () {
    var all = document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1']), [contenteditable=true]");
    var out = [];
    for (var i = 0; i < all.length; i++) { var r = all[i].getBoundingClientRect(); if (!all[i].disabled && r.width > 0 && r.height > 0) out.push(all[i]); }
    return out;
  };
  var key = function (a) {
    var k = String(a.key), el = document.activeElement || document.body;
    if (k.length === 1 && editable(el)) return type({ text: k });
    var init = { key: k, code: k, bubbles: true, cancelable: true, composed: true };
    var go = el.dispatchEvent(new KeyboardEvent("keydown", init));
    if (go) {
      if (k === "Enter") {
        if (el.tagName === "TEXTAREA" || el.isContentEditable) { var r = type({ text: "\n" }); if (!r.ok) return r; }
        // Enter 로 버튼 · 링크를 누르지 않는다 — 누르기는 좌표 누르기(click) 한 길로만 해서 안전 검사의 누르기 관문을 늘 지나게 한다
        else if (el.tagName === "BUTTON" || el.tagName === "A" || (el.getAttribute && el.getAttribute("role") === "button")) return { ok: false, why: "gate" };
        // 글 칸의 Enter 로 신청서를 보내는 것은 칸이 하나뿐(찾는 칸)이고 비밀 칸이 아닐 때만 — 그 밖은 버튼을 눌러야 한다(승인 카드)
        else if (el.tagName === "INPUT" && el.form) {
          var many = 0;
          for (var f = 0; f < el.form.elements.length; f++) { var fe = el.form.elements[f]; if ((fe.tagName === "INPUT" && ["submit", "button", "image", "reset"].indexOf(String(fe.type).toLowerCase()) < 0) || fe.tagName === "SELECT" || fe.tagName === "TEXTAREA") many++; }
          if (many > 1 || secretNode(el)) return { ok: false, why: "gate" };
          if (typeof el.form.requestSubmit === "function") el.form.requestSubmit(); else el.form.submit();
        }
      } else if (k === "Tab") {
        var list = tabbables(), at = list.indexOf(el), nextEl = list[(at + 1) % (list.length || 1)];
        if (nextEl) nextEl.focus();
      } else if (k === "Backspace" && editable(el) && !el.isContentEditable) {
        if (secretNode(el)) return { ok: false, why: "secret" };
        var value = el.value || "", start = value.length, end = value.length;
        try { if (typeof el.selectionStart === "number") { start = el.selectionStart; end = el.selectionEnd; } } catch (e) { /* 끝에서 지운다 */ }
        var from = start === end ? Math.max(start - 1, 0) : start;
        put(el, value.slice(0, from) + value.slice(end), null, "deleteContentBackward");
      }
    }
    el.dispatchEvent(new KeyboardEvent("keyup", init));
    return { ok: true };
  };
  var scroll = function (a) {
    var dy = Number(a.dy) || 0, page = document.scrollingElement || document.documentElement, before = page.scrollTop;
    page.scrollBy(0, dy);
    if (page.scrollTop === before) {
      var el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      while (el && el !== document.body && el !== document.documentElement) {
        var cs = getComputedStyle(el);
        if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) { el.scrollBy(0, dy); break; }
        el = el.parentElement;
      }
    }
    return { ok: true };
  };
  var select = function (a) {
    var hit = document.elementFromPoint(a.x, a.y);
    var label = hit ? hit.closest("label") : null;
    var box = hit ? (hit.closest("select") || (label ? label.querySelector("select") : null)) : null;
    if (!box || box.disabled) return { ok: false, why: "noselect" };
    var found = null;
    for (var i = 0; i < box.options.length; i++) { var o = box.options[i]; if (!o.disabled && o.text.replace(/\s+/g, " ").trim() === a.option) { found = o; break; } }
    if (!found) return { ok: false, why: "nooption" };
    box.focus();
    box.value = found.value;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true };
  };
  var armed = function (fn) { return function (a) { netArm(); return fn(a); }; };
  var ops = { read: read, where: where, click: armed(click), type: armed(type), key: armed(key), scroll: scroll, select: armed(select) };
  var out;
  try { out = Object.prototype.hasOwnProperty.call(ops, op) ? ops[op](args) : { ok: false, why: "op" }; }
  catch (e) { out = { ok: false, why: "error" }; }
  return JSON.stringify(out);
})
