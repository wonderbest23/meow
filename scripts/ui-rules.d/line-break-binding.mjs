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
 *   2026-12-10 점검 12 · 13차: '… · 월' / '결제 40,000원' · '세' / '곳이 같아요.' · '<프레디의' / '피자가게 2>' · '(관납료' / '포함)' · ' 이하)이'(빈칸으로 시작하는 줄) · 픽 이유 '…가장' / '많아요(9개)' —
 *     구조  셈 말(표 numberWords) + 세는 말(표 counters)은 같은 묶음 · 짧은 말 둘 + 숫자 낱말은 (합친 폭이 상한 이하면) 같은 묶음 · 꺾쇠 제목 · 짧은 괄호 무리(표 groups)는
 *           (그 폭이 상한 이하면) 여는 글자부터 닫는 글자까지 한 묶음 · 묶음 바로 뒤 빈칸은 data-gap 조각(white-space: normal) · 픽 이유의 마지막 두 낱말은 같은 묶음
 *     줄    폭을 바꿔 가며 잰 줄이 빈칸(폭 있는)으로 시작하지 않는다
 *   2026-12-10 점검 14차 5 · 17 · 22: '7천만' / '원(5년)이에요.' · '‘어벤져스:' / '둠스데이’가' · '/ 세금계산서를 발행해요'(가름 글자로 시작하는 줄) —
 *     구조  숫자 낱말 + 빈칸 + 단위로 시작하는 낱말(표 units)은 (숫자 + 단위의 폭이 상한 이하면) 단위까지 같은 묶음 · 따옴표 제목(표 groups — 여닫는 글자가 같은 '는 낱말 첫머리 것만 여는 글자)도 무리
 *     줄    폭을 바꿔 가며 잰 줄이 '/' 로 시작하지 않는다('·' · ',' 와 같다)
 *   소스 쪽: scripts/rule-line-break-binding.test.ts
 */
import { readFileSync } from "node:fs";
import { appValues } from "../ui-rules-app-value.mjs";
const BREAKS = JSON.parse(readFileSync(new URL("../../data/talk/line-breaks.json", import.meta.url), "utf8"));
/** 줄 이름 끝 무리 + 작은 표 한 줄 폭(lib/talk/line-breaks.ts TAG_LINE_EM) */
//   앱이 내보낸 값 그대로(글로 읽지 않는다 — scripts/ui-rules-app-value.mjs · scripts/rule-key-values.test.ts 9). 못 읽으면 NaN → 아래 '검사 못 함'
export const TAG_LINE_EM = (() => { try { return Number(appValues("lib/talk/line-breaks.ts", ["TAG_LINE_EM"]).TAG_LINE_EM); } catch { return NaN; } })();

export default async function lineBreakBinding({ page, BASE, width, violations }) {
  const bad = (text) => violations.push(`${width}px · 줄바꿈 묶기 · ${text}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards?wrap=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  if (!(await page.waitForSelector("[data-wrap-fixture] [data-wrap-bubble]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards?wrap=1 에 줄바꿈 장면이 없어요"); return; }
  if (!(TAG_LINE_EM > 0)) { bad("검사 못 함: TAG_LINE_EM 을 못 읽음"); return; }
  const found = await page.evaluate(([view, maxEm, numberWords, counters, groups, units, tagLineEm]) => {
    const targets = [...document.querySelectorAll("[data-wrap-bubble] [data-talk-bubble], [data-wrap-compare] [data-talk-compare-price], [data-wrap-compare] [data-talk-compare-item] span:not([data-nobreak]):not([data-gap]), [data-wrap-compare] p")];
    const out = [], checked = { targets: targets.length, widths: 0, words: 0, labels: 0, counters: 0, groups: 0, pairs: 0, gaps: 0, picks: 0, units: 0 };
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
      let top = null, cur = "", fragment = null, prev = null, lead = false;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i++) {
          const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
          const rect = [...range.getClientRects()].find((r) => r.width > 0 || r.height > 0);
          const char = node.data[i];
          if (char === "\n") { lines.push({ text: cur, fragment, lead }); cur = ""; top = null; fragment = null; lead = false; prev = { char, node }; continue; }
          if (rect && top !== null && rect.top > top + rect.height / 2) {
            lines.push({ text: cur, fragment, lead }); cur = "";
            // 12차 17: 줄이 폭 있는 빈칸으로 시작한다(' 이하)이')
            lead = /[ \u00a0]/.test(char) && rect.width > 0.5;
            fragment = prev && !/[ \t\n]/.test(prev.char) && !/[ \t\n]/.test(char) && blockOf(prev.node) === blockOf(node) && !(i === 0 && wbrBefore(node)) ? `${prev.char}|${char}` : null;
          }
          if (rect) top = rect.top;
          cur += char;
          if (char !== "⁠") prev = { char, node };
        }
      }
      lines.push({ text: cur, fragment, lead });
      return lines.map((line) => ({ ...line, text: [...line.text].filter((c) => !SKIP.test(c)).join("") })).filter((line) => line.text);
    };
    // 구조: 여는 괄호마다 nowrap 묶음 안 · 뒤 글자 하나 이상 같은 묶음 · 묶음 폭은 상한 이하 · 기호 든 낱말은 한 묶음
    for (const el of targets) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i++) {
          if (!"([（「『【".includes(node.data[i])) continue;
          const box = node.parentElement?.closest("[data-nobreak]");
          // 괄호 뒤 글 = 같은 묶음 안 그 뒤 글 전부 — 묶음 안 굵은 조각(집중 값 <b data-key-value> · 2026-12-12)이 글 조각을 나눠도 같은 묶음의 글로 본다
          let tail = node.data.slice(i + 1).replace(/⁠/g, "");
          if (box && !tail) { const rest = document.createRange(); rest.setStart(node, i + 1); rest.setEnd(box, box.childNodes.length); tail = rest.toString().replace(/⁠/g, ""); }
          if (!box || getComputedStyle(box).whiteSpace !== "nowrap") out.push(`구조: 여는 괄호가 묶음 밖 '${node.data.slice(Math.max(0, i - 6), i + 4)}'`);
          else if (!/^\S/.test(tail)) out.push(`구조: 묶음이 여는 괄호로 끝남 '${box.textContent}'`);
        }
      }
      for (const box of el.querySelectorAll("[data-nobreak]")) {
        const size = parseFloat(getComputedStyle(box).fontSize);
        // 뺌 하나(2026-12-11 사장님 375 화면 '…(김광택' / '세무사) [픽]'): 줄 이름 끝 괄호 무리 + 작은 표(픽 알약 · 서명 상태) 묶음은 한 줄 폭 TAG_LINE_EM 까지 — 무리를 안에서 가르지 않게.
        // 표가 없는 묶음은 모두 그대로 maxEm(아래 시험 rule-line-break-binding 7 · rule-card-text-plain 12 가 나머지가 그대로 도는지 본다)
        const limit = box.querySelector("[data-talk-compare-pick],[data-sign-tag]") ? tagLineEm : maxEm;
        if (box.getBoundingClientRect().width > size * limit + 0.5) out.push(`구조: 묶음 폭이 상한(${limit}em)보다 넓음 '${box.textContent}'`);
      }
      // 낱말 묶음 검사는 boundText 로 그린 글만 — 카드 제목 · 'N개 항목'(코드가 쓴 짧은 글 · 묶음 없음)은 빼고, 묶음이 하나라도 있는 p(카드 한 줄)는 본다
      if (el.matches("[data-wrap-compare] p") && !el.querySelector("[data-nobreak]")) continue;
      const marks = [];
      const all = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      // 출처 칸(사이트 주소)과 '후기 N개'(boundText 가 아닌 코드 글)는 빼고, 글 조각(블록 · 줄 경계)마다 낱말을 끊는다
      for (let node = all.nextNode(); node; node = all.nextNode()) {
        if (node.parentElement?.closest("[data-talk-compare-source], [data-talk-compare-reviews]")) continue;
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
          const openerCut = cut > 0 && word.slice(0, cut).every((mark) => mark.box === word[0].box) && "([（「『【".includes(word[cut].char) && word.slice(cut).every((mark) => mark.box === word[cut].box) && word[cut].box && (/^[([（「『【][가-힣]{1,4}$/.test(word.slice(cut).map((mark) => mark.char).join("").replace(/⁠/g, "")) || /^\(.*\)/.test(word[cut].box.textContent.replace(/⁠/g, "")));
          // 12 · 13차: 또는 뒤 묶음이 짝 닫는 괄호까지 든 괄호 무리 통째('7천만 원' | '(5년, 거치 2년)이고' — 여는 괄호 앞은 <wbr>)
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
      // 12 · 13차 구조 — 셈 말 + 세는 말 · 짧은 말 둘 + 숫자 낱말(숫자 쪽은 여는 괄호 앞까지)
      for (let k = 0; k + 2 < words.length; k++) {
        const left = words[k], gap = words[k + 1], right = words[k + 2];
        if (!Array.isArray(left) || Array.isArray(gap) || !/[ \u00a0]/.test(gap) || !Array.isArray(right) || (k > 0 && Array.isArray(words[k - 1]))) continue;
        const l = textOf(left), r = textOf(right);
        if (numberWords.includes(l) && counters.some((name) => r.startsWith(name) && [...r.slice(name.length)].filter((c) => /[가-힣]/.test(c)).length <= 3 && !/[A-Za-z0-9]/.test(r.slice(name.length)))) {
          checked.counters++;
          if (!left[0].box || left.at(-1).box !== right[0].box) out.push(`구조: 셈 말과 세는 말이 다른 묶음 '${l} ${r}'`);
        }
        const gap2 = words[k + 3], num = words[k + 4];
        if (/^[([（「『【]?[가-힣]{1,4}$/.test(l) && /^[가-힣]{1,4}$/.test(r) && typeof gap2 === "string" && /[ \u00a0]/.test(gap2) && Array.isArray(num) && /^[([（]?\d/.test(textOf(num))) {
          const opener = num.findIndex((mark, index) => index > 0 && "([（".includes(mark.char));
          const head = opener > 0 ? num.slice(0, opener) : num;
          const headBox = head[0].box;
          if (!headBox || head.some((mark) => mark.box !== headBox)) continue;
          checked.pairs++;
          const headText = headBox.textContent.replace(/⁠/g, "");
          const whole = `${l} ${r} ${textOf(head)}`;
          if ((left[0].box !== headBox || right[0].box !== headBox) && widthEm(whole) <= maxEm && headText.replace(/\u00a0/g, " ").endsWith(textOf(head))) out.push(`구조: 짧은 말 둘과 숫자가 다른 묶음 '${whole}'`);
        }
      }
      // 14차 17 구조 — 숫자 낱말 + 빈칸 + 단위로 시작하는 낱말: 단위 글자까지 같은 묶음(뒤 괄호 무리는 다음 묶음이어도 된다 — 그 자리는 <wbr>)
      for (let k = 0; k + 2 < words.length; k++) {
        const left = words[k], gap = words[k + 1], right = words[k + 2];
        if (!Array.isArray(left) || Array.isArray(gap) || !/[ \u00a0]/.test(gap) || !Array.isArray(right)) continue;
        const l = textOf(left), r = textOf(right);
        if (!/\d/.test(l) || !/\d[\d,.]*[십백천만억조]*$/.test(l)) continue;
        const unit = units.filter((name) => !name.includes(" ")).sort((a, b) => b.length - a.length).find((name) => r.startsWith(name));
        if (!unit) continue;
        const after = r.slice(unit.length).replace(/[([（][^()（）]*[)）]/g, "");
        if (/[A-Za-z]/.test(after) || [...after].filter((c) => /[가-힣]/.test(c)).length > 3) continue;
        if (widthEm(`${l} ${unit}`) > maxEm) continue;
        checked.units++;
        const unitMarks = right.filter((mark) => mark.char !== "⁠").slice(0, [...unit].length);
        if (!left.at(-1).box || unitMarks.some((mark) => mark.box !== left.at(-1).box)) out.push(`구조: 숫자와 단위가 다른 묶음 '${l} ${r}'`);
      }
      // 12차 구조 — 꺾쇠 제목 · 짧은 괄호 무리(표 groups): 여는 글자부터 짝 닫는 글자까지(빈칸 하나씩 maxWords 낱말 이하 · 폭이 상한 이하)는 한 묶음
      const flat = marks.filter((mark) => mark.char !== "⁠");
      for (let i = 0; i < flat.length; i++) {
        const group = groups.find((item) => item.open === flat[i].char);
        if (!group) continue;
        // 14차: 여닫는 글자가 같은 따옴표는 낱말 첫머리(앞이 빈칸 · 줄 첫머리 · 여는 괄호)의 것만 여는 글자
        if (group.open === group.close && i > 0 && !/[ \u00a0\n([（「『【]/.test(flat[i - 1].char)) continue;
        let j = i + 1, spaces = 0;
        while (j < flat.length && flat[j].char !== group.close && flat[j].char !== group.open && flat[j].char !== "\n") { if (/[ \u00a0]/.test(flat[j].char)) spaces++; j++; }
        if (j >= flat.length || flat[j].char !== group.close || spaces === 0 || spaces + 1 > group.maxWords) continue;
        // 닫는 글자 뒤 조사까지(다음 빈칸 앞) — 코드는 닫는 글자가 든 낱말 통째를 묶는다
        let end = j;
        while (end + 1 < flat.length && !/[ \u00a0\n]/.test(flat[end + 1].char)) end++;
        const text = flat.slice(i, end + 1).map((mark) => mark.char).join("");
        if (widthEm(text) > maxEm) continue;
        checked.groups++;
        const box = flat[i].box;
        // 뺌 하나(2026-12-11): 줄 이름 끝 무리 + 작은 표(픽 알약 · 서명 상태)가 폭 상한을 넘으면 무리의 마지막 빈칸에서 한 번 갈라 끝 낱말을 표와 묶는다(lib/talk/line-breaks.ts tagTailRuns) — 표만 홀로 줄을 차지하지 않게. 표가 같은 줄인지는 card-text-plain · trusted-pick 장면이 잰다
        const tagSplit = flat[j].box?.querySelector?.("[data-talk-compare-pick],[data-sign-tag]") && flat.slice(i, j + 1).every((mark) => mark.box === box || mark.box === flat[j].box || /[ \u00a0]/.test(mark.char));
        if (!tagSplit && (!box || flat.slice(i, j + 1).some((mark) => mark.box !== box))) out.push(`구조: 무리가 한 묶음이 아님 '${text}'`);
      }
    }
    // 12차 17 구조: 묶음 바로 뒤 빈칸은 data-gap 조각(white-space: normal) — 묶음 바로 뒤 글 조각이 빈칸으로 시작하지 않는다
    for (const box of document.querySelectorAll("[data-wrap-fixture] [data-nobreak]")) {
      const next = box.nextSibling;
      if (next?.nodeType === Node.TEXT_NODE && /^[ \u00a0]/.test(next.data)) out.push(`구조: 묶음 뒤 빈칸이 사이 빈칸 조각 밖 '${box.textContent}|${next.data.slice(0, 6)}'`);
      if (next?.nodeType === Node.ELEMENT_NODE && next.hasAttribute("data-gap")) { checked.gaps++; if (getComputedStyle(next).whiteSpace !== "normal") out.push(`구조: 사이 빈칸이 white-space: normal 이 아님 '${box.textContent}'`); }
      // 15차 18 구조: 묶음 바로 앞 빈칸도 data-gap 조각 — 그냥 글 조각이 빈칸으로 끝나고 바로 뒤가 묶음이면 iOS WebKit 에서 그 빈칸이 다음 줄 첫머리에 남았다(' 포함, 공과금 155,000원')
      const prev = box.previousSibling;
      if (prev?.nodeType === Node.TEXT_NODE && /[  ]$/.test(prev.data) && !/\n[  ]*$/.test(prev.data)) out.push(`구조: 묶음 앞 빈칸이 사이 빈칸 조각 밖 '${prev.data.slice(-6)}|${box.textContent}'`);
    }
    // 13차 7 → 2026-12-11 사장님 결정: 픽 이유 글은 카드에 없고 알약이 줄 이름 끝 — 알약은 이름 끝 낱말과 같은 줄이 안 바뀌는 묶음(알약만 홀로 다음 줄에 서지 않게)
    for (const pick of document.querySelectorAll("[data-wrap-compare] [data-talk-compare-pick]")) {
      checked.picks++;
      const keep = pick.parentElement?.closest("[data-nobreak]"), name = pick.closest("[data-talk-compare-name]");
      const word = (keep?.textContent ?? "").replace(pick.textContent ?? "", "").replace(/\u2060/g, "").trim();
      if (!name || !keep || !word) out.push(`구조: 픽 알약이 이름 끝 낱말과 한 묶음이 아님 '${(name ?? pick.parentElement)?.textContent?.trim()}'`);
    }
    for (const el of targets) {
      const before = el.getAttribute("style") ?? "";
      for (let w = 150; w <= Math.min(view, 400) - 20; w += 3) {
        el.setAttribute("style", `${before};display:block;width:${w}px;max-width:none;white-space:pre-wrap;overflow:visible;text-overflow:clip`);
        checked.widths++;
        const lines = linesOf(el);
        lines.forEach(({ text: line, fragment }, k) => {
          if (/[([（「『【‘“]$/.test(line)) out.push(`${w}px 줄 끝 여는 괄호 · 따옴표: '${line.slice(-14)}' → '${(lines[k + 1]?.text ?? "").slice(0, 10)}'`);
          if (k > 0 && /^[·,，/)\]）」』】]/.test(line)) out.push(`${w}px 줄 첫머리 '${line[0]}': '${line.slice(0, 14)}'`);
          if (k > 0 && fragment && w >= 190) out.push(`${w}px 낱말 가운데서 줄바꿈(${fragment}): '${lines[k - 1].text.slice(-10)}' / '${line.slice(0, 10)}'`);
          if (k > 0 && lines[k].lead) out.push(`${w}px 빈칸으로 시작하는 줄: '${line.slice(0, 12)}'`);
        });
      }
      el.setAttribute("style", before);
    }
    return { out: [...new Set(out)], checked };
  }, [width, BREAKS.maxRunEm, BREAKS.numberWords, BREAKS.counters, BREAKS.groups, BREAKS.units, TAG_LINE_EM]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], checked: { targets: 0, widths: 0, words: 0, labels: 0, counters: 0, groups: 0, pairs: 0, gaps: 0, picks: 0, units: 0 } }));
  if (found.checked.targets < 6) bad(`검사 못 함: 잴 글이 ${found.checked.targets}개`);
  if (found.checked.words < 20) bad(`검사 못 함: 잰 기호 든 낱말이 ${found.checked.words}개`);
  if (found.checked.labels < 10) bad(`검사 못 함: 잰 짧은 말 · 날짜 + 숫자가 ${found.checked.labels}개`);
  if (found.checked.counters < 2 || found.checked.groups < 6 || found.checked.pairs < 2 || found.checked.gaps < 10 || found.checked.picks < 1) bad(`검사 못 함: 셈 말 ${found.checked.counters} · 무리 ${found.checked.groups} · 짧은 말 둘 ${found.checked.pairs} · 사이 빈칸 ${found.checked.gaps} · 픽 ${found.checked.picks}`);
  if (found.checked.units < 6) bad(`검사 못 함: 잰 숫자 + 단위가 ${found.checked.units}개`);
  for (const line of found.out.slice(0, 12)) bad(line);
}
