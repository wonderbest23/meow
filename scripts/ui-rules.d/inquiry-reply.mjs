/*
 * 손님 문의 AI 답 초안(lib/cs-reply) — 단위 규칙 scripts/rule-inquiry-reply.test.ts. 장면: /dev/inquiry-reply(lib/cs-reply/fixture.ts). 휴대폰 폭 375 · 320.
 *   ① 화면 · 초안 칸 가로 넘침 없음
 *   ② 단추 글([문자로 보내기] · [메일로 보내기] · [다시 쓰기] · [켜기])은 잘리지 않고 칸 안 · 누르기 좋은 높이(44px)
 *   ③ 고칠 수 있는 글 칸은 칸 안 · 글이 옆으로 넘치지 않는다 · 마지막 줄까지 보인다(칸 높이 = 글 높이) · 까닭 · 확인할 것 줄도 칸 안
 *   ④ 문자 링크(sms:)의 본문 = 글 칸의 글 — 고치면 링크도 바뀐다(고친 글이 그대로 문자 앱으로)
 *   ⑤ 공개 문의 양식의 안내 칸 — 넘침 없음 · 고르는 동그라미는 바로 위 개인정보 동의 줄(공용 ConsentList)의 체크와 크기 · 둥글기 · 테두리 · 바탕이 같다
 *      (숫자를 적지 않고 그 줄과 견준다 — 양식 입력칸 규칙이 덮어 네모 · 테두리 없음으로 바뀌면 잡힌다) · 줄 높이 44px · 누르면 바뀐다
 */
const SCENES = ["ready-sms", "ready-mail", "off", "failed", "refused", "sensitive", "writing"];

function measure(scenes) {
  const out = [];
  let buttons = 0;
  const clean = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  for (const scene of scenes) {
    const host = document.querySelector(`[data-reply-fixture="${scene}"]`);
    const card = host?.querySelector("[data-inquiry-reply]");
    if (!host || !card) { out.push(`${scene}: 장면 · 초안 칸이 없어요`); continue; }
    const box = card.getBoundingClientRect();
    if (card.scrollWidth > card.clientWidth + 1) out.push(`${scene}: 칸이 옆으로 ${card.scrollWidth - card.clientWidth}px 넘쳐요`);
    if (box.left < -0.5 || box.right > document.documentElement.clientWidth + 0.5) out.push(`${scene}: 칸이 화면 밖(${Math.round(box.left)}~${Math.round(box.right)})`);
    for (const button of card.querySelectorAll("a, button")) {
      buttons++;
      const b = button.getBoundingClientRect();
      if (button.scrollWidth > button.clientWidth + 1) out.push(`${scene}: 단추 '${clean(button.textContent)}' 글이 잘려요`);
      if (b.left < box.left - 0.5 || b.right > box.right + 0.5) out.push(`${scene}: 단추 '${clean(button.textContent)}'이 칸 밖`);
      if (b.height < 43.5) out.push(`${scene}: 단추 '${clean(button.textContent)}' 높이 ${Math.round(b.height)}px(44 아래)`);
    }
    for (const part of card.querySelectorAll("textarea, [data-reply-reasons] li, [data-reply-unknown] li")) {
      const p = part.getBoundingClientRect();
      if (p.left < box.left - 0.5 || p.right > box.right + 0.5) out.push(`${scene}: '${clean(part.textContent || part.value).slice(0, 12)}' 줄이 칸 밖`);
      if (part.tagName !== "TEXTAREA" && part.scrollWidth > part.clientWidth + 1) out.push(`${scene}: '${clean(part.textContent).slice(0, 12)}' 줄이 옆으로 넘쳐요`);
    }
    const area = card.querySelector("textarea");
    if (area && area.scrollWidth > area.clientWidth + 1) out.push(`${scene}: 글 칸이 옆으로 넘쳐요`);
    // 글 칸 높이 = 글 높이 — 줄 수를 글자 수로 어림하면 좁은 폭에서 마지막 줄이 반쯤 가려진다(2026-12-20 독립 대조 6차, 320px)
    if (area && area.scrollHeight > area.clientHeight + 1) out.push(`${scene}: 글 칸의 마지막 줄이 가려져요(글 ${area.scrollHeight}px · 칸 ${area.clientHeight}px)`);
    const sms = card.querySelector('[data-reply-send="sms"]');
    if (sms && area) {
      const match = /^sms:\d+\?&body=(.*)$/.exec(sms.getAttribute("href") ?? "");
      if (!match) out.push(`${scene}: 문자 링크가 없어요`);
      else if (decodeURIComponent(match[1]) !== area.value) out.push(`${scene}: 문자 본문이 글 칸과 달라요`);
    }
  }
  for (const basis of ["notice", "consent"]) {
    const block = document.querySelector(`[data-reply-fixture="visitor-${basis}"] [data-ai-reply-notice]`);
    if (!block) { out.push(`안내 칸(${basis})이 없어요`); continue; }
    const box = block.getBoundingClientRect();
    if (block.scrollWidth > block.clientWidth + 1) out.push(`안내 칸(${basis})이 옆으로 넘쳐요`);
    if (box.right > document.documentElement.clientWidth + 0.5) out.push(`안내 칸(${basis})이 화면 밖`);
    // 고르는 칸 = 같은 양식의 개인정보 동의 줄(공용 ConsentList — 둘 다 안 고른 상태)과 같은 동그란 체크. 값은 적지 않고 그 줄의 체크와 견준다
    const check = block.querySelector("[data-ai-reply-choice]");
    const mark = block.querySelector("[data-ai-reply-mark]");
    const privacyMark = block.closest("form")?.querySelector(".public-consent-list label > span[aria-hidden='true']");
    const c = mark?.getBoundingClientRect(), p = privacyMark?.getBoundingClientRect();
    const look = mark ? getComputedStyle(mark) : null, privacyLook = privacyMark ? getComputedStyle(privacyMark) : null;
    if (!c || !look) out.push(`안내 칸(${basis}) 고르는 동그라미가 없어요`);
    else if (!p || !privacyLook) out.push(`검사 못 함: 안내 칸(${basis}) 위에 견줄 개인정보 동의 줄 체크가 없어요`);
    else {
      if (Math.abs(c.width - p.width) > 0.5 || Math.abs(c.height - p.height) > 0.5) out.push(`안내 칸(${basis}) 고르는 동그라미 ${Math.round(c.width)}x${Math.round(c.height)} — 동의 줄 체크 ${Math.round(p.width)}x${Math.round(p.height)}와 달라요`);
      for (const key of ["borderTopLeftRadius", "borderTopWidth", "borderTopStyle", "borderTopColor", "backgroundColor"]) {
        if (look[key] !== privacyLook[key]) out.push(`안내 칸(${basis}) 고르는 동그라미 ${key} ${look[key]} — 동의 줄 체크 ${privacyLook[key]}와 달라요`);
      }
      // 둘 다 같이 깨진 경우도 잡는다 — 테두리가 보이고 둥글다
      if (!(parseFloat(look.borderTopWidth) > 0) || /rgba\(0, 0, 0, 0\)|transparent/.test(look.borderTopColor) || parseFloat(look.borderTopLeftRadius) === 0) out.push(`안내 칸(${basis}) 고르는 동그라미가 안 보이거나 둥글지 않아요(${look.borderTopLeftRadius} · ${look.borderTopWidth} · ${look.borderTopColor})`);
    }
    const row = check?.closest("label")?.getBoundingClientRect();
    if (!row || row.height < 43.5) out.push(`안내 칸(${basis}) 고르는 줄 높이 ${row ? Math.round(row.height) : 0}px(44 아래)`);
  }
  return { out, buttons, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}

export default async function inquiryReply({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 문의 답 초안 · ${text}`);
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/inquiry-reply`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector('[data-reply-fixture="ready-sms"] [data-inquiry-reply="ready"]', { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/inquiry-reply 장면이 없어요"); continue; }
    await sleep(300);
    const seen = await page.evaluate(measure, SCENES).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], buttons: 0, over: 0 }));
    for (const line of seen.out) bad(line);
    // 문자 · 메일 · 다시 쓰기(ready-sms 3) + 메일(ready-mail 1) + 켜기(off 1) + 다시 쓰기(failed 1) — 줄면 검사가 빈 것
    if (seen.buttons < 6) bad(`검사 못 함: 단추 ${seen.buttons}개`);
    if (seen.over > 1) bad(`화면이 옆으로 ${seen.over}px 넘쳐요`);
    // ④ 고치면 링크도 바뀐다 — React 가 받는 입력 사건으로 글을 바꾼다
    const edited = await page.evaluate(() => {
      const area = document.querySelector('[data-reply-fixture="ready-sms"] textarea');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      if (!area || !setter) return "글 칸이 없어요";
      setter.call(area, `${area.value}\n고친 줄 & 확인?`);
      area.dispatchEvent(new Event("input", { bubbles: true }));
      return "";
    });
    if (edited) bad(edited);
    await sleep(150);
    const after = await page.evaluate(() => {
      const card = document.querySelector('[data-reply-fixture="ready-sms"]');
      const match = /^sms:\d+\?&body=(.*)$/.exec(card?.querySelector('[data-reply-send="sms"]')?.getAttribute("href") ?? "");
      return match ? decodeURIComponent(match[1]) === card.querySelector("textarea").value && card.querySelector("textarea").value.endsWith("고친 줄 & 확인?") : false;
    });
    if (!after) bad("글을 고쳐도 문자 링크 본문이 따라 바뀌지 않아요");
    // ⑤ 안내 칸의 고르는 칸을 누르면 바뀐다
    const toggled = await page.evaluate(() => {
      // 손님은 줄(글씨 · 동그라미)을 누른다 — 숨은 체크 칸이 따라 바뀌어야 한다
      const box = document.querySelector('[data-reply-fixture="visitor-notice"] [data-ai-reply-choice]');
      const row = box?.closest("label");
      if (!box || !row) return false;
      const before = box.checked;
      row.querySelector("[data-ai-reply-mark]")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return box.checked !== before;
    });
    if (!toggled) bad("안내 칸의 '쓰지 않기'를 눌러도 바뀌지 않아요");
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
