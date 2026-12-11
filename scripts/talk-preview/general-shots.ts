import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import puppeteer from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";
import ours from "../../lib/look/ours.json";

// [취소] 글자색만 사장님 2026-12-12 결정 D2 — 일부러 다르게(빨강은 실패 · 급함에만): 잰 빨강 대신 표 lib/look/ours.json approvalCancel 값
const CANCEL_RGB = ((hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`)(ours.approvalCancel.vars["--approval-cancel"]);

/*
 * 범용 에이전트 1단계를 375px 에서 실제로 눌러 보기(이 Mac · 실제 AI 0원 · 실제 사이트 0번 · 실제 사람 정보 0건) — PR 검사에는 넣지 않는다(크롬 필요).
 * 진짜 작업 서버 코드(scripts/agent-runner/remote)를 검증 전용 스위치(대본 두뇌 + 가짜 사이트)로 띄운다. 작업 설명서 없는 일은 가짜 가게(/free)에서 돈다.
 *   A 자유 과제(읽기)   한 문장 → 계획 한 문장 + 상태 한 줄(시작 단추 없음) → 선택 카드 → 말로 답("홍대점 안내로 해 줘") → 결과
 *   B 자유 과제(누르기) 되돌리기 어려운 버튼 → 승인 카드(참고 앱 실측 모양 · 승인 전에는 눌리지 않는다) → [보내기] → 카드 회색 + ✓ + 손님 말풍선 → 끝
 *   C 인증번호          인증번호 칸 → 화면을 넘긴다(에이전트는 넣지 않는다)
 *   D 사업자등록        "사업자등록 해 줘" → 본인확인 입력 카드 한 번 → 상태 한 줄 → 앱 승인 카드 → 말로 답("인증했어요") → 제출 앞에서 화면 넘김(시간 순서대로 놓인다)
 * 넣는 값은 누가 봐도 가짜다(홍길동 · 19900101 · 01000000000).
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/general-shots.ts     포트: PORT_BASE(기본 60391)부터 세 개 — 화면 · 작업 서버 · 가짜 사이트
 * .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더(복제본)에서 돌린다.
 */
const BASE = Number(process.env.PORT_BASE || 60391);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, FAKE_PORT = BASE + 2, W = 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const FACTS = { name: "홍길동", birth: "19900101", phone: "01000000000" };
const SHOP = "https://dalbit.example/";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
const FIRST = "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.";

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-general-preview-`);
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  const { startRemote } = await import("../agent-runner/remote/main");
  const runner = await startRemote({
    ...process.env, AGENT_RUNNER_KEY: key, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_FAKE_APPROVE: "manual", AGENT_ALLOWED_ORIGINS: APP, AGENT_PORT: String(RUNNER_PORT), AGENT_LISTEN_HOST: "127.0.0.1",
    AGENT_DATA_DIR: `${data}/data`, AGENT_VAULT_KEY: `v1:${randomBytes(32).toString("base64")}`, AGENT_VAULT_API_URL: `${APP}/api/agent/vault`, AGENT_FAKE_SITE_PORT: String(FAKE_PORT), ANTHROPIC_API_KEY: undefined,
    // 미리보기를 끌 때 돌던 일을 기다리지 않는다(내려가기 한도 — core.ts DRAIN)
    AGENT_DRAIN_MAX_MINUTES: "0",
  });
  assert.ok(runner?.fake, "작업 서버(검증 전용)가 떴다");
  const fake = runner.fake;
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "350" }, stdio: "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 240_000 });

    /** 장면마다 보는 화면 규칙 — 옆으로 넘치지 않고, 입력창이 보이고 쓸 수 있고, 팝업이 없고, [시작하기]가 없고, 상태 한 줄은 하나 */
    const check = async (name: string) => {
      await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined);
      const problems = await page.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        for (const el of document.querySelectorAll("[data-talk-card], [data-talk-card] button, [data-agent-identity-card], [data-agent-identity-card] input, [data-agent-run-card], [data-agent-run-card] button, [data-agent-request], [data-talk-choices] button, [data-talk-message], [data-talk-composer], [data-talk-thinking]")) {
          const box = el.getBoundingClientRect();
          if (box.width && (box.right > width + 0.5 || box.left < -0.5)) out.push(`화면 밖으로: ${(el.textContent ?? "").trim().slice(0, 14)}`);
        }
        for (const el of document.querySelectorAll("[data-agent-request] button, [data-agent-run-card] button")) { const box = el.getBoundingClientRect(); if (box.height && box.height < 36) out.push(`단추 높이 ${box.height}px: ${el.textContent}`); }
        if ([...document.querySelectorAll("button")].some((el) => /시작하기/.test(el.textContent ?? "") && !el.closest("[data-agent-identity-card]"))) out.push("[시작하기] 단추가 있다");
        for (const card of document.querySelectorAll("[data-agent-run-card]")) if (card.querySelectorAll("[role=status]").length > 1) out.push("상태 줄이 둘 이상");
        if (document.querySelectorAll("[data-talk-thinking][data-state=live]").length > 1) out.push("도는 덩어리가 둘 이상");
        const box = document.querySelector<HTMLTextAreaElement>("[data-talk-composer] textarea");
        if (!box) out.push("입력창이 없다");
        else if (!document.querySelector("[data-agent-handover]")) {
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
    const type = async (text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); };
    const send = () => page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click());
    const say = async (text: string) => { await type(text); await send(); };
    const lastAi = () => page.$$eval("[data-talk-message=assistant]", (els) => (els.at(-1)?.textContent ?? "").trim());
    const settle = async () => { let before = ""; await until("AI 답이 끝난다", async () => { const now = await lastAi(); const same = now === before && now.length > 0 && !(await page.$("[data-talk-thinking][data-state=live]")); before = now; await sleep(700); return same; }, 60_000); };
    /** 맨 아래(지금 살아 있는) 작업 카드 */
    const runCard = () => page.$$eval("[data-agent-run-card]", (els) => { const el = els.at(-1); return el ? { status: el.getAttribute("data-status"), open: el.hasAttribute("data-open"), line: el.querySelector("[role=status]")?.textContent ?? "", request: el.querySelector("[data-agent-request]")?.getAttribute("data-agent-request") ?? "", answered: Boolean(el.querySelector("[data-agent-request][data-answered]")), text: (el.textContent ?? "").replace(/\s+/g, " "), buttons: [...el.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0).map((b) => (b.textContent ?? "").trim()) } : null; });
    const waitRequest = (kind: string) => until(`${kind} 카드`, async () => { const now = await runCard(); return now?.status === "needs_human" && now.request === kind ? now : null; }, 90_000);
    const waitEnd = () => until("일이 끝난다", async () => { const cards = await page.$$("[data-agent-run-card][data-status=running], [data-agent-run-card][data-status=needs_human], [data-agent-run-card][data-status=starting]"); return cards.length === 0 && (await page.$("[data-talk-card=work][data-outcome]")); }, 90_000);
    const bottom = async (selector = "[data-agent-run-card], [data-agent-identity-card]") => { await page.evaluate((sel) => { const all = document.querySelectorAll(sel); all[all.length - 1]?.scrollIntoView({ block: "center" }); }, selector); await sleep(400); };
    const end = async () => { await page.evaluate(() => document.querySelector("[data-talk-composer]")?.scrollIntoView({ block: "end" })); await sleep(300); };
    /** 화면의 위에서 아래로 — 말풍선과 카드가 놓인 순서 */
    const order = () => page.evaluate(() => [...document.querySelectorAll("[data-talk-message=user], [data-agent-run-card], [data-agent-identity-card]")].map((el) => ({ what: el.hasAttribute("data-agent-run-card") ? "run" : el.hasAttribute("data-agent-identity-card") ? "form" : `me:${(el.textContent ?? "").trim().slice(0, 12)}`, top: el.getBoundingClientRect().top })).sort((a, b) => a.top - b.top).map((item) => item.what));

    // ── A) 자유 과제(읽기): 한 문장 → 계획 한 문장 + 상태 한 줄 → 선택 카드 → 말로 답 → 결과
    await type(`${SHOP} 에서 지점 안내 보고 영업시간 알려 줘`);
    await check("01-한문장-입력");
    await send();
    await until("생각하는 중 덩어리", () => page.$("[data-talk-thinking][data-state=live]"), 20_000).then(() => check("02-활동한줄-생각하는중")).catch(() => console.log("  (활동 한 줄은 너무 빨라 캡처하지 못했어요)"));
    const running = await until("일 카드가 저절로 돈다", async () => { const now = await runCard(); return now && (now.status === "running" || now.status === "needs_human") ? now : null; }, 60_000);
    assert.ok(!running.buttons.includes("시작하기"), "시작 단추가 없다");
    if (running.status === "running") { assert.match(running.line, /는 중…$/, `상태 한 줄: ${running.line}`); await end(); await check("03-계획한문장-상태한줄"); }
    await until("계획 한 문장", async () => /맡을게요\. 읽기만 하고/.test(await lastAi()), 30_000);
    const choice = await waitRequest("choice");
    assert.equal(choice.open, false, "선택 카드는 화면을 펼치지 않는다"); assert.ok(choice.buttons.includes("강남점 안내") && choice.buttons.includes("홍대점 안내"));
    await settle(); await end(); await check("04-선택카드");
    await say("홍대점 안내로 해 줘");
    await waitEnd(); await settle();
    const read = await page.$$eval("[data-talk-card=work][data-outcome]", (els) => (els.at(-1)?.textContent ?? "").replace(/\s+/g, " "));
    assert.match(read, /평일 10시~20시/, `말로 고른 지점의 값을 읽었다 — ${read}`);
    await end(); await check("05-말로답함-결과");

    // ── B) 자유 과제(누르기): 승인 카드 → [승인] → 곧바로 답함 → 끝
    await say(`${SHOP} 홍대점에 예약 문의 보내 줘`);
    const approve = await waitRequest("approve");
    assert.equal(fake.freeAsks.count, 0, "승인 전에는 보내지 않았다"); assert.equal(approve.open, false);
    // 승인 카드(참고 앱 실측 — scripts/approval-card.test.ts): 왼쪽 [취소] · 오른쪽 [동사] · 상태 알약 · [화면 보기] 없음 · 질문은 카드 다음 말풍선 · 이름–값 · 사이트 주소
    assert.deepEqual(approve.buttons, ["취소", "보내기"], approve.buttons.join(","));
    const look = await page.evaluate(() => {
      const card = [...document.querySelectorAll<HTMLElement>("[data-agent-approval]")].at(-1)!;
      const next = card.nextElementSibling as HTMLElement | null, [no, yes] = [...card.querySelectorAll<HTMLButtonElement>("button")];
      // 이 안에서는 이름 붙은 함수를 만들지 않는다(묶는 도구가 끼우는 __name 이 브라우저에 없다)
      const [noBox, yesBox, cardBox, noStyle, yesStyle, cardStyle] = [no.getBoundingClientRect(), yes.getBoundingClientRect(), card.getBoundingClientRect(), getComputedStyle(no), getComputedStyle(yes), getComputedStyle(card)];
      return { text: card.textContent ?? "", border: cardStyle.borderTopWidth, question: next?.hasAttribute("data-agent-approval-question") ? next.textContent ?? "" : "", site: card.querySelector("[data-agent-approval-site]")?.textContent ?? "", thumb: Boolean(card.querySelector("[data-agent-approval-thumb]")),
        noLeft: noBox.left < yesBox.left, yesBg: yesStyle.backgroundColor, yesColor: yesStyle.color, yesWeight: yesStyle.fontWeight, noBg: noStyle.backgroundColor, noColor: noStyle.color, height: yesBox.height, right: cardBox.right };
    });
    assert.ok(!/답 기다리는 중|화면 보기/.test(look.text), `상태 알약 · [화면 보기] 없음 — ${look.text}`);
    assert.equal(look.border, "0px", "카드 테두리 없음");
    assert.match(look.question, /눌러도 될까요/, "질문은 카드 다음 말풍선");
    assert.match(look.text, /예약자테스트 손님/, "이름–값"); assert.match(look.text, /상태보내기 전 대기 중/, "상태 줄");
    assert.match(look.site, /^dalbit\.example\/free\/hongdae$|^127\.0\.0\.1:\d+\/free\/hongdae$/, `사이트 주소 한 줄 — ${look.site}`);
    assert.ok(look.thumb, "그 순간의 서버 화면 썸네일");
    assert.ok(look.noLeft && look.yesBg === "rgb(0, 0, 0)" && look.yesColor === "rgb(255, 255, 255)" && Number(look.yesWeight) >= 700 && look.noBg === "rgb(244, 244, 244)" && look.noColor === CANCEL_RGB && look.height === 44, JSON.stringify(look));
    assert.ok(look.right <= W, `375px 안 — 오른쪽 끝 ${look.right}`);
    await settle(); await end(); await check("06-승인카드-답기다릴때");
    await page.evaluate(() => { const all = document.querySelectorAll<HTMLElement>("[data-agent-approval] [data-agent-answer=approve]"); all[all.length - 1].click(); });
    const answered = await until("답한 승인 카드 + 손님 말풍선", () => page.evaluate(() => {
      const card = [...document.querySelectorAll<HTMLElement>("[data-talk-card=approval] [data-agent-approval][data-answered]")].at(-1);
      const buttons = card ? [...card.querySelectorAll<HTMLButtonElement>("button")] : [];
      const mine = [...document.querySelectorAll("[data-talk-message=user]")].at(-1)?.textContent ?? "";
      return card && buttons.every((button) => button.disabled) && /보내 주세요/.test(mine) ? { chosen: buttons.find((button) => button.hasAttribute("data-chosen"))?.textContent ?? "", bg: getComputedStyle(card).backgroundColor, mine } : null;
    }), 10_000);
    assert.equal(answered.chosen, "✓ 보내기"); assert.equal(answered.bg, "rgb(244, 244, 244)", "답한 카드는 #F4F4F4");
    await waitEnd();
    assert.equal(fake.freeAsks.count, 1, "승인한 그 버튼만 한 번 눌렸다");
    await end(); await check("07-승인카드-답한뒤");

    // ── C) 인증번호: 에이전트는 넣지 않고 화면을 넘긴다
    await say(`${SHOP} 회원 가격 확인해 줘`);
    const otp = await waitRequest("otp");
    assert.ok(otp.buttons.includes("다 했어요"), otp.buttons.join(","));
    await settle(); await sleep(1200); await bottom(); await check("08-인증번호-화면넘김");
    await page.evaluate(async () => { const ids = Object.values({ ...localStorage }).join(" ").match(/run-[0-9a-f]{20}/g) ?? []; const id = ids.at(-1); if (id) await fetch(`/api/agent/runs/${id}/stop`, { method: "POST" }); });
    await until("멈춘다", async () => ["stopped", "failed"].includes((await runCard())?.status ?? "") || !(await page.$("[data-agent-run-card][data-status=needs_human]")), 30_000);

    // ── D) 사업자등록: 본인확인 입력 카드 한 번 → 앱 승인 카드 → 말로 답 → 제출 앞에서 화면 넘김
    await say(FIRST);
    await until("계획서 확인 카드(질문 · 보기 칩 없음)", () => page.$("[data-talk-card=confirm-plan]")); await settle();
    await say("사업자등록 해 줘");
    await until("본인확인 입력 카드(시작 단추 없이)", () => page.$("[data-agent-identity-card]"), 60_000); await settle();
    await bottom(); await check("09-사업자등록-본인확인카드");
    await page.type("[data-agent-identity-card] input[name=name]", FACTS.name, { delay: 5 });
    await page.type("[data-agent-identity-card] input[name=birth]", FACTS.birth, { delay: 5 });
    await page.type("[data-agent-identity-card] input[name=phone]", FACTS.phone, { delay: 5 });
    await page.evaluate(() => (document.querySelector("[data-agent-identity-save]") as HTMLElement).click());
    const working = await until("진행 중 한 줄", async () => { const now = await runCard(); return now && now.status === "running" && now.line ? now : null; }, 60_000);
    assert.equal(working.open, false, "진행 중에는 접혀 있다");
    await bottom(); await check("10-사업자등록-상태한줄");
    const login = await waitRequest("login");
    assert.equal(login.open, false); assert.ok(login.buttons.includes("인증했어요"), login.buttons.join(","));
    assert.equal(fake.identityRequests.length, 1, "서버 브라우저가 인증 요청을 한 번 보냈다");
    await settle(); await bottom(); await check("11-앱승인-카드");
    // 시간 순서 — 승인 요청 카드는 손님의 "본인 정보를 맡겼어요" 말풍선보다 아래에 놓인다
    const placed = await order();
    assert.ok(placed.lastIndexOf("run") > placed.findIndex((item) => item.startsWith("me:본인 정보를")), `요청 카드가 그 말 아래에 — ${placed.join(" → ")}`);
    fake.approve();
    await say("인증했어요");
    const submit = await waitRequest("browser");
    assert.equal(submit.open, true, "직접 눌러야 하는 단계(제출)에서는 화면이 펼쳐진다"); assert.ok(submit.buttons.includes("다 했어요"));
    assert.equal(fake.submissions.length, 0, "서버는 제출하지 않았다");
    const after = await order();
    assert.equal(after.at(-1), "run", `새 요청 카드는 가장 아래에 — ${after.join(" → ")}`);
    await settle(); await sleep(1200); await bottom(); await check("12-제출앞-화면넘김");
    await end(); await check("13-말로-인증했어요-뒤-대화");
    console.log("general-shots: 한 문장으로 시작 · 상태 한 줄 · 선택/승인/인증번호/앱 승인/화면 넘김 카드 · 말로 답하기 · 시간 순서 통과");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
    rmSync(data, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
