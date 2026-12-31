import editorial from "../look/editorial.json";
import { OURS } from "../look/ours";
import { PHONE_FRAME_HOSTS, PHONE_FRAME_SKIP } from "./phone-frame";

/*
 * 화면을 그리는 파일(/_next/static 의 CSS · 스크립트)이 여는 동안 하나라도 안 오면, 깨진 화면을 보이지 않고 조금 뒤 스스로 다시 연다.
 *
 * 까닭(2026-12-30): 배포가 끝난 지 1분 안에 연 로그인 화면이 한 번은 꾸밈 없이, 한 번은 로딩 점에서 멈춘 채 나왔다.
 * 새 배포가 전 세계에 퍼지는 동안에는 화면(HTML)과 파일을 서로 다른 판이 답할 수 있고, 그 판에 없는 파일은 404 다
 * (https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/). 옛 화면이 새 배포에서 없어진 파일을 찾는 쪽은 scripts/keep-page-files.mjs 가 맡고,
 * 새 화면이 아직 옛 판만 있는 곳에서 파일을 찾는 쪽은 서버에서 막을 수 없어 여기서 다시 연다.
 *
 * 규칙(scripts/rule-page-files.test.ts · scripts/ui-rules.d/page-files-missing.mjs 가 PR 마다 본다)
 *  - 여는 동안(load 전)만 본다. 다 열린 뒤에는 쓰던 글이 사라지므로 절대 스스로 다시 열지 않는다 — 그때 늦게 받는 파일이 빠지면 오류 화면의 [다시 시도]가 새로 연다(lib/client/retry-screen.ts)
 *  - 서버가 '없다'고 답한 파일만 빠진 것이다. 다른 곳으로 이동하느라 · 멈춤을 눌러 · 연결이 끊겨 못 받은 파일은 아니다(사파리는 이동만 해도 받던 파일마다 error 를 보낸다 — 그때 다시 열면 카카오 로그인으로 가던 길이 취소된다)
 *      크롬 · 파이어폭스: 브라우저가 적어 둔 답(responseStatus)이 400 이상. 사파리: 그 값이 없고, 답이 온 파일만 기록이 남는다(2026-12-31 iOS 27.2 · 크롬에서 잰 것)
 *  - 가리는 순간 뒤의 화면을 멈추고(window.stop) 처음 연 주소로 다시 연다 — 뒤에서 돌면 주소의 한 번짜리 값(메일 인증 링크)을 지우거나 일을 시작해 버린다
 *  - 정한 횟수 뒤에는 멈추고 안내와 [다시 시도]. 횟수를 셀 수 없으면(저장소 막힘) 처음부터 안내만
 *  - 이 스크립트는 <head> 의 CSS 뒤에서 돌아 그 전에 실패한 파일의 알림을 못 듣는다 — 브라우저의 기록으로 안다. 사파리에서 빠진 CSS 는 '규칙 0개 · 받은 크기 0'
 *    (두 가지가 다 맞을 때만 — 저장된 멀쩡한 파일도 크기를 0 으로 적는다). 빠진 스크립트의 알림은 CSS 를 다 기다린 뒤에 와서 듣는다
 *  - 검색 로봇에는 손대지 않는다(파일을 일부만 받는 로봇이 안내 화면을 우리 화면으로 적어 간다)
 */

/** 다시 열기 전에 기다리는 시간 — 이만큼 다 써도 안 되면 안내 */
export const PAGE_FILES_WAITS = [1000, 2000, 4000, 8000] as const;
/** 마지막으로 다시 연 지 이만큼 지나면 처음부터 다시 센다 */
export const PAGE_FILES_FORGET_MS = 60_000;
export const PAGE_FILES_KEY = "oneul-page-files";
const FILES = "/_next/static/";
const ROBOT = "bot|crawl|spider|yeti|Daum/|scrap|externalhit|InspectionTool|Lighthouse";

/* 가린 동안의 모양 — 첫 로딩(components/first-loading.tsx)과 같은 바탕 · 그림 · 로고가 그 자리에 멈춰 있는 것. CSS 파일이 없을 때라 값은 여기 다 적혀 나간다 */
const look = OURS.firstLoading.vars;
const HIDE = "html[data-page-files]>body{display:none!important}";
const MARK = `url(/today-startup-mark-2026-128.webp) center/${look["--fl-mark"]} no-repeat fixed`;
/* 멈춘 뒤에는 빛을 끈다 — 기다리는 중이 아니고, 글이 밝은 고리 위에 겹쳐 안 읽힌다 */
const OUR_COVER = `html[data-page-files]{background:${MARK},url(/loading/light.webp) center/${look["--fl-light"]} no-repeat fixed,${look["--fl-bg"]}!important}html[data-page-files=stop]{background:${MARK},${look["--fl-bg"]}!important}`;
/* 손님의 공개 홈페이지 · 내 도메인 · 관리자 — 오늘창업 로고 없이 흰 바탕 */
const PLAIN_COVER = "html[data-page-files]{background:#fff!important}";
const STOP_BOX = "position:fixed;left:20px;right:20px;text-align:center;font-family:system-ui,-apple-system,'Apple SD Gothic Neo',sans-serif";
const STOP_BUTTON = `-webkit-appearance:none;appearance:none;min-height:44px;margin-top:16px;padding:0 20px;border:0;border-radius:${editorial.tokens["--ui-r"]};font:600 15px system-ui,-apple-system,'Apple SD Gothic Neo',sans-serif`;

export const PAGE_FILES_BOOT_SCRIPT = `(function(w,d){try{
if(new RegExp(${JSON.stringify(ROBOT)},"i").test(w.navigator.userAgent||""))return;
var root=d.documentElement,loc=w.location,HREF=loc.href,WAITS=${JSON.stringify(PAGE_FILES_WAITS)},KEY=${JSON.stringify(PAGE_FILES_KEY)},FILES=${JSON.stringify(FILES)},over=false,tries=-1;
try{var kept=JSON.parse(w.sessionStorage.getItem(KEY)||"null");tries=kept&&Date.now()-kept.t<${PAGE_FILES_FORGET_MS}?kept.n:0}catch(e){}
var ours=new RegExp(${JSON.stringify(PHONE_FRAME_HOSTS)}).test(loc.hostname)&&!new RegExp(${JSON.stringify(PHONE_FRAME_SKIP)}).test(loc.pathname);
var file=function(u){return typeof u==="string"&&u.indexOf(FILES)>=0};
var needed=function(el){return !!el&&(el.tagName==="LINK"?/(^| )stylesheet( |$)/.test(el.rel)&&file(el.href):el.tagName==="SCRIPT"&&file(el.src))};
var told=function(u){var seen=w.performance.getEntriesByName(u);return seen[seen.length-1]};
var gone=function(u){var got=told(u);return !!got&&got.responseStatus>=400};
var blank=function(link){var got=told(link.href);try{return !!got&&got.responseStatus===undefined&&got.decodedBodySize===0&&(!link.sheet||link.sheet.cssRules.length===0)}catch(e){return false}};
var missed=function(){
  var i,list=d.querySelectorAll('link[rel~="stylesheet"][href*="'+FILES+'"]');
  for(i=0;i<list.length;i++)if(gone(list[i].href)||blank(list[i]))return true;
  list=d.querySelectorAll('script[src*="'+FILES+'"]');
  for(i=0;i<list.length;i++)if(!list[i].noModule&&gone(list[i].src))return true;
  return false};
var open=function(){try{if(loc.href!==HREF)w.history.replaceState(null,"",HREF)}catch(e){}loc.reload()};
var forget=function(){try{w.sessionStorage.removeItem(KEY)}catch(e){}};
var stop=function(){
  root.setAttribute("data-page-files","stop");
  var box=d.createElement("div"),line=d.createElement("p"),again=d.createElement("button");
  box.setAttribute("role","alert");box.style.cssText=${JSON.stringify(STOP_BOX)}+";top:"+(ours?"calc(50% + 56px)":"calc(50% - 52px)");
  line.style.cssText="margin:0;font-size:17px;font-weight:600;color:"+(ours?"#fff":"#030303");line.textContent="화면을 불러오지 못했어요";
  again.type="button";again.style.cssText=${JSON.stringify(STOP_BUTTON)}+(ours?";background:#fff;color:#030303":";background:#1f1f1f;color:#fff");again.textContent="다시 시도";
  again.addEventListener("click",function(){forget();open()});
  box.appendChild(line);box.appendChild(again);root.appendChild(box)};
var fail=function(){
  if(over)return;over=true;
  try{w.stop()}catch(e){}
  var style=d.createElement("style");style.textContent=${JSON.stringify(HIDE)}+(ours?${JSON.stringify(OUR_COVER)}:${JSON.stringify(PLAIN_COVER)});(d.head||root).appendChild(style);
  root.setAttribute("data-page-files","wait");
  if(tries<0||tries>=WAITS.length)return stop();
  w.setTimeout(function(){try{w.sessionStorage.setItem(KEY,JSON.stringify({n:tries+1,t:Date.now()}))}catch(e){return stop()}open()},WAITS[tries])};
var heard=function(e){if(!needed(e.target))return;var u=e.target.href||e.target.src,got=told(u);if(got&&(got.responseStatus===undefined||got.responseStatus>=400))fail()};
w.addEventListener("error",heard,true);
w.addEventListener("load",function(){
  if(!over&&missed())fail();
  w.removeEventListener("error",heard,true);
  if(!over){over=true;forget()}
});
if(missed())fail();
}catch(e){}})(window,document);`;
