/*
 * 휴대폰 틀 — 손님 화면은 휴대폰 모양 하나만 둔다(2026-12-04 사장님: "PC버전 다 없애고 우리도 참고 앱처럼 모바일로 그냥 가자").
 *
 * 넓은 화면(폭 700px 이상 · 휴대폰이 아닌 기기)으로 열면 맨 위 문서는 '휴대폰 틀'만 그리고, 그 안에 같은 주소를 폭 430px 의 iframe 으로 띄운다.
 * iframe 안에서는 미디어쿼리 · matchMedia 가 430px 로 계산돼 기존 휴대폰 배치가 그대로 나온다(PC용 CSS · JS 를 하나씩 지우지 않는다).
 * 휴대폰 · 앱(Capacitor) · 좁은 창은 예전 그대로다 — 틀도 iframe 도 없다.
 *
 * 규칙(scripts/phone-frame.test.ts · scripts/ui-rules.mjs 가 PR 마다 본다)
 *  - 틀을 그리는 곳: 우리 주소(oneulstart.com · 미리보기)의 손님 화면. /admin · /api · /launch(손님의 공개 홈페이지) · /dev · 내 도메인 홈페이지는 뺀다.
 *  - 틀을 그릴 때는 맨 위 문서의 앱을 띄우지 않는다(같은 화면이 두 번 돌면 '새 사업 만들기' 같은 일이 두 번 일어난다) — 문서의 나머지를 글자로 흘려 버린다.
 *  - 주소: 안쪽 주소가 바뀌면 바깥 주소창을 같은 경로 · 쿼리 · 해시로 맞춘다. 주소에 '틀 안' 표시를 넣지 않는다(틀 안인지는 창 이름으로 안다).
 *  - 바깥으로 나가는 이동(카카오 로그인 · 결제창 · 바깥 링크)은 틀을 깨고 맨 위 창에서 일어난다 — phoneFrameHost · leavePhoneFrame.
 */

/** 틀 안 iframe 의 창 이름 — 안쪽 화면은 이 이름으로 '틀 안'임을 안다(주소에는 표시가 없다) */
export const PHONE_FRAME_NAME = "oneul-phone";
/** 이 폭부터 틀을 그린다 */
export const PHONE_FRAME_MIN_WIDTH = 700;
/** 틀 안 화면의 폭 */
export const PHONE_FRAME_WIDTH = 430;
/** 틀 안 화면의 최대 높이 */
export const PHONE_FRAME_MAX_HEIGHT = 932;
/**
 * 첫 화면을 넓게 — 새 소개 화면(앱 내려받기 · components/intro-site)이 틀 안에서 열리면 이 탭에 표시를 남기고 맨 위를 다시 부른다.
 * 표시가 있으면 '/' 에는 틀을 그리지 않는다(참고 앱 소개 사이트는 PC 에서 넓은 배치). 다른 주소는 그대로 틀.
 */
export const PHONE_FRAME_WIDE_HOME = "oneul-wide-home";
/** 틀을 그리지 않는 주소 — 관리자 · API · 손님의 공개 홈페이지 · 개발용 화면 */
/** 단 /dev/talk-cards(손님 대화 카드 · 잠긴 앱 화면의 확인 화면)는 손님 화면처럼 틀 안에 띄운다 */
export const PHONE_FRAME_SKIP = "^/(admin|api|launch|customer-site)(/|$)|^/dev(?!/talk-cards(/|$))(/|$)";
/** 틀 안에서 누르면 맨 위 창으로 나가야 하는 우리 주소(바깥 로그인으로 넘기는 주소 포함) */
export const PHONE_FRAME_LEAVE = "^/(admin|launch|dev|customer-site|api/auth)(/|$)";
/** 틀을 그리는 주소(호스트) — 손님의 내 도메인 홈페이지에는 그리지 않는다 */
export const PHONE_FRAME_HOSTS = "^(www\\.)?oneulstart\\.com$|^localhost$|^127\\.0\\.0\\.1$|\\.workers\\.dev$";
/** 휴대폰 · 우리 앱 — 가로로 돌려 폭이 넓어져도 틀을 그리지 않는다 */
export const PHONE_FRAME_MOBILE_UA = "Mobi|iPhone|iPod|OneulstartApp";

/**
 * 늘 밝은 화면 — 약관 문서(.platform-legal-page) · 계좌이체 안내(.manual-payment-page) · 계정 삭제 안내. 이 화면들은 테마 표식(html[data-app-theme])을 붙이지 않고 늘 흰 화면이다.
 * 표식이 없으면 틀 바깥 바탕이 기기의 어두운 모드를 따라가(거의 검정) 앱 화면(기본 라이트 — 연보라 바깥 바탕)과 달랐다(사장님 2026-12-17 남은 화면 맞추기).
 * 이 주소에서는 바깥 틀에 '밝은 화면'이라고 알린다 — 앱 화면과 같은 바깥 바탕. 첫 화면 등 다른 공개 화면은 그대로다. 규칙 시험: scripts/rule-leftover-look.test.ts L10 · scripts/phone-frame.test.ts
 */
export const PHONE_FRAME_LIGHT = "^/(terms|privacy|refund|business-info|ai-notice|account-deletion|payment/transfer)(/|$)";

const SHELL_CSS = [
  "html[data-phone-shell],html[data-phone-shell] body{height:100%;margin:0;overflow:hidden;background:var(--paper,#f6f5ff)}",
  "#phone-shell{position:fixed;inset:0;display:grid;place-items:center;background:var(--paper,#f6f5ff)}",
  `#phone-shell iframe{display:block;box-sizing:border-box;width:${PHONE_FRAME_WIDTH}px;max-width:100%;height:calc(100vh - 32px);height:min(calc(100dvh - 32px),${PHONE_FRAME_MAX_HEIGHT}px);border:1px solid var(--line,#dfdef1);border-radius:28px;background:#fff;box-shadow:0 12px 40px rgba(18,18,20,.08)}`,
  "html[data-phone-shell][data-app-theme=dark],html[data-phone-shell][data-app-theme=dark] body,html[data-phone-shell][data-app-theme=dark] #phone-shell{background:#0d0d0f}",
  "html[data-phone-shell][data-app-theme=dark] #phone-shell iframe{border-color:#2a2a2e;background:#121214;box-shadow:none}",
  "@media (prefers-color-scheme:dark){html[data-phone-shell]:not([data-app-theme]),html[data-phone-shell]:not([data-app-theme]) body,html[data-phone-shell]:not([data-app-theme]) #phone-shell{background:#0d0d0f}html[data-phone-shell]:not([data-app-theme]) #phone-shell iframe{border-color:#2a2a2e;box-shadow:none}}",
  /* 틀을 그린 뒤 창을 좁히면 다시 불러오지 않고(쓰던 글이 남는다) 틀만 걷어 낸다 */
  `@media (max-width:${PHONE_FRAME_MIN_WIDTH - 1}px){#phone-shell iframe{width:100%;height:100vh;height:100dvh;border:0;border-radius:0;box-shadow:none}}`,
].join("");

/*
 * 틀 안 화면 — 휴대폰처럼 스크롤 막대가 자리를 차지하지 않는다. PC 브라우저는 스크롤 막대만큼(11~17px) 내용을 밀어
 * 휴대폰과 배치가 달라진다(대화 말풍선 오른쪽 끝이 11px 안으로 들어왔다 — scripts/ui-rules.mjs 규칙 ④ 가 잡았다). 휠 · 터치패드 · 키보드 스크롤은 그대로다.
 */
const INNER_CSS = "html[data-phone-frame],html[data-phone-frame] *{scrollbar-width:none!important}html[data-phone-frame] ::-webkit-scrollbar{display:none!important}";

/*
 * 그리기 전에 도는 짧은 스크립트 — 맨 위 레이아웃(app/layout.tsx)이 <head> 에 넣는다. 결과는 window.__oneulPhoneFrame 에 남긴다:
 *   "shell" 맨 위 문서가 틀만 그린다 · "inner" 틀 안 화면이다 · "off" 예전 그대로
 * 틀 문서는 바깥 해시만 바뀌는 이동(다시 불러오지 않는다)을 안쪽에 넘긴다 — 안 넘기면 /plan/explore 에서 #showcase 를 붙여도 안쪽 화면이 그대로다(2026-12-10)
 */
export const PHONE_FRAME_BOOT_SCRIPT = `(function(w,d){try{
var NAME=${JSON.stringify(PHONE_FRAME_NAME)},MIN=${PHONE_FRAME_MIN_WIDTH},loc=w.location,root=d.documentElement;
var skip=new RegExp(${JSON.stringify(PHONE_FRAME_SKIP)}).test(loc.pathname)||(loc.pathname==="/"&&w.sessionStorage&&w.sessionStorage.getItem(${JSON.stringify(PHONE_FRAME_WIDE_HOME)})==="1");
var here=function(){return loc.pathname+loc.search+loc.hash};
var light=new RegExp(${JSON.stringify(PHONE_FRAME_LIGHT)});
w.__oneulPhoneFrame="off";
var inner=false;
try{inner=w.name===NAME&&w.parent!==w&&w.parent===w.top&&w.parent.document.documentElement.getAttribute("data-phone-shell")==="1"}catch(e){}
if(inner){
  var top=w.parent;
  if(skip){top.location.replace(loc.href);return}
  w.__oneulPhoneFrame="inner";
  root.setAttribute("data-phone-frame","1");
  try{var bar=d.createElement("style");bar.textContent=${JSON.stringify(INNER_CSS)};(d.head||root).appendChild(bar)}catch(e){}
  var sync=function(){try{
    var tl=top.location,u=here();
    if(tl.pathname+tl.search+tl.hash!==u)top.history.replaceState(top.history.state,"",u);
    if(d.title&&top.document.title!==d.title)top.document.title=d.title;
    var theme=light.test(loc.pathname)?"light":root.getAttribute("data-app-theme"),outer=top.document.documentElement;
    if(theme){if(outer.getAttribute("data-app-theme")!==theme)outer.setAttribute("data-app-theme",theme)}else if(outer.hasAttribute("data-app-theme"))outer.removeAttribute("data-app-theme");
  }catch(e){}};
  ["pushState","replaceState"].forEach(function(k){var orig=w.history[k];w.history[k]=function(){var r=orig.apply(this,arguments);sync();return r}});
  ["popstate","hashchange","pageshow","load"].forEach(function(k){w.addEventListener(k,sync)});
  d.addEventListener("DOMContentLoaded",function(){sync();try{new MutationObserver(sync).observe(d.head,{childList:true,subtree:true,characterData:true})}catch(e){}});
  try{new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:["data-app-theme"]})}catch(e){}
  var leave=new RegExp(${JSON.stringify(PHONE_FRAME_LEAVE)});
  var outside=function(href){try{var u=new URL(href,loc.href);return /^https?:$/.test(u.protocol)&&(u.origin!==loc.origin||leave.test(u.pathname))}catch(e){return false}};
  d.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a||a.hasAttribute("download"))return;var t=a.getAttribute("target");if(t&&t!=="_self")return;if(outside(a.getAttribute("href")))a.setAttribute("target","_top")},true);
  d.addEventListener("submit",function(e){var f=e.target;if(!f||!f.getAttribute)return;var t=f.getAttribute("target");if(t&&t!=="_self")return;var action=f.getAttribute("action");if(action&&outside(action))f.setAttribute("target","_top")},true);
  sync();
  return;
}
if(w.top!==w||skip)return;
if(!new RegExp(${JSON.stringify(PHONE_FRAME_HOSTS)}).test(loc.hostname))return;
if(new RegExp(${JSON.stringify(PHONE_FRAME_MOBILE_UA)}).test(w.navigator.userAgent||"")||w.Capacitor)return;
var wide=function(){return (w.innerWidth||root.clientWidth||(w.screen&&w.screen.width)||0)>=MIN};
if(!wide()){var timer;w.addEventListener("resize",function(){clearTimeout(timer);timer=setTimeout(function(){if(wide())loc.reload()},300)});return}
w.__oneulPhoneFrame="shell";
root.setAttribute("data-phone-shell","1");
if(light.test(loc.pathname))root.setAttribute("data-app-theme","light");
d.write('<plaintext id="phone-shell-rest" hidden style="display:none">');
if(!d.body)root.appendChild(d.createElement("body"));
var style=d.createElement("style");style.textContent=${JSON.stringify(SHELL_CSS)};(d.head||root).appendChild(style);
var box=d.createElement("div");box.id="phone-shell";
var frame=d.createElement("iframe");frame.name=NAME;frame.title="\\uC624\\uB298\\uCC3D\\uC5C5";
frame.setAttribute("allow","clipboard-read; clipboard-write; microphone; fullscreen; web-share; identity-credentials-get");
frame.addEventListener("load",function(){try{frame.contentWindow.focus()}catch(e){}});
frame.src=here();
w.addEventListener("hashchange",function(){try{var il=frame.contentWindow.location;if(il.pathname+il.search+il.hash===here())return;if(il.pathname+il.search===loc.pathname+loc.search)il.hash=loc.hash;else il.replace(here())}catch(e){}});
box.appendChild(frame);d.body.appendChild(box);
d.addEventListener("DOMContentLoaded",function(){var rest=d.getElementById("phone-shell-rest");if(rest&&rest.parentNode)rest.parentNode.removeChild(rest)});
}catch(e){}})(window,document);`;

/** 지금 화면이 휴대폰 틀 안(iframe)인가 */
export function insidePhoneFrame(): boolean {
  if (typeof window === "undefined") return false;
  try { return window.name === PHONE_FRAME_NAME && window.parent !== window && window.parent === window.top && window.parent.document.documentElement.getAttribute("data-phone-shell") === "1"; } catch { return false; }
}

/** 바깥으로 나가는 일(결제창 · 바깥 로그인)을 할 창 — 틀 안이면 맨 위 창, 아니면 지금 창 */
export function phoneFrameHost(): Window & typeof globalThis {
  return insidePhoneFrame() ? window.parent as Window & typeof globalThis : window;
}

/** 바깥 서비스로 넘어가는 이동 — 틀 안이면 틀을 깨고 맨 위 창에서 이동한다(카카오 로그인 화면은 iframe 안에서 열리지 않는다) */
export function leavePhoneFrame(url: string): void {
  phoneFrameHost().location.assign(url);
}
