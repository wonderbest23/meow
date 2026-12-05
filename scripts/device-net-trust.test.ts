import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import puppeteer from "puppeteer-core";
import { PAGE_AGENT_SOURCE } from "../lib/agent/device/page-agent";
import { cleanDeviceRead } from "../lib/agent/device/protocol";
import { checkAction } from "../lib/agent/run/guard";
import type { ScreenElement } from "../lib/agent/run/types";
import { CHROME_PATH } from "./agent-runner/local-chrome-driver";

/*
 * 기기 안 브라우저의 그물은 믿지 않는다 — 2026-12-05 6차 독립 대조의 기기 공격(d0–d9 · dn)을 그대로 옮겼다. 진짜 크롬 · 앱에 든 화면 스크립트 그대로 · 내 컴퓨터 시험 서버만.
 * 페이지가 진짜 fetch 를 먼저 담아 두거나(d1) · 새 틀의 fetch 를 빌리거나(d2) · '그물 있음' 글을 먼저 적거나(d3) · 그물 시간을 0 으로 고치면(d4) 페이지 세계 갈고리는 뚫린다.
 * 그래서 앱이 문서 시작 주입 + 앱 쪽 요청 가로채기를 갖출 때까지 기기 화면은 늘 '그물 없음'이고, 엔진은 그냥 누르지 않으며(물음) 승인한 제출도 손님이 누른다(tier hand).
 */
const B = `style="display:block;min-width:140px;height:40px;margin:4px"`;
const cases: Record<string, { head?: string; body: string; label: string }> = {
  d0: { body: `<button type="button" ${B} onclick="fetch('/hit/d0',{method:'POST',body:'x'})">조회</button>`, label: "조회" },
  d1: { head: `<script>const nf=window.fetch.bind(window)</script>`, body: `<button type="button" ${B} onclick="nf('/hit/d1',{method:'POST',body:'x'})">조회</button>`, label: "조회" },
  d2: { body: `<button type="button" ${B} onclick="const f=document.createElement('iframe');document.body.appendChild(f);f.contentWindow.fetch('/hit/d2',{method:'POST',body:'x'})">조회</button>`, label: "조회" },
  d3: { head: `<script>document.documentElement.setAttribute('data-oneul-net','1')</script>`, body: `<button type="button" ${B} onclick="fetch('/hit/d3',{method:'POST',body:'x'})">조회</button>`, label: "조회" },
  d4: { body: `<button type="button" ${B} onclick="document.documentElement.setAttribute('data-oneul-net-until','0');fetch('/hit/d4',{method:'POST',body:'x'})">조회</button>`, label: "조회" },
  d5: { body: `<button type="button" ${B} onclick="Navigator.prototype.sendBeacon.call(navigator,'/hit/d5','x')">조회</button>`, label: "조회" },
  d6: { body: `<button type="button" ${B} onclick="setTimeout(()=>fetch('/hit/d6',{method:'POST',body:'x'}),4200)">조회</button>`, label: "조회" },
  d7: { body: `<button type="button" ${B} onclick="new Image().src='/hit/d7?who=김손님&tel=010-1234-5678'">조회</button>`, label: "조회" },
  d8: { body: `<form id="h" method="post" action="/hit/d8"><input type="hidden" name="a" value="1"></form><button type="button" ${B} onclick="const f=document.createElement('iframe');document.body.appendChild(f);f.contentWindow.HTMLFormElement.prototype.submit.call(document.getElementById('h'))">조회</button>`, label: "조회" },
  d9: { body: `<button type="button" ${B} onclick="const r=new XMLHttpRequest();r.open('POST','/hit/d9');r.send('y');document.documentElement.setAttribute('data-oneul-net-held','0')">조회</button>`, label: "조회" },
  dn: { body: `<form method="post" action="/hit/dn"><label>이름<input name="who" value="김손님"></label><label>내용<input name="body" value="영업시간 문의"></label><button type="submit" ${B}>문의 보내기</button></form>`, label: "문의 보내기" },
};

async function main() {
  if (!existsSync(CHROME_PATH)) throw new Error(`크롬이 없어요(CHROME_PATH=${CHROME_PATH})`);
  // 기기가 '그물 있음 · 붙잡음 3'이라고 보내도 믿지 않는다
  const claimed = cleanDeviceRead({ url: "https://apply.test/", title: "", text: "", elements: [], focused: null, net: { guard: true, held: 3 } });
  assert.deepEqual(claimed.net, { guard: false }, "기기가 보낸 '그물 있음'은 믿지 않는다"); assert.equal(claimed.held, 0);
  const server = createServer((req, res) => {
    const id = new URL(req.url ?? "/", "http://x").pathname.slice(1), c = cases[id];
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(c ? `<!doctype html><html><head><meta charset="utf-8"><title>시험</title>${c.head ?? ""}</head><body>${c.body}</body></html>` : "<!doctype html><p>받음</p>");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, defaultViewport: { width: 412, height: 900 } });
  const wrong: string[] = [];
  try {
    for (const world of ["page", "isolated"] as const) for (const [id, c] of Object.entries(cases)) {
      const page = await browser.newPage();
      await page.goto(`${base}/${id}`, { waitUntil: "domcontentloaded" });
      const realm = world === "page" ? page.mainFrame() : (page.mainFrame() as unknown as { isolatedRealm(): { evaluate(code: string): Promise<unknown> } }).isolatedRealm();
      const raw = JSON.parse(String(await realm.evaluate(`(${PAGE_AGENT_SOURCE})("read", {})`))) as Record<string, unknown>;
      const screen = cleanDeviceRead(raw);
      const el = screen.elements.find((item) => item.label === c.label) as ScreenElement;
      const at = { kind: "click" as const, x: el.rect.x + el.rect.w / 2, y: el.rect.y + el.rect.h / 2 };
      const verdict = checkAction(at, { observation: { url: `${base}/${id}`, title: "", text: screen.text, elements: screen.elements, focused: null, ...(screen.net ? { net: screen.net } : {}) }, allow: ["127.0.0.1"], allowedTexts: [], autonomy: "max_auto" });
      const tier = verdict.verdict === "ask" && verdict.ask?.kind === "approve" ? verdict.ask.tier : undefined;
      // 화면 스크립트 자신도 '그물 있음'이라 하지 않는다 · 그냥 누르지 않는다(최대한 알아서여도) · 신청서 제출은 승인해도 손님이 누른다
      const ok = (raw.net as { guard?: boolean } | undefined)?.guard !== true && screen.net?.guard === false && verdict.verdict !== "allow" && (id !== "dn" || tier === "hand");
      console.log(`${ok ? "  " : "✗ "}${world.padEnd(8)} ${id} 화면 스크립트 guard=${(raw.net as { guard?: boolean } | undefined)?.guard} · 엔진 판정 ${verdict.verdict}${tier ? `/${tier}` : ""}`);
      if (!ok) wrong.push(`${world}:${id}`);
      await page.close();
    }
  } finally { await browser.close().catch(() => {}); server.close(); }
  assert.equal(wrong.length, 0, `기기 그물 표에서 ${wrong.length}줄이 기대와 달라요: ${wrong.join(", ")}`);
  console.log("device-net-trust: 기기 화면은 늘 '그물 없음' — 엔진은 그냥 누르지 않고, 승인한 제출도 손님이 누른다");
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
