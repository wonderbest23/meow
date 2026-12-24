/*
 * 화면 규칙(폴더 scripts/ui-rules.d/archive-miniapp.mjs) — 미니앱 화면 · 보관함 동작(참고 앱 실측 12-8 · R-FILE-1 · R-FILE-2, 값은 lib/artifacts/measured.ts · 소스 쪽은 scripts/artifacts-archive.test.ts).
 * scripts/ui-rules.mjs 가 휴대폰 폭에서 부른다(합성 미리보기 · 가짜 AI · 운영자 syn-1 · 결과물 스위치 켬 — scripts/preview/env.sh). 따로 돌릴 수도 있다:
 *   node scripts/ui-rules-archive.mjs http://127.0.0.1:<포트> [캡처 폴더]
 * 흐름(손님이 하는 그대로):
 *   1. 보관함 [+] → '미니앱' 줄 → 대화로 가서 손님 말 '미니앱 만들어 줘'가 저절로 보내지고, AI 답이 말풍선 3개('예를 들면' + 번호 3) · 카드 · 보기 칩 없음
 *   2. '매출 장부 미니앱 만들어 줘' → 대화 안 미니앱 카드 → 누르면 /plan/miniapp/<번호>: 아래 탭 줄 없음 · ☰ 44 · 캐릭터 44(이름 알약 없음) · ⋯ 44 · 가둔 틀
 *   3. ⋯ → 시트: 이름 19 굵게 · '미니앱' · 줄 4개(40 · 글 17) 실측 순서 · 삭제 빨강
 *   4. 문서 하나 더 만든 뒤 보관함: 길게 누르기(오른쪽 클릭)로 메뉴 — 미니앱 = 열기 · 대화에서 보기 · 지우기 / 문서 = 열기 · (공유) · 저장 · 복사 · 대화에서 보기 · 지우기
 *   5. 미니앱 '대화에서 보기' → 대화의 그 카드 말풍선(data-talk-found) · 보관함 '지우기' → '이 파일을 지울까요?' 한 번 → 줄이 사라진다
 * 캡처 폴더를 주면 단계마다 그림을 남긴다(12-8-… · R-FILE-…).
 */
import { CORNER } from "../lib/look/editorial.mjs";
import { mv } from "../lib/measured/index.mjs";
import { seenText } from "./ui-rules-seen-text.mjs";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const near = (a, b, d = 1.5) => Math.abs(a - b) <= d;

async function waitFor(page, fn, arg, timeout = 20000) {
  for (let spent = 0; spent < timeout; spent += 300) { const got = await page.evaluate(fn, arg).catch(() => null); if (got) return got; await sleep(300); }
  return null;
}
/**
 * 주제 없는 '미니앱 만들어 줘'의 답 모양 — 말풍선 3개 · 둘째는 '예를 들면' + 번호 줄(참고 앱 실측 12-8). bubbles = 말풍선마다 화면 글(innerText)
 * 화면 글에는 줄바꿈 묶음 글자('예를⍽들면')가 들어 있다 — 보이는 글(seenText)로 견준다(규칙 시험 scripts/rule-screen-text-seen.test.ts)
 */
export function topicAskShapeOk(bubbles) {
  const seen = bubbles.map(seenText);
  return seen.length === 3 && /^예를 들면/.test(seen[1]) && seen[1].split("\n").filter(line => /^\s*\d\.\s/.test(line) || /^\d\./.test(line.trim())).length >= 1;
}
/** 대화 화면에 들어가기 전에 AI 동의 — 동의 기록이 없으면 대화 화면 대신 동의 단계로 간다(scripts/ui-rules.d/ai-consent-step.mjs 가 본다) */
const agree = page => page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => {});

export async function ruleArchive({ page, base, width, violations, check, shots, shot }) {
  const at = `${width}px · 미니앱 · 보관함`;
  const want = (ok, what) => { if (!ok) violations.push(`${at} · ${what}`); };
  const snap = async name => { if (shots && shot) await shot(page, `${shots}/${name}-${width}.png`).catch(() => {}); };
  const say = async text => {
    const box = await page.$("[data-talk-composer] textarea"); if (!box) return false;
    // 휴대폰에서는 Enter 가 줄바꿈이다 — 보내기 원을 누른다
    await box.click(); await box.type(text, { delay: 2 }); await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click()); await sleep(400); return true;
  };
  // 1. 보관함 [+] → '미니앱' 줄
  await page.goto(`${base}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/files")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await agree(page);
  await page.waitForSelector("[data-files-create]", { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => document.querySelector("[data-files-create]")?.click());
  if (!(await page.waitForSelector('[data-files-kind="miniapp"]', { timeout: 8000 }).catch(() => null))) { violations.push(`${at} · 만들기 시트에 '미니앱' 줄이 없어요(결과물 스위치?)`); return; }
  await snap("12-8-a-만들기시트");
  await page.evaluate(() => document.querySelector('[data-files-kind="miniapp"]')?.click());
  await page.waitForFunction(() => location.pathname === "/plan/talk", { timeout: 20000 }).catch(() => {});
  for (let i = 0; i < 6; i++) { await sleep(500); await agree(page); }
  const sent = await waitFor(page, () => {
    const mine = [...document.querySelectorAll('[data-side="me"]')].map(node => node.innerText.trim());
    const turn = [...document.querySelectorAll('[data-talk-message="assistant"]')].at(-1);
    const bubbles = turn ? [...turn.querySelectorAll("[data-talk-bubble]")].map(node => node.innerText.trim()) : [];
    return mine.includes("미니앱 만들어 줘") && bubbles.length >= 3 ? { mine, bubbles, cards: turn.querySelectorAll("[data-artifact-card]").length, chips: document.querySelectorAll("[data-talk-chip], [data-talk-chips] button").length, draft: document.querySelector("[data-talk-composer] textarea")?.value ?? "" } : null;
  }, null, 30000);
  want(sent, "'미니앱' 줄을 눌러도 손님 말 '미니앱 만들어 줘'가 저절로 보내지고 AI 답(말풍선 3개)이 오지 않았어요");
  if (sent) {
    want(sent.mine.filter(text => text === "미니앱 만들어 줘").length === 1, `저절로 보낸 말이 한 번이 아니에요(${sent.mine.join(" / ")})`);
    want(topicAskShapeOk(sent.bubbles), `AI 답이 말풍선 3개('예를 들면' + 번호)가 아니에요 — ${JSON.stringify(sent.bubbles).slice(0, 200)}`);
    want(!sent.cards && !sent.chips, `주제를 묻는 답에 카드 ${sent.cards} · 보기 칩 ${sent.chips}`);
    want(!sent.draft, `입력창에 초안이 남았어요("${sent.draft}")`);
    await snap("12-8-b-바로보낸말-답3개");
    await check(page, "미니앱 줄 → 바로 보내기", width);
  }
  // 2. 미니앱 만들기 → 카드 → 미니앱 화면
  await say("매출 장부 미니앱 만들어 줘");
  const card = await waitFor(page, () => { const node = [...document.querySelectorAll('[data-artifact-card="miniapp"]')].at(-1); return node ? node.getAttribute("href") : null; }, null, 30000);
  want(card && /^\/plan\/miniapp\/[0-9a-f-]{36}$/.test(card), `대화 안 미니앱 카드가 미니앱 화면으로 가지 않아요(${card})`);
  if (!card) return;
  await page.evaluate(() => [...document.querySelectorAll('[data-artifact-card="miniapp"]')].at(-1)?.click());
  await page.waitForSelector("[data-miniapp-screen] [data-miniapp-frame]", { timeout: 20000 }).catch(() => {});
  const screen = await page.evaluate(() => {
    // DOMRect 는 그대로 넘어오지 않는다(빈 객체) — 숫자만
    const box = sel => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? { left: r.left, right: r.right, top: r.top, width: r.width, height: r.height, bottom: r.bottom } : null; };
    const frame = document.querySelector("[data-miniapp-frame]");
    const hit = sel => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(sel) : false; };
    return { path: location.pathname, covered: !hit("[data-miniapp-more]") || !hit("[data-talk-menu-button]"), tabs: !!document.querySelector("[data-talk-tabs]"), pill: !!document.querySelector("[data-talk-head] p"), menu: box("[data-talk-menu-button]"), logo: box("[data-talk-logo]"), more: box("[data-miniapp-more]"), sandbox: frame?.getAttribute("sandbox"), srcdoc: frame?.hasAttribute("srcdoc"), frameTop: frame?.getBoundingClientRect().top ?? 0, moreBottom: box("[data-miniapp-more]")?.bottom ?? 0 };
  });
  want(screen.path === card, `카드를 눌러도 미니앱 화면이 아니에요(${screen.path})`);
  want(!screen.tabs, "미니앱 화면에 아래 탭 줄이 있어요(실측: 없음)");
  want(!screen.covered && screen.menu && screen.menu.top <= 14, `미니앱 머리줄 위에 다른 것이 덮였어요(기존 사이트 머리줄 · 상담 단추? ☰ 위 ${screen.menu ? Math.round(screen.menu.top) : "?"})`);
  want(!screen.pill, "미니앱 화면에 이름 알약이 있어요(실측: 캐릭터만)");
  for (const [name, rect] of [["☰", screen.menu], ["캐릭터", screen.logo], ["⋯", screen.more]]) want(rect && near(rect.width, 44) && near(rect.height, 44), `${name} ${rect ? `${Math.round(rect.width)}×${Math.round(rect.height)}` : "없음"} ≠ 44×44`);
  want(screen.more && screen.menu && screen.more.left > screen.logo.right && screen.menu.right < screen.logo.left, "머리줄 순서가 ☰ · 캐릭터 · ⋯ 이 아니에요");
  want(screen.sandbox === "allow-scripts allow-forms" && screen.srcdoc, `미니앱 틀 sandbox="${screen.sandbox}" · srcdoc ${screen.srcdoc}`);
  want(screen.frameTop >= screen.moreBottom - 1, "미니앱 본문이 머리줄 밑에 깔려요");
  await sleep(800);
  await snap("12-8-d-미니앱화면");
  await check(page, "미니앱 화면", width);
  // 3. ⋯ 시트
  await page.evaluate(() => document.querySelector("[data-miniapp-more]")?.click());
  await page.waitForSelector("[data-miniapp-menu-sheet]", { timeout: 8000 }).catch(() => {});
  // 시트가 다 올라온 뒤에 잰다 — 올라오는 움직임(앱 코드 0.48초, components/talk-sheet.module.css) 도중에는 줄이 막에 덮여 보인다
  await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => null)))).catch(() => {});
  const sheet = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("[data-miniapp-menu-row]")].map(row => ({ key: row.getAttribute("data-miniapp-menu-row"), h: row.getBoundingClientRect().height, top: (() => { const r = row.getBoundingClientRect(); return document.elementFromPoint(r.left + 40, r.top + r.height / 2)?.closest("[data-miniapp-menu-row]") === row; })(), size: getComputedStyle(row).fontSize, color: getComputedStyle(row).color, text: row.innerText.trim() }));
    const name = document.querySelector("[data-miniapp-menu-head] b"), kind = document.querySelector("[data-miniapp-menu-head] b + span");
    return { rows, name: name ? { size: getComputedStyle(name).fontSize, weight: getComputedStyle(name).fontWeight, text: name.innerText } : null, kind: kind?.innerText };
  });
  want(sheet.rows.map(row => row.key).join(",") === "rename,edit,untab,delete", `⋯ 시트 줄 ${sheet.rows.map(row => row.key).join(",")} ≠ 이름 바꾸기 · 고치기 · 탭에서 빼기 · 삭제`);
  for (const row of sheet.rows) want(near(row.h, 40) && row.size === "17px", `⋯ 시트 '${row.text}' ${Math.round(row.h)} · ${row.size} ≠ 40 · 17px`);
  for (const row of sheet.rows) want(row.top, `⋯ 시트 '${row.text}' 줄이 다른 것에 덮였어요`);
  want(sheet.rows.at(-1)?.color === "rgb(249, 110, 110)", `삭제 줄 색 ${sheet.rows.at(-1)?.color} ≠ 빨강`);
  want(sheet.name && sheet.name.size === "19px" && Number(sheet.name.weight) >= 700 && sheet.kind === "미니앱", `⋯ 시트 머리 ${JSON.stringify(sheet.name)} · ${sheet.kind}`);
  await snap("12-8-e-점점점시트");
  await check(page, "미니앱 ⋯ 시트", width);
  await page.keyboard.press("Escape"); await sleep(300);
  // 4. 문서 하나 더 → 보관함 메뉴
  await page.goto(`${base}/plan/talk`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
  await say("행사 안내 PDF 문서 만들어 줘");
  await sleep(4000);
  // 4-1. 문서 카드(실측 415 · 416: 할 일 카드 + 파일 카드 → 누르면 보기 시트 — 자세한 검사는 scripts/ui-rules.d/doc-card.mjs) → 그림 카드(대입: 12-11 185×150) → 그림 보기(12-11-b)
  const docCard = await waitFor(page, () => { const card = [...document.querySelectorAll('[data-artifact-card="document"]')].pop(); if (!card) return null; const r = card.getBoundingClientRect(); return { role: card.getAttribute("role"), task: !!card.closest("[data-artifact-doc]")?.querySelector("[data-artifact-task]"), height: r.height, right: r.right }; }, null, 15000);
  const docHeight = mv("doc-card/file.inset") + mv("doc-card/file.preview") + mv("doc-card/file.band");
  want(docCard && docCard.role === "button" && docCard.task && near(docCard.height, docHeight) && docCard.right <= width, `문서 카드 ${docCard ? JSON.stringify(docCard) : "없음"} ≠ 할 일 카드 + 파일 카드(누르면 보기 시트) · 높이 ${docHeight}`);
  await say("가게 포스터 그림 만들어 줘");
  await page.waitForSelector('[data-artifact-card="image"]', { timeout: 20000 }).catch(() => {});
  const image = await page.evaluate(() => { const card = [...document.querySelectorAll('[data-artifact-card="image"]')].pop(); if (!card) return null; const r = card.getBoundingClientRect(); return { width: r.width, height: r.height }; });
  want(image && near(image.width, 185) && near(image.height, 150), `그림 카드 ${image ? `${Math.round(image.width)}×${Math.round(image.height)}` : "없음"} ≠ 185×150(12-11 대입)`);
  await snap("12-11-a-그림카드");
  await page.evaluate(() => [...document.querySelectorAll('[data-artifact-card="image"]')].pop()?.click()).catch(() => {});
  await sleep(600);
  const viewer = await page.evaluate(() => { const v = document.querySelector("[data-image-viewer]"); if (!v) return null; return { top: Math.round(v.getBoundingClientRect().top), bg: getComputedStyle(v).backgroundColor, name: document.querySelector("[data-image-viewer-name]")?.textContent, when: document.querySelector("[data-image-viewer-when]")?.textContent, save: !!document.querySelector("[data-image-viewer-save] svg")?.getBoundingClientRect().width && !!document.querySelector("[data-image-viewer-back] svg")?.getBoundingClientRect().width, wide: document.documentElement.scrollWidth <= innerWidth }; });
  want(viewer && viewer.top === 0 && viewer.bg === "rgb(0, 0, 0)" && viewer.name && viewer.when && viewer.save && viewer.wide, `그림 보기 ${JSON.stringify(viewer)} ≠ 검정 · AI 이름 · 날짜 · 저장(12-11-b)`);
  await snap("12-11-b-그림보기");
  await page.evaluate(() => document.querySelector("[data-image-viewer-back]")?.click()).catch(() => {});
  await sleep(300);
  // 4-2. ☰ 서랍 미니앱 줄(12-1-a)
  await page.evaluate(() => document.querySelector("[data-talk-menu-button]")?.click()).catch(() => {});
  await page.waitForSelector("[data-drawer-miniapps]", { timeout: 8000 }).catch(() => {});
  await sleep(700);
  const drawer = await page.evaluate(() => ({ apps: document.querySelectorAll("[data-drawer-miniapp]").length, add: !!document.querySelector("[data-drawer-miniapp-new]"), href: document.querySelector("[data-drawer-miniapp]")?.getAttribute("href") }));
  want(drawer.apps >= 1 && drawer.add && /^\/plan\/miniapp\//.test(drawer.href ?? ""), `서랍 미니앱 줄 ${JSON.stringify(drawer)} ≠ 미니앱 줄 + 새 미니앱 만들기(12-1-a)`);
  await snap("12-1-a-서랍미니앱");
  await page.keyboard.press("Escape"); await sleep(300);
  await page.goto(`${base}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector('[data-files-item="miniapp"]', { timeout: 20000 }).catch(() => {});
  const menuOf = async kind => {
    await page.evaluate(() => document.querySelector("[data-files-menu-dim]")?.click()).catch(() => {});
    const row = await page.$(`[data-files-item="${kind}"]`); if (!row) return null;
    await row.click({ button: "right" }); await sleep(400);
    return page.evaluate(() => { const menu = document.querySelector("[data-files-menu]"); if (!menu) return null; const box = menu.getBoundingClientRect(); return { items: [...menu.querySelectorAll("[data-files-menu-item]")].map(item => item.getAttribute("data-files-menu-item")), width: box.width, radius: getComputedStyle(menu).borderTopLeftRadius, inView: box.left >= 0 && box.right <= innerWidth }; });
  };
  const mini = await menuOf("miniapp");
  want(mini && mini.items.join(",") === "open,chat,delete", `보관함 미니앱 메뉴 ${mini?.items.join(",")} ≠ 열기 · 대화에서 보기 · 지우기`);
  want(mini && near(mini.width, 170) && mini.radius === CORNER && mini.inView, `보관함 메뉴 상자 ${mini ? `${mini.width} · ${mini.radius} · 화면 안 ${mini.inView}` : "없음"} ≠ 170 · r20(말풍선 메뉴 실측)`);
  await snap("R-FILE-1-보관함메뉴-미니앱");
  await check(page, "보관함 메뉴(미니앱)", width);
  const doc = await menuOf("document");
  want(doc && ["open", "save", "copy", "chat", "delete"].every(item => doc.items.includes(item)) && doc.items.filter(item => item !== "share").join(",") === "open,save,copy,chat,delete", `보관함 문서 메뉴 ${doc?.items.join(",")} ≠ 열기 · (공유) · 저장 · 복사 · 대화에서 보기 · 지우기`);
  await snap("R-FILE-1-보관함메뉴-문서");
  // 5. 대화에서 보기 · 지우기
  await menuOf("miniapp");
  await page.evaluate(() => document.querySelector('[data-files-menu-item="chat"]')?.click());
  const found = await waitFor(page, () => { const node = document.querySelector("[data-talk-found]"); return node ? { card: !!node.querySelector('[data-artifact-card="miniapp"]'), inView: (() => { const r = node.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })() } : null; }, null, 15000);
  want(found && found.card && found.inView, `'대화에서 보기'가 그 미니앱 카드 말풍선으로 가지 않아요(${JSON.stringify(found)})`);
  await snap("R-FILE-1-대화에서보기");
  await page.goto(`${base}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector('[data-files-item="miniapp"]', { timeout: 20000 }).catch(() => {});
  const before = await page.$$eval('[data-files-item="miniapp"]', nodes => nodes.length).catch(() => 0);
  await menuOf("miniapp");
  await page.evaluate(() => document.querySelector('[data-files-menu-item="delete"]')?.click()); await sleep(300);
  const ask = await page.evaluate(() => document.querySelector("[data-files-delete-ask] strong")?.innerText ?? null);
  want(ask === "이 파일을 지울까요?", `지우기를 누르면 한 번 묻지 않아요(${ask})`);
  await snap("R-FILE-2-지우기묻기");
  await check(page, "지우기 묻기", width);
  await page.evaluate(() => document.querySelector("[data-files-delete-yes]")?.click());
  const after = await waitFor(page, n => { const now = document.querySelectorAll('[data-files-item="miniapp"]').length; return now < n && !document.querySelector("[data-files-delete-ask]") ? String(now) : null; }, before, 8000);
  want(after !== null, `[지우기] 뒤에도 미니앱 줄이 그대로예요(${before}개)`);
}

// 따로 돌리기 — 휴대폰 375 · 412 두 폭
if (import.meta.url === `file://${process.argv[1]}`) {
  const { default: puppeteer } = await import("puppeteer-core");
  const base = (process.argv[2] || "http://127.0.0.1:60207").replace(/\/$/, ""), shots = process.argv[3] || "";
  const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--lang=ko-KR", "--disable-dev-shm-usage"] });
  const violations = [];
  const check = async (page, name, width) => { const over = await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth).catch(() => 0); if (over > 0) violations.push(`${width}px · ${name} · 가로 넘침 ${over}px`); };
  try {
    for (const width of [375, 412]) {
      const context = await browser.createBrowserContext(), page = await context.newPage();
      await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
      await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await ruleArchive({ page, base, width, violations, check, shots, shot: (p, path) => p.screenshot({ path }) });
      await context.close();
    }
  } finally { await browser.close(); }
  console.log(violations.length ? `미니앱 · 보관함 위반 ${violations.length}개\n${violations.join("\n")}` : "미니앱 화면 · 보관함 동작 통과");
  process.exitCode = violations.length ? 1 : 0;
}
