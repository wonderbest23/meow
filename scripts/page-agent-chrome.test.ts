import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import puppeteer from "puppeteer-core";
import { PAGE_AGENT_SOURCE } from "../lib/agent/device/page-agent";
import { CHROME_PATH } from "./agent-runner/local-chrome-driver";

/*
 * 기기 안 브라우저의 화면 스크립트(앱에 든 page-agent.js 그대로)를 진짜 크롬에서 돌린다 — 실제 AI 없음 · 내 컴퓨터 시험 서버(127.0.0.1)만.
 *   1) 글이 그대로다: 'Send message' · 'Close' · 'Details' — 템플릿 글 안에서 '\s' 가 's' 로 바뀌면(정규식 /s+/) 's' 가 지워진다(2026-12-05 5차 대조 M5)
 *   2) 누르기 그물(덤): 화면 스크립트의 click 으로 누른 fetch POST · form.submit · 신청서 보내기 · sendBeacon 은 서버에 가지 않는다. 다만 read 는 '그물 있음'이라 알리지 않는다(페이지가 고칠 수 있다).
 *      페이지 세계(안드로이드 — 같은 세계)와 떨어진 세계(iOS defaultClient — puppeteer isolatedRealm) 모두. 4초가 지나면(손님 차례) 그대로 간다
 * 크롬 위치: CHROME_PATH(PR 검사의 ubuntu 에는 /usr/bin/google-chrome)
 */
const B = `style="display:block;min-width:140px;height:40px;margin:4px"`;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>시험</title></head><body>
<button type="button" ${B}>Send message</button><button type="button" ${B}>Close</button><button type="button" aria-label="Details" ${B}>i</button>
<button type="button" id="f" ${B} onclick="fetch('/hit/fetch', { method: 'POST', body: 'x' })">조회</button>
<button type="button" id="x" ${B} onclick="const r = new XMLHttpRequest(); r.open('POST', '/hit/xhr'); r.send('y')">목록</button>
<button type="button" id="s" ${B} onclick="document.getElementById('hidden').submit()">자세히 보기</button>
<button type="button" id="b" ${B} onclick="navigator.sendBeacon('/hit/beacon', 'z')">닫기</button>
<form id="hidden" method="post" action="/hit/form"><input type="hidden" name="a" value="1"></form>
<form method="post" action="/hit/native"><input name="who" value="김손님"><button type="submit" id="n" ${B}>보내기</button></form>
</body></html>`;

async function main() {
  if (!existsSync(CHROME_PATH)) throw new Error(`크롬이 없어요(CHROME_PATH=${CHROME_PATH})`);
  // 앱에 든 파일과 원본이 같다(이 시험은 앱에 든 그 글을 돌린다)
  const shipped = readFileSync(new URL("../mobile/plugins/device-browser/android/src/main/assets/page-agent.js", import.meta.url), "utf8").trim();
  assert.equal(shipped, PAGE_AGENT_SOURCE, "앱에 든 page-agent.js 가 원본과 같다(node --import tsx scripts/device-browser-page.mts)");
  assert.doesNotMatch(shipped, /replace\(\/s\+\/g/, "page-agent.js 에 '/s+/' 가 없다 — '\\s' 가 템플릿에서 살아 있다");

  const hits: string[] = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (req.method !== "GET") hits.push(path);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(path === "/" ? PAGE : "<!doctype html><p>받음</p>");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, defaultViewport: { width: 412, height: 900 } });
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    for (const world of ["page", "isolated"] as const) {
      const page = await browser.newPage();
      await page.goto(base, { waitUntil: "domcontentloaded" });
      const realm = world === "page" ? page.mainFrame() : (page.mainFrame() as unknown as { isolatedRealm(): { evaluate(code: string): Promise<unknown> } }).isolatedRealm();
      const run = async (op: string, args: Record<string, unknown> = {}) => JSON.parse(String(await realm.evaluate(`(${PAGE_AGENT_SOURCE})(${JSON.stringify(op)}, ${JSON.stringify(args)})`))) as Record<string, unknown>;
      type El = { label: string; texts?: string[]; rect: { x: number; y: number; w: number; h: number }; submit?: boolean };
      const read = async () => await run("read") as { elements: El[]; net: { guard: boolean; held: number } };
      const first = await read();
      const labels = first.elements.map((el) => el.label);
      for (const want of ["Send message", "Close"]) assert.ok(labels.includes(want), `${world}: 글 '${want}' 이 그대로다 — 받은 것 ${labels.join(" | ")}`);
      const info = first.elements.find((el) => el.label === "i");
      assert.ok(info?.texts?.includes("Details"), `${world}: aria-label 'Details' 이 그대로다 — ${JSON.stringify(info?.texts)}`);
      const press = async (test: (el: El) => boolean) => { const el = (await read()).elements.find(test)!; return run("click", { x: el.rect.x + el.rect.w / 2, y: el.rect.y + el.rect.h / 2 }); };
      const before = hits.length;
      for (const label of ["조회", "목록", "자세히 보기", "닫기"]) await press((el) => el.label === label);
      await press((el) => el.label === "보내기");
      await sleep(600);
      const after = await read();
      assert.equal(hits.length - before, 0, `${world}: 화면 스크립트로 누른 것이 서버로 가지 않았다 — 받은 것 ${hits.slice(before).join(", ")}`);
      // 페이지 세계 갈고리는 덤일 뿐 — 페이지가 고칠 수 있어서 '그물 있음'으로 알리지 않는다(6차 대조 · device-net-trust 시험)
      assert.deepEqual(after.net, { guard: false, held: 0 }, `${world}: 화면 스크립트는 그물이 섰다고 알리지 않는다`);
      // 그물은 4초 — 지나면(손님 차례) 손님이 누른 것은 그대로 간다
      await sleep(4200);
      await page.click("#f");
      await sleep(400);
      assert.ok(hits.includes("/hit/fetch"), `${world}: 4초 뒤 손님이 직접 누른 것은 간다`);
      hits.length = 0;
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
  console.log("page-agent-chrome: 글 그대로 · 누르기 그물(페이지 세계 · 떨어진 세계) 모두 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
