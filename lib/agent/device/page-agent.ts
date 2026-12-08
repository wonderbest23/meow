import { SECRET_AUTOCOMPLETE, SECRET_WORDS } from "../run/guard";
import { NORMALIZE_JS } from "../run/label-norm";
import { READ_SCRIPT } from "../run/read-script";
import { SERVICE_GROUPS } from "../vault-login/scope";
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
 *   card_login  3판(다음 앱 빌드): 대화 안 로그인 카드(금고 카드 모양)에 손님이 넣은 아이디 · 비밀번호를 이 화면에 넣고 로그인 단추를 한 번 누른다 — 값은 휴대폰 밖으로 나가지 않는다.
 *           ① 지금 주소가 카드의 사이트(args.site)와 같은 사이트 묶음인지(vault-login/scope.ts 의 fillAllowed 와 같은 규칙 · 같은 묶음 표 SERVICE_GROUPS) ② 보이는 비밀번호 칸이 꼭 하나
 *           ③ 그 칸과 같은 폼(폼 태그가 없으면 단추가 든 가장 가까운 묶음)의 아이디 칸(비밀번호 칸 앞의 글 칸)만 채운다 ④ 그 폼의 로그인 단추 한 번. 답은 { ok, why } 뿐 — 값을 돌려주지 않는다.
 *           채운 아이디 칸에는 표시(요소의 속성 FILLED — 사이트 문서에는 글자를 더하지 않는다)를 남겨, 그 칸이 같은 값인 동안 read 가 그 값을 지운다(비밀번호 칸은 늘 지운다).
 *           작업 서버는 이 걸음을 보낼 수 없다(protocol.ts DEVICE_OPS 에 없다 · 다리가 거른다). 앱 부품은 손님 차례에만 받는다(DeviceBrowserPlugin run). 앱 안 카드가 부른다(card-login.ts).
 *           where · read 답의 cardLogin:true 로 이 걸음을 한다고 알린다 — 작업 서버 엔진은 그 표시가 있을 때만 기기 일에 로그인 카드를 연다(runner.ts pause). 기존 type 의 비밀 칸 거절은 그대로
 * 하지 않는 것: 쿠키 · 저장소 읽기, 브라우저 이름 · 지문 바꾸기, 사람 흉내(무작위 지연 · 궤적), 보안문자 풀기, 사이트의 탐지 스크립트 막기. 숨기지 않는다.
 */
export const PAGE_AGENT_VERSION = 3;

export const PAGE_AGENT_SOURCE = `(function (op, args) {
  "use strict";
  args = args || {};
  var SECRET = new RegExp(${JSON.stringify(SECRET_WORDS.source)}, "i");
  var AUTO = new RegExp(${JSON.stringify(SECRET_AUTOCOMPLETE.source)});
  var FIELD = ["input", "textarea", "select"];
  var KEYS = ${JSON.stringify(DEVICE_KEYS)};
  var norm = ${NORMALIZE_JS};
  var GROUPS = ${JSON.stringify(SERVICE_GROUPS)};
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
  // 카드 로그인이 채운 아이디 칸(그 요소에 표시 FILLED) — 그 값은 읽기 답에 싣지 않는다(아이디도 휴대폰 밖으로 나가지 않게)
  var FILLED = "oneulCardFilled";
  var read = function () {
    var part = readScreen() || { text: "", elements: [] };
    var elements = [], focused = null, filled = [], marked = document.querySelectorAll("input");
    for (var j = 0; j < marked.length; j++) if (marked[j][FILLED] === true && marked[j].value) filled.push(String(marked[j].value).slice(0, 200));
    for (var i = 0; i < part.elements.length; i++) {
      var it = part.elements[i], here = it.focusedHere === true;
      delete it.focusedHere;
      if (secretItem(it) || (filled.length && typeof it.value === "string" && filled.indexOf(it.value) >= 0)) it.value = "";
      if (here) focused = elements.length;
      elements.push(it);
    }
    return { url: location.href, title: document.title, text: part.text, elements: elements, focused: focused, vw: innerWidth, vh: innerHeight, keys: KEYS, cardLogin: true };
  };
  var where = function () { return { url: location.href, title: document.title, keys: KEYS, cardLogin: true }; };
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
  // 카드 로그인(3판) — 같은 사이트 묶음인가(scope.ts fillAllowed 와 같은 규칙: 같은 호스트 · 하위 주소 · 표의 한 묶음)
  var bare = function (h) { return String(h || "").toLowerCase().replace(/[.]$/, "").replace(/^www[.]/, ""); };
  var under = function (h, b) { return h === b || (h.length > b.length && h.slice(h.length - b.length - 1) === "." + b); };
  var sameSite = function (site, host) {
    var base = bare(site), page = bare(host);
    if (!base || !page) return false;
    if (base === page) return true;
    var scope = [base];
    for (var g = 0; g < GROUPS.length; g++) {
      var hit = false;
      for (var m = 0; m < GROUPS[g].length; m++) if (under(base, GROUPS[g][m])) hit = true;
      if (hit) { scope = scope.concat(GROUPS[g]); break; }
    }
    for (var s = 0; s < scope.length; s++) if (under(page, scope[s])) return true;
    return false;
  };
  var shown = function (el) {
    if (!el || el.disabled) return false;
    var r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none";
  };
  var ID_TYPES = ["text", "email", "tel", ""];
  var LOGIN_BUTTON = /로그인|log ?in|sign ?in/i;
  var cardLogin = function (a) {
    if (typeof a.password !== "string" || !a.password || (a.username !== undefined && typeof a.username !== "string")) return { ok: false, why: "args" };
    if (!sameSite(a.site, location.hostname)) return { ok: false, why: "site" };
    var pws = [], all = document.querySelectorAll("input");
    for (var i = 0; i < all.length; i++) if (String(all[i].type).toLowerCase() === "password" && shown(all[i])) pws.push(all[i]);
    // 비밀번호 칸이 둘 이상(가입 · 비밀번호 바꾸기 화면) — 로그인 화면이 아니다. 넣지 않는다
    if (pws.length !== 1) return { ok: false, why: pws.length ? "many" : "nopassword" };
    var pw = pws[0];
    if (pw.readOnly) return { ok: false, why: "readonly" };
    var box = pw.form || null;
    for (var up = pw.parentElement, d = 0; !box && up && up !== document.body && d < 8; up = up.parentElement, d++) if (up.querySelector("button, input[type=submit], [role=button]")) box = up;
    if (!box) return { ok: false, why: "noform" };
    // 아이디 칸 — 같은 묶음 안, 비밀번호 칸 앞의 마지막 보이는 글 칸(비밀 칸 · 읽기 전용은 빼고)
    var id = null, inputs = box.querySelectorAll("input");
    for (var k = 0; k < inputs.length; k++) {
      var it = inputs[k];
      if (it === pw) break;
      if (ID_TYPES.indexOf(String(it.getAttribute("type") || "").toLowerCase()) >= 0 && shown(it) && !it.readOnly && !secretNode(it)) id = it;
    }
    var user = String(a.username || "");
    if (user && !id) return { ok: false, why: "noid" };
    // 누를 단추 — 그 묶음의 제출 단추, 없으면 이름이 로그인인 단추 하나
    var submit = null, named = null, buttons = box.querySelectorAll("button, input[type=submit], input[type=image], [role=button]");
    for (var b = 0; b < buttons.length; b++) {
      var bt = buttons[b];
      if (!shown(bt)) continue;
      var kind = String(bt.getAttribute("type") || "").toLowerCase();
      if (!submit && ((bt.tagName === "BUTTON" && (kind === "submit" || (!kind && bt.form))) || (bt.tagName === "INPUT" && (kind === "submit" || kind === "image")))) submit = bt;
      if (!named && LOGIN_BUTTON.test(norm(bt.innerText || bt.value || bt.getAttribute("aria-label") || ""))) named = bt;
    }
    var press = submit || named;
    if (!press && !pw.form) return { ok: false, why: "nobutton" };
    if (id && user) { try { id.focus({ preventScroll: true }); } catch (e) { id.focus(); } put(id, user.slice(0, 200), user.slice(0, 200), "insertText"); id[FILLED] = true; }
    try { pw.focus({ preventScroll: true }); } catch (e) { pw.focus(); }
    put(pw, a.password.slice(0, 200), null, "insertText");
    if (press) press.click();
    else if (typeof pw.form.requestSubmit === "function") pw.form.requestSubmit(); else pw.form.submit();
    return { ok: true };
  };
  var ops = { read: read, where: where, click: click, type: type, key: key, scroll: scroll, select: select, card_login: cardLogin };
  var out;
  try { out = Object.prototype.hasOwnProperty.call(ops, op) ? ops[op](args) : { ok: false, why: "op" }; }
  catch (e) { out = { ok: false, why: "error" }; }
  return JSON.stringify(out);
})`;
