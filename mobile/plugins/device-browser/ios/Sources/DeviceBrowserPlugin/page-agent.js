(function (op, args) {
  "use strict";
  args = args || {};
  var SECRET = new RegExp("비밀\\s*번호|비번|패스워드|암호|주민\\s*(등록)?\\s*번호|외국인\\s*등록\\s*번호|카드\\s*번호|유효\\s*기간|cvc|cvv|csc|계좌|인증\\s*번호|인증\\s*코드|확인\\s*코드|보안\\s*(문자|코드|카드)|자동\\s*입력\\s*방지|otp|password|passwd|passcode|pwd|pin\\b|ssn|card|account|captcha|one-time|security\\s*code|verification\\s*code|sms\\s*code|expir(y|ation|es)|mm\\s*\\/\\s*yy", "i");
  var AUTO = new RegExp("^(cc-|one-time-code|current-password|new-password)");
  var FIELD = ["input", "textarea", "select"];
  var KEYS = ["Enter","Tab","Backspace","Escape","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Delete","Home","End","Space","PageUp","PageDown"];
  var norm = function (text) {
    var s = String(text == null ? "" : text);
    if (typeof s.normalize === "function") s = s.normalize("NFKC");
    s = s.replace(/[​-‍⁠﻿­]/g, "").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "").toLowerCase();
    var one = /^[a-z가-힣ㄱ-ㆎ]$/, tokens = s.split(" "), out = [];
    for (var i = 0; i < tokens.length; i++) {
      if (one.test(tokens[i]) && i + 1 < tokens.length && one.test(tokens[i + 1])) {
        var run = tokens[i];
        while (i + 1 < tokens.length && one.test(tokens[i + 1])) run += tokens[++i];
        out.push(run);
      } else out.push(tokens[i]);
    }
    return out.join(" ");
  };
  var secretItem = function (it) {
    if (!it || FIELD.indexOf(it.kind) < 0) return false;
    var words = norm((it.label || "") + " " + (it.name || "") + " " + (it.autocomplete || ""));
    return it.inputType === "password" || AUTO.test(it.autocomplete || "") || SECRET.test(words);
  };
  var secretNode = function (el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && !el.isContentEditable) return false;
    var label = el.labels && el.labels[0] ? el.labels[0].innerText : "";
    var words = norm([label, el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("title"), el.getAttribute("name"), el.id, el.getAttribute("autocomplete")].join(" "));
    return String(el.type || "").toLowerCase() === "password" || AUTO.test(el.getAttribute("autocomplete") || "") || SECRET.test(words);
  };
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
      return clean(own || el.getAttribute("aria-label") || by || el.placeholder || el.title || near);
    }
    const img = el.querySelector && el.querySelector("img[alt]");
    // 그림만 있는 단추(장바구니 · 닫기 아이콘) — 안쪽의 이름표(aria-label · title · svg title)나 숨긴 글(가려 둔 '장바구니' 글자)까지 본다
    const inner = el.querySelector && el.querySelector("[aria-label], [title], svg title");
    const innerName = inner ? (inner.getAttribute("aria-label") || inner.getAttribute("title") || inner.textContent) : "";
    return clean(el.innerText || el.getAttribute("aria-label") || el.title || (img ? img.alt : "") || el.value || innerName || el.textContent);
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
  return { text: (document.body ? document.body.innerText : "").replace(/[ \t]+/g, " ").slice(0, 6000), elements: out.slice(0, 400) };
})(); };
  var read = function () {
    var part = readScreen() || { text: "", elements: [] };
    var elements = [], focused = null;
    for (var i = 0; i < part.elements.length; i++) {
      var it = part.elements[i], here = it.focusedHere === true;
      delete it.focusedHere;
      if (secretItem(it)) it.value = "";
      if (here) focused = elements.length;
      elements.push(it);
    }
    return { url: location.href, title: document.title, text: part.text, elements: elements, focused: focused, vw: innerWidth, vh: innerHeight, keys: KEYS };
  };
  var where = function () { return { url: location.href, title: document.title, keys: KEYS }; };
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
  var caretOf = function (el) {
    var value = el.value || "", start = value.length, end = value.length;
    try { if (typeof el.selectionStart === "number") { start = el.selectionStart; end = el.selectionEnd; } } catch (e) { /* 고를 수 없는 칸 — 끝 */ }
    return { value: value, start: start, end: end };
  };
  var pageBy = function (dir) { return scroll({ dy: dir * Math.max(Math.round(innerHeight * 0.85), 100) }); };
  var key = function (a) {
    var k = String(a.key), el = document.activeElement || document.body;
    if (k === "Space") k = " ";
    if (k.length === 1 && editable(el)) return type({ text: k });
    var field = editable(el) && !el.isContentEditable;
    if ((k === "Delete" || k === "Home" || k === "End") && editable(el) && secretNode(el)) return { ok: false, why: "secret" };
    var init = { key: k, code: k === " " ? "Space" : k, bubbles: true, cancelable: true, composed: true };
    var go = el.dispatchEvent(new KeyboardEvent("keydown", init));
    if (go) {
      if (k === "Enter") {
        if (el.tagName === "TEXTAREA" || el.isContentEditable) { var r = type({ text: "\n" }); if (!r.ok) return r; }
        else if (el.tagName === "INPUT" && el.form) { if (typeof el.form.requestSubmit === "function") el.form.requestSubmit(); else el.form.submit(); }
        else if (el.tagName === "BUTTON" || el.tagName === "A" || el.getAttribute("role") === "button") el.click();
      } else if (k === "Tab") {
        var list = tabbables(), at = list.indexOf(el), nextEl = list[(at + 1) % (list.length || 1)];
        if (nextEl) nextEl.focus();
      } else if (k === "Backspace" && editable(el) && !el.isContentEditable) {
        if (secretNode(el)) return { ok: false, why: "secret" };
        var value = el.value || "", start = value.length, end = value.length;
        try { if (typeof el.selectionStart === "number") { start = el.selectionStart; end = el.selectionEnd; } } catch (e) { /* 끝에서 지운다 */ }
        var from = start === end ? Math.max(start - 1, 0) : start;
        put(el, value.slice(0, from) + value.slice(end), null, "deleteContentBackward");
      } else if (k === "Delete" && editable(el)) {
        if (el.isContentEditable) document.execCommand("forwardDelete");
        else if (el.readOnly || el.disabled) return { ok: false, why: "readonly" };
        else {
          var c = caretOf(el), to = c.start === c.end ? Math.min(c.end + 1, c.value.length) : c.end;
          put(el, c.value.slice(0, c.start) + c.value.slice(to), null, "deleteContentForward");
          try { el.setSelectionRange(c.start, c.start); } catch (e) { /* 고를 수 없는 칸 */ }
        }
      } else if ((k === "Home" || k === "End") && field) {
        try { var at = k === "Home" ? 0 : (el.value || "").length; el.setSelectionRange(at, at); } catch (e) { /* 고를 수 없는 칸 */ }
      } else if ((k === "Home" || k === "End") && !editable(el)) {
        var top = document.scrollingElement || document.documentElement;
        top.scrollTo(0, k === "Home" ? 0 : top.scrollHeight);
      } else if (k === "PageDown" || k === "PageUp") {
        if (!field) pageBy(k === "PageDown" ? 1 : -1);
      } else if (k === " " && !editable(el)) {
        var tag = el.tagName, role = el.getAttribute ? el.getAttribute("role") : null;
        if (tag !== "BUTTON" && tag !== "A" && tag !== "SELECT" && tag !== "INPUT" && role !== "button" && role !== "checkbox" && role !== "link") pageBy(1);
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
  var ops = { read: read, where: where, click: click, type: type, key: key, scroll: scroll, select: select };
  var out;
  try { out = Object.prototype.hasOwnProperty.call(ops, op) ? ops[op](args) : { ok: false, why: "op" }; }
  catch (e) { out = { ok: false, why: "error" }; }
  return JSON.stringify(out);
})
