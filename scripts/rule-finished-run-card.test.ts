import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 일이 끝난(성공 · 실패 · 취소) 일의 카드는 어느 실행 길(서버 브라우저 · 휴대폰 안 브라우저)이든
 *   ① 빈 그림 상자를 그리지 않는다 — 보여 줄 그림이 없으면 상자 자체가 없다
 *   ② '만료됨 · 다시 열기' 같은, 끝난 일에 뜻 없는 단추가 없다
 *   ③ 끝 상태는 제목 옆 작은 표(완료 · 못 끝냄 · 멈춤 — data/talk/card-text.json status.browser)이고 부제 줄이 없다. 일하던 중의 속말은 보이지 않는다
 *      (예전 ③ '부제는 끝 상태 한 줄(마쳤어요 · 끝내지 못했어요 · 멈췄어요)'은 2026-12-11 사장님 결정 '상태는 제목 옆 작은 표 · 쓸데없는 문구는 없어졌으면'으로 표가 됐다)
 * 2026-12-07 운영 앱(/plan/talk): 휴대폰 안 브라우저로 '장바구니 담기'가 끝난 뒤에도 대화의 넘겨받기 카드가 빈 회색 네모 + '만료됨 · 다시 열기' +
 *   '화면이 제대로 보이지 않아 장바구니…'(일하던 중의 속말)로 남아 손님에게는 실패 · 만료처럼 보였다.
 * 카드가 기록에 넘어간 때가 둘이다 — 일이 끝나는 그 순간(카드에 끝이 적힌다) · 손님이 [다 했어요]로 넘겨받기를 마친 뒤 일이 나중에 끝남(같은 일 카드의 결과로 안다).
 * 끝나지 않은 일의 넘겨받은 카드('만료됨 · 다시 열기' — 참고 앱 실측)는 그대로 두되, 빈 상자는 없고 부제는 끝말 거름(lib/agent/run/finish-words.ts cleanFinishWords)을 거친다.
 * 진행 중(아직 넘겨받는 중) 카드는 그대로다.
 * 칸: 실행 길 2 × 끝 상태 3 × 그림 있음 · 없음 2 × 넘긴 때 2 = 24 칸 + 끝나지 않은 일 2 칸 + 진행 중 카드 1 칸
 */
(Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) }; };
const load = Module.createRequire(import.meta.url);

let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, "\"").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const lineOf = (html: string) => { const hit = html.match(/data-agent-browser-line="">([\s\S]*?)<\/p>/); return hit ? text(hit[1]!) : null; };

/** 운영에서 본 일하던 중의 속말(넘겨받을 때의 안내 한 줄) */
const INNER = "화면이 제대로 보이지 않아 장바구니에 담겼는지 확인하지 못했어요. 장바구니 버튼을 눌러 주세요.";
/** 판정을 거친 그림의 꼴 — 시험은 고르기(lib/agent/remote/still.ts shownStill)를 거친 것으로 친다 */
const THUMB = "data:image/jpeg;base64,AAAA" as import("../lib/agent/remote/still").ShownStill;
const ENDS = ["done", "failed", "stopped"] as const;
const PATHS = ["server", "device"] as const;
const noop = () => undefined;

const { TalkCardView, rememberApprovalThumb } = load("../app/plan/talk/TalkCards") as typeof import("../app/plan/talk/TalkCards");
const { AgentBrowserCard } = load("../components/agent-browser-card") as typeof import("../components/agent-browser-card");
const view = (card: unknown, extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(TalkCardView, { card, live: false, hasPlan: false, onOpen: noop, onPlanReady: noop, onWork: noop, onSay: noop, onLine: noop, onApproved: noop, onKept: noop, ...extra } as never));

function finishedLooks(html: string, end: (typeof ENDS)[number], thumb: boolean, endTag: (status: (typeof ENDS)[number]) => string, where: string) {
  assert.ok(!html.includes("data-empty"), `${where}: 빈 그림 상자가 없다`);
  assert.equal(html.includes("<img"), thumb, `${where}: 그림이 있으면 그 그림만(없으면 상자 자체가 없다)`);
  assert.ok(!/만료됨|다시 열기|data-agent-browser-reopen|data-agent-browser-expired|data-agent-browser-open/.test(html), `${where}: 끝난 일에 '만료됨 · 다시 열기' · [열기] 단추가 없다`);
  assert.equal(lineOf(html), null, `${where}: 부제 줄 없음(끝 상태는 표)`);
  assert.ok(html.includes(`data-card-tag="${end}"`) && text(html).includes(endTag(end)), `${where}: 제목 옆 끝 상태 표 '${endTag(end)}'`);
  assert.ok(!html.includes("보이지 않아") && !html.includes("장바구니 버튼을 눌러"), `${where}: 일하던 중의 속말이 보이지 않는다`);
}

async function main() {
  await rule("0) 끝난 일의 카드(끝이 적힌 카드) — 빈 상자 · '만료됨 · 다시 열기' · 속말 부제가 없다", () => {
    const { browserTag } = load("../lib/talk/card-text") as typeof import("../lib/talk/card-text");
    const html = view({ kind: "browser", id: "b0", title: "장바구니 담기", line: INNER, ended: "done" }, { ended: "done" });
    finishedLooks(html, "done", false, browserTag, "끝난 카드");
  });

  await rule("① ② ③ 끝난 일 24 칸(실행 길 × 끝 상태 × 그림 × 넘긴 때) — 기록 저장 · 다시 읽기를 거쳐도 같은 모양", async () => {
    const lib = await import("../lib/talk/browser-card");
    const { browserTag } = await import("../lib/talk/card-text");
    const { cleanTalkCard } = await import("../lib/talk/storage");
    let n = 0;
    for (const where of PATHS) for (const end of ENDS) for (const thumb of [false, true]) for (const when of ["at-end", "after"] as const) {
      const cell = `${where}/${end}/${thumb ? "그림" : "그림 없음"}/${when}`;
      // 카드가 기록으로 넘어가는 순간의 일 상태 — 끝나는 그 순간이거나(at-end) 손님이 [다 했어요]를 눌러 아직 도는 중(after)
      const kept = lib.keptBrowserCard({ title: "장바구니 담기", emoji: "🛒", line: INNER }, { status: when === "at-end" ? end : "running", where }, thumb ? THUMB : "");
      const id = `b-${n++}`;
      const stored = cleanTalkCard(JSON.parse(JSON.stringify(lib.browserTalkCard(kept, id, "w1"))));
      assert.ok(stored && stored.kind === "browser", `${cell}: 기록에 남는다`);
      if (thumb && kept.thumb) rememberApprovalThumb(id, kept.thumb);
      const work = { kind: "work", id: "w1", title: "장바구니 담기", line: "", goal: "", runId: `r-${n}`, outcome: { status: end, line: INNER } };
      const messages = [{ id: "m1", role: "assistant", text: "", at: 1, cards: [work] }, { id: "m2", role: "assistant", text: "", at: 2, cards: [stored] }] as never;
      const ended = lib.browserCardEnded(messages, stored);
      assert.equal(ended, end, `${cell}: 카드의 일이 끝났음을 안다`);
      finishedLooks(view(stored, { ended }), end, thumb, browserTag, cell);
    }
    assert.equal(n, PATHS.length * ENDS.length * 2 * 2, "칸 모두(실행 길 × 끝 상태 × 그림 × 넘긴 때)");
  });

  await rule("끝나지 않은 일의 넘겨받은 카드 — '만료됨 · 다시 열기'는 그대로, 빈 상자 없음 · 부제는 끝말 거름을 거친다", async () => {
    const lib = await import("../lib/talk/browser-card");
    const { cleanFinishWords } = await import("../lib/agent/run/finish-words");
    for (const where of PATHS) {
      const kept = lib.keptBrowserCard({ title: "장바구니 담기", line: INNER }, { status: "running", where }, "");
      assert.equal(kept.ended, undefined, `${where}: 도는 중에 넘긴 카드에는 끝이 없다`);
      const card = lib.browserTalkCard(kept, `run-${where}`, "w2");
      const work = { kind: "work", id: "w2", title: "장바구니 담기", line: "", goal: "", runId: "r-run" };
      const ended = lib.browserCardEnded([{ id: "m", role: "assistant", text: "", at: 1, cards: [work, card] }] as never, card);
      assert.equal(ended, undefined, `${where}: 일이 아직 돈다`);
      const html = view(card, { ended });
      assert.ok(html.includes("만료됨") && html.includes("다시 열기"), `${where}: 참고 앱 실측 '만료됨 · 다시 열기'는 그대로`);
      assert.ok(!html.includes("data-empty"), `${where}: 그림이 없으면 빈 상자도 없다`);
      assert.equal(lineOf(html), cleanFinishWords(INNER, ""), `${where}: 부제는 끝말 거름을 거친 글`);
      assert.ok(!html.includes("보이지 않아"), `${where}: 속말이 보이지 않는다`);
    }
  });

  await rule("진행 중(넘겨받는 중) 카드는 그대로 — [열기] · 그림 자리 · 안내 한 줄 그대로", () => {
    const html = renderToStaticMarkup(createElement(AgentBrowserCard, { title: "장바구니 담기", line: INNER, since: Date.now() - 5_000, onOpen: noop } as never));
    assert.ok(html.includes("data-agent-browser-open"), "[열기]가 있다");
    assert.ok(html.includes("data-empty"), "그림이 오기 전 자리는 그대로");
    assert.ok(!html.includes("만료됨"), "만료 모양이 아니다");
    assert.ok((lineOf(html) ?? "").startsWith(INNER), "안내 한 줄은 그대로");
  });

  await rule("이어짐 — 작업 카드 · 대화 화면이 같은 도우미를 쓴다(실행 길마다 다른 길이 없다)", () => {
    const runCard = code(read("components/agent-run-card.tsx"));
    assert.match(runCard, /keptBrowserCard\(/, "작업 카드가 기록에 넘길 브라우저 카드는 keptBrowserCard 로(일 상태를 함께)");
    assert.ok(!/kind: "browser", \.\.\.ended/.test(runCard), "작업 카드가 브라우저 카드를 손으로 짓지 않는다");
    const talk = code(read("app/plan/talk/Talk.tsx"));
    assert.match(talk, /browserTalkCard\(card, cardId, from\)/, "대화 기록에는 어느 일의 카드인지(일 카드 번호) 함께 남긴다");
    assert.match(talk, /ended=\{card\.kind === "browser" \? browserCardEnded\(messages, card\) : undefined\}/, "대화 화면은 일의 끝을 카드에 넘긴다");
  });

  if (failed) { console.log(`\n${failed}개 규칙 실패`); process.exit(1); }
  console.log("\n끝난 일의 카드 규칙 모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
