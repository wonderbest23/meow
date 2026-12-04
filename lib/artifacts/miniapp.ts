import { ARTIFACT_LIMITS } from "./config";

/*
 * 미니앱(대시보드 포함 — AI 가 만든 작은 HTML 앱)을 가두는 법. 화면 · 서버 · 시험이 같이 쓰는 순수 모듈(아무것도 가져오지 않는 것 빼고 상한만).
 * 근거: 참고 앱 앱 코드 분석(명세 05 §6 [확인] defpackage/jv5.java · dex 문자열)
 *   틀      sandbox "allow-scripts allow-forms" — 같은 출처(allow-same-origin) · 맨 위 이동 · 새 창 · 내려받기 권한이 없다
 *   정책    감싸는 쪽 default-src 'none'; frame-src <결과물 전용 주소> · 안쪽 form-action 'none' · worker-src 'none' → 페이지가 인터넷에 직접 나가지 못한다
 *   저장 칸  storage(local · session) — 쓰기는 opId 를 붙여 앱(감싸는 쪽)에 보내고, 처음 값은 initialData 로 넣어 준다
 * 우리에게는 결과물 전용 하위 도메인이 없다 → 같은 일을 srcdoc + sandbox(allow-same-origin 없음 = 출처가 'null') 두 겹으로 한다:
 *   우리 화면 ─ 감싸는 틀(miniappWrapper · sandbox · 정책 MINIAPP_CSP — frame-src 'none' 이 여기 있다) ─ 앱 틀(miniappSrcdoc · sandbox · 같은 정책)
 *   - 손님 쿠키 · 로그인 토큰 · 우리 저장소(localStorage)에 닿지 못한다(출처가 다르다). 부모 창 문서도 못 연다
 *   - 정책(MINIAPP_CSP) — 두 틀 모두 맨 앞 <meta> 로. 바깥 주소 · 'self' · * 가 하나도 없다(fetch · 그림 · 글꼴 · 양식 · 일꾼 모두 막힘)
 *   - 앱 틀이 스스로 바깥 주소로 옮겨 가는 것(location · meta refresh)은 그 틀을 담은 문서(감싸는 틀)의 frame-src 'none' 이 막는다 — 참고 앱의 감싸는 쪽 frame-src 와 같은 자리.
 *     감싸는 틀을 따로 두는 까닭: 정책은 문서에 한 번 붙으면 떼지 못한다 — 우리 화면에 붙이면 다른 화면의 틀까지 막힌다
 *   - 저장 칸 다리(miniappBridge) — 앱이 localStorage 를 쓰면 부모(감싸는 틀)에게 보내고, 감싸는 틀은 자기 앱 틀이 보낸 것만 우리 화면으로 넘긴다(miniappRelay).
 *     우리 화면 → 틀로는 아무것도 보내지 않는다. 처음 값은 앱 틀 문서 안에 굳혀 넣는다(initialData)
 * 규칙 시험: scripts/artifacts.test.ts(글 · 구조) · scripts/ui-rules.mjs ⑭(실제 크롬에서 바깥 요청 0 · 쿠키 · 부모 문서 접근 불가)
 */
export const MINIAPP_SANDBOX = "allow-scripts allow-forms";

export const MINIAPP_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "manifest-src 'none'",
].join("; ");


/** 부모로 가는 저장 칸 쓰기 표시 — 이 이름이 없는 메시지는 부모가 버린다 */
export const BRIDGE_MARK = "oneulArtifact";
export type BridgeOp = { op: "set"; key: string; value: string; opId: string } | { op: "remove"; key: string; opId: string } | { op: "clear"; opId: string };

/** AI 가 준 HTML 을 고른다 — 너무 길거나 비었으면 거절. 정책을 바꾸는 태그(meta http-equiv · base)와 바깥을 부르는 태그(link · iframe · object · embed)는 뺀다 */
export function cleanMiniappHtml(raw: unknown): { ok: true; html: string } | { ok: false; why: string } {
  if (typeof raw !== "string") return { ok: false, why: "empty" };
  let html = raw.trim().replace(/^```(?:html)?\s*\n?/i, "").replace(/\n?```\s*$/, "").trim();
  if (html.length > ARTIFACT_LIMITS.html) return { ok: false, why: "too_long" };
  html = html
    .replace(/<meta\b[^>]*http-equiv[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/<link\b[^>]*>/gi, "")
    .replace(/<(iframe|frame|object|embed|portal)\b[\s\S]*?(<\/\1\s*>|\/?>)/gi, "");
  if (!/<[a-z]/i.test(html) || html.length < 20) return { ok: false, why: "no_content" };
  return { ok: true, html };
}

/** HTML 을 머리 · 몸으로 나눈다 — 통째 문서면 그 안의 <head> · <body> 안쪽, 조각이면 모두 몸 */
export function splitMiniappHtml(html: string): { head: string; body: string } {
  const body = /<body\b[^>]*>([\s\S]*?)(<\/body\s*>|$)/i.exec(html);
  const head = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(html);
  if (!body && !head) return { head: "", body: html.replace(/<!doctype[^>]*>/i, "").replace(/<\/?html\b[^>]*>/gi, "") };
  const rest = body ? body[1] : html.replace(/<!doctype[^>]*>/i, "").replace(/<\/?html\b[^>]*>/gi, "").replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/i, "");
  return { head: head ? head[1].replace(/<meta\b[^>]*charset[^>]*>/gi, "").replace(/<meta\b[^>]*name=["']?viewport[^>]*>/gi, "") : "", body: rest };
}

/** <script> 안에 넣어도 닫는 태그 · 줄 바꿈 문자로 깨지지 않는 JSON */
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/**
 * 저장 칸 다리 — 앱의 스크립트보다 먼저 돈다. localStorage · sessionStorage 를 이 결과물의 칸으로 바꾸고(처음 값 = 서버에 적힌 값),
 * 쓰기마다 부모에게 { oneulArtifact: 1, op, key, value, opId } 를 보낸다. 서버를 거치지 않는 연결(WebRTC)은 지운다.
 * 쿠키 · 토큰 · 부모 문서는 건드리지 않는다(애초에 출처가 달라 닿지 못한다).
 */
export function miniappBridge(initial: Record<string, string>): string {
  return `(function(){"use strict";
var M=${JSON.stringify(BRIDGE_MARK)},data=${scriptJson(initial)},n=0;
function id(){n+=1;return Date.now().toString(36)+"-"+n+"-"+Math.random().toString(36).slice(2,8);}
function send(m){m[M]=1;m.opId=id();try{parent.postMessage(m,"*");}catch(e){}}
function box(persist,seed){var mem=Object.create(null),k;for(k in seed){if(Object.prototype.hasOwnProperty.call(seed,k))mem[k]=String(seed[k]);}
return{getItem:function(key){key=String(key);return Object.prototype.hasOwnProperty.call(mem,key)?mem[key]:null;},
setItem:function(key,value){key=String(key);value=String(value);mem[key]=value;if(persist)send({op:"set",key:key,value:value});},
removeItem:function(key){key=String(key);delete mem[key];if(persist)send({op:"remove",key:key});},
clear:function(){mem=Object.create(null);if(persist)send({op:"clear"});},
key:function(i){var keys=Object.keys(mem);return i>=0&&i<keys.length?keys[i]:null;},
get length(){return Object.keys(mem).length;}};}
var local=box(true,data),session=box(false,{});
try{Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return local;}});}catch(e){}
try{Object.defineProperty(window,"sessionStorage",{configurable:true,get:function(){return session;}});}catch(e){}
["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel","RTCSessionDescription","RTCIceCandidate"].forEach(function(name){try{Object.defineProperty(window,name,{configurable:true,value:undefined});}catch(e){}});
})();`;
}

/** 틀에 넣을 문서 한 벌 — 맨 앞이 정책 <meta>, 다음이 글자 · 화면 폭, 그다음 다리 스크립트, 그 뒤에야 앱의 머리 · 몸 */
export function miniappSrcdoc(html: string, state: Record<string, string> = {}): string {
  const { head, body } = splitMiniappHtml(html);
  return `<!doctype html><html lang="ko"><head><meta http-equiv="Content-Security-Policy" content="${MINIAPP_CSP}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script>${miniappBridge(state)}</script>${head}</head><body>${body}</body></html>`;
}

/** 속성 값 안에 넣을 글(srcdoc="…") — & " < > 를 바꾼다 */
const attr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 감싸는 틀의 스크립트 — 자기 앱 틀이 보낸 저장 칸 쓰기만 우리 화면으로 넘긴다(다른 창이 보낸 것 · 표시 없는 것은 버린다) */
export const MINIAPP_RELAY = `(function(){"use strict";var f=document.getElementById("app");addEventListener("message",function(e){if(!f||e.source!==f.contentWindow)return;var d=e.data;if(!d||typeof d!=="object"||d[${JSON.stringify(BRIDGE_MARK)}]!==1)return;try{parent.postMessage(d,"*");}catch(x){}});})();`;

/** 우리 화면의 틀에 넣을 감싸는 문서 — 맨 앞 정책 <meta>(frame-src 'none' 포함) 다음 앱 틀 하나(sandbox · srcdoc)와 중계 스크립트 */
export function miniappWrapper(appDoc: string): string {
  return `<!doctype html><html lang="ko"><head><meta http-equiv="Content-Security-Policy" content="${MINIAPP_CSP}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><iframe id="app" title="미니앱" sandbox="${MINIAPP_SANDBOX}" srcdoc="${attr(appDoc)}"></iframe><script>${MINIAPP_RELAY}</script></body></html>`;
}

/**
 * 우리 화면 쪽 — 받은 메시지가 '지금 띄운 (감싸는) 틀이 넘긴 저장 칸 쓰기'인가. 아니면 null(버린다).
 * 보낸 창이 그 틀이 아니거나, 출처가 'null'(가둔 틀)이 아니거나, 모양 · 길이가 맞지 않으면 버린다.
 */
export function readBridgeMessage(event: { source: unknown; origin: string; data: unknown }, frame: unknown): BridgeOp | null {
  if (!frame || event.source !== frame || event.origin !== "null") return null;
  const data = event.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const message = data as Record<string, unknown>;
  if (message[BRIDGE_MARK] !== 1) return null;
  const opId = typeof message.opId === "string" && message.opId.length <= 80 ? message.opId : null;
  if (!opId) return null;
  const key = typeof message.key === "string" && message.key.length >= 1 && message.key.length <= ARTIFACT_LIMITS.stateKey ? message.key : null;
  if (message.op === "clear") return { op: "clear", opId };
  if (!key) return null;
  if (message.op === "remove") return { op: "remove", key, opId };
  if (message.op === "set" && typeof message.value === "string" && message.value.length <= ARTIFACT_LIMITS.stateChars) return { op: "set", key, value: message.value, opId };
  return null;
}

/** 서버 쪽 — 화면이 모아 보낸 쓰기 묶음(PUT /api/artifacts/[id]/state)을 고른다. 하나라도 모양이 틀리면 묶음 전체를 버린다(null) */
export function cleanBridgeOps(raw: unknown): BridgeOp[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 50) return null;
  const ops: BridgeOp[] = [];
  for (const item of raw) {
    const op = item && typeof item === "object" ? readBridgeMessage({ source: true, origin: "null", data: { ...(item as Record<string, unknown>), [BRIDGE_MARK]: 1 } }, true) : null;
    if (!op) return null;
    ops.push(op);
  }
  return ops;
}

/** 저장 칸에 쓰기 하나를 반영한다 — 칸 수 · 모두 더한 글자 상한을 넘으면 null(쓰지 않는다) */
export function applyBridgeOp(state: Readonly<Record<string, string>>, op: BridgeOp): Record<string, string> | null {
  if (op.op === "clear") return {};
  const next = { ...state };
  if (op.op === "remove") { delete next[op.key]; return next; }
  next[op.key] = op.value;
  const keys = Object.keys(next);
  if (keys.length > ARTIFACT_LIMITS.stateKeys) return null;
  if (keys.reduce((sum, key) => sum + key.length + next[key].length, 0) > ARTIFACT_LIMITS.stateChars) return null;
  return next;
}
