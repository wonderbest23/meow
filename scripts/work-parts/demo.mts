import { mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import JSZip from "jszip";
import { memoryWorkStore } from "../../lib/work/checklist";
import { DEMO_ANSWER, DEMO_BUSINESS, DEMO_CASES, demoAi, demoAnswers } from "../../lib/work/demo";
import { bundleDocuments, prepareDocuments, type WorkDeps } from "../../lib/work/tool";
import { WORK_SOURCE_LABEL, WORK_STATUS_LABEL, type WorkBoard } from "../../lib/work/types";

/*
 * 서류 준비 부품 0원 시연 — 가짜 세무사 카톡 글 3종(종합소득세 · 부가세 · 사업자대출)을 넣고 목록 → 만들기 → 상황판 → 묶음까지 돈다.
 * 실제 AI · 기관 사이트 · 운영 서버를 부르지 않는다(가짜 AI = lib/work/demo.ts 의 미리 적어 둔 답).
 *
 *   node --import tsx scripts/work-parts/demo.mts                          글로만 본다(터미널)
 *   OUT=<저장소 밖 폴더> node --import tsx scripts/work-parts/demo.mts       만든 zip 도 그 폴더에 둔다
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/work-parts/demo.mts     시연 화면(/dev/work-docs)을 375px 로 눌러 캡처한다(크롬 필요)
 *     — 개발 서버를 포트 60401(PORT 로 바꾼다. 60401~60409 만)에 띄운다. .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더에서.
 */
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function text() {
  if (process.env.OUT) mkdirSync(process.env.OUT, { recursive: true });
  for (const demo of DEMO_CASES) {
    let serial = 0;
    const deps: WorkDeps = { ai: demoAi(), store: memoryWorkStore(), now: () => new Date(), today: () => TODAY, newId: () => `${demo.id}-${++serial}` };
    console.log(`\n━━ ${demo.title} ━━\n${demo.message}\n`);
    const out = await prepareDocuments(deps, { ownerHash: "demo", uploads: [{ kind: "text", text: demo.message }], business: DEMO_BUSINESS });
    if (!out.ok) { console.log(out.say); continue; }
    const show = (board: WorkBoard) => { for (const row of board.rows) console.log(`  [${WORK_STATUS_LABEL[row.status]}] ${row.item.name} (${[WORK_SOURCE_LABEL[row.item.source], row.item.where, row.item.due].filter(Boolean).join(" · ")}) — “${row.item.reason}”${row.files.length ? `\n      파일: ${row.files.map((file) => file.name).join(", ")}` : ""}${row.blanks.length ? `\n      빈칸: ${row.blanks.join(", ")}` : ""}`); };
    console.log(`→ ${out.say}`); show(out.board);
    if (out.board.unread.length) console.log(`  읽지 못한 부분: ${out.board.unread.join(" / ")}`);
    console.log(`\n손님: ${DEMO_ANSWER}`);
    const filled = await prepareDocuments(deps, { ownerHash: "demo", board: out.board.id, business: DEMO_BUSINESS, said: [DEMO_ANSWER], ...demoAnswers(out.card, DEMO_ANSWER) });
    if (!filled.ok) { console.log(filled.say); continue; }
    console.log(`→ ${filled.say}`); show(filled.board);
    const packed = await bundleDocuments(deps, { ownerHash: "demo", board: out.board.id });
    if (!packed.ok) { console.log(packed.say); continue; }
    console.log(`→ ${packed.say}\n  zip 안: ${Object.keys((await JSZip.loadAsync(packed.bundle.zip)).files).join(", ")}\n\n${packed.bundle.message.text.replace(/^/gm, "  | ")}`);
    if (process.env.OUT) writeFileSync(`${process.env.OUT}/${demo.id}_${packed.bundle.filename}`, packed.bundle.zip);
  }
}

async function shots(dir: string) {
  const port = Number(process.env.PORT || 60401);
  if (port < 60401 || port > 60409) throw new Error("포트는 60401~60409 만 쓴다");
  mkdirSync(dir, { recursive: true });
  const { default: puppeteer } = await import("puppeteer-core");
  const chrome = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const base = `http://127.0.0.1:${port}`;
  // 그 포트에 이미 떠 있는 개발 서버가 있으면 그것을 쓴다
  const running = await fetch(`${base}/dev/work-docs`).then((res) => res.ok).catch(() => false);
  const app = running ? null : spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${port}`], { stdio: ["ignore", "ignore", "inherit"], detached: true });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--lang=ko-KR"] });
  const problems: string[] = [];
  try {
    for (let tries = 0; ; tries++) { if (await fetch(`${base}/dev/work-docs`).then((res) => res.ok).catch(() => false)) break; if (tries > 240) throw new Error("개발 서버가 뜨지 않았어요"); await sleep(1000); }
    for (const demo of DEMO_CASES) {
      const page = await browser.newPage();
      await page.setViewport({ width: 375, height: 740, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await page.goto(`${base}/dev/work-docs`, { waitUntil: "networkidle2", timeout: 180_000 });
      await page.waitForSelector(`[data-demo-case=${demo.id}]`, { timeout: 60_000 });
      const snap = async (name: string) => {
        await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((node) => node.remove()));
        await page.screenshot({ path: `${dir}/${demo.id}-${name}.png` });
        // 375px 에서 옆으로 넘치는 것이 없는지 · 카드가 가운데 기둥(입력창 폭) 안에 있는지 · 카드마다 단추가 하나 이하인지
        const found = await page.evaluate(() => {
          const out: string[] = [], bar = document.querySelector("[data-talk-composer]")?.getBoundingClientRect();
          if (document.scrollingElement!.scrollWidth > 376) out.push(`화면 가로 ${document.scrollingElement!.scrollWidth}px`);
          for (const card of document.querySelectorAll("[data-work-card]")) {
            const box = card.getBoundingClientRect();
            if (bar && (box.left < bar.left - 1 || box.right > bar.right + 1)) out.push(`카드가 기둥 밖(${Math.round(box.left)}~${Math.round(box.right)})`);
            const buttons = [...card.querySelectorAll("button, a")].filter((node) => node.getBoundingClientRect().width > 0).length;
            if (buttons > 1) out.push(`카드 단추 ${buttons}개`);
            for (const node of card.querySelectorAll("*")) { const r = node.getBoundingClientRect(); if (r.width && r.right > box.right + 1) out.push(`카드 밖으로 넘친 글: ${(node.textContent || "").slice(0, 20)}`); }
          }
          return out;
        });
        for (const line of found) problems.push(`${demo.id}-${name}: ${line}`);
      };
      if (demo.id === "income") await snap("0-빈-화면");
      await page.click(`[data-demo-case=${demo.id}]`);
      await page.waitForSelector("[data-work-card]", { timeout: 30_000 });
      await sleep(400); await snap("1-목록");
      // 줄을 눌러 요청 원문을 펼친다(만든 것 · 손님이 올릴 것 하나씩)
      await page.evaluate(() => { for (const selector of ["[data-work-row=customer]", "[data-work-row=waiting]"]) document.querySelector<HTMLElement>(`${selector} summary`)?.click(); document.querySelector<HTMLElement>("[data-work-unread] summary")?.click(); document.querySelector("[data-work-card]")?.scrollIntoView({ block: "start" }); });
      await sleep(300); await snap("2-줄-펼침");
      // 빈칸 값을 말한다 → 그 값으로 다시 만든다
      await page.evaluate(() => (document.querySelector("[data-talk-choices] button") as HTMLElement | null)?.click());
      await page.waitForFunction(() => document.querySelectorAll("[data-work-card]").length >= 2, { timeout: 30_000 });
      await page.evaluate(() => { const cards = document.querySelectorAll("[data-work-card]"); cards[cards.length - 1].querySelector<HTMLElement>("[data-work-row=ready] summary")?.click(); cards[cards.length - 1].scrollIntoView({ block: "start" }); });
      await sleep(400); await snap("3-값-알려-준-뒤");
      await page.evaluate(() => { const cards = document.querySelectorAll("[data-work-card]"); (cards[cards.length - 1].querySelector("button") as HTMLElement | null)?.click(); });
      await page.waitForFunction(() => !!document.querySelector("[data-work-card] a[download]"), { timeout: 30_000 });
      await sleep(400); await snap("4-묶음");
      await page.evaluate(() => { const thread = document.querySelector("[data-talk-thread]"); if (thread) thread.scrollTop = thread.scrollHeight - thread.clientHeight - 420; });
      await sleep(300); await snap("5-안내-글");
      await page.close();
    }
  } finally { await browser.close(); if (app) try { process.kill(-app.pid!, "SIGTERM"); } catch { /* 이미 끝남 */ } }
  if (problems.length) { console.error(`화면 문제 ${problems.length}개:\n  ${problems.join("\n  ")}`); process.exit(1); }
  console.log(`캡처: ${dir} (375px · 시연 3종 · 넘침 없음 · 카드 단추 하나)`);
}

if (process.env.SHOTS) await shots(process.env.SHOTS); else await text();
