import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import puppeteer from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 자율 채팅의 진행 방식(피클 명세 01 · 02 의 구조)을 375px 에서 눌러 보기 — 이 Mac · 실제 AI 0원 · 실제 사이트 0번. PR 검사에는 넣지 않는다(크롬 필요).
 * 진짜 작업 서버 코드를 검증 전용 스위치(대본 두뇌 + 가짜 가게)로 띄우고, 대화 AI 는 미리보기 가짜 AI(scripts/synthetic-e2e/fake-anthropic.mjs).
 *   1 한 문장 → AI 한 문장(같은 말 두 번 없음 · 설정 질문 없음) → 머리줄 이름 아래 진행 한 줄(대화 안 큰 카드 없음)
 *   2 사람이 필요할 때만 승인 카드(선택 · 승인)가 대화에 나온다
 *   3 끝나면 카드는 접힌 한 줄, 결과는 AI 가 말로 전한다(결과 차례)
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/flow-shots.ts     포트: PORT_BASE(기본 60451)부터 세 개
 * .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더(복제본)에서 돌린다.
 */
const BASE = Number(process.env.PORT_BASE || 60451);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, FAKE_PORT = BASE + 2, W = 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const SHOP = "https://dalbit.example/";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000, every = 120): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(every); } };

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-flow-preview-`);
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  const { startRemote } = await import("../agent-runner/remote/main");
  const runner = await startRemote({
    ...process.env, AGENT_RUNNER_KEY: key, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_FAKE_APPROVE: "manual", AGENT_ALLOWED_ORIGINS: APP, AGENT_PORT: String(RUNNER_PORT), AGENT_LISTEN_HOST: "127.0.0.1",
    AGENT_DATA_DIR: `${data}/data`, AGENT_VAULT_KEY: `v1:${randomBytes(32).toString("base64")}`, AGENT_VAULT_API_URL: `${APP}/api/agent/vault`, AGENT_FAKE_SITE_PORT: String(FAKE_PORT), ANTHROPIC_API_KEY: undefined,
  });
  assert.ok(runner?.fake, "작업 서버(검증 전용)가 떴다");
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "350" }, stdio: "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000, 1000);
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    page.on("pageerror", (error) => console.log("  화면 오류:", error instanceof Error ? error.message : String(error)));
    // 작업 카드가 작업 서버에 묻는 주소에서 작업 번호를 모은다(알림 링크 장면에 쓴다)
    const runIds: string[] = [];
    page.on("request", (req) => { const hit = req.url().match(/\/api\/agent\/runs\/([A-Za-z0-9_-]+)/); if (hit && !runIds.includes(hit[1])) runIds.push(hit[1]); });
    await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 240_000 });

    const shot = async (name: string) => {
      await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined);
      const problems = await page.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        if (document.querySelectorAll("[data-talk-activity], [data-talk-work-line]").length > 1) out.push("상태 줄이 둘 이상");
        if (document.querySelector("dialog[open]")) out.push("팝업이 떠 있다");
        return out;
      }, W);
      assert.deepEqual(problems, [], `${name}: ${problems.join(" · ")}`);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); }
    };
    const end = async () => { await page.evaluate(() => { const node = document.querySelector("[data-talk-thread]"); if (node) node.scrollTop = node.scrollHeight; }); await sleep(300); };
    const say = async (text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); await page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click()); };
    const aiTexts = () => page.$$eval("[data-talk-message=assistant]", (els) => els.map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()));
    const header = () => page.$eval("[data-talk-work-line], [data-talk-activity]", (el) => (el.textContent ?? "").trim()).catch(() => "");
    const request = (kind: string) => until(`${kind} 카드`, () => page.$(`[data-agent-run-card]:not([hidden]) [data-agent-request=${kind}]`), 90_000);

    // 1 — 한 문장 → AI 한 문장 → 진행 중 한 줄은 머리줄에
    await say(`${SHOP} 에서 지점 안내 보고 영업시간 알려 줘`);
    await until("생각하는 중(머리줄)", async () => /생각하는 중|일 시작하는 중/.test(await header()), 20_000, 40).then(() => shot("01-머리줄-생각하는중")).catch(() => console.log("  (생각하는 중은 너무 빨라 캡처하지 못했어요)"));
    await until("AI 첫 답", async () => (await aiTexts()).some((text) => /읽기만 하고/.test(text)), 30_000);
    const first = (await aiTexts()).find((text) => /읽기만 하고/.test(text))!;
    assert.equal(first.split("읽기만 하고").length - 1, 1, `같은 말 두 번 없음: ${first}`);
    assert.ok(!/여쭤볼게요\. .*\?|그동안/.test(first.replace("먼저 여쭤볼게요.", "")), `설정 질문이 붙지 않는다: ${first}`);
    assert.equal(await page.$("[data-talk-choices] button"), null, "보기 칩이 없다");
    const running = await until("진행 한 줄(머리줄)", async () => { const text = await page.$eval("[data-talk-work-line]", (el) => (el.textContent ?? "").trim()).catch(() => ""); return text || null; }, 30_000, 40).catch(() => "");
    if (running) { assert.equal(await page.$("[data-agent-run-card]:not([hidden])"), null, "진행 중에는 대화 안에 작업 카드가 없다"); await end(); await shot("02-진행중-머리줄-한줄"); }
    else console.log("  (진행 한 줄은 너무 빨라 캡처하지 못했어요 — 곧바로 선택 카드로 갔어요)");

    // 2 — 사람이 필요할 때만 승인 카드(선택)
    await request("choice"); await sleep(600); await end(); await shot("03-사람필요-선택카드");
    await say("홍대점 안내로 해 줘");

    // 3 — 끝나면 접힌 한 줄 + AI 가 말로 결과
    await until("접힌 한 줄", () => page.$("[data-talk-card=work][data-folded][data-outcome]"), 90_000);
    // 답이 끝까지 흘러나온 뒤(상태 줄 없음 · 끝 글자까지) 찍는다 — 끝난 답은 잘리지 않고, 같은 문장이 두 번 나오지 않는다
    const settled = async (count: number) => until(`결과 답 ${count}개가 끝까지`, async () => { const done = (await aiTexts()).filter((text) => /\(미리보기 가짜 AI\)$/.test(text) && /(끝냈어요|확인했어요|마쳤어요|하지 못했어요)/.test(text) && !/이어서 할게요/.test(text)); return done.length >= count && !(await page.$("[data-talk-activity]")) ? done : null; }, 60_000);
    const once = (text: string) => { const sentences = text.replace(/\(미리보기 가짜 AI\)$/, "").split(/(?<=[.요])\s+/).map((item) => item.trim()).filter(Boolean); assert.equal(new Set(sentences).size, sentences.length, `같은 문장이 두 번: ${text}`); };
    const told = await settled(1); once(told.at(-1)!); assert.match(told.at(-1)!, /10시/, `결과 값이 말로 전해진다: ${told.at(-1)}`);
    const folded = await page.$eval("[data-talk-card=work][data-folded]", (el) => (el.textContent ?? "").replace(/\s+/g, " "));
    assert.ok(!/10시/.test(folded), `카드는 결과 글을 다시 그리지 않는다 — ${folded}`);
    await sleep(800); await end(); await shot("04-끝-AI가말로결과");

    // 2' — 되돌리기 어려운 버튼은 승인 카드
    await say(`${SHOP} 홍대점에 예약 문의 보내 줘`);
    await request("approve"); await sleep(600); await end(); await shot("05-사람필요-승인카드");
    await page.evaluate(() => { const all = document.querySelectorAll<HTMLElement>("[data-agent-answer=approve]"); all[all.length - 1].click(); });
    const told2 = await settled(2); once(told2.at(-1)!);
    await sleep(800); await end(); await shot("06-승인뒤-AI가말로결과");
    // 7 — 말풍선 길게 누르기(손가락 0.45초) → [답장] [복사] [여기로 되돌리기]
    const hold = async (selector: string, index: number) => { await page.evaluate((sel, i) => { const el = document.querySelectorAll<HTMLElement>(sel)[i]; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: r.x + 10, clientY: r.y + 10, pointerType: "touch" })); }, selector, index); await sleep(700); };
    const menuItems = () => page.$$eval("[data-talk-menu-item]", (els) => els.map((el) => el.getAttribute("data-talk-menu-item")));
    await hold("[data-talk-message=user]", 0);
    const items = await until("길게 누르기 메뉴", async () => { const list = await menuItems(); return list.length ? list : null; }, 5_000);
    assert.deepEqual(items, ["reply", "copy", "rewind"], "손님 말: 답장 · 복사 · 되돌리기");
    await shot("07-길게누르기-메뉴");
    // 8 — 되돌리기는 한 번 더 묻는다(시작한 일은 서버에서 계속된다고) → 취소
    await page.click("[data-talk-menu-item=rewind]");
    const ask = await page.$eval("[data-talk-rewind-ask]", (el) => el.textContent ?? "");
    assert.match(ask, /시작한 일은 되돌려지지 않고 서버에서 계속돼요/, ask);
    await shot("08-되돌리기-확인");
    await page.evaluate(() => { const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-talk-menu] button")]; buttons.find((b) => b.textContent === "취소")?.click(); });
    await page.evaluate(() => (document.querySelector("button[aria-label=닫기]") as HTMLButtonElement | null)?.click());
    await sleep(200);
    // 9 — AI 말풍선 → 답장(메뉴에 되돌리기 없음) → 입력창 위 '답장' 줄
    const aiCount = await page.$$eval("[data-talk-message=assistant] p[data-talk-press]", (els) => els.length);
    await hold("[data-talk-message=assistant] p[data-talk-press]", aiCount - 1);
    assert.deepEqual(await menuItems(), ["reply", "copy"], "AI 말: 답장 · 복사");
    await page.click("[data-talk-menu-item=reply]");
    await until("답장 줄", () => page.$("[data-talk-replying]"), 5_000);
    await shot("09-답장중");
    await page.click("[data-talk-replying] button");

    // 10 — 보내기 실패: 서버에 닿지 못하면 말풍선에 까닭 + [다시 보내기], 쓴 말은 입력창에 → 다시 보내면 같은 말 하나로 이어진다
    await page.setRequestInterception(true);
    let blocked = 0;
    const block = (req: import("puppeteer-core").HTTPRequest) => { if (req.method() === "POST" && req.url().endsWith("/api/talk") && blocked === 0) { blocked += 1; void req.abort("internetdisconnected"); } else void req.continue(); };
    page.on("request", block);
    const before = (await page.$$("[data-talk-message=user]")).length;
    await say("오늘 영업시간 다시 알려 줘");
    await until("보내기 실패 줄", () => page.$("[data-talk-unsent]"), 15_000);
    const kept = await page.$eval("[data-talk-composer] textarea", (el) => (el as HTMLTextAreaElement).value);
    assert.equal(kept, "오늘 영업시간 다시 알려 줘", "쓴 말이 입력창에 남는다");
    await end(); await shot("10-보내기실패-다시보내기");
    const aiBefore = (await aiTexts()).length;
    await page.click("[data-talk-resend]");
    await until("다시 보낸 말에 답", async () => !(await page.$("[data-talk-unsent]")) && !(await page.$("[data-talk-activity]")) && (await aiTexts()).length > aiBefore, 60_000);
    assert.equal((await page.$$("[data-talk-message=user]")).length, before + 1, "다시 보내도 손님 말은 하나");
    assert.equal(await page.$eval("[data-talk-composer] textarea", (el) => (el as HTMLTextAreaElement).value), "", "다시 보내면 입력창의 같은 말은 비운다");
    page.off("request", block); await page.setRequestInterception(false);
    await sleep(600); await end(); await shot("11-다시보낸뒤");

    // 12 — 알림 [확인하기](?run=)로 열기: 새 대화에서도 그 작업 카드가 열린다
    const runId = runIds[0];
    assert.ok(runId, `작업 번호를 알았다 (${await page.evaluate(() => Object.keys(localStorage).join(","))})`);
    let posts = 0;
    const count = (req: import("puppeteer-core").HTTPRequest) => { if (req.method() === "POST" && req.url().endsWith("/api/talk") && !(req.postData() ?? "").includes("\"report\"")) posts += 1; };
    page.on("request", count);
    await page.goto(`${APP}/plan/talk?new=1&run=${runId}`, { waitUntil: "networkidle2" });
    await until("연 작업 카드", () => page.$("[data-talk-open-run]"), 30_000);
    assert.ok(!new URL(page.url()).searchParams.has("run"), "주소에서 run 을 지웠다");
    await sleep(1500); await shot("12-알림링크로-작업열기");

    // 13 — 둘러보기 [시작](?task=)은 입력창 초안 — 보내지 않는다
    const { EXPLORE_TASKS } = await import("../../lib/explore/tasks");
    const task = EXPLORE_TASKS.find((item) => item.status === "ready")!;
    await page.goto(`${APP}/plan/talk?new=1&task=${task.id}`, { waitUntil: "networkidle2" });
    const drafted = await until("초안", async () => (await page.$eval("[data-talk-composer] textarea", (el) => (el as HTMLTextAreaElement).value)) || null, 15_000);
    assert.equal(drafted, task.say, "그 일의 문장이 초안");
    await sleep(800);
    assert.equal(posts, 0, "열기만 해서는 보내지 않는다(작업 열기 · 초안 둘 다)");
    await shot("13-둘러보기-초안");
    page.off("request", count);
    console.log("flow-shots: 진행 한 줄 · 승인 카드 · 말로 결과 · 길게 누르기 · 되돌리기 확인 · 답장 · 보내기 실패 · 알림 링크 · 초안 확인");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
  }
}
main().then(() => process.exit(process.exitCode ?? 0), (error) => { console.error(error); process.exit(1); });
