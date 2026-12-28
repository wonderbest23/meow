/*
 * 화면 규칙 ⑭ — 받아쓰기 🎤 · 전화 대행(scripts/ui-rules.mjs 가 부른다. 소스 쪽은 scripts/talk-voice-phone.test.ts).
 *   🎤   음성 스위치가 꺼진 계정(기본)에는 없다. 시험 표시(쿠키 syn_calls=1 — 합성 미리보기에서만 듣는다)를 단 운영자에게는
 *        참고 앱 실측 자리 · 크기(lib/talk/measured-voice.json): 누르는 자리 44×48 · 선 마이크 24 · 보내기 원 바로 왼쪽 5 · 이름 '받아쓰기'.
 *        누르면 1초 안에 입력창이 받아쓰기 줄로(미리보기는 가짜 대본) — 글 · 파형 · ✕ · ✓ 만 남고 대화 칸은 쉰다. ✕ 는 원래 글로, ✓ 는 글을 남긴다(보내지 않는다)
 *   전화  번호와 함께 부탁하면 승인 카드 한 장(📞 · 번호 줄 · [취소] [걸기] · 제목 옆 표 '걸기 전') → [걸기] → 답한 승인 카드 + '걸어 주세요.'
 *        → 대화 안에는 아무것도 없이 머리줄 상태 한 줄(명령 실행 중 — 실측 다섯 가지) → 끝나면 결과 AI 말풍선 하나(가짜 전화 업체 — 아무 데도 걸지 않는다)
 *   375 · 412 넘침 없음 · 입력칸 대비(check)
 */
import { seenText } from "./ui-rules-seen-text.mjs";

const MEASURED = JSON.parse((await import("node:fs")).readFileSync(new URL("../lib/talk/measured-voice.json", import.meta.url), "utf8"));
/**
 * 전화가 끝난 결과 말풍선(lib/phone/summary.ts summaryText)이 알아낸 것을 말하는가 — text = 그 말의 화면 글(innerText)
 * 화면 글에는 줄바꿈 묶음 글자('알아낸⍽것')가 들어 있다 — 보이는 글(seenText)로 견준다(규칙 시험 scripts/rule-screen-text-seen.test.ts)
 */
export function callResultSaysFound(text) {
  return /확인 내용/.test(seenText(text));
}

export async function voicePhoneRule({ page, BASE, width, check, violations, sleep }) {
  const at = `${width}px · 받아쓰기 · 전화 대행`;
  // 스위치가 꺼진 계정(쿠키 없음)에는 🎤 가 없다
  if (await page.$("[data-talk-mic]")) violations.push(`${at} · 음성이 꺼진 계정인데 🎤 가 보여요`);
  await page.evaluate(`document.cookie = "syn_calls=1; path=/; max-age=900"`);
  await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-mic]", { timeout: 20000 }).catch(() => {});
  try {
    if (!(await page.$("[data-talk-mic]"))) { violations.push(`${at} · 검사 못 함: 시험 표시를 달아도 🎤 가 없어요`); return; }
    const box = await page.evaluate(`(() => { const mic = document.querySelector("[data-talk-mic]"), send = document.querySelector("[data-talk-composer] button[type=submit], [data-talk-composer] [data-call-action=enter_voice_call]"), svg = mic.querySelector("svg"); const a = mic.getBoundingClientRect(), b = send.getBoundingClientRect(), s = svg.getBoundingClientRect(); return { w: a.width, h: a.height, gap: b.left - a.right, svg: s.width, label: mic.getAttribute("aria-label"), color: getComputedStyle(mic).color }; })()`);
    if (Math.abs(box.w - MEASURED.mic.touchWidth) > 1 || Math.abs(box.h - MEASURED.mic.touchHeight) > 1) violations.push(`${at} · 🎤 누르는 자리가 ${MEASURED.mic.touchWidth}×${MEASURED.mic.touchHeight} 이 아니에요(${box.w}×${box.h})`);
    if (Math.abs(box.gap - MEASURED.mic.gapToCircle) > 1) violations.push(`${at} · 🎤 와 보내기 원 사이가 ${MEASURED.mic.gapToCircle} 이 아니에요(${box.gap})`);
    if (Math.abs(box.svg - MEASURED.mic.icon) > 1) violations.push(`${at} · 🎤 아이콘이 ${MEASURED.mic.icon} 이 아니에요(${box.svg})`);
    if (box.label !== MEASURED.labels.mic) violations.push(`${at} · 🎤 이름이 '${MEASURED.labels.mic}'가 아니에요(${box.label})`);
    if (box.color !== "rgb(0, 0, 0)") violations.push(`${at} · 🎤 색이 검정이 아니에요(${box.color})`);
    await check(page, "자율 채팅(🎤 있음)", width);
    // 받아쓰기 — 누르면 입력창이 받아쓰기 줄로 바뀐다: 말은 글 칸에 찍히고 아래는 파형 · ✕ · ✓ 만, 대화 칸은 쉰다. 보내는 것은 손님
    const look = () => page.evaluate(`(() => { const form = document.querySelector("[data-talk-composer]"), bar = form.querySelector("[data-talk-dictation]"); const shape = (e) => { if (!e) return null; const r = e.getBoundingClientRect(), a = getComputedStyle(e, "::after"); return { w: r.width, h: r.height, left: r.left, right: r.right, label: e.getAttribute("aria-label"), grow: a.content === "none" ? 0 : -parseFloat(a.top) }; };
      return { phase: bar?.dataset.talkDictation ?? null, buttons: [...form.querySelectorAll("button")].map((b) => b.getAttribute("aria-label")), wave: shape(form.querySelector("[data-talk-wave]")), hearing: !!form.querySelector("[data-talk-wave][data-hearing]"), cancel: shape(form.querySelector("[data-talk-dictation-cancel]")), done: shape(form.querySelector("[data-talk-dictation-done]")), line: bar?.querySelector("[role=status]")?.textContent ?? "", text: form.querySelector("textarea").value, locked: form.querySelector("textarea").readOnly, resting: !!document.querySelector("[data-talk-thread]")?.closest("[inert]"), sent: document.querySelectorAll("[data-talk-message=user]").length }; })()`);
    const before = await look();
    if (before.resting) violations.push(`${at} · 받아쓰기 전인데 대화 칸이 쉬고 있어요`);
    await page.evaluate(`document.querySelector("[data-talk-mic]").click()`);
    await page.waitForSelector("[data-talk-dictation]", { timeout: 1000 }).catch(() => {});
    if (!(await look()).phase) violations.push(`${at} · 🎤 를 눌러도 1초 안에 받아쓰기 줄로 바뀌지 않아요`);
    await page.waitForFunction(`/뭐가 필요해요/.test(document.querySelector("[data-talk-composer] textarea")?.value ?? "")`, { timeout: 8000 }).catch(() => {});
    const on = await look(), D = MEASURED.dictation;
    if (on.phase !== "listening" || !on.line) violations.push(`${at} · 듣는 동안 상태가 보이지 않아요(${on.phase} · ${on.line})`);
    if (on.buttons.join() !== [D.labels.cancel, D.labels.done].join()) violations.push(`${at} · 듣는 동안 입력창 단추가 ✕ ✓ 둘이 아니에요(${on.buttons.join(", ")})`);
    if (!on.resting) violations.push(`${at} · 듣는 동안 뒤 대화 칸이 그대로 눌려요`);
    if (!on.locked) violations.push(`${at} · 듣는 동안 글 칸에 손으로 친 글이 받아쓴 말에 덮여요`);
    if (!on.wave || Math.abs(on.wave.h - D.wave) > 1 || !on.hearing) violations.push(`${at} · 말소리가 들리는데 파형이 없거나 멈춰 있어요(${JSON.stringify(on.wave)})`);
    for (const [name, button] of [["✕", on.cancel], ["✓", on.done]]) if (!button || button.w + button.grow * 2 < 44 || button.h + button.grow * 2 < 44) violations.push(`${at} · ${name} 누르는 자리가 44 보다 작아요(${JSON.stringify(button)})`);
    if (on.cancel && on.done && Math.abs(on.done.left - on.cancel.right - D.gap) > 1) violations.push(`${at} · ✕ 와 ✓ 사이가 ${D.gap} 이 아니에요`);
    await check(page, "자율 채팅(받아쓰는 중)", width);
    // ✕ — 원래 글로
    await page.evaluate(`document.querySelector("[data-talk-dictation-cancel]").click()`); await sleep(200);
    const cancelled = await look();
    if (cancelled.phase || cancelled.text !== before.text || cancelled.resting) violations.push(`${at} · ✕ 를 눌러도 원래대로 돌아오지 않아요(${cancelled.phase} · ${cancelled.text})`);
    // ✓ — 글이 남고 보내지 않는다
    await page.evaluate(`document.querySelector("[data-talk-mic]").click()`);
    await page.waitForFunction(`/뭐가 필요해요/.test(document.querySelector("[data-talk-composer] textarea")?.value ?? "")`, { timeout: 8000 }).catch(() => {});
    await page.evaluate(`document.querySelector("[data-talk-dictation-done]").click()`); await sleep(300);
    const typed = await look();
    if (!/사업자등록 하려면 뭐가 필요해요\?/.test(typed.text)) violations.push(`${at} · 받아쓴 말이 입력창에 남지 않았어요(${typed.text})`);
    if (typed.sent !== before.sent) violations.push(`${at} · 받아쓰기가 말을 보내 버렸어요(보내기는 손님이)`);
    if (typed.phase || typed.resting || typed.buttons.join() !== before.buttons.map((name) => (name === "음성 대화" ? "보내기" : name)).join()) violations.push(`${at} · 받아쓰기가 끝나도 입력창이 원래대로 돌아오지 않아요(${typed.buttons.join(", ")})`);
    await check(page, "자율 채팅(받아쓴 뒤)", width);
    await page.evaluate(`(() => { const box = document.querySelector("[data-talk-composer] textarea"); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set; set.call(box, ""); box.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    // 전화 대행 — 번호와 함께 부탁 → 승인 카드 한 장
    const input = await page.$("[data-talk-composer] textarea");
    await input.click(); await input.type("한빛인쇄 02-1234-5678 에 전화해서 명함 200장 얼마인지 물어봐 줘", { delay: 2 });
    await page.evaluate(`document.querySelector("[data-talk-composer] button[type=submit]").click()`);
    await page.waitForSelector("[data-talk-card=call] [data-agent-approval]", { timeout: 30000 }).catch(() => {});
    const card = await page.evaluate(`(() => { const c = document.querySelector("[data-talk-card=call] [data-agent-approval]"); if (!c) return null; return { site: c.querySelector("[data-agent-approval-site]")?.innerText.trim() ?? "", pairs: [...c.querySelectorAll("[data-agent-approval-pairs] dt")].map(e => e.innerText.trim()), yes: c.querySelector("[data-agent-answer=approve]")?.innerText.trim() ?? "", no: c.querySelector("[data-agent-answer=decline]")?.innerText.trim() ?? "", status: c.querySelector("[data-card-title] [data-card-tag]")?.innerText.trim() ?? "", question: !!document.querySelector("[data-talk-card=call] [data-agent-approval-question]") }; })()`);
    if (!card) { violations.push(`${at} · 번호와 함께 전화를 부탁했는데 승인 카드가 나오지 않았어요`); return; }
    if (card.site !== "02-1234-5678") violations.push(`${at} · 승인 카드 주소 줄에 번호가 없어요(${card.site})`);
    // '상태' 줄은 2026-12-11 사장님 결정('상태는 제목 옆 작은 표')으로 제목 옆 표 '걸기 전'이 됐다
    if (card.pairs.includes("상태")) violations.push(`${at} · 승인 카드에 '상태' 칸이 있어요(상태는 제목 옆 작은 표)`);
    for (const name of ["상대", "문의 내용", "첫 인사말"]) if (!card.pairs.includes(name)) violations.push(`${at} · 승인 카드에 '${name}' 줄이 없어요(${card.pairs.join(", ")})`);
    if (card.yes !== "걸기" || card.no !== "취소") violations.push(`${at} · 승인 카드 단추가 [취소] [걸기]가 아니에요(${card.no} · ${card.yes})`);
    if (card.status !== "걸기 전") violations.push(`${at} · 승인 카드 제목 옆 표가 '걸기 전'이 아니에요(${card.status})`);
    if (!card.question) violations.push(`${at} · 승인 카드 다음 말풍선(질문)이 없어요`);
    await check(page, "전화 대행(승인 카드)", width);
    // [걸기] → 답한 승인 카드 + 손님 말풍선, 대화 안 진행 카드 없이 생각하는 중 덩어리 한 줄(2026-12-06 사장님 결정 — 머리줄 한 줄 대신)
    await page.evaluate(`document.querySelector("[data-talk-card=call] [data-agent-answer=approve]").click()`);
    await page.waitForSelector("[data-talk-card=approval] [data-answered]", { timeout: 15000 }).catch(() => {});
    const after = await page.evaluate(`({ kept: !!document.querySelector("[data-talk-card=approval] [data-answered]"), said: [...document.querySelectorAll("[data-talk-message=user]")].at(-1)?.innerText.trim() ?? "", live: !!document.querySelector("[data-talk-card=call] [data-agent-approval]") })`);
    if (!after.kept) violations.push(`${at} · [걸기] 뒤에 답한 승인 카드(회색 + ✓)가 남지 않았어요`);
    if (!/^걸어 주세요\./.test(after.said)) violations.push(`${at} · [걸기] 뒤 손님 말풍선이 '걸어 주세요.'가 아니에요(${after.said})`);
    if (after.live) violations.push(`${at} · [걸기] 뒤에도 답하지 않은 승인 카드가 남아 있어요`);
    const status = await page.waitForFunction(`[...document.querySelectorAll("[data-talk-thinking][data-state=live] [data-thinking-line]")].some(el => /전화하는 중/.test(el.innerText)) && !document.querySelector("[data-talk-head] [data-talk-activity]")`, { timeout: 15000 }).then(() => true).catch(() => false);
    if (!status) violations.push(`${at} · 통화하는 동안 대화 안 덩어리에 '전화하는 중'이 없거나 머리줄에 진행 글이 있어요`);
    await check(page, "전화 대행(통화 중 — 생각하는 중 덩어리)", width);
    // 끝 — 결과 AI 말풍선 하나(가짜 통화: 받음 → 질문 둘 → 끝, 약 35초)
    const ended = await page.waitForFunction(`[...document.querySelectorAll("[data-talk-message=assistant]")].some(el => /한빛인쇄에 건 전화를 마쳤어요/.test(el.innerText))`, { timeout: 70000 }).then(() => true).catch(() => false);
    if (!ended) violations.push(`${at} · 통화가 끝났는데 결과 말풍선이 없어요`);
    else {
      await page.waitForFunction(`![...document.querySelectorAll("[data-talk-thinking][data-state=live] [data-thinking-line]")].some(el => /전화하는 중/.test(el.innerText))`, { timeout: 10000 }).catch(() => {});
      const result = await page.evaluate(`({ text: [...document.querySelectorAll("[data-talk-message=assistant]")].map(el => el.innerText).find(t => /한빛인쇄에 건 전화를 마쳤어요/.test(t)) ?? "", status: [...document.querySelectorAll("[data-talk-thinking][data-state=live] [data-thinking-line]")].map(el => el.innerText).join(" ") + (document.querySelector("[data-talk-head] [data-talk-activity]")?.innerText ?? "") })`);
      if (!callResultSaysFound(result.text)) violations.push(`${at} · 결과 말풍선에 '확인 내용'이 없어요`);
      if (/전화하는 중|명령 실행 중/.test(result.status)) violations.push(`${at} · 통화가 끝났는데 진행 줄(전화하는 중)이 남아 있어요`);
      await check(page, "전화 대행(통화 끝 — 결과 말풍선)", width);
      await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true }); await sleep(800);
      await check(page, "전화 대행(412 · 통화 끝)", 412);
      await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(500);
    }
  } finally {
    await page.evaluate(`document.cookie = "syn_calls=; path=/; max-age=0"`).catch(() => {});
  }
}
