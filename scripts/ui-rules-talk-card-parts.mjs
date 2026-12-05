import { mv } from "../lib/measured/index.mjs";
/*
 * 화면 규칙 ⑰ — 대화 카드 안 단추는 참고 앱에서 잰 부품만(2026-12-04 사장님: "스스로 추측하거나 임의로 하지 말고 그대로 학습해").
 * 확인 화면 /dev/talk-cards(합성 미리보기 전용)의 모든 카드 · 칩 단추를 getComputedStyle 로 재서, 아래 잰 모양 중 하나와 같아야 한다.
 *   승인 카드 단추(명세 09 §5-1)   44 알약 — 실행 #000/#FFF 굵게 · 거절 #F4F4F4/#DB1A1D 보통 · 답한 뒤 실행 #7A7A7A/#F9F9F9 · 고른 [취소] #F9F9F9 · 안 고른 [취소] 흰/#DB1A1D(명세 10 §12-25)
 *   서버 브라우저 카드 [열기](§4-3) 42 알약 · #000/#FFF 굵게 · 16
 *   선택지 줄(§4-2)                흰 줄 40 이상 · r14 · 16
 *   둘러보기 칩(§2-4)              32 알약 · #F4F4F4/#000 · 15 · 500(앱 코드 typeCapsuleLabel)
 *   만료 알약 안 [다시 열기](#588)  흰 '만료됨' 알약(§4-3) 안의 글 단추 — 바탕 없음 · #000 굵게 16
 *   금고형 로그인 카드(명세 10 §12-10 · §12-1, [data-vault-login-card] 안에서만) — 접기 48 · 눈 44 #929292 · '기억나지 않나요?' 14 #4C4C4C ·
 *     [로그인] 44 알약(#000 / 칸 빔 #C0C0C0) · 보호 안내 줄 흰 r12 13 #999 · 접힌 알약 흰 52
 * 그리고: 단추에 그라데이션 바탕이 없다 · '사업계획서 만들기' 카드는 승인 카드 모양(흰 r28 · [취소] 왼쪽 · 끝 줄 '상태' · 질문은 다음 말풍선) · 칩 사이 8 · 375 · 412px 가로 넘침 없음.
 * 소스 쪽 규칙은 scripts/talk-card-parts.test.ts. scripts/ui-rules.mjs 가 휴대폰 폭에서 부른다.
 */
/** 실측 표의 #RRGGBB → 화면에서 잰 rgb(r,g,b) 꼴 */
const rgbOf = (id) => { const n = parseInt(String(mv(id)).slice(1), 16); return `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`; };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 잰 단추 모양 — 이름: 맞는지 보는 함수 */
const PROFILES = {
  /* 승인 카드 단추 — 색 · 높이 · 굵기는 실측 표(lib/measured/registry.json)에서 읽는다 */
  "승인 카드 실행": (b) => b.bg === rgbOf("doc09/5-1/runButton.background") && b.color === rgbOf("doc09/5-1/runButton.color") && b.weight >= 700 && b.height === mv("doc09/5-1/buttons.height") && b.pill,
  "승인 카드 거절": (b) => b.bg === rgbOf("doc09/5-1/rejectButton.background") && b.color === rgbOf("doc09/5-1/rejectButton.color") && b.weight === mv("doc09/3/rejectButton.weight") && b.height === mv("doc09/5-1/buttons.height") && b.pill,
  /* 답한 뒤 — 색은 단추 역할로(명세 10 §12-25 · 09 §5-1): 실행은 고르든 안 고르든 #7A7A7A · #F9F9F9, [취소]는 골랐으면 #F9F9F9 · ✓, 안 골랐으면 흰 바탕 · #DB1A1D */
  "승인 카드 답한 뒤 고른 [취소]": (b) => b.bg === rgbOf("doc09/5-1/answeredChosen.background") && b.height === mv("doc09/5-1/buttons.height") && b.pill && b.text.startsWith("✓"),
  "승인 카드 답한 뒤 실행": (b) => b.bg === rgbOf("doc10/12-25/chosenButton.background") && b.color === rgbOf("doc10/12-25/chosenButton.text") && b.height === mv("doc09/5-1/buttons.height") && b.pill,
  "승인 카드 답한 뒤 안 고른 [취소]": (b) => b.bg === rgbOf("doc10/12-25/unchosenButton.background") && b.color === rgbOf("doc10/12-25/unchosenButton.text") && b.weight === mv("doc09/3/rejectButton.weight") && b.height === mv("doc09/5-1/buttons.height") && b.pill && !b.text.startsWith("✓"),
  "서버 브라우저 카드 [열기]": (b) => b.bg === "rgb(0,0,0)" && b.color === "rgb(255,255,255)" && b.weight >= 700 && b.height === 42 && b.size === "16px" && b.pill,
  "선택지 줄": (b) => b.choiceRow && b.height >= 40 && b.radius === 14 && b.size === "16px",
  "만료 알약 안 [다시 열기]": (b) => b.inExpired && b.bg === "rgba(0,0,0,0)" && b.color === "rgb(0,0,0)" && b.weight >= 700 && b.size === "16px",
  "금고 로그인 접기": (b) => b.vault === "pending" && b.bg === "rgba(0,0,0,0)" && b.color === "rgb(0,0,0)" && b.height === 48 && b.pill,
  "금고 로그인 눈": (b) => b.vault === "pending" && b.bg === "rgba(0,0,0,0)" && b.color === "rgb(146,146,146)" && b.height === 44,
  "금고 로그인 기억나지 않나요": (b) => b.vault === "pending" && b.bg === "rgba(0,0,0,0)" && b.color === "rgb(76,76,76)" && b.size === "14px" && b.height >= 32,
  "금고 로그인 [로그인]": (b) => b.vault === "pending" && (b.bg === "rgb(0,0,0)" || b.bg === "rgb(192,192,192)") && b.color === "rgb(255,255,255)" && b.weight >= 700 && b.height === 44 && b.pill,
  "금고 로그인 보호 안내 줄": (b) => b.vault === "pending" && b.bg === "rgb(255,255,255)" && b.color === "rgb(153,153,153)" && b.size === "13px" && b.radius === 12 && b.height >= 50,
  "금고 로그인 접힌 알약": (b) => b.vault === "folded" && b.bg === "rgb(255,255,255)" && b.color === "rgb(0,0,0)" && b.height === 52 && b.pill,
  "둘러보기 칩": (b) => b.bg === "rgb(244,244,244)" && b.color === "rgb(0,0,0)" && b.height === 32 && b.size === "15px" && b.weight === 500 && b.pill,
};

async function measure(page) {
  return page.evaluate(() => {
    const rgb = (value) => value.replace(/\s+/g, "");
    const look = (el) => {
      const s = getComputedStyle(el), b = el.getBoundingClientRect();
      return { where: el.closest("[data-card-fixture]")?.getAttribute("data-card-fixture") ?? "?", text: (el.textContent || "").trim().slice(0, 20), bg: rgb(s.backgroundColor), image: s.backgroundImage, color: rgb(s.color), weight: Number(s.fontWeight), size: s.fontSize,
        height: Math.round(b.height * 10) / 10, radius: parseFloat(s.borderTopLeftRadius), pill: parseFloat(s.borderTopLeftRadius) >= b.height / 2 - 0.5, opacity: s.opacity, choiceRow: Boolean(el.closest("[data-agent-choice] li")), inExpired: Boolean(el.closest("[data-agent-browser-expired]")), vault: el.closest("[data-vault-login-card]")?.getAttribute("data-vault-login-card") ?? "", right: b.right };
    };
    const buttons = [...document.querySelectorAll("[data-card-fixture] :is(button, a[href])")].filter((el) => el.getBoundingClientRect().height > 0).map(look);
    const plan = document.querySelector("[data-card-fixture=plan-confirm] [data-talk-card=confirm-plan]");
    const planLook = plan ? (() => {
      const cs = getComputedStyle(plan), [no, yes] = [...plan.querySelectorAll("button")], next = plan.nextElementSibling;
      return { radius: cs.borderTopLeftRadius, bg: rgb(cs.backgroundColor), text: plan.textContent || "", order: no && yes ? no.getBoundingClientRect().left < yes.getBoundingClientRect().left : false,
        no: no ? (no.textContent || "").trim() : "", question: Boolean(next && next.hasAttribute("data-agent-approval-question")) };
    })() : null;
    const chips = [...document.querySelectorAll("[data-card-fixture=chips] button")].map((el) => el.getBoundingClientRect());
    const fixtures = [...document.querySelectorAll("[data-card-fixture]")].map((el) => ({ name: el.getAttribute("data-card-fixture"), right: el.getBoundingClientRect().right }));
    return { buttons, plan: planLook, chipGaps: chips.slice(1).filter((box, i) => Math.abs(box.top - chips[i].top) < 1).map((box, i) => Math.round((box.left - chips[i].right) * 10) / 10),
      scroll: document.documentElement.scrollWidth, fixtures };
  });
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
    if (plan.radius !== "28px" || plan.bg !== "rgb(255,255,255)") violations.push(`${where} · 사업계획서 만들기: 승인 카드 틀(흰 · r28)이 아니에요 — ${plan.bg} · ${plan.radius}`);
    if (!plan.order || plan.no !== "취소") violations.push(`${where} · 사업계획서 만들기: [취소]가 왼쪽 · 실행이 오른쪽이 아니에요`);
    // 답하기 전 카드의 끝 줄 '상태'(12-9 — 승인하면 빠지는 줄은 승인 카드 ⑪이 본다: 12-25 doc10/12-25/pairs.statusPair '없음')
    if (!/상태만들기 전 대기 중/.test(plan.text) || /대기 중 \(/.test(plan.text)) violations.push(`${where} · 사업계획서 만들기(답하기 전): 끝 줄 '상태'가 없어요`);
    if (!plan.question) violations.push(`${where} · 사업계획서 만들기: 질문이 카드 다음 말풍선이 아니에요`);
    if (!found.chipGaps.length || found.chipGaps.some((gap) => Math.abs(gap - 8) > 0.5)) violations.push(`${where} · 칩 사이 ${JSON.stringify(found.chipGaps)} ≠ 8px`);
    if (found.scroll > at) violations.push(`${where} · 가로 넘침(문서 폭 ${found.scroll}px)`);
    for (const fixture of found.fixtures) if (fixture.right > at + 0.5) violations.push(`${where} · ${fixture.name} 오른쪽 끝 ${Math.round(fixture.right)}px 이 화면 밖`);
  }
  if (mobile) await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
}
