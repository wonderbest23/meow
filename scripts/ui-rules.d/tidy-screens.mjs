/*
 * 가지런한 화면(lib/look/tidy.json) — 홈페이지 제작의 모든 단계와 결제 화면을 휴대폰 375px 로 그려 잰다.
 * 2026-12-28 사장님 "니가준 디자인들 되게 허접한것도많고, AI로 만든것처럼 간격도 너무개판인데 이거 규칙좀세울수없나?"
 *   간격 · 글자 · 모서리는 표의 값만 · 상자 안에 상자 없음 · 줄이 시작하는 자리는 둘까지 · 왼쪽과 오른쪽 여백이 같다 ·
 *   검게 채운 단추는 한 화면에 하나 · 같은 제목 두 번 없음 · 제목 아래 설명은 한 줄 · 외톨이 낱말 없음 · 내부 번호 없음
 *   공개할 수 있으면 공개하는 단추가 화면에 꼭 하나 — 0개면 할 길이 없고 둘이면 헷갈린다(2026-12-28 대조: 공개를 멈춘 손님이 다시 열 단추가 없었다)
 * 재는 함수는 scripts/ui-rules-tidy.mjs, CSS 쪽 규칙은 scripts/rule-tidy-screens.test.ts. 운영자 처리함은 비밀번호가 있어야 열려 CSS 쪽에서만 본다.
 */
import { readFileSync } from "node:fs";
import { makePlanInPage } from "../ui-rules-make-plan.mjs";
import { SEEN_TEXT } from "../ui-rules-seen-text.mjs";
import { measureConsents, measureTidy } from "../ui-rules-tidy.mjs";

const table = JSON.parse(readFileSync(new URL("../../lib/look/tidy.json", import.meta.url), "utf8"));
const UID = "syn-tidy-screens";

export default async function tidyScreens({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile) return; // 손님 화면은 휴대폰 틀 하나다
  const bad = (where, line) => violations.push(`${width}px · 가지런한 화면(${where}) · ${line}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=${UID}&next=${encodeURIComponent("/plan/me")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const seeded = await page.evaluate(makePlanInPage).catch((error) => ({ error: String(error?.message ?? error).slice(0, 120) }));
  if (!seeded?.planId) { bad("준비", `검사 못 함: ${seeded?.error ?? "사업을 만들지 못했어요"}`); return; }
  const { planId } = seeded;
  /* 미리보기는 결제가 꺼져 있다 — 결제 화면을 그리게 '살 수 있음'으로만 바꿔 읽힌다. 이 규칙이 끝나면 걷는다 */
  const mock = await page.evaluateOnNewDocument(() => { const real = window.fetch; window.fetch = async (...args) => String(args[0]?.url ?? args[0]).includes("/api/plan/access") ? Response.json({ payable: true, authenticated: true }) : real(...args); });
  const press = (words, root = "body") => page.evaluate((want, at) => { const el = [...document.querySelectorAll(`${at} button, ${at} a, ${at} summary`)].find((one) => one.innerText?.trim() === want && one.checkVisibility() && !one.disabled); el?.click(); return !!el; }, words, root);
  const home = async () => { await page.goto(`${BASE}/plan/homepage?planId=${planId}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null); await sleep(600); };
  const openWork = () => page.evaluate(() => { const fold = document.getElementById("hk-expert"); if (fold instanceof HTMLDetailsElement) fold.open = true; });
  const judge = async (where, root, need) => {
    await sleep(400);
    const got = await page.evaluate(`(${SEEN_TEXT})(document.body).includes(${JSON.stringify(need)})`);
    if (!got) { bad(where, `검사 못 함: ‘${need}’가 화면에 없어요`); return; }
    for (const line of await page.evaluate(measureTidy, { root, skip: ".hk-preview-body, [inert]", table })) bad(where, line);
  };
  const consents = async (where, after) => { for (const line of await page.evaluate(measureConsents, { table, after })) bad(where, `동의 · ${line}`); };
  const work = (body) => page.evaluate(async (query) => { await fetch(`/api/dev/synthetic-homepage-work?${query}`); }, new URLSearchParams({ planId, ...body }).toString());
  const HOME = ".hk";
  /* 휴대폰 작업실(손님이 실제로 쓰는 화면) — 머리의 주 단추와 칸의 단추를 함께 센다 */
  const studio = async (id = planId) => { await page.goto(`${BASE}/plan/studio?planId=${id}&tab=homepage`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null); await sleep(900); };
  const ways = (words) => page.evaluate((want) => [...document.querySelectorAll("button")].filter((el) => want.includes(el.innerText?.trim()) && el.checkVisibility() && !el.disabled && !el.closest("[inert], [role=dialog]")).map((el) => el.innerText.trim()), words);
  const PUBLISH = ["공개하기", "이대로 공개하기", "새 버전 공개", "다시 공개"];
  const publishWay = async (where, want) => {
    let got = []; for (let turn = 0; turn < 20; turn++) { got = await ways(PUBLISH); if (got.join() === want.join()) break; await sleep(250); }
    if (got.join() !== want.join()) bad(where, `공개하는 단추 — 있어야 할 것 [${want.join(" · ")}], 화면 [${got.join(" · ")}]`);
    for (const line of await page.evaluate(measureTidy, { root: HOME, skip: ".hk-preview-body, [inert]", table })) bad(where, line);
  };
  /* 공개 중이면 주소를 나눌 [공유]도 꼭 하나 — 머리에 있거나 손님 주소 줄에 있다 */
  const shareWay = async (where) => {
    const got = await page.evaluate(() => [...document.querySelectorAll("button")].filter((el) => (el.innerText?.trim() || el.getAttribute("aria-label")) === "공유" && el.checkVisibility() && !el.disabled && !el.closest("[inert], [role=dialog]")).length);
    if (got !== 1) bad(where, `공유 단추가 ${got}개`);
  };
  /* 공개 중에 고쳐 저장하면 손님에게는 아직 안 보인다고 말한다 */
  const notLive = async (where) => { if (!(await page.evaluate(`(${SEEN_TEXT})(document.querySelector(".hk-msg")).includes("공개한 뒤 반영")`))) bad(where, "저장 알림이 손님에게 아직 안 보인다고 말하지 않아요"); };
  const editContact = async () => {
    await page.evaluate(() => { const fold = document.getElementById("hk-contact"); if (fold instanceof HTMLDetailsElement) fold.open = true; }); await sleep(200);
    await page.evaluate(() => document.querySelector("#hk-contact .hk-switch input")?.click()); await sleep(200); await press("연락 방법 저장", "#hk-contact");
    for (let turn = 0; turn < 20; turn++) { if (await page.evaluate(`(${SEEN_TEXT})(document.querySelector(".hk-msg")).includes("저장했어요")`)) return; await sleep(250); }
    bad("준비", "검사 못 함: 연락 방법이 저장되지 않았어요");
  };
  const label = (want) => page.evaluate((name) => { const el = [...document.querySelectorAll("button")].find((one) => one.getAttribute("aria-label") === name && one.checkVisibility() && !one.disabled); el?.click(); return !!el; }, want);
  const confirm = async (want) => { await sleep(500); if (!(await press(want, ":is([role=dialog], [role=alertdialog])"))) bad("준비", `검사 못 함: 확인 창의 ‘${want}’가 없어요`); };
  /* 명의자 정보를 받는 곳은 적은 도메인의 끝자리로 갈린다 — 줄에 그 이름이 보이고, 받는 곳이 바뀌면 앞서 한 동의는 풀린다 */
  const recipient = async (where) => {
    const field = '[data-homepage-work] input[placeholder$=".kr"]', row = "[data-homepage-work] [data-consent-row]";
    const type = async (text) => { await page.click(field, { clickCount: 3 }).catch(() => bad(where, "검사 못 함: 도메인 칸이 없어요")); await page.keyboard.press("Backspace"); await page.keyboard.type(text); await sleep(200); };
    const seen = () => page.evaluate((want) => { const one = document.querySelector(want); return { text: one?.innerText ?? "", on: Boolean(one?.querySelector("input")?.checked) }; }, row);
    await type("dalbit-bakery.com"); await page.evaluate((want) => document.querySelector(`${want} input`)?.click(), row); await sleep(150);
    const com = await seen(); if (!/Cloudflare, Inc\.\(미국\)/.test(com.text) || !com.on) bad(where, `.com 을 적었는데 받는 곳이 Cloudflare 가 아니거나 동의가 안 돼요(${com.text.slice(0, 80)} · ${com.on})`);
    await type("dalbit-bakery.kr"); const kr = await seen();
    if (!/가비아/.test(kr.text) || /Cloudflare/.test(kr.text)) bad(where, `.kr 을 적었는데 받는 곳이 가비아가 아니에요(${kr.text.slice(0, 80)})`);
    if (kr.on) bad(where, "받는 곳이 바뀌었는데 앞서 한 동의가 그대로예요");
  };
  try {
    await home(); await press("이걸로 할게요"); await sleep(900); await press("직접 할게요"); await sleep(900); await home(); await openWork();
    await judge("신청", HOME, "99,000원");
    /* 접는 줄을 하나씩 펴서 — 연락 방법 · 사업자 정보 · 내 도메인 · 손님 문의 */
    const folds = await page.evaluate(() => [...document.querySelectorAll(".hk-fold")].map((fold) => fold.id).filter((id) => id && id !== "hk-expert"));
    if (folds.length < 4) bad("준비", `검사 못 함: 접는 줄이 ${folds.length}개뿐이에요`);
    for (const id of folds) {
      const title = await page.evaluate((want) => { for (const fold of document.querySelectorAll(".hk-fold")) fold.open = fold.id === want; return document.querySelector(`#${want} summary strong`)?.textContent ?? want; }, id);
      await judge(`펼친 줄 · ${title}`, HOME, title);
    }
    for (const [product, where, need] of [["homepage-make", "결제 · 제작", "99,000원"], ["homepage-care", "결제 · 관리", "19,000원"], ["domain", "결제 · 도메인", "9,900원"], ["domain-purchase&domain=dongne-dosirak.kr", "결제 · 도메인 구매", "29,900원"]]) {
      await page.goto(`${BASE}/plan/pay?product=${product}&planId=${planId}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await judge(where, "[data-pay]", need);
      await consents(where);
      if (!(await page.evaluate(() => { const go = document.querySelector("[data-pay-bar] button"); go?.click(); return Boolean(go); }))) bad(where, "검사 못 함: 결제 단추가 없어요");
      await sleep(300); await consents(`${where} · 동의 없이 누름`, "[data-pay-bar]");
    }
    await work({ wish: "메뉴 사진을 크게, 전화 단추를 맨 위에" }); await home(); await judge("맡긴 뒤", HOME, "제작 신청이 완료됐어요");
    await work({ step: "ready" }); await home(); await judge("다 만든 뒤", HOME, "제작이 완료됐어요");
    await press("수정 요청하기"); await judge("수정 요청", HOME, "회 남음");
    /* 작업실에서 실제로 공개 → 멈추기 → 다시 공개 → 고치고 새 버전 공개 */
    await studio(); await publishWay("작업실 · 다 만든 뒤", ["이대로 공개하기"]);
    await press("이대로 공개하기"); await confirm("그래도 공개"); await publishWay("작업실 · 공개한 뒤 주소 정하기", []);
    let stopping = false; for (let turn = 0; turn < 24 && !stopping; turn++) { stopping = await label("공개 멈추기"); if (!stopping) await sleep(250); }
    if (!stopping) bad("준비", "검사 못 함: ‘공개 멈추기’가 없어요");
    await confirm("공개 멈추기"); await publishWay("작업실 · 공개를 멈춘 뒤", ["다시 공개"]);
    await press("다시 공개"); await sleep(300); await press("그래도 공개"); await publishWay("작업실 · 다시 공개한 뒤", []);
    await editContact();
    await publishWay("작업실 · 공개한 뒤 고침", ["새 버전 공개"]); await shareWay("작업실 · 공개한 뒤 고침");
    await notLive("작업실 · 공개한 뒤 고침");
    await work({ step: "published" }); await home(); await judge("주소 정하기", HOME, "희망 도메인"); await consents("주소 정하기"); await recipient("주소 정하기");
    await openWork(); await judge("공개한 뒤", HOME, "19,000원");
    await work({ kind: "care" }); await home(); await openWork(); await judge("관리 중", HOME, "회 남음");
    /* 아무것도 맡기지 않고 스스로 공개한 사업 — 가장 흔한 길 */
    const own = await page.evaluate(makePlanInPage).catch(() => null);
    if (!own?.planId || own.planId === planId) { bad("준비", "검사 못 함: 둘째 사업을 만들지 못했어요"); return; }
    await page.goto(`${BASE}/plan/homepage?planId=${own.planId}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null); await sleep(600);
    await press("이걸로 할게요"); await sleep(900); await press("직접 할게요"); await sleep(900);
    await studio(own.planId); await publishWay("작업실 · 스스로 만든 뒤", ["공개하기"]);
    await press("공개하기"); await confirm("그래도 공개"); await publishWay("작업실 · 스스로 공개한 뒤", []); await shareWay("작업실 · 스스로 공개한 뒤");
    await work({ planId: own.planId }); await studio(own.planId); await publishWay("작업실 · 공개한 뒤 맡김", []); await shareWay("작업실 · 공개한 뒤 맡김");
    await editContact(); await publishWay("작업실 · 맡긴 뒤 고침", ["새 버전 공개"]); await shareWay("작업실 · 맡긴 뒤 고침"); await notLive("작업실 · 맡긴 뒤 고침");
    /* 맡기고 멈춰도 다시 열 수 있다(2026-12-28 대조: 단추도 없이 "‘다시 공개’를 누르면"이라고만 했다) — 만드는 중에만 공개가 없고, 그때는 언제 다시 여는지 미리 말한다 */
    const stop = async () => { for (let turn = 0; turn < 24; turn++) { if (await label("공개 멈추기")) return; await sleep(250); } bad("준비", "검사 못 함: ‘공개 멈추기’가 없어요"); };
    await stop(); await confirm("공개 멈추기"); await publishWay("작업실 · 맡긴 뒤 멈춤", ["다시 공개"]);
    await press("다시 공개"); await sleep(300); await press("그래도 공개"); await publishWay("작업실 · 맡긴 뒤 다시 공개", []); await shareWay("작업실 · 맡긴 뒤 다시 공개");
    await work({ planId: own.planId, step: "making" }); await studio(own.planId); await publishWay("작업실 · 만드는 중", []); await shareWay("작업실 · 만드는 중");
    await stop(); await sleep(400);
    if (!(await page.evaluate(`(${SEEN_TEXT})(document.querySelector(":is([role=dialog], [role=alertdialog])")).includes("제작이 끝난 뒤 다시 공개")`))) bad("작업실 · 만드는 중 멈춤", "언제 다시 열 수 있는지 말하지 않아요");
    await confirm("공개 멈추기"); await publishWay("작업실 · 만드는 중 멈춤", []);
    await work({ planId: own.planId, step: "ready" }); await studio(own.planId); await publishWay("작업실 · 멈춘 뒤 다 만듦", ["이대로 공개하기"]);
  } finally { await page.removeScriptToEvaluateOnNewDocument(mock.identifier).catch(() => {}); }
}
