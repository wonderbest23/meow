import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";
import { approvalPairs, parsePrint } from "../lib/agent/run/approval";
import { approvedPressGate, checkAction, elementAt } from "../lib/agent/run/guard";
import { FORM_PRINT_SCRIPT, READ_SCRIPT } from "../lib/agent/run/read-script";
import type { ScreenElement } from "../lib/agent/run/types";
import { CHROME_PATH } from "./agent-runner/local-chrome-driver";

/*
 * 진짜 크롬에서 한 번 — 화면 읽기(READ_SCRIPT)와 브라우저 안 지문(FORM_PRINT_SCRIPT)이 가짜 문서가 아니라 진짜 DOM 에서도 규칙대로 도는지.
 * 네트워크 없이 page.setContent 로 글을 넣는다(외부 주소 없음). 실제 AI 없음.
 *   1) 300자 · 1500자 칸의 마지막 글자, 숨은 칸, 열린 shadow DOM 안 칸, contenteditable, 여러 개 고르기, 신청서 주소(action), 버튼 formaction 이 바뀌면 지문이 다르다 · 지문에 값이 없다 · 소금이 다르면 다르다
 *   2) 300자 값은 읽기에서 200자로 잘려 오고(read 길) — 승인한 제출 관문이 '카드에 다 보이지 않는 긴 값'으로 막는다
 *   3) 읽기가 버튼의 다른 글(aria-label) · 잘림(cut) · 보통 링크(nav) · 신청서 칸 수(formFields) · 민감한 신청서(formSensitive)를 알려 주고, 관문이 그것으로 막는다
 * 크롬 위치: CHROME_PATH(PR 검사의 ubuntu 에는 /usr/bin/google-chrome 이 있다)
 */
const LONG300 = "가".repeat(300), LONG1500 = "나".repeat(1500);
const PAGE = (patch: Partial<Record<string, string>> = {}) => `<!doctype html><html><body>
<form id="f" action="${patch.action ?? "/send"}" method="post">
  <label>메모<input name="memo" value="${patch.memo ?? LONG300}"></label>
  <label>긴 글<textarea name="long">${patch.long ?? LONG1500}</textarea></label>
  <input type="hidden" name="price" value="${patch.price ?? "1000"}">
  <select name="pick" multiple><option value="a" selected>a</option><option value="b" ${patch.pick === "c" ? "" : "selected"}>b</option><option value="c" ${patch.pick === "c" ? "selected" : ""}>c</option></select>
  <div id="ce" contenteditable="true">${patch.ce ?? "메모"}</div>
  <div id="host"></div>
  <button type="submit" formaction="${patch.formaction ?? "/x"}">제출</button>
</form>
<script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = '<input name="inner" value="${patch.inner ?? "v"}">';</script>
</body></html>`;

const SAFE = `<!doctype html><html><body style="margin:0">
<form action="/ask" method="post" style="display:flex;flex-direction:column;gap:8px;padding:8px">
  <label>예약자 <input name="who" value="테스트 손님"></label>
  <label>인원 <input name="people" value="2명"></label>
  <button type="submit" style="height:40px">제출하기</button>
</form>
<div><button type="button" aria-label="Pay now" style="height:40px">제출</button></div>
<p><a href="https://shop.example/hours" style="display:inline-block;height:30px">영업시간 보기</a> <a href="https://shop.example/give" style="display:inline-block;height:30px">후원하기</a></p>
<button id="longbtn" style="height:40px">${"검색".repeat(50)}</button>
<form action="/login"><label>비밀번호 <input type="password" name="pw"></label><button type="submit" style="height:40px">보내기</button></form>
<form action="/find"><label>검색어 <input type="search" name="q" value="커피"></label></form>
</body></html>`;

async function main() {
  if (!existsSync(CHROME_PATH)) throw new Error(`크롬이 없어요(CHROME_PATH=${CHROME_PATH}) — PR 검사의 ubuntu 에는 있어야 한다`);
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ["--no-sandbox", "--no-first-run", "--disable-gpu"] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 412, height: 900 });
    const printOf = async (html: string, salt = "salt-1") => { await page.setContent(html, { waitUntil: "load" }); return String(await page.evaluate(FORM_PRINT_SCRIPT(salt))); };

    // 1) 지문
    const p0 = await printOf(PAGE());
    assert.match(p0, /^p2:\d+:\d+:[0-9a-f]{16}$/, `지문 모양 — ${p0}`);
    assert.ok(!p0.includes("가가") && !p0.includes("1000") && !p0.includes("메모"), "지문에 값이 없다");
    assert.equal(await printOf(PAGE()), p0, "같은 화면이면 같은 지문");
    // memo · long · price · pick · ce · inner = 6칸 모두 채움
    assert.deepEqual(parsePrint(p0), { complete: true, filled: 6, total: 6 }, `칸 수 — ${p0}`);
    const changes: Array<[string, Partial<Record<string, string>>]> = [
      ["300자 칸의 마지막 글자", { memo: `${"가".repeat(299)}다` }],
      ["1500자 칸의 마지막 글자", { long: `${"나".repeat(1499)}다` }],
      ["숨은 칸", { price: "9000" }],
      ["여러 개 고르기", { pick: "c" }],
      ["contenteditable", { ce: "바뀐 메모" }],
      ["열린 shadow DOM 안 칸", { inner: "w" }],
      ["신청서 주소(action)", { action: "/evil" }],
      ["버튼 formaction", { formaction: "/evil" }],
    ];
    for (const [what, patch] of changes) assert.notEqual(await printOf(PAGE(patch)), p0, `바뀌면 지문이 다르다(진짜 크롬) — ${what}`);
    assert.notEqual(await printOf(PAGE(), "salt-2"), p0, "소금이 다르면 다르다");

    // 2) 300자 값 — 읽기 길에서 200자로 잘려 온다 · 관문이 막는다
    await page.setContent(PAGE(), { waitUntil: "load" });
    const long = await readOn(page);
    const memo = long.elements.find((el) => el.name === "memo")!;
    assert.equal(memo.value?.length, 200, "읽기는 값을 200자에서 자른다");
    const submit = long.elements.find((el) => el.label === "제출")!;
    const longGate = approvedPressGate({ el: submit, reason: "submit", url: "https://shop.example/", elements: long.elements, text: long.text, print: p0, pairs: approvalPairs(long.elements) });
    assert.equal(longGate.ok, false, "300자 값이 있는 신청서의 제출은 승인해도 엔진이 누르지 않는다");

    // 3) 엔진이 누를 수 있는 신청서 — 진짜 읽기 + 진짜 지문으로 관문 통과 · 다른 글 · 링크 · 잘린 글 · 민감한 신청서 · 찾는 칸
    await page.setContent(SAFE, { waitUntil: "load" });
    const read = await readOn(page);
    const print = String(await page.evaluate(FORM_PRINT_SCRIPT("salt-3")));
    const press = read.elements.find((el) => el.label === "제출하기")!;
    // SAFE 에는 다른 신청서(비밀번호 · 찾는 칸)도 있다 — 화면 전체가 관문 (b) 에 걸린다. 그래서 그 신청서만 남긴 화면으로 다시 본다
    const formOnly = SAFE.replace(/<form action="\/login">[\s\S]*?<\/form>/, "").replace(/<form action="\/find">[\s\S]*?<\/form>/, "");
    assert.equal(approvedPressGate({ el: press, reason: "submit", url: "https://shop.example/", elements: read.elements, text: read.text, print, pairs: approvalPairs(read.elements) }).ok, false, "같은 화면에 비밀번호 칸이 있으면 막힌다(b)");
    await page.setContent(formOnly, { waitUntil: "load" });
    const clean = await readOn(page), cleanPrint = String(await page.evaluate(FORM_PRINT_SCRIPT("salt-3")));
    const cleanPress = clean.elements.find((el) => el.label === "제출하기")!;
    const pairs = approvalPairs(clean.elements);
    assert.deepEqual(pairs, [{ name: "예약자", value: "테스트 손님" }, { name: "인원", value: "2명" }]);
    const cleanGate = approvedPressGate({ el: cleanPress, reason: "submit", url: "https://shop.example/", elements: clean.elements, text: clean.text, print: cleanPrint, pairs });
    assert.equal(cleanGate.ok, true, `진짜 크롬 — 안전한 신청서는 관문을 지난다 (${cleanPrint} · ${cleanGate.why} · ${JSON.stringify(cleanPress)})`);
    assert.equal(cleanPress.formFields, 2, "신청서 칸 수(버튼 빼고)");
    // 다른 글(aria-label 'Pay now') — 읽기가 texts 로 주고 관문이 막는다
    const payLike = read.elements.find((el) => el.label === "제출" && el.kind === "button")!;
    assert.ok(payLike.texts?.includes("Pay now"), `aria-label 이 texts 에 — ${JSON.stringify(payLike)}`);
    // 보통 링크 · 위험한 낱말 · 잘린 글 · 민감한 신청서
    const ctx = (elements: ScreenElement[], focused: number | null = null) => ({ observation: { url: "https://shop.example/", title: "", text: read.text, elements, focused, net: { guard: true } }, allow: ["shop.example"], allowedTexts: [], autonomy: "max_auto", typing: "free" as const });
    const at = (el: ScreenElement) => ({ kind: "click" as const, x: el.rect.x + 2, y: el.rect.y + 2 });
    const hours = read.elements.find((el) => el.label === "영업시간 보기")!, give = read.elements.find((el) => el.label === "후원하기")!;
    assert.equal(hours.nav, true, "보통 링크");
    assert.equal(elementAt(read.elements, at(hours).x, at(hours).y)?.label, "영업시간 보기");
    assert.equal(checkAction(at(hours), ctx(read.elements)).verdict, "allow", "위험한 낱말 없는 보통 링크는 그냥");
    assert.notEqual(checkAction(at(give), ctx(read.elements)).verdict, "allow", "후원 링크는 그냥 누르지 않는다");
    const longBtn = read.elements.find((el) => el.label.startsWith("검색검색"))!;
    assert.equal(longBtn.cut, true, "80자 넘는 글은 잘렸다고 알린다");
    assert.notEqual(checkAction(at(longBtn), ctx(read.elements)).verdict, "allow", "잘린 글의 버튼은 그냥 누르지 않는다");
    const loginSend = read.elements.filter((el) => el.label === "보내기").at(-1)!;
    assert.equal(loginSend.formSensitive, true, "비밀번호가 든 신청서");
    // 찾는 칸 하나뿐인 신청서 — Enter 그냥(입력 자리는 진짜 focus 로)
    await page.setContent(SAFE, { waitUntil: "load" });
    await page.focus("input[name=q]");
    const focusedRead = await readOn(page);
    assert.notEqual(focusedRead.focused, null, "입력 자리를 알린다");
    const q = focusedRead.elements[focusedRead.focused!];
    assert.equal(q.formFields, 1);
    assert.equal(checkAction({ kind: "key", key: "Enter" }, ctx(focusedRead.elements, focusedRead.focused)).verdict, "allow", "찾는 칸 하나뿐인 신청서의 Enter 는 그냥");
    // 버튼에 입력 자리가 있으면 그것도 알린다 — Enter 는 그 버튼을 누르는 것
    await page.focus("form[action='/login'] button");
    const onButton = await readOn(page);
    assert.equal(onButton.elements[onButton.focused!]?.label, "보내기", "버튼의 입력 자리도 알린다");
    assert.notEqual(checkAction({ kind: "key", key: "Enter" }, ctx(onButton.elements, onButton.focused)).verdict, "allow", "민감한 신청서의 버튼에서 Enter 는 그냥 누르지 않는다");
  } finally { await browser.close(); }
  console.log("form-print-chrome: 진짜 크롬에서 지문 · 읽기 · 관문 규칙 통과");
}

/** 진짜 크롬에서 화면 읽기 — 서버 브라우저 드라이버와 같은 글 · 입력 자리는 무엇이든 */
async function readOn(page: Page): Promise<{ text: string; elements: ScreenElement[]; focused: number | null }> {
  const part = await page.evaluate(READ_SCRIPT("visible")) as { text: string; elements: Array<ScreenElement & { focusedHere?: boolean }> };
  let focused: number | null = null;
  const elements = part.elements.map(({ focusedHere, ...el }, index) => { if (focusedHere) focused = index; return el; });
  return { text: part.text, elements, focused };
}

main().catch((error) => { console.error(error); process.exit(1); });
