/*
 * 규칙 ⑳ — 자율 채팅에 더한 화면(참고 앱 실측 3-7 · 3-6 · 12-6 · 3-11, 값은 lib/talk/measured.json react · press · link · attach). scripts/ui-rules.mjs 의 자율 채팅 장면이 휴대폰 폭에서 부른다.
 *   길게 누르기  누른 말풍선 바로 위(사이 7) 흰 알약 46 — 이모지 7개(실측 순서) + 회색 원 30 의 더보기 · 칸 29 · 사이 9 · 안쪽 9 / 8 · 말풍선과 같은 쪽 끝 · 화면 안
 *               곁 상자 줄: AI 말 = 답장 · 복사 · 선택 / 손님 말 = 답장 · 복사 · 선택 · 되돌리기 · 이모지를 고르면 닫힌다 · '선택'은 그 말풍선 글을 고른다
 *   링크 미리보기 손님 말 안 주소 → 그 말풍선 다음 같은 쪽 카드(그림 없음 288 × 66 r21 #F4F4F4 · 지구 20 #AAAAAA 왼쪽 20 · 글 왼쪽 58 · 제목 16 #000 · 도메인 13 #7A7A7A · 사이 6)
 *               그림 있음 288 × 229 r22 · 안쪽 4 · 그림 158 r18. 시험 주소(link.preview.example)는 미리보기 서버의 가짜 바깥 연결이 답한다(scripts/synthetic-e2e/fake-anthropic.mjs) ·
 *               사설 주소로 풀리는 이름(inside.preview.example)에는 카드가 없다
 *   첨부(+)     줄 글 · 순서가 실측대로(네 줄) · 줄 58 · 글 17 → 사진을 고르면 입력창 상자 안 맨 위 썸네일 48(실측 12-21) → 보내면 말풍선 안 사진 185 × 150 반투명 검정 선(실측 12-22)
 *               → 누르면 그림 보기(검정 · 썸네일 42 × 49, 실측 12-11-b)
 *   반응 뒤     이모지를 고르면 그 말풍선 아래 모서리에 매달린 반응(앱 코드 x+14 · y+14) · 더보기 → 이모지 판 시트(대입) · '선택' → 들린 말풍선 글 전체가 골라짐(대입)
 * 반환: 지킨 것을 못 지키면 violations 에 한 줄씩.
 */
import { CORNER_PX } from "../lib/look/editorial.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tl } from "../lib/look/toss.mjs";

const M = JSON.parse(readFileSync(new URL("../lib/talk/measured.json", import.meta.url), "utf8"));
// 모서리는 새 모양(lib/look/editorial.json) — 크기 · 간격 · 글만 실측 표에서 잰다
Object.assign(M.link, { radius: CORNER_PX, imageRadius: CORNER_PX, pictureRadius: CORNER_PX });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const PRESS = `((M, which) => {
  const near = (a, b, d = 1) => Math.abs(a - b) <= d, cs = el => getComputedStyle(el), box = el => el.getBoundingClientRect();
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const out = [], pill = document.querySelector("[data-talk-react]"), lifted = document.querySelector("[data-talk-lifted]"), menu = document.querySelector("[data-talk-menu]");
  if (!pill || !lifted || !menu) return { out: ["길게 눌러도 반응 줄 · 곁 상자가 뜨지 않았어요"] };
  const R = M.react, p = box(pill), l = box(lifted), s = cs(pill);
  const emojis = [...pill.querySelectorAll("[data-talk-react-emoji]")].map(el => el.getAttribute("data-talk-react-emoji"));
  if (emojis.join(" ") !== R.emojis.join(" ")) out.push("반응 이모지 " + emojis.join(" ") + " ≠ " + R.emojis.join(" "));
  const more = pill.querySelector("[data-talk-react-more]");
  if (!more || pill.lastElementChild !== more) out.push("더보기 원이 맨 끝에 없어요");
  else { const m = box(more); if (!near(m.width, R.more) || !near(m.height, R.more) || cs(more).backgroundColor !== rgb(R.moreBackground)) out.push("더보기 원 " + m.width + "×" + m.height + " " + cs(more).backgroundColor); }
  if (!near(p.height, R.height)) out.push("반응 줄 높이 " + p.height + " ≠ " + R.height);
  if (s.backgroundColor !== rgb(R.background)) out.push("반응 줄 바탕 " + s.backgroundColor);
  if (s.columnGap !== R.gap + "px" || s.paddingLeft !== R.padLeft + "px" || s.paddingRight !== R.padRight + "px") out.push("반응 줄 사이 · 안쪽 " + s.columnGap + " · " + s.paddingLeft + " / " + s.paddingRight);
  const cell = pill.querySelector("[data-talk-react-emoji]");
  if (cell && (!near(box(cell).width, R.cell) || cs(cell).fontSize !== R.emoji + "px")) out.push("이모지 칸 " + box(cell).width + " · " + cs(cell).fontSize);
  if (!near(l.top - p.bottom, R.aboveBubble, 1.5)) out.push("반응 줄과 말풍선 사이 " + Math.round((l.top - p.bottom) * 10) / 10 + " ≠ " + R.aboveBubble);
  const bubble = which === "user" ? [...document.querySelectorAll("[data-talk-message=user]")].at(-1) : [...document.querySelectorAll("[data-talk-message=assistant] [data-talk-bubble]")].at(-1);
  const b = bubble ? box(bubble) : null;
  if (b && which === "user" && !near(p.right, b.right)) out.push("손님 말 반응 줄 오른쪽 " + p.right + " ≠ 말풍선 " + b.right);
  if (b && which !== "user" && !near(p.left, b.left)) out.push("AI 말 반응 줄 왼쪽 " + p.left + " ≠ 말풍선 " + b.left);
  if (p.left < 0 || p.right > innerWidth || p.top < 0) out.push("반응 줄이 화면 밖으로(" + Math.round(p.left) + "~" + Math.round(p.right) + ")");
  const rows = [...menu.querySelectorAll("[data-talk-menu-item]")].map(el => el.innerText.trim());
  const want = which === "user" ? M.press.rows.user : M.press.rows.assistant;
  if (rows.join(" ") !== want.join(" ")) out.push("곁 상자 줄 " + rows.join(" · ") + " ≠ " + want.join(" · "));
  return { out, text: bubble ? bubble.innerText.trim() : "" };
})`;

const LINK = `((M, url) => {
  const near = (a, b, d = 1) => Math.abs(a - b) <= d, cs = el => getComputedStyle(el), box = el => el.getBoundingClientRect();
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const L = M.link, out = [];
  const bubble = [...document.querySelectorAll("[data-talk-message=user]")].find(el => el.innerText.includes(url));
  if (!bubble) return ["주소를 보낸 말풍선이 없어요"];
  const card = bubble.nextElementSibling;
  if (!card || !card.matches("[data-talk-link-preview]")) return ["주소가 든 말풍선 다음에 미리보기 카드가 없어요"];
  const c = box(card), b = box(bubble), image = card.hasAttribute("data-image"), s = cs(card);
  if (!near(c.width, L.width)) out.push("카드 폭 " + c.width + " ≠ " + L.width);
  if (!near(c.height, image ? L.imageHeight : L.height)) out.push("카드 높이 " + c.height + " ≠ " + (image ? L.imageHeight : L.height));
  if (s.borderTopLeftRadius !== (image ? L.imageRadius : L.radius) + "px") out.push("카드 모서리 " + s.borderTopLeftRadius);
  // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 카드 바탕은 lib/look/ours.json toss --tl-card(실측 L.background 는 registry 에 그대로)
  if (s.backgroundColor !== rgb(${JSON.stringify(tl("--tl-card"))})) out.push("카드 바탕 " + s.backgroundColor);
  if (!near(c.top - b.bottom, L.gap)) out.push("말풍선과 사이 " + (c.top - b.bottom) + " ≠ " + L.gap);
  if (!near(c.right, b.right)) out.push("카드가 손님 쪽(오른쪽) 끝에 붙지 않았어요");
  const icon = card.querySelector("svg"), strong = card.querySelector("strong"), small = card.querySelector("small"), row = icon?.parentElement;
  if (!icon || !strong || !small) return out.concat("카드 안 지구 · 제목 · 도메인이 없어요");
  const i = box(icon), t = box(strong), r = box(row);
  if (!near(i.width, L.icon) || cs(icon).color !== rgb(L.iconColor)) out.push("지구 " + i.width + " " + cs(icon).color);
  if (!near(i.left - c.left, L.iconLeft)) out.push("지구 왼쪽 " + (i.left - c.left) + " ≠ " + L.iconLeft);
  if (!near(t.left - c.left, L.textLeft)) out.push("글 왼쪽 " + (t.left - c.left) + " ≠ " + L.textLeft);
  if (cs(strong).fontSize !== L.title + "px" || cs(strong).color !== rgb(L.titleColor)) out.push("제목 " + cs(strong).fontSize + " " + cs(strong).color);
  if (cs(small).fontSize !== L.domain + "px" || cs(small).color !== rgb(L.domainColor)) out.push("도메인 " + cs(small).fontSize + " " + cs(small).color);
  if (!near(i.top + i.height / 2, r.top + r.height / 2)) out.push("지구가 줄 가운데에 있지 않아요");
  if (image) {
    const img = card.querySelector("img"), g = img && box(img);
    if (!g) out.push("그림 있음인데 그림이 없어요");
    else { if (!near(g.top - c.top, L.imageInset) || !near(g.left - c.left, L.imageInset) || !near(c.right - g.right, L.imageInset)) out.push("그림 안쪽 " + (g.left - c.left)); if (!near(g.height, L.picture) || cs(img).borderTopLeftRadius !== L.pictureRadius + "px") out.push("그림 " + g.height + " r" + cs(img).borderTopLeftRadius); }
  }
  if (c.right > innerWidth || c.left < 0) out.push("카드가 화면 밖으로");
  return out;
})`;

/** 길게 누르기 — PC 오른쪽 클릭과 같은 길(onContextMenu)로 연다 */
const openPress = (page, which) => page.evaluate(`(() => { const el = ${which === "user" ? `[...document.querySelectorAll("[data-talk-message=user]")].at(-1)` : `[...document.querySelectorAll("[data-talk-message=assistant] [data-talk-bubble]")].at(-1)`}; if (!el) return false; el.scrollIntoView({ block: "center" }); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); return true; })()`);

export async function talkExtras({ page, width, violations, talkSay, talkSend, check, sleep, shot }) {
  const say = (name, items) => { for (const item of items) violations.push(`${width}px · 자율 채팅(${name}) · ${item}`); };
  // ── 길게 누르기: AI 말 · 손님 말
  for (const which of ["assistant", "user"]) {
    const name = `길게 누르기 · ${which === "user" ? "손님 말" : "AI 말"}`;
    if (!(await openPress(page, which))) { say(name, ["누를 말풍선이 없어요"]); continue; }
    await sleep(400);
    const result = await page.evaluate(`${PRESS}(${JSON.stringify(M)}, ${JSON.stringify(which)})`);
    say(name, result.out);
    await check(page, `자율 채팅(${name})`, width);
    if (shot) await shot(`3-7-press-${which}`);
    await page.keyboard.press("Escape"); await sleep(300);
  }
  // 이모지를 고르면 닫힌다 · '선택'은 그 말풍선 글을 고른다
  const lastAi = `[...document.querySelectorAll("[data-talk-message=assistant] [data-talk-bubble]")].at(-1)`;
  if (await openPress(page, "assistant")) {
    await sleep(400);
    await page.evaluate(`document.querySelector("[data-talk-react-emoji]")?.click()`); await sleep(400);
    if (await page.$("[data-talk-react]")) say("반응 고르기", ["이모지를 골라도 반응 줄이 닫히지 않았어요"]);
    const badge = await page.evaluate(`(() => { const b = ${lastAi}?.querySelector("[data-talk-reaction]"); if (!b) return null; const r = b.getBoundingClientRect(), p = b.parentElement.getBoundingClientRect(); return { text: b.innerText.trim(), h: r.height, overlap: p.bottom - r.top, left: r.left - p.left }; })()`);
    if (!badge || !badge.text.includes(M.react.emojis[0])) say("반응 단 뒤", ["고른 반응이 말풍선에 보이지 않아요"]);
    else if (Math.abs(badge.left - 14) > 1 || badge.overlap < 4) say("반응 단 뒤", [`반응 자리 왼쪽 ${badge.left} · 걸침 ${badge.overlap}`]);
    if (shot) await shot("3-7-reaction-badge");
  }
  // 더보기 → 이모지 판 → 고르면 그 반응으로 바뀐다
  if (await openPress(page, "assistant")) {
    await sleep(400);
    await page.evaluate(`document.querySelector("[data-talk-react-more]")?.click()`); await sleep(400);
    const grid = await page.evaluate(`document.querySelectorAll("[data-talk-emoji-sheet] [data-talk-emoji]").length`);
    if (grid < 60) say("이모지 더 보기", [`이모지 판이 열리지 않았어요(${grid}개)`]);
    else {
      await check(page, "자율 채팅(이모지 더 보기)", width);
      if (shot) await shot("3-7-emoji-sheet");
      await page.evaluate(`document.querySelector('[data-talk-emoji-sheet] [data-talk-emoji="🎉"]')?.click()`); await sleep(400);
      const now = await page.evaluate(`${lastAi}?.querySelector("[data-talk-reaction]")?.innerText ?? ""`);
      if (await page.$("[data-talk-emoji-sheet]") || !now.includes("🎉")) say("이모지 더 보기", ["판에서 고른 반응으로 바뀌지 않았어요"]);
    }
  }
  if (await openPress(page, "assistant")) {
    await sleep(400);
    await page.evaluate(`document.querySelector("[data-talk-menu-item=select]")?.click()`); await sleep(500);
    const state = await page.evaluate(`({ text: document.querySelector("[data-talk-select-text]")?.innerText.trim() ?? "", picked: String(window.getSelection() ?? "").trim(), menu: !!document.querySelector("[data-talk-menu]") })`);
    if (state.menu) say("선택", ["'선택'을 눌러도 곁 상자가 닫히지 않았어요"]);
    if (!state.text || state.picked.replace(/\s+/g, " ") !== state.text.replace(/\s+/g, " ")) say("선택", [`들린 말풍선 글 전체가 골라지지 않았어요(${state.picked.slice(0, 20)})`]);
    else { await check(page, "자율 채팅(글 선택)", width); if (shot) await shot("3-7-select-sheet"); }
    await page.keyboard.press("Escape"); await sleep(300);
    await page.evaluate(`window.getSelection()?.removeAllRanges()`);
  }
  // ── 첨부(+) 줄
  await page.evaluate(`document.querySelector("[data-talk-composer] [aria-label=첨부]")?.click()`); await sleep(300);
  const attach = await page.evaluate(`(() => { const rows = [...document.querySelectorAll("[data-talk-attach] [data-talk-attach-row]")]; return rows.map(el => ({ text: el.innerText.trim(), height: el.getBoundingClientRect().height, size: getComputedStyle(el).fontSize })); })()`);
  const order = M.attach.rows.filter(row => attach.some(item => item.text === row));
  if (!attach.length || attach.map(item => item.text).join(" ") !== order.join(" ")) say("첨부", [`줄 순서 ${attach.map(item => item.text).join(" · ")} — 실측 순서가 아니에요`]);
  for (const item of attach) if (Math.abs(item.height - M.attach.row) > 1 || item.size !== `${M.attach.text}px`) say("첨부", [`${item.text} 줄 ${item.height} · ${item.size} ≠ ${M.attach.row} · ${M.attach.text}`]);
  if (shot) await shot("3-11-attach");
  // 사진 하나를 고른다(사진 · 동영상 줄의 파일 입력) → 첨부 줄 → 보내기 → 말풍선 안 사진 → 그림 보기
  const photo = join(tmpdir(), `talk-ui-photo-${process.pid}.png`);
  writeFileSync(photo, Buffer.from(PNG, "base64"));
  const input = await page.$("[data-talk-attach] input[type=file][multiple][accept*='image/']");
  if (!input) say("첨부", ["사진 · 동영상 줄의 파일 고르기가 없어요"]);
  else {
    await input.uploadFile(photo); await sleep(1200);
    const tile = await page.evaluate(`(() => { const t = document.querySelector("[data-talk-tray-tile]"); if (!t) return null; const r = t.getBoundingClientRect(); const f = t.closest("[data-talk-composer]")?.getBoundingClientRect(); return { w: r.width, h: r.height, left: f ? Math.round(r.left - f.left) : -1, box: f ? Math.round(f.height) : -1, kind: t.getAttribute("data-talk-tray-tile"), remove: !!t.querySelector("[aria-label='첨부 삭제']") }; })()`);
    if (!tile) say("첨부 줄", ["사진을 골라도 입력창 위 첨부 줄에 칸이 없어요"]);
    else {
      if (Math.abs(tile.w - 48) > 1 || Math.abs(tile.h - 48) > 1 || !tile.remove || Math.abs(tile.left - 11) > 1 || Math.abs(tile.box - 111) > 2) say("첨부 줄", [`실측 12-21 과 달라요: 칸 ${tile.w}×${tile.h} · 왼 ${tile.left} · 상자 ${tile.box} · 지우기 ${tile.remove}`]);
      await check(page, "자율 채팅(첨부 줄)", width);
      if (shot) await shot("3-11-tray");
      await talkSay("이 사진 봐 주세요"); await talkSend();
      await page.waitForFunction(`!!document.querySelector("[data-talk-media-item] img")`, { timeout: 15000 }).catch(() => {});
      await page.waitForFunction(`!document.querySelector("[data-talk-typing]")`, { timeout: 20000 }).catch(() => {});
      await sleep(600);
      const shotBox = await page.evaluate(`(() => { const s = [...document.querySelectorAll("[data-talk-media-item]")].at(-1); if (!s) return null; const r = s.getBoundingClientRect(), c = getComputedStyle(s); return { w: r.width, h: r.height, border: c.borderTopWidth + " " + c.borderTopColor, img: !!s.querySelector("img"), tray: !!document.querySelector("[data-talk-tray-tile]") }; })()`);
      if (!shotBox) say("말풍선 안 사진", ["보낸 사진이 말풍선에 없어요"]);
      else {
        if (Math.abs(shotBox.w - 185) > 1 || Math.abs(shotBox.h - 150) > 1 || shotBox.border !== "1px rgba(0, 0, 0, 0.1)" || !shotBox.img) say("말풍선 안 사진", [`${shotBox.w}×${shotBox.h} · ${shotBox.border} · 그림 ${shotBox.img}`]);
        if (shotBox.tray) say("첨부 줄", ["보낸 뒤에도 첨부 줄이 남아 있어요"]);
        await check(page, "자율 채팅(말풍선 안 사진)", width);
        if (shot) await shot("12-11-photo-bubble");
        await page.evaluate(`[...document.querySelectorAll("[data-talk-media-item]")].at(-1).click()`); await sleep(600);
        const viewer = await page.evaluate(`(() => { const v = document.querySelector("[data-talk-viewer]"); if (!v) return null; const b = v.querySelector("[data-talk-viewer-strip] button")?.getBoundingClientRect(); return { bg: getComputedStyle(v).backgroundColor, w: b?.width, h: b?.height, img: !!v.querySelector("img") }; })()`);
        if (!viewer || viewer.bg !== "rgb(0, 0, 0)" || Math.abs((viewer.w ?? 0) - 42) > 1 || Math.abs((viewer.h ?? 0) - 49) > 1 || !viewer.img) say("그림 보기", [`그림 보기 화면이 실측과 달라요(${JSON.stringify(viewer)})`]);
        else { await check(page, "자율 채팅(그림 보기)", width); if (shot) await shot("12-11-viewer"); }
        await page.keyboard.press("Escape"); await sleep(300);
      }
    }
  }
  if (await page.$("[data-talk-attach]")) { await page.evaluate(`document.querySelector("[data-talk-attach]")?.previousElementSibling?.click()`); await sleep(300); }
  // ── 링크 미리보기: 그림 없음 · 그림 있음(그림은 화면이 바로 불러온다 — 시험 그림만 이 브라우저에서 답한다) · 내부로 풀리는 이름은 카드 없음
  const top = page.top;
  await top.setRequestInterception(true);
  const serve = request => { if (request.isInterceptResolutionHandled()) return; if (request.url().startsWith("https://link.preview.example/")) void request.respond({ status: 200, contentType: "image/png", body: Buffer.from(PNG, "base64") }); else void request.continue(); };
  top.on("request", serve);
  try {
    for (const [name, url, card] of [["링크 미리보기", "https://link.preview.example/page", true], ["링크 미리보기 · 그림", "https://link.preview.example/with-image", true], ["링크 미리보기 · 내부 주소", "https://inside.preview.example/admin", false]]) {
      await talkSay(`이 글 ${url} 재미있네요`); await talkSend();
      const shown = await page.waitForFunction(`(() => { const bubble = [...document.querySelectorAll("[data-talk-message=user]")].find(el => el.innerText.includes(${JSON.stringify(url)})); const next = bubble?.nextElementSibling; return next?.matches("[data-talk-link-preview]") && (!${JSON.stringify(url.includes("with-image"))} || next.querySelector("img")?.complete); })()`, { timeout: card ? 15000 : 6000 }).then(() => true).catch(() => false);
      await page.waitForFunction(`!document.querySelector("[data-talk-thinking][data-state=live]")`, { timeout: 20000 }).catch(() => {});
      await sleep(600);
      if (!card) { if (shown) say(name, ["사설 주소로 풀리는 이름인데 미리보기 카드가 그려졌어요"]); continue; }
      if (!shown) { say(name, ["주소를 보냈는데 미리보기 카드가 뜨지 않았어요"]); continue; }
      say(name, await page.evaluate(`${LINK}(${JSON.stringify(M)}, ${JSON.stringify(url)})`));
      await check(page, `자율 채팅(${name})`, width);
      if (shot) await shot(url.includes("with-image") ? "12-6-link-image" : "3-6-link");
    }
  } finally {
    top.off("request", serve);
    await top.setRequestInterception(false).catch(() => {});
  }
}
