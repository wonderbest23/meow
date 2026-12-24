/*
 * 화면 규칙 ⑰ — 대화 카드 안 단추는 참고 앱에서 잰 부품만(2026-12-04 사장님: "스스로 추측하거나 임의로 하지 말고 그대로 학습해").
 * 확인 화면 /dev/talk-cards(합성 미리보기 전용)의 모든 카드 · 칩 단추를 getComputedStyle 로 재서, 아래 잰 모양 중 하나와 같아야 한다.
 *   승인 카드 단추(명세 09 §5-1)   44 알약 — 실행 #000/#FFF 굵게 · 거절 #F4F4F4/#DB1A1D 보통 · 답한 뒤는 (역할 × 고름) 네 칸 — 실측 표에서 읽는다(scripts/answered-card-cells.mjs)
 *   서버 브라우저 카드 [열기](§4-3) 42 알약 · #000/#FFF 굵게 · 16
 *   선택지 줄(§4-2)                흰 줄 40 이상 · r14 · 16
 *   둘러보기 칩(§2-4)              32 알약 · #F4F4F4/#000 · 15 · 500(앱 코드 typeCapsuleLabel)
 *   곁 단추(단추 부품 TalkPill tone=soft 에만) 부품의 두 크기(승인 카드 단추 44 · 17 / [열기] 42 · 16) · 거절 단추 바탕 #F4F4F4 보통 굵기(§5-1) · 되돌리기 창 [취소] 검정 글(§3-8) — 값은 실측 표에서
 *   만료 알약 안 [다시 열기](#588)  흰 '만료됨' 알약(§4-3) 안의 글 단추 — 바탕 없음 · #000 굵게 16
 *   승인 카드 원본 링크 줄(2026-12-06 상황 2-나 screens 762)  [data-agent-approval-link] 안에서만 — 바탕 없음 · 검정(새 모양) 보통 16 · 밑줄
 *   금고형 로그인 카드(명세 10 §12-10 · §12-1, [data-vault-login-card] 안에서만) — 접기 48 · 눈 44 #929292 · '기억나지 않나요?' 14 #4C4C4C ·
 *     [로그인] 44 알약(#000 / 칸 빔 #C0C0C0) · 보호 안내 줄 흰 r12 13 #999 · 접힌 알약 흰 52
 * 그리고: 단추에 그라데이션 바탕이 없다 · '사업계획서 만들기' 카드는 승인 카드 모양(흰 r28 · [취소] 왼쪽 · 제목 옆 상태 표 '만들기 전'(2026-12-11 사장님 결정 — 예전 끝 줄 '상태') · 질문은 다음 말풍선) · 칩 사이 8 · 375 · 412px 가로 넘침 없음.
 * 소스 쪽 규칙은 scripts/talk-card-parts.test.ts. scripts/ui-rules.mjs 가 휴대폰 폭에서 부른다.
 */
import { CORNER_PX, EDITORIAL } from "../lib/look/editorial.mjs";
import { ANSWERED_CELLS, cellLook } from "./answered-card-cells.mjs";
import { mv } from "../lib/measured/index.mjs";

const hexRgb = (hex) => { const n = parseInt(String(hex).slice(1, 7), 16); return `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`; };
/** 승인 카드 원본 링크 줄 — 실측 표에서(act/2b-cart/card.link.*) */
const LINK = { color: hexRgb(EDITORIAL.tokens["--ui-fill"]) /* 새 모양 — 파랑 대신 검정 글 + 밑줄 */, size: `${mv("act/2b-cart/card.link.fontSize")}px`, weight: mv("act/2b-cart/card.link.weight") };
/** 곁 단추 — 단추 부품(components/talk-pill) tone=soft 에만. 새 값 없이 실측 표의 값: 바탕 · 굵기 = 승인 카드 거절 단추, 글 = 되돌리기 창 [취소](참고 앱의 곁 단추), 크기 = 부품의 두 크기(half = 승인 카드 단추 · wide = 브라우저 카드 [열기]) */
const SOFT = { bg: hexRgb(mv("doc09/5-1/rejectButton.background")), color: hexRgb(mv("doc10/3-8/rewindDialog.cancelTextColor")), weight: mv("doc09/3/rejectButton.weight"),
  sizes: [[mv("doc09/5-1/buttons.height"), `${mv("doc09/3/buttons.fontSize")}px`], [mv("doc10/4-3/openButton.height"), `${mv("tokens/typography.typeButtonLabel.size")}px`]] };

import { tl, tlRgb } from "../lib/look/toss.mjs";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 잰 단추 모양 — 이름: 맞는지 보는 함수 */
const PROFILES = {
  "승인 카드 실행": (b) => b.bg === "rgb(0,0,0)" && b.color === "rgb(255,255,255)" && b.weight >= 700 && b.height === 44 && b.square,
  "승인 카드 거절": (b) => b.bg === "rgb(244,244,244)" && b.color === "rgb(219,26,29)" && b.weight === 400 && b.height === 44 && b.square,
  ...Object.fromEntries(ANSWERED_CELLS.map((cell) => [`승인 카드 답한 뒤 ${cell.name}`, (b) => b.bg === cellLook(cell).bg && b.color === cellLook(cell).color && b.height === 44 && b.square && b.text.startsWith("✓") === cell.chosen])),
  "서버 브라우저 카드 [열기]": (b) => b.bg === "rgb(0,0,0)" && b.color === "rgb(255,255,255)" && b.weight >= 700 && b.height === 42 && b.size === "16px" && b.square,
  "선택지 줄": (b) => b.choiceRow && b.height >= 40 && b.square && b.size === "16px",
  "승인 카드 원본 링크 줄": (b) => b.approvalLink && b.bg === "rgba(0,0,0,0)" && b.color === LINK.color && b.weight === LINK.weight && b.size === LINK.size && b.underline,
  "만료 알약 안 [다시 열기]": (b) => b.inExpired && b.bg === "rgba(0,0,0,0)" && b.color === "rgb(0,0,0)" && b.weight >= 700 && b.size === "16px",
  "금고 로그인 접기": (b) => b.vault === "pending" && b.bg === "rgba(0,0,0,0)" && b.color === "rgb(0,0,0)" && b.height === 48 && b.square,
  "금고 로그인 눈": (b) => b.vault === "pending" && b.bg === "rgba(0,0,0,0)" && b.color === "rgb(146,146,146)" && b.height === 44,
  "금고 로그인 기억나지 않나요": (b) => b.vault === "pending" && b.bg === "rgba(0,0,0,0)" && b.color === "rgb(76,76,76)" && b.size === "14px" && b.height >= 32,
  "금고 로그인 [로그인]": (b) => b.vault === "pending" && (b.bg === "rgb(0,0,0)" || b.bg === "rgb(192,192,192)") && b.color === "rgb(255,255,255)" && b.weight >= 700 && b.height === 44 && b.square,
  "금고 로그인 보호 안내 줄": (b) => b.vault === "pending" && b.bg === "rgb(255,255,255)" && b.color === "rgb(153,153,153)" && b.size === "13px" && b.square && b.height >= 50,
  "금고 로그인 접힌 알약": (b) => b.vault === "folded" && b.bg === "rgb(255,255,255)" && b.color === "rgb(0,0,0)" && b.height === 52 && b.square,
  "곁 단추(부품 soft)": (b) => b.part === "soft" && b.bg === SOFT.bg && b.color === SOFT.color && b.weight === SOFT.weight && SOFT.sizes.some(([height, size]) => b.height === height && b.size === size) && b.square,
  // 사장님 결정 — 토스식, 일부러 다르게: 누르는 칩은 AI 말풍선과 다른 색(2026-12-13 "채팅이랑 선택이랑 색이 달라야" · lib/look/ours.json toss --tl-chip-* · 실측 #F4F4F4/#000 은 registry 에 그대로) · 꼴(32 · 15 · 500 · 알약)은 실측 그대로
  "둘러보기 칩": (b) => b.bg === tlRgb("--tl-chip-bg").replace(/\s+/g, "") && b.color === tlRgb("--tl-chip-ink").replace(/\s+/g, "") && b.height === 32 && b.size === "15px" && b.weight === 500 && b.square,
};

async function measure(page) {
  return page.evaluate((corner) => {
    const rgb = (value) => value.replace(/\s+/g, "");
    const look = (el) => {
      const s = getComputedStyle(el), b = el.getBoundingClientRect();
      return { where: el.closest("[data-card-fixture]")?.getAttribute("data-card-fixture") ?? "?", text: (el.textContent || "").trim().slice(0, 20), bg: rgb(s.backgroundColor), image: s.backgroundImage, color: rgb(s.color), weight: Number(s.fontWeight), size: s.fontSize,
        height: Math.round(b.height * 10) / 10, radius: parseFloat(s.borderTopLeftRadius), square: Math.abs(parseFloat(s.borderTopLeftRadius) - corner) < 0.5, opacity: s.opacity, choiceRow: Boolean(el.closest("[data-agent-choice] li")), inExpired: Boolean(el.closest("[data-agent-browser-expired]")), approvalLink: el.matches("[data-agent-approval-link]"), underline: /underline/.test(s.textDecorationLine), vault: el.closest("[data-vault-login-card]")?.getAttribute("data-vault-login-card") ?? "", part: el.hasAttribute("data-talk-pill") ? el.getAttribute("data-tone") ?? "" : "", right: b.right };
    };
    const buttons = [...document.querySelectorAll("[data-card-fixture] :is(button, a[href])")].filter((el) => el.getBoundingClientRect().height > 0).map(look);
    const plan = document.querySelector("[data-card-fixture=plan-confirm] [data-talk-card=confirm-plan]");
    const planLook = plan ? (() => {
      const cs = getComputedStyle(plan), [no, yes] = [...plan.querySelectorAll("button")], next = plan.nextElementSibling;
      return { radius: cs.borderTopLeftRadius, bg: rgb(cs.backgroundColor), text: plan.textContent || "", tag: (plan.querySelector("[data-card-title] [data-card-tag]")?.textContent || "").trim(), order: no && yes ? no.getBoundingClientRect().left < yes.getBoundingClientRect().left : false,
        no: no ? (no.textContent || "").trim() : "", question: Boolean(next && next.hasAttribute("data-agent-approval-question")) };
    })() : null;
    const chips = [...document.querySelectorAll("[data-card-fixture=chips] button")].map((el) => el.getBoundingClientRect());
    const fixtures = [...document.querySelectorAll("[data-card-fixture]")].map((el) => ({ name: el.getAttribute("data-card-fixture"), right: el.getBoundingClientRect().right }));
    return { buttons, plan: planLook, chipGaps: chips.slice(1).filter((box, i) => Math.abs(box.top - chips[i].top) < 1).map((box, i) => Math.round((box.left - chips[i].right) * 10) / 10),
      scroll: document.documentElement.scrollWidth, fixtures };
  }, CORNER_PX);
}

/** violations 에 문장을 더한다. page 는 /dev/talk-cards 를 연다(이미 열려 있어도 다시) */
export async function talkCardParts(page, base, width, mobile, violations) {
  for (const at of mobile ? [375, 412] : [width]) {
    if (mobile) await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
    await page.goto(`${base}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-card-fixture=plan-confirm] [data-talk-card]", { timeout: 20000 }).catch(() => {});
    await sleep(300);
    const where = `${at}px · 대화 카드 단추(⑰)`;
    const found = await measure(page).catch(() => null);
    if (!found || !found.plan || found.buttons.length < 10) { violations.push(`${where} · 검사 못 함: /dev/talk-cards 의 카드가 뜨지 않았어요(${page.url().replace(base, "")})`); continue; }
    for (const button of found.buttons) {
      if (/gradient/.test(button.image)) violations.push(`${where} · ${button.where} '${button.text}': 그라데이션 바탕(${button.image.slice(0, 60)}) — 잰 단추에는 없어요`);
      const match = Object.entries(PROFILES).find(([, fits]) => fits(button));
      if (!match) violations.push(`${where} · ${button.where} '${button.text}': 잰 단추 모양이 아니에요 — 바탕 ${button.bg} · 글 ${button.color} ${button.size} ${button.weight} · 높이 ${button.height} · 모서리 ${button.radius}`);
      if (button.opacity !== "1" && !button.choiceRow) violations.push(`${where} · ${button.where} '${button.text}': 단추가 흐려요(opacity ${button.opacity})`);
    }
    const { plan } = found;
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 승인 카드 틀 = 토스식 표(--tl-card · --tl-card-radius)
    if (plan.radius !== tl("--tl-card-radius") || plan.bg !== tlRgb("--tl-card").replace(/\s+/g, "")) violations.push(`${where} · 사업계획서 만들기: 승인 카드 틀(${tl("--tl-card")} · ${tl("--tl-card-radius")})이 아니에요 — ${plan.bg} · ${plan.radius}`);
    if (!plan.order || plan.no !== "취소") violations.push(`${where} · 사업계획서 만들기: [취소]가 왼쪽 · 실행이 오른쪽이 아니에요`);
    if (plan.tag !== "만들기 전" || /상태/.test(plan.text)) violations.push(`${where} · 사업계획서 만들기: 제목 옆 표 '만들기 전'이 아니에요(표 '${plan.tag}') · 또는 '상태' 칸이 있어요`);
    if (!plan.question) violations.push(`${where} · 사업계획서 만들기: 질문이 카드 다음 말풍선이 아니에요`);
    if (!found.chipGaps.length || found.chipGaps.some((gap) => Math.abs(gap - 8) > 0.5)) violations.push(`${where} · 칩 사이 ${JSON.stringify(found.chipGaps)} ≠ 8px`);
    if (found.scroll > at) violations.push(`${where} · 가로 넘침(문서 폭 ${found.scroll}px)`);
    for (const fixture of found.fixtures) if (fixture.right > at + 0.5) violations.push(`${where} · ${fixture.name} 오른쪽 끝 ${Math.round(fixture.right)}px 이 화면 밖`);
  }
  if (mobile) await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
}
