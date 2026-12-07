import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import puppeteer, { type Page } from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 넘겨받기 전체 화면을 412px 휴대폰에서 실제로 눌러 보기(이 Mac · 실제 AI 0원 · 실제 사이트 0번) — PR 검사에는 넣지 않는다(크롬 필요).
 * 진짜 작업 서버 코드(scripts/agent-runner/remote)를 검증 전용 스위치(대본 두뇌 + 가짜 사이트)로 띄우고, 대화에서 인증번호 화면 넘김을 받아 [크게 보기]로 전체 화면을 연다.
 *   01 연결 중(화면 그림만 처음부터 막아 둔다 — 이 페이지 안의 WebSocket 을 감싸 frame 사건을 버린다) → 02 화면 → 03 더 보기 메뉴 → 04 트랙패드(손가락으로 포인터 옮김)
 *   → 05 사용법 시트 → (375 · 412 × 812 에서 더 보기 판 · 사용법 시트 자리 재기 + 끝까지 스크롤) → 06 키보드 보기 → [다 했어요] → 07 전체 화면이 닫히고 대화로
 * 단추 자리는 화면 실측(10 문서 2-9)과 맞는지 잰다(1dp ≈ 1px — 위끝은 웹이라 상태줄 대신 안전 영역 + 16).
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/agent-remote-preview/handover-shots.ts     포트: PORT_BASE(기본 60431)부터 세 개
 *   RTC=1 이면 실시간 영상(AGENT_LIVE_WEBRTC=1 · ffmpeg 필요)도 켠다 — 영상이 서는지(readyState ≥ 2) · 선 뒤 JPEG 0장 · 뒤로 가면 영상도 멈춤 · 화면을 떠나면 ffmpeg 0개
 * .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더(복제본)에서 돌린다.
 */
const BASE = Number(process.env.PORT_BASE || 60431);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, FAKE_PORT = BASE + 2, W = 412, H = 915;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const SHOP = "https://dalbit.example/";
const RTC = process.env.RTC === "1";
/** 이 미리보기가 띄운 ffmpeg(127.0.0.1 RTP) 수 */
const encoders = () => execFileSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" }).split("\n").filter((line) => /^\s*\d+\s+\S*ffmpeg\s.*rtp:\/\/127\.0\.0\.1/.test(line)).length;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다림 끝: ${what}`); await sleep(250); } };

/**
 * 이 페이지의 WebSocket 을 감싼다 — window.__holdFrames 가 참이면 화면 그림(이진 · 예전 JSON)을 버린다(연결 중 장면용).
 * 받은 그림 수 · 바이트(__frames)와 기기가 보낸 화면 켬/끔(__views)을 센다 — 그림 내용은 보지 않는다
 */
const HOLD_FRAMES = `(() => {
  const Native = window.WebSocket;
  window.__holdFrames = false;
  window.__sockets = [];
  window.__frames = { bin: 0, json: 0, bytes: 0 };
  window.__views = [];
  window.__rtc = [];
  class Held extends Native {
    constructor(...args) { super(...args); window.__sockets.push(this); }
    send(data) { try { const message = JSON.parse(data); if (message.type === "view") window.__views.push(message.on); if (message.type === "rtc") window.__rtc.push(message.op); } catch {} return super.send(data); }
    set onmessage(fn) {
      super.onmessage = fn && ((event) => {
        const bin = typeof event.data !== "string", frame = bin || event.data.includes('"event":"frame"');
        if (frame && window.__holdFrames) return;
        if (bin) { window.__frames.bin++; window.__frames.bytes += event.data.byteLength; } else if (frame) window.__frames.json++;
        fn.call(this, event);
      });
    }
    get onmessage() { return super.onmessage; }
  }
  window.WebSocket = Held;
})();`;
type Counts = { bin: number; json: number; bytes: number };

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-handover-preview-`);
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  const { startRemote } = await import("../agent-runner/remote/main");
  const runner = await startRemote({
    ...process.env, AGENT_RUNNER_KEY: key, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_FAKE_APPROVE: "manual", AGENT_ALLOWED_ORIGINS: APP, AGENT_PORT: String(RUNNER_PORT), AGENT_LISTEN_HOST: "127.0.0.1",
    AGENT_DATA_DIR: `${data}/data`, AGENT_VAULT_KEY: `v1:${randomBytes(32).toString("base64")}`, AGENT_VAULT_API_URL: `${APP}/api/agent/vault`, AGENT_FAKE_SITE_PORT: String(FAKE_PORT), ANTHROPIC_API_KEY: undefined,
    // 미리보기를 끌 때 돌던 일을 기다리지 않는다(내려가기 한도 — core.ts DRAIN)
    AGENT_DRAIN_MAX_MINUTES: "0",
    ...(RTC ? { AGENT_LIVE_WEBRTC: "1", AGENT_RTC_PORTS: `${BASE + 10}-${BASE + 29}` } : {}),
  });
  assert.ok(runner?.fake, "작업 서버(검증 전용)가 떴다");
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "350" }, stdio: "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const page = await (await browser.createBrowserContext()).newPage();
    await page.evaluateOnNewDocument(HOLD_FRAMES);
    await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 240_000 });
    const shot = async (name: string) => {
      await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined);
      if (!SHOTS) return;
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/${name}.png` });
      console.log(`  캡처: ${SHOTS}/${name}.png`);
    };
    const type = async (text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); };
    const send = () => page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click());
    const runCard = () => page.$$eval("[data-agent-run-card]", (els) => { const el = els.at(-1); return el ? { status: el.getAttribute("data-status"), open: el.hasAttribute("data-open"), request: el.querySelector("[data-agent-request]")?.getAttribute("data-agent-request") ?? "" } : null; });
    const box = (selector: string) => page.$eval(selector, (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; });
    const click = (selector: string) => page.evaluate((sel) => (document.querySelector(sel) as HTMLElement).click(), selector);

    // 인증번호 화면 넘김을 받는다 — 연결 중 장면을 찍으려고 화면 그림은 처음부터 막아 둔다(전체 화면을 연 뒤 푼다)
    await page.evaluate(() => { (window as unknown as { __holdFrames: boolean }).__holdFrames = true; });
    // 동의 기록이 없는 계정이면 대화 화면 대신 동의 단계(/account/ai-consent)가 먼저 뜬다 — 체크하고 동의한다(scripts/talk-preview/frame-shots.ts 와 같은 길)
    if (await page.waitForSelector("[data-ai-consent-step=ask]", { timeout: 6000 }).catch(() => null)) {
      await page.evaluate(() => document.querySelector<HTMLInputElement>("[data-ai-consent-step] input[type=checkbox]")?.click());
      await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-ai-consent-step-agree]")?.click());
      await until("대화 화면으로 돌아옴", () => page.evaluate(() => location.pathname.startsWith("/plan/talk") && !!document.querySelector("[data-talk-composer] textarea")));
    }
    await type(`${SHOP} 회원 가격 확인해 줘`); await send();
    await until("인증번호 화면 넘김", async () => { const now = await runCard(); return now?.status === "needs_human" && now.request === "otp" && now.open ? now : null; }, 90_000);
    await page.evaluate(() => document.querySelector("[data-agent-run-card][data-open]")?.scrollIntoView({ block: "center" }));
    await click("[data-agent-run-big]");
    await until("전체 화면", () => page.$("[data-agent-handover]"));
    await until("연결 중 한 줄", async () => (await page.$eval("[data-handover-wait]", (el) => el.textContent ?? "").catch(() => "")).includes("연결하는 중"));
    await sleep(300); await shot("2-9-01-연결중");
    // 그림을 풀고 통로를 한 번 끊는다 — 다시 붙으면 작업 서버가 마지막 화면을 보낸다(가짜 페이지는 그대로라 새 그림이 저절로 오지 않는다)
    await page.evaluate(() => { const w = window as unknown as { __holdFrames: boolean; __sockets: WebSocket[] }; w.__holdFrames = false; for (const ws of w.__sockets) if (ws.readyState === 1) ws.close(); });
    await until("화면이 온다", async () => !(await page.$("[data-handover-wait]")) && (await page.$eval("[data-agent-handover] img", (el) => (el as HTMLImageElement).naturalWidth > 0)), 30_000);
    await sleep(400); await shot("2-9-02-화면");

    // 단추 자리 — 실측(2-9)과 맞는가
    const measured = {
      back: await box("[data-handover=back]"), help: await box("[data-handover=help]"), menu: await box("[data-handover=menu]"),
      paste: await box("[data-handover=paste]"), done: await box("[data-handover=done]"), keyboard: await box("[data-handover=keyboard]"),
      media: await box("[data-agent-handover] img"),
    };
    console.log("  자리:", JSON.stringify(measured));
    assert.deepEqual([measured.back.w, measured.back.h, measured.back.x, measured.back.y], [44, 44, 16, 16], "← 44 · 왼쪽 16 · 위 16(안전 영역 0)");
    assert.equal(measured.menu.x + measured.menu.w, W - 16, "더 보기 오른쪽 16"); assert.equal(measured.menu.x - (measured.help.x + measured.help.w), 10, "사용법 · 더 보기 사이 10");
    assert.deepEqual([measured.paste.w, measured.paste.h, measured.paste.x], [48, 48, 16]); assert.deepEqual([measured.keyboard.w, measured.keyboard.x + measured.keyboard.w], [48, W - 16]);
    assert.deepEqual([measured.done.w, measured.done.h], [135, 54]); assert.equal(measured.done.x + measured.done.w / 2, W / 2, "알약 가운데");
    assert.equal(H - (measured.done.y + measured.done.h), 12, "알약 아래 12(안전 영역 0)");
    assert.equal(measured.media.w, W, "서버 화면은 가로 꽉"); assert.ok(Math.abs(measured.media.y + measured.media.h / 2 - H / 2) < 1, "세로 가운데");

    const media = measured.media;
    // 입력칸을 손가락으로 누르면 키보드(보이지 않는 입력칸)에 초점이 가고, 친 글이 서버 화면의 칸에 들어간다
    await page.touchscreen.tap(media.x + media.w / 2, media.y + media.h * 0.34); // 가짜 사이트의 인증번호 칸(서버 화면 높이의 34%)
    await until("키보드 초점", () => page.evaluate(() => { const el = document.activeElement; return Boolean(el && el.tagName === "INPUT" && el.closest("[data-agent-handover]")); }), 5_000);
    await until("키보드 숨기기로 바뀜", async () => (await page.$eval("[data-handover=keyboard]", (el) => el.getAttribute("aria-label"))) === "키보드 숨기기", 5_000);
    await page.keyboard.type("4829", { delay: 40 });
    await sleep(1200); await shot("2-9-02b-입력칸-누름");
    await page.click("[data-handover=keyboard]");

    // 화면 그림 길(이진) — 앱이 뒤로 가면 view 끔 → 서버 화면이 바뀌어도 0장, 앞으로 오면 가장 최근 한 장
    const counts = () => page.evaluate(() => ({ ...(window as unknown as { __frames: Counts }).__frames }));
    const views = () => page.evaluate(() => [...(window as unknown as { __views: boolean[] }).__views]);
    const setFront = (front: boolean) => page.evaluate(`Object.defineProperty(document, "visibilityState", { configurable: true, get() { return ${JSON.stringify(front ? "visible" : "hidden")}; } }); document.dispatchEvent(new Event("visibilitychange"));`);
    if (RTC) {
      // 실시간 영상 — 서고(readyState ≥ 2 · 그림 위에 보임) · 선 뒤에는 JPEG 0장 · 서버 화면이 바뀌면 영상에 · 뒤로 가면 영상도 멈춤
      const video = "[data-agent-handover] video";
      const started = Date.now();
      await until("실시간 영상이 선다", () => page.$eval(video, (el) => { const v = el as HTMLVideoElement; return v.readyState >= 2 && v.hasAttribute("data-on") && v.videoWidth > 0; }), 15_000);
      const played = () => page.$eval(video, (el) => (el as HTMLVideoElement).getVideoPlaybackQuality().totalVideoFrames);
      const size = await page.$eval(video, (el) => `${(el as HTMLVideoElement).videoWidth}x${(el as HTMLVideoElement).videoHeight}`);
      console.log(`  영상: 키보드를 닫고 ${Date.now() - started}ms 안에 섬 · ${size} · ffmpeg ${encoders()}개`);
      await sleep(500);
      const before = await counts(), f0 = await played();
      await page.touchscreen.tap(media.x + media.w / 2, media.y + media.h * 0.34); await sleep(300);
      await page.keyboard.type("77", { delay: 40 }); await sleep(1500);
      const after = await counts(), f1 = await played();
      assert.equal(after.bin, before.bin, `영상이 선 뒤에는 이 기기에 JPEG 0장 — ${before.bin} → ${after.bin}`);
      assert.ok(f1 > f0, `서버 화면이 바뀌면 영상에 온다 — ${f0} → ${f1}`);
      await page.click("[data-handover=keyboard]");
      await sleep(600); await shot("2-9-08-실시간영상");
      await setFront(false);
      await until("view 끔을 보냄", async () => (await views()).at(-1) === false, 5_000);
      await sleep(800);
      const h0 = await played(); await sleep(2500); const h1 = await played();
      assert.ok(h1 - h0 <= 1, `뒤에 있는 동안 영상도 멈춘다 — ${h0} → ${h1}`);
      await setFront(true);
      await until("앞으로 오면 영상이 다시 온다", async () => (await played()) > h1, 5_000);
      console.log(`  영상 화면: ${f1}장 · 뒤에 있는 2.5초 동안 ${h1 - h0}장 · JPEG(이진) ${after.bin}장에서 멈춤`);
    } else {
      const first = await counts();
      assert.ok(first.bin > 0 && first.json === 0, `이진 그림만 받는다 — ${JSON.stringify(first)}`);
      await setFront(false);
      await until("view 끔을 보냄", async () => (await views()).at(-1) === false, 5_000);
      await sleep(300);
      const hidden = await counts();
      // 뒤에 있는 동안 서버 화면을 바꾼다 — 인증번호 칸을 다시 눌러 글자를 더 넣는다(진짜 입력 길)
      await page.touchscreen.tap(media.x + media.w / 2, media.y + media.h * 0.34); await sleep(300);
      await page.keyboard.type("13", { delay: 40 }); await sleep(1500);
      const still = await counts();
      assert.equal(still.bin, hidden.bin, `뒤에 있는 동안 서버 화면이 바뀌어도 그림 0장 — ${hidden.bin} → ${still.bin}`);
      await setFront(true);
      await until("앞으로 오면 view 켬", async () => (await views()).at(-1) === true, 5_000);
      await until("가장 최근 그림이 온다", async () => (await counts()).bin > still.bin, 5_000);
      const back = await counts();
      console.log(`  그림: 이진 ${back.bin}장 · 평균 ${Math.round(back.bytes / back.bin / 1024)}KB · JSON ${back.json}장 · 뒤에 있는 동안 ${still.bin - hidden.bin}장 · 앞으로 온 뒤 ${back.bin - still.bin}장 · 켬/끔 ${JSON.stringify(await views())}`);
      await sleep(600); await shot("2-9-02c-뒤에서-입력한-뒤");
      await page.click("[data-handover=keyboard]");
    }

    // 더 보기 메뉴
    await click("[data-handover=menu]"); await until("메뉴", () => page.$("[role=menu]"));
    const menuBox = await box("[role=menu]");
    console.log("  메뉴:", JSON.stringify(menuBox));
    await sleep(200); await shot("2-9-03-더보기메뉴");
    // 트랙패드 켜기 → 손가락으로 포인터 옮기기
    await click("[data-handover=trackpad]");
    await until("트랙패드 모드", () => page.$("[data-agent-handover][data-mode=trackpad]"));
    const cdp = await page.createCDPSession();
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
    await touch("touchStart", media.x + 100, media.y + 300);
    for (let i = 1; i <= 12; i++) { await touch("touchMove", media.x + 100 + i * 6, media.y + 300 + i * 5); await sleep(16); }
    await touch("touchEnd", 0, 0);
    await until("포인터", () => page.$("[data-handover-cursor]"));
    await sleep(300); await shot("2-9-04-트랙패드-포인터");
    // 사용법
    await click("[data-handover=help]"); await until("사용법 시트", () => page.$("[data-handover-help]"));
    const sheet = await box("[data-handover-help]");
    assert.ok(Math.abs(sheet.h - H / 2) < 1, `시트 높이 50% — ${sheet.h}`);
    await sleep(300); await shot("2-9-05-사용법");
    await click("[data-handover=help-close]");
    await until("시트 닫힘", async () => !(await page.$("[data-handover-help]")), 5_000);
    // 375 · 412 × 812 — 더 보기 판 · 사용법 시트가 참고 앱 경계 그대로(scripts/agent-trackpad.test.ts 10 의 화면 쪽)
    //   판: 원 아래끝 + 틈 12(실측 표 handover/morePanel.gapBelowButton — 참고 앱은 11.8 가림, 일부러 다름) · 오른쪽 27.8 · 169.9 × 86.5 · 원을 하나도 가리지 않는다 · 화면 안
    //   시트: 높이 50% · 처음 보이는 줄은 참고 앱 간격대로 · 나머지는 시트 안 스크롤로 마지막 줄까지 다 보인다 · 글이 옆으로 넘치지 않는다
    for (const [w, h] of [[375, 812], [412, 812]] as const) {
      await page.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
      await sleep(400);
      const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      assert.ok(wide <= w, `${w}×${h}: 가로 넘침 0 — ${wide}`);
      await click("[data-handover=menu]"); await until("메뉴", () => page.$("[role=menu]"));
      const dots = await box("[data-handover=menu]"), helpRound = await box("[data-handover=help]"), back = await box("[data-handover=back]"), panel = await box("[role=menu]");
      const rows = await page.$$eval("[role=menu] button", (els) => els.map((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
      console.log(`  ${w}×${h} 판:`, JSON.stringify(panel), "줄:", JSON.stringify(rows.map((r) => Math.round((r.y + r.h / 2 - dots.y) * 10) / 10)));
      const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.6, `${w}×${h}: ${what} ${b} — ${a}`);
      near(panel.y - (dots.y + dots.h), 12, "판 위끝 = ··· 원 아래끝 + 틈"); near(w - (panel.x + panel.w), 27.8, "판 오른쪽"); near(panel.w, 169.9, "판 폭"); near(panel.h, 86.5, "판 높이");
      near(panel.y - (helpRound.y + helpRound.h), 12, "판 위끝 = ? 원 아래끝 + 틈(가리는 양 0)");
      assert.ok(panel.x >= 0 && panel.x + panel.w <= w, `${w}×${h}: 판이 화면 안`);
      assert.ok(panel.x > back.x + back.w, `${w}×${h}: ← 원은 가리지 않는다`);
      assert.equal(rows.length, 2); near(rows[0].y + rows[0].h / 2 - panel.y, 25.1, "첫 줄 가운데 = 판 위끝 +"); near(rows[1].y + rows[1].h / 2 - panel.y, 61.1, "둘째 줄 가운데 = 판 위끝 +");
      assert.ok(rows[0].y + rows[0].h / 2 - 8 > dots.y + dots.h, `${w}×${h}: 첫 줄 글은 원 아래에 다 보인다`);
      await sleep(200); await shot(`2-9-03-더보기메뉴-${w}x${h}`);
      await click("[data-handover=menu]"); await until("메뉴 닫힘", async () => !(await page.$("[role=menu]")), 5_000);

      await click("[data-handover=help]"); await until("사용법 시트", () => page.$("[data-handover-help]"));
      const sheetBox = await box("[data-handover-help]");
      near(sheetBox.h, h / 2, "시트 높이 50%");
      const lines = () => page.$eval("[data-handover-help]", (sheet) => {
        const s = sheet.getBoundingClientRect();
        const items = [...sheet.querySelectorAll("p")].map((p) => { const r = p.getBoundingClientRect(); return { top: r.top - s.top, bottom: r.bottom - s.top, right: r.right, overflows: p.scrollWidth > p.clientWidth }; });
        return { items, sheetBottom: s.height, sheetRight: s.right, scrollTop: sheet.scrollTop, room: sheet.scrollHeight - sheet.clientHeight };
      });
      const start = await lines();
      assert.equal(start.items.length, 14, "몸짓 7가지(이름 + 설명)");
      assert.ok(start.items.every((it) => !it.overflows && it.right <= start.sheetRight - 24 + 0.5), `${w}×${h}: 사용법 글이 옆으로 넘치지 않는다`);
      const shownAtStart = start.items.filter((it, i) => i % 2 === 1 && it.bottom <= start.sheetBottom).length;
      console.log(`  ${w}×${h} 시트: 처음 다 보이는 항목 ${shownAtStart}개 · 스크롤 여유 ${Math.round(start.room)}`);
      await sleep(300); await shot(`2-9-05-사용법-${w}x${h}`);
      // 끝까지 내리면 마지막 줄까지 다 보인다(처음 안 보이던 줄은 모두 이 사이에 지나간다 — 내용이 이어져 있다)
      await page.$eval("[data-handover-help]", (sheet) => { sheet.scrollTop = sheet.scrollHeight; });
      await sleep(300);
      const end = await lines();
      const last = end.items.at(-1)!;
      assert.ok(shownAtStart === 7 || end.scrollTop > 0, `${w}×${h}: 다 안 보이면 시트가 스크롤된다`);
      assert.ok(last.top >= 0 && last.bottom <= end.sheetBottom, `${w}×${h}: 끝까지 내리면 7번째 설명이 시트 안에 다 보인다 — ${Math.round(last.bottom)} / ${Math.round(end.sheetBottom)}`);
      await shot(`2-9-05b-사용법-끝까지-${w}x${h}`);
      await click("[data-handover=help-close]"); await until("시트 닫힘", async () => !(await page.$("[data-handover-help]")), 5_000);
    }
    await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await sleep(300);
    // 키보드 보기
    await page.click("[data-handover=keyboard]");
    await until("키보드 숨기기로 바뀜", async () => (await page.$eval("[data-handover=keyboard]", (el) => el.getAttribute("aria-label"))) === "키보드 숨기기");
    await sleep(200); await shot("2-9-06-키보드열림");
    await page.click("[data-handover=keyboard]");
    // [다 했어요] → 닫힌다
    const rtcBeforeDone = (await page.evaluate(() => (window as unknown as { __rtc: string[] }).__rtc.length)) as number;
    await page.click("[data-handover=done]");
    await until("전체 화면이 닫힌다", async () => !(await page.$("[data-agent-handover]")), 30_000);
    await sleep(800); await shot("2-9-07-다했어요-뒤");
    if (RTC) {
      // 차례가 끝나는 길(서버가 닫음 · turn:true)은 규칙 시험(agent-live-rtc 3)이 본다. 여기서는 가짜 사이트가 인증번호를 다시 물어 차례가 이어지므로
      // 펼친 카드의 작은 화면에서 영상이 다시 선다 — 손님 화면이 떠나면(통로가 끊기면) 서버가 ffmpeg 를 닫는지 본다
      const sent = () => page.evaluate(() => [...(window as unknown as { __rtc: string[] }).__rtc]);
      console.log(`  [다 했어요] 뒤 보낸 영상 신호 ${JSON.stringify((await sent()).slice(rtcBeforeDone))} · 카드 ${(await runCard())?.status} · ffmpeg ${encoders()}개`);
      await page.goto("about:blank");
      await until("손님 화면이 떠나면 ffmpeg 0개", async () => encoders() === 0, 10_000);
      console.log("  손님 화면이 떠난 뒤 ffmpeg 0개");
    }
    console.log("handover-shots: 연결 중 · 화면 · 메뉴 · 트랙패드 · 사용법 · 키보드 · [다 했어요] 확인");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
    rmSync(data, { recursive: true, force: true });
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
