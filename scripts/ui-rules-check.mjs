/*
 * 공통 검사(check) 한 곳 — scripts/ui-rules.mjs 가 만들어 본 고리와 폴더 규칙(scripts/ui-rules.d)에 넘긴다. 시험: scripts/ui-rules-check.test.ts
 * 2026-12-05 리뷰(#684): check 에 collect 옵션이 있어 위반을 다른 배열로 보내고 본 화면 목록에서도 빠졌다 —
 *   { noPhoneFrame: true, collect: [] } 한 줄이면 어느 화면이든 공통 검사가 조용히 꺼졌다. 그래서:
 *   1) check 는 옵션이 noPhoneFrame 하나뿐이다. 다른 옵션을 주면 위반으로 남는다(조용히 무시하지 않는다)
 *   2) 위반은 언제나 전체 위반(violations)으로, 본 화면은 언제나 목록(seenScreens)으로 — 빠져나갈 길이 없다
 *   3) 휴대폰 틀 규칙(⑤)을 빼는 것은 NO_PHONE_FRAME 주소 · 넓은 폭(phoneWidth 가 아님 — ui-rules.mjs WIDE 한 곳) · 소개 사이트 화면([data-intro-site])이 모두 맞을 때만.
 *      하나라도 틀리면 위반으로 남고 휴대폰 틀 규칙도 그대로 돈다(빼지 않는다)
 *   4) 휴대폰 틀 규칙을 뺀 넓은 화면(틀 없이 전체 폭)은 가로 넘침도 그 폭(viewport)으로 본다 — 틀 안 휴대폰 폭이 없으니 전체 폭이 손님이 보는 화면이다
 *   5) 공통 검사가 살아 있는지 보는 자기 시험(같은 색 입력칸을 넣어 대비가 잡히는지)은 check 가 아니라 contrastProbe 한 곳 — 위반 배열을 받지 않고 참/거짓만 돌려준다
 */

/** 휴대폰 틀 규칙(⑤)만 빼는 주소 — 주소별로 까닭 한 줄. 넓은 폭 · 소개 사이트 화면일 때만 뺀다(phoneFrameExemption) */
export const NO_PHONE_FRAME = Object.freeze({ "/": "소개 사이트 — 넓은 화면의 첫 화면은 웹 소개(앱 내려받기)라 휴대폰 틀 밖 전체 폭(scripts/ui-rules-intro-site.mjs 1440 QR 카드)" });

/** 휴대폰 틀 규칙을 빼도 되는가 — 되면 null, 안 되면 까닭(위반 글) */
export function phoneFrameExemption({ path, viewport, phone, introSite }) {
  if (!Object.hasOwn(NO_PHONE_FRAME, path)) return `noPhoneFrame 은 NO_PHONE_FRAME 에 까닭이 있는 주소만(${path})`;
  if (phone !== false) return `noPhoneFrame 은 넓은 화면에서만 — 휴대폰 폭(${viewport}px)은 '틀이 없어야 한다'를 그대로 본다(${path})`;
  if (introSite !== true) return `noPhoneFrame 은 소개 사이트 화면([data-intro-site])에서만 — 지금 화면에는 없어요(${path})`;
  return null;
}

const OPTION_KEYS = new Set(["noPhoneFrame"]);

/**
 * check(page, 화면 이름, 폭, { noPhoneFrame? }) 를 만든다.
 *   checkPhoneFrame(page, screen, viewport) → 안쪽 폭 — 휴대폰 틀 규칙(⑤). 위반은 스스로 violations 에 적는다
 *   commonChecks(page, width, { fullWidth }) → [{ rule, what, detail }] — 입력칸 대비 · 가로 넘침(fullWidth 면 넓은 폭에서도 넘침을 본다)
 *   phoneWidth(viewport) → 휴대폰 폭인가(ui-rules.mjs 의 WIDE 기준 한 곳 — 휴대폰 틀 규칙과 같은 기준)
 */
export function makeCheck({ violations, seenScreens, checkPhoneFrame, commonChecks, phoneWidth }) {
  if (typeof phoneWidth !== "function") throw new Error("makeCheck: phoneWidth(폭) 가 필요해요");
  return async function check(page, screen, viewport, options = {}) {
    for (const key of Object.keys(options ?? {})) if (!OPTION_KEYS.has(key)) violations.push(`${viewport}px · ${screen} · 공통 검사: 모르는 옵션 '${key}' — check 의 옵션은 noPhoneFrame 하나뿐(위반을 다른 곳으로 보내는 길은 없다)`);
    seenScreens.push(`${screen}@${viewport}`);
    // 1440px 에서는 틀 안(430px)이 손님이 보는 화면이다 — 넘침은 그 폭을 기준으로 본다
    let width = viewport, fullWidth = false;
    if (options?.noPhoneFrame) {
      const top = page.top ?? page;
      const where = await top.evaluate(`({ path: location.pathname, introSite: !!document.querySelector("[data-intro-site]") })`).catch(() => ({ path: "?", introSite: false }));
      const refused = phoneFrameExemption({ path: where?.path ?? "?", viewport, phone: phoneWidth(viewport), introSite: where?.introSite === true });
      if (refused) { violations.push(`${viewport}px · ${screen} · 휴대폰 틀: ${refused}`); width = await checkPhoneFrame(page, screen, viewport); }
      else fullWidth = true;
    } else width = await checkPhoneFrame(page, screen, viewport);
    await page.evaluate(`document.querySelectorAll("nextjs-portal").forEach(el => el.remove())`).catch(() => {});
    const found = await Promise.resolve(commonChecks(page, width, { fullWidth })).catch((error) => [{ rule: "검사 실패", what: screen, detail: String(error).slice(0, 120) }]);
    for (const item of Array.isArray(found) ? found : [{ rule: "검사 실패", what: screen, detail: "결과가 목록이 아니에요" }]) violations.push(`${viewport}px · ${screen} · ${item.rule}: ${item.what} — ${item.detail}`);
  };
}

const PROBE_ID = "__contrast_probe", PROBE_LABEL = "대비 시험";

/** 공통 검사 자기 시험 — 글씨와 바탕이 같은 색(시스템 색 Canvas)인 입력칸을 넣고 공통 검사를 돌려, 그 입력칸이 대비 위반으로 잡히면 true. 위반 배열 · 본 화면 목록은 건드리지 않는다 */
export function makeContrastProbe(commonChecks) {
  return async function contrastProbe(page, width, { fullWidth = false } = {}) {
    await page.evaluate(`(() => { const d = document.createElement("input"); d.id = ${JSON.stringify(PROBE_ID)}; d.setAttribute("aria-label", ${JSON.stringify(PROBE_LABEL)}); d.value = ${JSON.stringify(PROBE_LABEL)}; d.style.cssText = "position:fixed;top:0;left:0;z-index:2147483647;width:10em;height:2em;color:Canvas;-webkit-text-fill-color:Canvas;background:Canvas"; document.body.appendChild(d); })()`);
    try {
      const found = await Promise.resolve(commonChecks(page, width, { fullWidth })).catch(() => []);
      return Array.isArray(found) && found.some((item) => item.rule === "대비" && item.what === PROBE_LABEL);
    } finally {
      await page.evaluate(`document.getElementById(${JSON.stringify(PROBE_ID)})?.remove()`).catch(() => {});
    }
  };
}
