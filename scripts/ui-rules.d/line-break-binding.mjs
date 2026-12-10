/*
 * 말풍선 · 비교 카드 줄은 여는 괄호로 끝나지 않고, '·' · ',' · ')' 로 시작하지 않는다 — 2026-12-10 손님 대화 점검 8차 3 · 4 · 14 · 17.
 *   저장된 글에는 줄바꿈이 없는데 화면에서 "생각인가요? (" / "혼자 운영하는 …" · "울산신용보증재단(" / "052-…" · "226,400원(" / "관납료 · …" · "· 집이나 방문 출장)".
 *   확인 화면 /dev/talk-cards?wrap=1 의 말풍선(대화와 같은 묶기 함수 lib/talk/line-breaks.ts) · 비교 카드 줄(components/talk-compare-card.tsx)을
 *   폭을 바꿔 가며(150 ~ 이 화면 폭, 3px 마다 — 320px 폰 말풍선 폭도 들어간다) Range 로 글자마다 줄을 나눠 줄 첫머리 · 끝 글자를 잰다.
 *   2026-12-10 점검 9차: WORD JOINER 만으로는 iOS WebKit 이 여는 괄호 뒤에서 줄을 바꿨다(이 검사의 크롬에서는 안 보였다). 그래서 엔진과 상관없는 구조도 본다 —
 *   그린 글의 여는 괄호는 모두 줄이 안 바뀌는 묶음(white-space: nowrap · data-nobreak) 안에 뒤 글자 하나 이상과 함께 있다.
 *   2026-12-10 점검 10차 14 · 17 · 22: 괄호 둘레만 묶자 WebKit 이 빈칸 없는 낱말 안('226,' / '400원(' · '4.72%' / '예요' · "'" / '어벤져스')에서 줄을 바꿨다 — 줄은 빈칸에서만 바뀐다:
 *     구조  숫자 · 괄호 · 따옴표 · 기호가 든 낱말(빈칸 · 줄이 안 바뀌는 빈칸으로 나눈)은 (그 낱말 폭이 상한 이하면) 한 묶음 안 · 묶음 폭은 표(data/talk/line-breaks.json maxRunEm)의 상한 이하(옆으로 넘침 없음)
 *     줄    폭을 바꿔 가며 잰 줄 첫머리가 앞 줄 끝 낱말의 조각이 아니다(빈칸 · 줄바꿈 뒤이거나 넓은 낱말을 나눈 <wbr> 자리) — 실제 화면의 가장 좁은 글 자리(191px)부터
 *   2026-12-10 점검 11차: 숫자 앞 짧은 말이 줄 끝에 홀로('신용평점' / '839점' · '월 결제' / '40,000원' · '(공과금' / '155,000원') · 날짜가 갈림('2027년 6월' / '30일(수)') —
 *     구조  짧은 말(여는 괄호 + 한글 1~4자, 앞이 빈칸 · 글 첫머리)과 바로 뒤 숫자로 시작하는 낱말 · 이어진 날짜 낱말은 (둘을 합친 폭이 상한 이하면) 같은 묶음 안.
 *           앞 낱말 끝에 붙은 '(짧은 말'은 여는 괄호 앞이 묶음 경계여도 된다(그 자리는 <wbr>)
 *   소스 쪽: scripts/rule-line-break-binding.test.ts
 */
import { readFileSync } from "node:fs";
const BREAKS = JSON.parse(readFileSync(new URL("../../data/talk/line-breaks.json", import.meta.url), "utf8"));

export default async function lineBreakBinding({ page, BASE, width, violations }) {
  const bad = (text) => violations.push(`${width}px · 줄바꿈 묶기 · ${text}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards?wrap=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  if (!(await page.waitForSelector("[data-wrap-fixture] [data-wrap-bubble]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards?wrap=1 에 줄바꿈 장면이 없어요"); return; }
  const found = await page.evaluate(([view, maxEm]) => {
    const targets = [...document.querySelectorAll("[data-wrap-bubble] [data-talk-bubble], [data-wrap-compare] [data-talk-compare-price], [data-wrap-compare] [data-talk-compare-item] span:not([data-nobreak]), [data-wrap-compare] p")];
    const out = [], checked = { targets: targets.length, widths: 0, words: 0, labels: 0 };
    /** 글 폭 어림 — lib/talk/line-breaks.ts widthEm 과 같은 값(코드가 묶을지 정한 기준 그대로 본다) */
    const widthEm = (text) => { let sum = 0; for (const char of text) { const code = char.codePointAt(0); if (char === "⁠" || code === 0xfe0f) continue; if (/[0-9]/.test(char)) sum += 0.62; else if (/[a-z]/.test(char)) sum += 0.66; else if (/[A-Z]/.test(char)) sum += 0.82; else if (char === "%") sum += 0.92; else if (/[ \u00a0\t]/.test(char)) sum += 0.27; else if (code < 0x2190 && !/[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(char)) sum += 0.45; else sum += 0.9; } return sum; };
    const SHORT = /^[([（「『【]?[가-힣]{1,4}$/, DATE = /^[([（]?\d{1,4}(?:년|월|일)/, NUMBER = /^[([（]?\d/;
    const SKIP = /[\s⁠ ]/;
    const blockCache = new Map();
    const blockOf = (node) => { if (blockCache.has(node)) return blockCache.get(node); let el = node.parentElement; while (el && getComputedStyle(el).display.startsWith("inline")) el = el.parentElement; blockCache.set(node, el); return el; };
    const wbrBefore = (node) => { for (let n = node; n && !n.hasAttribute?.("data-talk-bubble"); n = n.parentElement) { if (n.previousSibling) return n.previousSibling.nodeName === "WBR"; } return false; };
    /** 줄마다 보이는 글(빈칸 뺀) · 줄 첫머리가 앞 줄 끝 낱말의 조각인지(앞 글자와 사이에 빈칸 · 줄바꿈 · 블록 경계 · <wbr> 가 없다) */
    const linesOf = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), lines = [];
      let top = null, cur = "", fragment = null, prev = null;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i++) {
          const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
          const rect = [...range.getClientRects()].find((r) => r.width > 0 || r.height > 0);
          const char = node.data[i];
          if (char === "\n") { lines.push({ text: cur, fragment }); cur = ""; top = null; fragment = null; prev = { char, node }; continue; }
          if (rect && top !== null && rect.top > top + rect.height / 2) {
            lines.push({ text: cur, fragment }); cur = "";
            fragment = prev && !/[ \t\n]/.test(prev.char) && !/[ \t\n]/.test(char) && blockOf(prev.node) === blockOf(node) && !(i === 0 && wbrBefore(node)) ? `${prev.char}|${char}` : null;
          }
          if (rect) top = rect.top;
          cur += char;
          if (char !== "⁠") prev = { char, node };
        }
      }
      lines.push({ text: cur, fragment });
      return lines.map((line) => ({ ...line, text: [...line.text].filter((c) => !SKIP.test(c)).join("") })).filter((line) => line.text);
    };
    // 구조: 여는 괄호마다 nowrap 묶음 안 · 뒤 글자 하나 이상 같은 묶음 · 묶음 폭은 상한 이하 · 기호 든 낱말은 한 묶음
    for (const el of targets) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i++) {
          if (!"([（「『【".includes(node.data[i])) continue;
          const box = node.parentElement?.closest("[data-nobreak]");
          const tail = node.data.slice(i + 1).replace(/⁠/g, "");
          if (!box || getComputedStyle(box).whiteSpace !== "nowrap") out.push(`구조: 여는 괄호가 묶음 밖 '${node.data.slice(Math.max(0, i - 6), i + 4)}'`);
          else if (!/^\S/.test(tail)) out.push(`구조: 묶음이 여는 괄호로 끝남 '${box.textContent}'`);
        }
      }
      for (const box of el.querySelectorAll("[data-nobreak]")) {
        const size = parseFloat(getComputedStyle(box).fontSize);
        if (box.getBoundingClientRect().width > size * maxEm + 0.5) out.push(`구조: 묶음 폭이 상한(${maxEm}em)보다 넓음 '${box.textContent}'`);
      }
      // 낱말 묶음 검사는 boundText 로 그린 글만 — 카드 제목 · 'N개 항목'(코드가 쓴 짧은 글 · 묶음 없음)은 빼고, 묶음이 하나라도 있는 p(카드 한 줄)는 본다
      if (el.matches("[data-wrap-compare] p") && !el.querySelector("[data-nobreak]")) continue;
      const marks = [];
      const all = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      // 출처 칸(사이트 주소 — boundText 가 아닌 코드 글)은 빼고, 글 조각(블록 · 줄 경계)마다 낱말을 끊는다
      for (let node = all.nextNode(); node; node = all.nextNode()) {
        if (node.parentElement?.closest("[data-talk-compare-source]")) continue;
        if (blockOf(node) !== blockOf(marks.at(-1)?.node ?? node)) marks.push({ char: "\n", box: null, node, i: 0 });
        for (let i = 0; i < node.length; i++) marks.push({ char: node.data[i], box: node.parentElement?.closest("[data-nobreak]") ?? null, node, i });
      }
      let word = [];
      const words = [];
      const check = () => {
        if (word.length) words.push(word);
        const text = word.map((mark) => mark.char).join("").replace(/⁠/g, "");
        // 비교 카드 줄 번호(1️⃣ — 코드가 붙이는 그림 글자)는 빼고
        if (/^\d️?⃣$/.test(text)) { word = []; return; }
        if ([...text].length > 1 && /[^가-힣ㄱ-ㅎㅏ-ㅣA-Za-z ]/.test(text.replace(/[.?!…:;]+$/, ""))) {
          checked.words++;
          const range = document.createRange(); range.setStart(word[0].node, word[0].i); range.setEnd(word.at(-1).node, word.at(-1).i + 1);
          const size = parseFloat(getComputedStyle(word[0].node.parentElement).fontSize);
          const boxes = new Set(word.map((mark) => mark.box));
          // 11차: 끝의 '(짧은 말'이 뒤 숫자와 묶이면 여는 괄호 앞이 경계(그 자리는 <wbr>)
          const cut = word.findIndex((mark, k) => k > 0 && mark.box !== word[k - 1].box);
          const openerCut = cut > 0 && word.slice(0, cut).every((mark) => mark.box === word[0].box) && "([（「『【".includes(word[cut].char) && word.slice(cut).every((mark) => mark.box === word[cut].box) && word[cut].box && /^[([（「『【][가-힣]{1,4}$/.test(word.slice(cut).map((mark) => mark.char).join("").replace(/⁠/g, ""));
          if (range.getBoundingClientRect().width <= size * maxEm && (boxes.size !== 1 || !word[0].box) && !openerCut) out.push(`구조: 낱말이 한 묶음이 아님 '${text}'`);
        }
        word = [];
      };
      for (const mark of marks) { if (/[ \t\n\u00a0]/.test(mark.char)) { check(); words.push(mark.char); } else word.push(mark); }
      check();
      // 11차 구조: 짧은 말 + 빈칸 하나 + 숫자로 시작하는 낱말, 날짜 낱말 + 빈칸 하나 + 날짜 낱말 → 같은 묶음(합친 폭이 상한 이하일 때)
      const textOf = (marks) => marks.map((mark) => mark.char).join("").replace(/⁠/g, "");
      for (let k = 0; k + 2 < words.length; k++) {
        const left = words[k], gap = words[k + 1], right = words[k + 2];
        if (!Array.isArray(left) || Array.isArray(gap) || !/[ \u00a0]/.test(gap) || !Array.isArray(right) || !NUMBER.test(textOf(right))) continue;
        if (k > 0 && Array.isArray(words[k - 1])) continue;
        const l = textOf(left), r = textOf(right);
        // 앞 낱말 끝에 붙은 '(짧은 말' — 괄호 쪽만 본다
        const opener = left.findIndex((mark) => "([（「『【".includes(mark.char));
        const tail = opener > 0 && /^[([（「『【][가-힣]{1,4}$/.test(textOf(left.slice(opener))) ? left.slice(opener) : null;
        const label = tail ?? (SHORT.test(l) || (DATE.test(l) && DATE.test(r)) ? left : null);
        if (!label) continue;
        checked.labels++;
        // 합친 폭 — 숫자 쪽이 묶음 안이면 그 묶음 통째로(묶음은 한 덩어리로 움직인다) · 날짜 쪽 왼편도 묶음이면 그 묶음 통째로. 폭은 코드와 같은 어림(widthEm)
        const leftText = !tail && label.at(-1).box && DATE.test(l) ? label.at(-1).box.textContent : textOf(label);
        const rightText = right[0].box ? right[0].box.textContent : r;
        const together = label.at(-1).box && label.at(-1).box === right[0].box;
        if (!together && widthEm(`${leftText} ${rightText}`) <= maxEm) out.push(`구조: 짧은 말 · 날짜와 숫자가 다른 묶음 '${textOf(label)} ${r}'`);
      }
    }
    for (const el of targets) {
      const before = el.getAttribute("style") ?? "";
      for (let w = 150; w <= Math.min(view, 400) - 20; w += 3) {
        el.setAttribute("style", `${before};display:block;width:${w}px;max-width:none;white-space:pre-wrap;overflow:visible;text-overflow:clip`);
        checked.widths++;
        const lines = linesOf(el);
        lines.forEach(({ text: line, fragment }, k) => {
          if (/[([（「『【‘“]$/.test(line)) out.push(`${w}px 줄 끝 여는 괄호 · 따옴표: '${line.slice(-14)}' → '${(lines[k + 1]?.text ?? "").slice(0, 10)}'`);
          if (k > 0 && /^[·,，)\]）」』】]/.test(line)) out.push(`${w}px 줄 첫머리 '${line[0]}': '${line.slice(0, 14)}'`);
          if (k > 0 && fragment && w >= 190) out.push(`${w}px 낱말 가운데서 줄바꿈(${fragment}): '${lines[k - 1].text.slice(-10)}' / '${line.slice(0, 10)}'`);
        });
      }
      el.setAttribute("style", before);
    }
    return { out: [...new Set(out)], checked };
  }, [width, BREAKS.maxRunEm]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], checked: { targets: 0, widths: 0, words: 0, labels: 0 } }));
  if (found.checked.targets < 6) bad(`검사 못 함: 잴 글이 ${found.checked.targets}개`);
  if (found.checked.words < 20) bad(`검사 못 함: 잰 기호 든 낱말이 ${found.checked.words}개`);
  if (found.checked.labels < 10) bad(`검사 못 함: 잰 짧은 말 · 날짜 + 숫자가 ${found.checked.labels}개`);
  for (const line of found.out.slice(0, 12)) bad(line);
}
