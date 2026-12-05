/*
 * 매출 장부 미니앱의 틀 — AI 가 쓰지 않고 코드가 정한 HTML 한 벌. 기존 미니앱 틀(lib/artifacts/miniapp.ts — 가둔 틀 · 바깥 연결 없음)에서 돈다.
 *   그리기만 한다: 저장 칸 'sales:view'(서버가 저장된 줄에서 계산해 적은 화면 자료 — lib/sales/view.ts ledgerView)의 글을 그대로 놓는다.
 *   이 안에서 숫자를 계산하지 않고(더하기 · 비율 없음), 장부를 고쳐 쓰지 않는다(기록은 대화로만 — lib/sales/tool.ts)
 *   표시 LEDGER_MARK 로 장부를 알아본다 — 이 미니앱은 다른 미니앱 만들기(make_miniapp)로 다시 쓰지 못한다(lib/artifacts/service.ts)
 *   375px · 글 16px · 시스템 글꼴 · 해요체(미니앱 규칙과 같다)
 * 규칙 시험: scripts/sales-ledger.test.ts
 */
export const LEDGER_TITLE = "매출 장부";
export const LEDGER_ICON = "📒";
export const LEDGER_MARK = `<meta name="oneul-ledger" content="sales-v1">`;
export const LEDGER_VIEW_KEY = "sales:view";

export const isLedgerHtml = (html: unknown) => typeof html === "string" && html.includes(LEDGER_MARK);

export const LEDGER_HTML = `<!doctype html><html lang="ko"><head>${LEDGER_MARK}<title>${LEDGER_TITLE}</title><style>
*{box-sizing:border-box}body{margin:0;padding:16px 16px 32px;font-family:system-ui,-apple-system,"Apple SD Gothic Neo",sans-serif;font-size:16px;line-height:1.45;color:#111;background:#fff;word-break:keep-all;overflow-wrap:anywhere}
h1{margin:0 0 12px;font-size:22px;line-height:28px}h2{margin:0;font-size:17px;line-height:24px}
.box{margin:0 0 16px;padding:16px;border-radius:20px;background:#f4f4f4}.line{margin:4px 0 0;color:#333;font-size:15px}
.advice{margin:12px 0 0;padding:0 0 0 20px;font-size:15px}.advice li{margin:6px 0 0}
.month{margin:0 0 12px;padding:14px 16px;border:1px solid #e5e5e5;border-radius:16px}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;min-height:28px}.row span:first-child{color:#707070}.row b{font-weight:600;text-align:right}
.row small{margin-left:6px;color:#7a7a7a;font-size:13px;font-weight:400}.costs{margin-top:6px;padding-top:6px;border-top:1px solid #eee}.costs .row{font-size:15px;min-height:24px}
.empty{padding:48px 0;text-align:center;color:#555}
</style></head><body>
<h1>${LEDGER_TITLE}</h1><div id="app"></div>
<script>
(function(){"use strict";
var app=document.getElementById("app"),view=null;
try{view=JSON.parse(localStorage.getItem(${JSON.stringify(LEDGER_VIEW_KEY)})||"null")}catch(e){view=null}
function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n}
function row(item){var r=el("div","row");r.appendChild(el("span","",item.label));var b=el("b","",item.value);if(item.change)b.appendChild(el("small","",item.change));r.appendChild(b);return r}
if(!view||!view.months||!view.months.length){app.appendChild(el("p","empty","아직 적은 매출이 없어요. 대화에서 이번 달 매출과 비용을 말해 주시면 여기에 적혀요."));return}
if(view.latest){var top=el("section","box");top.appendChild(el("h2","",view.latest.title));top.appendChild(el("p","line",view.latest.line));var ol=el("ol","advice");(view.latest.advice||[]).forEach(function(t){ol.appendChild(el("li","",t))});top.appendChild(ol);app.appendChild(top)}
view.months.forEach(function(m){var s=el("section","month");s.appendChild(el("h2","",m.label));(m.rows||[]).forEach(function(i){s.appendChild(row(i))});if(m.costs&&m.costs.length){var c=el("div","costs");m.costs.forEach(function(i){c.appendChild(row(i))});s.appendChild(c)}app.appendChild(s)});
})();
</script></body></html>`;
