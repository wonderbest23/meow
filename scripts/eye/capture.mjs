/*
 * 손님 화면을 모두 휴대폰 폭(375)으로 찍어 AI 점검자(.claude/agents/screen-eye.md)에게 넘길 폴더를 만든다.
 *   node scripts/eye/capture.mjs <미리보기 주소> <폴더> [--all] [화면 이름 …]
 * 지난 점검 때와 모습(look.mjs 의 pageLook)이 같은 화면은 list.json 에 changed:false 로 적어 다시 보지 않는다(--all 이면 모두 다시 본다).
 * 그림으로 모르는 것(창 · 오류 · 누른 상태 · 지운 글)은 바뀐 파일의 앞뒤 비교를 texts-1.txt … 에 적어 글로 점검한다(texts.mjs).
 * 찍기 전에 두 가지를 확인한다: 지금 코드로 만든 빌드인가 · 여백이나 값이 바뀌면 알아채는가(proveLook).
 * 가짜 AI · 메모리 DB 미리보기에서만 돈다. 그림은 저장소에 넣지 않는다.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { makePlanInPage } from "../ui-rules-make-plan.mjs";
import { CLOCK, setClock } from "./clock.mjs";
import { EYE, fileLooks, lookFiles, pageLook, proveLook, read, ROOT, seen, short, shotOf, SHOWN_SAMPLES, STAMP, table, TALK_SCENE, talkScene, tracked, twins } from "./look.mjs";
import { changedTexts, sheets, sumOf, unread } from "./texts.mjs";

const [BASE, OUT, ...rest] = process.argv.slice(2);
if (!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(BASE ?? "") || !OUT) { console.error("쓰는 법: node scripts/eye/capture.mjs http://127.0.0.1:<포트> <폴더> [--all] [화면 이름 …]"); process.exit(2); }
const again = rest.includes("--all"), only = rest.filter((one) => one !== "--all"), T = table(), before = seen();
const screens = T.screens.filter((one) => !only.length || only.includes(one.name));
const missing = only.filter((name) => !T.screens.some((one) => one.name === name));
if (missing.length) { console.error(`eye.json screens 에 없는 이름: ${missing.join(" · ")}`); process.exit(2); }
const samples = JSON.parse(read(SHOWN_SAMPLES)), looks = fileLooks(), stamp = existsSync(join(ROOT, STAMP)) ? JSON.parse(read(STAMP)) : null;
const stale = stamp ? Object.keys(looks).filter((path) => path !== EYE && stamp.files[path] !== looks[path]) : ["(빌드 기록이 없음)"];
if (stale.length) { console.error(`지금 코드로 만든 빌드가 아니다 — 먼저 bash scripts/preview/build.sh\n  ${stale.slice(0, 8).join("\n  ")}`); process.exit(2); }
if (!(await (await fetch(BASE)).text()).includes(stamp.build)) { console.error("미리보기가 옛 빌드로 떠 있다 — 다시 띄운다(bash scripts/eye/preview.sh)"); process.exit(2); }
const clock = existsSync(join(ROOT, CLOCK)) ? JSON.parse(read(CLOCK)) : null;
if (clock?.day !== T.day) { console.error("미리보기의 날짜가 eye.json 의 day 와 다르다 — bash scripts/eye/preview.sh 로 띄운다"); process.exit(2); }
// 오래 떠 있던 미리보기는 정오 · 자정을 넘어 시각과 날짜가 달라진다
if (Date.now() + clock.shift - clock.from > 60 * 60_000) { console.error("미리보기를 띄운 지 한 시간이 넘었다 — bash scripts/eye/preview.sh 로 다시 띄운다"); process.exit(2); }
mkdirSync(OUT, { recursive: true });
const exe = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
/** 서버와 같은 날의 시계로 여는 새 탭 */
const tab = async (context) => { const page = await context.newPage(); await page.evaluateOnNewDocument(setClock, clock.shift); return page; };
const PHONE = { width: 375, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, SLICE = 800;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
{ const page = await browser.newPage(), blind = await proveLook(page); await page.close(); if (blind.length) { await browser.close(); console.error(`바뀐 것을 못 알아챈다: ${blind.join(" · ")} — scripts/eye/look.mjs 의 pageLook 을 고친다`); process.exit(2); } }

/** 화면을 끝까지 보이게 늘릴 높이 — 안에서 따로 구르는 칸까지 */
const tall = () => { let more = Math.max(0, document.documentElement.scrollHeight - innerHeight); for (const el of document.querySelectorAll("*")) if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.clientHeight > 200) more = Math.max(more, el.scrollHeight - el.clientHeight); return innerHeight + more; };

/** 창을 늘린다 — 늘린 뒤에도 남으면(more) 그만큼 더. 늘리는 만큼 커지는 칸(100vh) 아래의 글은 끝까지 남는다 */
async function stretch(page, height, turns, most) {
  for (let turn = 1; ; turn++) {
    await page.setViewport({ ...PHONE, height }); await sleep(turn > 1 ? 200 : 500);
    const more = await page.evaluate(tall);
    if (more <= height + 1 || turn >= turns || more > most) return { height, more };
    height = more;
  }
}
/* 찍기 전에 스스로 재 본다 — 아래가 남는 두 짜임(2026-12-29 독립 대조): 창 높이의 88%인 칸은 끝까지 늘고, 100vh 뒤의 글은 남았다고 말해야 한다 */
{
  const page = await browser.newPage(), leftOf = async (html) => { await page.setViewport(PHONE); await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">${html}`); const got = await stretch(page, await page.evaluate(tall), 8, SLICE * 7); return got.more - got.height; };
  const sheet = await leftOf(`<div style="position:fixed;bottom:0;max-height:88dvh;overflow-y:auto"><p style="height:1400px;margin:0">글</p></div>`), under = await leftOf(`<body style="margin:0"><div style="height:100vh"></div><p style="height:700px;margin:0">글</p>`);
  await page.close(); if (sheet > 1 || under <= 1) { await browser.close(); console.error(`긴 화면의 아래를 놓친다(창 ${sheet} · 칸 뒤 ${under}) — capture.mjs 의 stretch 를 고친다`); process.exit(2); }
}

async function shoot(page, screen, planId) {
  const { name, path, press = [], cap = 7 } = screen;
  await page.setViewport(PHONE);
  // 첫 로딩은 진짜 화면이 오면 사라진다 — 스크립트를 끄면 서버가 먼저 보낸 로딩이 그대로 남고, '움직임 줄이기'로 도는 그림을 같은 자리에 세운다(늘 새 탭이라 되돌리지 않는다)
  if (screen.loading) { await page.setJavaScriptEnabled(false); await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]); }
  // 미리보기는 결제가 꺼져 있다 — 결제 화면만 '살 수 있음'으로 읽혀 그린다
  const mock = screen.payable ? await page.evaluateOnNewDocument(() => { const real = window.fetch; window.fetch = async (...args) => String(args[0]?.url ?? args[0]).includes("/api/plan/access") ? Response.json({ payable: true, authenticated: true }) : real(...args); }) : null;
  await page.goto("about:blank"); // 같은 주소에서 #만 바뀌면 새로 열리지 않아 앞 화면의 창이 남는다
  const answer = await page.goto(BASE + path.replaceAll("{planId}", planId), { waitUntil: "networkidle2", timeout: 45000 }).catch((error) => ({ error: String(error.message ?? error) }));
  if (mock) await page.removeScriptToEvaluateOnNewDocument(mock.identifier);
  await sleep(900);
  for (const want of press) {
    const hit = await page.evaluate((text) => { const el = [...document.querySelectorAll("button, a, summary, [role=tab], [role=button]")].find((one) => (one.innerText?.replace(/[⁠]/g, "").replace(/\s+/g, " ").trim() === text || one.getAttribute("aria-label") === text) && one.checkVisibility() && !one.disabled); el?.click(); return Boolean(el); }, want);
    if (!hit) return { name, path, error: `누를 것이 없음: ${want}` };
    await sleep(900);
  }
  const at = await page.evaluate(() => location.pathname), status = answer?.status?.() ?? 0;
  if (answer?.error || status >= 400) return { name, path, error: answer?.error ?? `열리지 않음(${status})` };
  if (at !== path.split(/[?#]/)[0]) return { name, path, error: `다른 화면으로 넘어감(${at})` };
  if (screen.loading && !(await page.evaluate(() => Boolean(document.querySelector("[data-first-loading]")?.checkVisibility())))) return { name, path, error: "로딩이 보이지 않음 — 서버가 첫 HTML 에 로딩을 보내지 않는다" };
  // 구른 자리로 모양을 정하는 화면 — 사진 · 글꼴이 다 온 뒤의 자리로 한 번 더 재게 한다(먼저 온 사진에 따라 값이 달랐다)
  await page.evaluate(async () => { await document.fonts.ready; for (const name of ["scroll", "resize"]) window.dispatchEvent(new Event(name)); });
  await sleep(150);
  // 스크립트로 움직이는 첫 화면(hero-swipe)은 15초 그대로 두면 제자리에 멎는다 — 멎은 모습을 적어야 찍을 때마다 값이 같다
  if (!screen.loading && await page.evaluate(() => Boolean(document.querySelector("[data-swipe]"))) && !(await page.waitForFunction(() => document.querySelector("[data-swipe]")?.hasAttribute("data-rest"), { timeout: 30000 }).then(() => true, () => false))) return { name, path, error: "첫 화면의 움직임이 멎지 않는다 — components/intro-site/hero-swipe.tsx 의 data-rest" };
  const got = await page.evaluate(pageLook, clock.from), scene = await page.evaluate(talkScene), pictures = [];
  if (!screen.loading && ((samples[name] && samples[name] !== shotOf(got)) || ((scene || (path === "/" && screen.guest)) && samples[TALK_SCENE] !== short(scene)))) return { name, path, error: "우리 화면을 찍어 소개 화면 · 찾아보기에 거는 그림이 옛것이다 — node --import tsx scripts/preview/shoot-sample-media.mts <미리보기 주소>" };
  // 그림 파일이 같은 이름으로 바뀌어도 안다
  got.sum += `\n${got.pictures.map((path) => `${path} ${looks[`public${path}`] ?? ""}`).sort().join("\n")}`;
  if (got.words.includes("페이지를 찾을 수 없어요")) return { name, path, error: "열리지 않음(없는 화면)" };
  const file = (part) => `${name.replace(/[\s/]+/g, "-")}-${part}.png`;
  await page.screenshot({ path: join(OUT, file("처음")) }); pictures.push(file("처음"));
  const full = await page.evaluate(tall); let height = Math.min(full, SLICE * cap);
  // 아래가 잘린 그림을 다 본 것으로 치지 않는다 — 글이 긴 화면(약관)만 eye.json 의 cap 으로 앞부분을 찍고 나머지는 글로 읽는다
  if (full > height && !screen.cap) return { name, path, error: `화면이 길어 아래가 안 찍힌다(${full}px) — eye.json 의 그 화면에 cap 을 적는다(${Math.ceil(full / SLICE)})` };
  // 화면 높이에 맞춰 커지는 그림이 있는 화면(scroll) — 창을 늘리면 그림이 일그러져, 손님처럼 내려가며 찍는다
  if (screen.scroll) {
    for (let part = 1, seen = 0; part <= cap; part++) {
      const top = await page.evaluate((step) => { window.scrollBy({ top: step, behavior: "instant" }); return Math.round(window.scrollY); }, PHONE.height - 90);
      if (top === seen) {
        if (part === 1 && full > PHONE.height + 1) return { name, path, error: "내려가지지 않아 처음 한 장뿐이다 — eye.json 의 그 화면에서 scroll 을 뺀다" };
        break;
      }
      if (part === cap && await page.evaluate(() => Math.ceil(scrollY + innerHeight) < document.documentElement.scrollHeight - 1)) return { name, path, error: `화면이 길어 아래가 안 찍힌다(${cap}장 뒤에도 남음) — eye.json 의 그 화면 cap 을 올린다` };
      seen = top; await sleep(1100); await page.screenshot({ path: join(OUT, file(part)) }); pictures.push(file(part));
    }
  } else if (height > PHONE.height + 1) {
    // 창 높이를 따라 커지는 칸(88dvh 창 …)은 늘려도 아래가 조금 남는다 — 남는 것이 없을 때까지 늘리고, 그래도 남으면 못 찍은 것이다
    const grown = await stretch(page, height, screen.cap ? 1 : 8, SLICE * cap), more = grown.more; height = grown.height;
    if (!screen.cap && more > height + 1) return { name, path, error: `창을 늘려도 아래가 남는다(${more}px 가운데 ${height}px) — 창 높이를 따라 커지는 칸 아래의 글이면 eye.json 의 그 화면에 scroll 을 적는다` };
    for (let top = 0, part = 1, tail = 0; top < height; top += tail, part++) { tail = height - top < SLICE + 60 ? height - top : SLICE; await page.screenshot({ path: join(OUT, file(part)), clip: { x: 0, y: top, width: PHONE.width, height: tail } }); pictures.push(file(part)); }
  }
  writeFileSync(join(OUT, file("글").replace(/png$/, "txt")), got.words.join("\n"));
  writeFileSync(join(OUT, file("모습").replace(/png$/, "txt")), got.sum);
  const look10 = short(got.sum);
  return { opens: press.length > 0 || path.includes("#"), name, path, at, look: look10, changed: again || before.screens[name] !== look10, pictures, text: file("글").replace(/png$/, "txt"), ...(got.cut.length ? { cut: got.cut } : {}), ...(got.wide > PHONE.width ? { wide: got.wide } : {}) };
}

const list = []; let cookie = "";
const walk = async (page, queue, planId) => { for (let one; (one = queue.shift());) {
  const got = await shoot(page, one, planId).catch((problem) => ({ name: one.name, path: one.path, error: String(problem.message ?? problem).slice(0, 160) }));
  list.push(got); if (got.error) console.log(`못 찍음 ${got.name}: ${got.error}`);
} };
/* 로그인하기 전의 화면(eye.json 의 guest) — 처음 온 손님이 보는 것이라 새 브라우저로 찍는다 */
for (const one of screens.filter((had) => had.guest)) { const context = await browser.createBrowserContext(); await walk(await tab(context), [one], ""); await context.close(); }
const queue = screens.filter((one) => !one.guest);
if (queue.length || !only.length) await Promise.all([0, 1, 2, 3].map(async (lane) => {
  const context = await browser.createBrowserContext(), page = await tab(context);
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.97.${lane}.1` });
  // 이름이 화면(계정 줄)에 보인다 — 찍을 때마다 너비가 달라지지 않게 너비가 같은 글자(b d p q)로만 만든다
  const uid = `syn-eye-${(Date.now() * 4 + lane).toString(4).replace(/\d/g, (digit) => "bdpq"[digit])}`;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=/plan/me`, { waitUntil: "networkidle2", timeout: 60000 });
  const { planId, error } = await page.evaluate(makePlanInPage);
  if (!planId) throw new Error(`견본 사업을 만들지 못함: ${error}`);
  cookie = (await page.cookies(BASE)).map((one) => `${one.name}=${one.value}`).join("; ");
  await walk(page, queue, planId);
}));
await browser.close();

const order = new Map(T.screens.map((one, index) => [one.name, index])); list.sort((a, b) => order.get(a.name) - order.get(b.name));
twins(list);
/* 꺼 둔 기능의 화면이 정말 안 열리는지 — 열리면 screens 로 옮긴다 */
const opened = only.length ? [] : (await Promise.all(Object.keys(T.shut).map(async (path) => [path, /NEXT_HTTP_ERROR_FALLBACK;404|페이지를 찾을 수 없어요/.test(await (await fetch(BASE + path, { headers: { cookie } })).text())]))).filter(([, gone]) => !gone);
for (const [path] of opened) console.log(`꺼 둔 화면이 열림 ${path} — eye.json 의 shut 에서 screens 로 옮긴다`);

/* 바뀐 글(texts.mjs) — 이미 읽고 지난 글(eye-seen 의 read)은 앞뒤 비교가 한 글자도 안 달라졌을 때만 다시 넘기지 않는다 */
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
const main = git("merge-base", "origin/main", "HEAD").trim(), names = (...args) => git(...args, "-z").split("\0").filter(Boolean), inMain = new Set(names("ls-tree", "-r", "--name-only", main));
const here = new Set(tracked());
const blocks = changedTexts({
  touched: [...names("diff", "--name-only", "--no-renames", main).filter((path) => here.has(path) || inMain.has(path)), ...[...here].filter((path) => !inMain.has(path))],
  was: (path) => (inMain.has(path) ? git("show", `${main}:${path}`) : null), is: (path) => (here.has(path) ? read(path) : null),
  whole: lookFiles(), apart: Object.keys(T.apart), aside: JSON.parse(read("lib/look/words.json")).notShown, looks,
}).map((one) => ({ ...one, sum: sumOf(one, looks) })), left = again ? blocks : unread(blocks, before, looks);
const { texts, reads } = sheets(left); for (const [name, text] of Object.entries(texts)) writeFileSync(join(OUT, name), text);
for (const one of list) delete one.opens;
writeFileSync(join(OUT, "list.json"), JSON.stringify({ shot: randomUUID().slice(0, 8), base: BASE, partial: only.length > 0, texts: Object.keys(texts), reads, opened: opened.map(([path]) => path), files: looks, screens: list }, null, 1));
const bad = list.filter((one) => one.error), look2 = list.filter((one) => one.changed);
console.log(`찍은 화면 ${list.length - bad.length}/${screens.length} · 다시 볼 화면 ${look2.length} · 그림 ${look2.reduce((sum, one) => sum + one.pictures.length, 0)}장 · 바뀐 파일 ${blocks.length} · 읽을 글 ${left.length}파일 ${Object.keys(texts).length}장`);
if (bad.length || opened.length) process.exit(1);
