import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 대화 카드에서 연 화면은 닫으면 그 대화로 돌아온다 — 뒤로(←) · 로그인 팝업 닫기 · 연결 끝남 모두. 설정에서 들어온 길은 예전 그대로.
 *       그리고 그 화면의 '할 수 있는 일' 줄은 카드가 보인 부탁(서비스 이름)과 어긋나지 않는다.
 * 2026-12-07 운영 iOS(375): '네이버에 로그인해서 메일 봐 줘' → 대화의 연결 카드('네이버 메일' [연결하기]) → 연결 상세 → [연결하기] → 로그인 화면 [닫기] → 상세 ← 가
 *   대화가 아니라 '앱 · 서비스 연결' 목록 → '내 설정'으로 갔다. 상세의 '할 수 있는 일'은 '스마트스토어 입점 · 플레이스 등록…'이라 부탁(메일)과 맞지 않았다.
 * 칸: 연결 카드 모양(한 장 · 목록) × 서비스(우리 표에 있음 · 없음) × 사업 번호(있음 · 없음) — 카드가 여는 모든 주소
 *     × 상세 화면(대화에서 · 설정에서) × 닫는 길(← · 팝업 닫기 · 연결 끝남) + 우리 연결 표 전부 × 부탁 이름 다섯 가지
 */
(Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) }; };
const loader = Module as unknown as { _load: (id: string, parent: unknown, main: boolean) => unknown };
const previous = loader._load;
const ROUTER = { back() {}, replace() {}, refresh() {}, push() {}, prefetch() {} };
loader._load = function (id, parent, main) { if (id === "next/navigation") return { useRouter: () => ROUTER, useSearchParams: () => new URLSearchParams(), usePathname: () => "/", notFound: () => { throw new Error("404"); } }; return previous.call(this, id, parent, main); };
const load = Module.createRequire(import.meta.url);

let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((hit) => hit[1]!.replace(/&amp;/g, "&"));

async function main() {
  const ret = await import("../lib/connect/talk-return").catch(() => null) as typeof import("../lib/connect/talk-return") | null;
  const apps = await import("../lib/connect/apps") as typeof import("../lib/connect/apps") & { appDoLine?: (item: { name: string; summary: string }, asked: string | null) => string };
  const { AGENT_CONNECTIONS } = await import("../lib/agent/connections");
  const { connectionIdFor } = await import("../lib/talk/connect-need");
  const { SAFETY_NOTE_HREF } = await import("../lib/prefs/settings-menu");

  await rule("① 연결 카드가 여는 모든 주소에 돌아올 표시가 있고, 그 표시는 바로 그 대화로 돌아간다(모양 2 × 서비스 2 × 사업 번호 2)", () => {
    assert.ok(ret, "lib/connect/talk-return.ts 가 있다");
    const { TalkRestCard } = load("../components/talk-rest-cards") as typeof import("../components/talk-rest-cards");
    const cards = [
      { apps: ["네이버 메일"], ids: ["naver"] }, { apps: ["모르는 서비스"], ids: [""] },
      { apps: ["구글 캘린더", "모르는 캘린더"], ids: ["google", ""] }, { apps: ["네이버", "인스타그램"], ids: ["naver", "instagram"] },
    ];
    let seen = 0;
    for (const shape of cards) for (const planId of ["plan-123", undefined]) {
      const card = { kind: "connections" as const, id: "c1", title: "연결된 앱 및 서비스", line: shape.apps.join(" · "), apps: shape.apps, ids: shape.ids, ...(planId ? { planId } : {}) };
      const html = renderToStaticMarkup(createElement(TalkRestCard, { card, state: { state: "waiting" }, onSay: () => undefined } as never));
      const opened = hrefs(html).filter((href) => href !== SAFETY_NOTE_HREF);
      assert.ok(opened.length >= shape.apps.length, `카드가 여는 주소: ${opened.join(", ")}`);
      for (const href of opened) {
        const back = ret!.talkReturnOf(new URL(href, "https://x.test").searchParams);
        assert.ok(back, `돌아올 표시가 없다: ${href}`);
        assert.equal(back!.href, ret!.talkThreadHref(planId), `그 대화로: ${href}`);
        seen += 1;
      }
    }
    assert.ok(seen >= 12, `본 주소 수 ${seen}`);
  });

  await rule("② 돌아갈 주소는 코드가 짓는다 — 표시가 없거나 다르면 null, 사업 번호 모양이 틀리면 사업 전 대화, 늘 /plan/talk 안", () => {
    const of = (query: string) => ret!.talkReturnOf(new URLSearchParams(query));
    assert.equal(of(""), null); assert.equal(of("from=settings"), null);
    assert.equal(of("from=talk&planId=p1")!.href, "/plan/talk?planId=p1");
    assert.equal(of("from=talk")!.href, "/plan/talk?thread=new");
    for (const bad of ["https://evil.test", "../x", "p 1", "a".repeat(81)]) assert.equal(of(`from=talk&planId=${encodeURIComponent(bad)}`)!.href, "/plan/talk?thread=new", bad);
    assert.equal(of("from=talk&asked=%E2%80%AE%EB%84%A4%EC%9D%B4%EB%B2%84%0A%EB%A9%94%EC%9D%BC")!.asked, "네이버 메일", "제어 · 방향 글자는 지운다");
  });

  await rule("③ 연결 상세 — 대화에서 열면 ← 가 그 대화, 설정에서 열면 예전처럼 연결 목록", () => {
    const { AppDetail } = load("../app/plan/my/apps/[id]/AppDetail") as typeof import("../app/plan/my/apps/[id]/AppDetail");
    const item = { key: "naver", category: "sell", name: "네이버", summary: "스마트스토어 입점 · 플레이스 등록을 로그인 없이 이어서 해요.", state: "ready", reason: null, connectedAt: null, lastUsedAt: null, login: null } as const;
    const fromTalk = renderToStaticMarkup(createElement(AppDetail as never, { item, back: { href: "/plan/talk?planId=p1", label: ret!.TALK_RETURN_LABEL, asked: "네이버 메일" } }));
    const back = fromTalk.match(/<a [^>]*data-apps-back=""[^>]*>/)?.[0] ?? "";
    assert.match(back, /href="\/plan\/talk\?planId=p1"/, "← 는 그 대화");
    assert.match(back, new RegExp(`aria-label="${ret!.TALK_RETURN_LABEL}"`));
    const fromSettings = renderToStaticMarkup(createElement(AppDetail as never, { item }));
    assert.match(fromSettings.match(/<a [^>]*data-apps-back=""[^>]*>/)?.[0] ?? "", new RegExp(`href="${apps.APPS_HREF}"`), "설정에서 왔으면 예전 그대로");
  });

  await rule("④ 닫는 길 셋(← · 팝업 닫기 · 연결 끝남)이 모두 같은 돌아가기를 부른다 — 상세 · 연결 목록 두 화면", () => {
    const detail = code(read("app/plan/my/apps/[id]/AppDetail.tsx"));
    assert.match(detail, /useTalkReturn\(back\)/);
    assert.match(detail, /data-apps-back=""/); assert.match(detail, /onClick=\{\(event\) => \{ if \(toTalk\(\)\) event\.preventDefault\(\); \}\}/, "←");
    assert.match(detail, /useConnectRun\(\(why\) => \{[^}]*why !== "done"[^}]*toTalk\(\)/, "연결 끝남");
    assert.match(detail, /onClosed: \(\) => void toTalk\(\)/, "팝업 닫기");
    // 연결 목록(나 탭 › 앱 · 서비스 연결 한 화면 — 옛 실행판 목록 주소도 값을 들고 여기로): ← 는 표시가 있으면 그 대화. 목록에는 로그인 팝업이 없다(연결은 상세에서)
    const list = code(read("app/plan/my/apps/AppsScreen.tsx"));
    assert.match(list, /<Link href=\{back\.href\}[^>]*data-apps-back=""/); assert.match(code(read("app/plan/my/apps/page.tsx")), /back=\{appsBackOf\(params\)\}/);
    assert.match(code(read("lib/connect/apps-entry.ts")), /const talk = talkReturnOf\(params\);\s*if \(talk\) return \{ href: talk\.href/, "표시가 있으면 먼저 그 대화");
    assert.doesNotMatch(list, /useConnectRun|run\.start/, "목록은 로그인 팝업을 열지 않는다 — 닫는 길은 상세 하나");
    const card = code(read("components/agent-run-card.tsx"));
    assert.equal((card.match(/closedAfterBack\((back|false)\)/g) ?? []).length, 3, "닫기 · 뒤로 가기 · 넘겨받기 끝 닫힘 세 길 모두 onClosed 로");
    assert.match(code(read("components/agent-connect.tsx")), /onClosed: options\.onClosed/);
    const page = code(read("app/plan/my/apps/[id]/page.tsx"));
    assert.match(page, /connectionIdFor\(ret\.asked\) === item\.key/, "카드 이름은 이 서비스로 읽힐 때만 쓴다");
  });

  await rule("⑤ '할 수 있는 일' 줄은 부탁과 어긋나지 않는다 — 우리 연결 표 전부 × 부탁 이름 다섯(같은 이름 · 설명이 말하는 일 · 말하지 않는 일)", () => {
    assert.equal(typeof apps.appDoLine, "function", "appDoLine 이 있다");
    const fold = (text: string) => text.replace(/\s+/g, "");
    let seen = 0;
    for (const item of AGENT_CONNECTIONS) {
      assert.equal(apps.appDoLine!(item, null), item.summary, "설정에서 들어오면 표 설명");
      assert.equal(apps.appDoLine!(item, item.name), item.summary, "부탁 이름이 서비스 이름이면 표 설명");
      for (const job of ["메일", "캘린더", "주문", "예약", "스마트스토어"]) {
        const asked = `${item.name} ${job}`;
        if (connectionIdFor(asked) !== item.id) continue;
        const line = apps.appDoLine!(item, asked);
        if (fold(item.summary).includes(job)) assert.equal(line, item.summary, `${asked}: 표 설명이 이미 그 일을 말한다`);
        else { assert.notEqual(line, item.summary, `${asked}: 다른 일을 말하는 표 설명을 쓰지 않는다`); assert.ok(line.includes(asked), `${asked}: 부탁한 이름이 줄에 있다 — ${line}`); }
        seen += 1;
      }
    }
    assert.ok(seen >= AGENT_CONNECTIONS.length * 3, `칸 수 ${seen}`);
    const naver = AGENT_CONNECTIONS.find((item) => item.id === "naver")!;
    assert.ok(!apps.appDoLine!(naver, "네이버 메일").includes("스마트스토어"), "운영에서 본 칸: 네이버 메일 → 스마트스토어 문구가 아니다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-card-screen-returns-to-talk: all rules passed");
}
void main();
