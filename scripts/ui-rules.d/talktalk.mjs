/*
 * 네이버 톡톡 문의 받기(lib/cs-talktalk) — 단위 규칙 scripts/rule-talktalk.test.ts. 장면: /dev/talktalk(lib/cs-talktalk/fixture.ts). 휴대폰 폭 375 · 320.
 *   ① 대화 칸 · 연결 칸 · 화면 가로 넘침 없음(아주 긴 주소 · 띄어쓰기 없는 말도)
 *   ② 단추 · 링크 글은 잘리지 않고 칸 안 · 누르기 좋은 높이(44px)
 *   ③ 말풍선 — 칸 안 · 손님 말은 왼쪽, 보낸 답(우리 · 파트너센터)은 오른쪽 · 글이 옆으로 넘치지 않는다
 *   ④ 글 칸 · 주소 칸 · 키 칸은 칸 안 · 답 글 칸은 마지막 줄까지 보인다(칸 아래에서 잘리지 않는다 — 어두운 320 에서 잘렸다)
 *   ⑥ 연결 칸의 단계에 번호(1. 2. 3. 4.)가 보인다
 *   ⑤ 보내기 키가 없거나 틀리면 [톡톡으로 보내기]가 잠기고 그 한 줄 + [키 넣으러 가기]가 보인다 · 키가 맞으면 잠기지 않는다
 */
const THREADS = ["ready", "key-missing", "key-invalid", "answered", "failed", "long"];
const CONNECTS = ["connect-off", "connect-on", "connect-live"];

function measure({ threads, connects }) {
  const out = [];
  let buttons = 0, bubbles = 0;
  const clean = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  const inside = (scene, part, box, label) => {
    const p = part.getBoundingClientRect();
    if (p.left < box.left - 0.5 || p.right > box.right + 0.5) out.push(`${scene}: ${label} 칸 밖(${Math.round(p.left)}~${Math.round(p.right)} / ${Math.round(box.left)}~${Math.round(box.right)})`);
  };
  const tapTargets = (scene, card, box) => {
    for (const button of card.querySelectorAll("a, button")) {
      buttons++;
      const b = button.getBoundingClientRect();
      if (button.scrollWidth > button.clientWidth + 1) out.push(`${scene}: 단추 '${clean(button.textContent)}' 글이 잘려요`);
      if (b.left < box.left - 0.5 || b.right > box.right + 0.5) out.push(`${scene}: 단추 '${clean(button.textContent)}'이 칸 밖`);
      if (b.height < 43.5) out.push(`${scene}: 단추 '${clean(button.textContent)}' 높이 ${Math.round(b.height)}px(44 아래)`);
    }
  };
  for (const scene of threads) {
    const host = document.querySelector(`[data-talk-fixture="${scene}"]`);
    const card = host?.querySelector("[data-talk-thread]");
    if (!host || !card) { out.push(`${scene}: 장면 · 대화 칸이 없어요`); continue; }
    const box = card.getBoundingClientRect();
    if (card.scrollWidth > card.clientWidth + 1) out.push(`${scene}: 칸이 옆으로 ${card.scrollWidth - card.clientWidth}px 넘쳐요`);
    if (box.left < -0.5 || box.right > document.documentElement.clientWidth + 0.5) out.push(`${scene}: 칸이 화면 밖(${Math.round(box.left)}~${Math.round(box.right)})`);
    tapTargets(scene, card, box);
    for (const item of card.querySelectorAll("[data-talk-dir]")) {
      bubbles++;
      const dir = item.getAttribute("data-talk-dir");
      const b = item.getBoundingClientRect();
      inside(scene, item, box, `말(${dir})`);
      const text = item.querySelector("p") ?? item;
      if (text.scrollWidth > text.clientWidth + 1) out.push(`${scene}: 말(${dir}) '${clean(text.textContent).slice(0, 12)}' 글이 옆으로 넘쳐요`);
      if (dir === "in" && Math.abs(b.left - box.left) > 1) out.push(`${scene}: 손님 말이 왼쪽에 붙지 않아요(${Math.round(b.left - box.left)}px)`);
      if ((dir === "out" || dir === "partner") && Math.abs(box.right - b.right) > 1) out.push(`${scene}: 보낸 답이 오른쪽에 붙지 않아요(${Math.round(box.right - b.right)}px)`);
    }
    for (const part of card.querySelectorAll("textarea, [data-reply-reasons] li, [data-reply-unknown] li, [data-talk-status], [data-talk-key]")) {
      inside(scene, part, box, `'${clean(part.textContent || part.value).slice(0, 12)}' 줄`);
      if (part.tagName !== "TEXTAREA" && part.scrollWidth > part.clientWidth + 1) out.push(`${scene}: '${clean(part.textContent).slice(0, 12)}' 줄이 옆으로 넘쳐요`);
    }
    const area = card.querySelector("textarea");
    if (!area) out.push(`${scene}: 답 글 칸이 없어요(답 칸은 늘 있어야 해요)`);
    else {
      if (area.scrollWidth > area.clientWidth + 1) out.push(`${scene}: 글 칸이 옆으로 넘쳐요`);
      if (area.scrollHeight > area.clientHeight + 1) out.push(`${scene}: 글 칸 마지막 줄이 칸 아래에서 잘려요(${area.scrollHeight - area.clientHeight}px)`);
    }
    const send = card.querySelector("[data-talk-send]");
    const keyLine = card.querySelector("[data-talk-key]");
    if (!send) out.push(`${scene}: [톡톡으로 보내기]가 없어요`);
    else if (scene === "key-missing" || scene === "key-invalid") {
      if (!send.disabled) out.push(`${scene}: 키가 없거나 틀린데 [톡톡으로 보내기]가 잠기지 않았어요`);
      if (!keyLine || !keyLine.querySelector("a")) out.push(`${scene}: 키 줄 · [키 넣으러 가기]가 없어요`);
    } else {
      if (send.disabled) out.push(`${scene}: 키가 맞는데 [톡톡으로 보내기]가 잠겼어요`);
      if (keyLine) out.push(`${scene}: 키가 맞는데 키 줄이 보여요`);
    }
  }
  for (const scene of connects) {
    const host = document.querySelector(`[data-talk-fixture="${scene}"]`);
    const card = host?.querySelector("[data-talk-connect]");
    if (!host || !card) { out.push(`${scene}: 장면 · 연결 칸이 없어요`); continue; }
    const box = card.getBoundingClientRect();
    if (card.scrollWidth > card.clientWidth + 1) out.push(`${scene}: 칸이 옆으로 ${card.scrollWidth - card.clientWidth}px 넘쳐요`);
    if (box.right > document.documentElement.clientWidth + 0.5) out.push(`${scene}: 칸이 화면 밖`);
    tapTargets(scene, card, box);
    for (const part of card.querySelectorAll("input, li, p")) {
      inside(scene, part, box, `'${clean(part.textContent || part.value).slice(0, 12)}'`);
      if (part.tagName !== "INPUT" && part.scrollWidth > part.clientWidth + 1) out.push(`${scene}: '${clean(part.textContent).slice(0, 12)}' 줄이 옆으로 넘쳐요`);
    }
    const steps = card.querySelectorAll("ol > li");
    if (card.getAttribute("data-talk-connect") === "on" && steps.length < 4) out.push(`${scene}: 단계가 ${steps.length}개(4 아래)`);
    for (const step of steps) {
      const look = getComputedStyle(step);
      if (look.display !== "list-item" || look.listStyleType === "none") out.push(`${scene}: 단계 번호가 안 보여요('${clean(step.textContent).slice(0, 12)}')`);
    }
    for (const field of card.querySelectorAll("input")) {
      const f = field.getBoundingClientRect();
      if (f.height < 43.5) out.push(`${scene}: 입력 칸 높이 ${Math.round(f.height)}px(44 아래)`);
    }
  }
  return { out, buttons, bubbles, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}

export default async function talktalk({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 톡톡 문의 · ${text}`);
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/talktalk`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector('[data-talk-fixture="ready"] [data-talk-thread]', { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talktalk 장면이 없어요"); continue; }
    await sleep(300);
    const seen = await page.evaluate(measure, { threads: THREADS, connects: CONNECTS }).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], buttons: 0, bubbles: 0, over: 0 }));
    for (const line of seen.out) bad(line);
    // 대화 칸마다 보내기 + 처리 완료(6×2) + 다시 쓰기(ready · failed) + 키 넣으러 가기(2) + 연결 칸 단추(시작 1 · 복사 · 키 저장 · 끊기 ×2) — 줄면 검사가 빈 것
    if (seen.buttons < 20) bad(`검사 못 함: 단추 ${seen.buttons}개`);
    if (seen.bubbles < 12) bad(`검사 못 함: 말 ${seen.bubbles}개`);
    if (seen.over > 1) bad(`화면이 옆으로 ${seen.over}px 넘쳐요`);
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
