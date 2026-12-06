import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertNoSecrets } from "./lib/no-secrets";
import { mv } from "../lib/measured/index.mjs";
import type { TalkCard, TalkMessage } from "../lib/talk/protocol";

/*
 * 맡긴 일 결과의 링크 카드 — 참고 앱 실측(2026-12-06, 저장소 밖 측정 폴더 01 · 02 · 07 · 08 · act 1):
 *   끝나면 표 카드 → 링크 카드(사이트 그림 + 쪽 제목 + 주소 한 줄) → 맺음 글. 표가 없으면 답 글 → 링크 카드. 누르면 앱 밖 브라우저로 그 사이트 첫 화면.
 * 일반 규칙(실제 AI 0 · 작업 서버 0):
 *   1) 손님에게 가는 주소는 "결과로 내보이는 하나" — 그 일의 사이트 첫 화면 주소(https://호스트/)뿐. 경로 · 쿼리 · 해시 · 아이디@ · 포트 · http · 내부 주소는 어떤 모양으로 와도 실리지 않는다
 *   2) 방문 주소를 남기지 않는 규칙 그대로 — AI 자료 · AI 에게 다시 가는 지난 대화 · 결과 차례 도구에 주소가 없다(링크 카드는 코드가 놓는다)
 *   3) 끝난 일(done)의 결과 차례에만 · 작업 설명서 사이트(우리 표)가 화면이 보낸 시작 사이트보다 먼저
 *   4) 자리 — 표가 있으면 표 → 링크 → 말, 없으면 말 → 링크(서버가 낸 차례와 상관없이)
 *   5) 저장 · 서버 기록 · 요청에서 되읽어도 첫 화면 주소로 다시 줄인다(저장된 경로 · 쿼리를 믿지 않는다)
 *   6) 화면 — 대화 글 링크 미리보기 부품 그대로(실측 288 × 66 · 그림 있으면 229), 새 창(앱 밖)으로 열림
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const TOKENS = ["jsessionid", "ABC123", "eyJ", "access_token", "zzz", "secret", "token=", "/list", "/reset", "?", "#", "@", ":8443"];

async function main() {
  const { siteFront, workSite, resultLinkCard, cleanLinkCard } = await import("../lib/talk/result-link");

  await rule("1) 손님에게 가는 주소는 그 사이트 첫 화면 주소 하나 — 경로 · 쿼리 · 해시 · 아이디@ · 포트 · http · 내부 주소는 어떤 모양으로 와도 실리지 않는다", () => {
    const front: Array<[string, string]> = [
      ["https://shop.example/list;jsessionid=ABC123?q=1", "https://shop.example/"],
      ["https://Shop.Example./reset/eyJhbGciOi.eyJzdWIiOi.c2ln#access_token=zzz", "https://shop.example/"],
      ["https://search.shop.example/search?q=%EB%AC%B4%EC%84%A0&token=secret", "https://search.shop.example/"],
      ["  https://www.shop.example  ", "https://www.shop.example/"],
    ];
    for (const [raw, want] of front) {
      assert.equal(siteFront(raw), want, raw);
      assertNoSecrets(siteFront(raw), TOKENS, `첫 화면 주소: ${raw}`);
    }
    for (const bad of ["http://shop.example/", "https://user:pw@shop.example/", "https://shop.example:8443/", "https://127.0.0.1/", "https://10.0.0.5/", "https://localhost/", "https://intranet/", "https://printer.local/", "https://oneulstart.com/", "javascript:alert(1)", "data:text/html,x", "", "x".repeat(600), 42, null, undefined, { url: "https://shop.example/" }]) {
      assert.equal(siteFront(bad), null, `받지 않는다: ${String(bad).slice(0, 40)}`);
    }
    // 카드 — 글은 호스트, 주소는 첫 화면 주소
    const card = resultLinkCard({ site: "https://shop.example/list;jsessionid=ABC123?q=1#access_token=zzz", runId: "run-1" });
    assert.deepEqual(card, { kind: "link", id: "link-run-1", title: "shop.example", line: "shop.example", url: "https://shop.example/" });
    assertNoSecrets(card, TOKENS, "링크 카드");
    assert.equal(resultLinkCard({ site: "https://shop.example/", runId: "../x" }), null, "작업 번호 모양이 틀리면 카드 없음");
  });

  await rule("2) 방문 주소를 남기지 않는 규칙 그대로 — AI 자료 · 지난 대화 · 결과 차례 도구에 주소가 없다(링크 카드는 코드가 놓는다)", async () => {
    const { workReport } = await import("../lib/talk/report");
    const { RESULT_CARD_TOOLS } = await import("../lib/talk/result-cards");
    const { talkHistory } = await import("../lib/talk/storage");
    const done = workReport({ status: "done", result: { summary: "가람 2,510원, 나래 16,000원이에요." }, ended: null, goal: "최저가 알려 줘", recipeId: "", pages: [{ url: "https://shop.example/list;jsessionid=ABC123", title: "목록" }] } as never)!;
    assertNoSecrets([done.state, done.say, done.work], ["https://", "shop.example", ...TOKENS.slice(0, 6)], "결과 차례 AI 자료");
    assert.deepEqual(RESULT_CARD_TOOLS.map((tool) => tool.name), ["show_table"], "링크 카드는 AI 도구가 아니다");
    const link = resultLinkCard({ site: "https://shop.example/", runId: "r1" })!;
    const history = talkHistory([{ id: "a", role: "assistant", text: "구매는 안 했어요.", at: 1, cards: [link] }]);
    assertNoSecrets(history, ["https://", "shop.example"], "AI 에게 다시 가는 지난 대화");
    assert.match(history[0].text, /링크 카드/, "보여 줬다는 것만 한 줄로(같은 카드를 또 낼 일은 없다)");
    // 작업 서버 · 상태 응답은 그대로 — 주소 목록이 없다
    assert.ok(!/pages|visited\(|shareableUrl/.test(read("lib/agent/run/runner.ts")), "작업 서버는 방문 주소를 적지 않는다");
    assert.ok(!/pages/.test(read("lib/agent/remote/service.ts")), "상태 응답에 주소 목록이 없다");
  });

  await rule("3) 끝난 일의 결과 차례에만 · 작업 설명서 사이트(우리 표)가 화면이 보낸 시작 사이트보다 먼저", async () => {
    const { AGENT_RECIPES } = await import("../lib/agent/recipes");
    const recipe = AGENT_RECIPES.find((item) => item.site?.url)!;
    const own = new URL(recipe.site!.url).hostname;
    assert.equal(resultLinkCard({ recipeId: recipe.id, site: "https://other.example/x", runId: "r2" })?.url, `https://${own}/`, "우리 표의 사이트가 먼저");
    assert.equal(resultLinkCard({ recipeId: "없는-설명서", site: "https://other.example/x?y=1", runId: "r2" })?.url, "https://other.example/", "표에 없으면 시작 사이트(첫 화면만)");
    assert.equal(resultLinkCard({ recipeId: null, runId: "r2" }), null, "사이트를 모르면 카드 없음");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /if \(report\?\.work && !followUp\?\.avoid && read && "run" in read\.body\) resultLink = resultLinkCard\(\{ recipeId: read\.body\.run\.recipeId, site: turn\.report\.site, runId: turn\.report\.runId \}\)/, "끝난 일(표 자료가 있는 결과 차례) · 다른 길 차례 아님 · 작업 서버가 돌려준 recipeId");
    assert.match(route, /if \(resultLink\) emit\(\{ type: "card", card: resultLink \}\)/, "코드가 카드를 놓는다");
    const { workReport } = await import("../lib/talk/report");
    for (const status of ["failed", "stopped"] as const) assert.equal(workReport({ status, result: null, ended: "막힘", goal: "x" } as never)?.work, undefined, `${status} 결과 차례는 표 자료가 없다 → 링크 카드 없음`);
    // 화면 — 결과 차례 요청에 그 일 카드의 사이트(첫 화면 주소)를 싣는다
    assert.equal(workSite({ startUrl: "https://shop.example/a/b?token=secret" }), "https://shop.example/");
    assert.equal(workSite({ recipeId: recipe.id }), `https://${own}/`);
    assert.equal(workSite({}), null);
    assert.match(read("app/plan/talk/Talk.tsx"), /const site = workSite\(before\);\n\s+const notice: TalkMessage = \{[^\n]*report: \{ runId, \.\.\.\(site \? \{ site \} : \{\}\) \} \};/, "결과 차례 알림에 사이트를 싣는다");
  });

  await rule("4) 자리 — 표가 있으면 표 → 링크 → 말, 없으면 말 → 링크", async () => {
    const { turnCards } = await import("../lib/talk/result-cards");
    const table: TalkCard = { kind: "compare", id: "c", title: "표", line: "", compare: { title: "표", line: "", columns: ["a", "b"], rows: [{ name: "x", value: "1원" }, { name: "y", value: "2원" }], items: [] } };
    const browser: TalkCard = { kind: "browser", id: "b", title: "화면", line: "끝" };
    const link = resultLinkCard({ site: "https://shop.example/", runId: "r3" })!;
    const ids = (split: { before: TalkCard[]; after: TalkCard[] }) => [split.before.map((card) => card.id), split.after.map((card) => card.id)];
    assert.deepEqual(ids(turnCards([link, table])), [["c", "link-r3"], []], "링크가 먼저 와도 표 뒤 · 말 앞");
    assert.deepEqual(ids(turnCards([table, browser, link])), [["c", "link-r3"], ["b"]]);
    assert.deepEqual(ids(turnCards([link])), [[], ["link-r3"]], "표가 없으면 말 뒤");
    assert.deepEqual(ids(turnCards([link, browser])), [[], ["b", "link-r3"]], "다른 카드 뒤 맨 끝");
    assert.deepEqual(ids(turnCards([table, browser])), [["c"], ["b"]], "링크가 없으면 예전 그대로");
  });

  await rule("5) 저장 · 서버 기록 · 요청에서 되읽어도 첫 화면 주소로 다시 줄인다", async () => {
    const { cleanTalkCard, cleanTalkMessages } = await import("../lib/talk/storage");
    const stored = cleanTalkCard({ kind: "link", id: "link-r4", title: "엉뚱한 제목", line: "x", url: "https://shop.example/list;jsessionid=ABC123?q=1#access_token=zzz" });
    assert.deepEqual(stored, { kind: "link", id: "link-r4", title: "shop.example", line: "shop.example", url: "https://shop.example/" });
    for (const bad of [{ url: "http://shop.example/" }, { url: "https://127.0.0.1/" }, { id: "page-r4" }, { id: "link-" }, { url: 5 }]) {
      assert.equal(cleanTalkCard({ kind: "link", id: "link-r4", title: "t", line: "l", url: "https://shop.example/", ...bad }), null, JSON.stringify(bad));
    }
    assert.equal(cleanTalkCard({ kind: "page", id: "p", title: "쪽", line: "shop.example", url: "https://shop.example/a" }), null, "옛 링크 카드 모양(page)은 되살아나지 않는다");
    const [notice] = cleanTalkMessages([{ id: "n", role: "user", text: "(결과)", at: 1, report: { runId: "r4", site: "https://shop.example/a?token=secret" } }]) as TalkMessage[];
    assert.deepEqual(notice.report, { runId: "r4", site: "https://shop.example/" }, "기기 저장본의 결과 차례 사이트도 첫 화면 주소만");
    const [bad] = cleanTalkMessages([{ id: "n", role: "user", text: "(결과)", at: 1, report: { runId: "r4", site: "http://10.0.0.1/" } }]) as TalkMessage[];
    assert.deepEqual(bad.report, { runId: "r4" });
    const { parseTalkRequest } = await import("../lib/talk/service");
    const turn = parseTalkRequest({ message: "(결과)", history: [], report: { runId: "r4", site: "https://shop.example/a/b?access_token=zzz" } });
    assert.ok(turn, "요청을 읽는다");
    assert.deepEqual((turn as { report?: unknown }).report, { runId: "r4", site: "https://shop.example/" }, "서버가 받은 사이트도 첫 화면 주소만");
  });

  await rule("6) 화면 — 대화 글 링크 미리보기 부품 그대로(실측 288 × 66 · 그림 있으면 229) · 새 창(앱 밖)으로 열림", () => {
    assert.match(read("app/plan/talk/TalkCards.tsx"), /if \(card\.kind === "link"\) return <div className=\{styles\.run\} data-talk-card="link"><TalkLinkPreview url=\{card\.url\} \/><\/div>;/);
    const preview = read("app/plan/talk/TalkLinkPreview.tsx");
    assert.match(preview, /target="_blank" rel="noopener noreferrer"/, "새 창 · 앱 밖(referrer 없이)");
    assert.ok(!/fallback/.test(preview), "쪽 제목을 못 읽으면 그리지 않는다(작업 서버 제목으로 만드는 길 없음)");
    const css = read("app/plan/talk/talk.module.css");
    const link = css.match(/\n\.link \{([^}]*)\}/)?.[1] ?? "";
    assert.ok(link.includes(`width: ${mv("result-link/card.width")}px`), "결과 링크 카드 폭 = 대화 링크 미리보기 폭(실측)");
    assert.equal(mv("result-link/card.width"), mv("talk/link.width"), "같은 부품 — 결과 링크 카드와 대화 링크 미리보기의 실측 폭이 같다");
    assert.equal(mv("result-link/card.height"), mv("talk/link.height"), "그림 없는 높이도 같다");
    assert.equal(mv("result-link/cardImage.height"), mv("talk/link.imageHeight"), "그림 있는 높이도 같다");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
}
void main();
