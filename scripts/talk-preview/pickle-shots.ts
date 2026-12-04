import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import puppeteer, { type Page } from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 간편인증 대행 흐름을 375px 에서 실제로 눌러 보기(이 Mac · 실제 AI 0원 · 실제 사이트 0번 · 실제 사람 정보 0건) — PR 검사에는 넣지 않는다(크롬 필요).
 * 진짜 작업 서버 코드(scripts/agent-runner/remote — server 모드)를 검증 전용 스위치(대본 두뇌 + 가짜 홈택스 간편인증 화면)로 띄우고, 금고는 합성 미리보기의 /api/agent/vault(서버 메모리)에 둔다.
 *   "사업자등록 해 줘" → 작업 카드 [시작하기] → 본인확인 입력 카드(이름 · 생년월일 · 휴대폰) → [맡기고 시작하기]
 *   → 서버 작업 카드는 접힌 채 상태 한 줄 · 그동안 AI 가 다음 질문을 잇는다(입력창은 계속 열려 있다) → "카카오톡에서 [인증하기]를 눌러 주세요" + [인증했어요]
 *   → 승인 전에 누르면 다시 기다림 → 승인 뒤 누르면 신청서를 채우고 제출 앞에서 화면이 저절로 펼쳐진다 → 다시 시작하면 입력 카드를 묻지 않는다 → "본인 정보 지워 줘"
 * 넣는 값은 누가 봐도 가짜다(홍길동 · 19900101 · 01000000000). 그 값이 대화 서버로 가는 요청 · 이 기기의 저장소에 없는지도 본다.
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/pickle-shots.ts     포트: PORT_BASE(기본 60381)부터 세 개 — 화면 · 작업 서버 · 가짜 사이트
 * .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더(복제본)에서 돌린다.
 */
const BASE = Number(process.env.PORT_BASE || 60381);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, FAKE_PORT = BASE + 2, W = 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const FACTS = { name: "홍길동", birth: "19900101", phone: "01000000000" };
const MARKS = [FACTS.name, FACTS.birth, FACTS.phone];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(200); } };
const FIRST = "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.";

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-pickle-preview-`);
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  const { startRemote } = await import("../agent-runner/remote/main");
  const runner = await startRemote({
    ...process.env, AGENT_RUNNER_KEY: key, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_FAKE_APPROVE: "manual", AGENT_ALLOWED_ORIGINS: APP, AGENT_PORT: String(RUNNER_PORT), AGENT_LISTEN_HOST: "127.0.0.1",
    AGENT_DATA_DIR: `${data}/data`, AGENT_VAULT_KEY: `v1:${randomBytes(32).toString("base64")}`, AGENT_VAULT_API_URL: `${APP}/api/agent/vault`, AGENT_FAKE_SITE_PORT: String(FAKE_PORT), ANTHROPIC_API_KEY: undefined,
  });
  assert.ok(runner?.fake, "작업 서버(검증 전용)가 떴다");
  const fake = runner.fake;
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "20" }, stdio: "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
    await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    /* 이 화면이 서버로 보내는 모든 요청 — 본인 정보가 실려 가는 곳은 /api/agent/identity 하나여야 한다 */
    const sent: Array<{ path: string; body: string }> = [];
    page.on("request", (request) => { if (request.url().startsWith(APP)) sent.push({ path: new URL(request.url()).pathname, body: request.postData() ?? "" }); });
    await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 240_000 });

    /** 장면마다 보는 화면 규칙 — 옆으로 넘치지 않고, 입력창이 보이고 쓸 수 있고, 팝업이 없다 */
    const check = async (name: string) => {
      await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined);
      const problems = await page.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        for (const el of document.querySelectorAll("[data-talk-card], [data-talk-card] button, [data-agent-identity-card], [data-agent-identity-card] input, [data-agent-identity-card] button, [data-agent-run-card], [data-agent-run-card] button, [data-talk-choices] button, [data-talk-message], [data-talk-composer]")) {
          const box = el.getBoundingClientRect();
          if (box.width && (box.right > width + 0.5 || box.left < -0.5)) out.push(`화면 밖으로: ${(el.textContent ?? "").trim().slice(0, 14)}`);
        }
        for (const el of document.querySelectorAll("[data-agent-identity-card] input")) { const size = parseFloat(getComputedStyle(el).fontSize); if (size < 16) out.push(`입력칸 글자 ${size}px(16px 보다 작으면 아이폰이 화면을 확대한다)`); }
        for (const el of document.querySelectorAll("[data-agent-identity-card] button, [data-agent-run-card] button")) { const box = el.getBoundingClientRect(); if (box.height && box.height < 36) out.push(`단추 높이 ${box.height}px: ${el.textContent}`); }
        const box = document.querySelector<HTMLTextAreaElement>("[data-talk-composer] textarea");
        if (!box) out.push("입력창이 없다");
        else if (!document.querySelector("[data-agent-run-card][data-big]")) {
          const rect = box.getBoundingClientRect();
          if (box.disabled || box.readOnly) out.push("입력창이 막혀 있다");
          if (!rect.width || !rect.height || rect.bottom > innerHeight + 0.5 || rect.top < 0) out.push("입력창이 화면에 보이지 않는다");
          const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          if (top !== box) out.push(`입력창이 가려져 있다(${top?.tagName ?? "?"})`);
        }
        if (document.querySelector("dialog[open]")) out.push("팝업(dialog)이 떠 있다");
        return [...new Set(out)];
      }, W);
      assert.deepEqual(problems, [], `${name}: ${problems.join(" · ")}`);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); }
    };
    const say = async (text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); await page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click()); };
    const lastAi = () => page.$$eval("[data-talk-message=assistant]", (els) => (els.at(-1)?.textContent ?? "").trim());
    const settle = async () => { let before = ""; await until("AI 답이 끝난다", async () => { const now = await lastAi(); const same = now === before && now.length > 0; before = now; await sleep(700); return same; }, 60_000); };
    const runCard = () => page.$eval("[data-agent-run-card]", (el) => ({ status: el.getAttribute("data-status"), open: el.hasAttribute("data-open"), line: el.querySelector("[role=status]")?.textContent ?? "", approve: Boolean(el.querySelector("[data-agent-run-approve]")), images: el.querySelectorAll("img").length, buttons: [...el.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0).map((b) => (b.textContent ?? "").trim() || b.getAttribute("aria-label") || "") })).catch(() => null);
    const press = async (selector: string) => { const el = await until(`단추 ${selector}`, () => page.$(selector)); await el.evaluate((node) => { (node as HTMLElement).scrollIntoView({ block: "center" }); (node as HTMLElement).click(); }); };
    const bottom = async () => { await page.evaluate(() => { const card = document.querySelector("[data-agent-run-card], [data-agent-identity-card]"); card?.scrollIntoView({ block: "center" }); }); await sleep(400); };

    // ① 사업을 말하고 → "사업자등록 해 줘" → 작업 카드
    await say(FIRST);
    await until("첫 질문과 보기 칩", () => page.$("[data-talk-choices] button")); await settle();
    await say("사업자등록 해 줘");
    await until("작업 카드", () => page.$("[data-talk-card=task] [data-talk-start]")); await settle();
    const cardLine = await page.$eval("[data-talk-card=task]", (el) => el.textContent ?? "");
    assert.ok(/카카오톡 승인/.test(cardLine), `작업 카드의 한 줄: 손님 몫은 앱 승인 — ${cardLine.slice(0, 80)}`);
    await page.$eval("[data-talk-card=task]", (el) => el.scrollIntoView({ block: "center" })); await sleep(300);
    await check("01-작업카드-시작하기");

    // ② [시작하기] → 본인확인 입력 카드(한 번만)
    await press("[data-talk-card=task] [data-talk-start]");
    await until("본인확인 입력 카드", () => page.$("[data-agent-identity-card]"));
    assert.equal(fake.identityRequests.length, 0);
    await bottom(); await check("02-본인확인-입력카드");
    // 틀린 모양은 어느 칸인지만 알려 준다
    await page.type("[data-agent-identity-card] input[name=name]", FACTS.name, { delay: 5 });
    await page.type("[data-agent-identity-card] input[name=birth]", "1990", { delay: 5 });
    await page.type("[data-agent-identity-card] input[name=phone]", FACTS.phone, { delay: 5 });
    await press("[data-agent-identity-save]");
    await until("칸 안내", () => page.$("[data-agent-identity-card] [role=alert]"));
    await bottom(); await check("03-본인확인-틀린칸-안내");
    await page.type("[data-agent-identity-card] input[name=birth]", "0101", { delay: 5 });
    await bottom(); await check("04-본인확인-입력함");
    await press("[data-agent-identity-save]");

    // ③ 서버 작업 카드는 접힌 채 상태 한 줄 · AI 는 다음 질문을 잇는다
    await until("서버 작업 카드", () => page.$("[data-agent-run-card][data-layout=inline]"));
    assert.equal(await page.$("[data-agent-identity-card]"), null, "맡기면 입력 카드는 사라진다");
    const working = await until("진행 중 한 줄", async () => { const now = await runCard(); return now && now.status === "running" && now.line ? now : null; }, 30_000);
    assert.equal(working.open, false, "진행 중에는 접혀 있다"); assert.equal(working.images, 0, "접힌 카드에는 서버 화면 그림이 없다"); assert.ok(working.buttons.includes("화면 보기"), "[화면 보기]가 있다");
    await bottom(); await check("05-진행중-상태한줄-접힘");
    await until("AI 가 받았다고 답한다", async () => /받았어요/.test(await lastAi())); await settle();
    await page.evaluate(() => document.querySelector("[data-talk-composer]")?.scrollIntoView({ block: "end" })); await sleep(300);
    await check("06-AI가-이어서-질문");

    // ④ 인증 요청까지 서버가 했다 → "카카오톡에서 [인증하기]를 눌러 주세요" + [인증했어요]
    const waiting = await until("앱 승인 차례", async () => { const now = await runCard(); return now?.approve ? now : null; }, 60_000);
    assert.equal(waiting.open, false, "앱 승인 차례에도 화면은 접혀 있다"); assert.equal(waiting.images, 0);
    assert.match(waiting.line, /카카오톡에서 \[인증하기\]를 눌러 주세요/); assert.ok(waiting.buttons.includes("인증했어요") && waiting.buttons.includes("화면 보기"));
    assert.equal(fake.identityRequests.length, 1, "서버 브라우저가 인증 요청을 한 번 보냈다");
    assert.deepEqual({ name: fake.identityRequests[0].name, birth: fake.identityRequests[0].birth, phone: fake.identityRequests[0].phonePrefix + fake.identityRequests[0].phone, agreed: fake.identityRequests[0].agreed }, { ...FACTS, agreed: true }, "금고의 값이 그 칸에 들어갔다");
    await bottom(); await check("07-카카오톡-승인-안내");

    // ⑤ 서버가 기다리는 동안에도 대화는 이어진다 — 보기 칩으로 답하고, 글로도 보낸다
    const before = await page.$$eval("[data-talk-message]", (els) => els.length);
    const chip = await page.$("[data-talk-choices] button");
    if (chip) await chip.evaluate((el) => (el as HTMLElement).click()); else await say("한 달에 80만원쯤 써요");
    await until("대화가 이어진다", async () => (await page.$$eval("[data-talk-message]", (els) => els.length)) >= before + 2, 30_000); await settle();
    assert.ok((await runCard())?.approve, "대화를 해도 서버 작업은 그대로 기다린다");
    await page.evaluate(() => document.querySelector("[data-talk-composer]")?.scrollIntoView({ block: "end" })); await sleep(300);
    await check("08-기다리는-동안-대화-계속");

    // ⑥ [화면 보기]로 펼쳐 볼 수 있다 → 접기
    await press("[data-agent-run-card] [data-agent-run-open]");
    await until("펼쳐진다", async () => (await runCard())?.open);
    await sleep(1500); await bottom(); await check("09-화면보기-펼침");
    await press("[data-agent-run-card] button[aria-label=접기]");
    await until("접힌다", async () => (await runCard())?.open === false);

    // ⑦ 승인 전에 [인증했어요] → 다시 기다림. 승인 뒤 → 신청서를 채우고 제출 앞에서 저절로 펼친다
    await press("[data-agent-run-card] [data-agent-run-done=approve]");
    const again = await until("아직 승인 전", async () => { const now = await runCard(); return now?.approve && /아직 승인 전/.test(now.line) ? now : null; }, 30_000);
    assert.equal(again.open, false);
    await bottom(); await check("10-아직-승인전");
    fake.approve();
    await press("[data-agent-run-card] [data-agent-run-done=approve]");
    const submit = await until("제출 앞에서 펼친다", async () => { const now = await runCard(); return now && now.status === "needs_human" && !now.approve && now.open ? now : null; }, 90_000);
    assert.ok(submit.buttons.includes("다 했어요"), "본인이 직접 하는 단계(제출)에서는 화면이 저절로 펼쳐진다");
    assert.equal(fake.submissions.length, 0, "서버는 제출하지 않았다"); assert.equal(fake.identityRequests.length, 1, "인증 요청은 한 번뿐");
    await sleep(1500); await bottom(); await check("11-제출은-직접-화면펼침");

    // ⑧ 본인 정보는 대화 서버 · 이 기기에 없다
    const carried = sent.filter((item) => MARKS.some((mark) => item.body.includes(mark)));
    assert.deepEqual([...new Set(carried.map((item) => item.path))], ["/api/agent/identity"], "본인 정보가 실려 간 곳은 /api/agent/identity 뿐");
    assert.ok(sent.some((item) => item.path === "/api/talk" && item.body.includes("본인 정보를 맡겼어요")), "대화에는 정해진 한마디만 갔다");
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
    for (const mark of MARKS) assert.ok(!kept.includes(mark), "이 기기의 저장소에 본인 정보가 없다");
    const shown = await page.evaluate(() => document.body.innerText);
    for (const mark of [FACTS.birth, FACTS.phone]) assert.ok(!shown.includes(mark), "대화 화면 글에 생년월일 · 번호가 없다");

    // ⑨ 멈추고 다시 시작 — 이번에는 입력 카드를 묻지 않는다(금고 재사용)
    await page.evaluate(async () => { for (const name of Object.keys(localStorage).filter((item) => item.startsWith("oneulstart.agent.run."))) { const saved = JSON.parse(localStorage.getItem(name) ?? "{}") as { runId?: string }; if (saved.runId) await fetch(`/api/agent/runs/${saved.runId}/stop`, { method: "POST" }); } });
    await until("작업이 멈춘다", async () => ["stopped", "failed", "done"].includes((await runCard())?.status ?? ""), 30_000);
    await say("사업자등록 해 줘");
    await until("새 작업 카드", async () => (await page.$$("[data-talk-card=task] [data-talk-start]")).length >= 1, 30_000); await settle();
    await page.$$eval("[data-talk-card=task] [data-talk-start]", (els) => (els.at(-1) as HTMLElement).click());
    await until("바로 서버 작업이 시작된다", async () => { const cards = await page.$$("[data-agent-run-card][data-status=running], [data-agent-run-card][data-status=needs_human]"); return cards.length >= 1; }, 30_000);
    assert.equal(await page.$("[data-agent-identity-card]"), null, "다음부터는 다시 묻지 않는다");
    await until("다시 앱 승인 차례", async () => (await page.$$("[data-agent-run-approve]")).length >= 1, 60_000);
    assert.equal(fake.identityRequests.length, 2);
    await page.$eval("[data-agent-run-approve]", (el) => el.scrollIntoView({ block: "center" })); await sleep(400);
    await check("12-다음부터-묻지않음");

    // ⑩ "본인 정보 지워 줘" → 금고에서 지운다
    await say("본인 정보 지워 줘");
    await until("지웠다는 답", async () => /지웠어요/.test(await lastAi()), 30_000); await settle();
    assert.deepEqual(await page.evaluate(async () => (await (await fetch("/api/agent/identity")).json()) as unknown), { saved: false, available: true }, "지우면 받지 않은 상태로 돌아간다");
    await page.evaluate(() => document.querySelector("[data-talk-composer]")?.scrollIntoView({ block: "end" })); await sleep(300);
    await check("13-본인정보-지우기");
    console.log("pickle-shots: 입력 카드 한 번 → 서버가 인증 요청까지 → 카카오톡 승인 안내 → 대화 계속 → 제출은 직접 · 값은 대화 서버와 이 기기에 없음 통과");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
    rmSync(data, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
