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
 *   ⑧ 대화 입구(2026-12-04 사장님: "대화 기능도 API는 다 추가해 놓고 왜 없냐") — 대화를 쓸 수 있는 계정은 /plan 을 열 때마다 대화로 가고(고리 없음) 옛 화면(내 사업)의 휴대폰 프로필 시트 첫 줄이 '대화'(scripts/talk-entry.test.ts 의 화면 쪽).
 *   ⑨ 자율 채팅(/plan/talk) · 둘러보기 · 내 설정의 틀과 대화 부품은 참고 앱 실측값 그대로(표는 lib/talk/measured.json):
 *      아래 탭 줄 54 · 아이콘만 · 5칸 ⑫(고른 칸 #000 / 나머지 #B2B2B2) · 머리줄 44 원 · 로고 원 54 · 새 대화 단추 없음 · AI 말풍선 #F4F4F4 r20 최대 = 화면 − 54 ·
 *      손님 말풍선 그림자 없음 · 입력창 48 알약 #EAEAEA · 보내기 원 35 은 글이 있을 때만 보낸다 · 대화 안 진행 카드 · '끝났어요' 줄 · [화면 보기] 없음 ·
 *      보내기 실패(연결 끊김)에 [다시 보내기] 없이 회색 띠 + '전송 안 됨', 연결되면 저절로 보낸다 · 첫 대화는 인사 → 할 수 있는 일 → 자율 단계 선택지(칩 없음).
 *      접수 질문표 없음(2026-12-04 사장님: "자율채팅으로 가야 해 100%") — 사업 문장 한 번이면 금액 질문 · 보기 칩 없이 다음 단계(계획서 확인 카드)가 나온다(scripts/talk-no-questionnaire.test.ts 의 화면 쪽).
 *      '대화' 입구는 한 화면에 한 벌 — 대화 틀(탭 줄 · ☰ 서랍)에는 기존 메뉴(프로필 시트 단추 · 왼쪽 메뉴)가 없고, 기존 화면에서는 ⑧ 의 프로필 시트 줄이 입구다.
 *      375px 에 더해 412px(참고 앱과 같은 폭)에서도 넘침을 본다.
 *   ⑪ 대화 카드(자율 채팅) — 참고 앱 화면을 픽셀로 잰 값과 실제 계산된 값이 같다(확인 화면 /dev/talk-cards · scripts/approval-card.test.ts · scripts/talk-cards.test.ts).
 *   ⑲ 비교 카드 — 참고 앱 캡처 16-3 의 값(묶음 · 표 · 상품 줄 64 · 74 · › 18)과 계산된 값이 같다(/dev/talk-cards · scripts/ui-rules-compare-card.mjs · scripts/talk-compare-card.test.ts). 375 · 412px.
 *      승인 카드: 모서리 28 · 단추 높이 44 · 사이 8 · 색 / 선택지 카드: 회색 묶음 r22 · 흰 줄 40 r14 · 사이 4 · 번호 칸 24 / 서버 브라우저 카드: 회색 r22 · 썸네일 321:158 · 검정 [열기] 42 · 만료 모양
 *   ⑫ 아래 탭 줄 5칸(2026-12-04 21시 사장님: "… 구조 하단바도 그렇고 다 가져와") — 대화 · 둘러보기 · 사람 · 보관함 · 나 순서 · 칸 72 × 5 가운데 · 지금 화면 칸만 검정(⑨ 의 탭 검사가 다섯 화면 모두에서).
 *   ⑬ 사람(/plan/people) · 보관함(/plan/files) 화면은 참고 앱 실측값 그대로(lib/talk/measured.json people · files · createSheet — 소스 쪽은 scripts/five-tabs-measured.test.ts):
 *      사람   회색 바탕 #F7F7F7 · 제목 22 · 검색 알약 46 #EDEDED · 흰 카드 r21 · 묶음 머리 48(접으면 줄이 숨는다) · 사람 줄 56 · 얼굴 40 · 빈 상태 검정 알약 [직원 연결] = /plan/talk?ask=staff
 *             사람을 더하면 그 묶음에 줄이 생기고 새로 열어도 남는다(이 기기 저장) · 검색이 걸러진다 · 지울 수 있다
 *      보관함 흰 바탕 · 나눔 단추 42(#F3F3F3) · 고른 칸 흰 34 · [미디어]를 누르면 바뀐다 · + 원 44(오른쪽 16 · 탭 줄 위 15) → 만들기 시트 3줄(88 · 타일 48) = 대화 초안 주소(?ask=)
 *      둘 다 375 · 412px 넘침 없음. 결과물 스위치를 켠 운영자면 만들기 시트 맨 위에 참고 앱 세 줄(문서 · 이미지 · 미니앱)이 먼저.
 *   ⑭ 받아쓰기 🎤 · 전화 대행 — 실측 자리 · 크기의 🎤(음성이 꺼진 계정엔 없음), 번호와 부탁 → 승인 카드 → [걸기] → 머리줄 한 줄 → 결과 말풍선(scripts/ui-rules-voice-phone.mjs · 휴대폰 폭에서)
 *   ⑮ 기억(대화 상대 프로필 · 기억 하나)은 참고 앱 실측값 그대로(lib/talk/memory-measured.json — 엔진 · 문 · 탈퇴는 scripts/talk-memory.test.ts):
 *      대화 머리줄 가운데(로고 · 이름) = 프로필 링크 · 대화에서 '…기억해' → 그 차례에 '기억해 둘게요' → 프로필 기억 칸에 카드 · '…잊어' → 카드가 사라진다.
 *      프로필  아래 탭 줄 없음 · ← 원 44(왼 16) · 로고 원 80(← 와 같은 위끝) · 이름 19 굵게 · 나눔 단추 42 #F3F3F3(고른 칸 흰 34 · 아이콘만 셋, 기억 칸이 골라져 열림) ·
 *              묶음 제목 18 굵게 · 날짜 줄 14 #999999 + 개수 12 #CCCCCC · 카드 #FAFAFA r20 좌우 16 사이 6 · 높이 78(제목 한 줄)/98(두 줄) · 제목 17 굵게 · 요약 14 #969696 한 줄
 *              (위끝에서 이름 가운데 103 · 나눔 단추 130 · 묶음 제목 가운데 206 · 날짜 줄 가운데 237 · 첫 카드 254, ±2)
 *      상세    ← 원 = 기억 목록 · 제목 22 굵게 · 날짜 · 시각 15 #7F7F7F · 본문 17(줄 19.4 · 문단 사이 12). 375 · 412px 넘침 없음.
 *   ⑯ 결과물(미니앱 — 확인 화면 /dev/artifacts) — 대화 안 미니앱 카드가 참고 앱 실측 12-1-f 값 그대로, 미니앱 틀은 두 겹 sandbox(allow-same-origin 없음)라
 *      시험 앱이 쿠키 · 부모 문서 · indexedDB 에 닿지 못하고 바깥 요청 · 이동이 0건, 저장 칸 쓰기만 넘어온다(lib/artifacts/miniapp.ts · scripts/artifacts.test.ts).
 *   ⑰ 대화 카드 안 단추는 참고 앱에서 잰 부품만 — 승인 카드 단추 44 · 서버 브라우저 카드 [열기] 42 · 선택지 줄 · 둘러보기 칩 32 중 하나, 그라데이션 없음, '사업계획서 만들기' 카드는 승인 카드 모양
 *      (확인 화면 /dev/talk-cards · scripts/ui-rules-talk-card-parts.mjs · 소스 쪽 scripts/talk-card-parts.test.ts). 375 · 412px 넘침 없음.
 *   ⑱ 사람 프로필(사람 줄을 누르면 — 크기는 참고 앱 실측 12-4, 색 · 단추 모양은 2026-12-17 사람 탭 새 모양): 흰 바탕 · ← ⋯ 44 · 얼굴 100 · 이름 21 · 납작한 파란 단추 48 · 가는 선 r24 카드 줄 52 · ⋯ 메뉴 '연락처 삭제' /
 *      공개 범위 단계 화면(흰 바탕) 줄 69 · 라디오 20 · 고르면 저장 / '자세히' 시트 넘기기 · 예시 상자 · 파란 단추 63(scripts/ui-rules-person-profile.mjs · 소스 쪽 scripts/person-profile.test.ts · scripts/rule-person-v2.test.ts). 375 · 412px.
 *   ⑳ 자율 채팅에 더한 화면(길게 누르기 반응 줄 · 선택 · 링크 미리보기 · 첨부 줄)은 참고 앱 실측값 그대로 — scripts/ui-rules-talk-extras.mjs(375 · 412px). UI_RULES_SHOTS=폴더 이면 장면 캡처를 남긴다.
 *   ㉑ 기기 안 브라우저 화면(2026-12-04 사장님: 막는 사이트는 "사용자 내부 브라우저 직접 켜서 컨트롤하고 다시 앱으로") — 넘겨받기 화면(명세 10 §2-9) 틀 · 값 그대로:
 *      검정 전체 화면 · 위 흰 원 44(← · AI 차례에만 [멈추기]) · 손님 차례에만 흰 알약 [다 했어요] 135×54 r27 17 굵게 · 앱 안 브라우저 자리는 위 원 아래 12 ~ 아래 알약 위 12.
 *      확인 화면 /dev/device-browser?fixture=agent|human(합성 미리보기 전용) · 375 · 412px 넘침 없음. 소스 · 동작 규칙은 scripts/device-browser.test.ts
 *   실측 값 맞추기(14 문서 3장 X- · Y- 행 — 표 lib/talk/measured-values.json · scripts/ui-rules-measured-values.mjs · 소스 쪽 scripts/measured-values.test.ts) — 말풍선 → 카드 2 · 결과물 시트 · 아래 시트 손잡이 · 제목
 *   프로필 3칸(한 일 · 예약한 작업 · 기억)은 폴더 규칙 scripts/ui-rules.d/profile-tabs.mjs(375 · 412px — 칸 셋 · 예약 상세 · ⋮ · 지우기 확인 창 · 멈춤 ↔ 다시 켜기 · 고치기는 대화로 · 달력)
 * 주요 화면: 홈(로그인 전) → 대화(첫 말 · 질문 · 질문 도중 실행 부탁) → 사업 방향 → 결제 화면 → 실행판 · 앱 · 서비스 연결 · 준비 화면 · 사무실 주소 찾기(/plan/agent) → 자율 채팅(/plan/talk). 375px · 1440px 둘 다.
 * 합성 미리보기(가짜 AI · 메모리 DB)에 붙어 돈다. 운영과 같은 빌드로 볼 것: bash scripts/preview/build.sh && bash scripts/preview/start.sh 60207
 *   node scripts/ui-rules.mjs http://127.0.0.1:60207     (CHROME_PATH 로 크롬 위치를 바꿀 수 있다)
 * 위반이 하나라도 있으면 목록을 보이고 1로 끝난다(PR 검사가 막힌다).
 */
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { voicePhoneRule } from "./ui-rules-voice-phone.mjs";
import { talkCardParts } from "./ui-rules-talk-card-parts.mjs";
import { personProfile } from "./ui-rules-person-profile.mjs";
import { own } from "../lib/look/own-look.mjs";
import { tl, tlRgb } from "../lib/look/toss.mjs";
import { compareCardRule } from "./ui-rules-compare-card.mjs";
import { talkExtras } from "./ui-rules-talk-extras.mjs";
import { measuredValues } from "./ui-rules-measured-values.mjs";
import { ANSWERED_CELLS, cellLook } from "./answered-card-cells.mjs";
import { openTune, pickPart, tune } from "./explore-pick.mjs";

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
// 네 탭 새 모양(2026-12-16 사장님 "기능은 살리되 다른 플랫폼처럼") — 일부러 바꾼 값은 참고 앱 실측 대신 이 표의 seen 과 견준다
const NEWLOOK = JSON.parse(readFileSync(new URL("../lib/look/tabs-look.json", import.meta.url), "utf8")).seen;
const seenRgb = (c) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
// 새 모양의 뜻(2026-12-25 사장님 "AI특유 슬롭 디자인쓰지말고 … 그걸로 다바꿔") — 색 · 모서리 토큰의 값은 이 표가 정본이다
const EDITORIAL = JSON.parse(readFileSync(new URL("../lib/look/editorial.json", import.meta.url), "utf8")), ET = EDITORIAL.tokens;
const hexRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255})`; };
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
    if (links.map(a => a.getAttribute("href")).join(" ") !== want) out.push("탭 칸이 대화 · 찾아보기 · 사람 · 모음함 · 내 설정 다섯이 아니에요(" + links.map(a => a.getAttribute("href")).join(", ") + ")");
    // 우리 모양(lib/look/own-look.json tabs.label · tabs.names) — 아이콘 아래 작은 이름(참고 앱은 글자 없음). 칸(72 × 54) 안 · 고른 칸 검정 · 나머지 회색
    const OWN_NAMES = ${JSON.stringify(own("tabs.names"))}, OWN_LABEL = ${JSON.stringify(own("tabs.label"))};
    if (links.length && !near(links[0].getBoundingClientRect().left, (W - M.tabBar.cell * links.length) / 2)) out.push("탭 칸이 가운데가 아니에요(첫 칸 왼쪽 " + Math.round(links[0].getBoundingClientRect().left) + ")");
    for (const a of links) {
      const r = a.getBoundingClientRect(), svg = a.querySelector("svg"), on = a.getAttribute("aria-current") === "page";
      const label = a.querySelector("[data-talk-tab-label]"), lr = label?.getBoundingClientRect(), index = links.indexOf(a);
      if (!label || (label.innerText || "").trim() !== OWN_NAMES[index]) out.push("탭 이름 글자가 '" + OWN_NAMES[index] + "' 가 아니에요(" + (label?.innerText || "없음") + ")");
      else {
        if (cs(label).fontSize !== OWN_LABEL + "px") out.push("탭 이름 글자 " + cs(label).fontSize + " ≠ " + OWN_LABEL + "px");
        if (lr.left < r.left - 0.5 || lr.right > r.right + 0.5 || lr.bottom > r.bottom + 0.5 || label.scrollWidth > label.clientWidth + 1) out.push("탭 이름 '" + OWN_NAMES[index] + "' 이 칸을 넘어요");
        if (cs(label).color !== rgb(on ? M.tabBar.on : ${JSON.stringify(ET["--ui-sub"])})) out.push((on ? "고른" : "안 고른") + " 탭 이름 색 " + cs(label).color);
      }
      if (!near(r.width, M.tabBar.cell) || !near(r.height, M.tabBar.height)) out.push("탭 칸 " + r.width + "×" + r.height + " ≠ " + M.tabBar.cell + "×" + M.tabBar.height);
      if (!svg || !near(svg.getBoundingClientRect().width, M.tabBar.icon)) out.push("탭 아이콘이 " + M.tabBar.icon + "px 이 아니에요");
      if (cs(a).color !== rgb(on ? M.tabBar.on : M.tabBar.off)) out.push((on ? "고른" : "안 고른") + " 탭 색 " + cs(a).color);
      if (on !== (a.getAttribute("href") === current)) out.push("고른 탭이 지금 화면(" + current + ")이 아니에요");
    }
  }
  // 가운데는 비운다 — 로고 원 · 이름 알약 · 프로필 링크 없음(2026-12-05 사장님, 프로필은 ☰ 메뉴 한 줄). 미니앱 화면만 캐릭터 원(scripts/ui-rules.d/head-button-look.mjs)
  const head = document.querySelector("[data-talk-head]"), menu = head?.querySelector("[data-talk-menu-button]"), logo = head?.querySelector("[data-talk-logo]");
  if (head && head.querySelector("[data-talk-profile-link]")) out.push("머리줄 가운데에 프로필 링크가 있어요 — ☰ 메뉴 한 줄로");
  if (head && logo && !head.closest("[data-miniapp-screen]")) out.push("머리줄 가운데에 로고 원이 있어요(미니앱 화면만)");
  if (!head || !menu) out.push("머리줄(☰ 원)이 없어요");
  else {
    if (cs(head).backgroundColor !== "rgba(0, 0, 0, 0)") out.push("머리줄에 막대 바탕이 있어요(" + cs(head).backgroundColor + ")");
    const m = menu.getBoundingClientRect(), l = logo?.getBoundingClientRect();
    if (!near(m.width, M.frame.button) || !near(m.height, M.frame.button) || !near(m.left, M.frame.side)) out.push("☰ 원 " + m.width + "×" + m.height + " · 왼쪽 " + m.left + " ≠ 44×44 · 16");
    if (cs(menu).borderTopColor !== rgb(M.frame.buttonBorder)) out.push("☰ 원 테두리 " + cs(menu).borderTopColor);
    if (l && (!near(l.width, M.frame.logo) || !near(l.left + l.width / 2, W / 2))) out.push("로고 원 " + l.width + " · 가운데에서 " + Math.round(l.left + l.width / 2 - W / 2) + "px");
  }
  if (document.querySelector("a[href*='new=1'], [aria-label='새 대화']")) out.push("새 대화 단추가 있어요");
  // '대화' 입구는 한 화면에 한 벌 — 대화 틀 안에 기존 메뉴(프로필 시트 단추 · 왼쪽 메뉴)가 같이 있으면 '대화' 줄이 두 군데(탭 줄 · 프로필 시트)가 된다
  const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  if ([...document.querySelectorAll("button[aria-label^='프로필 메뉴 열기'], [aria-label='프로필 메뉴 목록']")].some(shown)) out.push("대화 틀에 기존 프로필 메뉴가 있어요('대화' 입구가 두 벌)");
  // 둘러보기 [시작](/plan/talk?task=)은 입구가 아니다 — 이름이 '대화'인 링크만 센다(서랍은 닫혀 있으면 그리지 않는다)
  const talkLinks = [...document.querySelectorAll("a[href^='/plan/talk']")].filter(a => shown(a) && !a.closest("[data-talk-tabs]") && (a.innerText || a.getAttribute("aria-label") || "").trim() === "대화");
  if (talkLinks.length) out.push("탭 줄 밖에 '대화' 링크가 " + talkLinks.length + "개 보여요");
  if (screen === "talk") {
    // 답 글 · 카드 · 입력칸의 왼 끝은 한 줄(2026-12-25 새 모양 --tl-side)
    const SIDE = ${parseFloat(tl("--tl-side"))};
    const ai = document.querySelector("[data-talk-message=assistant] [data-talk-bubble]");
    if (!ai) out.push("AI 말풍선이 없어요");
    else {
      const s = cs(ai), r = ai.getBoundingClientRect();
      // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: AI 말풍선 바탕은 회색 대화 바탕 위 흰색(lib/look/ours.json toss --tl-bubble · 실측 M.bubble.ai 는 registry 에 그대로)
      if (s.backgroundColor !== ${JSON.stringify(tlRgb("--tl-bubble"))}) out.push("AI 말풍선 바탕 " + s.backgroundColor + " ≠ " + ${JSON.stringify(tl("--tl-bubble"))});
      if (s.borderTopLeftRadius !== M.bubble.radius + "px") out.push("AI 말풍선 모서리 " + s.borderTopLeftRadius);
      if (s.boxShadow !== "none" || parseFloat(s.borderTopWidth)) out.push("AI 말풍선에 테두리 · 그림자가 있어요");
      if (!near(r.left, SIDE)) out.push("AI 말풍선 왼쪽 " + r.left + " ≠ " + SIDE);
      if (r.width > W - M.bubble.side - M.bubble.farSide + 1) out.push("AI 말풍선 폭 " + Math.round(r.width) + " > 화면 − 54(" + (W - 54) + ")");
      if (s.paddingLeft !== ${JSON.stringify(tl("--tl-answer-pad"))} || s.paddingTop !== M.bubble.padY + "px") out.push("AI 말풍선 안쪽 " + s.paddingTop + " " + s.paddingLeft + " ≠ 10 · 상자 없는 답(" + ${JSON.stringify(tl("--tl-answer-pad"))} + ")");
    }
    const me = document.querySelector("[data-talk-message=user]");
    if (me) {
      const s = cs(me), r = me.getBoundingClientRect();
      if (s.boxShadow !== "none") out.push("손님 말풍선에 그림자가 있어요(" + s.boxShadow + ")");
      if (s.borderTopLeftRadius !== M.bubble.radius + "px") out.push("손님 말풍선 모서리 " + s.borderTopLeftRadius);
      if (!near(r.right, W - SIDE)) out.push("손님 말풍선 오른쪽 " + r.right + " ≠ 화면 − " + SIDE);
      if (r.width > W - M.bubble.side - M.bubble.farSide + 1) out.push("손님 말풍선 폭 " + Math.round(r.width) + " > 화면 − 54");
    }
    const composer = document.querySelector("[data-talk-composer]"), send = composer?.querySelector("button[type=submit]"), box = composer?.querySelector("textarea");
    if (!composer || !send || !box) out.push("입력창이 없어요");
    else {
      const s = cs(composer), r = composer.getBoundingClientRect(), b = send.getBoundingClientRect();
      if (!box.value && !near(composer.clientHeight /* 가는 테 안쪽 */, M.input.height)) out.push("빈 입력창 높이 " + composer.clientHeight + " ≠ 48");
      // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 입력창 바탕은 흰색(lib/look/ours.json toss --tl-composer · 실측 M.input.background 는 registry 에 그대로)
      if (s.borderTopLeftRadius !== ${JSON.stringify(tl("--tl-composer-radius"))} || s.borderTopWidth !== "1px" || s.backgroundColor !== ${JSON.stringify(tlRgb("--tl-composer"))}) out.push("입력창 " + s.borderTopLeftRadius + " · " + s.backgroundColor + " ≠ 테 1 · r" + ${JSON.stringify(tl("--tl-composer-radius"))} + " · " + ${JSON.stringify(tl("--tl-composer"))});
      if (!near(r.left, M.input.side) || !near(r.right, W - M.input.side)) out.push("입력창 좌우 " + r.left + "~" + r.right + " ≠ 16 · 화면 − 16");
      if (!near(b.width, M.input.circle) || cs(send).backgroundColor !== rgb(M.input.circleColor) || cs(send).borderTopLeftRadius !== ${JSON.stringify(tl("--tl-send-radius"))}) out.push("보내기 " + b.width + " · " + cs(send).backgroundColor + " · r" + cs(send).borderTopLeftRadius + " ≠ 35 검정 네모");
      if (!near(W - M.input.side - M.input.circleInset - b.right, 0)) out.push("보내기 원이 입력창 오른쪽 안쪽 6 이 아니에요");
      if (bar && !near(bar.getBoundingClientRect().top - r.bottom, M.input.toTabBar)) out.push("입력창 → 탭 줄 " + Math.round(bar.getBoundingClientRect().top - r.bottom) + " ≠ 5");
    }
    const thread = document.querySelector("[data-talk-thread]");
    if (thread) {
      if (thread.querySelector("[data-talk-card=work][data-folded]")) out.push("대화 안에 일 카드의 접힌 줄(끝났어요 · 준비하는 중)이 있어요");
      // 진행은 대화 안 '생각하는 중' 덩어리에만(2026-12-06 사장님 결정) — 옛 상태 줄 · 일 진행 줄을 덩어리 밖에 그리지 않는다
      if (thread.querySelector("[data-talk-activity], [data-talk-work-line]")) out.push("대화 안에 덩어리 밖 진행 상태 줄이 있어요(생각하는 중 덩어리에만)");
      if ([...thread.querySelectorAll("button, a")].some(el => /화면 보기|다시 보내기/.test(el.innerText || ""))) out.push("대화 안에 [화면 보기] · [다시 보내기]가 있어요");
    }
    // 바꾼 까닭(2026-12-06 사장님 결정): 머리줄에는 진행 글이 없다 — 상태 한 줄 자체가 있으면 떨어진다(예전: 상태 한 줄 안 단추만 봤다)
    if (document.querySelector("[data-talk-head] [data-talk-activity]")) out.push("머리줄에 진행 글이 있어요(대화 안 덩어리에만)");
  }
  return out;
})(${JSON.stringify(MEASURED)}, ${JSON.stringify(screen)}, ${JSON.stringify(current)})`;
async function measured(page, width, name, screen = "talk", current = "/plan/talk") {
  // 참고 앱 실측값은 키보드가 내려간 화면에서 잰 값 — 글 칸에 초점(키보드)이면 탭 줄이 걷히므로(참고 앱과 같게, 그 상태는 scripts/ui-rules.d/tab-bar-place.mjs 가 따로 잰다) 재기 전에 초점을 뺀다
  await page.evaluate(`document.activeElement?.blur()`).catch(() => {});
  await sleep(100);
  const found = await page.evaluate(MEASURE(screen, current)).catch(error => [`검사 실패 ${String(error).slice(0, 100)}`]);
  for (const line of found) violations.push(`${width}px · ${name} · 실측: ${line}`);
}

const norm = `e => (e.innerText || e.getAttribute("aria-label") || "").replace(/[\\u2060\\u200b]/g, "").trim().replace(/\\s+/g, " ")`;
const clickText = (page, text) => page.evaluate(`(() => { const n = ${norm}; const els = [...document.querySelectorAll("button, a")].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled); const el = els.find(e => n(e) === ${JSON.stringify(text)}) || els.find(e => n(e).startsWith(${JSON.stringify(text)})); if (el) { el.scrollIntoView({ block: "center" }); el.click(); } return !!el; })()`);

/*
 * 규칙 ⑥ — AI 국외 이전 동의. 'AI 길 요청' = 서버 문이 막는 표(lib/consent/ai-routes.ts 의 aiConsentRoute) 그대로 — 손으로 줄인 대표 길이 아니다.
 * (2026-12-06: 대표 길 글자 맞추기가 대화 기록 저장 /api/talk/history — 같은 파일의 예외 표, AI 를 부르지 않음 — 까지 'AI 길'로 셌다. 표 45길을 모두 보고 예외는 세지 않는다)
 */
const { aiConsentRoute } = await import("../lib/consent/ai-routes.ts");
const aiRequest = request => { try { return request.method() !== "GET" && Boolean(aiConsentRoute(new URL(request.url()).pathname, request.method())); } catch { return false; } };
/*
 * 2026-12-06 — 로그인한 계정(동의 기록 없음)은 대화 화면에 들어가기 전에 동의 단계(/account/ai-consent) 한 화면을 거친다(대화 화면 위 시트 없음).
 * 사장님: "왜 안내 팝업이 가입할 때 안 나오고 … 하단 팝업 형태로 왜 뜨냐". 동의 · 거부 뒤에는 가려던 대화 화면으로 돌아오고, 거기서 말을 보낸 뒤에도 창은 뜨지 않는다(noCardAfterSend).
 * 규칙 시험: scripts/ai-consent-step.test.ts · scripts/ai-consent-at-signup.test.ts · 단계 화면 모양은 scripts/ui-rules.d/ai-consent-step.mjs
 */
async function consentStep(page, width, screen, { decline = false } = {}) {
  const back = new URL(page.url()).searchParams.get("next") || "";
  await page.waitForSelector("[data-ai-consent-step=ask]", { timeout: 15000 }).catch(() => {});
  if (!(await page.$("[data-ai-consent-step=ask]"))) {
    const open = await page.evaluate(`!!document.querySelector("dialog[data-ai-consent]")?.open`).catch(() => false);
    violations.push(`${width}px · ${screen} · 동의 기록이 없는 계정이 대화 화면에 들어왔는데 동의 단계로 가지 않았어요(${page.url().replace(BASE, "")}${open ? " · 대화 화면 위에 동의 시트가 떴어요" : ""})`);
    return false;
  }
  if (!back.startsWith("/plan")) violations.push(`${width}px · ${screen} · 동의 단계가 돌아갈 대화 화면을 모르고 있어요(next=${back})`);
  const leaked = [];
  const onRequest = request => { if (aiRequest(request)) leaked.push(new URL(request.url()).pathname); };
  page.top.on("request", onRequest);
  await sleep(600);
  const filled = await page.evaluate(`["to", "country", "items"].map(key => (document.querySelector("[data-ai-consent-step] [data-ai-consent-" + key + "]")?.textContent || "").trim().length > 1)`).catch(() => []);
  if (!filled.length || filled.includes(false)) violations.push(`${width}px · ${screen} · 동의 단계에 받는 곳 · 나라 · 항목이 비었어요`);
  await check(page, `${screen}(AI 동의 단계)`, width);
  const backHome = async () => {
    for (let i = 0; i < 30; i++) { await sleep(500); const url = new URL(page.url()); if (url.pathname !== "/account/ai-consent" && `${url.pathname}${url.search}` === back) return true; }
    return false;
  };
  if (decline) {
    await page.evaluate(`document.querySelector("[data-ai-consent-step-decline]")?.click()`); await sleep(900);
    if (!(await page.$("[data-ai-consent-step=declined]"))) violations.push(`${width}px · ${screen} · [동의하지 않고 계속] 뒤에 'AI 없이 할 수 있어요' 안내가 없어요`);
    else await check(page, `${screen}(AI 동의 안 함)`, width);
    await page.evaluate(`document.querySelector("[data-ai-consent-step-continue]")?.click()`);
  } else {
    await page.evaluate(`document.querySelector("[data-ai-consent-step] input[type=checkbox]")?.click()`); await sleep(200);
    await page.evaluate(`document.querySelector("[data-ai-consent-step-agree]")?.click()`);
  }
  const returned = await backHome();
  page.top.off("request", onRequest);
  if (!returned) { violations.push(`${width}px · ${screen} · 동의 단계에서 ${decline ? "거부" : "동의"}한 뒤 가려던 화면(${back})으로 돌아가지 않았어요(${page.url().replace(BASE, "")})`); return false; }
  await sleep(1500);
  // 돌아온 대화 화면 — 시트가 다시 뜨지 않고, 다시 동의 단계로 돌려보내지 않는다(거부한 세션도)
  if (await page.evaluate(`!!document.querySelector("dialog[data-ai-consent]")?.open`).catch(() => false)) violations.push(`${width}px · ${screen} · 동의 단계를 거쳤는데 대화 화면 위에 동의 시트가 떴어요`);
  if (new URL(page.url()).pathname === "/account/ai-consent") violations.push(`${width}px · ${screen} · 동의 단계를 거쳤는데 또 동의 단계로 보냈어요(돌고 돌아요)`);
  // 단계에 있던 동안(동의 전) AI 길 요청은 0
  if (leaked.length && decline) violations.push(`${width}px · ${screen} · 동의하지 않았는데 AI 길 요청이 나갔어요(${leaked.join(", ")})`);
  return true;
}

/* 말을 보낸 뒤에는 동의 창이 뜨지 않는다 — 보내고 잠깐 지켜본다 */
async function noCardAfterSend(page, width, screen, ms = 2500) {
  for (let waited = 0; waited < ms; waited += 250) {
    if (await page.evaluate(`!!document.querySelector("dialog[data-ai-consent]")?.open`).catch(() => false)) { violations.push(`${width}px · ${screen} · 말을 보낸 뒤에 AI 동의 창이 떴어요`); return false; }
    await sleep(250);
  }
  return true;
}

/*
 * 규칙 ⑬ — 사람 · 보관함(참고 앱 실측 2-5 · 2-6). 운영자 계정(syn-1)으로 연 화면에서 잰다. 틀(탭 줄 · 머리줄)은 ⑨ 의 MEASURE 가 본다.
 */
const SCREEN = (kind) => `((M, kind, N) => {
  const tone = v => { const m = /^color\\(srgb ([\\d.]+) ([\\d.]+) ([\\d.]+)/.exec(v) ; if (m) return [m[1], m[2], m[3]].map(x => Math.round(x * 255)); const r = /^rgba?\\((\\d+), (\\d+), (\\d+)(?:, ([\\d.]+))?\\)/.exec(v); return r ? (r[4] === "0" ? null : [+r[1], +r[2], +r[3]]) : null; };
  const isTone = (v, want) => { const got = tone(v); return !!got && got.every((x, i) => Math.abs(x - want[i]) <= 2); };
  const out = [], W = innerWidth, near = (a, b, d = 1) => Math.abs(a - b) <= d, cs = el => getComputedStyle(el);
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const q = s => document.querySelector(s), box = el => el.getBoundingClientRect();
  const frame = q("[data-talk-frame]"), title = q("[data-page-title]");
  if (!title) out.push("큰 제목이 없어요");
  else { if (cs(title).fontSize !== M.pageTitle.size + "px") out.push("제목 글자 " + cs(title).fontSize + " ≠ " + M.pageTitle.size); if (!near(box(title).left, M.pageTitle.left)) out.push("제목 왼쪽 " + box(title).left + " ≠ 16"); }
  if (kind === "people") {
    const P = M.people;
    if (frame && !isTone(cs(frame).backgroundColor, N.white)) out.push("바탕 " + cs(frame).backgroundColor + " ≠ 흰색(새 모양)");
    // 사람 추가 = 머리줄 오른쪽 원 44(2-1 · 12-2) — 참고 앱 제목 줄 파란 글 단추는 '새 묶음'(우리에게 없는 기능)
    const action = q("[data-talk-head] button[data-people-add]");
    if (!action || !near(box(action).width, 44) || !near(box(action).height, 44) || cs(action).borderTopLeftRadius !== "50%" && parseFloat(cs(action).borderTopLeftRadius) < 21.5) out.push("머리줄 오른쪽 사람 추가 원(44)이 없어요");
    // 적어 둔 사람이 없으면 검색칸 · 0명짜리 묶음이 없다(2026-12-29 — 빈 화면은 한 줄 + 할 일 하나)
    const nobody = !q("[data-person]"), search = q("[data-people-search]");
    if (nobody) { if (search || q("[data-people-group]")) out.push("사람이 없는데 검색칸이나 0명짜리 묶음이 보여요"); }
    else if (!search) out.push("검색 알약이 없어요");
    else { const r = box(search); if (!near(r.height, P.search) || tone(cs(search).backgroundColor) || cs(search).borderTopWidth !== "1px" || !near(parseFloat(cs(search).borderTopLeftRadius), N.people.searchRadius)) out.push("검색칸 " + r.height + " · " + cs(search).backgroundColor + " · 테두리 " + cs(search).borderTopWidth + " · r" + cs(search).borderTopLeftRadius + " ≠ 46 · 바탕 없음 · 테두리 1 · r" + N.people.searchRadius); if (!near(r.left, P.searchSide) || !near(r.right, W - P.searchSide)) out.push("검색 알약 좌우 " + r.left + "~" + r.right); }
    const cards = [...document.querySelectorAll("[data-people-group]")];
    if (!nobody && cards.map(c => c.getAttribute("data-people-group")).join(" ") !== "staff partner") out.push("묶음 카드가 직원 · 거래처 둘이 아니에요");
    for (const card of cards) {
      if (tone(cs(card).backgroundColor) || parseFloat(cs(card).borderTopLeftRadius) !== 0 || cs(card).borderTopWidth !== "1px") out.push("묶음 구역 " + cs(card).backgroundColor + " · r" + cs(card).borderTopLeftRadius + " · 윗선 " + cs(card).borderTopWidth + " ≠ 바탕 없음 · r0 · 윗선 1(새 모양)");
      const head = card.querySelector("[data-people-fold]");
      if (!head || !near(box(head).height, P.groupRow, 2)) out.push("묶음 머리 높이 " + (head ? box(head).height : "없음") + " ≠ 48");
      for (const row of card.querySelectorAll("[data-person]")) {
        if (!near(box(row).height, P.row)) out.push("사람 줄 " + box(row).height + " ≠ 56");
        const face = row.querySelector("[data-person-face]");
        if (!face || !near(box(face).width, P.face)) out.push("얼굴 " + (face ? box(face).width : "없음") + " ≠ 40");
      }
    }
    if (cards.length > 1 && !near(box(cards[1]).top - box(cards[0]).bottom, N.people.listGap)) out.push("구역 사이 " + Math.round(box(cards[1]).top - box(cards[0]).bottom) + " ≠ " + N.people.listGap);
    const empty = q("[data-people-empty]");
    if (empty) {
      const button = empty.querySelector("a");
      if (!button || button.getAttribute("href") !== "/plan/talk?ask=staff" || (button.innerText || "").trim() !== "직원 연결") out.push("빈 상태 단추가 [직원 연결] → /plan/talk?ask=staff 가 아니에요");
      else if (cs(button).backgroundColor !== ${JSON.stringify(hexRgb(ET["--ui-fill"]))} || !isTone(cs(button).color, N.white) || !near(box(button).height, P.emptyButton)) out.push("빈 상태 단추 " + cs(button).backgroundColor + " · " + box(button).height + " ≠ 검정 · 흰 글 · 43");
    }
    // 채운(검정) 단추는 [직원 연결] 하나 — 업무 등록 · 업무 지도 입구는 줄이다
    const filled = [...document.querySelectorAll("[data-people] a, [data-people] button")].filter(el => el.getAttribute("aria-pressed") === null && !el.matches("[data-friend-accept]") && cs(el).backgroundColor === ${JSON.stringify(hexRgb(ET["--ui-fill"]))});
    if (filled.length !== 1) out.push("채운 단추가 " + filled.length + "개예요(" + filled.map(el => el.innerText.trim()).join(" · ") + ")");
  } else {
    const F = M.files, S = ${JSON.stringify(EDITORIAL.sheet.files)};
    if (frame && cs(frame).backgroundColor !== rgb(F.background)) out.push("바탕 " + cs(frame).backgroundColor + " ≠ 흰색");
    const seg = q("[data-files-segment]");
    if (!seg) out.push("나눔 단추가 없어요");
    else {
      const tabs = [...seg.querySelectorAll("button")], on = tabs.find(b => b.getAttribute("aria-selected") === "true");
      if (tabs.map(b => b.innerText.trim()).join(" ") !== "파일 미디어") out.push("나눔 단추가 파일 · 미디어 둘이 아니에요");
      if (!near(box(seg).height, N.tabs.height) || tone(cs(seg).backgroundColor) || cs(seg).borderBottomWidth !== "1px") out.push("밑줄 탭 " + box(seg).height + " · " + cs(seg).backgroundColor + " · 아랫선 " + cs(seg).borderBottomWidth + " ≠ " + N.tabs.height + " · 바탕 없음 · 아랫선 1");
      if (!on || !near(box(on).height, N.tabs.height) || tone(cs(on).backgroundColor) || !/inset/.test(cs(on).boxShadow) || tabs.some(b => b !== on && cs(b).boxShadow !== "none")) out.push("고른 칸 " + (on ? box(on).height + " · " + cs(on).backgroundColor + " · " + cs(on).boxShadow : "없음") + " ≠ " + N.tabs.height + " · 바탕 없음 · 파란 밑줄은 고른 칸에만");
    }
    const empty = q("[data-files-empty]");
    if (empty) {
      // 설명 줄('… 여기에 모여요')은 없앴다 — 빈 상태 = 제목 + 단추(HANDOFF · 2026-12-11 사장님 '쓸데없는 문구는 없어졌으면', 화면 규칙 scripts/ui-rules.d/tab-text-plain.mjs)
      const t = empty.querySelector("[data-files-empty-title]"), d = empty.querySelector("[data-files-empty-text]");
      if (!t || cs(t).fontSize !== F.emptyTitle + "px" || cs(t).color !== rgb(F.emptyTitleColor)) out.push("빈 상태 제목이 17 · 검정이 아니에요");
      if (d) out.push("빈 상태에 설명 줄이 있어요(제목 + 단추만)");
      const r = box(empty); if (!near(r.left + r.width / 2, W / 2, 2)) out.push("빈 상태가 가운데가 아니에요");
    }
    // 만들기 = 제목 줄 오른쪽 '+ 만들기' 글자 단추(우리 모양 lib/look/own-look.json files.createButton — 참고 앱의 떠 있는 + 원 44 대신)
    // 한 화면에 하나 — 빈 파일 칸에서는 가운데 단추만(2026-12-29 화면 점검)
    const create = q('[data-files-create=""]'), emptyCreate = q('[data-files-create="empty"]');
    if (create && emptyCreate) out.push("만들기 단추가 둘이에요(빈 화면에는 가운데 하나만)");
    if (!create && !emptyCreate) out.push("'만들기' 단추가 없어요");
    if (create) {
      const r = box(create);
      if ((create.innerText || "").trim() !== ${JSON.stringify(own("files.createButton"))}) out.push("만들기 단추 글 '" + (create.innerText || "").trim() + "' ≠ " + ${JSON.stringify(own("files.createButton"))});
      if (title && !near(r.top + r.height / 2, box(title).top + box(title).height / 2, 2)) out.push("만들기 단추가 제목 줄 가운데에 있지 않아요");
      if (!near(W - r.right, M.pageTitle.left, 5)) out.push("만들기 단추 오른쪽 " + Math.round(W - r.right) + " ≠ 16 안팎");
      if (q("[data-files-plus]")) out.push("떠 있는 + 원이 아직 있어요");
    }
    const sheet = q("[data-files-sheet]");
    if (kind === "sheet") {
      if (!sheet) out.push("만들기를 눌러도 만들기 시트가 열리지 않았어요");
      else {
        const rows = [...sheet.querySelectorAll("[data-files-kind]")];
        // 결과물 스위치를 켠 운영자: 참고 앱 세 줄(문서 · 이미지 · 미니앱 — 실측 2-6 순서)이 우리 세 줄 앞에(lib/artifacts/sheet.ts)
        const own = "/plan/talk?ask=plan /plan/talk?ask=homepage /plan/talk?ask=documents", want = sheet.querySelector("[data-files-artifacts]") ? "/plan/talk /plan/talk /plan/talk " + own : own; // 문서 · 이미지 · 미니앱 줄 = 대화로 가서 바로 보내기(실측 12-8 · 대입 — ui-rules.d/archive-miniapp.mjs)
        if (rows.map(a => a.getAttribute("href")).join(" ") !== want) out.push("만들기 시트 줄이 " + (want === own ? "" : "문서 · 이미지 · 미니앱 · ") + "사업계획서 · 홈페이지 · 서류(대화 초안)가 아니에요(" + rows.map(a => a.getAttribute("href")).join(", ") + ")");
        for (const row of rows) {
          if (!near(box(row).height, S.row)) out.push("만들기 줄 높이 " + box(row).height + " ≠ " + S.row);
          const tile = row.querySelector("[data-files-tile]");
          if (!tile || !near(box(tile).width, S.tile)) out.push("아이콘 " + (tile ? box(tile).width : "없음") + " ≠ " + S.tile);
        }
        if (rows.length > 1 && !near(box(rows[1]).top - box(rows[0]).bottom, S.gap)) out.push("만들기 줄 사이 " + Math.round(box(rows[1]).top - box(rows[0]).bottom) + " ≠ " + S.gap);
        const scrim = q("[data-files-scrim]");
        if (!scrim || cs(scrim).backgroundColor !== "rgba(0, 0, 0, 0.3)") out.push("시트 막이 30% 검정이 아니에요(" + (scrim ? cs(scrim).backgroundColor : "없음") + ")");
      }
    } else if (sheet) out.push("누르지 않았는데 만들기 시트가 열려 있어요");
  }
  return out;
})(${JSON.stringify(MEASURED)}, ${JSON.stringify(kind)}, ${JSON.stringify(NEWLOOK)})`;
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
/*
 * 규칙 ⑮ — 기억(참고 앱 실측 10 문서 12-2). 운영자 계정(syn-1 · 미리보기에서 TALK_MEMORY_ENABLED 켜짐)으로 대화 → 프로필 → 상세 → 잊어.
 */
const MEMORY_MEASURED = JSON.parse(readFileSync(new URL("../lib/talk/memory-measured.json", import.meta.url), "utf8"));
MEMORY_MEASURED.memory.cardRadius = parseFloat(ET["--ui-r"]); // 모서리는 새 모양 — 크기 · 간격 · 글만 실측 표
const PROFILE_SCREEN = (kind, title) => `((M, kind, title) => {
  const out = [], W = innerWidth, near = (a, b, d = 1) => Math.abs(a - b) <= d, cs = el => getComputedStyle(el), q = s => document.querySelector(s), box = el => el.getBoundingClientRect();
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const F = M.frame, back = q("[data-talk-profile-back]");
  if (q("[data-talk-tabs]")) out.push("아래 탭 줄이 있어요(참고 앱 프로필에는 없다)");
  if (!back) { out.push("← 원이 없어요"); return out; }
  const b = box(back);
  if (!near(b.width, F.back) || !near(b.height, F.back) || !near(b.left, F.backLeft) || cs(back).borderTopLeftRadius !== "50%" && !near(parseFloat(cs(back).borderTopLeftRadius), F.back / 2)) out.push("← 원 " + b.width + "×" + b.height + " · 왼쪽 " + b.left + " ≠ 44 · 16");
  if (kind === "detail") {
    const D = M.detail, t = q("[data-memory-detail-title]"), d = q("[data-memory-detail-date]"), body = q("[data-memory-detail-body]");
    if (back.getAttribute("href") !== "/plan/talk/profile?tab=memory") out.push("← 가 기억 목록으로 가지 않아요");
    if (!t || cs(t).fontSize !== D.titleSize + "px" || cs(t).fontWeight !== "700" || cs(t).color !== rgb(D.titleColor)) out.push("제목이 22 · 굵게 · 검정이 아니에요");
    else if ((t.innerText || "").trim() !== title) out.push("제목 '" + (t.innerText || "").trim() + "' ≠ '" + title + "'");
    if (!d || cs(d).fontSize !== D.dateSize + "px" || cs(d).color !== rgb(D.dateColor) || !/^\\d{4}\\. \\d{1,2}\\. \\d{1,2} 오[전후] \\d{1,2}:\\d{2}$/.test((d.innerText || "").trim())) out.push("날짜 · 시각이 15 · #7F7F7F · 'yyyy. M. d a h:mm' 이 아니에요(" + (d ? d.innerText : "없음") + ")");
    const ps = body ? [...body.querySelectorAll("p")] : [];
    if (!ps.length) out.push("본문 문단이 없어요");
    for (const p of ps) if (cs(p).fontSize !== D.bodySize + "px" || !near(parseFloat(cs(p).lineHeight), D.bodyLine, 0.2) || cs(p).color !== rgb(D.bodyColor)) { out.push("본문 " + cs(p).fontSize + " / 줄 " + cs(p).lineHeight + " ≠ 17 / 19.4"); break; }
    if (ps.length > 1 && !near(box(ps[1]).top - box(ps[0]).bottom, D.paragraphGap)) out.push("문단 사이 " + Math.round(box(ps[1]).top - box(ps[0]).bottom) + " ≠ 12");
    return out;
  }
  if (back.getAttribute("href") !== "/plan/talk") out.push("← 가 대화로 가지 않아요");
  const avatar = q("[data-talk-profile-avatar]"), name = q("[data-talk-profile-name]"), seg = q("[data-talk-profile-segment]"), section = q("[data-talk-profile-section]");
  if (!avatar || !name || !seg || !section) { out.push("로고 · 이름 · 나눔 단추 · 묶음 제목 중 없는 것이 있어요"); return out; }
  const a = box(avatar), top = a.top, mid = el => { const r = box(el); return r.top + r.height / 2 - top; };
  if (!near(a.width, F.avatar) || !near(a.height, F.avatar) || !near(a.left + a.width / 2, W / 2) || !near(a.top, b.top)) out.push("로고 원 " + a.width + " · 가운데에서 " + Math.round(a.left + a.width / 2 - W / 2) + " · 위끝 " + a.top + "(← " + b.top + ")");
  if (cs(name).fontSize !== F.nameSize + "px" || cs(name).fontWeight !== "700" || !near(mid(name), F.nameCenterFromTop, 2)) out.push("이름 " + cs(name).fontSize + " · 가운데 " + Math.round(mid(name)) + " ≠ 19 굵게 · 103");
  const s = box(seg), tabs = [...seg.querySelectorAll("[role=tab]")], on = tabs.find(x => x.getAttribute("aria-selected") === "true");
  if (!near(s.height, F.segment) || cs(seg).backgroundColor !== rgb(F.segmentBackground) || !near(s.left, F.segmentSide) || !near(s.right, W - F.segmentSide) || !near(s.top - top, F.segmentTopFromTop, 2)) out.push("나눔 단추 " + s.height + " · " + cs(seg).backgroundColor + " · 좌우 " + s.left + "~" + s.right + " · 위 " + Math.round(s.top - top) + " ≠ 42 · #F3F3F3 · 16 · 130");
  if (tabs.length !== 3 || tabs.some(x => !(x.innerText || "").trim() || !x.querySelector("svg") || x.scrollWidth > x.clientWidth + 1)) out.push("나눔 단추가 아이콘 + 이름 셋이 아니거나 이름이 칸을 넘어요(" + tabs.map(x => (x.innerText || "").trim()).join(" · ") + ")");
  if (!on || on.getAttribute("data-talk-profile-tab") !== kind || !near(box(on).height, F.segment - F.segmentInset * 2) || cs(on).backgroundColor !== rgb(F.segmentOn)) out.push("고른 칸 " + (on ? on.getAttribute("data-talk-profile-tab") + " · " + box(on).height + " · " + cs(on).backgroundColor : "없음") + " ≠ " + kind + " · 34 · 흰");
  const icon = tabs[0]?.querySelector("svg");
  if (icon && !near(box(icon).width, F.segmentIcon)) out.push("나눔 아이콘 " + box(icon).width + " ≠ 18");
  if (cs(section).fontSize !== F.sectionTitleSize + "px" || cs(section).fontWeight !== "700" || !near(mid(section), F.sectionTitleCenterFromTop, 2)) out.push("묶음 제목 " + cs(section).fontSize + " · 가운데 " + Math.round(mid(section)) + " ≠ 18 굵게 · 206");
  if (kind !== "memory") return out;
  const R = M.memory, day = q("[data-memory-day]"), cards = [...document.querySelectorAll("[data-memory-card]")];
  if (!day || !cards.length) { out.push("날짜 줄 · 기억 카드가 없어요"); return out; }
  const label = day.querySelector("b"), count = day.querySelector("[data-memory-count]");
  if (!label || cs(label).fontSize !== R.labelSize + "px" || cs(label).color !== rgb(R.labelColor) || !near(mid(day), R.labelCenterFromTop, 2)) out.push("날짜 줄 " + (label ? cs(label).fontSize + " · " + cs(label).color : "없음") + " · 가운데 " + Math.round(mid(day)) + " ≠ 14 · #999999 · 237");
  if (!count || cs(count).fontSize !== R.countSize + "px" || cs(count).color !== rgb(R.countColor)) out.push("개수가 12 · #CCCCCC 가 아니에요");
  if (label && label.innerText.trim() !== "오늘") out.push("방금 적은 기억의 날짜 줄이 '오늘'이 아니에요(" + label.innerText + ")");
  if (!near(box(cards[0]).top - top, R.cardTopFromTop, 2)) out.push("첫 카드 위 " + Math.round(box(cards[0]).top - top) + " ≠ 254");
  for (const card of cards.slice(0, 6)) {
    const r = box(card), t = card.querySelector("[data-memory-title]"), sm = card.querySelector("[data-memory-summary]");
    const lines = t ? Math.round(box(t).height / R.titleLine) : 0;
    if (cs(card).backgroundColor !== rgb(R.card) || cs(card).borderTopLeftRadius !== R.cardRadius + "px" || !near(r.left, R.cardSide) || !near(r.right, W - R.cardSide)) out.push("카드 " + cs(card).backgroundColor + " · r" + cs(card).borderTopLeftRadius + " · 좌우 " + r.left + "~" + r.right);
    if (!t || cs(t).fontSize !== R.titleSize + "px" || cs(t).fontWeight !== "700" || lines < 1 || lines > 2) out.push("카드 제목이 17 · 굵게 · 두 줄까지가 아니에요(" + (t ? cs(t).fontSize + " · " + lines + "줄" : "없음") + ")");
    else if (!near(r.height, lines === 1 ? R.cardOneLine : R.cardTwoLines, 1.5)) out.push("카드 높이 " + r.height + " ≠ " + (lines === 1 ? 78 : 98) + "(제목 " + lines + "줄)");
    if (!sm || cs(sm).fontSize !== R.summarySize + "px" || cs(sm).color !== rgb(R.summaryColor) || cs(sm).whiteSpace !== "nowrap" || cs(sm).textOverflow !== "ellipsis") out.push("요약이 14 · #969696 · 한 줄 … 이 아니에요");
  }
  const same = cards.filter(c => c.parentElement?.parentElement === cards[0].parentElement?.parentElement);
  if (same.length > 1 && !near(box(same[1]).top - box(same[0]).bottom, R.cardGap)) out.push("카드 사이 " + Math.round(box(same[1]).top - box(same[0]).bottom) + " ≠ 6");
  if (title && !cards.some(c => (c.querySelector("[data-memory-title]")?.innerText || "").trim() === title)) out.push("대화에서 적은 기억('" + title + "') 카드가 없어요");
  return out;
})(${JSON.stringify(MEMORY_MEASURED)}, ${JSON.stringify(kind)}, ${JSON.stringify(title ?? "")})`;
async function profileRule(page, width, name, kind, title) {
  const found = await page.evaluate(PROFILE_SCREEN(kind, title)).catch(error => [`검사 실패 ${String(error).slice(0, 100)}`]);
  for (const line of found) violations.push(`${width}px · ${name} · 실측: ${line}`);
}
async function talkMemory(page, width, mobile) {
  const word = `봄날꽃집${width}`;
  await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
  // 프로필(기억)은 ☰ 메뉴 한 줄(머리줄 가운데 알약은 걷어 냄 — 2026-12-05 사장님)
  const openDrawer = async () => {
    await page.evaluate(`document.querySelector("[data-talk-head] [data-talk-menu-button]")?.click()`).catch(() => {});
    await page.waitForSelector("[data-talk-drawer] [data-talk-profile-link]", { timeout: 5000 }).catch(() => {});
  };
  await openDrawer();
  const link = await page.evaluate(`document.querySelector("[data-talk-drawer] [data-talk-profile-link]")?.getAttribute("href") ?? null`).catch(() => null);
  if (link !== "/plan/talk/profile") { violations.push(`${width}px · 기억 · 검사 못 함: ☰ 메뉴에 프로필 줄이 없어요(${link})`); return; }
  await page.keyboard.press("Escape").catch(() => {}); await page.waitForFunction(`!document.querySelector("[data-talk-drawer]")`, { timeout: 5000 }).catch(() => {});
  const say = async (text, expect) => {
    const before = await page.evaluate(`document.querySelectorAll("[data-talk-message=assistant]").length`);
    const input = await page.$("[data-talk-composer] textarea"); await input.click(); await input.type(text, { delay: 2 });
    await page.evaluate(`document.querySelector("[data-talk-composer] button[type=submit]").click()`);
    await page.waitForFunction(`[...document.querySelectorAll("[data-talk-message=assistant]")].slice(${before}).some(el => el.innerText.includes(${JSON.stringify(expect)}))`, { timeout: 30000 }).catch(() => {});
    const got = await page.evaluate(`[...document.querySelectorAll("[data-talk-message=assistant]")].slice(${before}).map(el => el.innerText).join(" ")`);
    if (!got.includes(expect)) violations.push(`${width}px · 기억 · '${text}' 뒤에 '${expect}'가 나오지 않았어요(${got.slice(0, 80)})`);
  };
  const openProfile = async () => {
    await openDrawer();
    await page.evaluate(`document.querySelector("[data-talk-drawer] [data-talk-profile-link]").click()`);
    await page.waitForSelector("[data-talk-profile='']", { timeout: 30000 }).catch(() => {});
    // 들어가면 한 일 칸(scripts/ui-rules.d/profile-tabs.mjs) — 기억 칸을 고른다
    for (let i = 0; i < 30; i += 1) { // 화면이 살아난 뒤에야 눌린다 — 고른 칸이 바뀔 때까지
      await page.evaluate(`document.querySelector("[data-talk-profile-tab=memory]")?.click()`); await sleep(200);
      if (await page.evaluate(`document.querySelector("[data-talk-profile-tab=memory]")?.getAttribute("aria-selected") === "true"`).catch(() => false)) break;
    }
    await page.waitForSelector("[data-talk-profile] [data-memory-card], [data-talk-profile-panel=memory] [role=status]", { timeout: 20000 }).catch(() => {});
  };
  const titles = () => page.evaluate(`[...document.querySelectorAll("[data-memory-card] [data-memory-title]")].map(el => el.innerText.trim())`);
  await say(`${word} 기억해`, "기억해 둘게요");
  await openProfile();
  if (!(await page.$("[data-talk-profile]"))) { violations.push(`${width}px · 기억 · 검사 못 함: 프로필이 뜨지 않았어요(${page.url().replace(BASE, "")})`); return; }
  await check(page, "기억 · 프로필", width); await profileRule(page, width, "기억 · 프로필", "memory", word);
  await at412(page, width, mobile, async () => { await check(page, "기억 · 프로필(412)", 412); await profileRule(page, 412, "기억 · 프로필(412)", "memory", word); });
  // 한 일 칸 — 고른 칸이 바뀐다(빈 화면 실측은 ⑳)
  await page.evaluate(`document.querySelector("[data-talk-profile-tab=done]").click()`); await sleep(200);
  await profileRule(page, width, "기억 · 프로필(한 일 칸)", "done", "");
  if (!(await page.$("[data-talk-profile-panel=done] [data-profile-done]"))) violations.push(`${width}px · 기억 · 한 일 칸에 빈 화면이 없어요`);
  await page.evaluate(`document.querySelector("[data-talk-profile-tab=memory]").click()`); await sleep(200);
  // 상세 — 대화에서 적은 기억 카드를 누른다
  await page.evaluate(`[...document.querySelectorAll("[data-memory-card]")].find(el => el.querySelector("[data-memory-title]")?.innerText.trim() === ${JSON.stringify(word)})?.click()`);
  await page.waitForSelector("[data-talk-memory] [data-memory-detail-title]", { timeout: 20000 }).catch(() => {});
  if (!(await page.$("[data-talk-memory]"))) violations.push(`${width}px · 기억 · 카드를 눌러도 상세가 뜨지 않았어요`);
  else {
    await check(page, "기억 · 상세", width); await profileRule(page, width, "기억 · 상세", "detail", word);
    await at412(page, width, mobile, async () => { await check(page, "기억 · 상세(412)", 412); await profileRule(page, 412, "기억 · 상세(412)", "detail", word); });
  }
  // '잊어' — 그 차례에 지우고, 프로필에서 사라진다
  await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
  await say(`${word} 잊어`, "기억에서 지웠어요");
  await openProfile();
  if ((await titles()).includes(word)) violations.push(`${width}px · 기억 · '잊어' 뒤에도 '${word}' 카드가 남아 있어요`);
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
    // 규칙 ⑱ — 사람을 누르면 프로필(실측 12-4) → 공개 범위 → 자세히 → ⋯ '연락처 삭제'(scripts/ui-rules-person-profile.mjs). 둘째 사람은 412px 에서
    await personProfile(page, BASE, width, "김민지", violations, check);
    if (mobile) { await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true }); await sleep(400); }
    await personProfile(page, BASE, mobile ? 412 : width, "한빛상회", violations, check);
    if (mobile) { await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(300); }
    if (await page.$("[data-person]")) violations.push(`${width}px · 사람 · '연락처 삭제'를 눌러도 줄이 남아 있어요`);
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
  await page.evaluate(() => document.querySelector("[data-files-create]")?.click()); await sleep(400);
  await check(page, "보관함(만들기 시트)", width); await screenRule(page, width, "보관함(만들기 시트)", "sheet");
  await at412(page, width, mobile, async () => { await check(page, "보관함(만들기 시트 · 412)", 412); await screenRule(page, 412, "보관함(만들기 시트 · 412)", "sheet"); });
  await page.evaluate(() => document.querySelector("[data-files-scrim]")?.click()); await sleep(300);
  if (await page.$("[data-files-sheet]")) violations.push(`${width}px · 보관함 · 막을 눌러도 만들기 시트가 닫히지 않아요`);
}

/*
 * 규칙 ⑩ — 실측 치수. 둘러보기 · 내 설정 · 그 하위 화면은 참고 앱 화면을 잰 값(저장소 밖 명세 10 의 2-4 · 2-7 · 9장, 1dp = 1px)대로 그린다.
 *   MEASURED_*: [이름, 선택자, { 계산된 스타일 이름: 값 · w/h: 상자 폭/높이(±1) · minH · pill: 완전 둥근 끝 · pseudo · optional }]
 *   GAPS_*:     [이름, 앞 선택자, 앞 모서리, 뒤 선택자, 뒤 모서리, 거리(±1), optional] — '@view' 는 화면(틀 안이면 틀 안) 가장자리
 * 실측이 없는 값(글 굵기 일부 · 어두운 화면)은 여기 넣지 않는다 — 고른 값을 실측처럼 묶지 않는다.
 */
const C = {
  ink: "rgb(0, 0, 0)", white: "rgb(255, 255, 255)", sub: hexRgb(ET["--ui-sub"]), faint: hexRgb(ET["--ui-faint"]), page: "rgb(247, 247, 247)", chip: "rgb(244, 244, 244)",
  hair: "rgb(229, 229, 229)", soft: "rgb(250, 250, 250)", group: "rgb(148, 148, 148)", usageTitle: "rgb(17, 17, 17)", usagePct: "rgb(153, 153, 153)", usageNote: "rgb(183, 183, 183)",
  meter: "rgb(238, 238, 238)", cardLine: "rgb(242, 242, 242)", sliderSide: "rgb(153, 153, 153)", levelLine: "rgb(125, 125, 125)", levelNote: "rgb(172, 172, 172)",
  levelLink: "rgb(123, 123, 123)", switchOn: hexRgb(ET["--ui-accent"]), fill: hexRgb(ET["--ui-fill"]), ring: "rgb(225, 225, 225)", icon: "rgb(76, 76, 76)",
  // 네 탭 새 모양(lib/look/tabs-look.json seen) — 짙은 초록 하나 · 종이 바탕 · 바탕 없음
  accent: seenRgb(NEWLOOK.accent), tint: seenRgb(NEWLOOK.tint), clear: NEWLOOK.clear,
};
const NE = NEWLOOK.explore, NM = NEWLOOK.my, R = ET["--ui-r"], TAP = parseFloat(EDITORIAL.tab.tap);
const MEASURED_EXPLORE = [
  ["큰 제목", "[data-explore-screen] h1", { fontSize: "22px", fontWeight: "700", color: C.ink }],
  ["고른 보기", "[data-explore-view-tab][aria-selected=true]", { minH: TAP, borderTopLeftRadius: "0px", backgroundColor: C.clear, fontWeight: "700", color: C.ink }],
  ["안 고른 보기", "[data-explore-view-tab][aria-selected=false]", { minH: TAP, backgroundColor: C.clear, color: C.sub }],
  // 지금 보는 것 · 맞추기(2026-12-25 — 분류 줄 대신 둘뿐, ExploreBar) — 알약 · 색 바탕 없음. 고른 분류는 창 안에서 고른다
  ["지금 보는 것", "[data-explore-part-open]", { height: EDITORIAL.explore.bar.tap, borderTopWidth: "0px", backgroundColor: C.clear, color: C.ink, fontWeight: "700", fontSize: EDITORIAL.explore.bar.text }],
  ["지금 보는 것의 네모", "[data-explore-part-open]", { pseudo: "::before", height: EDITORIAL.explore.bar.box, borderTopLeftRadius: R, borderTopWidth: "1px", borderTopColor: C.hair, backgroundColor: C.clear }],
  ["필터", "[data-startup-match-open]", { height: EDITORIAL.explore.bar.tap, borderTopWidth: "0px", backgroundColor: C.clear, color: C.ink, fontSize: EDITORIAL.explore.bar.text }],
  // 일감은 카드가 아니라 가는 줄 — 제목 17 · 오른쪽 ›(설명 줄 없음 — scripts/ui-rules.d/tab-text-plain.mjs ③)
  ["일감 줄", "[data-explore-task]", { backgroundColor: C.clear, borderTopLeftRadius: "0px", borderTopWidth: "0px", borderLeftWidth: "0px", borderBottomWidth: "1px", borderBottomColor: C.hair, paddingTop: NE.rowPad, paddingBottom: NE.rowPad }],
  ["일감 제목", "[data-explore-task][data-state=ready] [data-explore-title]", { fontSize: NE.title, fontWeight: "700", color: C.ink }],
  ["줄 끝 ›", "[data-explore-chevron]", { color: C.faint }],
];
const GAPS_EXPLORE = [
  ["좌우 16(제목)", "@view", "left", "[data-explore-screen] h1", "left", 16],
  ["좌우 16(지금 보는 것)", "@view", "left", "[data-explore-part-open]", "left", 16],
  ["좌우 16(필터)", "[data-startup-match-open]", "right", "@view", "right", 16],
  ["좌우 16(줄)", "@view", "left", "[data-explore-task]", "left", 16],
  // 제목 아래 보기 전환(우리 모양 explore.viewSwitch)
  ["제목 → 보기 전환", "[data-explore-screen] h1", "bottom", "[data-explore-view]", "top", 12],
];
const MEASURED_SHEET = [
  ["시트", "dialog[data-explore-sheet]", { borderTopLeftRadius: EDITORIAL.sheet.radius.split(" ")[0], borderTopRightRadius: EDITORIAL.sheet.radius.split(" ")[1], backgroundColor: C.white }],
  ["손잡이", "[data-explore-handle]", { w: EDITORIAL.sheet.handle.w, h: EDITORIAL.sheet.handle.h, backgroundColor: C.hair }],
  ["시트 제목", "dialog[data-explore-sheet] h2", { fontSize: EDITORIAL.head.lead, fontWeight: "700" }],
  // 구분선 · 소제목은 직접 하실 일이 있는 일감에만 있다
  ["시트 구분선", "dialog[data-explore-sheet] hr", { backgroundColor: C.hair, optional: true }],
  ["시트 소제목", "dialog[data-explore-sheet] h3", { fontSize: "16px", fontWeight: "700", optional: true }],
  ["시트 [이 일 맡기기]", "[data-explore-sheet-start]", { h: 48, borderTopLeftRadius: R, backgroundColor: C.fill, color: C.white }],
];
const GAPS_SHEET = [
  ["시트 위 → 손잡이", "dialog[data-explore-sheet]", "top", "[data-explore-handle]", "top", 7],
  ["시트 좌우", "dialog[data-explore-sheet]", "left", "[data-explore-sheet-start]", "left", EDITORIAL.sheet.side],
];
const MEASURED_MY = [
  ["흰 바탕(새 모양)", "[data-side-screen]", { backgroundColor: C.white }],
  ["큰 제목", "[data-my-screen] h1", { fontSize: "22px", fontWeight: "700", color: C.ink }],
  ["사용량 카드", "[data-my-section=usage]", { borderTopLeftRadius: NM.flat, backgroundColor: C.clear, paddingTop: NM.usagePad, paddingLeft: NM.flat, borderTopWidth: "1px", borderTopColor: C.hair }],
  ["사용량 제목", "[data-my-section=usage] h2", { fontSize: "17px", color: C.usageTitle }],
  ["사용량 쓴 수/한도", "[data-my-usage-count]", { fontSize: "13px", color: C.accent, optional: true }],
  ["사용량 안내(다 썼을 때 · 쓴 양을 모를 때만)", "[data-my-usage-note]", { fontSize: "13px", lineHeight: "17px", color: C.sub, optional: true }],
  ["사용량 막대", "[data-my-meter]", { h: NM.meter, pill: true, backgroundColor: C.meter, optional: true }],
  ["사용량 막대 채움", "[data-my-meter] i", { backgroundColor: C.accent, optional: true }],
  ["연결 카드 개수(연결한 것이 있을 때만)", "[data-my-connections] b + span", { fontSize: "17px", color: C.sub, optional: true }],
  ["묶음 라벨", "[data-my-group-label]", { fontSize: NM.label, fontWeight: "700", color: C.sub, paddingLeft: NM.flat }],
  ["안내 카드", "[data-my-note]", { borderTopLeftRadius: NM.flat, paddingLeft: NM.flat, paddingTop: NM.notePad }],
  ["안내 카드 방패", "[data-my-note] svg", { color: C.accent }],
  ["안내 카드 제목", "[data-my-note-text] b", { fontSize: "16px", fontWeight: "700", lineHeight: "20px" }],
  ["줄 묶음", "[data-my-section=app] [data-my-group-rows]", { borderTopLeftRadius: NM.flat, backgroundColor: C.clear }],
  ["줄", "[data-my-row=autonomy]", { h: NM.row, paddingLeft: NM.flat, paddingRight: NM.flat, columnGap: "13px" }],
  ["줄 글", "[data-my-row=autonomy] [data-my-row-label]", { fontSize: "17px", fontWeight: "400", color: C.ink }],
  ["줄 아이콘", "[data-my-row=autonomy] svg", { w: 20, h: 20, color: C.ink }],
  ["줄 ›", "[data-my-row=autonomy] [data-my-chev]", { w: 20, color: C.faint }],
  ["줄 구분선", "[data-my-section=app] [data-my-group-rows] > :nth-child(2)", { pseudo: "::before", left: NM.flat, right: NM.flat, height: "1px", backgroundColor: C.hair }],
  ["계정 줄", "[data-my-section=account]", { minH: NM.account, borderTopLeftRadius: NM.flat, paddingLeft: NM.flat }],
  ["계정 얼굴 원", "[data-my-section=account] svg", { borderTopLeftRadius: "50%", backgroundColor: C.tint, color: C.accent }],
];
const GAPS_MY = [
  ["좌우 16(왼)", "@view", "left", "[data-my-section=usage]", "left", 16],
  // 계정 카드가 맨 위(우리 모양 own-look my.layout) — 큰 제목 → 계정 카드 20 · 계정 카드 → 사용량 카드 12(카드 사이 실측)
  ["좌우 16(오른)", "[data-my-section=usage]", "right", "@view", "right", 16],
  ["큰 제목 → 계정 카드", "[data-my-screen] h1", "bottom", "[data-my-section=account]", "top", 20],
  ["계정 카드 → 사용량 카드", "[data-my-section=account]", "bottom", "[data-my-section=usage]", "top", 0],
  ["사용량 제목 → 막대", "[data-my-section=usage] h2", "bottom", "[data-my-meter]", "top", 10, true],
  ["막대 → 안내", "[data-my-meter]", "bottom", "[data-my-usage-note]", "top", 10, true],
  ["사용량 막대 왼끝 = 구역 왼끝", "[data-my-section=usage]", "left", "[data-my-meter]", "left", 0, true],
  ["사용량 → 연결 카드", "[data-my-section=usage]", "bottom", "[data-my-section=links]", "top", 0],
  ["연결 제목 → 개수", "[data-my-connections] b", "right", "[data-my-connections] b + span", "left", 10, true],
  ["연결 카드 → 묶음 라벨", "[data-my-section=links]", "bottom", "[data-my-section=privacy] [data-my-group-label]", "top", NM.band],
  ["묶음 라벨 → 카드", "[data-my-section=privacy] [data-my-group-label]", "bottom", "[data-my-note]", "top", 8],
  ["안내 카드 → 줄 카드", "[data-my-note]", "bottom", "[data-my-section=privacy] [data-my-group-rows]", "top", 0],
  // 라벨 글은 왼 32 = 상자 왼 16 + 안쪽 16(위 표의 paddingLeft)
  ["묶음 라벨 상자 왼 16", "@view", "left", "[data-my-section=app] [data-my-group-label]", "left", 16],
  ["줄 아이콘 왼끝 = 줄 왼끝", "[data-my-row=autonomy]", "left", "[data-my-row=autonomy] svg", "left", 0],
  ["줄 아이콘 → 글", "[data-my-row=autonomy] svg", "right", "[data-my-row=autonomy] [data-my-row-label]", "left", 13],
  ["줄 › 오른끝 = 줄 오른끝", "[data-my-row=autonomy] [data-my-chev]", "right", "[data-my-row=autonomy]", "right", 0],
];
const MEASURED_SUB = [
  ["← 단추", "[data-my-back]", { w: 44, h: 44, borderTopLeftRadius: "50%", borderTopColor: C.ring, backgroundColor: C.white, color: C.icon }],
  ["하위 제목", "[data-my-sub] h1", { fontSize: "19px", fontWeight: "700", color: C.ink, textAlign: "center" }],
];
const GAPS_SUB = first => [
  ["← 왼 16", "@view", "left", "[data-my-back]", "left", 16],
  ["← 끝 → 첫 카드", "[data-my-back]", "bottom", first, "top", 21],
  ["좌우 16", "@view", "left", first, "left", 16],
];
// 내 설정 › 얼마나 맡기실래요 = 2차 시안(사장님 2026-12-17 남은 화면 맞추기 — 우리가 정한 값 lib/look/sub-v2-rest-my.json seen. 예전 값은 참고 앱 '권한 설정' 실측 2-7-2: 회색 바탕 · 흰 카드 r33 · 요약 #FAFAFA r19 · 17/16. 소스 쪽 scripts/rule-sub-v2-rest-my.test.ts)
//   흰 바탕 · 테두리 대표 카드 · 파란 기운 요약 · 아래 안내 회색 한 줄. 막대 한 벌(판 40 · 손잡이 31 · 칸 점 5 · 채움 파랑)은 실측 그대로
const RESTV2 = JSON.parse(readFileSync(new URL("../lib/look/sub-v2-rest-my.json", import.meta.url), "utf8")).seen, RL = RESTV2.level;
const RESTBASE = JSON.parse(readFileSync(new URL("../lib/look/sub-v2-my.json", import.meta.url), "utf8")).seen;
const MEASURED_AUTONOMY = [
  ["흰 바탕", "[data-my-sub=autonomy]", { backgroundColor: seenRgb(RESTV2.page) }],
  ["단계 카드", "[data-my-autonomy-card]", { borderTopLeftRadius: RL.cardRadius, borderTopWidth: RL.cardBorder, backgroundColor: C.white, paddingTop: RL.cardPadTop, paddingBottom: RL.cardPadBottom }],
  ["슬라이더 판", "[data-my-autonomy-track]", { h: 40, pill: true, backgroundColor: C.cardLine }],
  ["슬라이더 채움", "[data-my-autonomy-fill]", { backgroundColor: C.accent }],
  ["손잡이", "[data-my-autonomy-thumb]", { w: 31, h: 31, backgroundColor: C.white }],
  ["칸 점", "[data-my-autonomy-dot]", { w: 5, h: 5 }],
  ["고른 칸 이름", "[data-autonomy-option][data-on]", { fontSize: "13px", fontWeight: "700", color: C.ink }],
  ["다른 칸 이름", "[data-autonomy-option]:not([data-on])", { fontSize: "13px", color: C.sub }],
  ["요약 카드", "[data-my-autonomy-summary]", { borderTopLeftRadius: RL.summaryRadius, backgroundColor: seenRgb(RESTBASE.tint), paddingTop: RL.summaryPadTop, paddingBottom: RL.summaryPadBottom, paddingLeft: RL.summaryPadLeft }],
  ["요약 제목", "[data-my-autonomy-summary] b", { fontSize: RL.summaryTitle, fontWeight: RL.summaryTitleWeight, color: C.ink }],
  ["요약 설명", "[data-my-autonomy-summary] p", { fontSize: RL.summaryLine, lineHeight: RL.summaryLineHeight, color: seenRgb(RESTV2.sub) }],
  ["아래 안내", "[data-my-autonomy-note]", { fontSize: RL.note, color: seenRgb(RESTV2.sub) }],
];
const GAPS_AUTONOMY = [
  ["슬라이더 → 칸 이름", "[data-my-autonomy-track]", "bottom", "[data-autonomy-option]", "top", 8],
  ["칸 이름 → 요약 카드", "[data-autonomy-option]", "bottom", "[data-my-autonomy-summary]", "top", 20],
  ["카드 → 슬라이더 좌우(테두리 + 안쪽 + 막대 여백)", "[data-my-autonomy-card]", "left", "[data-my-autonomy-track]", "left", RL.sliderSide],
  ["요약 제목 → 설명", "[data-my-autonomy-summary] b", "bottom", "[data-my-autonomy-summary] p", "top", RL.summaryGap],
  ["단계 카드 → 아래 안내", "[data-my-autonomy-card]", "bottom", "[data-my-autonomy-note]", "top", RL.noteTop],
];
// 내 설정 › 알림 = 2차 시안(사장님 2026-12-16 — 우리가 정한 값 lib/look/sub-v2-my.json seen. 참고 앱 실측 알약 68 · r34 · 아래 가운데 설명은 이 화면에서 쓰지 않는다. 소스 쪽 scripts/rule-sub-v2-my.test.ts)
//   '알림 받기' = 파란 기운 대표 카드 · 나머지 = 묶음 이름 + 선으로 나눈 줄(바탕 없음 · 이름만 — 설명 줄 없음 · 강조색 선 아이콘). 스위치(52×32 · 켜짐 색)는 실측 그대로
const SUBV2 = JSON.parse(readFileSync(new URL("../lib/look/sub-v2-my.json", import.meta.url), "utf8")).seen, SA = SUBV2.alerts;
const MEASURED_ALERTS = [
  ["흰 바탕", "[data-my-sub=alerts]", { backgroundColor: C.white }],
  ["대표 카드", "[data-my-alert-kind=allow]", { minH: SA.hero, borderTopLeftRadius: SA.heroRadius, backgroundColor: seenRgb(SUBV2.tint) }],
  ["대표 카드 제목", "[data-my-alert-kind=allow] span > span:first-child", { fontSize: SA.heroTitle, fontWeight: SA.heroTitleWeight, color: C.ink }],
  ["대표 카드 스위치", "[data-my-alert-kind=allow] input", { w: 52, h: 32, pill: true }],
  ["묶음 이름", "[data-my-work-alerts] h2", { fontSize: SA.label, fontWeight: SA.heroTitleWeight, color: C.ink }],
  ["줄", "[data-my-switch=enabled]", { minH: SA.row, backgroundColor: C.clear, borderTopLeftRadius: "0px" }],
  ["줄 아이콘", "[data-my-switch=enabled] svg", { color: seenRgb(SUBV2.accent) }],
  ["줄 제목", "[data-my-switch=enabled] span > span:first-child", { fontSize: SA.rowTitle, color: C.ink }],
  ["스위치", "[data-my-switch=enabled] input", { w: 52, h: 32, pill: true }],
  ["켜진 스위치", "[data-my-switch] input:checked:not(:disabled)", { backgroundColor: C.switchOn, optional: true }],
];
const GAPS_ALERTS = [
  ["묶음 사이", "[data-my-alert-kinds]", "bottom", "[data-my-work-alerts]", "top", SA.group],
  ["줄 → 다음 줄(띄우지 않고 선만 — 선은 다음 줄 상자 안)", "[data-my-switch=enabled]", "bottom", "[data-my-switch=progress]", "top", 0],
  ["스위치 오른 끝 = 줄 안쪽 끝", "[data-my-switch=enabled] input", "right", "[data-my-switch=enabled]", "right", SA.rowPadRight],
];
/** 실측 표를 화면에서 잰다(틀 안이면 틀 안) — 어긋난 것은 '실측: 이름 지금 ≠ 실측' 으로 남긴다 */
async function measure(page, at, screen, props, gaps) {
  const found = await page.evaluate(`((props, gaps) => {
    const out = [], px = v => parseFloat(v), view = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: innerHeight };
    const rect = sel => sel === "@view" ? view : document.querySelector(sel)?.getBoundingClientRect() ?? null;
    for (const [name, sel, want] of props) {
      const el = document.querySelector(sel);
      if (!el) { if (!want.optional) out.push(name + ": 없어요(" + sel + ")"); continue; }
      const cs = getComputedStyle(el, want.pseudo ?? null), box = el.getBoundingClientRect();
      for (const [key, value] of Object.entries(want)) {
        if (key === "optional" || key === "pseudo") continue;
        if (key === "w" || key === "h") { const got = key === "w" ? box.width : box.height; if (Math.abs(got - value) > 1) out.push(name + " " + (key === "w" ? "폭" : "높이") + " " + Math.round(got * 10) / 10 + " ≠ " + value); continue; }
        if (key === "minH") { if (box.height < value - 1) out.push(name + " 높이 " + Math.round(box.height) + " < " + value); continue; }
        if (key === "pill") { if (px(cs.borderTopLeftRadius) < box.height / 2 - 0.5 && cs.borderTopLeftRadius !== "50%") out.push(name + " 끝이 완전히 둥글지 않아요(" + cs.borderTopLeftRadius + ")"); continue; }
        const got = cs[key];
        const tone = v => { const m = /^color\\(srgb ([\\d.]+) ([\\d.]+) ([\\d.]+)\\)$/.exec(v); if (m) return [m[1], m[2], m[3]].map(x => Math.round(x * 255)); const r = /^rgb\\((\\d+), (\\d+), (\\d+)\\)$/.exec(v); return r ? [+r[1], +r[2], +r[3]] : null; };
        const a = /Color$|^color$/.test(key) ? tone(got) : null, b = a ? tone(value) : null;
        const same = a && b ? a.every((x, i) => Math.abs(x - b[i]) <= 2) : /px$/.test(value) && /px$/.test(got) ? Math.abs(px(got) - px(value)) <= 0.5 : got === value;
        if (!same) out.push(name + " " + key + " " + got + " ≠ " + value);
      }
    }
    for (const [name, a, edgeA, b, edgeB, want, optional] of gaps) {
      const ra = rect(a), rb = rect(b);
      if (!ra || !rb) { if (!optional) out.push(name + ": 잴 것이 없어요(" + (ra ? b : a) + ")"); continue; }
      const got = rb[edgeB] - ra[edgeA];
      if (Math.abs(got - want) > 1) out.push(name + " " + Math.round(got * 10) / 10 + " ≠ " + want);
    }
    return out;
  })(${JSON.stringify(props)}, ${JSON.stringify(gaps)})`).catch(error => [`재기 실패: ${String(error).slice(0, 120)}`]);
  for (const item of found) violations.push(`${at}px · ${screen} · 실측: ${item}`);
}

/*
 * 규칙 ㉑ — 기기 안 브라우저 화면. 넘겨받기 화면(agent-handover-screen.module.css 실측값)의 틀을 그대로 쓰는지 계산된 값으로 잰다. 휴대폰 폭에서만(375 · 412)
 */
async function deviceScreen(page, width, mobile) {
  if (!mobile) return;
  for (const at of [375, 412]) {
    await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
    for (const turn of ["agent", "human"]) {
      const screen = `기기 안 브라우저(${turn === "agent" ? "AI 차례" : "손님 차례"})`;
      await page.goto(`${BASE}/dev/device-browser?fixture=${turn}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-agent-device-screen]", { timeout: 20000 }).catch(() => {});
      const got = await page.evaluate(() => {
        const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(), s = getComputedStyle(el); return { w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10, top: b.top, bottom: b.bottom, left: b.left, right: b.right, bg: s.backgroundColor, color: s.color, radius: s.borderTopLeftRadius, size: s.fontSize, weight: Number(s.fontWeight) }; };
        const root = document.querySelector("[data-agent-device-screen]");
        return { root: box(root), back: box(document.querySelector("[data-agent-device=back]")), stop: box(document.querySelector("[data-agent-device=stop]")), done: box(document.querySelector("[data-agent-device=done]")), stage: box(document.querySelector("[data-agent-device-stage]")), line: (document.querySelector("[data-agent-device-line]")?.textContent ?? "").trim(), H: innerHeight, W: innerWidth };
      }).catch(() => null);
      const want = (ok, what) => { if (!ok) violations.push(`${at}px · ${screen} · ${what}`); };
      if (!got?.root) { violations.push(`${at}px · ${screen} · 검사 못 함: /dev/device-browser 가 뜨지 않았어요`); continue; }
      want(got.root.bg === "rgb(0, 0, 0)" && got.root.w === got.W && got.root.h === got.H, `바탕 ${got.root.bg} · ${got.root.w}×${got.root.h} ≠ 검정 전체 화면`);
      want(got.back && got.back.w === 44 && got.back.h === 44 && got.back.bg === "rgb(255, 255, 255)" && got.back.radius === "50%" && Math.abs(got.back.top - 16) <= 0.5 && Math.abs(got.back.left - 16) <= 0.5, `← 원 ${JSON.stringify(got.back)} ≠ 흰 원 44 · 위 16 · 왼쪽 16`);
      if (turn === "agent") {
        want(got.stop && got.stop.w === 44 && got.stop.h === 44 && got.stop.bg === "rgb(255, 255, 255)" && Math.abs(got.W - got.stop.right - 16) <= 0.5, `[멈추기] ${JSON.stringify(got.stop)} ≠ 흰 원 44 · 오른쪽 16`);
        want(!got.done, "AI 차례인데 [다 했어요]가 보여요");
        want(got.line === "AI가 이 화면에서 일하는 중", `AI 차례 줄 '${got.line}'`);
      } else {
        want(!got.stop, "손님 차례인데 [멈추기]가 보여요");
        want(got.done && got.done.w === 135 && got.done.h === 54 && got.done.radius === R && got.done.bg === "rgb(255, 255, 255)" && got.done.color === "rgb(0, 0, 0)" && got.done.size === "17px" && got.done.weight >= 700, `[다 했어요] ${JSON.stringify(got.done)} ≠ 135×54 r${R} 흰 바탕 · 검정 17 굵게`);
        want(got.done && Math.abs(got.H - got.done.bottom - 12) <= 0.5 && Math.abs((got.done.left + got.done.right) / 2 - got.W / 2) <= 0.5, `[다 했어요] 자리 ≠ 가운데 · 아래 12`);
      }
      want(got.stage && Math.abs(got.stage.top - (got.back.bottom + 12)) <= 0.5 && Math.abs(got.stage.bottom - (got.H - 12 - 54 - 12)) <= 0.5 && got.stage.w === got.W, `브라우저 자리 ${JSON.stringify(got.stage)} ≠ 위 원 아래 12 ~ 아래 알약 위 12 · 가로 꽉`);
      await check(page, screen, at);
    }
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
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
    await (await import("./ui-rules-measured-values-4.mjs")).measuredValues4(page, BASE, width, mobile, violations); // 로그인 안내 · 사람 탭 실측 값(14 X-20 · X-21 · Y-47 · Y-55) — 따로 연 맥락에서
    // 홈(로그인 전) — 입력칸에 글을 쓴 상태로 본다
    await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 });
    await sleep(1500);
    if (await page.$("#home-idea")) { await page.type("#home-idea", "동네 반찬가게 하고 싶어요"); await sleep(300); }
    await check(page, "홈", width);
    await (await import("./ui-rules-measured-values-5.mjs")).measuredValues5(page, BASE, width, mobile, violations); // 사업 구경 실측 값(14 X-14 · X-15 · X-16) — 따로 연 맥락에서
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
    // 대화 — 합성 로그인 뒤 첫 말. '동의 기록이 없는 계정'에서 시작한다 — 같은 미리보기 서버로 다시 돌리면 앞 돌림의 동의가 서버 메모리에 남아 있어(2026-12-06 두 번째 돌림에서 걸림) 설정의 철회와 같은 길로 먼저 지운다
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-ui-${width}&next=%2Fplan%2Fme`, { waitUntil: "networkidle2", timeout: 120000 });
    await page.evaluate(`fetch("/api/consent/ai", { method: "DELETE" }).then(r => r.status)`).catch(() => 0);
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-ui-${width}&next=%2Fplan%2Fstudio%3Fnew%3D1`, { waitUntil: "networkidle2", timeout: 120000 });
    await sleep(2500);
    // 규칙 ⑥ — 동의 기록이 없는 계정은 대화 화면 대신 동의 단계를 먼저 본다(말을 쓰기 전). 동의하면 대화 화면으로 돌아오고, 보낸 말에는 창이 끼어들지 않는다
    await consentStep(page, width, "대화(들어갈 때)");
    const box = await page.$("textarea");
    if (box) { await box.click(); await box.type("아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.", { delay: 2 }); await check(page, "대화(첫 말 입력)", width); await page.keyboard.press("Enter"); await clickText(page, "보내기"); }
    if (box) await noCardAfterSend(page, width, "대화(첫 말)");
    await sleep(5500);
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
    // 사업계획서는 무료라(2026-12-27) 결제 화면이 파는 것은 도메인 연결 하나 — 상품 없이 열면 사업 화면으로 돌려보내므로 상품을 달고 연다
    if (planId) {
      await page.goto(`${BASE}/plan/pay?planId=${encodeURIComponent(planId)}&product=domain`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {}); await sleep(3000);
      if (!new URL(page.url()).pathname.startsWith("/plan/pay")) violations.push(`${width}px · 결제 화면 · 검사 못 함: 도메인 결제 화면이 열리지 않았어요(${page.url().replace(BASE, "")})`);
      await check(page, "결제 화면", width);
    }
    else violations.push(`${width}px · 결제 화면 · 검사 못 함: 사업 방향까지 가지 못했어요(${page.url().replace(BASE, "")})`);
    // 실행판(대신 준비해 드리는 일) → 준비 화면(사업자등록) — 주소 줄을 열어 글을 쓴 상태로 본다. 사업이 주소에 없으면 지금 고른 사업으로 열린다
    const agentQuery = planId ? `?planId=${encodeURIComponent(planId)}` : "";
    await page.goto(`${BASE}/plan/agent${agentQuery}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-agent-task]", { timeout: 20000 }).catch(() => {});
    if (await page.$("[data-agent-task]")) {
      await check(page, "실행판", width);
    } else violations.push(`${width}px · 실행판 · 검사 못 함: 일 목록이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
    // 앱 · 서비스 연결 — 실행판의 연결 줄 주소(lib/agent/links.ts agentConnectionsHref)는 나 탭 › 앱 · 서비스 연결 한 화면. 세 칸 타일과 분류 알약(정부)까지 본다.
    // 옛 주소(/plan/agent/connections)로 와도 같은 화면 · 같은 값(planId)이고 ← 는 그 사업의 실행판(규칙 시험 scripts/rule-apps-one-screen.test.ts)
    await page.goto(`${BASE}/plan/agent/connections${agentQuery}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-my-apps] [data-apps-row]", { timeout: 20000 }).catch(() => {});
    if (await page.$("[data-my-apps] [data-apps-row]")) {
      const landed = new URL(page.url());
      if (landed.pathname !== "/plan/my/apps" || (planId && landed.searchParams.get("planId") !== planId)) violations.push(`${width}px · 앱 · 서비스 연결 · 옛 주소가 값을 들고 새 화면으로 가지 않았어요(${page.url().replace(BASE, "")})`);
      const backTo = await page.evaluate(() => document.querySelector("[data-apps-back]")?.getAttribute("href") ?? "");
      if (planId && backTo !== `/plan/agent${agentQuery}`) violations.push(`${width}px · 앱 · 서비스 연결 · ← 가 그 사업의 실행판이 아니에요(${backTo})`);
      await check(page, "앱 · 서비스 연결", width);
      await page.evaluate(() => document.querySelector("[data-apps-pill=gov]")?.click()); await sleep(300);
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
     * 자율 채팅(/plan/talk) — 운영자 계정(syn-1 · 미리보기에서만 켜져 있다)으로: 첫 대화 → 첫 말(질문 · 보기 칩 없이 계획서 확인 카드) → 작업 카드 → 결과물 시트 → (휴대폰) 연결 끊김 · 저절로 다시 보내기 → 412px.
     * 입력칸 대비 · 375px 넘침에 더해, 장면마다 입력창이 열려 있는지(막히거나 가려지지 않는지) · 규칙 ⑨ 실측값을 본다(scripts/talk-screen.test.ts · scripts/talk-frame-measured.test.ts 의 화면 쪽).
     */
    {
      // 375px: 앞 장면(실측 값 5 등)이 이 계정으로 이미 동의했을 수 있다 — 철회해 '동의 기록 없음'에서 들어간다(설정의 철회와 같은 길)
      if (mobile) {
        await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.evaluate(`fetch("/api/consent/ai", { method: "DELETE" })`).catch(() => {});
      }
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      if (!mobile) await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
      /*
       * 규칙 ⑥ — 들어가기 전에 받는다. 375px: 이 기기에서 처음 온 계정(syn-1)이라 동의 단계를 먼저 본다.
       * 1440px: 같은 계정이 375px(다른 기기)에서 이미 동의했다 — 계정 기록으로 단계 · 시트 없이 바로 대화 화면이어야 한다.
       */
      if (mobile) { if (await consentStep(page, width, "자율 채팅(들어갈 때)")) await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {}); }
      else {
        await sleep(2500);
        if (new URL(page.url()).pathname !== "/plan/talk") violations.push(`${width}px · 자율 채팅(들어갈 때) · 다른 기기에서 이미 동의한 계정인데 동의 단계로 보냈어요(${page.url().replace(BASE, "")})`);
        if (await page.evaluate(`!!document.querySelector("dialog[data-ai-consent]")?.open`).catch(() => false)) violations.push(`${width}px · 자율 채팅(들어갈 때) · 다른 기기에서 이미 동의한 계정인데 시트로 다시 물었어요`);
      }
      const composer = () => page.evaluate(`(() => { const box = document.querySelector("[data-talk-composer] textarea"), send = document.querySelector("[data-talk-composer] button[type=submit]"); if (!box || !send) return "입력창이 없어요"; if (box.disabled || box.readOnly) return "입력창이 막혀 있어요"; const hit = el => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && r.bottom <= innerHeight + 1 && top && el.contains(top); }; return hit(box) && hit(send) ? "" : "입력창 · 보내기 단추가 가려져 있어요"; })()`);
      const talkCheck = async name => { const problem = await composer(); if (problem) violations.push(`${width}px · ${name} · ${problem}`); await check(page, name, width); };
      const talkSay = async text => { const input = await page.$("[data-talk-composer] textarea"); await input.click(); await input.type(text, { delay: 2 }); };
      const talkSend = () => page.evaluate(`document.querySelector("[data-talk-composer] button[type=submit]").click()`);
      const talkClear = () => page.evaluate(`(() => { const box = document.querySelector("[data-talk-composer] textarea"); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set; set.call(box, ""); box.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      const userCount = () => page.evaluate(`document.querySelectorAll("[data-talk-message=user]").length`);
      if (!(await page.$("[data-talk-composer] textarea"))) violations.push(`${width}px · 자율 채팅 · 검사 못 함: 화면이 열리지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        // R-FIRST-1 — 첫 대화: 인사 → 할 수 있는 일(AI 말풍선 둘) → 자율 단계 3칸 막대 + 단추 하나. 빈 화면 칩 없음
        const opening = await page.evaluate(`({ intro: document.querySelectorAll("[data-talk-intro] [data-talk-bubble]").length, choices: Number(document.querySelector("[data-talk-choice] input[type=range]")?.max ?? -1) + 1, go: document.querySelectorAll("[data-talk-choice] button").length, starters: !!document.querySelector("[data-talk-starters]") })`);
        if (opening.intro !== 2 || opening.choices !== 3 || opening.go !== 1 || opening.starters) violations.push(`${width}px · 자율 채팅(첫 대화) · 인사 · 할 수 있는 일 · 자율 단계 선택지가 아니에요(${JSON.stringify(opening)})`);
        await measured(page, width, "자율 채팅(첫 대화)");
        await talkCheck("자율 채팅(첫 대화)");
        // R-INPUT-1 — 빈 칸에서 보내기 원을 눌러도 아무것도 보내지 않는다
        const before = await userCount();
        await talkSend(); await sleep(400);
        if (await userCount() !== before) violations.push(`${width}px · 자율 채팅(빈 칸 보내기) · 글이 없는데 보내졌어요`);
        await talkSay("아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.");
        await talkCheck("자율 채팅(입력 중)");
        /*
         * 생각하는 중 덩어리(2026-12-06 사장님 결정 — 머리줄 상태 한 줄을 대신한다) — 보내는 순간부터 덩어리의 머리 글 · 단계 줄을 모두 모은다.
         *   단계 줄은 덩어리 문구 표(lib/talk/thinking.ts THINKING_WORDS · THINKING_TOOL_WORDS)의 말만 · 첫 줄은 '부탁 읽는 중' · 머리줄에는 진행 글이 한 번도 없다
         */
        const thinkingSource = readFileSync(new URL("../lib/talk/thinking.ts", import.meta.url), "utf8");
        const tableOf = (name) => { const from = thinkingSource.indexOf(`export const ${name}`); const body = thinkingSource.slice(from, thinkingSource.indexOf("};", from)); return [...body.matchAll(/^\s+\w+: "([^"]+)",$/gm)].map((match) => match[1]); };
        const thinkingWords = [...tableOf("THINKING_WORDS"), ...tableOf("THINKING_TOOL_WORDS")];
        await page.evaluate(`(() => { window.__thinkSeen = []; window.__thinkHeads = []; window.__headStatus = 0; const note = () => { if (document.querySelector("[data-talk-head] [data-talk-activity]")) window.__headStatus += 1; for (const block of document.querySelectorAll("[data-talk-thinking][data-state=live]")) { const head = (block.querySelector("[data-thinking-head]")?.textContent || "").trim(); if (head && window.__thinkHeads.at(-1) !== head) window.__thinkHeads.push(head); for (const li of block.querySelectorAll("[data-thinking-line]")) { const t = (li.textContent || "").trim(); if (t && !window.__thinkSeen.includes(t)) window.__thinkSeen.push(t); } } }; window.__statusWatch?.disconnect(); window.__statusWatch = new MutationObserver(note); window.__statusWatch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }); })()`);
        await talkSend();
        // 규칙 ⑥ — 말을 보낸 뒤에는 동의 창이 뜨지 않는다(들어올 때 끝났다)
        await noCardAfterSend(page, width, "자율 채팅(첫 말)");
        /*
         * R-NOQ-1 — 접수 질문표 없음: 사업 문장 한 번 → 금액 질문 · 보기 칩 없이 답한다.
         * 범용 비서(2026-12-05): 계획서는 옵션 — 사업을 처음 말한 차례에는 계획서 카드를 내밀지 않는다(대출 · 투자 · 지원 사업 이야기가 아니면).
         * 손님이 말로 원하면(아래 '사업계획서 만들어 줘') 그때 계획서 확인 카드가 뜬다(scripts/talk-general-assistant.test.ts f · 화면 쪽).
         */
        await page.waitForFunction(`document.querySelectorAll("[data-talk-message=user]").length >= 1 && [...document.querySelectorAll("[data-talk-message=assistant]")].some(el => el.innerText.trim()) && !document.querySelector("[data-talk-thinking][data-state=live]")`, { timeout: 30000 }).catch(() => {});
        await sleep(800);
        // 사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩: 여기서 세는 것은 보기 칩(질문의 답 — choices)만. 다음 말 칩(data-chip-kind=next)은 첫 말에도 붙는다(scripts/ui-rules.d/next-say.mjs ①)
        const firstTurn = await page.evaluate(`({ plan: !!document.querySelector("[data-talk-card=confirm-plan]"), chips: document.querySelectorAll("[data-talk-choices]:not([data-chip-kind=next]) button").length, said: [...document.querySelectorAll("[data-talk-message=assistant]")].map(el => el.innerText).join(" ") })`);
        if (!firstTurn.said.trim()) violations.push(`${width}px · 자율 채팅(첫 말) · 사업 문장 뒤에 AI 답이 오지 않았어요`);
        if (firstTurn.plan) violations.push(`${width}px · 자율 채팅(첫 말) · 사업을 처음 말한 차례에 계획서 카드를 내밀었어요(계획서는 옵션 — 손님이 원할 때)`);
        if (firstTurn.chips || /(얼마|예산|금액|몇\s*시간)[^.?!]*\?/.test(firstTurn.said)) violations.push(`${width}px · 자율 채팅(첫 말) · 금액 질문이나 보기 칩이 나왔어요(접수 질문표는 없어요)`);
        // 말로 켜기 — '사업계획서 만들어 줘' 한 마디 → 계획서 확인 카드 · 카드가 뜨면 덩어리가 멈춘다(실측: 카드가 뜨면 상태 줄이 사라짐)
        await talkSay("사업계획서 만들어 줘"); await talkSend();
        await page.waitForSelector("[data-talk-card=confirm-plan]", { timeout: 30000 }).catch(() => {});
        await sleep(800);
        const planTurn = await page.evaluate(`({ plan: !!document.querySelector("[data-talk-card=confirm-plan]") })`);
        if (!planTurn.plan) violations.push(`${width}px · 자율 채팅(계획서 부탁) · '사업계획서 만들어 줘' 뒤에 계획서 확인 카드가 나오지 않았어요`);
        {
          const seen = await page.evaluate(`window.__thinkSeen || []`), heads = await page.evaluate(`window.__thinkHeads || []`), headStatus = await page.evaluate(`window.__headStatus || 0`);
          const left = await page.evaluate(`!!document.querySelector("[data-talk-thinking][data-state=live]")`);
          const odd = seen.filter((line) => !thinkingWords.includes(line));
          if (thinkingWords.length < 10 || odd.length) violations.push(`${width}px · 자율 채팅(첫 말) · 생각하는 중 덩어리에 문구 표에 없는 줄이 떴어요(${odd.join(" · ") || "표를 읽지 못함"})`);
          if (seen[0] !== "부탁 읽는 중") violations.push(`${width}px · 자율 채팅(첫 말) · 보낸 뒤 덩어리가 '부탁 읽는 중'으로 시작하지 않았어요(${seen.join(" → ") || "없음"})`);
          if (!heads.includes("생각하는 중")) violations.push(`${width}px · 자율 채팅(첫 말) · 도는 동안 덩어리 머리 글이 '생각하는 중'이 아니었어요(${heads.join(" → ") || "덩어리 없음"})`);
          if (headStatus) violations.push(`${width}px · 자율 채팅(첫 말) · 머리줄에 진행 글이 떴어요(${headStatus}번 — 진행은 대화 안 덩어리에만)`);
          if (planTurn.plan && left) violations.push(`${width}px · 자율 채팅(첫 말) · 카드가 떴는데 덩어리가 아직 돌고 있어요(실측: 카드가 뜨면 멈춤)`);
        }
        // 규칙 ⑨ — 실측값(빈 입력창일 때 잰다)
        await measured(page, width, "자율 채팅(대화 중)");
        await talkSay("이 말은 아직 보내지 않은 글이에요");
        await talkCheck("자율 채팅(첫 말 → 계획서 카드)");
        await talkClear();
        await talkSay("사업자등록 해 줘"); await talkSend();
        await page.waitForSelector("[data-talk-card=task]", { timeout: 30000 }).catch(() => {});
        await sleep(1500);
        const taskButtons = await page.evaluate(`(() => { const card = document.querySelector("[data-talk-card=task]"); return card ? [...card.querySelectorAll("button, a")].filter(e => e.getBoundingClientRect().width > 0).length : -1; })()`);
        if (taskButtons !== 1) violations.push(`${width}px · 자율 채팅(작업 카드) · 카드에 단추가 하나가 아니에요(${taskButtons}개)`);
        if (await page.$("dialog[open]")) violations.push(`${width}px · 자율 채팅(작업 카드) · 팝업(dialog)이 떠 있어요`);
        await talkCheck("자율 채팅(작업 카드)");
        // 결과물 카드 [열기] → 시트 — 범용 비서에는 '할 일 목록' 카드가 없어 홈페이지 결과물 카드로 연다(make_homepage · 보관함 카드는 탭으로 간다)
        await talkSay("홈페이지 만들어 줘"); await talkSend();
        await page.waitForSelector("[data-talk-card=result] button", { timeout: 30000 }).catch(() => {});
        await sleep(800);
        await page.evaluate(`document.querySelector("[data-talk-card=result] button")?.click()`);
        await page.waitForSelector("[data-talk-sheet] iframe", { timeout: 10000 }).catch(() => {});
        await sleep(2500);
        if (!(await page.$("[data-talk-sheet]"))) violations.push(`${width}px · 자율 채팅(시트) · [열기]를 눌러도 시트가 열리지 않았어요`);
        await talkCheck("자율 채팅(결과물 시트)");
        await page.evaluate(`document.querySelector("[data-talk-sheet] header button")?.click()`); await sleep(400);
        // 규칙 ⑳ — 길게 누르기 · 링크 미리보기 · 첨부 줄(휴대폰 폭)
        const shot = w => (process.env.UI_RULES_SHOTS ? name => page.screenshot({ path: `${process.env.UI_RULES_SHOTS}/${name}-${w}.png` }) : null);
        if (mobile) await talkExtras({ page, width, violations, talkSay, talkSend, check, sleep, shot: shot(width) });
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
          await page.waitForFunction(`!document.querySelector("[data-talk-thinking][data-state=live]")`, { timeout: 20000 }).catch(() => {});
          await sleep(800);
        }
        // 412px — 참고 앱 캡처와 같은 폭(1080 / 2.625). 휴대폰 폭에서만(1440 은 틀 안 430)
        if (mobile) {
          await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true }); await sleep(800);
          await measured(page, 412, "자율 채팅(412 · 대화 중)");
          { const problem = await composer(); if (problem) violations.push(`412px · 자율 채팅(412 · 대화 중) · ${problem}`); }
          await check(page, "자율 채팅(412 · 대화 중)", 412);
          await talkExtras({ page, width: 412, violations, talkSay, talkSend, check, sleep, shot: shot(412) });
          await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(500);
        }
        /*
         * 규칙 ⑥ — 철회 · 거부. 설정의 철회와 같은 길(DELETE /api/consent/ai)로 철회하면 다음에 대화 화면에 들어갈 때 동의 단계를 다시 거치고, [동의하지 않고 계속]을 눌러도
         * 대화 화면으로 돌아와 깨지지 않는다(입력창이 열려 있다). 거부한 뒤 말을 보내면 창은 뜨지 않고(대화 중에 끼어들지 않는다) 쓴 말이 입력창으로 돌아온다.
         */
        const withdrawn = await page.evaluate(`fetch("/api/consent/ai", { method: "DELETE" }).then(r => r.status)`).catch(() => 0);
        if (withdrawn !== 200) violations.push(`${width}px · 자율 채팅(동의 철회) · 철회가 되지 않았어요(${withdrawn})`);
        await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        {
          if (await consentStep(page, width, "자율 채팅(철회 뒤 들어갈 때)", { decline: true }) && await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).then(() => true).catch(() => false)) {
            const leakedAfter = [];
            const onSay = request => { if (aiRequest(request)) leakedAfter.push(new URL(request.url()).pathname); };
            page.top.on("request", onSay);
            await talkSay("철회한 뒤 보낸 말이에요"); await talkSend();
            await noCardAfterSend(page, width, "자율 채팅(동의 안 함 뒤 보낸 말)");
            page.top.off("request", onSay);
            if (leakedAfter.length) violations.push(`${width}px · 자율 채팅(동의 안 함 뒤) · 동의하지 않았는데 AI 길 요청이 나갔어요(${leakedAfter.join(", ")})`);
            const kept = await page.evaluate(`document.querySelector("[data-talk-composer] textarea")?.value || ""`).catch(() => "");
            if (!kept.includes("철회한 뒤 보낸 말이에요")) violations.push(`${width}px · 자율 채팅(동의 안 함 뒤) · 보내지 못한 말이 입력창으로 돌아오지 않았어요`);
            const problem = await composer();
            if (problem) violations.push(`${width}px · 자율 채팅(동의 안 함 뒤) · ${problem}`);
            await check(page, "자율 채팅(동의 안 함 뒤)", width);
          }
          // 다음 장면을 위해 다시 동의해 둔다
          await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))`).catch(() => {});
        }
        // 규칙 ⑭ — 받아쓰기 🎤 · 전화 대행(휴대폰 폭)
        if (mobile) await voicePhoneRule({ page, BASE, width, check, violations, sleep });
      }
    }
    /*
     * 대화 입구(scripts/talk-entry.test.ts 의 화면 쪽) — 운영자(syn-1)도 운영자가 아닌 계정(syn-ui-*)도 같다(손님도 대화가 열린다 — 2026-12-06 사장님 "운영자 손님을 왜 나누냐고 그냥 오픈하라고" ·
     * 규칙 시험 scripts/open-to-all.test.ts. 예전 규칙 '손님은 /plan 그대로 · 시트에 대화 없음'을 바꿈):
     * /plan 은 열 때마다 /plan/talk(#751 — 옛 사업 첫 화면은 대화가 켜져 있는 동안 나오지 않는다. 예전 규칙 '두 번째 /plan 은 옛 첫 화면 그대로'를 바꿈) ·
     * 고리 없음(대화 화면이 /plan 으로 되돌려 보내지 않고 그대로 머문다) · 옛 화면(/plan?view=all 내 사업)의 프로필 시트 첫 줄이 '대화'이고 누르면 /plan/talk. 375px 넘침 없음.
     */
    {
      const here = () => pathOf(viewOf(page.top));
      const openSheet = () => page.evaluate(`(() => { const b = [...document.querySelectorAll('button[aria-label^="프로필 메뉴 열기"]')].find(e => e.getBoundingClientRect().width > 0); if (b) b.click(); return !!b; })()`).catch(() => false);
      const sheetRows = () => page.evaluate(`[...document.querySelectorAll('[aria-label="프로필 메뉴 목록"] a, [aria-label="프로필 메뉴 목록"] button')].filter(e => e.getBoundingClientRect().width > 0).map(e => e.innerText.replace(/\\s+/g, " ").trim())`).catch(() => null);
      // 주소 뒤 꼬리(?planId= — 대화 화면이 지금 사업을 붙인다)는 보지 않는다
      const herePath = () => here().split("?")[0];
      const waitPath = async (path, ms) => { for (let i = 0; i < ms / 250 && herePath() !== path; i++) await sleep(250); return herePath() === path; };
      for (const [uid, who, name] of [[`syn-ui-${width}`, "손님", "손님"], ["syn-1", "운영자", "운영자"]]) {
        await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        // 동의 기록이 없는 계정(처음 온 손님)은 대화 앞에서 AI 동의 단계를 한 번 거친다(그 화면은 scripts/ui-rules.d/ai-consent-step.mjs 가 본다) — 동의하고 대화에 닿는지까지 본다
        for (let i = 0; i < 48 && herePath() !== "/plan/talk" && herePath() !== "/account/ai-consent"; i++) await sleep(250);
        if (herePath() === "/account/ai-consent") {
          await page.waitForSelector("[data-ai-consent-step=ask]", { timeout: 20000 }).catch(() => {});
          await page.evaluate(() => { document.querySelector("[data-ai-consent-step] input[type=checkbox]")?.click(); document.querySelector("[data-ai-consent-step-agree]")?.click(); }).catch(() => {});
        }
        if (!(await waitPath("/plan/talk", 15000))) { violations.push(`${width}px · 대화 입구(${who}) · /plan 을 처음 열었는데 대화로 가지 않았어요(${here()})`); continue; }
        await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
        await check(page, `대화 입구(${name} · 첫 화면 → 대화)`, width);
        // 두 번째 /plan 도 대화로 — 옛 사업 첫 화면이 다시 나오면 안 된다(#751 사장님: "배포했다며 하단바도 그대로인데?")
        await page.goto(`${BASE}/plan`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        if (!(await waitPath("/plan/talk", 15000))) violations.push(`${width}px · 대화 입구(${who}) · 두 번째 /plan 에서 대화로 가지 않았어요(${here()}) — 옛 사업 첫 화면이 다시 나와요`);
        // 고리 없음 — 대화 화면이 /plan 으로 돌려보내 /plan ↔ /plan/talk 를 오가지 않는다(대화를 쓸 수 있는 계정은 대화에 머문다)
        else { await sleep(3000); if (herePath() !== "/plan/talk") violations.push(`${width}px · 대화 입구(${who}) · 대화 화면이 다른 곳으로 되돌려 보냈어요(${here()}) — /plan ↔ 대화 고리`); }
        // 프로필 시트는 옛 화면(내 사업 /plan?view=all — /plan 에서 보내지 않는 주소)의 머리줄에 남아 있다
        await page.goto(`${BASE}/plan?view=all`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await sleep(1500);
        if (herePath() !== "/plan") violations.push(`${width}px · 대화 입구(${who}) · 검사 못 함: 내 사업(/plan?view=all)이 열리지 않았어요(${here()})`);
        else if (!(await openSheet())) violations.push(`${width}px · 대화 입구(${who}) · 검사 못 함: 머리줄에 프로필 단추가 없어요`);
        else {
          await sleep(600);
          const rows = await sheetRows();
          if (rows?.[0] !== "대화") violations.push(`${width}px · 대화 입구(${who}) · 프로필 시트 첫 줄이 '대화'가 아니에요(${(rows ?? []).join(", ")})`);
          await check(page, `대화 입구(${name} 프로필 시트)`, width);
          await page.evaluate(`[...document.querySelectorAll('[aria-label="프로필 메뉴 목록"] a')].find(e => e.innerText.trim() === "대화")?.click()`).catch(() => {});
          if (rows?.[0] === "대화" && !(await waitPath("/plan/talk", 12000))) violations.push(`${width}px · 대화 입구(${who}) · 프로필 시트의 '대화'를 눌러도 대화가 열리지 않았어요(${here()})`);
        }
      }
    }
    /*
     * 대화 카드(자율 채팅) — 참고 앱 화면을 픽셀로 잰 값(저장소 밖 명세 09 §5-1 · 명세 10 §4)과 실제 계산된 값(getComputedStyle)이 같은가. 확인 화면 /dev/talk-cards(합성 미리보기 전용)는
     * 자율 채팅과 같은 화면 틀 안에 승인 · 선택지 · 서버 브라우저 카드를 상태마다 놓는다(틀의 버튼 규칙이 카드 색 · 굵기를 덮으면 여기서 걸린다 — 미리보기에서 #777 이 흐려 보였다).
     * 소스 쪽 규칙은 scripts/approval-card.test.ts · scripts/talk-cards.test.ts.
     * 휴대폰 폭에서만 본다 — 손님은 늘 휴대폰 폭으로 본다(PC 는 430 틀 안). /dev 는 휴대폰 틀에서 빠지는 주소라(lib/client/phone-frame.ts PHONE_FRAME_SKIP) 1440 에서는 틀 없는 넓은 화면이 된다.
     */
    if (width < WIDE) {
      await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-card-fixture] [data-agent-approval]", { timeout: 20000 }).catch(() => {});
      const measured = await page.evaluate(() => {
        const rgb = (value) => value.replace(/\s+/g, "");
        const one = (which) => {
          const card = document.querySelector(`[data-card-fixture=approval-${which}] [data-agent-approval]`);
          if (!card) return null;
          const cs = getComputedStyle(card), box = card.getBoundingClientRect(), lane = card.parentElement.getBoundingClientRect();
          const [no, yes] = [...card.querySelectorAll("button")], thumb = card.querySelector("[data-agent-approval-thumb]"), next = card.nextElementSibling;
          const look = (el) => { const s = getComputedStyle(el), b = el.getBoundingClientRect(); return { bg: rgb(s.backgroundColor), color: rgb(s.color), weight: Number(s.fontWeight), opacity: s.opacity, radius: parseFloat(s.borderTopLeftRadius), height: Math.round(b.height * 10) / 10, left: b.left, right: b.right, touch: getComputedStyle(el, "::after").top, disabled: el.disabled, text: (el.textContent || "").trim() }; };
          return { radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, pad: cs.paddingLeft, bg: rgb(cs.backgroundColor), shadow: cs.boxShadow, width: box.width, lane: lane.width, right: box.right,
            title: rgb(getComputedStyle(card.querySelector("strong")).color), titleWeight: Number(getComputedStyle(card.querySelector("strong")).fontWeight),
            site: rgb(getComputedStyle(card.querySelector("[data-agent-approval-site]")).color), label: rgb(getComputedStyle(card.querySelector("dt")).color), value: rgb(getComputedStyle(card.querySelector("dd")).color),
            thumb: thumb ? { w: thumb.getBoundingClientRect().width, h: thumb.getBoundingClientRect().height, border: getComputedStyle(thumb).borderTopWidth } : null,
            no: look(no), yes: look(yes), text: card.textContent || "", tag: (card.querySelector("[data-card-title] [data-card-tag]")?.textContent || "").trim(), names: [...card.querySelectorAll("dt")].map((dt) => dt.textContent.trim()),
            question: next && next.hasAttribute("data-agent-approval-question") && !card.contains(next) ? { size: getComputedStyle(next).fontSize, color: rgb(getComputedStyle(next).color) } : null };
        };
        const ai = document.querySelector("[data-talk-message=assistant] p");
        /* 선택지 카드(명세 10 §4-2) */
        const choiceOf = (which) => {
          const card = document.querySelector(`[data-card-fixture=choice-${which}] [data-agent-choice]`);
          if (!card) return null;
          const cs = getComputedStyle(card), question = card.querySelector("p"), rows = [...card.querySelectorAll("li button")];
          const row = (el) => { const s = getComputedStyle(el), b = el.getBoundingClientRect(), no = el.querySelector("span"), ns = getComputedStyle(no), nb = no.getBoundingClientRect(); return { bg: rgb(s.backgroundColor), color: rgb(s.color), size: s.fontSize, radius: s.borderTopLeftRadius, height: Math.round(b.height * 10) / 10, top: b.top, bottom: b.bottom, opacity: s.opacity, disabled: el.disabled, chosen: el.hasAttribute("data-chosen"), check: Boolean(el.querySelector("svg")), no: { w: Math.round(nb.width), h: Math.round(nb.height), bg: rgb(ns.backgroundColor), color: rgb(ns.color), size: ns.fontSize } }; };
          return { bg: rgb(cs.backgroundColor), radius: cs.borderTopLeftRadius, pad: cs.paddingLeft, border: cs.borderTopWidth, shadow: cs.boxShadow, width: card.getBoundingClientRect().width, right: card.getBoundingClientRect().right,
            question: question && card.contains(question) ? { size: getComputedStyle(question).fontSize, color: rgb(getComputedStyle(question).color), inset: Math.round(question.firstChild ? (() => { const r = document.createRange(); r.selectNodeContents(question); return r.getBoundingClientRect().left - card.getBoundingClientRect().left - card.clientLeft /* 가는 테 안쪽에서 */; })() : 0) } : null,
            rows: rows.map(row) };
        };
        /* 서버 브라우저 카드(명세 10 §4-3) */
        const browserOf = (which) => {
          const card = document.querySelector(`[data-card-fixture=browser-${which}] [data-agent-browser]`);
          if (!card) return null;
          const cs = getComputedStyle(card), box = card.getBoundingClientRect(), lane = card.parentElement.getBoundingClientRect(), title = card.querySelector("strong"), line = card.querySelector("[data-agent-browser-line]"), thumb = card.querySelector("[data-agent-browser-thumb]"), open = card.querySelector("[data-agent-browser-open]"), expired = card.querySelector("[data-agent-browser-expired]");
          const ts = getComputedStyle(thumb), tb = thumb.getBoundingClientRect(), reopen = card.querySelector("[data-agent-browser-reopen]");
          const pill = (el) => { if (!el) return null; const s = getComputedStyle(el), b = el.getBoundingClientRect(); return { bg: rgb(s.backgroundColor), color: rgb(s.color), weight: Number(s.fontWeight), height: Math.round(b.height * 10) / 10, radius: parseFloat(s.borderTopLeftRadius), opacity: s.opacity, text: (el.textContent || "").replace(/\s+/g, " ").trim(), top: Math.round(b.top), disabled: el.disabled }; };
          return { bg: rgb(cs.backgroundColor), radius: cs.borderTopLeftRadius, pad: cs.paddingLeft, border: cs.borderTopWidth, shadow: cs.boxShadow, width: box.width, lane: lane.width, right: box.right,
            title: { size: getComputedStyle(title).fontSize, weight: Number(getComputedStyle(title).fontWeight), color: rgb(getComputedStyle(title).color) },
            line: { size: getComputedStyle(line).fontSize, color: rgb(getComputedStyle(line).color), oneLine: line.getBoundingClientRect().height < 30, time: Boolean(card.querySelector("[data-agent-browser-time]")), text: line.textContent || "" },
            thumb: { ratio: Math.round((tb.width / tb.height) * 100) / 100, border: `${ts.borderTopWidth} ${rgb(ts.borderTopColor)}`, radius: ts.borderTopLeftRadius, opacity: ts.opacity, inner: Math.round(box.width - card.clientLeft * 2 /* 가는 테 안쪽 */ - tb.width) },
            open: pill(open), expired: pill(expired), reopen: pill(reopen) };
        };
        return { waiting: one("waiting"), answered: one("answered"), approved: one("approved"), choice: { waiting: choiceOf("waiting"), answered: choiceOf("answered") }, browser: { live: browserOf("live"), expired: browserOf("expired") }, ai: ai ? { size: getComputedStyle(ai).fontSize, color: rgb(getComputedStyle(ai).color) } : null, page: document.body.innerText };
      }).catch(() => null);
      const at = `${width}px · 대화 카드`;
      if (!measured?.waiting || !measured.answered || !measured.approved || !measured.choice.waiting || !measured.choice.answered || !measured.browser.live || !measured.browser.expired) violations.push(`${at} · 검사 못 함: /dev/talk-cards 가 뜨지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        const want = (ok, what) => { if (!ok) violations.push(`${at} · ${what}`); };
        for (const [name, card] of [["답 기다릴 때", measured.waiting], ["답한 뒤(거절)", measured.answered], ["답한 뒤(승인)", measured.approved]]) {
          // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
          want(card.radius === tl("--tl-card-radius"), `${name}: 모서리 ${card.radius} ≠ ${tl("--tl-card-radius")}`);
          want(card.border === "1px", `${name}: 테두리 ${card.border} ≠ 가는 테 1px`);
          want(card.pad === "18px", `${name}: 안쪽 여백 ${card.pad} ≠ 18px`);
          // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
          want(card.shadow === tl("--tl-card-shadow"), `${name}: 그림자 ${card.shadow} ≠ ${tl("--tl-card-shadow")}`);
          // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
          want(Math.abs(card.lane - card.width) <= 1, `${name}: 너비 ${Math.round(card.width)}px ≠ 말풍선 줄 ${Math.round(card.lane)}px(--tl-card-max ${tl("--tl-card-max")})`);
          want(card.right <= width, `${name}: 오른쪽 끝 ${Math.round(card.right)}px 이 화면 밖`);
          want(card.title === "rgb(0,0,0)" && card.titleWeight >= 700, `${name}: 제목 ${card.title} · ${card.titleWeight}`);
          want(card.site === "rgb(127,127,127)" && card.label === "rgb(127,127,127)" && card.value === "rgb(0,0,0)", `${name}: 주소 ${card.site} · 이름 ${card.label} · 값 ${card.value} ≠ #7F7F7F · #7F7F7F · #000`);
          want(card.thumb && Math.round(card.thumb.w) === 94 && Math.round(card.thumb.h) === 94 && card.thumb.border === "0px", `${name}: 썸네일 ${JSON.stringify(card.thumb)} ≠ 94×94 · 테두리 없음`);
          want(card.no.left < card.yes.left, `${name}: [취소]가 왼쪽 · 실행이 오른쪽이 아니에요`);
          want(card.no.height === 44 && card.yes.height === 44 && card.no.touch === "-2px" && card.yes.touch === "-2px", `${name}: 단추 높이 ${card.no.height}/${card.yes.height} ≠ 44(누르는 자리 48)`);
          want(Math.abs(card.yes.left - card.no.right - 8) <= 0.5, `${name}: 단추 사이 ${Math.round((card.yes.left - card.no.right) * 10) / 10}px ≠ 8px`);
          want(`${card.no.radius}px` === R && `${card.yes.radius}px` === R, `${name}: 단추 모서리가 새 모양(${R})이 아니에요( ${card.no.radius}/${card.yes.radius}px)`);
          want(card.no.opacity === "1" && card.yes.opacity === "1", `${name}: 단추가 흐려요(opacity ${card.no.opacity} · ${card.yes.opacity})`);
          want(!/답 기다리는 중|승인 기다리는 중|화면 보기/.test(card.text), `${name}: 상태 알약 · [화면 보기]가 있어요`);
          // 예전 끝 줄 '상태'(실측 '보내기 전 대기 중 (아직 보내지 않았어요)')는 2026-12-11 사장님 결정('상태는 제목 옆 작은 표')으로 제목 옆 표 — 답하기 전 '보내기 전', 답한 뒤 표 없음(단추 ✓)
          want(!card.names.includes("상태") && !/대기 중/.test(card.text), `${name}: '상태' 칸 · 상태 문장이 있어요(상태는 제목 옆 작은 표)`);
          want(card.tag === (name === "답 기다릴 때" ? "보내기 전" : ""), `${name}: 제목 옆 표 '${card.tag}' ≠ '${name === "답 기다릴 때" ? "보내기 전" : "(없음)"}'`);
          want(card.question && measured.ai && card.question.size === measured.ai.size && card.question.color === measured.ai.color, `${name}: 질문이 카드 다음 말풍선(AI 답 모양)이 아니에요 — ${JSON.stringify(card.question)}`);
        }
        const { waiting, answered } = measured;
        want(waiting.bg === tlRgb("--tl-card").replace(/\s+/g, ""), `답 기다릴 때: 카드 바탕 ${waiting.bg} ≠ ${tl("--tl-card")}`);
        want(waiting.no.bg === "rgb(244,244,244)" && waiting.no.color === "rgb(219,26,29)" && waiting.no.weight === 400 && waiting.no.text === "취소", `[취소] ${JSON.stringify(waiting.no)} ≠ #F4F4F4 · #DB1A1D · 보통 굵기`);
        want(waiting.yes.bg === "rgb(0,0,0)" && waiting.yes.color === "rgb(255,255,255)" && waiting.yes.weight >= 700 && /^[가-힣]{2,3}$/.test(waiting.yes.text), `[실행] ${JSON.stringify(waiting.yes)} ≠ #000 · #FFF · 굵게 · 동사 한 단어`);
        want(!waiting.no.disabled && !waiting.yes.disabled, "답 기다릴 때: 단추가 눌려야 해요");
        /* 답한 뒤 — 거절 · 승인 두 카드의 단추 네 칸(역할 × 고름)을 모두 실측 표 값과 견준다(scripts/answered-card-cells.mjs) */
        for (const [name, card, choice] of [["답한 뒤(거절)", answered, "decline"], ["답한 뒤(승인)", measured.approved, "approve"]]) {
          // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
          want(card.bg === tlRgb("--tl-answered").replace(/\s+/g, ""), `${name}: 카드 바탕 ${card.bg} ≠ ${tl("--tl-answered")}`);
          want(card.no.disabled && card.yes.disabled, `${name}: 두 단추 모두 못 눌러야 해요`);
          for (const cell of ANSWERED_CELLS) {
            const button = card[cell.role], chosen = (cell.role === "yes") === (choice === "approve");
            if (cell.chosen !== chosen) continue;
            const look = cellLook(cell);
            want(button.bg === look.bg && button.color === look.color && button.text.startsWith("✓") === cell.chosen, `${name} ${cell.name} ${JSON.stringify({ bg: button.bg, color: button.color, text: button.text })} ≠ 실측 표 ${cell.bgId} ${look.bg} · ${cell.colorId} ${look.color}${cell.chosen ? " · ✓" : " · ✓ 없음"}`);
          }
        }
        want(!/123456|010-0000-0000|4111/.test(measured.page), "민감한 값(인증번호 · 전화 · 카드 모양)이 화면에 보여요");
        /* 선택지 카드 — 명세 10 §4-2 */
        for (const [name, card] of [["선택지 고르기 전", measured.choice.waiting], ["선택지 고른 뒤", measured.choice.answered]]) {
          // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
          want(card.bg === tlRgb("--tl-card").replace(/\s+/g, "") && card.radius === tl("--tl-card-radius") && card.pad === "8px" && card.border === "1px" && card.shadow === "none", `${name}: 묶음 ${card.bg} · r${card.radius} · 안쪽 ${card.pad} · 테두리 ${card.border} · 그림자 ${card.shadow} ≠ ${tl("--tl-card")} · ${tl("--tl-card-radius")} · 8 · 1px · 없음`);
          // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
          want(card.right <= width, `${name}: 너비 ${Math.round(card.width)}px 이 화면 밖(--tl-card-max ${tl("--tl-card-max")})`);
          want(card.question && card.question.size === "16px" && card.question.color === "rgb(0,0,0)" && card.question.inset === 16, `${name}: 질문이 카드 안 16 #000 · 가장자리 16 이 아니에요 — ${JSON.stringify(card.question)}`);
          want(card.rows.length === 3 && card.rows.every((row) => row.height >= 40 && row.radius === R && row.size === "16px" && row.no.w === 24 && row.no.h === 24 && row.no.bg === tlRgb("--tl-card").replace(/\s+/g, "") && row.no.color === tlRgb("--tl-sub").replace(/\s+/g, "") /* 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게 */ && row.no.size === "13px"), `${name}: 줄 · 번호 칸 ${JSON.stringify(card.rows.map((row) => [row.height, row.radius, row.size, row.no]))} ≠ 40 · 14 · 16 · 24 #F2F2F2 13 #A8A8A8`);
          want(card.rows.slice(1).every((row, index) => Math.abs(row.top - card.rows[index].bottom - 4) <= 0.5), `${name}: 줄 사이가 4px 이 아니에요`);
        }
        const chosenRows = measured.choice.answered.rows, openRows = measured.choice.waiting.rows;
        want(openRows.every((row) => row.bg === tlRgb("--tl-inset").replace(/\s+/g, "") /* 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게 */ && row.color === "rgb(0,0,0)" && row.opacity === "1" && !row.disabled && !row.check), `선택지 고르기 전: 흰 줄 · 검정 글 · 눌림 — ${JSON.stringify(openRows.map((row) => [row.bg, row.opacity, row.disabled]))}`);
        want(chosenRows.every((row) => row.disabled) && chosenRows.filter((row) => row.chosen).length === 1, "선택지 고른 뒤: 모든 줄을 못 누르고 고른 줄은 하나");
        want(chosenRows.every((row) => (row.chosen ? row.bg === tlRgb("--tl-inset").replace(/\s+/g, "") /* 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게 */ && row.opacity === "1" && row.check : row.opacity === "0.5" && !row.check)), `선택지 고른 뒤: 고른 줄만 흰 + ✓, 나머지 흐림 — ${JSON.stringify(chosenRows.map((row) => [row.chosen, row.opacity, row.check]))}`);
        /* 서버 브라우저 카드 — 명세 10 §4-3 */
        for (const [name, card] of [["브라우저 카드", measured.browser.live], ["브라우저 카드 만료", measured.browser.expired]]) {
          // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
          want(card.bg === tlRgb("--tl-card").replace(/\s+/g, "") && card.radius === tl("--tl-card-radius") && card.pad === "18px" && card.border === "1px" && card.shadow === "none", `${name}: ${card.bg} · r${card.radius} · 안쪽 ${card.pad} · 테두리 ${card.border} · 그림자 ${card.shadow} ≠ ${tl("--tl-card")} · ${tl("--tl-card-radius")} · 18 · 1px · 없음`);
          // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
          want(Math.abs(card.lane - card.width) <= 1 && card.right <= width, `${name}: 너비 ${Math.round(card.width)}px ≠ 말풍선 줄 ${Math.round(card.lane)}px`);
          want(card.title.size === "16px" && card.title.weight >= 700 && card.title.color === "rgb(0,0,0)", `${name}: 제목 ${JSON.stringify(card.title)} ≠ 16 굵게 #000`);
          want(card.line.size === "16px" && card.line.color === "rgb(154,154,154)" && card.line.oneLine, `${name}: 안내 ${JSON.stringify(card.line)} ≠ 16 #9A9A9A 한 줄`);
          want(Math.abs(card.thumb.ratio - 321 / 158) <= 0.03 && card.thumb.border === "1px rgb(216,216,212)" && card.thumb.radius === "0px" && card.thumb.inner === 36, `${name}: 썸네일 ${JSON.stringify(card.thumb)} ≠ 가로 꽉(안쪽 18×2) · 321:158 · 1px #D8D8D4 · 모서리 없음`);
        }
        const { live, expired } = measured.browser;
        want(live.open && live.open.text === "열기" && live.open.bg === "rgb(0,0,0)" && live.open.color === "rgb(255,255,255)" && live.open.weight >= 700 && live.open.height === 42 && `${live.open.radius}px` === R && live.open.opacity === "1", `브라우저 카드: [열기] ${JSON.stringify(live.open)} ≠ 검정 네모 42 · 흰 굵은 글`);
        want(live.line.time && /[^\s]\u00a0· \d+:\d{2}$/.test(live.line.text) && live.thumb.opacity === "1", `브라우저 카드: 경과 시간 m:ss 가 없거나 썸네일이 흐려요 — ${live.line.text}`);
        want(!expired.open && expired.expired && expired.expired.text === "만료됨 · 다시 열기" && expired.expired.bg === tlRgb("--tl-inset").replace(/\s+/g, "") /* 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게 */ && expired.expired.color === "rgb(122,122,122)" && expired.expired.height === 42 && `${expired.expired.radius}px` === ET["--ui-r-tag"], `브라우저 카드 만료: 흰 알약 '만료됨 · 다시 열기' 42 가 아니에요 — ${JSON.stringify(expired.expired)}`);
        want(expired.reopen && expired.reopen.text === "다시 열기" && expired.reopen.color === "rgb(0,0,0)" && expired.reopen.weight >= 700 && expired.reopen.height === 42 && expired.reopen.top === expired.expired.top && expired.reopen.opacity === "1" && !expired.reopen.disabled, `브라우저 카드 만료: [다시 열기]가 알약 안 한 줄 · 검정 굵게 · 누를 수 있는 42 가 아니에요 — ${JSON.stringify(expired.reopen)}`);
        want(!expired.line.time && expired.thumb.opacity === "0.5", `브라우저 카드 만료: 경과 시간이 남았거나 썸네일이 흐리지 않아요(${expired.thumb.opacity})`);
        await check(page, "대화 카드(승인 · 선택지 · 서버 브라우저)", width);
        /* 만료 카드 [다시 열기] — 누르면 손님 말 하나. 같은 순간 두 번(그려지기 전) · 그린 뒤 한 번 더 눌러도 하나이고, 누른 뒤에는 못 누른다(확인 화면의 손님 말 = 카드가 부른 onReopen 횟수) */
        const pressed = await page.evaluate(async () => {
          const button = document.querySelector("[data-card-fixture=browser-expired] [data-agent-browser-reopen]");
          if (!button) return null;
          const said = () => [...document.querySelectorAll("[data-reopen-said]")].map((el) => (el.textContent || "").trim());
          const before = said().length;
          button.click(); button.click();
          await new Promise((resolve) => setTimeout(resolve, 400));
          button.click();
          await new Promise((resolve) => setTimeout(resolve, 400));
          return { before, after: said(), disabled: button.disabled };
        }).catch(() => null);
        want(pressed && pressed.before === 0 && pressed.after.length === 1 && pressed.after[0] === "브라우저를 다시 열어 줘" && pressed.disabled, `브라우저 카드 만료: [다시 열기]를 세 번 눌러 손님 말이 하나('브라우저를 다시 열어 줘')가 아니거나 누른 뒤에도 눌려요 — ${JSON.stringify(pressed)}`);
      }
      await talkCardParts(page, BASE, width, mobile, violations); // 규칙 ⑰
      await compareCardRule(page, BASE, width, mobile, violations, check); // 규칙 ⑲ 비교 카드(scripts/ui-rules-compare-card.mjs)
    }
    /*
     * ⑯ 결과물(미니앱) — 확인 화면 /dev/artifacts(합성 미리보기 전용 · 값은 lib/artifacts/measured.ts · 소스 쪽은 scripts/artifacts.test.ts):
     *   대화 안 미니앱 카드 = 참고 앱 실측 12-1-f — #F4F4F4 · 높이 56 · 완전 알약 28 · 폭 = 말풍선 최대(줄 − 30) · 앞뒤 말풍선과 2 · 왼 16 → 이모지 24 → 8 → 이름 16 #000 · › #7A7A7A 안쪽 20
     *   미니앱 틀 = 두 겹 sandbox(allow-scripts allow-forms · allow-same-origin 없음 · srcdoc) — '빠져나가 보는' 시험 앱이 쿠키 · 부모 문서 · 맨 위 문서 · indexedDB 에 닿지 못하고,
     *   바깥 요청(fetch · 그림)은 정책에 막히며(네트워크까지 가지 않는다), 바깥 주소로 옮겨 가지 못하고(앱 틀이 about:srcdoc 그대로), 저장 칸 쓰기만 우리 화면에 넘어온다
     */
    if (width < WIDE) {
      // 네트워크까지 간 요청 = 응답이 왔거나, 정책(CSP)이 아닌 까닭으로 실패한 것(.invalid 는 어디에도 닿지 않아 나갔다면 이름 찾기 실패가 곧 온다).
      // 정책에 막힌 그림 요청은 puppeteer 실패 글이 비어 온다 — 크롬 개발자 도구(CDP)의 blockedReason "csp" 로 가린다(미리보기에서 잰 사실)
      const at = `${width}px · 결과물(미니앱)`, sent = [], failed = new Map(), answered = new Set(), byCsp = new Set(), ids = new Map();
      const cdp = await page.createCDPSession().catch(() => null);
      if (cdp) {
        await cdp.send("Network.enable").catch(() => {});
        cdp.on("Network.requestWillBeSent", event => { if (/oneul-miniapp-leak\.invalid/.test(event.request.url)) ids.set(event.requestId, event.request.url); });
        cdp.on("Network.loadingFailed", event => { if (ids.has(event.requestId) && event.blockedReason === "csp") byCsp.add(ids.get(event.requestId)); });
      }
      const onSent = request => { if (/oneul-miniapp-leak\.invalid/.test(request.url())) sent.push(request.url()); };
      const onFailed = request => failed.set(request.url(), request.failure()?.errorText || "");
      const onAnswered = response => answered.add(response.url());
      page.on("request", onSent); page.on("requestfailed", onFailed); page.on("response", onAnswered);
      await page.goto(`${BASE}/dev/artifacts`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-artifact-card]", { timeout: 20000 }).catch(() => {});
      await page.waitForFunction(() => /probe-result/.test(document.querySelector("[data-fixture-state]")?.getAttribute("data-fixture-state") || ""), { timeout: 15000 }).catch(() => {});
      await sleep(1500);
      page.off("request", onSent); page.off("requestfailed", onFailed); page.off("response", onAnswered); await cdp?.detach().catch(() => {});
      const got = await page.evaluate(() => {
        const card = document.querySelector("[data-artifact-card]"), frame = document.querySelector("[data-miniapp-frame]");
        if (!card || !frame) return null;
        const cs = getComputedStyle(card), box = card.getBoundingClientRect(), lane = card.parentElement.getBoundingClientRect();
        const prev = card.previousElementSibling?.getBoundingClientRect(), next = card.nextElementSibling?.getBoundingClientRect();
        const icon = card.querySelector("[data-artifact-card-icon]").getBoundingClientRect(), title = card.querySelector("[data-artifact-card-title]"), tcs = getComputedStyle(title);
        const chev = card.querySelector("[data-artifact-card-chevron]"), cb = chev.getBoundingClientRect();
        let outerDoc = "open"; try { outerDoc = frame.contentDocument === null ? "null" : "open"; } catch { outerDoc = "blocked"; }
        return { bg: cs.backgroundColor, h: box.height, radius: parseFloat(cs.borderTopLeftRadius), w: box.width, lane: lane.width, right: box.right, gapTop: prev ? box.top - prev.bottom : -1, gapBottom: next ? next.top - box.bottom : -1,
          iconLeft: icon.left - box.left, iconW: icon.width, titleSize: tcs.fontSize, titleColor: tcs.color, titleGap: title.getBoundingClientRect().left - icon.right, chevColor: getComputedStyle(chev).stroke, chevRight: box.right - cb.right, chevW: cb.width, chevH: cb.height,
          sandbox: frame.getAttribute("sandbox"), srcdoc: frame.hasAttribute("srcdoc") && !frame.getAttribute("src"), outerDoc, state: JSON.parse(document.querySelector("[data-fixture-state]")?.getAttribute("data-fixture-state") || "{}") };
      }).catch(() => null);
      if (!got) violations.push(`${at} · 검사 못 함: /dev/artifacts 가 뜨지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        const want = (ok, what) => { if (!ok) violations.push(`${at} · ${what}`); };
        const near1 = (a, b, tol = 1) => Math.abs(a - b) <= tol;
        // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
        want(got.bg === tlRgb("--tl-card"), `카드 바탕 ${got.bg} ≠ ${tl("--tl-card")}`);
        want(near1(got.h, 56) && `${got.radius}px` === tl("--tl-card-radius"), `카드 ${Math.round(got.h)} · 모서리 ${got.radius} ≠ 56 · 새 모양 모서리`);
        want(near1(got.w, got.lane - 30) && got.right <= width, `카드 폭 ${Math.round(got.w)} ≠ 말풍선 최대(${Math.round(got.lane)} − 30)`);
        // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
        want(near1(got.gapTop, parseFloat(tl("--tl-bubble-card-gap")), 0.5) && near1(got.gapBottom, parseFloat(tl("--tl-bubble-card-gap")), 0.5), `앞뒤 말풍선과 ${Math.round(got.gapTop * 10) / 10} · ${Math.round(got.gapBottom * 10) / 10} ≠ ${tl("--tl-bubble-card-gap")}`);
        want(near1(got.iconLeft, 16) && near1(got.iconW, 24), `이모지 왼 ${Math.round(got.iconLeft)} · 폭 ${Math.round(got.iconW)} ≠ 16 · 24`);
        want(got.titleSize === "16px" && got.titleColor === "rgb(0, 0, 0)" && near1(got.titleGap, 8), `이름 ${got.titleSize} · ${got.titleColor} · 이모지와 ${Math.round(got.titleGap)} ≠ 16 · 검정 · 8`);
        want(got.chevColor === "rgb(122, 122, 122)" && near1(got.chevRight, 20) && near1(got.chevW, 4) && near1(got.chevH, 6), `› ${got.chevColor} · 안쪽 ${Math.round(got.chevRight)} · ${got.chevW}×${got.chevH} ≠ #7A7A7A · 20 · 4×6`);
        want(got.sandbox === "allow-scripts allow-forms" && got.srcdoc, `틀 sandbox="${got.sandbox}" · srcdoc ${got.srcdoc} ≠ "allow-scripts allow-forms" · srcdoc`);
        want(got.outerDoc !== "open", "우리 화면에서 틀 문서가 열려요(출처가 같아요)");
        let probe = null; try { probe = JSON.parse(got.state["probe-result"] || "null"); } catch { probe = null; }
        if (!probe) violations.push(`${at} · 시험 앱의 저장 칸 쓰기가 넘어오지 않았어요(${Object.keys(got.state).join(", ") || "없음"})`);
        else {
          for (const key of ["cookie", "parent", "top", "storage", "fetch"]) want(probe[key] === "blocked", `시험 앱이 ${key} 에 닿았어요(${String(probe[key]).slice(0, 60)})`);
          want(probe.v.includes("img-src") && probe.v.includes("connect-src"), `바깥 그림 · 요청이 정책에 걸리지 않았어요(${probe.v.join(", ")})`);
          want(got.state.seed === "처음 값" && got.state.probe === "1", "처음 값 · 저장 칸 쓰기가 화면 사본에 없어요");
        }
        const outer = page.frames().find(f => f.parentFrame() === page.mainFrame() && f.url() === "about:srcdoc"), app = outer && page.frames().find(f => f.parentFrame() === outer);
        const inner = outer ? await outer.evaluate(() => document.getElementById("app")?.getAttribute("sandbox")).catch(() => null) : null;
        want(inner === "allow-scripts allow-forms", `앱 틀 sandbox="${inner}" ≠ "allow-scripts allow-forms"`);
        want(app && app.url() === "about:srcdoc", `앱 틀이 바깥 주소로 옮겨 갔어요(${app ? app.url() : "앱 틀 없음"})`);
        const out = sent.filter(url => answered.has(url) || (failed.has(url) && !byCsp.has(url) && !/BLOCKED_BY_CSP|ERR_ABORTED/.test(failed.get(url))));
        want(!out.length, `바깥 요청이 네트워크로 나갔어요(${out.map(url => `${url} — ${answered.has(url) ? "응답 받음" : failed.get(url) || "실패(까닭 없음)"}`).join(", ")})`);
        await check(page, "결과물(미니앱 카드 · 틀)", width);
      }
    }
    /*
     * 둘러보기(/plan/explore) · 내 설정(/plan/my) · 그 하위 화면 — 자율 채팅과 같은 문(운영자 계정 syn-1). 휴대폰은 375 · 412px 둘 다, PC 는 틀 안 430px. 넘침에 더해:
     *   실측 치수 — 참고 앱 실측(저장소 밖 명세 10 의 2-4 · 2-7 · 9장)의 줄 높이 · 글자 크기 · 모서리 · 색 · 간격을 getComputedStyle 로 견준다(MEASURED_* · GAPS_* 표)
     *   찾아보기  줄마다 상세 시트 단추 하나(우리 모양 — 줄 끝 [시작] 링크 없음) · 지금 되는 일은 시트의 [이 일 맡기기]가 채팅 주소(일감 번호만) 하나 · 준비 중인 일에는 누를 것이 없다 · 바깥 · Esc 로 닫힘
     *   내 설정   순서(우리 모양 표 my.layout — 계정 → 사용량 → 연결 → 묶음) · 줄마다 열어 보기 · 준비 중 줄 · 알림 스위치 저장 · 3칸 슬라이더 왕복(칸 = 저장 값, 새로 열어도 남는다)
     */
    for (const at of mobile ? [375, 412] : [width]) {
      if (mobile) await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/explore")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-explore-task]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-explore-task]"))) violations.push(`${at}px · 둘러보기 · 검사 못 함: 일감 목록이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        await check(page, "둘러보기(추천)", at);
        await measured(page, at, "둘러보기", "side", "/plan/explore");
        await measure(page, at, "둘러보기", MEASURED_EXPLORE, GAPS_EXPLORE);
        if (!(await pickPart(page, "[data-explore-chip=all]"))) violations.push(`${at}px · 둘러보기 · 창에서 '전체'를 못 골랐어요`);
        await measure(page, at, "둘러보기(전체)", [["묶음 라벨", "[data-explore-group]", { fontSize: NE.group, fontWeight: "700", color: C.ink }]], []);
        const cards = await page.evaluate(`[...document.querySelectorAll("[data-explore-task]")].map(card => ({ id: card.getAttribute("data-explore-task"), state: card.getAttribute("data-state"), links: [...card.querySelectorAll("a")].map(a => a.getAttribute("href")), buttons: card.querySelectorAll("button").length, text: card.innerText }))`);
        if (cards.length < 24) violations.push(`${at}px · 둘러보기(전체) · 일감이 ${cards.length}개뿐이에요(24개 이상이어야 해요)`);
        for (const card of cards) {
          // 줄마다 단추 하나(줄 → 상세 시트) · 줄에는 링크가 없다(우리 모양 own-look explore.rowEnd — 맡기기는 시트에서)
          if (card.state === "ready" && !(card.links.length === 0 && card.buttons === 1)) violations.push(`${at}px · 찾아보기(전체) · ${card.id}: 줄이 상세 시트 단추 하나가 아니에요(링크 ${card.links.join(", ") || "없음"} · 단추 ${card.buttons})`);
          if (card.state !== "ready" && (card.links.length || card.buttons !== 1 || !/준비 중/.test(card.text))) violations.push(`${at}px · 둘러보기(전체) · ${card.id}: 준비 중인 일에 시작할 것이 있거나 '준비 중' 표시가 없어요`);
          if (/\d[\d,]*\s*명|요청했|맡겼어요|후기|별점/.test(card.text)) violations.push(`${at}px · 둘러보기(전체) · ${card.id}: 집계 숫자 · 후기 글이 보여요`);
        }
        if (!cards.some(card => card.state === "ready") || !cards.some(card => card.state === "soon")) violations.push(`${at}px · 둘러보기(전체) · 지금 되는 일과 준비 중인 일이 둘 다 보여야 해요`);
        await check(page, "둘러보기(전체)", at);
        // 상세 시트 — 지금 되는 일: [이 일 맡기기] 하나 · 준비 중인 일: 누를 것 없음. 바깥(막)을 누르거나 Esc 로 닫힌다
        for (const card of [cards.find(item => item.state === "ready"), cards.find(item => item.state === "soon")].filter(Boolean)) {
          await page.evaluate(`document.querySelector("[data-explore-open=${card.id}]")?.click()`); await sleep(400);
          const sheet = await page.evaluate(`(() => { const d = document.querySelector("dialog[data-explore-sheet]"); return d ? { open: d.open, id: d.getAttribute("data-explore-sheet"), links: [...d.querySelectorAll("a")].map(a => a.getAttribute("href")), soon: !!d.querySelector("[data-explore-sheet-soon]"), backdrop: getComputedStyle(d, "::backdrop").backgroundColor } : null; })()`);
          if (!sheet?.open || sheet.id !== card.id) { violations.push(`${at}px · 둘러보기(상세 시트) · ${card.id}: 줄을 눌러도 시트가 열리지 않았어요`); continue; }
          if (card.state === "ready" && !(sheet.links.length === 1 && sheet.links[0] === "/plan/talk?task=" + card.id)) violations.push(`${at}px · 찾아보기(상세 시트) · ${card.id}: [이 일 맡기기]가 채팅 주소(일감 번호만) 하나가 아니에요(${sheet.links.join(", ")})`);
          if (card.state !== "ready" && (sheet.links.length || !sheet.soon)) violations.push(`${at}px · 둘러보기(상세 시트) · ${card.id}: 준비 중인 일인데 시작할 것이 있어요`);
          if (sheet.backdrop !== "rgba(0, 0, 0, 0.3)") violations.push(`${at}px · 둘러보기(상세 시트) · 실측: 막 ${sheet.backdrop} ≠ rgba(0, 0, 0, 0.3)`);
          if (card.state === "ready") await measure(page, at, "둘러보기(상세 시트)", MEASURED_SHEET, GAPS_SHEET);
          await check(page, `둘러보기(상세 시트 · ${card.state})`, at);
          // 바깥을 누르면 닫힌다 — 휴대폰은 진짜 손가락 자리(화면 맨 위 = 막), 틀 안(PC)은 막 자리의 클릭
          if (mobile) await page.mouse.click(Math.round(at / 2), 6);
          else await page.evaluate(`document.querySelector("dialog[data-explore-sheet]")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
          await sleep(300);
          if (await page.evaluate(`!!document.querySelector("dialog[data-explore-sheet]")?.open`)) violations.push(`${at}px · 둘러보기(상세 시트) · 바깥을 눌러도 닫히지 않았어요`);
        }
        if (mobile) {
          await page.evaluate(`document.querySelector("[data-explore-open]")?.click()`); await sleep(300);
          await page.keyboard.press("Escape"); await sleep(300);
          if (await page.evaluate(`!!document.querySelector("dialog[data-explore-sheet]")?.open`)) violations.push(`${at}px · 둘러보기(상세 시트) · Esc 로 닫히지 않았어요`);
        }
      }
      /*
       * 사업 구경(둘러보기 아래 '이런 사업은 어때요' · 목업) — scripts/explore-showcase.test.ts 의 화면 쪽.
       *   모든 카드에 '예시' · 걸러 보기가 실제로 걸러진다 · 상세 맨 위 '예시로 만든 사업이에요'
       *   죽은 단추 없음: 상세의 모든 단추를 하나씩 눌러 화면(글 · aria-pressed · aria-expanded)이 바뀌는지 본다(이미 고른 보기 칩은 빼고)
       *   예시 모집(보상형 하나 — 2026-12-09): 안내 줄 '예시 모집이에요 · 실제 결제는 되지 않아요' · 입력칸 없음 · 보상을 고르면 아래 단추 금액이 바뀐다 · 확인 시트를 거쳐 예시 참여가 남는다
       */
      // 한 폭에서 한 번(휴대폰은 375 — 넘침 기준 폭이 그 폭이다)
      if (at === width) {
        // 사업 구경은 맨 위 보기 전환의 둘째 칸(우리 모양 explore.viewSwitch) — 눌러서 들어가고, 주소 #showcase 로도 바로 열린다(상세의 ← 가 이 주소)
        await page.goto(`${BASE}/plan/explore`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.waitForSelector("[data-explore-view-tab=showcase]", { timeout: 20000 }).catch(() => {});
        await page.evaluate(() => document.querySelector("[data-explore-view-tab=showcase]")?.click()); await sleep(300);
        if (!(await page.evaluate(() => location.hash === "#showcase" && !!document.querySelector("[data-showcase-section]") && !document.querySelector("[data-explore-task]")))) violations.push(`${width}px · 찾아보기 · [사업 구경]을 눌러도 사업 구경 보기(#showcase)로 바뀌지 않았어요`);
        await page.evaluate(() => document.querySelector("[data-explore-view-tab=tasks]")?.click()); await sleep(300);
        if (!(await page.evaluate(() => location.hash === "" && !!document.querySelector("[data-explore-task]") && !document.querySelector("[data-showcase-section]")))) violations.push(`${width}px · 찾아보기 · [맡길 일]을 눌러도 일감 목록으로 돌아오지 않았어요`);
        await page.goto(`${BASE}/plan/explore#showcase`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.waitForSelector("[data-showcase-card]", { timeout: 20000 }).catch(() => {});
        if (!(await page.$("[data-showcase-card]"))) violations.push(`${width}px · 사업 구경 · 검사 못 함: 주소 #showcase 로 들어와도 카드가 뜨지 않았어요`);
        else {
          // 고르기 상자(select) — 1440px 는 틀 안 화면이라 화면 안에서 고른다(React 가 알아채게 값을 넣고 change 를 보낸다)
          const pickShowcase = async (id, value) => { if (!(await tune(page, `[data-showcase-filter=${id}]`, value))) violations.push(`${width}px · 사업 구경 · [필터]에서 ${id} 를 못 골랐어요`); };
          const cardInfo = () => page.evaluate(() => [...document.querySelectorAll("[data-showcase-card]")].map(card => ({ id: card.getAttribute("data-showcase-card"), href: card.getAttribute("href"), stage: card.getAttribute("data-stage"), text: card.innerText })));
          if (!(await page.evaluate(() => /예시로 만든 사업이에요/.test(document.querySelector("[data-showcase-section]")?.innerText ?? "")))) violations.push(`${width}px · 사업 구경 · 목록에 '예시로 만든 사업이에요'가 없어요`);
          for (const card of await cardInfo()) {
            if (!/예시/.test(card.text)) violations.push(`${width}px · 사업 구경 · ${card.id}: 카드에 '예시' 표시가 없어요`);
            if (card.href !== `/plan/explore/showcase/${card.id}`) violations.push(`${width}px · 사업 구경 · ${card.id}: 카드가 상세로 가지 않아요(${card.href})`);
          }
          await page.evaluate(() => document.querySelector("[data-showcase-section]")?.scrollIntoView());
          await check(page, "사업 구경(목록)", width);
          const before = (await cardInfo()).length;
          await page.evaluate(() => document.querySelector("[data-showcase-more]")?.click()); await sleep(300);
          if ((await cardInfo()).length <= before) violations.push(`${width}px · 사업 구경 · [더 보기]를 눌러도 카드가 늘지 않았어요`);
          await pickShowcase("category", "pet");
          const pets = await cardInfo();
          if (!pets.length || pets.some(card => !/반려동물/.test(card.text))) violations.push(`${width}px · 사업 구경 · '반려동물'을 골라도 다른 업종이 보여요`);
          await pickShowcase("stage", "open");
          const open = await cardInfo();
          if (!open.length || open.some(card => card.stage !== "open")) violations.push(`${width}px · 사업 구경 · '영업 중'을 골라도 다른 단계가 보여요`);
          await check(page, "사업 구경(걸러 보기)", width);
          // 펀딩 — 모집 중인 사업만, 카드마다 막대 · % · 남은 날. 마감 임박순(남은 날이 줄지 않는다)
          if (!(await pickPart(page, "[data-showcase-purpose=fund]"))) violations.push(`${width}px · 사업 구경 · 펀딩을 못 골랐어요`);
          const funds = await page.evaluate(() => [...document.querySelectorAll("[data-showcase-card]")].map(card => ({ id: card.getAttribute("data-showcase-card"), bar: !!card.querySelector("[data-showcase-bar]"), text: card.innerText, left: Number(card.getAttribute("data-days-left")) })));
          if (!funds.length) violations.push(`${width}px · 사업 구경(펀딩) · 카드가 없어요`);
          for (const card of funds) if (!card.bar || !/\d+%/.test(card.text) || !/(\d+일 남음|오늘 마감|목표를 다 모았어요)/.test(card.text) || !/예시/.test(card.text)) violations.push(`${width}px · 사업 구경(펀딩) · ${card.id}: 막대 · % · 남은 날 · '예시' 중 빠진 것이 있어요`);
          for (const card of funds) if (/투자|수익배분형|지분형|배당/.test(card.text)) violations.push(`${width}px · 사업 구경(펀딩) · ${card.id}: 투자 낱말이 보여요(보상형 하나)`);
          if (funds.some((card, i) => i && card.left < funds[i - 1].left)) violations.push(`${width}px · 사업 구경(펀딩) · 마감 임박순이 아니에요`);
          await check(page, "사업 구경(펀딩)", width);
          if (!(await pickPart(page, "[data-showcase-purpose=idea]"))) violations.push(`${width}px · 사업 구경 · 예시 사업으로 못 돌아와요`);
          if (!(await openTune(page)) || !(await page.$("[data-showcase-filter=category] select"))) violations.push(`${width}px · 사업 구경 · 예시 사업으로 돌아와도 [필터]에 업종 고르기가 없어요`);
          await page.evaluate(() => document.querySelector("[data-explore-tune-done]")?.click()); await sleep(300);
        }
        // 상세 — 죽은 단추 없음
        const shot = () => page.evaluate(() => { const root = document.querySelector("[data-showcase-screen]"); return root ? root.innerText + "|" + [...root.querySelectorAll("[aria-pressed],[aria-expanded]")].map(el => `${el.getAttribute("aria-pressed")}${el.getAttribute("aria-expanded")}`).join("") : ""; });
        const liveButtons = "[data-showcase-screen] button:not([disabled])"; // 상세는 하위 화면 틀(실측 값 5) — 판 = [data-showcase-screen]
        for (const id of ["sodam-banchan", "turns-on-again", "wheel-bunsik"]) {
          await page.goto(`${BASE}/plan/explore/showcase/${id}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
          await page.waitForSelector(`[data-showcase-detail="${id}"]`, { timeout: 20000 }).catch(() => {});
          if (!(await page.$(`[data-showcase-detail="${id}"]`))) { violations.push(`${width}px · 사업 구경 상세 · ${id}: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`); continue; }
          if (!(await page.evaluate(() => /예시로 만든 사업이에요/.test(document.querySelector("[data-showcase-example]")?.innerText ?? "")))) violations.push(`${width}px · 사업 구경 상세 · ${id}: 맨 위에 '예시로 만든 사업이에요'가 없어요`);
          for (const href of await page.evaluate(() => [...document.querySelectorAll("[data-showcase-screen] a, [data-my-back]")].map(a => a.getAttribute("href") || ""))) if (!href || href === "#" || /^javascript:/i.test(href)) violations.push(`${width}px · 사업 구경 상세 · ${id}: 갈 곳 없는 링크(${href})`);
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
        // 예시 모집(보상형) — 옛 지분형이던 사업(turns-on-again)에서: 고른 보상이 확인 시트로 이어지고, 거쳐야 남는다
        await page.goto(`${BASE}/plan/explore/showcase/turns-on-again`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.waitForSelector("[data-showcase-panel=reward]", { timeout: 20000 }).catch(() => {});
        if (await page.$("[data-showcase-action=pledge-cancel]")) { await page.evaluate(() => document.querySelector("[data-showcase-action=pledge-cancel]")?.click()); await sleep(300); }
        const panel = await page.evaluate(() => { const p = document.querySelector("[data-showcase-panel=reward]"); return p ? { text: p.innerText, fields: p.querySelectorAll("input, select, textarea, [contenteditable]").length, amounts: [...p.querySelectorAll("[data-showcase-amount]")].map((b) => b.getAttribute("data-showcase-amount")) } : null; });
        if (!panel) violations.push(`${width}px · 예시 모집 · 보상 층이 없어요`);
        else {
          if (!/예시 모집이에요 · 실제 결제는 되지 않아요/.test(panel.text)) violations.push(`${width}px · 예시 모집 · '예시 모집이에요 · 실제 결제는 되지 않아요' 줄이 없어요`);
          if (panel.fields) violations.push(`${width}px · 예시 모집 · 입력칸이 ${panel.fields}개 있어요(보상은 단추로만 · 결제 · 계좌 칸 금지)`);
          if (/계좌|카드 ?번호|송금하|본인 ?확인|연락처|투자|수익|배당|지분|원금/.test(panel.text)) violations.push(`${width}px · 예시 모집 · 결제 · 계좌 · 투자 말이 보여요`);
          const pick = panel.amounts.at(-1);
          await page.evaluate((amount) => document.querySelector(`[data-showcase-amount='${amount}']`)?.click(), pick); await sleep(250);
          if (!(await page.evaluate((amount) => document.querySelector(`[data-showcase-amount='${amount}']`)?.getAttribute("aria-pressed") === "true", pick))) violations.push(`${width}px · 예시 모집 · 보상을 눌러도 고른 표시가 없어요`);
          await check(page, "사업 구경(예시 모집)", width);
          await page.evaluate(() => document.querySelector("[data-showcase-action=pledge]")?.click()); await sleep(400);
          if (!(await page.evaluate((amount) => (document.querySelector("[data-showcase-confirm-amount]")?.innerText ?? "").includes(Number(amount).toLocaleString("ko-KR")), pick))) violations.push(`${width}px · 예시 모집 · 확인 시트에 고른 금액이 보이지 않아요`);
          await page.evaluate(() => document.querySelector("[data-showcase-confirm=ok]")?.click()); await sleep(400);
          if (!(await page.$("[data-showcase-confirm-sheet=done]"))) violations.push(`${width}px · 예시 모집 · 확인 뒤 결과(바뀐 것 · 어디서 다시 보는지)가 보이지 않아요`);
          await page.evaluate(() => document.querySelector("[data-showcase-confirm-close]")?.click()); await sleep(300);
          if (!(await page.$("[data-showcase-pledge]"))) violations.push(`${width}px · 예시 모집 · 참여해도 남지 않았어요`);
          await page.evaluate(() => document.querySelector("[data-showcase-action=pledge-cancel]")?.click()); await sleep(300);
        }
      }

      await page.goto(`${BASE}/plan/my`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-my-screen]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-my-screen]"))) violations.push(`${at}px · 내 설정 · 검사 못 함: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        await check(page, "내 설정", at);
        await measured(page, at, "내 설정", "side", "/plan/my");
        await measure(page, at, "내 설정", MEASURED_MY, GAPS_MY);
        const sections = await page.evaluate(`[...document.querySelectorAll("[data-my-section]")].map(el => el.getAttribute("data-my-section"))`);
        // 순서 — 우리 모양 표(own-look my.layout: 계정 카드 맨 위), 나머지는 실측. 화면의 연결 카드 표시는 'links'
        const wantSections = own("my.layout").map((id) => (id === "connections" ? "links" : id)).join(",");
        if (sections.join(",") !== wantSections) violations.push(`${at}px · 내 설정 · 순서가 ${wantSections} 와 달라요(${sections.join(" → ")})`);
        // 준비 중인 설정은 되게 될 때까지 그리지 않는다(2026-12-29 화면 점검) — 눌러도 할 수 있는 것이 없는 줄이 메뉴에 없다
        if (await page.evaluate(`!!document.querySelector("[data-my-soon]") || /준비 중/.test(document.querySelector("[data-my-screen]").innerText)`)) violations.push(`${at}px · 내 설정 · 준비 중 줄이 보여요(되게 될 때까지 그리지 않아요)`);
        /* 죽은 줄 없음(scripts/settings-menu.test.ts 의 화면 쪽) — 주소 줄 · 안내 카드 · 계정 카드는 열어 보면 화면이 뜬다 */
        const rowLinks = await page.evaluate(`[...new Set([...document.querySelectorAll("[data-my-screen] a[href]")].map(a => a.getAttribute("href")))]`);
        if (!(await page.waitForFunction(`!!document.querySelector("[data-my-section=privacy] a[data-my-control=ai-consent][href='/plan/my/ai-consent']")`, { timeout: 10000 }).then(() => true).catch(() => false))) violations.push(`${at}px · 내 설정 · 개인정보 · 보안에 AI 동의 줄(→ 하위 화면 스위치)이 없어요`);
        if (rowLinks.length < 8) violations.push(`${at}px · 내 설정 · 누르는 줄이 ${rowLinks.length}개뿐이에요(8개 이상이어야 해요)`);
        for (const href of rowLinks) {
          const status = await page.evaluate(`fetch(${JSON.stringify(href)}, { credentials: "include", redirect: "follow" }).then(res => res.status).catch(() => 0)`);
          if (!(status >= 200 && status < 400)) violations.push(`${at}px · 내 설정 · '${href}' 줄을 열면 화면이 뜨지 않아요(${status})`);
        }
        if (await page.evaluate(`document.querySelector("[data-my-connections]")?.getAttribute("href") ?? ""`) !== "/plan/my/apps") violations.push(`${at}px · 내 설정 · 연결 카드가 '앱 · 서비스 연결' 화면으로 가지 않아요`);
        for (const [row, sub] of [["autonomy", "/plan/my/autonomy"], ["alerts", "/plan/my/alerts"]]) if (await page.evaluate(`document.querySelector("[data-my-row=${row}]")?.getAttribute("href")`) !== sub) violations.push(`${at}px · 내 설정 · '${row}' 줄이 하위 화면(${sub})으로 가지 않아요`);
      }

      /* 하위 화면 — 알림(작업 알림 스위치: 누르면 저장되고 새로 열어도 남는다 · scripts/settings-store.test.ts 의 화면 쪽) */
      await page.goto(`${BASE}/plan/my/alerts`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-my-switch]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-my-switch]"))) violations.push(`${at}px · 내 설정 › 알림 · 검사 못 함: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        await check(page, "내 설정 › 알림", at);
        // 첫 카드는 알림 종류 다섯 줄의 '알림 받기'(app/plan/my/AlertKinds.tsx — 알림 화면 맨 위 묶음)
        await measure(page, at, "내 설정 › 알림", [...MEASURED_SUB, ...MEASURED_ALERTS], [...GAPS_SUB("[data-my-alert-kind=allow]"), ...GAPS_ALERTS]);
        // 줄은 이름만 — 이름을 되풀이하는 설명 줄이 다시 붙지 않는다(2026-12-29 화면 점검)
        const wordy = await page.evaluate(`[...document.querySelectorAll("[data-my-alert-kind], [data-my-switch], [data-my-alert-link]")].filter((row) => [...row.querySelectorAll("span")].filter((span) => !span.children.length && span.textContent.trim()).length !== 1).map((row) => row.textContent.trim())`).catch(() => ["읽지 못함"]);
        if (wordy.length) violations.push(`${at}px · 내 설정 › 알림 · 이름 말고 다른 글이 붙은 줄이 있어요(${wordy.join(" / ")})`);
        const switchOn = () => page.evaluate(`document.querySelector("[data-my-switch=hidden] input")?.checked`);
        const settled = () => page.waitForFunction(`!document.querySelector("[data-my-work-alerts]")?.hasAttribute("aria-busy") && document.querySelector("[data-my-work-alerts] [role=status]")?.textContent`, { timeout: 10000 }).catch(() => {});
        // 작업 알림 스위치 셋(lib/prefs/settings-menu.ts WORK_ALERT_SWITCHES 차례) + 예약 작업이 열린 계정이면 '예약한 일 알림' 하나(app/plan/my/ScheduleAlertSwitch.tsx) — 그 밖의 스위치는 없다
        const switches = await page.evaluate(`[...document.querySelectorAll("[data-my-switch]")].filter(el => el.querySelector("input[role=switch]")).map(el => el.getAttribute("data-my-switch"))`).catch(() => []);
        const WORK_SWITCHES = ["enabled", "progress", "hidden"], extra = switches.filter((id) => !WORK_SWITCHES.includes(id));
        if (switches.filter((id) => WORK_SWITCHES.includes(id)).join(",") !== WORK_SWITCHES.join(",") || extra.some((id) => id !== "system_owned_actions") || extra.length > 1) violations.push(`${at}px · 내 설정 › 알림 · 작업 알림 스위치가 세 개(+ 예약 업무 하나)가 아니에요(${switches.join(" · ")})`);
        else {
          const before = await switchOn();
          await page.evaluate(`document.querySelector("[data-my-switch=hidden] input")?.click()`); await settled();
          if (await switchOn() === before) violations.push(`${at}px · 내 설정 › 알림 · '알림에서 내용 가리기'를 눌러도 바뀌지 않았어요`);
          await page.reload({ waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
          await page.waitForSelector("[data-my-switch=hidden] input", { timeout: 20000 }).catch(() => {});
          if (await switchOn() === before) violations.push(`${at}px · 내 설정 › 알림 · 바꾼 알림 설정이 새로 연 뒤에 남지 않았어요`);
          await check(page, "내 설정 › 알림(스위치 바꾼 뒤)", at);
          await page.evaluate(`document.querySelector("[data-my-switch=hidden] input")?.click()`); await settled();
        }
      }

      /* 하위 화면 — 어디까지 알아서 할까요(3칸 슬라이더 왕복: 칸 → 저장 값(account_prefs 의 세 값) → 새로 열어도 같은 칸 · 손잡이가 그 칸에) */
      await page.goto(`${BASE}/plan/my/autonomy`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-my-autonomy-range]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-my-autonomy-range]"))) violations.push(`${at}px · 내 설정 › 단계 · 검사 못 함: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
      else {
        await check(page, "내 설정 › 단계", at);
        await measure(page, at, "내 설정 › 단계", [...MEASURED_SUB, ...MEASURED_AUTONOMY], [...GAPS_SUB("[data-my-autonomy-card]"), ...GAPS_AUTONOMY]);
        const LEVELS = ["ask_all", "ask_irreversible", "max_auto"];
        const level = () => page.evaluate(`document.querySelector("[data-my-autonomy]")?.getAttribute("data-my-autonomy")`);
        const settled = () => page.waitForFunction(`!document.querySelector("[data-my-autonomy]")?.hasAttribute("aria-busy") && document.querySelector("[data-my-autonomy] [role=status]")?.textContent`, { timeout: 10000 }).catch(() => {});
        const slide = async id => { await page.evaluate(`(() => { const input = document.querySelector("[data-my-autonomy-range]"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "${LEVELS.indexOf(id)}"); input.dispatchEvent(new Event("input", { bubbles: true })); })()`); await settled(); };
        // 손잡이 가운데 = 그 칸(칸 끝에서 27.5 안쪽부터 같은 간격) · 고른 칸 이름만 굵게 검정 · 요약 카드가 그 단계
        // 손잡이는 미끄러져 가는 움직임(left .32s · 살짝 지나쳤다 돌아옴 — #752)이 있어, 움직임이 끝난 뒤 멈춘 자리를 잰다(움직이는 중에 재면 -2px 쯤 지나친 자리가 잡혔다)
        const thumbAt = () => page.evaluate(`(async () => { await Promise.all(document.querySelector("[data-my-autonomy-thumb]").getAnimations().map(a => a.finished.catch(() => {}))); const t = document.querySelector("[data-my-autonomy-track]").getBoundingClientRect(), h = document.querySelector("[data-my-autonomy-thumb]").getBoundingClientRect(), i = Number(document.querySelector("[data-my-autonomy-range]").value); const want = t.left + 27.5 + i * (t.width - 55) / 2; return { off: Math.round(((h.left + h.right) / 2 - want) * 10) / 10, on: document.querySelector("[data-autonomy-option][data-on]")?.getAttribute("data-autonomy-option"), summary: document.querySelector("[data-my-autonomy-summary] b")?.textContent }; })()`);
        for (const id of ["max_auto", "ask_all", "ask_irreversible"]) {
          await slide(id);
          if (await level() !== id) violations.push(`${at}px · 내 설정 › 단계 · '${id}' 칸으로 옮겨도 바뀌지 않았어요(${await level()})`);
          const thumb = await thumbAt();
          if (Math.abs(thumb.off) > 1 || thumb.on !== id) violations.push(`${at}px · 내 설정 › 단계 · '${id}' 칸: 손잡이가 칸에서 ${thumb.off}px 벗어났거나 굵은 칸 이름이 ${thumb.on} 이에요`);
          const saved = await page.evaluate(`fetch("/api/prefs/autonomy", { credentials: "include" }).then(r => r.json()).then(b => b.level).catch(() => null)`);
          if (saved !== id) violations.push(`${at}px · 내 설정 › 단계 · 칸(${id})과 저장 값(${saved})이 달라요`);
        }
        // 진짜 손가락 — 오른쪽 끝 칸을 누르면 '최대한 알아서'(휴대폰만: PC 는 틀 안 좌표라 위의 값 넣기로 본다)
        if (mobile) {
          const point = await page.evaluate(`(() => { const t = document.querySelector("[data-my-autonomy-track]"); t.scrollIntoView({ block: "center" }); const r = t.getBoundingClientRect(); return { x: r.right - 27.5, y: r.top + r.height / 2 }; })()`);
          await page.mouse.click(point.x, point.y); await settled();
          if (await level() !== "max_auto") violations.push(`${at}px · 내 설정 › 단계 · 오른쪽 끝 칸을 눌러도 '자동 처리'가 되지 않았어요(${await level()})`);
          await page.keyboard.press("ArrowLeft"); await settled();
          if (await level() !== "ask_irreversible") violations.push(`${at}px · 내 설정 › 단계 · 왼쪽 화살표로 한 칸 내려가지 않았어요(${await level()})`);
        }
        await slide("max_auto");
        await check(page, "내 설정 › 단계(바꾼 뒤)", at);
        await page.reload({ waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        await page.waitForSelector("[data-my-autonomy-range]", { timeout: 20000 }).catch(() => {});
        if (await level() !== "max_auto" || (await page.evaluate(`document.querySelector("[data-my-autonomy-range]")?.value`)) !== "2") violations.push(`${at}px · 내 설정 › 단계 · 고른 칸이 새로 연 뒤에 남지 않았어요(${await level()})`);
        await slide("ask_irreversible");
      }

      /* 하위 화면 — 개인정보 보호 안내 */
      await page.goto(`${BASE}/plan/my/privacy`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-my-privacy]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-my-privacy]"))) violations.push(`${at}px · 내 설정 › 개인정보 안내 · 검사 못 함: 화면이 뜨지 않았어요`);
      else { await check(page, "내 설정 › 개인정보 안내", at); await measure(page, at, "내 설정 › 개인정보 안내", MEASURED_SUB, GAPS_SUB("[data-my-privacy]")); }
      // ← 는 내 설정으로 돌아간다
      if (await page.evaluate(`document.querySelector("[data-my-back]")?.getAttribute("href")`) !== "/plan/my") violations.push(`${at}px · 내 설정 › 하위 화면 · ← 가 내 설정으로 가지 않아요`);
    }
    if (mobile) await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
    await (await import("./ui-rules-measured-values-2.mjs")).measuredValues2(page, BASE, width, mobile, violations); // 내 설정 · AI 동의 실측 값(14 X-09 · X-17 · Y-42)
    // 규칙 ⑬ — 375(또는 틀 안 430) 화면으로 돌린 뒤 한 번. 412 는 함수 안에서 따로 잰다(위 375 · 412 반복 안에 두면 412 화면을 375 로 잰다)
    await peopleAndFiles(page, width, mobile);
    // 규칙 ⑮ — 기억(대화 → 프로필 → 상세 → 잊어). 412 는 함수 안에서 따로 잰다
    await talkMemory(page, width, mobile);
    // 규칙 ㉑ — 기기 안 브라우저 화면(휴대폰 폭에서만, 375 · 412 를 함수 안에서)
    await deviceScreen(page, width, mobile);
    await measuredValues(page, BASE, width, mobile, violations); // 실측 값 맞추기(14 X- · Y-) — scripts/ui-rules-measured-values.mjs
    await context.close();
  }

  // 폴더 규칙 — scripts/ui-rules.d/*.mjs 를 이름 순으로 모두(폭마다 새 창). 새 규칙은 번호 없이 '이름.mjs' 한 파일로 그 폴더에 넣고 이 파일은 고치지 않는다(scripts/ui-rules-folder.mjs)
  await (await import("./ui-rules-folder.mjs")).runFolderRules({ browser, BASE, check, violations, sleep, inPhoneFrame });
} finally { await browser.close(); }

console.log(`본 화면: ${seenScreens.join(", ")}`);
if (violations.length) { console.error(`화면 규칙 위반 ${violations.length}개:\n  ${violations.join("\n  ")}`); process.exit(1); }
console.log("ui rules: 대비 · 휴대폰 폭 넘침(375 · 412) · 자율 채팅 실측 · 휴대폰 틀 · 둘러보기 · 내 설정 · 기억 실측 치수 · 기기 안 브라우저 위반 없음");
