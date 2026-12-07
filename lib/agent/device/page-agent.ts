import { SECRET_AUTOCOMPLETE, SECRET_WORDS } from "../run/guard";
import { NORMALIZE_JS } from "../run/label-norm";
import { READ_SCRIPT } from "../run/read-script";
import { DEVICE_KEYS } from "./protocol";

/*
 * 기기 안 브라우저의 화면 스크립트 — 앱이 그 사이트 화면 안에서 돌리는 유일한 코드다. 앱 안에 파일로 들어간다(웹이 보내지 않는다 — 웹은 걸음 이름과 인자만 보낸다).
 *   mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/page-agent.js · android/src/main/assets/page-agent.js 는 이 글을 그대로 쓴 것
 *   (node --import tsx scripts/device-browser-page.mts 가 쓴다 — 규칙 시험이 두 파일과 이 글이 한 글자도 다르지 않은지 본다).
 *
 * 모양: (function (op, args) { … return JSON.stringify(결과) }) — 앱이 op · args 를 넣어 부른다.
 *   read    서버 브라우저와 같은 화면 읽기(lib/agent/run/read-script.ts 의 "visible") + 주소 · 제목. 비밀 칸의 값은 여기서 지운다(규칙은 guard 의 SECRET_WORDS · SECRET_AUTOCOMPLETE 그대로,
 *           이름은 guard 와 같은 정규화 — label-norm.ts NORMALIZE_JS). focused 는 포커스가 무엇이든(단추 · 링크 포함) 적는다 — 포커스된 단추에서 Enter 는 그 단추를 누르는 것이라
 *           작업 서버의 안전 검사(guard.ts pressTarget)가 누르기와 같은 판정을 하려면 알아야 한다
 *   where   주소 · 제목
 *   click   좌표의 것을 누른다(포인터 · 마우스 사건 + click) · type 입력 자리에 글을 넣는다 — 비밀 칸이면 넣지 않는다(refused)
 *   key     Enter · Tab · Backspace · Escape · 방향키 · 글자 하나 · scroll 위아래로 · select 고르는 칸에서 글자가 같은 보기 하나
 *           2판(다음 앱 빌드): Delete(커서 뒤 한 글자) · Home/End(칸에서는 커서를 맨 앞/끝 · 밖에서는 맨 위/아래로) · Space(칸에서는 빈칸 · 밖에서는 한 쪽 아래로 —
 *           단추를 누르지는 않는다: 누르기는 안전 검사를 지나는 click 으로만) · PageUp/PageDown(한 쪽 위아래로). where · read 답에 keys(하는 키 이름 — protocol.ts DEVICE_KEYS)를 실어
 *           작업 서버 드라이버가 배운다. 알리지 않는 예전 앱에는 드라이버가 보내지 않는다(규칙 시험 scripts/device-keys.test.ts)
 * 하지 않는 것: 쿠키 · 저장소 읽기, 브라우저 이름 · 지문 바꾸기, 사람 흉내(무작위 지연 · 궤적), 보안문자 풀기, 사이트의 탐지 스크립트 막기. 숨기지 않는다.
 */
export const PAGE_AGENT_VERSION = 2;

export const PAGE_AGENT_SOURCE = `(function (op, args) {
  "use strict";
  args = args || {};
  var SECRET = new RegExp(${JSON.stringify(SECRET_WORDS.source)}, "i");
  var AUTO = new RegExp(${JSON.stringify(SECRET_AUTOCOMPLETE.source)});
  var FIELD = ["input", "textarea", "select"];
  var KEYS = ${JSON.stringify(DEVICE_KEYS)};
  var norm = ${NORMALIZE_JS};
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
  var readScreen = function () { return ${READ_SCRIPT("visible")}; };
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
        if (el.tagName === "TEXTAREA" || el.isContentEditable) { var r = type({ text: "\\n" }); if (!r.ok) return r; }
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
    for (var i = 0; i < box.options.length; i++) { var o = box.options[i]; if (!o.disabled && o.text.replace(/\\s+/g, " ").trim() === a.option) { found = o; break; } }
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
})`;
