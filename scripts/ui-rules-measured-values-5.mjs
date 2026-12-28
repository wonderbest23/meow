/*
 * 화면 규칙 — 실측 값 맞추기 5: 사업 구경(14 문서 3장 X-14 · X-15 · X-16, 표 lib/talk/measured-values-5.json). 소스 쪽은 scripts/measured-values-5.test.ts.
 * 참고 앱에 이 화면은 없다 — 같은 앱의 같은 종류 부품 실측 값이 화면에 그대로 나오는지 잰다. 자기 브라우저 맥락을 따로 열고 닫는다(이 기기 저장 반응이 섞이지 않게). 375 · 412px.
 *   모양은 새 모양(2026-12-25 사장님 "AI특유 슬롭 디자인쓰지말고 … 그걸로 다바꿔" — lib/look/editorial.json)이 이긴다. 크기 · 줄 · 글 크기는 잰 값 그대로
 *   X-14  업종 · 단계 · 비용 · 순서는 글자 고르기(누르는 자리 44 · 알약 · 바탕 · 테 없음) · 사업 줄 틀 없음 · 줄 사이 1px #E5E5E5 · 이름 17 굵게 · 설명 14
 *   X-15  상세 = 하위 화면: ← 원 44(둘러보기로) · 아래 탭 줄 없음 · [이 사업처럼 시작하기] 검정 네모 48 · [관심 저장]은 글자 단추(누르는 자리 44)
 *   X-16  [예시로 참여하기] 보상 층 안 가는 테 네모(누르는 자리 44 · 채운 단추는 아래 고정 하나) · 모은 돈 막대 3 · 못 누르는 [제안 남기기] = 회색 네모
 *   대화  첫 화면 AI 말풍선 둘(연달아) — 이웃 쪽 왼쪽 모서리 6 · 바깥 20(bubbleGroup — 카드 담당에게서 넘어온 값)
 *   가로 넘침 없음
 * 혼자 돌리기: node scripts/ui-rules-measured-values-5.mjs http://127.0.0.1:60207
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openTune } from "./explore-pick.mjs";

const V = JSON.parse(readFileSync(new URL("../lib/talk/measured-values-5.json", import.meta.url), "utf8"));
const ED = JSON.parse(readFileSync(new URL("../lib/look/editorial.json", import.meta.url), "utf8")), T = ED.tokens;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const near = (a, b, d = 0.6) => typeof a === "number" && Math.abs(a - b) <= d;
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`; };
const flat = (value) => (value || "").replace(/\s+/g, "");
const CAMPAIGN = "turns-on-again"; // 예시 모집 중인 사업(ui-rules '사업 구경(예시 모집)'와 같은 사업)

/** 한 요소의 잴 값 — 브라우저 안에서 */
function measure(selector) {
  const el = document.querySelector(selector);
  if (!el) return null;
  const cs = getComputedStyle(el), r = el.getBoundingClientRect();
  return { h: r.height, w: r.width, bg: cs.backgroundColor, color: cs.color, size: cs.fontSize, weight: cs.fontWeight, radius: parseFloat(cs.borderTopLeftRadius), border: cs.borderTopWidth, shadow: cs.boxShadow, href: el.getAttribute("href") };
}

async function list(page, base, at, where, violations) {
  // 사업 구경은 찾아보기 맨 위 보기 전환의 둘째 칸 — 주소 #showcase 로 바로 연다(우리 모양 explore.viewSwitch)
  await page.goto(`${base}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/explore#showcase")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-showcase-card]", { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => document.querySelector("[data-showcase-section]")?.scrollIntoView()); await sleep(200);
  if (!(await openTune(page))) violations.push(`${where} · X-14 [필터]가 안 열려요`); // 고르기 넷은 창 안에 있다(2026-12-25)
  const got = await page.evaluate((measureSrc) => {
    const m = new Function(`return (${measureSrc})`)();
    const picks = [...document.querySelectorAll("[data-showcase-filter]")].map((el) => { const cs = getComputedStyle(el), select = el.querySelector("select"), r = select?.getBoundingClientRect(); return { id: el.getAttribute("data-showcase-filter"), bg: cs.backgroundColor, border: cs.borderTopWidth, radius: parseFloat(cs.borderTopLeftRadius), h: r?.height ?? 0, w: r?.width ?? 0, size: select ? getComputedStyle(select).fontSize : null, name: select?.getAttribute("aria-label") ?? "" }; });
    const items = [...document.querySelectorAll("[data-showcase-list] > li")];
    const second = items[1] ? getComputedStyle(items[1]) : null;
    const card = items[1]?.querySelector("[data-showcase-card]"); // 첫 사업은 큰 사진 하나(대표) — 줄은 둘째부터
    const name = card?.querySelector("strong"), line = card?.querySelector("[data-showcase-line]");
    return {
      picks,
      card: card ? { border: getComputedStyle(card).borderTopWidth, radius: parseFloat(getComputedStyle(card).borderTopLeftRadius) } : null,
      rule: second ? { width: second.borderBottomWidth, color: second.borderBottomColor } : null,
      name: name ? { size: getComputedStyle(name).fontSize, weight: getComputedStyle(name).fontWeight } : null,
      line: line ? { size: getComputedStyle(line).fontSize, color: getComputedStyle(line).color } : null,
      scroll: document.documentElement.scrollWidth,
    };
  }, measure.toString());
  await page.evaluate(() => document.querySelector("[data-explore-tune-done]")?.click()); await sleep(200);
  const R = V.row, TAP = parseFloat(ED.tab.tap);
  if (got.picks.map((item) => item.id).join() !== "category,stage,cost,sort") violations.push(`${where} · X-14 고르기 네 개가 아니에요(${got.picks.map((item) => item.id).join()})`);
  for (const item of got.picks) if (item.bg !== "rgba(0, 0, 0, 0)" || item.border !== "0px" || item.radius > 0 || item.h < TAP || !item.name || item.size !== ED.input.size) violations.push(`${where} · X-14 고르기 ${JSON.stringify(item)} ≠ 글자 고르기 · 누르는 자리 ${TAP} · 글 ${ED.input.size}`);
  if (!got.card || got.card.border !== "0px" || got.card.radius > 0) violations.push(`${where} · X-14 사업 줄에 테두리 판이 남아 있어요 ${JSON.stringify(got.card)}`);
  if (!got.rule || got.rule.width !== "1px" || flat(got.rule.color) !== rgb(R.line)) violations.push(`${where} · X-14 사업 줄 사이 구분선 ${JSON.stringify(got.rule)} ≠ 1px ${R.line}`);
  if (!got.name || got.name.size !== ED.head.row || got.name.weight !== String(R.titleWeight)) violations.push(`${where} · X-14 사업 이름 ${JSON.stringify(got.name)} ≠ ${ED.head.row} · ${R.titleWeight}`);
  if (!got.line || got.line.size !== `${R.sub}px` || flat(got.line.color) !== rgb(T["--ui-ink"])) violations.push(`${where} · X-14 사업 설명 ${JSON.stringify(got.line)} ≠ ${R.sub} · ${T["--ui-ink"]}`);
  if (got.scroll > at) violations.push(`${where} · 사업 구경 목록 가로 넘침(문서 폭 ${got.scroll}px)`);
}

async function detail(page, base, at, where, violations) {
  await page.goto(`${base}/plan/explore/showcase/${CAMPAIGN}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector(`[data-showcase-detail="${CAMPAIGN}"]`, { timeout: 30000 }).catch(() => {});
  const head = await page.evaluate((measureSrc) => {
    const m = new Function(`return (${measureSrc})`)();
    return { back: m("[data-my-back]"), tabs: !!document.querySelector("[data-talk-tabs]"), start: m("[data-showcase-dock] [data-showcase-action]"), save: m("[data-showcase-action=save]"), scroll: document.documentElement.scrollWidth };
  }, measure.toString());
  const P = V.primary, corner = parseFloat(T["--ui-r"]);
  if (!head.back || !near(head.back.w, V.subScreen.back) || !near(head.back.h, V.subScreen.back) || head.back.href !== "/plan/explore#showcase") violations.push(`${where} · X-15 상세 머리 ← 원 ${JSON.stringify(head.back)} ≠ 44 · 둘러보기로`);
  if (head.tabs) violations.push(`${where} · X-15 상세(하위 화면)에 아래 탭 줄이 남아 있어요`);
  if (!head.start || !near(head.start.h, P.height) || flat(head.start.bg) !== rgb(T["--ui-fill"]) || flat(head.start.color) !== rgb(T["--ui-on-fill"]) || head.start.size !== `${P.text}px` || !near(head.start.radius, corner)) violations.push(`${where} · X-15 아래 고정 주 단추 ${JSON.stringify(head.start)} ≠ 검정 네모 ${P.height} · 모서리 ${corner} · 흰 글 ${P.text}`);
  if (!head.save || head.save.h < parseFloat(ED.tab.tap) || flat(head.save.bg) !== "rgba(0,0,0,0)" || head.save.border !== "0px") violations.push(`${where} · X-15 [관심 저장] ${JSON.stringify(head.save)} ≠ 글자 단추 · 누르는 자리 ${ED.tab.tap}`);
  if (head.scroll > at) violations.push(`${where} · 사업 구경 상세 가로 넘침(문서 폭 ${head.scroll}px)`);

  // X-16 예시 모집(숫자 · 보상 층 — 보상형 하나, 2026-12-09). 모의 투자 금액 칩(칩 32)은 투자형과 함께 지웠다 — 보상은 보상 카드로 고른다
  if (await page.$("[data-showcase-action=pledge-cancel]")) { await page.evaluate(() => document.querySelector("[data-showcase-action=pledge-cancel]")?.click()); await sleep(300); }
  const join = await page.evaluate((measureSrc) => {
    const m = new Function(`return (${measureSrc})`)();
    const bar = document.querySelector("[data-showcase-layer=numbers] [data-showcase-bar]"), fill = bar?.firstElementChild;
    return { go: m("[data-showcase-action=pledge]"), bar: bar ? { h: bar.getBoundingClientRect().height, bg: getComputedStyle(bar).backgroundColor, fill: fill ? getComputedStyle(fill).backgroundColor : null } : null, scroll: document.documentElement.scrollWidth };
  }, measure.toString());
  const M = V.meter;
  if (!join.go || join.go.h < parseFloat(ED.tab.tap) || flat(join.go.bg) !== "rgba(0,0,0,0)" || flat(join.go.color) !== rgb(T["--ui-ink"]) || join.go.border !== "1px" || !near(join.go.radius, corner)) violations.push(`${where} · X-16 [예시로 참여하기] ${JSON.stringify(join.go)} ≠ 가는 테 네모 · 누르는 자리 ${ED.tab.tap} · 모서리 ${corner}`);
  if (!join.bar || !near(join.bar.h, parseFloat(ED.photo.bar)) || flat(join.bar.bg) !== rgb(M.track) || flat(join.bar.fill) !== rgb(M.fill)) violations.push(`${where} · X-16 모은 돈 막대 ${JSON.stringify(join.bar)} ≠ ${ED.photo.bar} · ${M.track} / ${M.fill}`);
  if (join.scroll > at) violations.push(`${where} · 예시 모집 가로 넘침(문서 폭 ${join.scroll}px)`);

  // 못 누르는 주 단추 = '준비 중' 알약 값(협업 종류를 고르기 전)
  await page.evaluate(() => document.querySelector("[data-showcase-toggle=collab]")?.click()); await sleep(300);
  if (await page.$("[data-showcase-action=collab-cancel]")) { await page.evaluate(() => document.querySelector("[data-showcase-action=collab-cancel]")?.click()); await sleep(300); }
  const off = await page.evaluate((measureSrc) => new Function(`return (${measureSrc})`)()("[data-showcase-action=collab]:disabled"), measure.toString());
  if (!off || !near(off.h, P.height) || flat(off.bg) !== rgb(P.off) || flat(off.color) !== rgb(T["--ui-sub"])) violations.push(`${where} · X-16 못 누르는 [제안 남기기] ${JSON.stringify(off)} ≠ ${P.height} · ${P.off} / ${P.offText}`);
}

/** 대화 첫 화면 — 인사 · 할 수 있는 일(AI 말풍선 둘, 2 간격) → 선택지 카드: 이웃 쪽 왼쪽 모서리 6 · 바깥 20 */
async function bubbles(page, base, at, where, violations) {
  // 대화 화면에 들어가기 전에 AI 동의 — 동의 기록이 없으면 대화 화면 대신 동의 단계로 간다(scripts/ui-rules.d/ai-consent-step.mjs 가 본다)
  await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => {});
  await page.goto(`${base}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-intro] [data-talk-bubble]", { timeout: 30000 }).catch(() => {});
  const got = await page.evaluate(() => [...document.querySelectorAll("[data-talk-intro] [data-talk-bubble]")].map((el) => { const cs = getComputedStyle(el); return [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(parseFloat); }));
  const G = V.bubbleGroup, o = G.outer, j = G.joined;
  const want = [[o, o, o, j], [j, o, o, j]]; // 첫 말풍선: 아래 이웃(둘째) · 둘째: 위(첫째) · 아래(선택지 카드) 이웃 — 왼쪽만
  if (got.length !== 2 || got.some((corners, n) => corners.some((value, k) => Math.abs(value - want[n][k]) > 0.5))) violations.push(`${where} · 대화 첫 화면 AI 말풍선 모서리(왼위 · 오위 · 오아래 · 왼아래) ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
}

/** violations 에 문장을 더한다(휴대폰 폭에서만). page 는 브라우저를 찾는 데만 쓴다 */
export async function measuredValues5(page, base, width, mobile, violations) {
  if (!mobile) return; // PC(1440)는 같은 화면을 430 틀 안에 그린다 — 휴대폰 두 폭에서만 잰다
  const browser = page.browser();
  for (const at of [375, 412]) {
    const where = `${at}px · 실측 값 5(14 X-14 · X-15 · X-16 사업 구경)`;
    const context = await browser.createBrowserContext();
    try {
      const fresh = await context.newPage();
      await fresh.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
      await fresh.setExtraHTTPHeaders({ "x-forwarded-for": `10.98.${at % 250}.5` });
      await list(fresh, base, at, where, violations);
      await detail(fresh, base, at, where, violations);
      await bubbles(fresh, base, at, where, violations);
    } finally { await context.close().catch(() => {}); }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: puppeteer } = await import("puppeteer-core");
  const base = (process.argv[2] || "http://127.0.0.1:60207").replace(/\/$/, "");
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox", "--lang=ko-KR"] });
  const page = await browser.newPage();
  const violations = [];
  await measuredValues5(page, base, 375, true, violations);
  await browser.close();
  console.log(violations.length ? violations.join("\n") : "실측 값 5 규칙 통과");
  process.exit(violations.length ? 1 : 0);
}
