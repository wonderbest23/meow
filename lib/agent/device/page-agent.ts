import { SECRET_AUTOCOMPLETE, SECRET_WORDS } from "../run/guard";
import { READ_SCRIPT } from "../run/read-script";

/*
 * 기기 안 브라우저의 화면 스크립트 — 앱이 그 사이트 화면 안에서 돌리는 유일한 코드다. 앱 안에 파일로 들어간다(웹이 보내지 않는다 — 웹은 걸음 이름과 인자만 보낸다).
 *   mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/page-agent.js · android/src/main/assets/page-agent.js 는 이 글을 그대로 쓴 것
 *   (node --import tsx scripts/device-browser-page.mts 가 쓴다 — 규칙 시험이 두 파일과 이 글이 한 글자도 다르지 않은지 본다).
 *
 * 모양: (function (op, args) { … return JSON.stringify(결과) }) — 앱이 op · args 를 넣어 부른다.
 *   read    서버 브라우저와 같은 화면 읽기(lib/agent/run/read-script.ts 의 "visible") + 주소 · 제목. 비밀 칸의 값은 여기서 지운다(규칙은 guard 의 SECRET_WORDS · SECRET_AUTOCOMPLETE 그대로)
 *   where   주소 · 제목
 *   click   좌표의 것을 누른다(포인터 · 마우스 사건 + click) · type 입력 자리에 글을 넣는다 — 비밀 칸이면 넣지 않는다(refused)
 *   key     Enter · Tab · Backspace · Escape · 방향키 · 글자 하나 · scroll 위아래로 · select 고르는 칸에서 글자가 같은 보기 하나.
 *           Enter 로 버튼 · 링크를 누르지 않는다(gate) · 글 칸의 Enter 로 신청서를 보내는 것은 칸 하나뿐인 신청서(찾는 칸)에서만 — 누르기는 늘 click 한 길(안전 검사 관문)
 *   누르기 그물 — click · key · select · type 바로 앞에 4초 동안 건다: 그 사이 페이지가 보내려는 GET 이 아닌 fetch · XHR · sendBeacon · form.submit · 신청서 보내기(POST)를
 *           붙잡아 보내지 않고 센다(read 의 net.held). 엔진은 그 걸음을 승인 카드로 되돌린다(runner.ts heldBack). 페이지 쪽 갈고리는 <script> 로 페이지 세계에 넣는다
 *           (iOS 는 이 스크립트가 따로 떨어진 세계에서 돈다) — 페이지 세계에 섰는지(data-oneul-net)를 read 가 알린다(net.guard). 서지 않으면 엔진은 어떤 버튼도 그냥 누르지 않는다
 * 하지 않는 것: 쿠키 · 저장소 읽기, 브라우저 이름 · 지문 바꾸기, 사람 흉내(무작위 지연 · 궤적), 보안문자 풀기, 사이트의 탐지 스크립트 막기. 숨기지 않는다.
 */
export const PAGE_AGENT_VERSION = 1;

export const PAGE_AGENT_SOURCE = `(function (op, args) {
  "use strict";
  args = args || {};
  var SECRET = new RegExp(${JSON.stringify(SECRET_WORDS.source)}, "i");
  var AUTO = new RegExp(${JSON.stringify(SECRET_AUTOCOMPLETE.source)});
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
  var readScreen = function () { return ${READ_SCRIPT("visible")}; };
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
        if (el.tagName === "TEXTAREA" || el.isContentEditable) { var r = type({ text: "\\n" }); if (!r.ok) return r; }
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
    for (var i = 0; i < box.options.length; i++) { var o = box.options[i]; if (!o.disabled && o.text.replace(/\\s+/g, " ").trim() === a.option) { found = o; break; } }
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
})`;
