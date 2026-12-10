/*
 * 말풍선 · 비교 카드 줄은 여는 괄호로 끝나지 않고, '·' · ',' · ')' 로 시작하지 않는다 — 2026-12-10 손님 대화 점검 8차 3 · 4 · 14 · 17.
 *   저장된 글에는 줄바꿈이 없는데 화면에서 "생각인가요? (" / "혼자 운영하는 …" · "울산신용보증재단(" / "052-…" · "226,400원(" / "관납료 · …" · "· 집이나 방문 출장)".
 *   확인 화면 /dev/talk-cards?wrap=1 의 말풍선(대화와 같은 묶기 함수 lib/talk/line-breaks.ts) · 비교 카드 줄(components/talk-compare-card.tsx)을
 *   폭을 바꿔 가며(150 ~ 이 화면 폭, 3px 마다 — 320px 폰 말풍선 폭도 들어간다) Range 로 글자마다 줄을 나눠 줄 첫머리 · 끝 글자를 잰다.
 *   2026-12-10 점검 9차: WORD JOINER 만으로는 iOS WebKit 이 여는 괄호 뒤에서 줄을 바꿨다(이 검사의 크롬에서는 안 보였다). 그래서 엔진과 상관없는 구조도 본다 —
 *   그린 글의 여는 괄호는 모두 줄이 안 바뀌는 묶음(white-space: nowrap · data-nobreak) 안에 뒤 글자 하나 이상과 함께 있다. 묶음은 12자 이하(320px 넘침 없음).
 *   소스 쪽: scripts/rule-line-break-binding.test.ts
 */
export default async function lineBreakBinding({ page, BASE, width, violations }) {
  const bad = (text) => violations.push(`${width}px · 줄바꿈 묶기 · ${text}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards?wrap=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  if (!(await page.waitForSelector("[data-wrap-fixture] [data-wrap-bubble]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards?wrap=1 에 줄바꿈 장면이 없어요"); return; }
  const found = await page.evaluate((view) => {
    const targets = [...document.querySelectorAll("[data-wrap-bubble] [data-talk-bubble], [data-wrap-compare] [data-talk-compare-price], [data-wrap-compare] [data-talk-compare-item] span:not([data-nobreak]), [data-wrap-compare] p")];
    const out = [], checked = { targets: targets.length, widths: 0 };
    const SKIP = /[\s⁠ ]/;
    const linesOf = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), lines = [];
      let top = null, cur = "";
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i++) {
          const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
          const rect = [...range.getClientRects()].find((r) => r.width > 0 || r.height > 0);
          const char = node.data[i];
          if (char === "\n") { lines.push(cur); cur = ""; top = null; continue; }
          if (rect && top !== null && rect.top > top + rect.height / 2) { lines.push(cur); cur = ""; }
          if (rect) top = rect.top;
          cur += char;
        }
      }
      lines.push(cur);
      return lines.map((line) => [...line].filter((c) => !SKIP.test(c)).join("")).filter(Boolean);
    };
    // 구조: 여는 괄호마다 nowrap 묶음 안 · 뒤 글자 하나 이상 같은 묶음 · 묶음 길이 12자 이하
    for (const el of targets) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i++) {
          if (!"([（「『【".includes(node.data[i])) continue;
          const box = node.parentElement?.closest("[data-nobreak]");
          const tail = node.data.slice(i + 1).replace(/\u2060/g, "");
          if (!box || getComputedStyle(box).whiteSpace !== "nowrap") out.push(`구조: 여는 괄호가 묶음 밖 '${node.data.slice(Math.max(0, i - 6), i + 4)}'`);
          else if (!/^\S/.test(tail)) out.push(`구조: 묶음이 여는 괄호로 끝남 '${box.textContent}'`);
        }
      }
      for (const box of el.querySelectorAll("[data-nobreak]")) if ([...box.textContent.replace(/\u2060/g, "")].length > 12) out.push(`구조: 묶음이 12자보다 김 '${box.textContent}'`);
    }
    for (const el of targets) {
      const before = el.getAttribute("style") ?? "";
      for (let w = 150; w <= Math.min(view, 400) - 20; w += 3) {
        el.setAttribute("style", `${before};display:block;width:${w}px;max-width:none;white-space:pre-wrap;overflow:visible;text-overflow:clip`);
        checked.widths++;
        const lines = linesOf(el);
        lines.forEach((line, k) => {
          if (/[([（「『【]$/.test(line)) out.push(`${w}px 줄 끝 여는 괄호: '${line.slice(-14)}' → '${(lines[k + 1] ?? "").slice(0, 10)}'`);
          if (k > 0 && /^[·,，)\]）」』】]/.test(line)) out.push(`${w}px 줄 첫머리 '${line[0]}': '${line.slice(0, 14)}'`);
        });
      }
      el.setAttribute("style", before);
    }
    return { out: [...new Set(out)], checked };
  }, width).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], checked: { targets: 0, widths: 0 } }));
  if (found.checked.targets < 6) bad(`검사 못 함: 잴 글이 ${found.checked.targets}개`);
  for (const line of found.out.slice(0, 12)) bad(line);
}
