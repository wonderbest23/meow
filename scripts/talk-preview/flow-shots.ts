import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import puppeteer from "puppeteer-core";
import { mv } from "../../lib/measured/index.mjs";
/** 실측 표의 #RRGGBB → getComputedStyle 꼴 rgb(r, g, b) */
const rgbOf = (id: string) => { const n = parseInt(String(mv(id)).slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 자율 채팅의 진행 방식(참고 앱 명세 01 · 02 의 구조)을 375px 에서 눌러 보기 — 이 Mac · 실제 AI 0원 · 실제 사이트 0번. PR 검사에는 넣지 않는다(크롬 필요).
 * 진짜 작업 서버 코드를 검증 전용 스위치(대본 두뇌 + 가짜 가게)로 띄우고, 대화 AI 는 미리보기 가짜 AI(scripts/synthetic-e2e/fake-anthropic.mjs).
 *   1 한 문장 → AI 한 문장(같은 말 두 번 없음 · 설정 질문 없음) → 머리줄 이름 아래 진행 한 줄(대화 안 큰 카드 없음)
 *   2 사람이 필요할 때만 승인 카드(선택 · 승인)가 대화에 나온다
 *   3 끝나면 카드는 접힌 한 줄, 결과는 AI 가 말로 전한다(결과 차례)
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/flow-shots.ts     포트: PORT_BASE(기본 60451)부터 세 개
 * .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더(복제본)에서 돌린다.
 */
const BASE = Number(process.env.PORT_BASE || 60451);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, FAKE_PORT = BASE + 2, W = Number(process.env.SHOT_WIDTH) || 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const SHOP = "https://dalbit.example/";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000, every = 120): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(every); } };

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-flow-preview-`);
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  // 가짜 가게의 보내기를 늦춰 승인 뒤 AI 한 줄 · 점 셋 · 머리줄 '생각 중…'을 찍는다(scripts/agent-runner/fake-site.ts)
  process.env.AGENT_FAKE_SITE_SLOW_MS = "2500";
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
    // 첫 대화 전 AI 국외 이전 동의(#572) — 이 장면들은 동의 뒤의 흐름을 찍는다. 동의 카드 자체는 scripts/ui-rules.mjs ⑥ 이 본다. 설정 화면과 같은 길로 한 번 동의해 둔다
    const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
    assert.ok(Number(agreed) >= 200 && Number(agreed) < 300, `AI 동의 기록이 안 됐어요(${agreed})`);

    const shot = async (name: string) => {
      await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined);
      const problems = await page.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        if (document.querySelectorAll("[data-talk-activity]").length > 1) out.push("상태 줄이 둘 이상");
        if (document.querySelector("dialog[open]")) out.push("팝업이 떠 있다");
        return out;
      }, W);
      assert.deepEqual(problems, [], `${name}: ${problems.join(" · ")}`);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); }
    };
    const end = async () => { await page.evaluate(() => { const node = document.querySelector("[data-talk-thread]"); if (node) node.scrollTop = node.scrollHeight; }); await sleep(300); };
    const say = async (text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); await page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click()); };
    const aiTexts = () => page.$$eval("[data-talk-message=assistant]", (els) => els.map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()));
    const header = () => page.$eval("[data-talk-activity]", (el) => (el.textContent ?? "").trim()).catch(() => "");
    const request = (kind: string) => until(`${kind} 카드`, () => page.$(`[data-agent-run-card]:not([hidden]) [data-agent-request=${kind}]`), 90_000);

    // 1 — 한 문장 → AI 한 문장 → 진행 중 한 줄은 머리줄에
    await say(`${SHOP} 에서 지점 안내 보고 영업시간 알려 줘`);
    await until("생각 중…(머리줄)", async () => /생각 중…/.test(await header()), 20_000, 40).then(() => shot("01-머리줄-생각중")).catch(() => console.log("  (생각 중…은 너무 빨라 캡처하지 못했어요)"));
    await until("AI 첫 답", async () => (await aiTexts()).some((text) => /읽기만 하고/.test(text)), 30_000);
    const first = (await aiTexts()).find((text) => /읽기만 하고/.test(text))!;
    assert.equal(first.split("읽기만 하고").length - 1, 1, `같은 말 두 번 없음: ${first}`);
    assert.ok(!/여쭤볼게요\. .*\?|그동안/.test(first.replace("먼저 여쭤볼게요.", "")), `설정 질문이 붙지 않는다: ${first}`);
    assert.equal(await page.$("[data-talk-choices] button"), null, "보기 칩이 없다");
    const running = await until("진행 한 줄(머리줄)", async () => { const text = await page.$eval("[data-talk-activity]", (el) => (el.textContent ?? "").trim()).catch(() => ""); return text || null; }, 30_000, 40).catch(() => "");
    if (running) { assert.equal(await page.$("[data-agent-run-card]:not([hidden])"), null, "진행 중에는 대화 안에 작업 카드가 없다"); await end(); await shot("02-진행중-머리줄-한줄"); }
    else console.log("  (진행 한 줄은 너무 빨라 캡처하지 못했어요 — 곧바로 선택 카드로 갔어요)");

    // 2 — 사람이 필요할 때만 선택지 카드(참고 앱 실측 명세 10 §4-2 — scripts/talk-cards.test.ts): 회색 묶음 안 질문 + 번호 칸 붙은 흰 줄
    await request("choice"); await sleep(600); await end();
    const choiceLook = await page.evaluate(() => {
      const card = [...document.querySelectorAll<HTMLElement>("[data-agent-run-card]:not([hidden]) [data-agent-choice]")].at(-1)!;
      const rows = [...card.querySelectorAll<HTMLButtonElement>("li button")], style = getComputedStyle(card);
      return { question: card.querySelector("p")?.textContent ?? "", rows: rows.map((row) => row.textContent ?? ""), bg: style.backgroundColor, radius: style.borderTopLeftRadius, height: rows[0]?.getBoundingClientRect().height ?? 0, right: card.getBoundingClientRect().right, buttons: card.querySelectorAll("button:not(li button)").length };
    });
    console.log("  선택지 카드:", JSON.stringify(choiceLook));
    assert.equal(choiceLook.question, "어느 것을 볼까요?", "질문은 카드 안");
    assert.deepEqual(choiceLook.rows, ["1강남점 안내", "2홍대점 안내"], "번호 칸 + 보기");
    assert.ok(choiceLook.bg === "rgb(244, 244, 244)" && choiceLook.radius === "22px" && choiceLook.height >= 40 && choiceLook.buttons === 0 && choiceLook.right <= W, JSON.stringify(choiceLook));
    await shot("4-2-선택-대기");
    await page.evaluate(() => { const rows = [...document.querySelectorAll<HTMLButtonElement>("[data-agent-choice] li button")]; rows.find((row) => /홍대점 안내/.test(row.textContent ?? ""))?.click(); });
    const chose = await until("고른 선택지 카드 + 손님 말풍선", () => page.evaluate(() => {
      const card = [...document.querySelectorAll<HTMLElement>("[data-talk-card=choice] [data-agent-choice][data-answered]")].at(-1);
      const rows = card ? [...card.querySelectorAll<HTMLButtonElement>("li button")] : [];
      const mine = [...document.querySelectorAll("[data-talk-message=user]")].at(-1)?.textContent ?? "";
      return card && rows.every((row) => row.disabled) && /홍대점 안내/.test(mine) ? { chosen: rows.filter((row) => row.hasAttribute("data-chosen")).map((row) => [row.textContent, Boolean(row.querySelector("svg")), getComputedStyle(row).opacity]), others: rows.filter((row) => !row.hasAttribute("data-chosen")).map((row) => getComputedStyle(row).opacity), mine } : null;
    }), 10_000);
    console.log("  선택지 고른 뒤:", JSON.stringify(chose));
    assert.deepEqual(chose.chosen, [["2홍대점 안내", true, "1"]], "고른 줄만 ✓ · 흐리지 않음"); assert.deepEqual(chose.others, ["0.5"], "나머지 줄은 흐림(components/agent-choice-card.module.css .5)");
    await end(); await shot("4-2-선택-고른뒤");

    // 3 — 끝나면 AI 가 말로 결과(명세 10 §4-4 — 대화 안에 '끝났어요 · ✓' 줄이 없다)
    await until("끝난 일 카드가 사라진다", async () => !(await page.$("[data-talk-card=work]")), 90_000);
    // 답이 끝까지 흘러나온 뒤(상태 줄 없음 · 끝 글자까지) 찍는다 — 끝난 답은 잘리지 않고, 같은 문장이 두 번 나오지 않는다
    const settled = async (count: number) => until(`결과 답 ${count}개가 끝까지`, async () => { const done = (await aiTexts()).filter((text) => /\(미리보기 가짜 AI\)$/.test(text) && /(끝냈어요|확인했어요|마쳤어요|하지 못했어요)/.test(text) && !/이어서 할게요/.test(text)); return done.length >= count && !(await page.$("[data-talk-activity]")) ? done : null; }, 60_000);
    const once = (text: string) => { const sentences = text.replace(/\(미리보기 가짜 AI\)$/, "").split(/(?<=[.요])\s+/).map((item) => item.trim()).filter(Boolean); assert.equal(new Set(sentences).size, sentences.length, `같은 문장이 두 번: ${text}`); };
    const told = await settled(1); once(told.at(-1)!); assert.match(told.at(-1)!, /10시/, `결과 값이 말로 전해진다: ${told.at(-1)}`);
    assert.equal(await page.$("[data-talk-card=work][data-folded]"), null, "끝난 일의 접힌 줄이 없다");
    assert.equal(await page.$("[data-agent-run-card]:not([hidden])"), null, "끝난 일의 작업 카드가 대화 안에 없다");
    await sleep(800); await end(); await shot("4-4-끝-말로결과");

    // 2' — 되돌리기 어려운 버튼은 승인 카드
    // 엔진이 승인 뒤 직접 누르는 가게(가짜 가게 /free/inquiry — 비밀 칸 · 숨은 칸 · 금액 없음 · '문의 보내기'). 원래 홍대점 '예약 문의 보내기'는 예약이라 손님이 누른다
    await say(`${SHOP} 문의 남기기에서 문의 보내 줘`);
    await request("approve");
    // '문의 남기기'는 진짜 링크 — 먼저 '볼까요' 카드([누르기]). 승인하면 엔진이 그 링크 하나를 누르고, 신청서에서 제출 카드가 다음에 온다
    const lastYes = () => page.evaluate(() => { const cards = document.querySelectorAll<HTMLElement>("[data-agent-approval]"); const card = cards[cards.length - 1]; return card && !card.hasAttribute("data-answered") ? card.querySelectorAll("button")[1]?.textContent ?? null : null; });
    if ((await lastYes()) === "누르기") {
      await shot("4-1-링크-볼까요");
      await page.evaluate(() => { const all = document.querySelectorAll<HTMLElement>("[data-agent-approval] [data-agent-answer=approve]"); all[all.length - 1].click(); });
      await until("링크 승인 뒤 제출 카드", async () => { const yes = await lastYes(); return yes !== null && yes !== "누르기"; }, 90_000);
    }
    await sleep(600); await end();
    // 다음 카드가 답을 기다리는 동안 앞 카드의 '승인 뒤 점 셋' · '생각 중…'이 남지 않는다
    assert.equal(await page.$("[data-talk-after-yes-turn]"), null, "답을 기다리는 카드 아래 점 셋이 남지 않는다");
    assert.ok(!/생각 중/.test(await header()), `답을 기다리는 동안 머리줄이 '생각 중…'이 아니다 — ${await header()}`);
    // 승인 카드(참고 앱 실측 — scripts/approval-card.test.ts): 왼쪽 [취소] · 오른쪽 [동사] · 상태 알약 · [화면 보기] · 테두리 없음 · 질문은 카드 다음 말풍선 · 이름–값 · 사이트 주소 · 썸네일
    const look = await page.evaluate(() => {
      const card = [...document.querySelectorAll<HTMLElement>("[data-agent-approval]")].at(-1)!;
      const next = card.nextElementSibling as HTMLElement | null, [no, yes] = [...card.querySelectorAll<HTMLButtonElement>("button")];
      // 이 안에서는 이름 붙은 함수를 만들지 않는다(묶는 도구가 끼우는 __name 이 브라우저에 없다)
      const [noBox, yesBox, cardBox, noStyle, yesStyle, cardStyle] = [no.getBoundingClientRect(), yes.getBoundingClientRect(), card.getBoundingClientRect(), getComputedStyle(no), getComputedStyle(yes), getComputedStyle(card)];
      return { text: card.textContent ?? "", buttons: [no.textContent, yes.textContent], border: cardStyle.borderTopWidth, question: next?.hasAttribute("data-agent-approval-question") ? next.textContent ?? "" : "", site: card.querySelector("[data-agent-approval-site]")?.textContent ?? "", thumb: Boolean(card.querySelector("[data-agent-approval-thumb]")),
        noLeft: noBox.left < yesBox.left, yes: [yesStyle.backgroundColor, yesStyle.color, yesStyle.fontWeight], no: [noStyle.backgroundColor, noStyle.color, noStyle.fontWeight], height: yesBox.height, right: cardBox.right, header: document.querySelector("[data-talk-work-line]")?.textContent ?? "" };
    });
    console.log("  승인 카드:", JSON.stringify(look));
    assert.deepEqual(look.buttons, ["취소", "보내기"], "단추 [취소] [동사 한 단어]");
    assert.ok(!/답 기다리는 중|화면 보기/.test(look.text + look.header), `상태 알약 · [화면 보기] 없음 — ${look.text}`);
    assert.equal(look.border, "0px", "카드 테두리 없음");
    assert.match(look.question, /눌러도 될까요/, "질문은 카드 다음 말풍선");
    assert.match(look.text, /예약자테스트 손님/, "이름–값"); assert.ok(!/상태보내기 전 대기 중/.test(look.text), `답하기 전에는 '상태' 줄이 없다(12-25-a) — ${look.text}`);
    assert.match(look.site, /\/free\/inquiry$/, `사이트 주소 한 줄 — ${look.site}`);
    assert.ok(look.thumb, "그 순간의 서버 화면 썸네일");
    assert.ok(look.noLeft && look.yes[0] === rgbOf("doc09/5-1/runButton.background") && look.yes[1] === rgbOf("doc09/5-1/runButton.color") && Number(look.yes[2]) >= 700 && look.no[0] === rgbOf("doc09/5-1/rejectButton.background") && look.no[1] === rgbOf("doc09/5-1/rejectButton.color") && Number(look.no[2]) === 400 && look.height === 44, JSON.stringify(look));
    assert.ok(look.right <= W, `375px 안 — 오른쪽 끝 ${look.right}`);
    await shot("4-1-승인-대기");
    await page.evaluate(() => { const all = document.querySelectorAll<HTMLElement>("[data-agent-approval] [data-agent-answer=approve]"); all[all.length - 1].click(); });
    // 명세 10 §12-25 — AI 한 줄 '네, 바로 보낼게요!' 아래 점 셋 · 머리줄 '생각 중…'(엔진이 직접 누르는 동안만 — 가짜 가게는 1초 안팎이라 누르자마자 잰다)
    const ackSeen = until("승인 뒤 AI 한 줄 + 점 셋", async () => {
      const got = await page.evaluate(() => {
        // 마지막 점 셋 — 앞의 링크 '볼까요' 카드를 승인했을 때의 한 줄('네, 바로 누를게요!')이 아니라 이번 제출 카드의 것
        const all = document.querySelectorAll("[data-talk-after-yes-turn]"), dots = all[all.length - 1];
        const turn = dots?.previousElementSibling;
        if (turn && /누를게요/.test(turn.textContent ?? "")) return null;
        if (!dots || !turn) return null;
        const [a, b] = [turn.getBoundingClientRect(), dots.getBoundingClientRect()];
        // 머리줄 상태 한 줄은 바탕 없는 글자 — 그 밑은 위 흐림의 꽉 찬 띠여야 한다(밑으로 지나가는 말풍선 글과 겹쳐 보이지 않게 · 6차 대조)
        const status = document.querySelector("[data-talk-activity]"), fade = document.querySelector("[data-talk-frame] > [aria-hidden=true]");
        const stops = [...(fade ? getComputedStyle(fade).backgroundImage : "").matchAll(/(rgba?\([^)]*\))\s+([\d.]+)px/g)];
        const band = stops.length >= 2 && stops[0][1] === stops[1][1] ? Number(stops[1][2]) : 0;
        return { text: turn.querySelector("[data-talk-bubble]")?.textContent ?? "", status: status?.textContent ?? "", statusBottom: Math.round(status?.getBoundingClientRect().bottom ?? 999), band, gap: Math.round((b.top - a.bottom) * 10) / 10 };
      });
      if (got) await shot("4-1-승인-답한뒤-생각중").catch((error) => console.log("  생각 중 캡처 못 함:", error instanceof Error ? error.message : String(error)));
      return got;
    }, 8_000, 40).catch(() => null);
    const answered = await until("답한 승인 카드 + 손님 말풍선", () => page.evaluate(() => {
      const card = [...document.querySelectorAll<HTMLElement>("[data-talk-card=approval] [data-agent-approval][data-answered]")].at(-1);
      const buttons = card ? [...card.querySelectorAll<HTMLButtonElement>("button")] : [];
      const mine = [...document.querySelectorAll("[data-talk-message=user]")].at(-1)?.textContent ?? "";
      return card && buttons.length === 2 && buttons.every((button) => button.disabled) && /보내 주세요/.test(mine) ? { chosen: buttons.find((button) => button.hasAttribute("data-chosen"))?.textContent ?? "", bg: getComputedStyle(card).backgroundColor, other: getComputedStyle(buttons[0]).backgroundColor, mine, question: card.nextElementSibling?.textContent ?? "", text: card.textContent ?? "" } : null;
    }), 10_000);
    console.log("  답한 뒤:", JSON.stringify(answered));
    assert.equal(answered.chosen, "✓ 보내기"); assert.equal(answered.bg, rgbOf("doc10/12-25/cardAfterTap.background"), "답한 카드 바탕(12-25-b)"); assert.equal(answered.other, rgbOf("doc10/12-25/unchosenButton.background"), "안 고른 [취소] 바탕(12-25-b)");
    // 명세 10 §12-25 — 손님 말 '입력한 내용 그대로 …' · AI 한 줄 '네, 바로 보낼게요!' · 점 셋 · 머리줄 '생각 중…'(엔진이 직접 누르는 버튼일 때)
    assert.match(answered.mine, /^입력한 내용 그대로 보내 주세요\.$/, `승인 뒤 손님 말 — ${answered.mine}`);
    assert.ok(!/상태보내기 전 대기 중/.test(answered.text), `승인한 카드는 '상태' 줄을 뺀다(12-25 — doc10/12-25/pairs.statusPair '없음') — ${answered.text}`);
    const ack = await ackSeen;
    console.log("  승인 뒤:", JSON.stringify(ack));
    assert.ok(ack, "승인 뒤 AI 한 줄 + 점 셋을 봤다(가짜 가게를 늦춰 둠)");
    assert.equal(ack.text, "네, 바로 보낼게요!"); assert.equal(ack.status, "생각 중…");
    assert.ok(ack.statusBottom <= ack.band, `상태 한 줄(아래 끝 ${ack.statusBottom}px)이 위 흐림의 꽉 찬 띠(${ack.band}px) 안 — 밑으로 지나가는 말풍선과 겹쳐 보이지 않는다`); assert.ok(Math.abs(ack.gap - mv("doc10/12-25/dots.gapFromAck")) <= 0.5, `AI 한 줄 → 점 셋 ${ack.gap}px ≠ 실측(12-25-b)`);
    await end(); await shot("4-1-승인-답한뒤");
    // 확인한 결과는 AI 를 부르지 않는 코드의 말(가짜 AI 꼬리표 없음) — '브라우저는 닫아 뒀어요'로 끝나는 말풍선을 기다린다
    await until("승인 뒤 결과 말풍선", async () => ((await aiTexts()).some((text) => /브라우저는 닫아 뒀어요\./.test(text)) && !(await page.$("[data-talk-activity]")) ? true : null), 60_000);
    await sleep(800); await end(); await shot("4-4-승인뒤-말로결과");
    // 명세 10 §12-25-c — 결과 말풍선 하나(빈 줄 둔 두 문단) · 전체 주소 · 응답에서 읽은 'name: value' 칩 · 브라우저 닫음. AI 를 부르지 않은 코드의 말
    const result = await page.evaluate(() => {
      const turn = [...document.querySelectorAll("[data-talk-message=assistant]")].at(-1)!;
      const bubbles = [...turn.querySelectorAll("[data-talk-bubble]")];
      return { bubbles: bubbles.length, text: bubbles.map((bubble) => bubble.textContent ?? ""), codes: [...turn.querySelectorAll("code")].map((code) => code.textContent ?? "") };
    });
    console.log("  결과 말풍선:", JSON.stringify(result));
    assert.equal(result.bubbles, 1, "결과는 말풍선 하나");
    assert.match(result.text[0], /^보냈어요! http:\/\/127\.0\.0\.1:\d+\/free\/sent 응답에 입력하신 값 그대로 잘 들어갔어요\.\n\u2060\n예약자: 테스트 손님, 인원: 2명으로 확인됐고, 브라우저는 닫아 뒀어요\.$/, "실측 12-25-c 모양(두 문단 — 두뇌의 요약은 화면에 없다) · 카드 이름표 · 받침 조사 · 해요체");
    assert.deepEqual(result.codes.slice(1), ["예약자: 테스트 손님", "인원: 2명"]); assert.match(result.codes[0], /^http:\/\/127\.0\.0\.1:\d+\/free\/sent$/, "전체 주소 코드 칸");

    // 4-3 — 로그인 · 화면 넘겨받기는 서버 브라우저 카드(명세 10 §4-3 — scripts/talk-cards.test.ts): 썸네일 · 경과 시간 · 검정 [열기]. 펼친 안내 단계 · 창은 [열기] 전에는 없다
    await say(`${SHOP} 에서 주문 내역 확인해 줘`);
    // '주문 내역'은 '주문' 낱말이 든 진짜 링크 — 그냥 누르지 않고 '볼까요' 카드([누르기]) 먼저. 승인하면 엔진이 그 링크를 열고 로그인 화면에서 서버 브라우저 카드가 온다
    await request("approve");
    assert.equal(await lastYes(), "누르기", "위험 낱말 링크는 '볼까요' 카드");
    await page.evaluate(() => { const all = document.querySelectorAll<HTMLElement>("[data-agent-approval] [data-agent-answer=approve]"); all[all.length - 1].click(); });
    await until("서버 브라우저 카드", () => page.$("[data-agent-run-card]:not([hidden]) [data-agent-browser]"), 90_000);
    await sleep(2200);
    const browserLook = await page.evaluate(() => {
      const card = [...document.querySelectorAll<HTMLElement>("[data-agent-run-card]:not([hidden]) [data-agent-browser]")].at(-1)!;
      const open = card.querySelector<HTMLButtonElement>("[data-agent-browser-open]"), style = getComputedStyle(card), openStyle = open ? getComputedStyle(open) : null;
      return { title: card.querySelector("strong")?.textContent ?? "", line: card.querySelector("[data-agent-browser-line]")?.textContent ?? "", thumb: Boolean(card.querySelector("img[data-agent-browser-thumb]")), bg: style.backgroundColor, radius: style.borderTopLeftRadius,
        open: open ? [open.textContent, openStyle!.backgroundColor, openStyle!.color, open.getBoundingClientRect().height] : null, right: card.getBoundingClientRect().right, panel: Boolean(document.querySelector("[data-agent-run-card][data-open]")), text: document.querySelector("[data-agent-run-card]:not([hidden])")?.textContent ?? "" };
    });
    console.log("  브라우저 카드:", JSON.stringify(browserLook));
    assert.equal(browserLook.title, "주문 내역 확인", "제목은 AI 가 지은 일 이름");
    assert.match(browserLook.line, /로그인해 주세요\u00a0· \d+:\d{2}$/, `안내 한 줄 + 경과 시간 — ${browserLook.line}`);
    assert.ok(browserLook.thumb, "그 순간의 서버 화면 썸네일");
    assert.deepEqual(browserLook.open, ["열기", "rgb(0, 0, 0)", "rgb(255, 255, 255)", 42], "검정 알약 42 [열기]");
    assert.ok(browserLook.bg === "rgb(244, 244, 244)" && browserLook.radius === "22px" && !browserLook.panel && browserLook.right <= W && !/직접 하실 차례|다 했어요|화면 보기/.test(browserLook.text), JSON.stringify(browserLook));
    await end(); await shot("4-3-브라우저-열기전");
    // [열기] → 넘겨받기 전체 화면(명세 10 §2-9 — body 위로 뜬다). [다 했어요]가 가려지지 않는다 → [← 대화로]면 브라우저 카드로 돌아온다(넘겨받기는 계속)
    await page.click("[data-agent-browser-open]");
    await until("넘겨받기 전체 화면", () => page.$("[data-agent-handover]"), 8_000);
    await sleep(1200);
    const full = await page.evaluate(`(() => {
      const hit = (el) => { if (!el) return "없음"; const box = el.getBoundingClientRect(); const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return top && (top === el || el.contains(top)) ? "보임" : "가려짐"; };
      return { done: hit(document.querySelector("[data-handover=done]")), back: hit(document.querySelector("[data-handover=back]")), card: Boolean(document.querySelector("[data-agent-run-card]:not([hidden]) [data-agent-browser]")) };
    })()`);
    console.log("  [열기] 뒤:", JSON.stringify(full));
    assert.deepEqual(full, { done: "보임", back: "보임", card: false }, "[열기] 뒤 전체 화면 — [다 했어요] · [← 대화로]를 누를 수 있다");
    await shot("4-3-브라우저-열기후");
    await page.click("[data-handover=back]");
    await until("브라우저 카드로 돌아옴", async () => (!(await page.$("[data-agent-handover]")) && (await page.$("[data-agent-run-card]:not([hidden]) [data-agent-browser]"))) || null, 8_000);
    // 끝 — 일을 멈추면(손님이 그만둠) 카드가 '만료' 모양(흐린 썸네일 · 흰 '만료됨 · 다시 열기', 경과 시간 없음)으로 대화에 남는다
    const stopTold = async () => (await aiTexts()).filter((text) => /하지 못했어요/.test(text) && /\(미리보기 가짜 AI\)\.?$/.test(text));
    const toldBefore = (await stopTold()).length;
    const stopped = await page.evaluate(`fetch("/api/agent/runs/${runIds.at(-1)}/stop", { method: "POST" }).then((res) => res.status)`);
    assert.ok(Number(stopped) < 300, `작업을 멈췄다(${stopped})`);
    const expired = await until("만료 카드", () => page.evaluate(() => {
      const card = [...document.querySelectorAll<HTMLElement>("[data-talk-card=browser] [data-agent-browser][data-expired]")].at(-1);
      return card && !document.querySelector("[data-agent-run-card]:not([hidden]) [data-agent-browser]") ? { pill: (card.querySelector("[data-agent-browser-expired]")?.textContent ?? "").replace(/\s+/g, " "), time: Boolean(card.querySelector("[data-agent-browser-time]")), open: Boolean(card.querySelector("[data-agent-browser-open]")), thumb: getComputedStyle(card.querySelector("[data-agent-browser-thumb]")!).opacity, still: (() => { const img = card.querySelector("img[data-agent-browser-thumb]") as HTMLImageElement | null; return Boolean(img && img.complete && img.naturalWidth > 0 && img.src.startsWith("data:")); })() } : null;
    }), 30_000);
    console.log("  브라우저 카드 만료:", JSON.stringify(expired));
    assert.deepEqual(expired, { pill: "만료됨 · 다시 열기", time: false, open: false, thumb: "0.5", still: true }, "만료 모양(흐린 썸네일 — 지워지지 않는 그림으로)");
    // 멈춘 결과도 AI 가 말로 전한다(카드에 끝 줄을 그리지 않는다 — 명세 10 §4-4)
    const toldStop = await until("멈춘 결과를 말로", async () => { const told = await stopTold(); return told.length > toldBefore && !(await page.$("[data-talk-activity]")) ? told : null; }, 60_000);
    console.log("  멈춘 뒤 AI:", toldStop.at(-1));
    const order = (await page.evaluate(`(() => { const lines = [...document.querySelectorAll("[data-talk-message]")]; return [lines.findLastIndex((el) => el.querySelector("[data-agent-browser][data-expired]")), lines.findLastIndex((el) => /끝까지 하지 못했어요/.test(el.textContent || ""))]; })()`)) as number[];
    assert.ok(order[0] >= 0 && order[0] < order[1], `만료 카드 → AI 의 결과 말 순서가 아니에요(${order})`);
    await sleep(800); await end(); await shot("4-3-브라우저-만료");
    // 4-3' — 만료 알약의 [다시 열기](참고 앱 도움말 "만료됨. 다시 열어 달라고 하기" — scripts/talk-cards.test.ts 2-1): 진짜 대화 길(onSay = send)로 손님 말 하나. 같은 순간 두 번 · 한 번 더 눌러도 하나
    const reopenLook = await page.evaluate(() => {
      const button = [...document.querySelectorAll<HTMLButtonElement>("[data-talk-card=browser] [data-agent-browser-reopen]")].at(-1)!, pill = button.parentElement!, [b, p] = [getComputedStyle(button), getComputedStyle(pill)];
      return { text: button.textContent, color: b.color, weight: b.fontWeight, height: button.getBoundingClientRect().height, pill: [p.backgroundColor, p.color], disabled: button.disabled };
    });
    console.log("  [다시 열기]:", JSON.stringify(reopenLook));
    assert.deepEqual(reopenLook, { text: "다시 열기", color: "rgb(0, 0, 0)", weight: "700", height: 42, pill: ["rgb(255, 255, 255)", "rgb(122, 122, 122)"], disabled: false }, "흰 알약 안 '만료됨'(회색) · '다시 열기'(검정 굵게 · 누르는 자리 42)");
    await shot("4-3-브라우저-만료-다시열기");
    const reopenSaid = () => page.$$eval("[data-talk-message=user]", (els) => els.filter((el) => (el.textContent ?? "").includes("브라우저를 다시 열어 줘")).length);
    await page.evaluate(() => { const button = [...document.querySelectorAll<HTMLButtonElement>("[data-talk-card=browser] [data-agent-browser-reopen]")].at(-1)!; button.click(); button.click(); });
    await until("다시 열어 달라는 손님 말", async () => (await reopenSaid()) >= 1, 10_000);
    await sleep(600);
    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>("[data-talk-card=browser] [data-agent-browser-reopen]")].at(-1)!.click());
    await sleep(400);
    assert.equal(await reopenSaid(), 1, "세 번 눌러도 손님 말은 하나");
    assert.ok(await page.$eval("[data-talk-card=browser] [data-agent-browser-reopen]", (el) => (el as HTMLButtonElement).disabled), "누른 뒤에는 못 누른다");
    const posted = await until("손님 말이 AI 에게 갔다(읽음)", async () => !(await page.$("[data-talk-activity]")) && (await page.evaluate(() => [...document.querySelectorAll("[data-talk-message=user]")].some((el) => (el.textContent ?? "").includes("브라우저를 다시 열어 줘") && !el.hasAttribute("data-unsent")))), 60_000);
    assert.ok(posted);
    // 그 말의 AI 답이 끝까지 흘러나온 뒤 다음 장면으로(답이 흐르는 동안은 되돌리기를 고를 수 없다) — 대화 글이 1.5초 그대로이고 상태 줄 · 타자 점이 없을 때
    let lastText = "", still = 0;
    await until("다시 열기 뒤 AI 답이 끝까지", async () => {
      const now = await page.evaluate(() => document.querySelector("[data-talk-thread]")?.textContent ?? "");
      if (now === lastText && !(await page.$("[data-talk-activity]")) && !(await page.$("[data-talk-typing]"))) still += 1; else { still = 0; lastText = now; }
      return still >= 6;
    }, 60_000, 250);
    // 7 — 말풍선 길게 누르기(손가락 0.45초) → [답장] [복사] [여기로 되돌리기]
    // 진짜 마우스는 먼저 화면 구석(고정 머리줄)으로 — 앞 장면의 클릭 자리에 남아 있으면 대화가 밀릴 때 그 아래 말풍선에 '떠남'이 가서
    // 말풍선들이 함께 쓰는 길게 누르기 시계가 끊긴다(손가락만 있는 휴대폰에서는 생기지 않는 일)
    const hold = async (selector: string, index: number) => { await page.mouse.move(1, 1); await page.evaluate((sel, i) => { const el = document.querySelectorAll<HTMLElement>(sel)[i]; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: r.x + 10, clientY: r.y + 10, pointerType: "touch" })); }, selector, index); await sleep(700); };
    const menuItems = () => page.$$eval("[data-talk-menu-item]", (els) => els.map((el) => el.getAttribute("data-talk-menu-item")));
    await hold("[data-talk-message=user]", 0);
    const items = await until("길게 누르기 메뉴", async () => { const list = await menuItems(); return list.length ? list : null; }, 5_000);
    assert.deepEqual(items, ["reply", "copy", "select", "rewind"], "손님 말: 답장 · 복사 · 선택 · 되돌리기");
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
    assert.deepEqual(await menuItems(), ["reply", "copy", "select"], "AI 말: 답장 · 복사 · 선택");
    await page.click("[data-talk-menu-item=reply]");
    await until("답장 줄", () => page.$("[data-talk-replying]"), 5_000);
    await shot("09-답장중");
    await page.click("[data-talk-replying] button");

    // 10 — 보내기 실패(참고 앱 실측 3-9): 서버에 닿지 못하면 말풍선은 남고 '전송 안 됨' + 입력창 위 띠 → 단추 없이 저절로 다시 보내 같은 말 하나로 이어진다
    await page.setRequestInterception(true);
    let blocked = 0;
    const block = (req: import("puppeteer-core").HTTPRequest) => { if (req.method() === "POST" && req.url().endsWith("/api/talk") && blocked === 0) { blocked += 1; void req.abort("internetdisconnected"); } else void req.continue(); };
    page.on("request", block);
    const before = (await page.$$("[data-talk-message=user]")).length;
    await say("오늘 영업시간 다시 알려 줘");
    await until("보내기 실패 띠", () => page.$("[data-talk-band]"), 15_000);
    assert.equal(await page.$eval("[data-talk-composer] textarea", (el) => (el as HTMLTextAreaElement).value), "", "말풍선이 남고 입력창으로 되돌리지 않는다");
    assert.equal(await page.$("[data-talk-resend]"), null, "[다시 보내기] 단추가 없다");
    await end(); await shot("10-보내기실패-전송안됨");
    const aiBefore = (await aiTexts()).length;
    await until("저절로 다시 보낸 말에 답", async () => !(await page.$("[data-talk-band]")) && !(await page.$("[data-talk-activity]")) && (await aiTexts()).length > aiBefore, 60_000);
    assert.equal((await page.$$("[data-talk-message=user]")).length, before + 1, "다시 보내도 손님 말은 하나");
    page.off("request", block); await page.setRequestInterception(false);
    await sleep(600); await end(); await shot("11-다시보낸뒤");

    // 12 — 알림 [확인하기](?run=)로 열기: 새 대화에서도 그 작업 카드가 열린다
    const runId = runIds[0];
    assert.ok(runId, `작업 번호를 알았다 (${await page.evaluate(() => Object.keys(localStorage).join(","))})`);
    let posts = 0;
    const count = (req: import("puppeteer-core").HTTPRequest) => { if (req.method() === "POST" && req.url().endsWith("/api/talk") && !(req.postData() ?? "").includes("\"report\"")) posts += 1; };
    page.on("request", count);
    // 연 작업은 실시간 화면(WS) · 상태 묻기가 이어져 네트워크가 조용해지지 않는다 — 문서만 읽히면 다음 줄이 카드를 기다린다
    await page.goto(`${APP}/plan/talk?new=1&run=${runId}`, { waitUntil: "domcontentloaded" });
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
    console.log("flow-shots: 진행 한 줄 · 선택지 카드 · 승인 카드 · 서버 브라우저 카드(만료) · 말로 결과 · 길게 누르기 · 되돌리기 확인 · 답장 · 보내기 실패 · 알림 링크 · 초안 확인");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
  }
}
main().then(() => process.exit(process.exitCode ?? 0), (error) => { console.error(error); process.exit(1); });
