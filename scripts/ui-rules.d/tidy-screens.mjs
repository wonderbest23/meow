/*
 * 가지런한 화면(lib/look/tidy.json) — 홈페이지 제작의 모든 단계와 결제 화면을 휴대폰 375px 로 그려 잰다.
 * 2026-12-28 사장님 "니가준 디자인들 되게 허접한것도많고, AI로 만든것처럼 간격도 너무개판인데 이거 규칙좀세울수없나?"
 *   간격 · 글자 · 모서리는 표의 값만 · 상자 안에 상자 없음 · 줄이 시작하는 자리는 둘까지 · 왼쪽과 오른쪽 여백이 같다 ·
 *   검게 채운 단추는 한 화면에 하나 · 같은 제목 두 번 없음 · 제목 아래 설명은 한 줄 · 외톨이 낱말 없음 · 내부 번호 없음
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
  try {
    await home(); await press("이걸로 할게요"); await sleep(900); await press("직접 할게요"); await sleep(900); await home(); await openWork();
    await judge("맡기기", HOME, "99,000원");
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
    await work({ wish: "메뉴 사진을 크게, 전화 단추를 맨 위에" }); await home(); await judge("맡긴 뒤", HOME, "맡기셨어요");
    await work({ step: "ready" }); await home(); await judge("다 만든 뒤", HOME, "다 만들었어요");
    await press("고쳐 주세요"); await judge("고쳐 주세요", HOME, "고칠 곳");
    await work({ step: "published" }); await home(); await judge("주소 정하기", HOME, "원하는 주소"); await consents("주소 정하기");
    await openWork(); await judge("공개한 뒤", HOME, "19,000원");
    await work({ kind: "care" }); await home(); await openWork(); await judge("관리 중", HOME, "번 남음");
  } finally { await page.removeScriptToEvaluateOnNewDocument(mock.identifier).catch(() => {}); }
}
