/*
 * 이어 하기 한 줄("여기까지 했어요 … 다음은 ○○")은 들어올 때 한 번, 말이 될 때만 — 2026-12-06 운영: "뭔 내용만 해도 사업자등록 버튼이 고정되어 있으니 헷갈려".
 * 재현(가짜 AI 미리보기): 대화 GET 이 늦게 오면, 손님이 그새 보낸 말의 답 뒤에 한 줄이 다시 붙어 남았다.
 *   ① 사업 문장 한 번 → 다시 들어와도 사업 단계로 끄는 한 줄은 없다(#755 — 예전에는 하나 보였다)
 *   ② 말을 두 번 보내고 답이 온 뒤 [data-talk-resume] 0개
 *   ③ 대화 GET 을 3초 늦춘 채 다시 들어와 바로 말을 보낸다 → 답이 오고 늦은 GET 이 닿은 뒤에도 0개(재현 장면)
 *   ④ 사업과 상관없는 말을 한 뒤 다시 들어오면 0개(대화가 다른 일로 넘어갔다)
 * 휴대폰 폭에서만(동작 규칙 — 생김새는 ⑨). 단위 쪽: scripts/talk-resume-once.test.ts · 판단 한 곳: lib/talk/resume.ts resumeForVisit
 */
export default async function talkResumeOnce({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 이어 하기 한 줄 · ${text}`);
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  const open = async (path) => { await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 120000 }); await until("입력칸", () => page.$("[data-talk-composer] textarea")); };
  const say = async (text) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 1 }); await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click()); };
  // 차례가 끝남 = 도는 덩어리가 없다(답 글 앞 점 셋 대신 생각하는 중 덩어리 — 2026-12-06 사장님 결정)
  const quiet = async () => { await sleep(400); await until("차례가 끝난다", async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-receipt]"))); };
  const count = () => page.$$eval("[data-talk-resume]", (els) => els.length);
  let slow = false;
  const onRequest = (request) => {
    if (slow && request.method() === "GET" && /\/api\/talk\?planId=/.test(request.url())) { setTimeout(() => request.continue().catch(() => {}), 3000); return; }
    request.continue().catch(() => {});
  };
  await page.setRequestInterception(true);
  page.on("request", onRequest);
  try {
    // 대화 화면에 들어가기 전에 AI 동의 — 동의 기록이 없으면 대화 화면 대신 동의 단계로 간다(scripts/ui-rules.d/ai-consent-step.mjs 가 본다)
    // 로그인 화면 이동이 다 끝난 뒤에 동의를 남긴다(이동 중에 부르면 '실행 맥락이 사라짐'으로 검사 못 함 — 2026-12-06 전체 돌림에서 한 번)
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 });
    const agree = () => page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => 0);
    const agreed = (await agree()) || (await sleep(1000), await agree());
    if (!(Number(agreed) >= 200 && Number(agreed) < 300)) { fail(`검사 못 함: AI 동의 기록이 안 됐어요(${agreed})`); return; }
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await until("입력칸", () => page.$("[data-talk-composer] textarea"));
    await say("동네에서 작은 책방을 해 보려고 해요"); await quiet(); await sleep(1500);
    if (!(await page.evaluate(() => new URL(location.href).searchParams.get("planId")))) { fail("검사 못 함: 사업 문장 뒤에 사업이 생기지 않았어요"); return; }

    // ① 다시 들어와도 사업 단계로 끄는 '다음은 ○○' 한 줄은 없다 — #755 사장님: 저장된 사업은 대화에 붙는 자료일 뿐 정해진 순서(계획서 → 사업자등록)로 끌지 않는다
    //    (예전 ① '다시 들어오면 한 번'을 바꿈 — lib/talk/resume.ts talkResume 이 늘 null. 단위 쪽 scripts/talk-screen.test.ts)
    await open("/plan/talk");
    await sleep(4000);
    if (await count()) fail(`다시 들어왔을 때 사업 단계로 끄는 한 줄이 ${await count()}개 떠요(#755 뒤로는 없어야 해요)`);

    // ② 말을 두 번 보내고 답이 온 뒤 0개
    await say("동네 책방 이름 지을 때 주의할 점 알려 줘"); await quiet();
    if (await count()) fail("말을 보내고 답이 온 뒤에도 한 줄이 붙어 있어요");
    await say("고마워요"); await quiet(); await sleep(1500);
    if (await count()) fail("두 번째 말의 답 뒤에도 한 줄이 붙어 있어요");

    // ③ 대화 GET 이 늦게 와도(운영 흉내) — 들어오자마자 보낸 말의 답 뒤에 다시 붙지 않는다
    slow = true;
    await open("/plan/talk");
    await say("책방 여는 데 필요한 것 정리해 줘"); await quiet(); await sleep(3500);
    slow = false;
    if (await count()) fail("대화 정보가 늦게 오면, 들어오자마자 보낸 말의 답 뒤에 한 줄이 다시 붙어요");

    // ④ 사업과 상관없는 말을 한 뒤 다시 들어오면 0개
    await say("오늘 저녁 메뉴 추천해 줘"); await quiet();
    await open("/plan/talk"); await sleep(4000);
    if (await count()) fail("사업 이야기 뒤에 다른 말을 했는데, 다시 들어오니 '다음은 ○○' 한 줄이 떠요");
  } finally {
    slow = false;
    page.off("request", onRequest);
    await page.setRequestInterception(false).catch(() => {});
  }
}
