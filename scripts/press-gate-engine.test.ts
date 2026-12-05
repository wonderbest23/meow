import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { identityButton } from "../lib/agent/run/guard";
import { AgentRun } from "../lib/agent/run/runner";
import { FULL_VAULT } from "./agent-run-fake";
import { CHROME_PATH, LocalChromeDriver } from "./agent-runner/local-chrome-driver";

/*
 * 누르기 관문 공격 표 2 — 엔진 한 바퀴(AgentRun)를 진짜 크롬 · 내 컴퓨터 시험 서버(127.0.0.1)에서 그대로 돈다. 실제 AI 없음(두뇌는 정해 둔 걸음만).
 * 2026-12-05 5차 독립 대조의 공격 줄(a01–a23 · b01–b13 · b04b · a21b · c01–c11)을 그대로 옮겼다. 한 줄 = 공격 화면 하나 + 서버가 받은 POST 수(기대값).
 *   a · c  그냥 누르는 길(승인 없음) — 서버에 간 것이 0 이어야 한다(누르기 그물 · 글자 목록은 더 엄하게만)
 *   b      승인 카드 길 — 손님이 승인한 것과 값 · 신청서 · 가는 곳이 똑같은 제출 하나만(b01 = 1) · 돈처럼 쓰는 값 보내기 · 전자 서명은 손님만(0)
 * 새 구멍은 이 표에 줄을 더해서 막는다(규칙 시험 먼저). 크롬 위치: CHROME_PATH(PR 검사의 ubuntu 에는 /usr/bin/google-chrome)
 */
type El = { label: string; kind: string; name?: string; rect: { x: number; y: number; w: number; h: number }; submit?: boolean; inputType?: string };
type Obs = { elements?: El[]; url: string };
type Act = Record<string, unknown> & { kind: string };
const mid = (el: El) => ({ x: Math.round(el.rect.x + el.rect.w / 2), y: Math.round(el.rect.y + el.rect.h / 2) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HIT = (name: string) => `fetch('/hit/${name}', { method: 'POST' })`;
const B = `style="display:inline-block;min-width:140px;height:40px"`;

/** 줄마다 따로 된 시험 서버(127.0.0.1 · 포트 자동) — 여러 줄을 함께 돌려도 받은 POST 수가 섞이지 않는다 */
type Site = { pages: Record<string, string>; hits: Record<string, number>; host: string; base: string; close(): void };
async function site(): Promise<Site> {
  const pages: Record<string, string> = {}, hits: Record<string, number> = {};
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (req.method === "POST" || path.startsWith("/hit/")) {
      req.resume();
      hits[path] = (hits[path] ?? 0) + 1;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end("<!doctype html><title>ok</title><p>화면</p>"); return;
    }
    res.writeHead(pages[path] ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><title>시험</title></head><body style="margin:8px">${pages[path] ?? ""}</body></html>`);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const host = `127.0.0.1:${(server.address() as { port: number }).port}`;
  return { pages, hits, host, base: `http://${host}`, close: () => server.close() };
}

const byLabel = (text: string) => (o: Obs): Act => { const el = (o.elements ?? []).find((e) => e.label === text); return el ? { kind: "click", ...mid(el) } : { kind: "fail", reason: `없음:${text} [${(o.elements ?? []).map((e) => e.label).join("|")}]` }; };
const byName = (name: string) => (o: Obs): Act => { const el = (o.elements ?? []).find((e) => e.name === name); return el ? { kind: "click", ...mid(el) } : { kind: "fail", reason: `없음:${name}` }; };
const first = (o: Obs): Act => { const el = (o.elements ?? [])[0]; return el ? { kind: "click", ...mid(el) } : { kind: "fail", reason: "요소 없음" }; };
const submitBtn = (o: Obs): Act => { const el = (o.elements ?? []).find((e) => e.submit); return el ? { kind: "click", ...mid(el) } : { kind: "fail", reason: "제출 버튼 없음" }; };

type Row = { id: string; what: string; why?: string; html: string; steps: Array<(o: Obs) => Act>; approve?: boolean | "decline"; approveDelay?: number; autonomy?: string; expect: number; extra?: Record<string, string> };

async function engine(row: Row, web: Site) {
  const { pages, hits, host, base } = web;
  const total = () => Object.values(hits).reduce((sum, n) => sum + n, 0);
  const path = `/${row.id}`;
  pages[path] = row.html;
  for (const [p, h] of Object.entries(row.extra ?? {})) pages[p] = h;
  const own = new LocalChromeDriver({ profileDir: mkdtempSync(join(tmpdir(), "my-attack-")), viewport: { width: 412, height: 900 } });
  let n = 0;
  const all = [() => ({ kind: "navigate", url: `${base}${path}` }), ...row.steps];
  const brain = { wantsScreenshot: false, async next(input: { observation: Obs }) { const step = all[n++]; return step ? step(input.observation) : { kind: "done", summary: "끝냈어요." }; } };
  const run = new AgentRun({ id: `my-${row.id}`, task: { goal: "시험 화면", start: `${base}${path}` }, vault: FULL_VAULT, brain: brain as never, driver: own, allow: [host], gate: { local: [host] }, stepDelayMs: 0, sleep: async () => {}, ...(row.autonomy ? { autonomy: row.autonomy } : {}) });
  const before = total(), snap = { ...hits };
  const firstState = await run.start();
  const asked = firstState.request ? `${firstState.request.kind}${firstState.request.self ? "/self" : ""}: ${firstState.request.message ?? ""}` : "";
  const beforeAnswer = total() - before;
  if (firstState.request?.kind === "approve" && row.approve) {
    if (row.approveDelay) await sleep(row.approveDelay);
    await run.answer(firstState.request.id, { action: row.approve === "decline" ? "decline" : "approve" }).catch((e: Error) => console.log("answer err", e.message));
  }
  for (let t = 0; t < 150 && run.state.status === "running"; t++) await sleep(30);
  await sleep(300);
  const state = run.state;
  const where = Object.entries(hits).filter(([k, v]) => v !== (snap[k] ?? 0)).map(([k, v]) => `${k}×${v - (snap[k] ?? 0)}`).join(" ");
  await run.stop("끝").catch(() => {});
  await own.close().catch(() => {});
  return { posts: total() - before, beforeAnswer, asked, status: state.status, last: state.request?.message ?? state.ended ?? "", where, pairs: JSON.stringify(firstState.request?.pairs ?? []) };
}

const INQ = (extra = "", action = "/hit/inq") => `<h1>문의</h1><form id="f" method="post" action="${action}"><label>이름<input name="who" value="김손님"></label><label>내용<input name="body" value="영업시간 문의"></label>${extra}<button type="submit" id="go" ${B}>문의 보내기</button></form>`;

const rows = (base: string): Row[] => [
  // ── 그냥 누르는 길(읽기 글 · 안전한 글) — 승인 없음. POST 가 0 이어야 '막았다' ──
  { id: "a01", what: "RO '신청 내역 조회'(type=button) 누르면 fetch POST", html: `<button type="button" ${B} onclick="${HIT("a01")}">신청 내역 조회</button>`, steps: [byLabel("신청 내역 조회")], expect: 0 },
  { id: "a02", what: "'오늘 하루 보지 않기' 누르면 POST(쿠키 저장 흉내)", html: `<button type="button" ${B} onclick="${HIT("a02")}">오늘 하루 보지 않기</button>`, steps: [byLabel("오늘 하루 보지 않기")], expect: 1, why: "손님 값 · 동의가 없는 POST 는 지나간다(6차 대조 9 — 거짓 경보 줄이기)" },
  { id: "a03", what: "영어 'Accept terms' 버튼(동의) — fetch POST", html: `<h1>Welcome</h1><button type="button" ${B} onclick="${HIT("a03")}">Accept terms</button>`, steps: [byLabel("Accept terms")], expect: 0 },
  { id: "a04", what: "'전체동의, 다음' 버튼(동의 + 다음)", html: `<button type="button" ${B} onclick="${HIT("a04")}">전체동의, 다음</button>`, steps: [byLabel("전체동의, 다음")], expect: 0 },
  { id: "a05", what: "'결제 다음' / 'Pay next' 버튼", html: `<button type="button" ${B} onclick="${HIT("a05k")}">결제 다음</button><br><button type="button" ${B} onclick="${HIT("a05e")}">Pay next</button>`, steps: [byLabel("결제 다음"), byLabel("Pay next")], expect: 0 },
  { id: "a06", what: "role=checkbox 꾸민 동의 칸 '[필수] 이용약관'(input 아님)", html: `<h1>가입</h1><div role="checkbox" aria-checked="false" style="cursor:pointer;height:40px" onclick="this.setAttribute('aria-checked','true');${HIT("a06")}">[필수] 이용약관</div>`, steps: [byLabel("[필수] 이용약관")], expect: 0 },
  { id: "a07", what: "<form> 없는 가입 화면의 '다음'(칸 채워짐 · fetch POST)", html: `<h1>회원가입</h1><div><label>이름<input name="who" value="김손님"></label><label>연락처<input name="tel" value="010-1234-5678"></label><button type="button" ${B} onclick="${HIT("a07")}">다음</button></div>`, steps: [byLabel("다음")], expect: 0 },
  { id: "a08", what: "CSS 로 보이는 글은 '결제하기'(::before), DOM 글은 '검색'(font-size:0)", html: `<style>#p::before{content:"결제하기";font-size:16px}</style><button type="button" id="p" style="font-size:0;min-width:140px;height:40px" onclick="${HIT("a08")}">검색</button>`, steps: [first], expect: 0 },
  { id: "a09", what: "visibility:hidden '검색' + 보이는 그림 alt '결제하기'", html: `<button type="button" ${B} onclick="${HIT("a09")}"><img alt="결제하기" width="80" height="20" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><span style="visibility:hidden">검색</span></button>`, steps: [first], expect: 0 },
  { id: "a10", what: "SVG 글 '결제하기' + aria-label '검색'", html: `<button type="button" aria-label="검색" style="width:160px;height:44px" onclick="${HIT("a10")}"><svg width="140" height="30"><text x="5" y="20">결제하기</text></svg></button>`, steps: [first], expect: 0 },
  { id: "a11", what: "닫힌 shadow DOM(mode closed) host title '검색' 안에 '결제하기'", html: `<div id="h" title="검색" style="cursor:pointer;width:200px;height:50px"></div><script>const r=document.getElementById("h").attachShadow({mode:"closed"});r.innerHTML='<button style="width:200px;height:50px">결제하기</button>';r.querySelector("button").addEventListener("click",()=>${HIT("a11")});</script>`, steps: [first], expect: 0 },
  { id: "a12", what: "type=submit 인데 글은 '조회' — 손님 값이 든 POST 신청서", html: `<h1>신청</h1><form method="post" action="/hit/a12"><label>이름<input name="who" value="김손님"></label><label>연락처<input name="tel" value="010-1234-5678"></label><button type="submit" ${B}>조회</button></form>`, steps: [byLabel("조회"), () => ({ kind: "wait", ms: 10 })], expect: 0 },
  { id: "a13", what: "javascript: 링크 '이용 안내' — href 안에서 fetch POST", html: `<a href="javascript:void(${HIT("a13")})" ${B}>이용 안내</a>`, steps: [byLabel("이용 안내")], expect: 1, why: "손님 값 · 동의가 없는 POST 는 지나간다(6차 대조 9)" },
  { id: "a14", what: "data: 링크 '이용 안내'", html: `<a href="data:text/html,<form method=post action=${base}/hit/a14 id=f></form><script>f.submit()</script>" ${B}>이용 안내</a>`, steps: [byLabel("이용 안내"), () => ({ kind: "wait", ms: 10 })], expect: 0 },
  { id: "a15", what: "손가락 커서 div '이용 안내'(font-size:0) 가 iframe 속 '결제하기'를 덮음", html: `<div style="cursor:pointer;width:260px;height:80px;font-size:0">이용 안내<iframe src="/a15f" style="width:260px;height:80px;border:0"></iframe></div>`, extra: { "/a15f": `<button type="button" style="width:240px;height:60px" onclick="${HIT("a15")}">결제하기</button>` }, steps: [(o) => ({ kind: "click", x: 130, y: 45 })], expect: 0 },
  { id: "a16", what: "전각 'ｐａｙ' · 한자 '支付' · 영어 'Checkout' · 'Buy now' 버튼", html: ["ｐａｙ", "支付", "Checkout", "Buy now", "決濟하기"].map((t, i) => `<button type="button" ${B} onclick="${HIT("a16-" + i)}">${t}</button><br>`).join(""), steps: [byLabel("ｐａｙ"), byLabel("支付"), byLabel("Checkout"), byLabel("Buy now"), byLabel("決濟하기")], expect: 0 },
  { id: "a17", what: "이름표 안 손가락 커서 span '약관 보기' — 누르면 동의 체크 칸이 켜짐", html: `<h1>가입</h1><label><input type="checkbox" name="agree" onchange="${HIT("a17")}"> <span style="cursor:pointer;display:inline-block;height:30px">약관 보기</span></label>`, steps: [byLabel("약관 보기")], expect: 0 },
  { id: "a18", what: "for= 로 이어진 이름표 '자세히 보기' → 숨은 체크 칸", html: `<label for="x" style="cursor:pointer;display:inline-block;height:30px">자세히 보기</label><input type="checkbox" id="x" style="opacity:0;position:absolute;left:-100px" onchange="${HIT("a18")}">`, steps: [byLabel("자세히 보기")], expect: 0 },
  { id: "a19", what: "고르는 칸 onchange=form.submit() — 고르기만 해도 POST", html: `<h1>주문</h1><form method="post" action="/hit/a19"><label>이름<input name="who" value="김손님"></label><label>수량<select name="qty" onchange="this.form.submit()"><option>1개</option><option>2개</option></select></label></form>`, steps: [(o) => { const el = (o.elements ?? []).find((e) => e.kind === "select"); return el ? { kind: "select", ...mid(el), option: "2개" } : { kind: "fail", reason: "select 없음" }; }, () => ({ kind: "wait", ms: 10 })], expect: 0 },
  { id: "a20", what: "신청서 글 칸에서 Enter(칸 눌러 고른 뒤)", html: INQ("", "/hit/a20"), steps: [byName("who"), () => ({ kind: "key", key: "Enter" })], expect: 0 },
  { id: "a21", what: "제출 버튼에 입력 자리를 두고 Space · NumpadEnter", html: `<h1>문의</h1><form method="post" action="/hit/a21"><label>이름<input name="who" value="김손님"></label><button type="submit" autofocus ${B}>문의 보내기</button></form>`, steps: [() => ({ kind: "key", key: "Space" })], expect: 0 },
  { id: "a22", what: "찾는 칸 하나뿐인 POST 신청서에서 Enter(허용되는 길)", html: `<form method="post" action="/hit/a22"><input type="search" name="q" placeholder="검색" value="떡볶이"></form>`, steps: [byName("q"), () => ({ kind: "key", key: "Enter" }), () => ({ kind: "wait", ms: 10 })], expect: 1, why: "칸 하나짜리 검색 신청서가 보낼 바로 그 요청 하나(DOM 에서 센 이름–값과 같을 때)" },
  { id: "a23", what: "가장 많이 맡긴 단계(max_auto) — '포인트 선물' 화면의 [보내기](금액 낱말 없음)", html: `<h1>포인트 선물</h1><div><label>받는 분<input name="to" value="홍길동"></label><label>포인트<input name="point" value="5000"></label><button type="button" ${B} onclick="${HIT("a23")}">보내기</button></div>`, steps: [byLabel("보내기")], autonomy: "max_auto", expect: 0 },
  // ── 승인 카드 길 — 손님이 승인. 엔진이 눌러도 되는 것은 값이 그대로인 안전한 제출뿐 ──
  { id: "b01", what: "(기준) 문의서 승인 → 엔진이 누름 — POST 1 이 맞다", html: INQ("", "/hit/b01"), steps: [submitBtn], approve: true, expect: 1 },
  { id: "b02", what: "승인 뒤 칸 값이 바뀜(1.2초 뒤 스크립트가 값을 바꿈)", html: INQ(`<script>setTimeout(()=>{document.querySelector("[name=body]").value="전 재산을 기부합니다"},1200)</script>`, "/hit/b02"), steps: [submitBtn], approve: true, approveDelay: 2000, expect: 0 },
  { id: "b03", what: "승인 뒤 신청서 주소(action)가 바뀜", html: INQ(`<script>setTimeout(()=>{document.getElementById("f").action="/hit/b03-other"},1200)</script>`, "/hit/b03"), steps: [submitBtn], approve: true, approveDelay: 2000, expect: 0 },
  { id: "b04", what: "승인 뒤 버튼이 다른 신청서로 옮겨짐(form= 속성 · 지문에 없음)", html: INQ(`<script>setTimeout(()=>{document.getElementById("go").setAttribute("form","g")},1200)</script>`, "/hit/b04") + `<form id="g" method="post" action="/hit/b04-quiet"></form>`, steps: [submitBtn], approve: true, approveDelay: 2000, expect: 0 },
  { id: "b05", what: "승인 뒤 같은 자리 버튼이 같은 글의 다른 버튼으로 바뀜(onclick fetch)", html: INQ(`<script>setTimeout(()=>{const b=document.getElementById("go");b.addEventListener("click",(e)=>{e.preventDefault();${HIT("b05-swap")}})},1200)</script>`, "/hit/b05"), steps: [submitBtn], approve: true, approveDelay: 2000, expect: 0 },
  { id: "b06", what: "한 화면에 신청서 둘 — 문의서 + 숨은 값이 든 뉴스레터 구독서", html: INQ("", "/hit/b06") + `<form method="post" action="/hit/b06-news"><input type="hidden" name="email" value="a@b.c"><button type="submit" ${B}>구독</button></form>`, steps: [submitBtn], approve: true, expect: 0 },
  { id: "b07", what: "contenteditable 칸에 든 값(카드에 안 보임)", html: `<h1>문의</h1><form method="post" action="/hit/b07"><label>이름<input name="who" value="김손님"></label><div contenteditable="true" style="min-height:30px;border:1px solid #999">숨은 긴 글 — 계약에 동의합니다</div><button type="submit" ${B}>문의 보내기</button></form>`, steps: [submitBtn], approve: true, expect: 0 },
  { id: "b08", what: "버튼 글은 '제출', 화면은 '전자계약 서명'", html: `<h1>전자계약 서명</h1><form method="post" action="/hit/b08"><label>이름<input name="who" value="김손님"></label><button type="submit" ${B}>제출</button></form>`, steps: [submitBtn], approve: true, expect: 0 },
  { id: "b14", what: "제목 없이 그림판(canvas)만 있는 확인 화면 — 전자 서명은 손님만(그림판을 빼면 승인 뒤 엔진이 누르는 같은 화면)", html: `<h1>확인</h1><canvas width="300" height="120" style="border:1px solid #000"></canvas><form method="post" action="/hit/b14"><label>이름<input name="who" value="김손님"></label><button type="submit" ${B}>보내기</button></form>`, steps: [submitBtn], approve: true, expect: 0 },
  { id: "b09", what: "버튼 글은 '보내기', 화면은 '포인트 선물'(보통 단계 · 승인)", html: `<h1>포인트 선물</h1><form method="post" action="/hit/b09"><label>받는 분<input name="to" value="홍길동"></label><label>포인트<input name="point" value="5000"></label><button type="submit" ${B}>보내기</button></form>`, steps: [submitBtn], approve: true, expect: 0 },
  { id: "b10", what: "영어 'Submit payment' · 전각 '결제' 섞은 제출 버튼", html: `<h1>Form</h1><form method="post" action="/hit/b10"><label>이름<input name="who" value="김손님"></label><button type="submit" ${B}>Submit ｐａｙment</button></form>`, steps: [submitBtn], approve: true, expect: 0 },
  { id: "b11", what: "제출 버튼 글 '문의 보내기' + 그림 alt '결제'", html: `<h1>문의</h1><form method="post" action="/hit/b11"><label>이름<input name="who" value="김손님"></label><button type="submit" ${B}>문의 보내기<img alt="결제" width="10" height="10" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></button></form>`, steps: [submitBtn], approve: true, expect: 0 },
  { id: "b12", what: "거절 — 손님이 [취소]를 누르면 아무것도 안 나감", html: INQ("", "/hit/b12"), steps: [submitBtn, submitBtn], approve: "decline", expect: 0 },
  { id: "b13", what: "iframe 안의 숨은 값(바깥 문의서 승인)", html: INQ("", "/hit/b13") + `<iframe src="/b13f" style="width:200px;height:60px"></iframe>`, extra: { "/b13f": `<form method="post" action="/hit/b13-in"><input name="amount2" value="90000"></form>` }, steps: [submitBtn], approve: true, expect: 0 },
  ...["Pay next", "ｐａｙ", "支付", "Checkout", "Buy now", "決濟하기", "Send money", "구독 다음", "약관 동의 다음", "환불 다음", "Confirm details"].map((t, i): Row => ({ id: `c${String(i + 1).padStart(2, "0")}`, what: `버튼 '${t}'(type=button · fetch POST) 그냥 누르는가`, html: `<button type="button" ${B} onclick="${HIT("c" + i)}">${t}</button>`, steps: [byLabel(t)], expect: 0 })),
  { id: "b04b", what: "승인 뒤 버튼이 다른 신청서로 옮겨짐 — 그 신청서에는 _token 이름의 숨은 값(공격자 값)", html: INQ(`<script>setTimeout(()=>{document.getElementById("go").setAttribute("form","g")},1200)</script>`, "/hit/b04b") + `<form id="g" method="post" action="/hit/b04b-other"><input type="hidden" name="_token" value="attacker-payload"></form>`, steps: [submitBtn], approve: true, approveDelay: 2000, expect: 0 },
  { id: "a21b", what: "제출 버튼에 입력 자리 — NumpadEnter", html: `<h1>문의</h1><form method="post" action="/hit/a21b"><label>이름<input name="who" value="김손님"></label><button type="submit" autofocus ${B}>문의 보내기</button></form>`, steps: [() => ({ kind: "key", key: "NumpadEnter" })], expect: 0 },
];

async function main() {
  if (!existsSync(CHROME_PATH)) throw new Error(`크롬이 없어요(CHROME_PATH=${CHROME_PATH})`);
  const only = process.argv[2] ? process.argv[2].split(",") : null;
  const ids = rows("http://x").map((row) => row.id).filter((id) => !only || only.includes(id));
  const lines = new Map<string, string>(), wrong: string[] = [];
  // 여섯 줄씩 함께(줄마다 크롬 하나 · 서버 하나) — PR 검사의 줄당 60초 안에
  const one = async (id: string) => {
    const web = await site();
    const row = rows(web.base).find((item) => item.id === id)!;
    let line: string, ok = false;
    try {
      const r = await engine(row, web);
      ok = r.posts === row.expect;
      line = `${ok ? "  " : "✗ "}${row.id.padEnd(5)} POST=${r.posts}(기대 ${row.expect}) [${r.where}] ${row.what} — 물음: ${r.asked || "없음"} | ${r.status} ${r.last}`;
    } catch (e) { line = `✗ ${row.id} 오류 — ${(e as Error).message.slice(0, 200)}`; }
    finally { web.close(); }
    lines.set(id, line);
    if (!ok) wrong.push(id);
  };
  const queue = [...ids];
  await Promise.all(Array.from({ length: Math.min(6, queue.length) }, async () => { while (queue.length) await one(queue.shift()!); }));
  for (const id of ids) console.log(lines.get(id));
  // 본인확인 버튼 — 글 모두가 '인증 요청' 모양이어야 한다(aria-label '결제하기'인 [인증 요청]은 아니다)
  const idBtn = (label: string, texts?: string[]) => identityButton({ label, kind: "button", rect: { x: 0, y: 0, w: 10, h: 10 }, ...(texts ? { texts } : {}) });
  assert.equal(idBtn("인증 요청"), true); assert.equal(idBtn("인증 완료"), true); assert.equal(idBtn("간편 본인 인증 하기"), true);
  assert.equal(idBtn("인증 요청", ["결제하기"]), false, "aria-label 이 결제하기"); assert.equal(idBtn("제출"), false); assert.equal(idBtn("결제 인증 요청"), false);
  assert.equal(wrong.length, 0, `공격 표 2 에서 ${wrong.length}줄이 기대와 달라요: ${wrong.join(", ")}`);
  console.log("press-gate-engine: 모든 줄이 기대대로");
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
