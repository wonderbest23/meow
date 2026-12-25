/*
 * 사람들 사업(사업 구경 › 사람들 — lib/open) — 두 계정으로 한 바퀴: 올리기 → 목록 → 상세 → 고칠 점 → 반영 → 가져와서 고치기 → 신고 · 숨기기 → 내리기.
 *   올리기      빈 채로 누르면 빈 칸마다 '필수' 하나씩(문장 없음) · 전화번호가 든 글은 올라가지 않는다 · 내린 뒤에는 '내려간 사업'
 *   목록        글만(지어낸 사진 없음) · 줄에 계정을 가리키는 값 없음
 *   고칠 점     남은 적고, 올린 사람은 [반영했어요] — 반영한 수가 목록 줄에 보인다. 숨긴 고칠 점은 올린 사람이 다시 보이게 한다
 *   가져오기    대화 입력창에 초안만 들어간다(보내지 않는다 · 주소에 글이 없다). 그 뒤 올리기 화면에 '○○에서 시작'
 *   신고        사업과 고칠 점마다 있고, 숨기면 이 기기의 목록 · 상세에서 바로 가려진다
 *   모양        좌우 넘침 없음 · 누르는 자리 44 이상
 * 스위치가 꺼진 미리보기에서도 시험 쿠키(syn_open=1)로 연다. 휴대폰 폭에서만. OPEN_SHOTS=폴더 를 주면 장면마다 캡처를 남긴다(저장소에 올리지 않는다)
 */
import { pickPart } from "../explore-pick.mjs";
import { SEEN_TEXT } from "../ui-rules-seen-text.mjs";

const NAME = "규칙 시험 반찬가게", LINE = "동네 1인 가구에 저녁 반찬을 배달해요";
export default async function openBusinesses({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile) return;
  const fail = (line) => violations.push(`${width}px · 사람들 사업 · ${line}`);
  const shots = process.env.OPEN_SHOTS;
  let step = "시작";
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }).catch(() => {}); };
  const until = async (what, probe, ms = 60000) => { step = what; const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(what); await sleep(150); } };
  const see = (selector) => until(selector, () => page.$(selector));
  const tap = async (selector) => { await see(selector); await page.evaluate((s) => document.querySelector(s).click(), selector); };
  const as = async (uid, next) => { await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent(next)}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {}); };
  const go = (path) => page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  const text = (selector) => page.evaluate(`(${SEEN_TEXT})(document.querySelector(${JSON.stringify(selector)}))`);
  /** 화면이 고른 값 · 적은 글을 알게(리액트 입력) */
  const fill = (selector, value) => page.evaluate((s, v) => { const el = document.querySelector(s); const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); }, selector, value);
  const field = (name) => `[data-open-field="${name}"]`;
  const look = async (where) => {
    const bad = await page.evaluate(() => {
      const root = document.querySelector("[data-open-detail], [data-open-form], [data-showcase-section]"), out = [];
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`옆으로 넘침 ${document.documentElement.scrollWidth}`);
      for (const el of root?.querySelectorAll("button, a, select, label") ?? []) { const box = el.getBoundingClientRect(); if (box.width && (el.closest("label") ?? el).getBoundingClientRect().height < 43.5) out.push(`누르는 자리 ${Math.round(box.height)}: ${(el.innerText || el.getAttribute("aria-label") || el.tagName).slice(0, 20)}`); }
      return out;
    });
    for (const line of bad) fail(`${where}: ${line}`);
  };
  const host = new URL(BASE).hostname, cookie = { name: "syn_open", domain: host, path: "/" };
  await page.setCookie({ ...cookie, value: "1" });
  let id = null;
  try {
    // ① 비운 채 올리기 → 빈 칸마다 '필수' 하나
    await as("syn-1", "/plan/explore/open/new");
    await see("[data-open-form=new]"); await sleep(400);
    await shot("1-올리기-빈칸");
    await tap("[data-open-submit]"); await sleep(300);
    const needs = await page.evaluate(() => [...document.querySelectorAll("[data-open-need]")].map((el) => `${el.dataset.openNeed}:${el.textContent}`));
    const want = ["name", "line", "category", "stage", "region", "agree"].filter((name) => name !== "region" || needs.some((item) => item.startsWith("region")));
    if (needs.length !== want.length || needs.some((item) => !item.endsWith(":필수"))) fail(`빈 칸 표시가 달라요: ${needs.join(" ") || "없음"}`);
    if (await page.$("[data-open-error]")) fail("빈 칸을 '필수'와 문장으로 두 번 말해요");
    await shot("2-올리기-필수"); await look("올리기");
    // ② 전화번호가 든 글은 올라가지 않는다
    await fill(field("name"), NAME); await fill(field("line"), "예약은 010-0000-0000 으로 주세요");
    for (const [name, value] of [["category", "food"], ["stage", "open"], ["region", "부산"], ["cost", "under5m"]]) await fill(field(name), value);
    await fill(field("learned"), "처음에는 반찬 여섯 가지로 시작했는데, 세 가지로 줄이니 버리는 것이 거의 없어졌어요.");
    await tap(field("agree")); await tap("[data-open-submit]");
    await until("연락처를 막는 한 줄", async () => (await text("[data-open-error]")).includes("전화번호"));
    // ③ 고쳐 올리면 그 사업 화면으로
    await fill(field("line"), LINE); await shot("3-올리기-채움"); await tap("[data-open-submit]");
    await see("[data-open-detail]"); id = await page.evaluate(() => document.querySelector("[data-open-detail]").dataset.openDetail);
    if (!(await page.$("[data-open-edit]")) || (await page.$("[data-open-report]"))) fail("내가 올린 사업에 [고치기]가 없거나 [신고]가 보여요");
    if (await page.$("[data-open-suggest]")) fail("내 사업에 내가 고칠 점을 적는 칸이 보여요");
    // ④ 다른 계정 — 목록 · 상세 · 고칠 점
    await as("syn-2", "/plan/explore#showcase/people");
    await tap("[data-explore-view-tab=showcase]"); if (!(await pickPart(page, "[data-showcase-people]"))) fail("사람들 사업 칸을 못 골랐어요"); await see(`[data-open-card="${id}"]`); await sleep(300);
    if (await page.$("[data-open-list] img")) fail("사람들 사업 줄에 사진이 붙었어요(지어낸 사진)");
    await shot("4-사람들-목록"); await look("목록");
    await go(`/plan/explore/open/${id}`); await see("[data-open-suggest]");
    if (await page.$("[data-open-edit], [data-open-close]")) fail("남의 사업에 [고치기] · [내리기]가 보여요");
    await fill("[data-open-suggest]", "반찬 세 가지를 요일마다 바꿔 보내면 다시 시키는 손님이 늘 것 같아요"); await sleep(150); await tap("[data-open-suggest-send]");
    await see("[data-open-suggestion=new]"); await sleep(300); await shot("5-상세-고칠점"); await look("상세");
    // ⑤ 가져와서 고치기 — 초안만, 주소에 글 없음
    await tap("[data-open-take]");
    // 처음 쓰는 계정은 AI 동의를 먼저 지난다 — 지나도 가져온 글이 남아 있어야 한다
    const first = await until("대화 화면이나 AI 동의", () => page.evaluate(() => (document.querySelector("[data-ai-consent-step=ask]") ? "ask" : document.querySelector("[data-talk-composer] textarea") ? "talk" : null)));
    if (first === "ask") { await tap("[data-ai-consent-step] input[type=checkbox]"); await sleep(200); await tap("[data-ai-consent-step-agree]"); }
    const draft = await until("대화 입력창의 초안", () => page.evaluate(() => document.querySelector("[data-talk-composer] textarea")?.value || null));
    if (!draft.includes(NAME)) fail(`초안에 사업 이름이 없어요: ${draft.slice(0, 40)}`);
    if (await page.evaluate(() => /open=|%/.test(location.search))) fail("주소에 초안 표시가 남았어요");
    if (await page.evaluate(`[...document.querySelectorAll("[data-talk-message=user]")].some((el) => (${SEEN_TEXT})(el).includes(${JSON.stringify(NAME)}))`)) fail("초안이 손님 말로 저절로 보내졌어요");
    await shot("6-가져와서-고치기");
    await go("/plan/explore/open/new"); await until("'○○에서 시작' 줄", async () => (await text("[data-open-from-line]")).includes(NAME));
    // ⑥ 신고 양식 → 숨기기
    await go(`/plan/explore/open/${id}`); await tap("[data-report-entry=open-business]"); await see("[data-report-form=open-business]"); await page.evaluate(() => document.querySelector("[data-report-form]").scrollIntoView({ block: "center" })); await sleep(300); await shot("7-신고"); await look("신고");
    await tap("[data-report-form] [data-report-back]"); await tap("[data-block-entry=open-business]"); await see("[data-open-hidden]");
    await go("/plan/explore#showcase/people"); await tap("[data-explore-view-tab=showcase]"); if (!(await pickPart(page, "[data-showcase-people]"))) fail("사람들 사업 칸을 못 골랐어요"); await see("[data-open-share]"); await sleep(400);
    if (await page.$(`[data-open-card="${id}"]`)) fail("숨긴 사업이 목록에 그대로 보여요");
    // ⑦ 올린 사람(같은 기기 · 숨긴 표시가 남아 있어도 내 사업은 보인다) — 반영 → 목록에 반영한 수 → 내리기
    await as("syn-1", `/plan/explore/open/${id}`); await tap("[data-open-mark=hidden]"); await see("[data-open-suggestion=hidden]"); await tap("[data-open-suggestion=hidden] [data-open-mark=new]"); await see("[data-open-suggestion=new]");
    await tap("[data-open-mark=used]"); await see("[data-open-suggestion=used]"); await sleep(200); await shot("8-올린사람-반영"); await look("올린 사람 상세");
    await go("/plan/explore#showcase/people"); await tap("[data-explore-view-tab=showcase]"); if (!(await pickPart(page, "[data-showcase-people]"))) fail("사람들 사업 칸을 못 골랐어요"); await see(`[data-open-card="${id}"]`);
    if (!(await text(`[data-open-card="${id}"]`)).includes("반영한 제안 1")) fail("반영한 제안 수가 목록 줄에 없어요");
    await go(`/plan/explore/open/${id}`); await tap("[data-open-close]"); await see("[data-open-close-yes]"); await shot("9-내리기"); await tap("[data-open-close-yes]");
    await until("목록으로 돌아감", async () => (await page.evaluate(() => location.pathname)) === "/plan/explore");
    await go(`/plan/explore/open/${id}`); await see("[data-open-missing]"); id = null;
  } catch { fail(`검사 못 함: ${step}`); await shot("멈춘-자리"); }
  if (id) { await as("syn-1", "/plan/my"); await page.evaluate((target) => fetch("/api/open/businesses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "close", id: target }) }), id).catch(() => {}); }
  // 다음 규칙은 꺼진 채 · 첫 계정으로
  await page.evaluate(() => { localStorage.removeItem("oneul-open-hidden"); localStorage.removeItem("oneul-open-from"); }).catch(() => {});
  await page.deleteCookie(cookie).catch(() => {});
  await as("syn-1", "/plan/my");
}
