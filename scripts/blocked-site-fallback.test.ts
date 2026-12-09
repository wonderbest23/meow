import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentAction, Brain, RunState } from "../lib/agent/run/types";
import { FakeWeb, type FakePage } from "./agent-general-fake";

/*
 * 막힌 사이트 → 다음 길 규칙(2026-12-04 · 사장님: "아직 '확실'이라고 못 하는 부분도 어떻게 처리할지"). 실제 AI · 실제 사이트 0.
 *   1) 알아채기   막힌 화면(작업 서버에서 잰 정부24 모양 = HTTP 200 + 차단 주소 + 차단 문구 · 403 · 429)과 보안 프로그램 설치 화면을 알아챈다.
 *                 보통 화면(홈택스 첫 화면 바닥글 '통합설치 프로그램' · 신청서 안 보안문자 칸 · 본문 깊은 곳의 같은 낱말)은 막힘이 아니다
 *   2) 표 하나    사이트별 처리 순서는 데이터 표 하나(lib/agent/site-routes.ts) — 줄마다 길 다섯(공식 API · 서버 브라우저 · 손님 폰 안 브라우저 · 손님이 그 단계만 · 단계 안내)의
 *                 되나/안 되나 까닭, 순서는 공식 API → 서버 브라우저 → 손님 폰 안 브라우저 → 손님이 그 단계만 → 안내. 서버 브라우저 칸은 잰 값과 같다. 차단 우회는 길이 아니다
 *   3) 다음 길    해 본 길 · 손님 사정(앱 손님인가 · 서버 브라우저를 쓸 수 있나 · 붙인 공식 API)에 따라 순서대로. 다 해 보면 안내
 *   4) 엔진       막힌 화면을 만나면 그 자리에서 끝내고(blocked) 두뇌를 다시 부르지 않으며 막힌 화면을 손님에게 넘기지 않는다. 사람 확인 화면은 한 번 넘기고, 마친 뒤에도 그대로면 막힘.
 *                 같은 사이트의 다른 페이지는 열렸는데 그 페이지만 막히면(참고 앱 실측: 쿠팡 검색 결과) 열린 페이지로 돌려놓고 열리는 다른 페이지로 대신 — 결과 끝에 제한을 한 줄로 밝힌다
 *   5) 대화       표에서 막힌 사이트는 일을 시작하지 않고 다음 길을 말한다. 도는 중에 막히면 결과 차례가 같은 표로 다음 길을 싣는다. 작업 서버 → 사이트로 blocked 가 넘어온다
 *   6) 문구       손님에게 가는 고정 문장에 내부 말(API · HTTP · 차단 장치 이름 · 크롬 · 프록시)이 없고 해요체로 끝난다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// 2026-12-04 작업 서버(화면 있는 크롬 · 위장 없음)에서 첫 화면만 연 글(요지)
const GOV24_BLOCK = { url: "https://plus.gov.kr/mbuster/Mbuster_T", title: "정부24", text: "서비스 접속이 차단되었습니다. 현재 접속하신 단말에서는 접속이 불가능합니다.", status: 200 };
const HOMETAX = { url: "https://hometax.go.kr/websquare/websquare.html?w2xPath=/ui/pp/index_pp.xml", title: "국세청 홈택스", text: "페이지 맨처음으로 가기 국세청 운영 관련 시스템 (우)30128 세종특별자치시 국세청로 8-14 국세상담센터 126 상담시간 평일 09시 - 18시 이용약관 개인정보처리방침 통합설치 프로그램 원격지원 ©National Tax Service.", status: 200 };

async function main() {
  const block = await import("../lib/agent/run/site-block").catch(() => null);
  const routes = await import("../lib/agent/site-routes").catch(() => null);

  await rule("1) 막힌 화면 · 설치 화면을 알아채고, 보통 화면은 막힘이 아니다", async () => {
    assert.ok(block, "lib/agent/run/site-block.ts 가 있어야 한다");
    const { detectSiteBlock } = block!;
    assert.equal(detectSiteBlock(GOV24_BLOCK)?.kind, "blocked", "정부24 실측 — 200 이어도 막힘");
    assert.equal(detectSiteBlock({ ...GOV24_BLOCK, text: "" })?.kind, "blocked", "차단 주소만으로도");
    assert.equal(detectSiteBlock({ url: "https://plus.gov.kr/", title: "정부24", text: "현재 접속하신 단말에서는 접속이 불가능합니다." })?.kind, "blocked", "차단 문구만으로도");
    for (const status of [403, 429, 451]) assert.equal(detectSiteBlock({ url: "https://wing.coupang.com/", title: "", text: "", status })?.signal, `HTTP ${status}`);
    assert.equal(detectSiteBlock({ url: "https://wing.coupang.com/", title: "Access Denied", text: "You don't have permission to access" })?.kind, "blocked");
    assert.equal(detectSiteBlock({ url: "https://example.go.kr/", title: "안내", text: "원활한 서비스 이용을 위해 보안 프로그램을 설치해 주세요. 설치 후 이용하실 수 있습니다." })?.kind, "install");
    assert.equal(detectSiteBlock({ url: "https://shop.example/", title: "Just a moment...", text: "Checking your browser before accessing shop.example" })?.kind, "check", "사람 확인 화면");
    // 막힘이 아닌 것
    assert.equal(detectSiteBlock(HOMETAX), null, "홈택스 첫 화면(바닥글 '통합설치 프로그램')은 막힘이 아니다");
    assert.equal(detectSiteBlock({ url: "https://shop.example/login", title: "로그인", text: "로그인 보안문자를 입력하세요" }), null, "신청서 안 보안문자 칸은 안전 검사가 넘긴다(막힘 아님)");
    assert.equal(detectSiteBlock({ url: "https://shop.example/", title: "가게", text: `${"메뉴 안내 ".repeat(130)} 접근이 차단된 페이지는 고객센터에 문의하세요` }), null, "본문 깊은 곳의 같은 낱말은 보지 않는다");
    assert.equal(detectSiteBlock({ url: "https://shop.example/", title: "가게", text: "영업시간 안내", status: 200 }), null);
    assert.equal(detectSiteBlock({ url: "about:blank", title: "", text: "", status: 403 }), null, "빈 화면은 보지 않는다");
  });

  await rule("2) 사이트별 처리 순서는 표 하나 — 길 다섯 · 까닭 · 순서 · 잰 값과 같은 서버 브라우저 칸 · 우회 없음", async () => {
    assert.ok(routes, "lib/agent/site-routes.ts 가 있어야 한다");
    const { SITE_ROUTES, ROUTE_KINDS } = routes!;
    assert.deepEqual([...ROUTE_KINDS], ["official_api", "server_browser", "device_browser", "customer_step", "guide"]);
    const ids = SITE_ROUTES.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length, "id 가 겹친다");
    for (const need of ["gov24", "hometax", "coupang", "wetax", "insure4", "startbiz", "foodsafety", "sbiz24", "coupang-wing", "coupang-eats", "smartstore", "baemin", "yogiyo", "bank-kb", "bank-shinhan", "bank-ibk"]) assert.ok(ids.includes(need), `처음 표에 있어야 한다: ${need}`);
    const hosts = SITE_ROUTES.flatMap((item) => item.hosts);
    assert.equal(new Set(hosts).size, hosts.length, "주소 끝이 두 줄에 겹친다");
    for (const item of SITE_ROUTES) {
      const at = `${item.id}:`;
      assert.deepEqual([...item.order].sort(), [...ROUTE_KINDS].sort(), `${at} 순서에 길 다섯이 다 있다`);
      assert.equal(item.order.at(-1), "guide", `${at} 안내가 마지막`);
      const pos = (kind: string) => item.order.indexOf(kind as never);
      assert.ok(pos("official_api") < pos("server_browser") && pos("server_browser") < pos("device_browser") && pos("device_browser") < pos("customer_step"), `${at} 공식 API → 서버 브라우저 → 손님 폰 안 브라우저 → 손님이 그 단계만 → 안내`);
      for (const kind of ROUTE_KINDS) { const cell = item.routes[kind]; assert.ok(cell && cell.why.trim().length >= 6, `${at} ${kind} 칸에 되나/안 되나 까닭`); }
      assert.equal(item.routes.official_api.ok, false, `${at} 공식 API 는 아직 붙인 것이 없다 — 붙이면 ctx.officialReady 로 켠다`);
      if (!item.routes.official_api.ok) assert.ok(item.routes.official_api.why.length > 0);
      assert.equal(item.routes.guide.ok, true, `${at} 안내는 언제나 된다`);
      assert.equal(item.routes.customer_step.ok, true, `${at} 손님이 그 단계만 하는 길은 언제나 있다`);
      assert.equal(item.routes.server_browser.ok, item.probe.server === "open", `${at} 서버 브라우저 칸은 작업 서버에서 잰 값과 같다`);
      assert.match(item.probe.at, /^\d{4}-\d{2}-\d{2}$/, `${at} 잰 날짜`);
      assert.match(item.web, /^https:\/\//, `${at} 공식 주소는 https`);
      if (item.app?.ios) assert.match(item.app.ios, /^https:\/\/apps\.apple\.com\/kr\/app\/id\d+$/, `${at} 앱 주소는 공식 앱 스토어만`);
      assert.ok(item.guide.length >= 2 && item.guide.length <= 4, `${at} 안내는 2~4단계`);
      assert.ok(item.hosts.every((host) => routes!.routeFor(`https://${host}/`)?.id === item.id), `${at} 자기 주소는 자기 줄로`);
    }
    assert.equal(routes!.findSiteRoute("gov24")?.routes.server_browser.ok, false, "정부24 는 작업 서버에서 막혔다(2026-12-04)");
    assert.equal(routes!.findSiteRoute("hometax")?.routes.server_browser.ok, true, "홈택스는 열렸다");
    // 차단을 뚫는 길은 표에 없다
    const source = read("lib/agent/site-routes.ts").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const banned of [/프록시|proxy/i, /IP\s*(바꾸|변경|회전)|rotat/i, /지문\s*(숨|위장)|fingerprint|stealth/i, /캡차\s*(풀|해결)|captcha\s*solv|2captcha|capsolver/i, /user-?agent\s*(바꾸|위장)/i]) assert.ok(!banned.test(source), `우회 길이 표에 들어 있다: ${banned}`);
  });

  await rule("3) 다음 길 — 순서대로, 손님 사정에 따라, 다 해 보면 안내", async () => {
    const { findSiteRoute, nextRoute, firstRoute, routeOrDefault, afterServerBlocked } = routes!;
    const web = { serverBrowser: true, deviceBrowser: false }, app = { serverBrowser: true, deviceBrowser: true };
    const gov24 = findSiteRoute("gov24")!, hometax = findSiteRoute("hometax")!, kb = findSiteRoute("bank-kb")!;
    assert.equal(firstRoute(gov24, web), "customer_step", "정부24 · 웹 손님 — 서버 브라우저가 막혀 손님이 그 단계만");
    assert.equal(firstRoute(gov24, app), "device_browser", "정부24 · 앱 손님 — 손님 폰 안 브라우저");
    assert.equal(nextRoute(gov24, ["device_browser"], app), "customer_step", "폰 안 브라우저도 안 되면 손님이 그 단계만");
    assert.equal(nextRoute(gov24, ["device_browser", "customer_step"], app), "guide", "그것도 안 되면 안내");
    assert.equal(nextRoute(gov24, ROUTE_ALL, app), "guide", "다 해 보면 안내");
    assert.equal(firstRoute(hometax, web), "server_browser", "홈택스 — 서버 브라우저 먼저");
    assert.equal(firstRoute(hometax, { serverBrowser: false, deviceBrowser: false }), "customer_step", "서버 브라우저를 못 쓰는 계정");
    assert.equal(nextRoute(hometax, ["server_browser"], app), "device_browser");
    assert.equal(firstRoute(hometax, { ...web, officialReady: new Set(["hometax"]) }), "official_api", "공식 API 를 붙이면 그것이 먼저");
    assert.equal(nextRoute(kb, ["server_browser"], app), "customer_step", "은행 — 폰 안 브라우저 칸이 닫혀 있어 은행 앱으로");
    const unknown = routeOrDefault("https://new-shop.example/menu");
    assert.equal(firstRoute(unknown, web), "server_browser", "표에 없는 사이트는 서버 브라우저 먼저");
    assert.equal(nextRoute(unknown, ["server_browser"], web), "customer_step");
    assert.deepEqual(afterServerBlocked("plus.gov.kr", { deviceBrowser: false }).next, "customer_step");
    assert.equal(afterServerBlocked("plus.gov.kr", { deviceBrowser: false }).route.id, "gov24");
    assert.equal(afterServerBlocked("https://plus.gov.kr/mbuster/Mbuster_T", { deviceBrowser: true }).next, "device_browser");
  });

  // 엔진 — 가짜 두뇌 · 가짜 웹
  const { AgentRun } = await import("../lib/agent/run/runner") as unknown as { AgentRun: new (opts: Record<string, unknown>) => { start(): Promise<RunState>; resume(): Promise<RunState>; state: RunState } };
  const brainOf = (actions: AgentAction[], calls: { n: number }): Brain => ({ wantsScreenshot: false, async next() { const action = actions[Math.min(calls.n, actions.length - 1)]; calls.n++; return action; } });
  class StatusWeb extends FakeWeb { lastStatus: number | null = null; constructor(pages: Record<string, FakePage>, readonly statuses: Record<string, number>, redirects: Record<string, string> = {}) { super(pages, redirects); } async goto(url: string) { await super.goto(url); this.lastStatus = this.statuses[this.at] ?? 200; } }
  const make = (web: FakeWeb, brain: Brain, start: string) => new AgentRun({ id: "run-b", task: { goal: "통신판매업 신고 화면을 열어 줘", start }, vault: {}, brain, driver: web, stepDelayMs: 0, sleep: async () => {} });

  await rule("4a) 엔진 — 정부24 실측 모양(200 + 차단 주소 + 문구)이면 그 자리에서 끝, 두뇌를 다시 부르지 않고 화면을 넘기지 않는다", async () => {
    const web = new StatusWeb({ [GOV24_BLOCK.url]: { text: GOV24_BLOCK.text } }, {}, { "https://www.gov.kr/": GOV24_BLOCK.url });
    const calls = { n: 0 };
    const state = await make(web, brainOf([{ kind: "navigate", url: "https://www.gov.kr/" }, { kind: "done", summary: "끝" }], calls), "https://www.gov.kr/").start();
    assert.equal(state.status, "failed");
    assert.deepEqual(state.blocked && { site: state.blocked.site, kind: state.blocked.kind }, { site: "plus.gov.kr", kind: "blocked" });
    assert.match(state.ended ?? "", /정부24가 제가 대신 열지 못하게 해 두었어요/);
    assert.equal(calls.n, 1, "막힌 뒤 두뇌를 다시 부르지 않는다(헛걸음 · AI 비용 없음)");
    assert.equal(state.request ?? null, null, "막힌 화면을 손님에게 넘기지 않는다(같은 브라우저라 소용없다)");
    assert.ok(web.closed, "브라우저를 닫았다");
  });

  await rule("4b) 엔진 — 403 · 설치 요구도 끝, 막힘 낱말이 본문 깊이 있는 보통 화면은 그대로 진행", async () => {
    const web = new StatusWeb({ "https://wing.coupang.com/": { text: "" } }, { "https://wing.coupang.com/": 403 });
    const state = await make(web, brainOf([{ kind: "navigate", url: "https://wing.coupang.com/" }, { kind: "done", summary: "끝" }], { n: 0 }), "https://wing.coupang.com/").start();
    assert.equal(state.blocked?.signal, "HTTP 403");
    assert.match(state.ended ?? "", /쿠팡 판매자센터가 제가 대신 열지 못하게 해 두었어요/);
    const install = await make(new FakeWeb({ "https://www.startbiz.go.kr/": { text: "보안 프로그램을 설치해 주세요. 설치 후 이용하실 수 있습니다." } }), brainOf([{ kind: "navigate", url: "https://www.startbiz.go.kr/" }, { kind: "done", summary: "끝" }], { n: 0 }), "https://www.startbiz.go.kr/").start();
    assert.equal(install.blocked?.kind, "install");
    assert.match(install.ended ?? "", /보안 프로그램을 깔아야 해서/);
    const fine = await make(new FakeWeb({ "https://shop.example/": { text: `${"메뉴 안내 ".repeat(130)} 접근이 차단된 페이지는 고객센터에 문의하세요` } }), brainOf([{ kind: "navigate", url: "https://shop.example/" }, { kind: "done", summary: "영업시간을 읽었어요" }], { n: 0 }), "https://shop.example/").start();
    assert.equal(fine.status, "done", "보통 화면은 막힘이 아니다");
    assert.equal(fine.blocked ?? null, null);
  });

  await rule("4c) 엔진 — 사람 확인 화면은 손님에게 한 번 넘기고, 마친 뒤에도 그대로면 막힘 / 지나가면 이어서", async () => {
    const gate: FakePage = { text: "Checking your browser before accessing shop.example" };
    const stuckWeb = new FakeWeb({ "https://shop.example/": gate });
    const stuck = make(stuckWeb, brainOf([{ kind: "navigate", url: "https://shop.example/" }, { kind: "done", summary: "끝" }], { n: 0 }), "https://shop.example/");
    const first = await stuck.start();
    assert.equal(first.status, "needs_human");
    assert.equal(first.request?.kind, "browser");
    assert.equal(first.request?.reason, "captcha");
    const after = await stuck.resume();
    assert.equal(after.status, "failed", "마친 뒤에도 같은 화면이면 막힘");
    assert.equal(after.blocked?.signal, "사람 확인이 계속됨");
    const passWeb = new FakeWeb({ "https://shop.example/": gate, "https://shop.example/home": { text: "영업시간 안내" } });
    const pass = make(passWeb, brainOf([{ kind: "navigate", url: "https://shop.example/" }, { kind: "done", summary: "영업시간을 읽었어요" }], { n: 0 }), "https://shop.example/");
    await pass.start();
    passWeb.at = "https://shop.example/home"; // 손님이 확인을 마쳐 화면이 넘어갔다
    const done = await pass.resume();
    assert.equal(done.status, "done", "지나가면 이어서 끝까지");
  });

  await rule("4d) 엔진 — 같은 사이트의 다른 페이지가 열렸으면 그 페이지만 막힌 것: 열린 페이지로 돌려놓고 다른 페이지로 대신, 제한을 남긴다(한 번만)", async () => {
    const SHOP = "https://www.shop.example/", SEARCH = "https://www.shop.example/search?q=생수", BEST = "https://www.shop.example/best";
    const pages: Record<string, FakePage> = { [SHOP]: { text: "가게 첫 화면 · 베스트 · 검색" }, [SEARCH]: { text: "" }, [BEST]: { text: "베스트 목록 1위 생수 2L 12개 5,900원" } };
    const web = new StatusWeb(pages, { [SEARCH]: 403 });
    const seen: string[] = [];
    let step = 0;
    const brain: Brain = { wantsScreenshot: false, async next(input) {
      const last = input.history.at(-1);
      seen.push(`${last?.by ?? "-"}:${last && "did" in last ? last.did : ""}@${input.observation.url}`);
      const plan: AgentAction[] = [{ kind: "navigate", url: SHOP }, { kind: "navigate", url: SEARCH }, { kind: "navigate", url: BEST }, { kind: "done", summary: "최저가는 생수 2L 12개 5,900원이에요" }];
      return plan[Math.min(step++, plan.length - 1)];
    } };
    const state = await make(web, brain, SHOP).start();
    assert.equal(state.status, "done", "그 페이지만 막힌 것 — 일은 끝까지");
    assert.deepEqual(state.detours, [{ site: "shop.example" }], "제한을 남긴다(결과 차례가 한 줄로 밝힌다)");
    assert.equal(state.blocked ?? null, null);
    assert.equal(state.request ?? null, null, "손님에게 묻거나 화면을 넘기지 않는다");
    assert.ok(state.steps.some((item) => item.text === "이 페이지는 막혀 있어서 열리는 다른 페이지로 볼게요"));
    assert.ok(seen.includes(`engine:detour@${SHOP}`), `두뇌는 '막혀서 돌아왔다'를 알고, 마지막으로 열린 페이지에서 다음 걸음을 고른다 — ${seen.join(" | ")}`);
    // 또 막히면 길 끝
    const twice = new StatusWeb(pages, { [SEARCH]: 403, [BEST]: 403 });
    let k = 0;
    const again = await make(twice, { wantsScreenshot: false, async next() { const plan: AgentAction[] = [{ kind: "navigate", url: SHOP }, { kind: "navigate", url: SEARCH }, { kind: "navigate", url: BEST }, { kind: "done", summary: "끝" }]; return plan[Math.min(k++, plan.length - 1)]; } }, SHOP).start();
    assert.equal(again.status, "failed", "한 실행에 한 번 — 또 막히면 막힘으로 끝");
    assert.equal(again.blocked?.signal, "HTTP 403");
  });

  await rule("5a) 대화 — 표에서 막힌 사이트는 서버 브라우저로 시작하지 않는다(웹 손님 = 다음 길 · 앱 손님 = 그 자리에서 폰 안 브라우저로 시작)", async () => {
    const { TALK_TOOLS } = await import("../lib/talk/tools");
    const tool = TALK_TOOLS.find((item) => item.name === "start_work")!;
    const run = async (startUrl: string, deviceBrowser: boolean) => {
      const started: unknown[] = [], say: string[] = [];
      const ctx = {
        ownerHash: "o", planId: null, said: ["통신판매업 신고해 줘"], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하지 않는다"); } }, remoteAvailable: true, now: () => new Date("2026-12-04T03:00:00Z"), emit: () => {},
        turn: { say, question: "", cards: 0 }, deviceBrowser,
        work: { start: async (spec: unknown) => { started.push(spec); return { ok: true as const, runId: "run-1" }; }, pending: async () => null, answer: async () => false },
      };
      const result = await tool.run!(ctx as never, { goal: "통신판매업 신고", plan: "정부24에서 신고 화면을 열게요.", title: "통신판매업 신고", start_url: startUrl }, "call-1") as Record<string, unknown>;
      return { result, started, say };
    };
    const webCase = await run("https://www.gov.kr/", false);
    assert.equal(webCase.started.length, 0, "작업 서버를 부르지 않는다");
    assert.equal(webCase.result.status, "site_blocks_server_browser");
    assert.equal(webCase.result.next, "customer_step");
    assert.match(webCase.say.join(" "), /정부24는 제가 대신 열지 못하게 해 둔 곳이에요\. 이 단계는 정부24 앱에서 직접 해 주셔야 해요/);
    // 2026-12-05: 앱 손님(기기 길이 열림)은 다음 길을 말하고 끝내지 않고 그 자리에서 휴대폰 안 브라우저로 시작한다(scripts/talk-blocked-continue.test.ts 2c)
    const appCase = await run("https://plus.gov.kr/", true);
    assert.equal(appCase.result.status, "started"); assert.equal(appCase.result.where, "device");
    assert.deepEqual(appCase.started.map((spec) => (spec as { where?: string }).where), ["device"], "서버 브라우저가 아니라 휴대폰 안 브라우저로만");
    assert.match(appCase.say.join(" "), /휴대폰 안 브라우저로 정부24를 열어/);
    const hometax = await run("https://hometax.go.kr/", false);
    assert.equal(hometax.started.length, 1, "열리는 사이트는 그대로 시작");
    assert.equal(hometax.result.status, "started");
  });

  await rule("5b) 대화 — 도는 중에 막히면 결과 차례가 같은 표로 다음 길을 싣고, 다시 서버 브라우저로 하자고 하지 않는다", async () => {
    const { workReport } = await import("../lib/talk/report");
    const run = { status: "failed" as const, result: null, ended: "정부24가 제가 대신 열지 못하게 해 두었어요", goal: "통신판매업 신고", blocked: { site: "plus.gov.kr", kind: "blocked" as const, signal: "차단 주소" } };
    const web = workReport(run)!;
    assert.match(web.state, /Next way: customer_step/);
    assert.match(web.state, /Do not offer to try the server browser again/);
    assert.ok(!web.state.includes("차단 주소") && !web.state.includes("mbuster"), "차단 장치 신호는 AI 에게도 주지 않는다(사이트 이름 · 길만)");
    assert.match(web.say, /^정부24가 제가 대신 열지 못하게 해 두었어요\. 이 단계는 정부24 앱에서 직접 해 주셔야 해요/);
    assert.match(workReport(run, { deviceBrowser: true })!.state, /Next way: device_browser/);
    const plain = workReport({ status: "failed", result: null, ended: "사이트가 열리지 않았어요", goal: "x" })!;
    assert.ok(!plain.state.includes("Next way"), "막힘이 아닌 실패는 예전 그대로");
    // 일부 페이지만 막혀 대신 본 일 — 결과 끝에 제한 한 줄(참고 앱 실측: 답 끝 괄호)
    const detoured = workReport({ status: "done", result: { summary: "최저가는 생수 2L 12개 5,900원이에요" }, ended: null, goal: "생수 최저가", detours: [{ site: "coupang.com" }] })!;
    assert.match(detoured.state, /제한: 쿠팡의 일부 페이지가 막혀 열리는 다른 페이지로 대신 봤어요/);
    assert.match(detoured.state, /end your answer with this limit in one short line in brackets/);
    assert.equal(detoured.say, "최저가는 생수 2L 12개 5,900원이에요 (쿠팡의 일부 페이지가 막혀 열리는 다른 페이지로 대신 봤어요)");
    assert.ok(!workReport({ status: "done", result: { summary: "끝" }, ended: null, goal: "x" })!.state.includes("제한:"), "제한이 없으면 줄도 없다");
  });

  await rule("5c) 작업 서버 → 사이트 — blocked 는 사이트 이름 · 종류만 고른 모양으로 넘어온다", async () => {
    const { readAgentRun } = await import("../lib/agent/remote/service");
    const { ownerAlias } = await import("../lib/agent/remote/token");
    const KEY = "k".repeat(40), identity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
    const owner = await ownerAlias(KEY, identity.userId);
    const reply = (blocked: unknown, detours?: unknown) => async () => new Response(JSON.stringify({ id: "run-1", owner, recipeId: "", status: "failed", steps: [], handoff: null, result: null, ended: "정부24가 제가 대신 열지 못하게 해 두었어요", startedAt: 1, endedAt: 2, blocked, detours }), { status: 200, headers: { "content-type": "application/json" } });
    const deps = (blocked: unknown, detours?: unknown) => ({ env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY }, fetch: reply(blocked, detours) as unknown as typeof fetch, isOperator: (email: string) => email === "op@example.com", loadPlan: async () => null, countDailyStart: async () => true, now: () => new Date("2026-12-04T03:00:00Z") });
    const good = await readAgentRun(identity, "run-1", deps({ site: "plus.gov.kr", kind: "blocked", signal: "차단 주소" }) as never);
    assert.deepEqual((good.body as { run: RunState }).run.blocked, { site: "plus.gov.kr", kind: "blocked", signal: "차단 주소" });
    for (const bad of [{ site: "plus.gov.kr", kind: "nope" }, { site: "<script>", kind: "blocked" }, "blocked", null]) {
      const read = await readAgentRun(identity, "run-1", deps(bad) as never);
      assert.equal((read.body as { run: RunState }).run.blocked, undefined, `모양이 틀리면 싣지 않는다: ${JSON.stringify(bad)}`);
    }
    const detoured = await readAgentRun(identity, "run-1", deps(null, [{ site: "coupang.com", text: "화면 글" }, { site: "<x>" }, "y"]) as never);
    assert.deepEqual((detoured.body as { run: RunState }).run.detours, [{ site: "coupang.com" }], "대신 본 사이트도 이름만 고른다");
  });

  await rule("6) 손님에게 가는 고정 문장 — 내부 말 없음 · 해요체", async () => {
    const { SITE_ROUTES, ROUTE_KINDS, routeSay } = routes!;
    const { blockedLine } = block!;
    const INTERNAL = /API|HTTP|mbuster|헤드리스|headless|크롬|chrome|프록시|봇|토큰|쿠키|undefined|null/i;
    for (const item of SITE_ROUTES) for (const kind of ROUTE_KINDS) {
      const line = routeSay(item, kind);
      assert.ok(!INTERNAL.test(line), `${item.id}/${kind}: 내부 말 — ${line}`);
      assert.match(line, /요\.$|요\.?["']?$/, `${item.id}/${kind}: 해요체로 끝난다 — ${line}`);
    }
    for (const item of SITE_ROUTES) for (const kind of ["blocked", "install"] as const) assert.ok(!INTERNAL.test(blockedLine(item.name, kind)));
    assert.equal(blockedLine("홈택스", "blocked"), "홈택스가 제가 대신 열지 못하게 해 두었어요.", "실패 답 꼴 — 까닭 한 문장(마침표), 다음 길은 결과 차례가 표로 싣는다");
    assert.equal(blockedLine("온라인법인설립", "install"), "온라인법인설립이 보안 프로그램을 깔아야 해서 제가 대신 열 수 없어요.");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 떨어졌어요`); process.exit(1); }
  console.log("\n막힌 사이트 → 다음 길 규칙 모두 통과");
}
const ROUTE_ALL = ["official_api", "server_browser", "device_browser", "customer_step", "guide"] as const;
main();
