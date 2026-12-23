/*
 * 전화한 일 → ☰ 서랍 한 칸 → 통화 방을 실제로 눌러 본다(2026-12-06 참고 앱 실측 · 값 lib/measured/registry.json call-room/* · 단위 규칙 scripts/talk-call-rooms.test.ts).
 *   장면: 합성 미리보기(가짜 AI · 가짜 전화) 운영자 계정. 이 기기 대화 기록에 '걸고 끝난' 전화 카드(받아쓰기 셋)를 직접 적는다 — 전화 업체 · AI 0.
 *   꺼짐   전화 기능이 꺼진 채(미리보기 전화 쿠키 없음)로는 같은 기록이 있어도 서랍에 통화 묶음이 없고, 방 주소는 없는 화면(404)
 *   켜짐   서랍 아래 가는 줄 · 묶음 이름 · 줄(📞 + 제목 / 회색 한 줄) → 누르면 통화 방: 머리줄 가운데 제목 두 줄 · 받은 때 · 상대 왼쪽 회색 / 우리 AI 오른쪽 · '통화 끝 · 때' · 입력줄 · 아래 탭 없음
 */
import { mv } from "../../lib/measured/index.mjs";
import { tl } from "../../lib/look/toss.mjs";

const KEY = "oneulstart.talk.new";
const hex = (rgb) => `#${(rgb.match(/\d+/g) ?? []).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

export default async function callRooms({ page, BASE, width, check, violations, sleep }) {
  const bad = (text) => violations.push(`${width}px · 통화 방 · ${text}`);
  const id = `call${width}${Date.now().toString(36)}`;
  const host = new URL(BASE).hostname;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/explore")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-menu-button]", { timeout: 30000 }).catch(() => {});
  // 이 기기 기록에 걸고 끝난 전화 카드 하나(통화표는 모양만 — 서버에 보내지 않는다).
  // 기기 사본은 제품이 적는 모양 그대로 — 주인(지금 계정 · /api/plan/state 의 accountKey)과 함께(lib/talk/device-owner.ts). 주인 없는 사본은 화면이 읽지 않는다
  const seeded = await page.evaluate(async (KEY, id) => {
    const owner = await fetch("/api/plan/state", { cache: "no-store" }).then((response) => response.json()).then((body) => body.accountKey ?? null).catch(() => null);
    if (!owner) return false;
    const at = Date.now() - 600_000, ticket = `${"a".repeat(24)}.${"b".repeat(43)}`;
    const box = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const old = box && box.owner === owner && Array.isArray(box.messages) ? box.messages : [];
    const card = { kind: "call", id, title: "명함 견적 문의", line: "한빛인쇄에 전화해서 물어볼게요.", counterpart: "한빛인쇄", number: "02-1234-5678", questions: ["명함 100장 값"], disclosure: "오늘창업 AI 가 대신 거는 전화예요.", ticket, chosen: "approve", live: ticket,
      ended: { outcome: "answered", at: at + 90_000, from: at + 5_000, lines: [{ side: "them", text: "네, 한빛인쇄입니다." }, { side: "me", text: "안녕하세요, 오늘창업 AI 가 가게 대신 전화드렸어요. 명함 100장 값이 궁금해요." }, { side: "them", text: "100장이면 만 이천 원이에요." }] } };
    localStorage.setItem(KEY, JSON.stringify({ v: 1, owner, messages: [...old, { id: `${id}-m`, role: "assistant", text: "", at, cards: [card] }] }));
    return true;
  }, KEY, id).catch(() => false);
  if (!seeded) { bad("검사 못 함: 기기 기록에 전화 카드를 적지 못했어요"); return; }
  const openDrawer = async () => {
    await page.evaluate(() => document.querySelector("[data-talk-menu-button]")?.click());
    await page.waitForSelector("[data-talk-drawer]", { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))).catch(() => {});
  };

  // 꺼짐 — 같은 기록이 있어도 서랍 그대로 · 방은 404
  await page.top.deleteCookie({ name: "syn_calls", domain: host }).catch(() => {});
  await page.goto(`${BASE}/plan/explore`, { waitUntil: "networkidle2" }).catch(() => {});
  await openDrawer();
  await sleep(1500);
  if (await page.evaluate(() => !!document.querySelector("[data-drawer-calls]"))) bad("전화 기능이 꺼져 있는데 서랍에 통화 묶음이 있어요(꺼짐 = 변화 없음)");
  // 대화 화면 밑은 흐름 응답(app/plan/talk/loading.tsx)이라 상태 번호가 200 으로 먼저 나간다 — 상태 번호 대신 화면 내용으로(scripts/ui-rules-connected-apps.mjs 와 같은 법)
  const offStatus = await page.top.goto(`${BASE}/plan/talk/call?id=${id}`, { waitUntil: "networkidle2" }).then((r) => r?.status()).catch(() => 0);
  await page.waitForSelector("#not-found-title", { timeout: 15000 }).catch(() => {});
  const off = await page.evaluate(() => ({ missing: !!document.querySelector("#not-found-title"), room: !!document.querySelector("[data-call-room]") })).catch(() => ({ missing: false, room: true }));
  if (!(offStatus === 404 || off.missing) || off.room) bad(`전화 기능이 꺼져 있는데 통화 방 주소가 없는 화면이 아니에요(${offStatus} · 없는 화면 ${off.missing} · 방 ${off.room})`);

  // 켜짐
  await page.top.setCookie({ name: "syn_calls", value: "1", domain: host, path: "/" });
  await page.goto(`${BASE}/plan/explore`, { waitUntil: "networkidle2" }).catch(() => {});
  await page.waitForSelector("[data-talk-menu-button]", { timeout: 30000 }).catch(() => {});
  await openDrawer();
  if (!(await page.waitForSelector(`[data-drawer-call='${id}']`, { timeout: 8000 }).catch(() => null))) { bad("전화 기능이 켜진 계정인데 서랍에 건 전화 줄이 없어요"); await cleanup(page, host); return; }
  const row = await page.evaluate((id) => {
    const r = document.querySelector(`[data-drawer-call='${id}']`), t = r.querySelector("[class*=drawerCallTitle]"), s = r.querySelector("[class*=drawerCallSub]"), rule = document.querySelector("[data-drawer-calls] hr");
    const cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    return { title: t?.textContent ?? "", sub: s?.textContent ?? "", titleSize: parseFloat(cs(t).fontSize), subColor: cs(s).color, subTop: box(s).top - box(t).top, icon: !!t.querySelector("svg"), rule: rule ? cs(rule).backgroundColor : "", inView: box(r).right <= innerWidth };
  }, id);
  if (row.title !== "명함 견적 문의" || !/건 전화$/.test(row.sub) || /\d{3,}/.test(row.sub)) bad(`서랍 줄 글 '${row.title}' / '${row.sub}' ≠ 제목 / 우리 말 회색 줄(번호 없이)`);
  if (row.titleSize !== mv("call-room/drawer.titleFont") || hex(row.subColor) !== mv("call-room/drawer.subColor") || !row.icon) bad(`서랍 줄 모양 ${JSON.stringify(row)}`);
  if (Math.abs(row.subTop - mv("call-room/drawer.titleToSub")) > 1.5) bad(`제목 → 회색 줄 ${row.subTop} ≠ ${mv("call-room/drawer.titleToSub")}`);
  if (hex(row.rule) !== mv("call-room/drawer.ruleColor")) bad(`묶음 위 가는 줄 ${row.rule} ≠ ${mv("call-room/drawer.ruleColor")}`);
  await check(page, "서랍 통화 줄", width);

  await page.evaluate((id) => document.querySelector(`[data-drawer-call='${id}']`)?.click(), id);
  if (!(await page.waitForSelector(`[data-call-room='${id}']`, { timeout: 20000 }).catch(() => null))) { bad("서랍 줄을 눌러도 그 통화 방이 열리지 않아요"); await cleanup(page, host); return; }
  await sleep(400);
  const room = await page.evaluate(() => {
    const lines = [...document.querySelectorAll("[data-call-line]")].map((node) => { const b = node.querySelector("p").getBoundingClientRect(); return { side: node.getAttribute("data-call-line"), left: b.left, right: innerWidth - b.right, bg: getComputedStyle(node.querySelector("p")).backgroundColor }; });
    const head = document.querySelector("[data-talk-room-head]"), start = document.querySelector("[data-call-room-start]"), end = document.querySelector("[data-call-room-end]");
    return { lines, head: head ? [...head.children].map((n) => n.textContent) : [], start: start?.textContent ?? "", startColor: start ? getComputedStyle(start).color : "", end: end?.textContent ?? "", endBottom: end ? innerHeight - end.getBoundingClientRect().bottom : -1,
      tabs: !!document.querySelector("[data-talk-tabs]"), input: !!document.querySelector("textarea, input:not([type=hidden])"), menu: !!document.querySelector("[data-talk-menu-button]") };
  });
  const sides = room.lines.map((line) => `${line.side}:${line.left < line.right ? "left" : "right"}`);
  if (sides.join(",") !== "them:left,me:right,them:left") bad(`말풍선 쪽 ${sides.join(",")} ≠ 상대 왼쪽 · 우리 AI 오른쪽(${mv("call-room/room.sides").join(" · ")})`);
  // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 상대 말풍선은 lib/look/ours.json toss --tl-bubble(실측 값은 registry 에 그대로)
  if (room.lines[0] && hex(room.lines[0].bg) !== tl("--tl-bubble").toUpperCase()) bad(`상대 말풍선 ${room.lines[0].bg} ≠ ${tl("--tl-bubble")}(실측 ${mv("call-room/room.themBackground")})`);
  const [headTitle, headSub, ...headMore] = room.head;
  if (headTitle !== "명함 견적 문의" || !headSub || headMore.length || /\d{3,}/.test(headSub)) bad(`머리줄 가운데 ${JSON.stringify(room.head)} ≠ 제목 두 줄(번호 없이)`);
  if (!room.start || hex(room.startColor) !== mv("call-room/room.timeColor") || !/^통화 끝 · /.test(room.end)) bad(`받은 때 '${room.start}' · 끝 줄 '${room.end}'`);
  if (room.tabs || room.input || !room.menu) bad(`통화 방에 아래 탭 ${room.tabs} · 입력줄 ${room.input} · ☰ ${room.menu} (실측: 탭 · 입력줄 없음, ☰ 있음)`);
  if (room.endBottom < 0 || room.endBottom > 80) bad(`'통화 끝' 줄이 화면 아래에 붙어 있지 않아요(아래에서 ${Math.round(room.endBottom)})`);
  await check(page, "통화 방", width);
  await cleanup(page, host);
}

/** 치우기 — 같은 계정의 다음 화면 규칙이 이 카드 · 쿠키를 보지 않게 */
async function cleanup(page, host) {
  await page.evaluate((KEY) => {
    const box = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!box || !Array.isArray(box.messages)) return;
    localStorage.setItem(KEY, JSON.stringify({ ...box, messages: box.messages.filter((message) => !(message.cards ?? []).some((card) => card.kind === "call" && /^call\d/.test(card.id))) }));
  }, KEY).catch(() => {});
  await page.top.deleteCookie({ name: "syn_calls", domain: host }).catch(() => {});
}
