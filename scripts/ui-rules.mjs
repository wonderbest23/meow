#!/usr/bin/env node
/*
 * 규칙 시험 ②③ — 화면 규칙(2026-12-02 사장님: "애초에 규칙을 걸면 생기지 않는 문제").
 *   ② 입력칸 글씨는 바탕과 대비가 4.5:1 이상(홈 검은 화면에서 쓴 글이 검게 보였다, #529)
 *   ③ 휴대폰 375px에서 옆으로 넘치는 것이 없다(휴대폰 '이렇게 알아들었어요' 줄이 화면 밖으로, #525)
 *   ④ (비움) 자율 채팅을 기존 채팅과 같은 생김새로 맞추던 규칙 — 2026-12-04 사장님 지시("추측으로 구현하면 절대 안 돼")로 ⑨ 실측 규칙이 대신한다.
 *   ⑤ 휴대폰 틀(2026-12-04 사장님: "PC버전 다 없애고 … 모바일로 그냥 가자") — 1440px(PC)에서 손님 화면은 맨 위 문서가 틀만 그리고 그 안의 내용 폭이 휴대폰 폭(430px 이하)이며
 *      가로 넘침이 없고, 바깥 주소창이 안쪽 주소와 같다. 375px(휴대폰)에는 틀 · iframe 이 없다. /admin 은 틀이 없다. 다른 출처가 우리 화면을 iframe 에 넣으면 거절된다.
 *      카카오 로그인 단추는 맨 위 창에서 이동한다. 그래서 1440px 의 ②③⑨ 는 '틀 안 430px' 화면을 본다(lib/client/phone-frame.ts · scripts/phone-frame.test.ts).
 *   ⑥ 첫 대화 전 AI 국외 이전 동의 카드(2026-12-04) — 첫 말을 보내면 AI 로 가기 전에 카드가 뜨고, 그동안 AI 길 요청은 나가지 않는다. 375px 넘침 없음.
 *      받는 곳 · 나라 · 항목이 보인다. [동의하지 않음]을 눌러도 화면이 깨지지 않는다(입력창이 남는다). 철회하면 다시 묻는다(scripts/ai-transfer-consent.test.ts 의 화면 쪽).
 *   ⑦ 첫 화면(2026-12-04 참고 사이트 구조) — 바닥글 법정 표기가 펼쳐져 다 보이고, 본문 링크는 열리는 화면 · 있는 구간으로만 가며, 틀 없이 연 1440px 넓은 화면도 넘침이 없다.
 *      배경 값 그대로 · 링크 경로 파일은 scripts/home-landing-rules.test.ts(신뢰성 시험)가 본다.
 *   ⑧ 대화 입구(2026-12-04 사장님: "대화 기능도 API는 다 추가해 놓고 왜 없냐") — 운영자는 /plan 을 처음 열면 대화로 가고 휴대폰 프로필 시트 첫 줄이 '대화', 손님은 /plan · 시트가 그대로(scripts/talk-entry.test.ts 의 화면 쪽).
 *   ⑨ 자율 채팅(/plan/talk) · 둘러보기 · 내 설정의 틀과 대화 부품은 참고 앱 실측값 그대로(표는 lib/talk/measured.json):
 *      아래 탭 줄 54 · 아이콘만 · 3칸(고른 칸 #000 / 나머지 #B2B2B2) · 머리줄 44 원 · 로고 원 54 · 새 대화 단추 없음 · AI 말풍선 #F4F4F4 r20 최대 = 화면 − 54 ·
 *      손님 말풍선 그림자 없음 · 입력창 48 알약 #EAEAEA · 보내기 원 35 은 글이 있을 때만 보낸다 · 대화 안 진행 카드 · '끝났어요' 줄 · [화면 보기] 없음 ·
 *      보내기 실패(연결 끊김)에 [다시 보내기] 없이 회색 띠 + '전송 안 됨', 연결되면 저절로 보낸다 · 첫 대화는 인사 → 할 수 있는 일 → 자율 단계 선택지(칩 없음).
 *      '대화' 입구는 한 화면에 한 벌 — 대화 틀(탭 줄 · ☰ 서랍)에는 기존 메뉴(프로필 시트 단추 · 왼쪽 메뉴)가 없고, 기존 화면에서는 ⑧ 의 프로필 시트 줄이 입구다.
 *      375px 에 더해 412px(참고 앱과 같은 폭)에서도 넘침을 본다.
 *   ⑫ 아래 탭 줄 5칸(2026-12-04 21시 사장님: "… 구조 하단바도 그렇고 다 가져와") — 대화 · 둘러보기 · 사람 · 보관함 · 나 순서 · 칸 72 × 5 가운데 · 지금 화면 칸만 검정(⑨ 의 탭 검사가 다섯 화면 모두에서).
 *   ⑬ 사람(/plan/people) · 보관함(/plan/files) 화면은 참고 앱 실측값 그대로(lib/talk/measured.json people · files · createSheet — 소스 쪽은 scripts/five-tabs-measured.test.ts):
 *      사람   회색 바탕 #F7F7F7 · 제목 22 · 검색 알약 46 #EDEDED · 흰 카드 r21 · 묶음 머리 48(접으면 줄이 숨는다) · 사람 줄 56 · 얼굴 40 · 빈 상태 검정 알약 [직원 연결] = /plan/talk?ask=staff
 *             사람을 더하면 그 묶음에 줄이 생기고 새로 열어도 남는다(이 기기 저장) · 검색이 걸러진다 · 지울 수 있다
 *      보관함 흰 바탕 · 나눔 단추 42(#F3F3F3) · 고른 칸 흰 34 · [미디어]를 누르면 바뀐다 · + 원 44(오른쪽 16 · 탭 줄 위 15) → 만들기 시트 3줄(88 · 타일 48) = 대화 초안 주소(?ask=)
 *      둘 다 375 · 412px 넘침 없음.
 * 주요 화면: 홈(로그인 전) → 대화(첫 말 · 질문 · 질문 도중 실행 부탁) → 사업 방향 → 결제 화면 → 실행판 · 앱 · 서비스 연결 · 준비 화면 · 사무실 주소 찾기(/plan/agent) → 자율 채팅(/plan/talk). 375px · 1440px 둘 다.
 * 합성 미리보기(가짜 AI · 메모리 DB)에 붙어 돈다. 운영과 같은 빌드로 볼 것: bash scripts/preview/build.sh && bash scripts/preview/start.sh 60207
 *   node scripts/ui-rules.mjs http://127.0.0.1:60207     (CHROME_PATH 로 크롬 위치를 바꿀 수 있다)
 * 위반이 하나라도 있으면 목록을 보이고 1로 끝난다(PR 검사가 막힌다).
 */
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = (process.argv[2] || "http://127.0.0.1:60207").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const violations = [];
const seenScreens = [];

/* 화면 안에서 도는 검사 — 입력칸 대비와 넘침 */
const CHECK = W => `((W) => {
  const out = [];
  const parse = c => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  // 바탕색: 자신부터 위로 올라가며 반투명 바탕을 겹친다. 영상 · 그림 바탕을 만나면 어두운 바탕(검정)으로 본다(홈 우주 영상)
  const background = el => {
    const layers = [];
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const cs = getComputedStyle(node), bg = parse(cs.backgroundColor);
      if (bg && bg.a > 0) { layers.push(bg); if (bg.a >= 1) break; }
      if (cs.backgroundImage !== "none" && !/gradient/.test(cs.backgroundImage)) { layers.push({ r: 0, g: 0, b: 0, a: 1 }); break; }
      const behindVideo = node.parentElement && [...node.parentElement.children].some(child => child.tagName === "VIDEO" && child !== node && child.getBoundingClientRect().width > 0);
      if (behindVideo) { layers.push({ r: 0, g: 0, b: 0, a: 1 }); break; }
    }
    let color = { r: 255, g: 255, b: 255, a: 1 };
    for (const layer of layers.reverse()) color = blend(layer, color);
    return color;
  };
  for (const el of document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, [contenteditable=true]")) {
    const rect = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (rect.width < 4 || rect.height < 4 || cs.visibility === "hidden" || +cs.opacity === 0 || rect.bottom < 0 || rect.top > innerHeight * 3) continue;
    const fg = parse(cs.webkitTextFillColor && cs.webkitTextFillColor !== "rgba(0, 0, 0, 0)" ? cs.webkitTextFillColor : cs.color);
    if (!fg || fg.a === 0) continue;
    const bg = background(el), text = blend(fg, bg);
    const [hi, lo] = [lum(text), lum(bg)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05);
    if (ratio < 4.5) out.push({ rule: "대비", what: (el.getAttribute("aria-label") || el.id || el.placeholder || el.tagName).slice(0, 40), detail: "글씨 " + cs.color + " · 바탕 rgb(" + [bg.r, bg.g, bg.b].map(Math.round).join(",") + ") · " + ratio.toFixed(2) + ":1" });
  }
  if (W <= 440) {
    // 휴대폰은 내용이 넘치면 화면을 축소해 폭이 늘어난다 — 설정한 폭(W)을 기준으로 본다
    const docWidth = Math.max(document.scrollingElement.scrollWidth, innerWidth);
    if (docWidth > W + 1) out.push({ rule: "넘침", what: "화면 전체", detail: "가로 " + docWidth + "px > " + W + "px(화면이 축소돼 보여요)" });
    // 화면 밖으로 삐져나간 글 · 단추 — 가로로 잘라 주는 조상(overflow hidden · auto · scroll · clip)이 없을 때만, 숨겨 둔 서랍(transform · 화면 밖 시작)은 뺀다
    for (const el of document.querySelectorAll("body *")) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.right <= W + 1 || rect.left >= W) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || +cs.opacity === 0 || cs.position === "fixed" && rect.left > W * 0.5) continue;
      // 글이 직접 들어 있는 것 · 단추 · 링크 · 입력칸만 본다(꾸밈 배경 · 영상은 잘려도 괜찮다)
      const ownText = [...el.childNodes].some(node => node.nodeType === 3 && node.textContent.trim());
      if (!ownText && !["BUTTON", "A", "INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) continue;
      // 가로로 밀어 보는 줄(overflow-x auto · scroll)과 화면 밖에 숨겨 둔 서랍만 뺀다 — hidden · clip 으로 잘려 안 보이는 글은 위반이다(#525 가 그랬다)
      let excused = false;
      for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
        const ncs = getComputedStyle(node);
        if (/(auto|scroll)/.test(ncs.overflowX) && node !== document.body) { excused = true; break; }
        if ((ncs.transform !== "none" || ncs.position === "fixed") && node.getBoundingClientRect().left >= W - 1) { excused = true; break; }
        if (ncs.visibility === "hidden" || ncs.display === "none" || node.hidden || node.getAttribute("aria-hidden") === "true" && ncs.opacity === "0") { excused = true; break; }
      }
      if (excused) continue;
      const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).replace(/\\s+/g, " ").trim().slice(0, 40);
      if (out.some(o => o.rule === "넘침" && label && o.what.includes(label.slice(0, 15)))) continue;
      out.push({ rule: "넘침", what: label, detail: "오른쪽 끝 " + Math.round(rect.right) + "px > " + W + "px (" + (typeof el.className === "string" ? el.className.split(" ")[0] : el.tagName) + ")" });
      if (out.filter(o => o.rule === "넘침").length > 8) break;
    }
  }
  return out;
})(${W})`;

/* 규칙 ⑤ — 손님 화면이 실제로 도는 곳: 휴대폰 틀이 있으면 그 안(iframe), 없으면 맨 위 문서 */
const PHONE_FRAME = "oneul-phone", PHONE_WIDTH = 430, WIDE = 700;
const viewOf = top => top.frames().find(frame => frame.name() === PHONE_FRAME) ?? top.mainFrame();
// 화면 안을 보는 것은 모두 틀 안으로 — waitForFunction 도(빠지면 넓은 화면에서 바깥 틀을 기다리다 조용히 시간만 넘긴다)
const IN_VIEW = new Set(["evaluate", "$", "$$", "type", "waitForSelector", "waitForFunction", "addStyleTag", "url"]);
/** 맨 위 화면을 감싼다 — 화면 안을 보는 일(evaluate · $ · type …)은 틀 안으로, 나머지(goto · keyboard · on …)는 맨 위로. 기존 장면 코드를 그대로 쓴다 */
function inPhoneFrame(top) {
  const settle = async () => {
    if (await top.evaluate(`window.__oneulPhoneFrame === "shell"`).catch(() => false)) {
      for (let i = 0; i < 100 && viewOf(top) === top.mainFrame(); i++) await sleep(100);
      await viewOf(top).waitForFunction(`document.readyState === "complete"`, { timeout: 30000 }).catch(() => {});
    }
  };
  return new Proxy(top, { get(target, key) {
    if (key === "top") return target;
    if (key === "goto") return async (...args) => { const response = await target.goto(...args); await settle(); return response; };
    const owner = IN_VIEW.has(key) ? viewOf(target) : target, value = owner[key];
    return typeof value === "function" ? value.bind(owner) : value;
  } });
}
const pathOf = frame => { try { const url = new URL(frame.url()); return url.pathname + url.search; } catch { return frame.url(); } };
/** 규칙 ⑤ — 넓은 화면은 틀 안 휴대폰 폭, 휴대폰은 틀 없음 */
async function checkPhoneFrame(page, screen, width) {
  const top = page.top, view = viewOf(top);
  const outer = await top.evaluate(`({ frames: document.querySelectorAll("iframe[name=${PHONE_FRAME}]").length, frameWidth: document.querySelector("iframe[name=${PHONE_FRAME}]")?.getBoundingClientRect().width ?? 0, overflow: document.scrollingElement.scrollWidth - innerWidth, booted: !!window.next, mode: window.__oneulPhoneFrame })`).catch(() => null);
  const inner = await view.evaluate(`({ width: innerWidth, overflow: document.scrollingElement.scrollWidth - innerWidth })`).catch(() => null);
  if (!outer || !inner) { violations.push(`${width}px · ${screen} · 휴대폰 틀: 검사 못 함`); return width; }
  if (width < WIDE) {
    if (outer.frames || view !== top.mainFrame() || outer.mode !== "off") violations.push(`${width}px · ${screen} · 휴대폰 틀: 휴대폰 폭인데 틀(iframe ${outer.frames}개 · ${outer.mode})이 있어요`);
    return width;
  }
  if (outer.frames !== 1 || view === top.mainFrame()) { violations.push(`${width}px · ${screen} · 휴대폰 틀: PC 폭인데 틀이 없어요(iframe ${outer.frames}개) — 내용 폭 ${inner.width}px`); return inner.width; }
  if (inner.width > PHONE_WIDTH || outer.frameWidth > PHONE_WIDTH) violations.push(`${width}px · ${screen} · 휴대폰 틀: 내용 폭 ${inner.width}px > ${PHONE_WIDTH}px`);
  if (outer.overflow > 0 || inner.overflow > 1) violations.push(`${width}px · ${screen} · 휴대폰 틀: 가로 넘침(바깥 ${outer.overflow}px · 안 ${inner.overflow}px)`);
  if (outer.booted || outer.mode !== "shell") violations.push(`${width}px · ${screen} · 휴대폰 틀: 맨 위 문서가 앱을 띄웠어요(같은 화면이 두 번 돌아요)`);
  if (pathOf(top.mainFrame()) !== pathOf(view)) violations.push(`${width}px · ${screen} · 휴대폰 틀: 바깥 주소(${pathOf(top.mainFrame())}) ≠ 안쪽 주소(${pathOf(view)})`);
  if (/__frame|[?&]frame=/.test(top.url())) violations.push(`${width}px · ${screen} · 휴대폰 틀: 주소에 '틀 안' 표시가 새어 나왔어요(${top.url()})`);
  return inner.width;
}

async function check(page, screen, viewport) {
  // 1440px 에서는 틀 안(430px)이 손님이 보는 화면이다 — 넘침은 그 폭을 기준으로 본다
  const width = await checkPhoneFrame(page, screen, viewport);
  await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach(el => el.remove())).catch(() => {});
  const found = await page.evaluate(CHECK(width)).catch(error => [{ rule: "검사 실패", what: screen, detail: String(error).slice(0, 120) }]);
  seenScreens.push(`${screen}@${viewport}`);
  for (const item of found) violations.push(`${viewport}px · ${screen} · ${item.rule}: ${item.what} — ${item.detail}`);
}

/*
 * 규칙 ⑨ — 자율 채팅 화면의 틀 · 부품을 계산된 값(getComputedStyle · 상자)으로 잰다. 기준은 lib/talk/measured.json(참고 앱 실측). 소스 쪽은 scripts/talk-frame-measured.test.ts.
 *   screen: talk(대화 — 말풍선 · 입력창까지) · side(둘러보기 · 내 설정 — 틀만)
 */
const MEASURED = JSON.parse(readFileSync(new URL("../lib/talk/measured.json", import.meta.url), "utf8"));
const MEASURE = (screen, current) => `((M, screen, current) => {
  const out = [], W = innerWidth, near = (a, b, d = 1) => Math.abs(a - b) <= d, cs = el => getComputedStyle(el);
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const bar = document.querySelector("[data-talk-tabs]");
  if (!bar) out.push("아래 탭 줄이 없어요");
  else {
    const box = bar.getBoundingClientRect(), s = cs(bar), links = [...bar.querySelectorAll("a")];
    if (!near(box.height, M.tabBar.height)) out.push("탭 줄 높이 " + box.height + " ≠ " + M.tabBar.height);
    if (s.backgroundColor !== rgb(M.tabBar.background)) out.push("탭 줄 바탕 " + s.backgroundColor + " ≠ 흰색");
    if (parseFloat(s.borderTopWidth) !== 0 || s.boxShadow !== "none") out.push("탭 줄 위 경계선 · 그림자가 있어요");
    if (!near(box.bottom, innerHeight)) out.push("탭 줄이 화면 맨 아래가 아니에요(" + Math.round(box.bottom) + ")");
    // 규칙 ⑫ — 다섯 칸 · 실측 순서 · 가운데(72 × 5)
    const HREF = { talk: "/plan/talk", explore: "/plan/explore", people: "/plan/people", files: "/plan/files", my: "/plan/my" };
    const want = M.tabBar.cells.map(id => HREF[id]).join(" ");
    if (links.map(a => a.getAttribute("href")).join(" ") !== want) out.push("탭 칸이 대화 · 둘러보기 · 사람 · 보관함 · 나 다섯이 아니에요(" + links.map(a => a.getAttribute("href")).join(", ") + ")");
    if (links.length && !near(links[0].getBoundingClientRect().left, (W - M.tabBar.cell * links.length) / 2)) out.push("탭 칸이 가운데가 아니에요(첫 칸 왼쪽 " + Math.round(links[0].getBoundingClientRect().left) + ")");
    for (const a of links) {
      const r = a.getBoundingClientRect(), svg = a.querySelector("svg"), on = a.getAttribute("aria-current") === "page";
      if ((a.innerText || "").trim()) out.push("탭에 글자가 있어요(" + a.innerText.trim() + ")");
      if (!near(r.width, M.tabBar.cell) || !near(r.height, M.tabBar.height)) out.push("탭 칸 " + r.width + "×" + r.height + " ≠ " + M.tabBar.cell + "×" + M.tabBar.height);
      if (!svg || !near(svg.getBoundingClientRect().width, M.tabBar.icon)) out.push("탭 아이콘이 " + M.tabBar.icon + "px 이 아니에요");
      if (cs(a).color !== rgb(on ? M.tabBar.on : M.tabBar.off)) out.push((on ? "고른" : "안 고른") + " 탭 색 " + cs(a).color);
      if (on !== (a.getAttribute("href") === current)) out.push("고른 탭이 지금 화면(" + current + ")이 아니에요");
    }
  }
  const head = document.querySelector("[data-talk-head]"), menu = head?.querySelector("[data-talk-menu-button]"), logo = head?.querySelector("[data-talk-logo]");
  if (!head || !menu || !logo) out.push("머리줄(☰ 원 · 로고 원)이 없어요");
  else {
    if (cs(head).backgroundColor !== "rgba(0, 0, 0, 0)") out.push("머리줄에 막대 바탕이 있어요(" + cs(head).backgroundColor + ")");
    const m = menu.getBoundingClientRect(), l = logo.getBoundingClientRect();
    if (!near(m.width, M.frame.button) || !near(m.height, M.frame.button) || !near(m.left, M.frame.side)) out.push("☰ 원 " + m.width + "×" + m.height + " · 왼쪽 " + m.left + " ≠ 44×44 · 16");
    if (cs(menu).borderTopColor !== rgb(M.frame.buttonBorder)) out.push("☰ 원 테두리 " + cs(menu).borderTopColor);
    if (!near(l.width, M.frame.logo) || !near(l.left + l.width / 2, W / 2)) out.push("로고 원 " + l.width + " · 가운데에서 " + Math.round(l.left + l.width / 2 - W / 2) + "px");
  }
  if (document.querySelector("a[href*='new=1'], [aria-label='새 대화']")) out.push("새 대화 단추가 있어요");
  // '대화' 입구는 한 화면에 한 벌 — 대화 틀 안에 기존 메뉴(프로필 시트 단추 · 왼쪽 메뉴)가 같이 있으면 '대화' 줄이 두 군데(탭 줄 · 프로필 시트)가 된다
  const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  if ([...document.querySelectorAll("button[aria-label^='프로필 메뉴 열기'], [aria-label='프로필 메뉴 목록']")].some(shown)) out.push("대화 틀에 기존 프로필 메뉴가 있어요('대화' 입구가 두 벌)");
  // 둘러보기 [시작](/plan/talk?task=)은 입구가 아니다 — 이름이 '대화'인 링크만 센다(서랍은 닫혀 있으면 그리지 않는다)
  const talkLinks = [...document.querySelectorAll("a[href^='/plan/talk']")].filter(a => shown(a) && !a.closest("[data-talk-tabs]") && (a.innerText || a.getAttribute("aria-label") || "").trim() === "대화");
  if (talkLinks.length) out.push("탭 줄 밖에 '대화' 링크가 " + talkLinks.length + "개 보여요");
  if (screen === "talk") {
    const ai = document.querySelector("[data-talk-message=assistant] [data-talk-bubble]");
    if (!ai) out.push("AI 말풍선이 없어요");
    else {
      const s = cs(ai), r = ai.getBoundingClientRect();
      if (s.backgroundColor !== rgb(M.bubble.ai)) out.push("AI 말풍선 바탕 " + s.backgroundColor + " ≠ #F4F4F4");
      if (s.borderTopLeftRadius !== M.bubble.radius + "px") out.push("AI 말풍선 모서리 " + s.borderTopLeftRadius);
      if (s.boxShadow !== "none" || parseFloat(s.borderTopWidth)) out.push("AI 말풍선에 테두리 · 그림자가 있어요");
      if (!near(r.left, M.bubble.side)) out.push("AI 말풍선 왼쪽 " + r.left + " ≠ 12");
      if (r.width > W - M.bubble.side - M.bubble.farSide + 1) out.push("AI 말풍선 폭 " + Math.round(r.width) + " > 화면 − 54(" + (W - 54) + ")");
      if (s.paddingLeft !== M.bubble.padX + "px" || s.paddingTop !== M.bubble.padY + "px") out.push("AI 말풍선 안쪽 " + s.paddingTop + " " + s.paddingLeft + " ≠ 10 13");
    }
    const me = document.querySelector("[data-talk-message=user]");
    if (me) {
      const s = cs(me), r = me.getBoundingClientRect();
      if (s.boxShadow !== "none") out.push("손님 말풍선에 그림자가 있어요(" + s.boxShadow + ")");
      if (s.borderTopLeftRadius !== M.bubble.radius + "px") out.push("손님 말풍선 모서리 " + s.borderTopLeftRadius);
      if (!near(r.right, W - M.bubble.side)) out.push("손님 말풍선 오른쪽 " + r.right + " ≠ 화면 − 12");
      if (r.width > W - M.bubble.side - M.bubble.farSide + 1) out.push("손님 말풍선 폭 " + Math.round(r.width) + " > 화면 − 54");
    }
    const composer = document.querySelector("[data-talk-composer]"), send = composer?.querySelector("button[type=submit]"), box = composer?.querySelector("textarea");
    if (!composer || !send || !box) out.push("입력창이 없어요");
    else {
      const s = cs(composer), r = composer.getBoundingClientRect(), b = send.getBoundingClientRect();
      if (!box.value && !near(r.height, M.input.height)) out.push("빈 입력창 높이 " + r.height + " ≠ 48");
      if (s.borderTopLeftRadius !== M.input.radius + "px" || s.backgroundColor !== rgb(M.input.background)) out.push("입력창 " + s.borderTopLeftRadius + " · " + s.backgroundColor + " ≠ r24 · #EAEAEA");
      if (!near(r.left, M.input.side) || !near(r.right, W - M.input.side)) out.push("입력창 좌우 " + r.left + "~" + r.right + " ≠ 16 · 화면 − 16");
      if (!near(b.width, M.input.circle) || cs(send).backgroundColor !== rgb(M.input.circleColor) || cs(send).borderTopLeftRadius !== "50%") out.push("보내기 원 " + b.width + " · " + cs(send).backgroundColor + " ≠ 35 검정 원");
      if (!near(W - M.input.side - M.input.circleInset - b.right, 0)) out.push("보내기 원이 입력창 오른쪽 안쪽 6 이 아니에요");
      if (bar && !near(bar.getBoundingClientRect().top - r.bottom, M.input.toTabBar)) out.push("입력창 → 탭 줄 " + Math.round(bar.getBoundingClientRect().top - r.bottom) + " ≠ 5");
    }
    const thread = document.querySelector("[data-talk-thread]");
    if (thread) {
      if (thread.querySelector("[data-talk-card=work][data-folded]")) out.push("대화 안에 일 카드의 접힌 줄(끝났어요 · 준비하는 중)이 있어요");
      if (thread.querySelector("[data-talk-activity], [data-talk-work-line]")) out.push("대화 안에 진행 상태 줄이 있어요(머리줄에만)");
      if ([...thread.querySelectorAll("button, a")].some(el => /화면 보기|다시 보내기/.test(el.innerText || ""))) out.push("대화 안에 [화면 보기] · [다시 보내기]가 있어요");
    }
    if (document.querySelector("[data-talk-head] [data-talk-activity] button")) out.push("상태 한 줄에 단추가 있어요");
  }
  return out;
})(${JSON.stringify(MEASURED)}, ${JSON.stringify(screen)}, ${JSON.stringify(current)})`;
async function measured(page, width, name, screen = "talk", current = "/plan/talk") {
  const found = await page.evaluate(MEASURE(screen, current)).catch(error => [`검사 실패 ${String(error).slice(0, 100)}`]);
  for (const line of found) violations.push(`${width}px · ${name} · 실측: ${line}`);
}

const norm = `e => (e.innerText || e.getAttribute("aria-label") || "").replace(/[\\u2060\\u200b]/g, "").trim().replace(/\\s+/g, " ")`;
const clickText = (page, text) => page.evaluate(`(() => { const n = ${norm}; const els = [...document.querySelectorAll("button, a")].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled); const el = els.find(e => n(e) === ${JSON.stringify(text)}) || els.find(e => n(e).startsWith(${JSON.stringify(text)})); if (el) { el.scrollIntoView({ block: "center" }); el.click(); } return !!el; })()`);

/* 규칙 ⑥ — AI 국외 이전 동의 카드. AI 길 요청(lib/consent/ai-routes.ts 의 몇 개만 — 화면 쪽 붙잡기와 같은 표를 여기서 다시 쓰지 않고 '대표 길'만 본다) */
const AI_PATHS = /\/api\/(talk|plan\/chat(\/|$)|plan\/questions|plan\/suggest|agent\/runs$)/;
async function consentCard(page, width, screen, { decline = false } = {}) {
  await page.waitForSelector("dialog[data-ai-consent=ask]", { timeout: 15000 }).catch(() => {});
  if (!(await page.$("dialog[data-ai-consent=ask]"))) { violations.push(`${width}px · ${screen} · 첫 말을 보냈는데 AI 동의 카드가 뜨지 않았어요`); return false; }
  const leaked = [];
  const onRequest = request => { if (request.method() !== "GET" && AI_PATHS.test(new URL(request.url()).pathname)) leaked.push(new URL(request.url()).pathname); };
  page.top.on("request", onRequest);
  await sleep(600);
  const filled = await page.evaluate(`["to", "country", "items"].map(key => (document.querySelector("dialog[data-ai-consent] [data-ai-consent-" + key + "]")?.textContent || "").trim().length > 1)`).catch(() => []);
  if (!filled.length || filled.includes(false)) violations.push(`${width}px · ${screen} · 동의 카드에 받는 곳 · 나라 · 항목이 비었어요`);
  await check(page, `${screen}(AI 동의 카드)`, width);
  if (decline) {
    await page.evaluate(`document.querySelector("[data-ai-consent-decline]")?.click()`); await sleep(700);
    if (!(await page.$("dialog[data-ai-consent=declined]"))) violations.push(`${width}px · ${screen} · [동의하지 않음] 뒤에 'AI 없이 할 수 있어요' 안내가 없어요`);
    else await check(page, `${screen}(AI 동의 안 함)`, width);
    await page.evaluate(`document.querySelector("[data-ai-consent-close]")?.click()`); await sleep(1200);
  } else {
    await page.evaluate(`document.querySelector("[data-ai-consent-agree]")?.click()`);
    let closed = false;
    for (let i = 0; i < 20 && !closed; i++) { await sleep(500); closed = await page.evaluate(`!document.querySelector("dialog[data-ai-consent]")?.open`).catch(() => false); }
    if (!closed) violations.push(`${width}px · ${screen} · [동의하고 시작]을 눌러도 카드가 닫히지 않았어요`);
  }
  page.top.off("request", onRequest);
  // 카드가 떠 있던 동안(동의 전) AI 길 요청은 0 — 동의했으면 그 뒤에 나간 것만 있다
  if (decline && leaked.length) violations.push(`${width}px · ${screen} · 동의하지 않았는데 AI 길 요청이 나갔어요(${leaked.join(", ")})`);
  return true;
}

/*
 * 규칙 ⑬ — 사람 · 보관함(참고 앱 실측 2-5 · 2-6). 운영자 계정(syn-1)으로 연 화면에서 잰다. 틀(탭 줄 · 머리줄)은 ⑨ 의 MEASURE 가 본다.
 */
const SCREEN = (kind) => `((M, kind) => {
  const out = [], W = innerWidth, near = (a, b, d = 1) => Math.abs(a - b) <= d, cs = el => getComputedStyle(el);
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const q = s => document.querySelector(s), box = el => el.getBoundingClientRect();
  const frame = q("[data-talk-frame]"), title = q("[data-page-title]");
  if (!title) out.push("큰 제목이 없어요");
  else { if (cs(title).fontSize !== M.pageTitle.size + "px") out.push("제목 글자 " + cs(title).fontSize + " ≠ " + M.pageTitle.size); if (!near(box(title).left, M.pageTitle.left)) out.push("제목 왼쪽 " + box(title).left + " ≠ 16"); }
  if (kind === "people") {
    const P = M.people;
    if (frame && cs(frame).backgroundColor !== rgb(P.background)) out.push("바탕 " + cs(frame).backgroundColor + " ≠ #F7F7F7");
    const action = q("[data-people-add]");
    if (!action || cs(action).color !== rgb(P.action)) out.push("오른쪽 파란 글 단추가 없어요");
    const search = q("[data-people-search]");
    if (!search) out.push("검색 알약이 없어요");
    else { const r = box(search); if (!near(r.height, P.search) || cs(search).backgroundColor !== rgb(P.searchBackground)) out.push("검색 알약 " + r.height + " · " + cs(search).backgroundColor + " ≠ 46 · #EDEDED"); if (!near(r.left, P.searchSide) || !near(r.right, W - P.searchSide)) out.push("검색 알약 좌우 " + r.left + "~" + r.right); }
    const cards = [...document.querySelectorAll("[data-people-group]")];
    if (cards.map(c => c.getAttribute("data-people-group")).join(" ") !== "staff partner") out.push("묶음 카드가 직원 · 거래처 둘이 아니에요");
    for (const card of cards) {
      if (cs(card).backgroundColor !== rgb(P.card) || cs(card).borderTopLeftRadius !== P.cardRadius + "px") out.push("묶음 카드 " + cs(card).backgroundColor + " · r" + cs(card).borderTopLeftRadius);
      const head = card.querySelector("[data-people-fold]");
      if (!head || !near(box(head).height, P.groupRow, 2)) out.push("묶음 머리 높이 " + (head ? box(head).height : "없음") + " ≠ 48");
      for (const row of card.querySelectorAll("[data-person]")) {
        if (!near(box(row).height, P.row)) out.push("사람 줄 " + box(row).height + " ≠ 56");
        const face = row.querySelector("[data-person-face]");
        if (!face || !near(box(face).width, P.face)) out.push("얼굴 " + (face ? box(face).width : "없음") + " ≠ 40");
      }
    }
    if (cards.length > 1 && !near(box(cards[1]).top - box(cards[0]).bottom, P.cardGap)) out.push("카드 사이 " + Math.round(box(cards[1]).top - box(cards[0]).bottom) + " ≠ 12");
    const empty = q("[data-people-empty]");
    if (empty) {
      const button = empty.querySelector("a");
      if (!button || button.getAttribute("href") !== "/plan/talk?ask=staff" || (button.innerText || "").trim() !== "직원 연결") out.push("빈 상태 단추가 [직원 연결] → /plan/talk?ask=staff 가 아니에요");
      else if (cs(button).backgroundColor !== rgb(P.emptyButtonColor) || !near(box(button).height, P.emptyButton)) out.push("빈 상태 단추 " + cs(button).backgroundColor + " · " + box(button).height + " ≠ 검정 · 43");
    }
  } else {
    const F = M.files, S = M.createSheet;
    if (frame && cs(frame).backgroundColor !== rgb(F.background)) out.push("바탕 " + cs(frame).backgroundColor + " ≠ 흰색");
    const seg = q("[data-files-segment]");
    if (!seg) out.push("나눔 단추가 없어요");
    else {
      const tabs = [...seg.querySelectorAll("button")], on = tabs.find(b => b.getAttribute("aria-selected") === "true");
      if (tabs.map(b => b.innerText.trim()).join(" ") !== "파일 미디어") out.push("나눔 단추가 파일 · 미디어 둘이 아니에요");
      if (!near(box(seg).height, F.segment) || cs(seg).backgroundColor !== rgb(F.segmentBackground)) out.push("나눔 단추 " + box(seg).height + " · " + cs(seg).backgroundColor + " ≠ 42 · #F3F3F3");
      if (!on || !near(box(on).height, F.segmentOnHeight) || cs(on).backgroundColor !== rgb(F.segmentOn)) out.push("고른 칸 " + (on ? box(on).height + " · " + cs(on).backgroundColor : "없음") + " ≠ 34 · 흰");
    }
    const empty = q("[data-files-empty]");
    if (empty) {
      const t = empty.querySelector("[data-files-empty-title]"), d = empty.querySelector("[data-files-empty-text]");
      if (!t || cs(t).fontSize !== F.emptyTitle + "px" || cs(t).color !== rgb(F.emptyTitleColor)) out.push("빈 상태 제목이 17 · 검정이 아니에요");
      if (!d || cs(d).fontSize !== F.emptyText + "px" || cs(d).color !== rgb(F.emptyTextColor)) out.push("빈 상태 설명이 14 · #B2B2B2 가 아니에요");
      const r = box(empty); if (!near(r.left + r.width / 2, W / 2, 2)) out.push("빈 상태가 가운데가 아니에요");
    }
    const plus = q("[data-files-plus]"), bar = q("[data-talk-tabs]");
    if (!plus) out.push("+ 원이 없어요");
    else {
      const r = box(plus);
      if (!near(r.width, F.plus) || !near(r.height, F.plus) || cs(plus).borderTopLeftRadius !== "50%") out.push("+ 원 " + r.width + "×" + r.height + " ≠ 44 원");
      if (!near(W - r.right, F.plusRight)) out.push("+ 원 오른쪽 " + Math.round(W - r.right) + " ≠ 16");
      if (bar && !near(box(bar).top - r.bottom, F.plusAboveTabs)) out.push("+ 원 → 탭 줄 " + Math.round(box(bar).top - r.bottom) + " ≠ 15");
    }
    const sheet = q("[data-files-sheet]");
    if (kind === "sheet") {
      if (!sheet) out.push("+ 를 눌러도 만들기 시트가 열리지 않았어요");
      else {
        const rows = [...sheet.querySelectorAll("[data-files-kind]")];
        if (rows.map(a => a.getAttribute("href")).join(" ") !== "/plan/talk?ask=plan /plan/talk?ask=homepage /plan/talk?ask=documents") out.push("만들기 시트 줄이 사업계획서 · 홈페이지 · 서류(대화 초안)가 아니에요(" + rows.map(a => a.getAttribute("href")).join(", ") + ")");
        for (const row of rows) {
          if (!near(box(row).height, S.row)) out.push("만들기 줄 높이 " + box(row).height + " ≠ 88");
          const tile = row.querySelector("[data-files-tile]");
          if (!tile || !near(box(tile).width, S.tile)) out.push("아이콘 타일 " + (tile ? box(tile).width : "없음") + " ≠ 48");
        }
        if (rows.length > 1 && !near(box(rows[1]).top - box(rows[0]).bottom, S.rowGap)) out.push("만들기 줄 사이 " + Math.round(box(rows[1]).top - box(rows[0]).bottom) + " ≠ 8");
        const scrim = q("[data-files-scrim]");
        if (!scrim || cs(scrim).backgroundColor !== "rgba(0, 0, 0, 0.3)") out.push("시트 막이 30% 검정이 아니에요(" + (scrim ? cs(scrim).backgroundColor : "없음") + ")");
      }
    } else if (sheet) out.push("누르지 않았는데 만들기 시트가 열려 있어요");
  }
  return out;
})(${JSON.stringify(MEASURED)}, ${JSON.stringify(kind)})`;
async function screenRule(page, width, name, kind) {
  const found = await page.evaluate(SCREEN(kind)).catch(error => [`검사 실패 ${String(error).slice(0, 100)}`]);
  for (const line of found) violations.push(`${width}px · ${name} · 실측: ${line}`);
}
async function at412(page, width, mobile, body) {
  if (!mobile) return;
  await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true }); await sleep(600);
  await body();
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(400);
}
async function peopleAndFiles(page, width, mobile) {
  // 사람 — 이 기기 저장이라 이 브라우저 칸(context)에서 처음 열면 비어 있다
  await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-people]", { timeout: 20000 }).catch(() => {});
  if (!(await page.$("[data-people]"))) violations.push(`${width}px · 사람 · 검사 못 함: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
  else {
    if (!(await page.$("[data-people-empty]"))) violations.push(`${width}px · 사람 · 처음 열었는데 빈 상태 카드가 없어요`);
    await check(page, "사람(빈 상태)", width); await measured(page, width, "사람", "side", "/plan/people"); await screenRule(page, width, "사람(빈 상태)", "people");
    await at412(page, width, mobile, async () => { await check(page, "사람(412)", 412); await measured(page, 412, "사람(412)", "side", "/plan/people"); await screenRule(page, 412, "사람(412)", "people"); });
    const add = async (name, group) => {
      await page.evaluate(() => document.querySelector("[data-people-add]")?.click()); await sleep(300);
      await page.evaluate((n) => { const el = document.querySelector("[data-people-form] input[name=name]"); if (!el) return; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, n); el.dispatchEvent(new Event("input", { bubbles: true })); }, name);
      await page.evaluate((g) => document.querySelector(`[data-people-form] [data-people-pick=${g}]`)?.click(), group); await sleep(100);
      await page.evaluate(() => document.querySelector("[data-people-form] button[type=submit]")?.click()); await sleep(400);
    };
    await add("김민지", "staff"); await add("한빛상회", "partner");
    const names = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-people-group]")].map(card => [card.getAttribute("data-people-group"), [...card.querySelectorAll("[data-person] [data-person-name]")].map(name => name.innerText.trim())])));
    const got = await names();
    if (JSON.stringify(got) !== JSON.stringify({ staff: ["김민지"], partner: ["한빛상회"] })) violations.push(`${width}px · 사람 · 더한 사람이 그 묶음에 보이지 않아요(${JSON.stringify(got)})`);
    await check(page, "사람(두 명)", width); await screenRule(page, width, "사람(두 명)", "people");
    await page.reload({ waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-person]", { timeout: 20000 }).catch(() => {});
    if (JSON.stringify(await names()) !== JSON.stringify(got)) violations.push(`${width}px · 사람 · 새로 연 뒤에 사람이 남지 않았어요`);
    await at412(page, width, mobile, async () => { await check(page, "사람(두 명 · 412)", 412); await screenRule(page, 412, "사람(두 명 · 412)", "people"); });
    await page.evaluate(() => { const el = document.querySelector("[data-people-search] input"); if (!el) return; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "한빛"); el.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(300);
    if (JSON.stringify(await names()) !== JSON.stringify({ staff: [], partner: ["한빛상회"] })) violations.push(`${width}px · 사람 · '한빛'으로 찾아도 걸러지지 않아요(${JSON.stringify(await names())})`);
    await page.evaluate(() => { const el = document.querySelector("[data-people-search] input"); if (!el) return; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(300);
    await page.evaluate(() => document.querySelector("[data-people-group=staff] [data-people-fold]")?.click()); await sleep(200);
    if ((await names()).staff.length || (await page.evaluate(() => document.querySelector("[data-people-group=staff] [data-people-fold]")?.getAttribute("aria-expanded"))) !== "false") violations.push(`${width}px · 사람 · 직원 묶음을 접어도 줄이 남아 있어요`);
    await page.evaluate(() => document.querySelector("[data-people-group=staff] [data-people-fold]")?.click()); await sleep(200);
    for (const who of ["김민지", "한빛상회"]) {
      await page.evaluate((n) => [...document.querySelectorAll("[data-person]")].find(row => row.querySelector("[data-person-name]")?.innerText.trim() === n)?.click(), who); await sleep(250);
      await check(page, "사람(지우기 확인)", width);
      await page.evaluate(() => document.querySelector("[data-people-remove]")?.click()); await sleep(300);
    }
    if (await page.$("[data-person]")) violations.push(`${width}px · 사람 · [지우기]를 눌러도 줄이 남아 있어요`);
  }
  // 보관함 — 합성 미리보기의 운영자 계정은 사업이 없어 '파일'이 빈 상태로 열린다
  await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-files]", { timeout: 20000 }).catch(() => {});
  if (!(await page.$("[data-files]"))) { violations.push(`${width}px · 보관함 · 검사 못 함: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`); return; }
  await page.waitForFunction(() => !document.querySelector("[data-files][aria-busy]"), { timeout: 15000 }).catch(() => {});
  await check(page, "보관함(파일)", width); await measured(page, width, "보관함", "side", "/plan/files"); await screenRule(page, width, "보관함(파일)", "files");
  await at412(page, width, mobile, async () => { await check(page, "보관함(412)", 412); await measured(page, 412, "보관함(412)", "side", "/plan/files"); await screenRule(page, 412, "보관함(412)", "files"); });
  await page.evaluate(() => [...document.querySelectorAll("[data-files-segment] button")].find(b => b.innerText.trim() === "미디어")?.click()); await sleep(250);
  if ((await page.evaluate(() => [...document.querySelectorAll("[data-files-segment] button")].find(b => b.getAttribute("aria-selected") === "true")?.innerText.trim())) !== "미디어") violations.push(`${width}px · 보관함 · [미디어]를 눌러도 바뀌지 않아요`);
  await check(page, "보관함(미디어)", width); await screenRule(page, width, "보관함(미디어)", "files");
  await page.evaluate(() => document.querySelector("[data-files-plus]")?.click()); await sleep(400);
  await check(page, "보관함(만들기 시트)", width); await screenRule(page, width, "보관함(만들기 시트)", "sheet");
  await at412(page, width, mobile, async () => { await check(page, "보관함(만들기 시트 · 412)", 412); await screenRule(page, 412, "보관함(만들기 시트 · 412)", "sheet"); });
  await page.evaluate(() => document.querySelector("[data-files-scrim]")?.click()); await sleep(300);
  if (await page.$("[data-files-sheet]")) violations.push(`${width}px · 보관함 · 막을 눌러도 만들기 시트가 닫히지 않아요`);
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--lang=ko-KR", "--disable-dev-shm-usage"] });
try {
  for (const width of [375, 1440]) {
    const mobile = width < 800;
    const context = await browser.createBrowserContext();
    const page = inPhoneFrame(await context.newPage());
    if (mobile) await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
    await page.setViewport({ width, height: mobile ? 812 : 900, isMobile: mobile, hasTouch: mobile });
    await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.97.${width % 250}.1` });
    // 홈(로그인 전) — 입력칸에 글을 쓴 상태로 본다
    await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 });
    await sleep(1500);
    if (await page.$("#home-idea")) { await page.type("#home-idea", "동네 반찬가게 하고 싶어요"); await sleep(300); }
    await check(page, "홈", width);
    // 검사기 자체 확인 — 오늘 실제로 있었던 두 버그(검은 화면에 검은 글씨 #529, 화면 밖으로 넘친 줄 #525)를 일부러 넣으면 잡아야 한다
    if (await page.$("#home-idea")) {
      const before = violations.length;
      await page.addStyleTag({ content: "#home-idea{color:#121214!important;-webkit-text-fill-color:#121214!important}" });
      await page.evaluate(() => { const probe = document.createElement("p"); probe.id = "ui-rules-probe"; probe.textContent = "넘침 확인용 긴 줄"; probe.style.cssText = "position:relative;width:" + (innerWidth + 80) + "px;white-space:nowrap"; document.querySelector("main, body").appendChild(probe); });
      await check(page, "검사기 확인", width);
      const caught = violations.splice(before);
      if (!caught.some(line => line.includes("대비"))) violations.push(`${width}px · 검사기 확인 · 검은 글씨를 넣었는데 대비 위반을 못 잡았어요`);
      if (!caught.some(line => line.includes("넘침"))) violations.push(`${width}px · 검사기 확인 · 넘친 줄을 넣었는데 넘침 위반을 못 잡았어요`);
      seenScreens.pop();
    }
    /*
     * 규칙 ⑦ 첫 화면(2026-12-04 참고 사이트 구조로 다시 짬) — 바닥글 법정 표기(사업자 정보 항목 · 통신판매업 · 약관 링크 · 저작권)가 실제 화면에 펼쳐져 있고,
     * 첫 화면 본문의 링크는 있는 화면으로 가며(404 없음) 같은 쪽 구간(#intro 등)이 있다. 1440px 은 틀 안(430px) 화면을 본다.
     * 넓은 화면을 틀 없이 여는 경우(아이폰 표시 · 1440px 그대로)도 가로 넘침을 따로 본다.
     */
    {
      const home = await page.evaluate(`(() => {
        const footer = document.querySelector("footer.home-footer");
        const links = [...document.querySelectorAll("main a[href]")].filter(a => !a.closest("footer") && !a.closest(".site-header")).map(a => a.getAttribute("href"));
        return { text: footer ? footer.innerText : "", open: !!document.querySelector("details.home-footer-details[open]"), footerLinks: footer ? [...footer.querySelectorAll("a[href]")].map(a => a.getAttribute("href")) : [], links, ids: [...document.querySelectorAll("[id]")].map(el => el.id) };
      })()`).catch(() => null);
      if (!home) violations.push(`${width}px · 첫 화면 · 검사 못 함`);
      else {
        for (const label of ["상호", "대표", "사업자등록번호", "통신판매업", "주소", "사이트", "호스팅", "© 2026 오늘창업"]) if (!home.text.includes(label)) violations.push(`${width}px · 첫 화면 바닥글 · '${label}' 이 안 보여요`);
        if (!home.open) violations.push(`${width}px · 첫 화면 바닥글 · 사업자 정보가 접혀 있어요(처음부터 펼쳐 둔다)`);
        for (const href of ["/business-info", "/privacy", "/ai-notice", "/terms", "/refund"]) if (!home.footerLinks.includes(href)) violations.push(`${width}px · 첫 화면 바닥글 · ${href} 링크가 없어요`);
        if (home.links.length < 8) violations.push(`${width}px · 첫 화면 · 본문 링크가 너무 적어요(${home.links.length}개) — 구간이 안 그려졌을 수 있어요`);
        for (const href of new Set(home.links)) {
          if (href.startsWith("#")) { if (!home.ids.includes(href.slice(1))) violations.push(`${width}px · 첫 화면 · ${href} 구간이 없어요`); continue; }
          if (/^https:\/\/apps\.apple\.com\//.test(href)) continue;
          if (!href.startsWith("/")) { violations.push(`${width}px · 첫 화면 · 모르는 바깥 링크 ${href}`); continue; }
          const status = await fetch(`${BASE}${href}`, { redirect: "manual" }).then(response => response.status).catch(() => 0);
          if (!status || status >= 400) violations.push(`${width}px · 첫 화면 · ${href} 가 열리지 않아요(${status})`);
        }
      }
      seenScreens.push(`첫 화면 바닥글 · 링크@${width}`);
      if (!mobile) {
        const wide = await context.newPage();
        await wide.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
        await wide.setViewport({ width, height: 900 });
        await wide.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await sleep(1500);
        // 틀 검사(⑤)는 빼고 화면 안 검사(대비 · 넘침)만 — 아이폰 표시라 틀이 없는 것이 맞다
        const screen = "첫 화면(틀 없는 넓은 화면)";
        await wide.evaluate(() => document.querySelectorAll("nextjs-portal").forEach(el => el.remove())).catch(() => {});
        const found = await wide.evaluate(CHECK(width)).catch(error => [{ rule: "검사 실패", what: screen, detail: String(error).slice(0, 120) }]);
        for (const item of found) violations.push(`${width}px · ${screen} · ${item.rule}: ${item.what} — ${item.detail}`);
        seenScreens.push(`${screen}@${width}`);
        await wide.close();
      }
    }
    /*
     * 규칙 ⑤ 의 나머지 — 주소 따라가기 · 뒤로 가기 · 새로 고침 · 카카오 단추(맨 위 창 이동) · /admin(틀 없음) · 다른 출처의 iframe 삽입(거절).
     * 실제 카카오 화면은 열지 않는다(미리보기에는 카카오 설정이 없어 우리 로그인 화면으로 되돌아온다).
     */
    {
      const top = page.top, where = () => pathOf(viewOf(top));
      await page.goto(`${BASE}/account?next=%2Fplan`, { waitUntil: "networkidle2", timeout: 120000 }); await sleep(1500);
      await check(page, "로그인 화면", width);
      if (!mobile) {
        // 틀 안에서 다른 화면으로(전체 이동 · 앱 안 이동 둘 다) → 바깥 주소가 따라오고, 뒤로 가기 · 새로 고침이 자연스럽다
        await page.evaluate(`location.assign("/terms")`); await sleep(2500);
        if (where() !== "/terms" || pathOf(top.mainFrame()) !== "/terms") violations.push(`${width}px · 휴대폰 틀(주소) · 안에서 /terms 로 갔는데 바깥 ${pathOf(top.mainFrame())} · 안 ${where()}`);
        await page.evaluate(`history.pushState(null, "", "/terms?from=rule#a")`); await sleep(300);
        if (top.url().replace(BASE, "") !== "/terms?from=rule#a") violations.push(`${width}px · 휴대폰 틀(주소) · 안쪽 pushState 를 바깥 주소가 따라오지 않았어요(${top.url().replace(BASE, "")})`);
        await top.goBack().catch(() => {}); await sleep(800);
        await top.goBack().catch(() => {}); await sleep(2500);
        if (viewOf(top) === top.mainFrame() || !where().startsWith("/account") || pathOf(top.mainFrame()) !== where()) violations.push(`${width}px · 휴대폰 틀(뒤로 가기) · 틀 안의 앞 화면(로그인)으로 돌아오지 않았어요(바깥 ${pathOf(top.mainFrame())} · 안 ${where()})`);
        await top.reload({ waitUntil: "networkidle2" }).catch(() => {}); await sleep(2000);
        if (viewOf(top) === top.mainFrame() || !where().startsWith("/account")) violations.push(`${width}px · 휴대폰 틀(새로 고침) · 같은 화면이 틀 안에 다시 뜨지 않았어요(${where()})`);
        // 카카오 단추 — 요청이 맨 위 창의 이동이어야 한다
        const seen = [];
        const onRequest = request => { if (/\/api\/auth\/kakao/.test(request.url())) seen.push(request.frame() === top.mainFrame() && request.isNavigationRequest() ? "top" : "inner"); };
        top.on("request", onRequest);
        const pressed = await clickText(page, "카카오");
        await sleep(4000);
        top.off("request", onRequest);
        if (!pressed) violations.push(`${width}px · 휴대폰 틀(카카오) · 검사 못 함: 로그인 화면에 카카오 단추가 없어요`);
        else if (seen[0] !== "top") violations.push(`${width}px · 휴대폰 틀(카카오) · 카카오 로그인이 맨 위 창에서 이동하지 않았어요(${seen.join(",") || "요청 없음"})`);
        await check(page, "로그인 화면(카카오에서 돌아옴)", width);
      }
      // 관리자는 틀이 없다(PC 그대로)
      await top.goto(`${BASE}/admin`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {}); await sleep(800);
      const admin = await top.evaluate(`({ frames: document.querySelectorAll("iframe[name=${PHONE_FRAME}]").length, mode: window.__oneulPhoneFrame, width: innerWidth })`).catch(() => null);
      if (!admin || admin.frames || admin.mode !== "off" || admin.width !== width) violations.push(`${width}px · 관리자(/admin) · 틀이 없어야 해요(${JSON.stringify(admin)})`);
      seenScreens.push(`관리자(틀 없음)@${width}`);
      // 다른 출처가 우리 화면을 iframe 에 넣으면 거절된다(클릭재킹 방지) — 헤더와 실제 크롬 동작 둘 다
      for (const path of ["/", "/account", "/plan", "/terms", "/api/health/persistence"]) {
        const headers = await fetch(`${BASE}${path}`, { redirect: "manual" }).then(response => response.headers).catch(() => null);
        const csp = headers?.get("content-security-policy") ?? "", xfo = headers?.get("x-frame-options") ?? "";
        if (!/frame-ancestors 'self'\s*(;|$)/.test(csp) || xfo.toUpperCase() !== "SAMEORIGIN") violations.push(`${width}px · 프레임 헤더 · ${path}: 같은 출처만 허용해야 해요(CSP "${csp}" · X-Frame-Options "${xfo}")`);
      }
      const other = await context.newPage();
      await other.goto(`data:text/html,<iframe name="embed" src="${BASE}/" width="600" height="400"></iframe>`, { waitUntil: "load" }).catch(() => {});
      await sleep(2500);
      const shown = async tab => { const embedded = tab.frames().find(frame => frame.name() === "embed"); return embedded ? await embedded.evaluate(`!!document.querySelector("#home-idea, main")`).catch(() => false) : false; };
      if (await shown(other)) violations.push(`${width}px · 프레임 헤더 · 다른 출처의 iframe 안에 우리 화면이 떴어요`);
      // 검사기 자체 확인 — 같은 출처(우리 화면)의 iframe 에는 뜬다(위 검사가 '아무것도 못 봐서' 통과한 것이 아니다)
      await other.goto(`${BASE}/admin`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await other.evaluate(`(() => { const frame = document.createElement("iframe"); frame.name = "embed"; frame.src = "/"; frame.width = 600; frame.height = 400; document.body.appendChild(frame); })()`).catch(() => {});
      await sleep(3500);
      if (!(await shown(other))) violations.push(`${width}px · 프레임 헤더 · 검사기 확인: 같은 출처의 iframe 에도 우리 화면이 안 떴어요(어드민 홈 편집기가 깨져요)`);
      await other.close();
      seenScreens.push(`다른 출처 iframe(거절)@${width}`);
    }
    // 대화 — 합성 로그인 뒤 첫 말
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-ui-${width}&next=%2Fplan%2Fstudio%3Fnew%3D1`, { waitUntil: "networkidle2", timeout: 120000 });
    await sleep(2500);
    const box = await page.$("textarea");
    if (box) { await box.click(); await box.type("아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.", { delay: 2 }); await check(page, "대화(첫 말 입력)", width); await page.keyboard.press("Enter"); await clickText(page, "보내기"); }
    // 규칙 ⑥ — 첫 말은 AI 로 가기 전에 동의 카드를 띄운다. 동의하면 쓴 말이 그대로 간다
    if (box) await consentCard(page, width, "대화(첫 말)");
    await sleep(8000);
    await check(page, "대화(질문)", width);
    /*
     * 질문 도중 실행 부탁('사업자등록 해 줘') — 답 한 줄과 단추 하나가 뜨고, 서버로 가지 않고, 진행 중이던 질문은 남는다(scripts/agent-chat.test.ts 의 화면 쪽).
     * 이 뒤 반복문이 남은 질문에 계속 답해 사업 방향까지 가야 한다 — 부탁이 흐름을 끊지 않았다는 확인.
     */
    {
      const posts = [];
      const onRequest = request => { if (request.method() !== "GET" && /\/api\//.test(request.url())) posts.push(new URL(request.url()).pathname); };
      const questions = () => page.evaluate(`document.querySelectorAll("[data-chat-question]").length`);
      const before = await questions();
      const input = await page.$("textarea");
      page.on("request", onRequest);
      if (input) { await input.click(); await input.type("사업자등록 해 줘", { delay: 2 }); await page.keyboard.press("Enter"); await clickText(page, "보내기"); }
      await sleep(1500);
      page.off("request", onRequest);
      const shown = await page.evaluate(`(() => { const turn = [...document.querySelectorAll("[data-agent-turn]")].at(-1); if (!turn) return null; const links = [...turn.querySelectorAll("a")]; return { said: turn.querySelector("[data-coach-message=user]")?.innerText.trim(), lines: turn.querySelectorAll(":scope > section > p").length, links: links.map(a => a.getAttribute("href")), common: links.every(a => a.hasAttribute("data-variant")), inView: (() => { const r = turn.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })(), box: document.querySelector("textarea")?.value ?? "" }; })()`);
      if (!shown) violations.push(`${width}px · 대화(실행 부탁) · '사업자등록 해 줘'에 답이 뜨지 않았어요`);
      else {
        if (shown.said !== "사업자등록 해 줘" || shown.lines !== 1) violations.push(`${width}px · 대화(실행 부탁) · 손님 말 · 답 한 줄이 아니에요(${shown.said} · ${shown.lines}줄)`);
        if (shown.links.length !== 1 || !/^\/plan\/agent\/biz-registration\?planId=/.test(shown.links[0]) || !shown.common) violations.push(`${width}px · 대화(실행 부탁) · 공통 단추 하나(준비 화면)가 아니에요(${shown.links.join(", ")})`);
        if (!shown.inView) violations.push(`${width}px · 대화(실행 부탁) · 답이 화면 밖에 있어요`);
        if (shown.box) violations.push(`${width}px · 대화(실행 부탁) · 보낸 말이 입력칸에 남았어요`);
      }
      if (posts.length) violations.push(`${width}px · 대화(실행 부탁) · 서버를 불렀어요(${posts.join(", ")})`);
      if (before && await questions() !== before) violations.push(`${width}px · 대화(실행 부탁) · 진행 중이던 질문이 사라졌어요`);
      await check(page, "대화(실행 부탁)", width);
    }
    // 질문에 답해 사업 방향까지
    for (let step = 0; step < 10; step++) {
      if (await page.evaluate(`[...document.querySelectorAll("button, a")].some(e => e.getBoundingClientRect().width > 0 && /^사업계획서 만들기/.test((e.innerText || "").trim()))`)) break;
      const picked = await page.evaluate(() => { const card = [...document.querySelectorAll("[data-chat-question]")].at(-1); const els = card ? [...card.querySelectorAll("button, label")].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled && !/모르|직접/.test(e.innerText)) : []; const el = els[Math.min(1, els.length - 1)]; el?.click(); return !!el; });
      await sleep(picked ? 4500 : 3000);
    }
    await sleep(6000);
    await check(page, "사업 방향", width);
    /*
     * 사업 방향 뒤 대화 — 열린 일의 이름이 나온 물음('사업자등록이 뭐야?')은 대화 AI 가 답하고, 그 답 바로 아래에 실행 제안 한 줄 + 단추 하나가 붙는다.
     * 손님 답('사업자등록은 이미 했어요')에는 붙지 않는다(scripts/agent-offer.test.ts 의 화면 쪽).
     */
    {
      const say = async text => { const input = await page.$("textarea"); if (!input) return false; await input.click(); await input.type(text, { delay: 2 }); await page.keyboard.press("Enter"); await clickText(page, "보내기"); return true; };
      const offers = () => page.evaluate(`[...document.querySelectorAll("[data-agent-offer]")].map(el => ({ line: el.querySelector(":scope > p")?.innerText.trim() ?? "", links: [...el.querySelectorAll("a")].map(a => a.getAttribute("href")), buttons: el.querySelectorAll("a, button").length, afterAnswer: !!el.previousElementSibling?.querySelector?.("[data-coach-message=assistant], p") || el.previousElementSibling?.matches?.("[data-coach-message=assistant], section, article") || false }))`);
      if (await say("사업자등록이 뭐야?")) {
        await page.waitForSelector("[data-agent-offer]", { timeout: 30000 }).catch(() => {});
        await sleep(1500);
        const shown = await offers();
        if (shown.length !== 1) violations.push(`${width}px · 사업 방향(AI 답 아래 제안) · '사업자등록이 뭐야?'의 AI 답 아래 제안이 ${shown.length}개예요(1개여야 해요)`);
        else {
          if (!/^원하시면 .+ 대신 준비해 드릴게요\.$/.test(shown[0].line)) violations.push(`${width}px · 사업 방향(AI 답 아래 제안) · 한 줄이 아니에요(${shown[0].line})`);
          if (shown[0].buttons !== 1 || shown[0].links.length !== 1 || !/^\/plan\/agent\/biz-registration\?planId=/.test(shown[0].links[0])) violations.push(`${width}px · 사업 방향(AI 답 아래 제안) · 단추 하나(준비 화면)가 아니에요(${shown[0].links.join(", ")})`);
          if (!shown[0].afterAnswer) violations.push(`${width}px · 사업 방향(AI 답 아래 제안) · AI 답 바로 아래가 아니에요`);
        }
        await check(page, "사업 방향(AI 답 아래 제안)", width);
        await say("사업자등록은 이미 했어요");
        await sleep(7000);
        const after = await offers();
        if (after.length !== shown.length) violations.push(`${width}px · 사업 방향(AI 답 아래 제안) · 손님 답 '사업자등록은 이미 했어요'에 제안이 붙었어요(${after.length}개)`);
      } else violations.push(`${width}px · 사업 방향(AI 답 아래 제안) · 검사 못 함: 입력칸이 없어요`);
    }
    // 결제 화면
    if (await clickText(page, "사업계획서 만들기")) { await sleep(6000); }
    const planId = new URL(page.url()).searchParams.get("planId");
    if (planId) { await page.goto(`${BASE}/plan/pay?planId=${encodeURIComponent(planId)}&planType=${encodeURIComponent("창업 초기 · 사업계획서")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {}); await sleep(3000); await check(page, "결제 화면", width); }
    else violations.push(`${width}px · 결제 화면 · 검사 못 함: 사업 방향까지 가지 못했어요(${page.url().replace(BASE, "")})`);
    // 실행판(대신 준비해 드리는 일) → 준비 화면(사업자등록) — 준비 중인 일을 하나 펼치고, 주소 줄을 열어 글을 쓴 상태로 본다. 사업이 주소에 없으면 지금 고른 사업으로 열린다
    const agentQuery = planId ? `?planId=${encodeURIComponent(planId)}` : "";
    await page.goto(`${BASE}/plan/agent${agentQuery}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-agent-task]", { timeout: 20000 }).catch(() => {});
    if (await page.$("[data-agent-task]")) {
      await page.evaluate(() => { const soon = document.querySelector("details[data-agent-task]"); if (soon) { soon.open = true; soon.scrollIntoView({ block: "center" }); } });
      await sleep(300);
      await check(page, "실행판", width);
    } else violations.push(`${width}px · 실행판 · 검사 못 함: 일 목록이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
    // 앱 · 서비스 연결 — 목록(이름 · 설명 · 오른쪽 상태)과 분류 칩. 까닭 글이 긴 줄(정부 분류)까지 본다
    await page.goto(`${BASE}/plan/agent/connections${agentQuery}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-connection]", { timeout: 20000 }).catch(() => {});
    if (await page.$("[data-connection]")) {
      await check(page, "앱 · 서비스 연결", width);
      await page.evaluate(() => document.querySelector("[data-connection-chip=gov]")?.click()); await sleep(300);
      await check(page, "앱 · 서비스 연결(정부)", width);
    } else violations.push(`${width}px · 앱 · 서비스 연결 · 검사 못 함: 목록이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
    await page.goto(`${BASE}/plan/agent/biz-registration${agentQuery}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-agent-open]", { timeout: 20000 }).catch(() => {});
    if (await page.$("[data-agent-open]")) {
      // 준비 화면은 확인 화면이라 처음에는 입력칸이 없다 — 주소 줄의 [넣기]를 눌러 그 줄에만 열리는 입력칸에 긴 주소를 쓴다
      await page.evaluate(() => document.querySelector("[data-field-state=site] [data-field-edit]")?.click()); await sleep(300);
      const blank = await page.$("[data-field-editing] input[type=text]");
      if (blank) { await blank.type("서울 마포구 월드컵북로 123456789길 12, 3층 301호"); await sleep(200); }
      await check(page, "준비 화면", width);
      // 저장하면 값 + 복사 단추 줄로 바뀐다 — 긴 주소가 그 줄을 넘치지 않는지
      if (blank) { await page.keyboard.press("Enter"); await sleep(400); await check(page, "준비 화면(값 저장 뒤)", width); }
    } else violations.push(`${width}px · 준비 화면 · 검사 못 함: 사업자등록 준비 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
    // 사무실 주소 찾기(/plan/agent/offices) — 카드를 모두 펼친 상태(긴 가격 글 · 출처 링크 · 단추)로, 한국 비상주 주소와 해외 법인 설립 둘 다 본다
    await page.goto(`${BASE}/plan/agent/offices${agentQuery}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-office]", { timeout: 20000 }).catch(() => {});
    if (await page.$("[data-office]")) {
      const openAll = () => page.evaluate(() => document.querySelectorAll("details[data-office]").forEach(card => { card.open = true; }));
      await openAll(); await sleep(300);
      await check(page, "사무실 주소 찾기(한국)", width);
      await page.evaluate(() => document.querySelector("[data-office-where=abroad]")?.click()); await sleep(300);
      await page.evaluate(() => document.querySelector("[data-office-offer=incorp]")?.click()); await sleep(300);
      await openAll(); await sleep(300);
      await check(page, "사무실 주소 찾기(해외 법인 설립)", width);
    } else violations.push(`${width}px · 사무실 주소 찾기 · 검사 못 함: 업체 카드가 뜨지 않았어요(${page.url().replace(BASE, "")})`);
    /*
     * 자율 채팅(/plan/talk) — 운영자 계정(syn-1 · 미리보기에서만 켜져 있다)으로: 첫 대화 → 첫 말(질문 + 보기 칩) → 작업 카드 → 결과물 시트 → (휴대폰) 연결 끊김 · 저절로 다시 보내기 → 412px.
     * 입력칸 대비 · 375px 넘침에 더해, 장면마다 입력창이 열려 있는지(막히거나 가려지지 않는지) · 규칙 ⑨ 실측값을 본다(scripts/talk-screen.test.ts · scripts/talk-frame-measured.test.ts 의 화면 쪽).
     */
    {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
      const composer = () => page.evaluate(`(() => { const box = document.querySelector("[data-talk-composer] textarea"), send = document.querySelector("[data-talk-composer] button[type=submit]"); if (!box || !send) return "입력창이 없어요"; if (box.disabled || box.readOnly) return "입력창이 막혀 있어요"; const hit = el => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && r.bottom <= innerHeight + 1 && top && el.contains(top); }; return hit(box) && hit(send) ? "" : "입력창 · 보내기 단추가 가려져 있어요"; })()`);
      const talkCheck = async name => { const problem = await composer(); if (problem) violations.push(`${width}px · ${name} · ${problem}`); await check(page, name, width); };
      const talkSay = async text => { const input = await page.$("[data-talk-composer] textarea"); await input.click(); await input.type(text, { delay: 2 }); };
      const talkSend = () => page.evaluate(`document.querySelector("[data-talk-composer] button[type=submit]").click()`);
      const talkClear = () => page.evaluate(`(() => { const box = document.querySelector("[data-talk-composer] textarea"); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set; set.call(box, ""); box.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      const userCount = () => page.evaluate(`document.querySelectorAll("[data-talk-message=user]").length`);
      if (!(await page.$("[data-talk-composer] textarea"))) violations.push(`${width}px · 자율 채팅 · 검사 못 함: 화면이 열리지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        // R-FIRST-1 — 첫 대화: 인사 → 할 수 있는 일(AI 말풍선 둘) → 자율 단계 선택지 셋. 빈 화면 칩 없음
        const opening = await page.evaluate(`({ intro: document.querySelectorAll("[data-talk-intro] [data-talk-bubble]").length, choices: document.querySelectorAll("[data-talk-choice] button").length, starters: !!document.querySelector("[data-talk-starters]") })`);
        if (opening.intro !== 2 || opening.choices !== 3 || opening.starters) violations.push(`${width}px · 자율 채팅(첫 대화) · 인사 · 할 수 있는 일 · 자율 단계 선택지가 아니에요(${JSON.stringify(opening)})`);
        await measured(page, width, "자율 채팅(첫 대화)");
        await talkCheck("자율 채팅(첫 대화)");
        // R-INPUT-1 — 빈 칸에서 보내기 원을 눌러도 아무것도 보내지 않는다
        const before = await userCount();
        await talkSend(); await sleep(400);
        if (await userCount() !== before) violations.push(`${width}px · 자율 채팅(빈 칸 보내기) · 글이 없는데 보내졌어요`);
        await talkSay("아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.");
        await talkCheck("자율 채팅(입력 중)");
        await talkSend();
        /*
         * 규칙 ⑥ — 375px: 다른 계정(syn-1)이라 다시 묻는다(같은 기기에서 계정을 바꾸면 다시 묻는다).
         * 1440px: 같은 계정이 375px(다른 기기)에서 이미 동의했다 — 계정 기록으로 다시 묻지 않아야 한다.
         */
        if (mobile) await consentCard(page, width, "자율 채팅(첫 말)");
        else { await sleep(2500); if (await page.$("dialog[data-ai-consent=ask]")) violations.push(`${width}px · 자율 채팅(첫 말) · 다른 기기에서 이미 동의한 계정인데 다시 물었어요`); }
        await page.waitForSelector("[data-talk-choices] button", { timeout: 30000 }).catch(() => {});
        if (!(await page.$("[data-talk-choices] button"))) violations.push(`${width}px · 자율 채팅(질문) · 첫 말 뒤에 질문과 보기 칩이 나오지 않았어요`);
        // 규칙 ⑨ — 실측값(빈 입력창일 때 잰다)
        await measured(page, width, "자율 채팅(대화 중)");
        await talkSay("이 말은 아직 보내지 않은 글이에요");
        await talkCheck("자율 채팅(질문 + 보기 칩)");
        await talkClear();
        await talkSay("사업자등록 해 줘"); await talkSend();
        await page.waitForSelector("[data-talk-card=task]", { timeout: 30000 }).catch(() => {});
        await sleep(1500);
        const taskButtons = await page.evaluate(`(() => { const card = document.querySelector("[data-talk-card=task]"); return card ? [...card.querySelectorAll("button, a")].filter(e => e.getBoundingClientRect().width > 0).length : -1; })()`);
        if (taskButtons !== 1) violations.push(`${width}px · 자율 채팅(작업 카드) · 카드에 단추가 하나가 아니에요(${taskButtons}개)`);
        if (await page.$("dialog[open]")) violations.push(`${width}px · 자율 채팅(작업 카드) · 팝업(dialog)이 떠 있어요`);
        await talkCheck("자율 채팅(작업 카드)");
        await talkSay("할 일 목록 보여 줘"); await talkSend();
        await page.waitForSelector("[data-talk-card=result] button", { timeout: 30000 }).catch(() => {});
        await sleep(800);
        await page.evaluate(`document.querySelector("[data-talk-card=result] button")?.click()`);
        await page.waitForSelector("[data-talk-sheet] iframe", { timeout: 10000 }).catch(() => {});
        await sleep(2500);
        if (!(await page.$("[data-talk-sheet]"))) violations.push(`${width}px · 자율 채팅(시트) · [열기]를 눌러도 시트가 열리지 않았어요`);
        await talkCheck("자율 채팅(결과물 시트)");
        await page.evaluate(`document.querySelector("[data-talk-sheet] header button")?.click()`); await sleep(400);
        /*
         * R-FAIL-1 — 연결이 끊긴 채 보내면: 말풍선은 남고 아래 '전송 안 됨' · 입력창 위 회색 띠 · [다시 보내기] · 빨간 글 없음. 연결되면 저절로 보내져 띠가 사라진다(휴대폰 폭에서).
         */
        if (mobile) {
          await page.setOfflineMode(true);
          await talkSay("연결이 끊긴 채 보낸 말이에요"); await talkSend();
          await page.waitForSelector("[data-talk-band]", { timeout: 10000 }).catch(() => {});
          const cut = await page.evaluate(`({ band: document.querySelector("[data-talk-band]")?.innerText.trim() ?? "", receipt: [...document.querySelectorAll("[data-talk-receipt]")].at(-1)?.innerText.trim() ?? "", resend: [...document.querySelectorAll("button")].some(b => /다시 보내기/.test(b.innerText)), last: [...document.querySelectorAll("[data-talk-message=user]")].at(-1)?.innerText.trim() ?? "", box: document.querySelector("[data-talk-composer] textarea")?.value ?? "" })`);
          if (!cut.band) violations.push(`${width}px · 자율 채팅(보내기 실패) · 입력창 위 회색 띠가 없어요`);
          if (cut.receipt !== "전송 안 됨") violations.push(`${width}px · 자율 채팅(보내기 실패) · 말풍선 아래가 '전송 안 됨'이 아니에요(${cut.receipt})`);
          if (cut.resend) violations.push(`${width}px · 자율 채팅(보내기 실패) · [다시 보내기] 단추가 있어요(저절로 다시 보내야 해요)`);
          if (cut.last !== "연결이 끊긴 채 보낸 말이에요" || cut.box) violations.push(`${width}px · 자율 채팅(보내기 실패) · 말풍선이 남지 않았거나 입력창에 글이 되돌아왔어요(${cut.last} · ${cut.box})`);
          await check(page, "자율 채팅(보내기 실패)", width);
          await page.setOfflineMode(false);
          const resent = await page.waitForFunction(`!document.querySelector("[data-talk-band]") && [...document.querySelectorAll("[data-talk-receipt]")].every(el => el.innerText.trim() !== "전송 안 됨")`, { timeout: 20000 }).then(() => true).catch(() => false);
          if (!resent) violations.push(`${width}px · 자율 채팅(보내기 실패) · 연결이 돌아와도 저절로 보내지지 않았어요`);
          await page.waitForFunction(`!document.querySelector("[data-talk-typing]")`, { timeout: 20000 }).catch(() => {});
          await sleep(800);
        }
        // 412px — 참고 앱 캡처와 같은 폭(1080 / 2.625). 휴대폰 폭에서만(1440 은 틀 안 430)
        if (mobile) {
          await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true }); await sleep(800);
          await measured(page, 412, "자율 채팅(412 · 대화 중)");
          { const problem = await composer(); if (problem) violations.push(`412px · 자율 채팅(412 · 대화 중) · ${problem}`); }
          await check(page, "자율 채팅(412 · 대화 중)", 412);
          await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(500);
        }
        /*
         * 규칙 ⑥ — 철회 · 거부. 설정의 철회와 같은 길(DELETE /api/consent/ai)로 철회하면 다시 묻고, [동의하지 않음]을 눌러도 화면이 깨지지 않는다(입력창이 열려 있다).
         */
        const withdrawn = await page.evaluate(`fetch("/api/consent/ai", { method: "DELETE" }).then(r => r.status)`).catch(() => 0);
        if (withdrawn !== 200) violations.push(`${width}px · 자율 채팅(동의 철회) · 철회가 되지 않았어요(${withdrawn})`);
        await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
        if (await page.$("[data-talk-composer] textarea")) {
          await talkSay("철회한 뒤 보낸 말이에요"); await talkSend();
          if (await consentCard(page, width, "자율 채팅(철회 뒤)", { decline: true })) {
            const problem = await composer();
            if (problem) violations.push(`${width}px · 자율 채팅(동의 안 함 뒤) · ${problem}`);
            await check(page, "자율 채팅(동의 안 함 뒤)", width);
          }
          // 다음 장면을 위해 다시 동의해 둔다
          await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))`).catch(() => {});
        }
      }
    }
    /*
     * 대화 입구(scripts/talk-entry.test.ts 의 화면 쪽) — 손님(syn-ui-*): /plan 은 그대로 · 휴대폰 머리줄의 프로필 시트에 '대화' 없음.
     * 운영자(syn-1): 이 탭에서 /plan 을 처음 열면 /plan/talk · 두 번째 /plan 은 기존 첫 화면 그대로 · 프로필 시트 첫 줄이 '대화'이고 누르면 /plan/talk. 375px 넘침 없음.
     */
    {
      const here = () => pathOf(viewOf(page.top));
      const openSheet = () => page.evaluate(`(() => { const b = [...document.querySelectorAll('button[aria-label^="프로필 메뉴 열기"]')].find(e => e.getBoundingClientRect().width > 0); if (b) b.click(); return !!b; })()`).catch(() => false);
      const sheetRows = () => page.evaluate(`[...document.querySelectorAll('[aria-label="프로필 메뉴 목록"] a, [aria-label="프로필 메뉴 목록"] button')].filter(e => e.getBoundingClientRect().width > 0).map(e => e.innerText.replace(/\\s+/g, " ").trim())`).catch(() => null);
      // 주소 뒤 꼬리(?planId= — 대화 화면이 지금 사업을 붙인다)는 보지 않는다
      const herePath = () => here().split("?")[0];
      const waitPath = async (path, ms) => { for (let i = 0; i < ms / 250 && herePath() !== path; i++) await sleep(250); return herePath() === path; };
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-ui-${width}&next=${encodeURIComponent("/plan")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await sleep(3000);
      if (here() !== "/plan") violations.push(`${width}px · 대화 입구(손님) · 손님의 /plan 이 ${here()} 로 바뀌었어요`);
      else if (!(await openSheet())) violations.push(`${width}px · 대화 입구(손님) · 검사 못 함: 머리줄에 프로필 단추가 없어요`);
      else {
        await sleep(600);
        const rows = await sheetRows();
        if (!rows?.length) violations.push(`${width}px · 대화 입구(손님) · 검사 못 함: 프로필 시트가 열리지 않았어요`);
        else if (rows.includes("대화")) violations.push(`${width}px · 대화 입구(손님) · 손님 프로필 시트에 '대화'가 보여요(${rows.join(", ")})`);
        await check(page, "첫 화면(손님 · 프로필 시트)", width);
      }
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      if (!(await waitPath("/plan/talk", 12000))) violations.push(`${width}px · 대화 입구(운영자) · /plan 을 처음 열었는데 대화로 가지 않았어요(${here()})`);
      else {
        await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
        await check(page, "대화 입구(첫 화면 → 대화)", width);
        await page.goto(`${BASE}/plan`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await sleep(3000);
        if (here() !== "/plan") violations.push(`${width}px · 대화 입구(운영자) · 두 번째 /plan 도 대화로 보냈어요(${here()}) — 대화 화면의 왼쪽 단추 · '새 대화'가 되돌아와요`);
        else if (!(await openSheet())) violations.push(`${width}px · 대화 입구(운영자) · 검사 못 함: 머리줄에 프로필 단추가 없어요`);
        else {
          await sleep(600);
          const rows = await sheetRows();
          if (rows?.[0] !== "대화") violations.push(`${width}px · 대화 입구(운영자) · 프로필 시트 첫 줄이 '대화'가 아니에요(${(rows ?? []).join(", ")})`);
          await check(page, "대화 입구(운영자 프로필 시트)", width);
          await page.evaluate(`[...document.querySelectorAll('[aria-label="프로필 메뉴 목록"] a')].find(e => e.innerText.trim() === "대화")?.click()`).catch(() => {});
          if (rows?.[0] === "대화" && !(await waitPath("/plan/talk", 12000))) violations.push(`${width}px · 대화 입구(운영자) · 프로필 시트의 '대화'를 눌러도 대화가 열리지 않았어요(${here()})`);
        }
      }
    }
    /*
     * 둘러보기(/plan/explore) · 내 설정(/plan/my) — 자율 채팅과 같은 문(운영자 계정 syn-1). 375px 넘침에 더해:
     *   둘러보기  지금 되는 일의 [시작]은 채팅 주소(일감 번호만) 하나 · 준비 중인 일에는 누를 것이 없다(scripts/explore-tasks.test.ts 의 화면 쪽)
     *   내 설정   단계를 고르면 저장되고 새로 열어도 남는다 · 본인 정보 지우기는 아직 눌리지 않는다(scripts/prefs-autonomy.test.ts 의 화면 쪽)
     */
    {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/explore")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-explore-task]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-explore-task]"))) violations.push(`${width}px · 둘러보기 · 검사 못 함: 일감 목록이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        await check(page, "둘러보기(추천)", width);
        await measured(page, width, "둘러보기", "side", "/plan/explore");
        if (mobile) { await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true }); await sleep(600); await check(page, "둘러보기(412)", 412); await measured(page, 412, "둘러보기(412)", "side", "/plan/explore"); await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(400); }
        await page.evaluate(() => document.querySelector("[data-explore-chip=all]")?.click()); await sleep(300);
        const cards = await page.evaluate(`[...document.querySelectorAll("[data-explore-task]")].map(card => ({ id: card.getAttribute("data-explore-task"), state: card.getAttribute("data-state"), links: [...card.querySelectorAll("a")].map(a => a.getAttribute("href")), buttons: card.querySelectorAll("button").length, text: card.innerText }))`);
        if (cards.length < 24) violations.push(`${width}px · 둘러보기(전체) · 일감이 ${cards.length}개뿐이에요(24개 이상이어야 해요)`);
        for (const card of cards) {
          if (card.state === "ready" && !(card.links.length === 1 && card.links[0] === "/plan/talk?task=" + card.id && card.buttons === 0)) violations.push(`${width}px · 둘러보기(전체) · ${card.id}: [시작]이 채팅으로 가는 링크 하나가 아니에요(${card.links.join(", ")})`);
          if (card.state !== "ready" && (card.links.length || card.buttons || !/준비 중/.test(card.text))) violations.push(`${width}px · 둘러보기(전체) · ${card.id}: 준비 중인 일에 누를 것이 있거나 '준비 중' 표시가 없어요`);
          if (/\d[\d,]*\s*명|요청했|후기|별점/.test(card.text)) violations.push(`${width}px · 둘러보기(전체) · ${card.id}: 집계 숫자 · 후기 글이 보여요`);
        }
        if (!cards.some(card => card.state === "ready") || !cards.some(card => card.state === "soon")) violations.push(`${width}px · 둘러보기(전체) · 지금 되는 일과 준비 중인 일이 둘 다 보여야 해요`);
        await check(page, "둘러보기(전체)", width);
      }
      /*
       * 사업 구경(둘러보기 아래 '이런 사업은 어때요' · 목업) — scripts/explore-showcase.test.ts 의 화면 쪽.
       *   모든 카드에 '예시' · 걸러 보기가 실제로 걸러진다 · 상세 맨 위 '예시로 만든 사업이에요'
       *   죽은 단추 없음: 상세의 모든 단추를 하나씩 눌러 화면(글 · aria-pressed · aria-expanded)이 바뀌는지 본다(이미 고른 보기 칩은 빼고)
       *   조각투자(모의): 안내 줄 '모의 투자예요 · 실제 돈이 오가지 않아요' · 입력칸 없음 · 금액을 고르면 계산이 바뀐다 · 모의 투자가 남는다
       */
      {
        await page.goto(`${BASE}/plan/explore`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.waitForSelector("[data-showcase-card]", { timeout: 20000 }).catch(() => {});
        if (!(await page.$("[data-showcase-card]"))) violations.push(`${width}px · 사업 구경 · 검사 못 함: 카드가 뜨지 않았어요`);
        else {
          const cardInfo = () => page.evaluate(() => [...document.querySelectorAll("[data-showcase-card]")].map(card => ({ id: card.getAttribute("data-showcase-card"), href: card.getAttribute("href"), text: card.innerText })));
          if (!(await page.evaluate(() => /예시로 만든 사업이에요/.test(document.querySelector("[data-showcase-section]")?.innerText ?? "")))) violations.push(`${width}px · 사업 구경 · 목록 머리에 '예시로 만든 사업이에요'가 없어요`);
          for (const card of await cardInfo()) {
            if (!/예시/.test(card.text)) violations.push(`${width}px · 사업 구경 · ${card.id}: 카드에 '예시' 표시가 없어요`);
            if (card.href !== `/plan/explore/showcase/${card.id}`) violations.push(`${width}px · 사업 구경 · ${card.id}: 카드가 상세로 가지 않아요(${card.href})`);
          }
          await page.evaluate(() => document.querySelector("[data-showcase-section]")?.scrollIntoView());
          await check(page, "사업 구경(목록)", width);
          const before = (await cardInfo()).length;
          await page.evaluate(() => document.querySelector("[data-showcase-more]")?.click()); await sleep(300);
          if ((await cardInfo()).length <= before) violations.push(`${width}px · 사업 구경 · [더 보기]를 눌러도 카드가 늘지 않았어요`);
          await page.evaluate(() => document.querySelector("[data-showcase-chip=pet]")?.click()); await sleep(300);
          const pets = await cardInfo();
          if (!pets.length || pets.some(card => !/반려동물/.test(card.text))) violations.push(`${width}px · 사업 구경 · '반려동물'을 골라도 다른 업종이 보여요`);
          // 1440px 는 틀 안 화면이라 page.select 대신 화면 안에서 고른다(React 가 알아채게 change 를 보낸다)
          await page.evaluate(() => { const el = document.querySelector("[data-showcase-filter=stage]"); if (!el) return; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, "open"); el.dispatchEvent(new Event("change", { bubbles: true })); }); await sleep(300);
          const open = await cardInfo();
          if (!open.length || open.some(card => !/영업 중/.test(card.text))) violations.push(`${width}px · 사업 구경 · '영업 중'을 골라도 다른 단계가 보여요`);
          await check(page, "사업 구경(걸러 보기)", width);
        }
        // 상세 — 죽은 단추 없음
        const shot = () => page.evaluate(() => { const root = document.querySelector("[data-side-screen]"); return root ? root.innerText + "|" + [...root.querySelectorAll("[aria-pressed],[aria-expanded]")].map(el => `${el.getAttribute("aria-pressed")}${el.getAttribute("aria-expanded")}`).join("") : ""; });
        const liveButtons = "[data-side-screen] button:not([disabled])";
        for (const id of ["sodam-banchan", "turns-on-again", "wheel-bunsik"]) {
          await page.goto(`${BASE}/plan/explore/showcase/${id}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
          await page.waitForSelector(`[data-showcase-detail="${id}"]`, { timeout: 20000 }).catch(() => {});
          if (!(await page.$(`[data-showcase-detail="${id}"]`))) { violations.push(`${width}px · 사업 구경 상세 · ${id}: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`); continue; }
          if (!(await page.evaluate(() => /예시로 만든 사업이에요/.test(document.querySelector("[data-showcase-example]")?.innerText ?? "")))) violations.push(`${width}px · 사업 구경 상세 · ${id}: 맨 위에 '예시로 만든 사업이에요'가 없어요`);
          for (const href of await page.evaluate(() => [...document.querySelectorAll("[data-side-screen] a")].map(a => a.getAttribute("href") || ""))) if (!href || href === "#" || /^javascript:/i.test(href)) violations.push(`${width}px · 사업 구경 상세 · ${id}: 갈 곳 없는 링크(${href})`);
          const start = await page.evaluate(() => document.querySelector("[data-showcase-action=start]")?.getAttribute("href"));
          if (start !== `/plan/talk?showcase=${id}`) violations.push(`${width}px · 사업 구경 상세 · ${id}: [이 사업처럼 시작하기]가 사업 번호만 싣고 채팅으로 가지 않아요(${start})`);
          await check(page, `사업 구경 상세(${id})`, width);
          // 단추를 하나씩 — 누른 뒤 새로 열린 단추도 센다(최대 60번)
          for (let index = 0, guard = 0; guard < 60; guard++, index++) {
            const target = await page.evaluate((selector, i) => { const b = [...document.querySelectorAll(selector)].filter(el => el.getBoundingClientRect().width > 0)[i]; return b ? { label: (b.innerText || b.getAttribute("aria-label") || "").trim().slice(0, 24), skip: Boolean(b.closest("[role=group]")) && b.getAttribute("aria-pressed") === "true" } : null; }, liveButtons, index);
            if (!target) break;
            if (target.skip) continue;
            const was = await shot();
            await page.evaluate((selector, i) => [...document.querySelectorAll(selector)].filter(el => el.getBoundingClientRect().width > 0)[i]?.click(), liveButtons, index);
            await sleep(250);
            if ((await shot()) === was) violations.push(`${width}px · 사업 구경 상세 · ${id}: '${target.label}' 단추를 눌러도 아무것도 바뀌지 않아요`);
          }
        }
        // 조각투자(모의) — 지분형 사업에서
        await page.goto(`${BASE}/plan/explore/showcase/turns-on-again`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.waitForSelector("[data-showcase-toggle=invest]", { timeout: 20000 }).catch(() => {});
        await page.evaluate(() => document.querySelector("[data-showcase-toggle=invest]")?.click()); await sleep(300);
        if (await page.$("[data-showcase-action=invest-cancel]")) { await page.evaluate(() => document.querySelector("[data-showcase-action=invest-cancel]")?.click()); await sleep(300); }
        const panel = await page.evaluate(() => { const p = document.querySelector("[data-showcase-panel=invest]"); return p ? { text: p.innerText, fields: p.querySelectorAll("input, select, textarea, [contenteditable]").length } : null; });
        if (!panel) violations.push(`${width}px · 조각투자 · 펼침이 열리지 않았어요`);
        else {
          if (!/모의 투자예요 · 실제 돈이 오가지 않아요/.test(panel.text)) violations.push(`${width}px · 조각투자 · '모의 투자예요 · 실제 돈이 오가지 않아요' 줄이 없어요`);
          if (panel.fields) violations.push(`${width}px · 조각투자 · 입력칸이 ${panel.fields}개 있어요(금액은 단추로만 · 결제 · 계좌 칸 금지)`);
          if (/계좌|카드 ?번호|송금하|본인 ?확인|연락처/.test(panel.text)) violations.push(`${width}px · 조각투자 · 결제 · 계좌 · 본인확인 말이 보여요`);
          const calc = () => page.evaluate(() => document.querySelector("[data-showcase-calc]")?.innerText ?? "");
          const first = await calc();
          await page.evaluate(() => document.querySelector("[data-showcase-amount='5000']")?.click()); await sleep(250);
          const after = await calc();
          if (after === first || !/5주/.test(after)) violations.push(`${width}px · 조각투자 · 5,000원을 골라도 예상 계산이 바뀌지 않아요`);
          await check(page, "사업 구경(조각투자)", width);
          await page.evaluate(() => document.querySelector("[data-showcase-action=invest]")?.click()); await sleep(400);
          if (!/5,000원/.test(await page.evaluate(() => document.querySelector("[data-showcase-pledge]")?.innerText ?? ""))) violations.push(`${width}px · 조각투자 · 모의 투자를 눌러도 남지 않았어요`);
          await page.evaluate(() => document.querySelector("[data-showcase-action=invest-cancel]")?.click()); await sleep(300);
        }
      }
      await page.goto(`${BASE}/plan/my`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-my-autonomy]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-my-autonomy]"))) violations.push(`${width}px · 내 설정 · 검사 못 함: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        await check(page, "내 설정", width);
        await measured(page, width, "내 설정", "side", "/plan/my");
        if (mobile) { await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true }); await sleep(600); await check(page, "내 설정(412)", 412); await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(400); }
        const level = () => page.evaluate(`document.querySelector("[data-my-autonomy]")?.getAttribute("data-my-autonomy")`);
        const pick = async id => { await page.evaluate(`document.querySelector("[data-autonomy-option=${id}] input")?.click()`); await page.waitForFunction(`!document.querySelector("[data-my-autonomy]")?.hasAttribute("aria-busy") && document.querySelector("[data-my-autonomy] [role=status]")?.textContent`, { timeout: 10000 }).catch(() => {}); };
        const sections = await page.evaluate(`[...document.querySelectorAll("[data-my-section]")].map(el => el.getAttribute("data-my-section"))`);
        for (const need of ["usage", "autonomy", "links", "alerts", "account", "help", "privacy", "erase"]) if (!sections.includes(need)) violations.push(`${width}px · 내 설정 · '${need}' 묶음이 없어요`);
        if (!(await page.evaluate(`/결제.*송금.*제출.*삭제/.test(document.querySelector("[data-my-autonomy]")?.innerText ?? "")`))) violations.push(`${width}px · 내 설정 · '결제 · 송금 · 최종 제출 · 삭제는 먼저 물어요' 줄이 없어요`);
        if (await page.evaluate(`document.querySelector("[data-my-erase]")?.querySelectorAll("a, button:not([data-my-soon])").length`)) violations.push(`${width}px · 내 설정 · 본인 정보 지우기에 준비 중 줄 말고 누를 것이 있어요(아직 지우는 길이 없어요)`);
        /* 죽은 줄 없음(scripts/settings-menu.test.ts 의 화면 쪽) — 주소 줄은 열어 보면 화면이 뜨고, 준비 중 줄은 누르면 '준비 중이에요. 지금은 …'이 보인다 */
        const rowLinks = await page.evaluate(`[...new Set([...document.querySelectorAll("[data-my-row]")].map(a => a.getAttribute("href")))]`);
        /* AI 국외 이전 동의 줄 — 개인정보 · 보안 묶음 안에서 표(PRIVACY_ROWS)로 그리고, 철회 · 다시 동의 단추가 보인다 */
        if (!(await page.waitForFunction(`!!document.querySelector("[data-my-section=privacy] [data-my-control=ai-consent] button")`, { timeout: 10000 }).then(() => true).catch(() => false))) violations.push(`${width}px · 내 설정 · 개인정보 · 보안에 AI 동의 철회 줄이 없어요`);
        if (rowLinks.length < 8) violations.push(`${width}px · 내 설정 · 메뉴 줄이 ${rowLinks.length}개뿐이에요(8개 이상이어야 해요)`);
        for (const href of rowLinks) {
          const status = await page.evaluate(`fetch(${JSON.stringify(href)}, { credentials: "include", redirect: "follow" }).then(res => res.status).catch(() => 0)`);
          if (!(status >= 200 && status < 400)) violations.push(`${width}px · 내 설정 · '${href}' 줄을 열면 화면이 뜨지 않아요(${status})`);
        }
        for (const id of await page.evaluate(`[...document.querySelectorAll("[data-my-soon]")].map(b => b.getAttribute("data-my-soon"))`)) {
          await page.evaluate(`document.querySelector("[data-my-soon=${id}]")?.click()`); await sleep(150);
          if (!/^준비 중이에요\. 지금은 /.test(await page.evaluate(`document.querySelector("[data-my-soon-note=${id}]")?.textContent ?? ""`))) violations.push(`${width}px · 내 설정 · 준비 중 줄 '${id}'을 눌러도 '준비 중이에요. 지금은 …'이 안 보여요`);
        }
        await check(page, "내 설정(준비 중 줄 연 뒤)", width);
        /* 대신 하는 일 알림 스위치 — 누르면 저장되고 새로 열어도 남는다(scripts/settings-store.test.ts 의 화면 쪽) */
        const switchOn = () => page.evaluate(`document.querySelector("[data-my-switch=hidden] input")?.checked`);
        if (await page.evaluate(`document.querySelectorAll("[data-my-switch] input[role=switch]").length`) !== 3) violations.push(`${width}px · 내 설정 · 작업 알림 스위치가 세 개가 아니에요`);
        else {
          const before = await switchOn();
          await page.evaluate(`document.querySelector("[data-my-switch=hidden] input")?.click()`);
          await page.waitForFunction(`!document.querySelector("[data-my-work-alerts]")?.hasAttribute("aria-busy") && document.querySelector("[data-my-work-alerts] [role=status]")?.textContent`, { timeout: 10000 }).catch(() => {});
          if (await switchOn() === before) violations.push(`${width}px · 내 설정 · '알림에 내용 숨기기'를 눌러도 바뀌지 않았어요`);
          await page.reload({ waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
          await page.waitForSelector("[data-my-switch=hidden] input", { timeout: 20000 }).catch(() => {});
          if (await switchOn() === before) violations.push(`${width}px · 내 설정 · 바꾼 알림 설정이 새로 연 뒤에 남지 않았어요`);
          await check(page, "내 설정(알림 스위치 바꾼 뒤)", width);
          await page.evaluate(`document.querySelector("[data-my-switch=hidden] input")?.click()`);
          await page.waitForFunction(`!document.querySelector("[data-my-work-alerts]")?.hasAttribute("aria-busy") && document.querySelector("[data-my-work-alerts] [role=status]")?.textContent`, { timeout: 10000 }).catch(() => {});
        }
        if (!/^\/plan\/agent\/connections/.test(await page.evaluate(`document.querySelector("[data-my-connections]")?.getAttribute("href") ?? ""`))) violations.push(`${width}px · 내 설정 · 연결 줄이 '앱 · 서비스 연결' 화면으로 가지 않아요`);
        await pick("max_auto");
        if (await level() !== "max_auto") violations.push(`${width}px · 내 설정 · '최대한 알아서'를 눌러도 바뀌지 않았어요(${await level()})`);
        await check(page, "내 설정(단계 바꾼 뒤)", width);
        await page.reload({ waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.waitForSelector("[data-my-autonomy]", { timeout: 20000 }).catch(() => {});
        if (await level() !== "max_auto") violations.push(`${width}px · 내 설정 · 고른 단계가 새로 연 뒤에 남지 않았어요(${await level()})`);
        await pick("ask_irreversible");
      }
      await peopleAndFiles(page, width, mobile);
    }
    await context.close();
  }
} finally { await browser.close(); }

console.log(`본 화면: ${seenScreens.join(", ")}`);
if (violations.length) { console.error(`화면 규칙 위반 ${violations.length}개:\n  ${violations.join("\n  ")}`); process.exit(1); }
console.log("ui rules: 대비 · 휴대폰 폭 넘침(375 · 412) · 자율 채팅 실측 · 휴대폰 틀 위반 없음");
