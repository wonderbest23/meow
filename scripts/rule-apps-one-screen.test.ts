import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import Module from "node:module";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: '앱 · 서비스 연결' 화면은 하나다(나 탭 › 앱 · 서비스 연결 — /plan/my/apps).
 *   옛 주소(/plan/agent/connections)는 새 화면으로 보내기만 하고 주소 뒤의 값(planId · vault · id · from · asked)을 그대로 넘긴다 — 이미 보낸 알림 · 북마크가 산다.
 *   옛 주소를 손으로 적는 곳은 보내기 화면 하나뿐이다(app · components · lib).
 *   휴대폰 금고 줄 · 서버 금고 접근 줄은 새 화면의 '잠가서 보관 중이에요' 상자 바로 아래, 기본 보기(찾는 중 아님 · 전체)에서만. 스위치가 꺼지면 두 줄 모두 스스로 그리지 않는다.
 *   ← 가 가는 곳: 대화 카드에서 왔으면 그 대화 → 사업 번호가 있으면 그 사업의 실행판 → 아니면 내 설정.
 *   옛 휴대폰 알림(transferLink)은 새 화면을 열고, 옛 주소로 와도 vault=transfer&id 가 남는다.
 * 2026-12-18 — 두 화면(옛 실행판 연결 목록 · 새 나 탭 화면)이 같은 일을 따로 그렸다.
 */
(Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) }; };
const loader = Module as unknown as { _load: (id: string, parent: unknown, main: boolean) => unknown };
const previous = loader._load;
const ROUTER = { back() {}, replace() {}, refresh() {}, push() {}, prefetch() {} };
loader._load = function (id, parent, main) { if (id === "next/navigation") return { useRouter: () => ROUTER, useSearchParams: () => new URLSearchParams(), usePathname: () => "/", notFound: () => { throw new Error("404"); }, redirect: (to: string) => { throw Object.assign(new Error("redirect"), { to }); } }; return previous.call(this, id, parent, main); };
const load = Module.createRequire(import.meta.url);

let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const OLD = "/plan/agent/connections";
const OLD_PAGE = "app/plan/agent/connections/page.tsx";
const SCREEN = "app/plan/my/apps/AppsScreen.tsx", PAGE = "app/plan/my/apps/page.tsx";
type Entry = typeof import("../lib/connect/apps-entry");

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const path = `${dir}/${name}`;
    if (statSync(join(ROOT, path)).isDirectory()) out.push(...files(path));
    else if (/\.(tsx?|mjs|mts|json|css)$/.test(name)) out.push(path);
  }
  return out;
}

async function main() {
  const entry = await import("../lib/connect/apps-entry").catch(() => null) as Entry | null;
  const { APPS_HREF } = await import("../lib/connect/apps");
  const { agentBoardHref, agentConnectionsHref } = await import("../lib/agent/links");
  const { talkThreadHref, TALK_RETURN_LABEL } = await import("../lib/connect/talk-return");
  const { transferLink } = await import("../lib/agent/vault-phone/transfer");
  const { SETTINGS_TARGETS } = await import("../lib/agent/connection-settings");

  await rule("① 옛 주소는 보내기만 한다 — 새 화면으로, 주소 뒤의 값을 모두 그대로(서버 보내기 · 옛 목록 부품 없음)", () => {
    assert.ok(entry, "lib/connect/apps-entry.ts 가 있다");
    const page = code(read(OLD_PAGE));
    assert.doesNotMatch(page, /"use client"/, "서버에서 보낸다(화면을 그리지 않는다)");
    assert.match(page, /redirect\(appsRedirectHref\(await searchParams\)\)/, "보내는 곳은 appsRedirectHref 한 곳");
    assert.doesNotMatch(page, /AgentConnections|AgentFrame|useConnections|<main|<AgentLoading/, "옛 목록을 그리지 않는다");
    assert.ok(!existsSync(join(ROOT, "app/plan/agent/AgentConnections.tsx")), "옛 목록 부품이 없다");
    assert.equal(code(read("app/plan/agent/connections/loading.tsx")).trim(), 'export { default } from "../../my/apps/loading";', "보내는 동안에도 가는 화면과 같은 로딩 모양(옛 머리줄이 잠깐 보이지 않게)");
    const cases: Array<[Record<string, string | string[] | undefined>, string]> = [
      [{}, APPS_HREF],
      [{ planId: "plan-1" }, `${APPS_HREF}?planId=plan-1`],
      [{ vault: "transfer", id: "tr_9" }, `${APPS_HREF}?vault=transfer&id=tr_9`],
      [{ from: "talk", planId: "p 2", asked: "네이버 메일" }, `${APPS_HREF}?from=talk&planId=p+2&asked=${encodeURIComponent("네이버").replace(/%20/g, "+")}+${encodeURIComponent("메일")}`],
      [{ planId: "p1", vault: "transfer", id: "t1", from: "talk", asked: "구글", extra: undefined }, `${APPS_HREF}?planId=p1&vault=transfer&id=t1&from=talk&asked=${encodeURIComponent("구글")}`],
      [{ tag: ["a", "b"] }, `${APPS_HREF}?tag=a&tag=b`],
    ];
    for (const [search, want] of cases) assert.equal(entry!.appsRedirectHref(search), want, JSON.stringify(search));
  });

  await rule("② 옛 주소를 손으로 적는 곳은 보내기 화면 하나 — app · components · lib 전부(주석 포함)", () => {
    // 화면 점검 기록(eye-seen.json)은 파일 이름으로 적힌다 — 그 파일의 '파일 이름'만 빼고 본다. 거기 적힌 주소, 다른 파일은 그대로 걸린다
    const SEEN = "lib/look/eye-seen.json", stale = (path: string, text: string) => (path === SEEN ? text.replaceAll(`"app${OLD}/`, '"') : text).includes(OLD);
    assert.ok(!stale(SEEN, `{"app${OLD}/page.tsx":"a"}`) && stale(SEEN, `{"at":"${OLD}?planId=1"}`) && stale("lib/x.ts", `"app${OLD}/page.tsx"`), "파일 이름만 빠지고 주소는 걸린다");
    const hits = ["app", "components", "lib"].flatMap(files).filter((path) => path !== OLD_PAGE && stale(path, read(path)));
    assert.deepEqual(hits, [], `옛 주소가 남은 파일: ${hits.join(", ")}`);
    assert.equal(agentConnectionsHref(), APPS_HREF, "주소 함수 = 새 화면");
    assert.equal(agentConnectionsHref("plan 1"), `${APPS_HREF}?planId=plan%201`, "사업 번호는 그대로 붙는다(← 가 그 사업의 실행판)");
    assert.equal(SETTINGS_TARGETS.vault.href, APPS_HREF, "대화의 '맡긴 로그인 · 금고' 설정 카드 → 새 화면");
    const fixtures = JSON.parse(read("lib/talk/card-fixture-samples.json")) as { kinds: Array<{ card?: { kind?: string; target?: string; href?: string } }> };
    const vault = fixtures.kinds.find((row) => row.card?.kind === "settings" && row.card.target === "vault");
    assert.equal(vault?.card?.href, APPS_HREF, "카드 견본도 같은 주소");
  });

  await rule("③ 금고 두 줄은 새 화면의 보관 상자 바로 아래, 기본 보기에서만 — 스위치가 꺼지면 스스로 그리지 않는다", () => {
    assert.ok(entry, "lib/connect/apps-entry.ts 가 있다");
    const screen = code(read(SCREEN));
    const box = screen.indexOf("data-apps-secure=\"\""), boxEnd = screen.indexOf("</Link>", box), pills = screen.indexOf("data-apps-pills");
    assert.ok(box > 0 && boxEnd > box, "보관 상자가 있다");
    const between = screen.slice(boxEnd + "</Link>".length, pills);
    assert.match(between, /^\}\s*\{!searching && view === ALL && <div className=\{styles\.vault\} data-apps-vault="">\s*<PhoneVaultLine transferId=\{transferId\} \/>\s*<VaultAccessLine \/>\s*<\/div>\}\s*<div className=\{styles\.pills\}/, "상자 바로 다음 · 휴대폰 금고 → 서버 금고 접근 · 찾는 중 아님 · 전체 보기에서만");
    assert.equal((screen.match(/<PhoneVaultLine /g) ?? []).length, 1); assert.equal((screen.match(/<VaultAccessLine /g) ?? []).length, 1);
    for (const path of ["components/phone-vault-sheet.tsx", "components/vault-access-line.tsx"]) assert.match(code(read(path)), /if \(!status\) return null;/, `${path}: 상태를 못 받으면(스위치 꺼짐 → 404) 줄이 없다`);
    assert.match(code(read("lib/native-vault.ts")), /if \(!res\?\.ok\) return null;/, "휴대폰 금고 상태 — 404 면 null");
    assert.match(code(read(PAGE)), /transferId=\{vaultTransferId\(params\)\}/, "알림의 옮기기 번호를 화면에 넘긴다");
    assert.equal(entry!.vaultTransferId({ vault: "transfer", id: "tr_1" }), "tr_1");
    assert.equal(entry!.vaultTransferId({ vault: "other", id: "tr_1" }), null, "vault=transfer 일 때만");
    assert.equal(entry!.vaultTransferId({ vault: "transfer" }), null);
    assert.equal(entry!.vaultTransferId({}), null);
    // 그려 보기 — 기본 보기에서 상자(div)가 보관 상자와 알약 사이에 있다(줄은 상태를 받은 뒤에만 그려진다)
    const { AppsScreen } = load("../app/plan/my/apps/AppsScreen") as typeof import("../app/plan/my/apps/AppsScreen");
    const kept = { key: "naver", category: "sell", name: "네이버", summary: "스마트스토어", state: "connected", reason: null, connectedAt: null, lastUsedAt: null, login: null };
    const html = renderToStaticMarkup(createElement(AppsScreen as never, { items: [kept], focusSearch: false, transferId: "tr_1" }));
    const at = (mark: string) => html.indexOf(mark);
    // 보관 상자는 연결한 것이 있을 때만 — 하나도 없으면 '보관 중'이라고 말하지 않는다(금고 줄 자리는 그대로)
    const none = renderToStaticMarkup(createElement(AppsScreen as never, { items: [{ ...kept, state: "ready" }], focusSearch: false, transferId: "tr_1" }));
    assert.ok(!none.includes("data-apps-secure") && none.includes("data-apps-vault"), "연결한 것이 없으면 보관 상자가 없다");
    assert.ok(at("data-apps-secure") > 0 && at("data-apps-secure") < at("data-apps-vault") && at("data-apps-vault") < at("data-apps-pills"), "보관 상자 → 금고 줄 → 분류 알약");
  });

  await rule("④ ← 가 가는 곳: 대화 → 사업의 실행판 → 내 설정(화면에 그대로)", () => {
    assert.ok(entry, "lib/connect/apps-entry.ts 가 있다");
    const of = (search: Record<string, string>) => entry!.appsBackOf(search);
    const talk = of({ from: "talk", planId: "p1" });
    assert.equal(talk.href, talkThreadHref("p1")); assert.equal(talk.label, TALK_RETURN_LABEL); assert.equal(talk.to, "talk");
    assert.equal(of({ from: "talk" }).href, talkThreadHref(null), "사업 전 대화");
    const board = of({ planId: "p 1" });
    assert.equal(board.href, agentBoardHref("p 1")); assert.equal(board.to, "board"); assert.notEqual(board.label, talk.label);
    const my = of({});
    assert.equal(my.href, "/plan/my"); assert.equal(my.to, "my"); assert.equal(my.label, "내 설정으로 돌아가기", "앱 흐름 시험(android-flow)이 찾는 이름 그대로");
    assert.equal(of({ from: "other", planId: "p1" }).to, "board", "다른 표시는 대화가 아니다");
    assert.equal(of({ vault: "transfer", id: "t1" }).to, "my", "금고 알림만으로는 내 설정");
    assert.match(code(read(PAGE)), /back=\{appsBackOf\(params\)\}/, "화면 주소의 값으로 정한다");
    const { AppsScreen } = load("../app/plan/my/apps/AppsScreen") as typeof import("../app/plan/my/apps/AppsScreen");
    for (const back of [talk, board, my]) {
      const html = renderToStaticMarkup(createElement(AppsScreen as never, { items: [], focusSearch: false, back }));
      const link = html.match(/<a [^>]*data-apps-back=""[^>]*>/)?.[0] ?? "";
      assert.ok(link.includes(`href="${back.href.replace(/&/g, "&amp;")}"`), `${back.to}: ← 주소 ${link}`);
      assert.ok(link.includes(`aria-label="${back.label}"`), `${back.to}: ← 이름`);
      assert.ok(link.includes(`data-apps-back-to="${back.to}"`), `${back.to}: 어디로 가는지 표시`);
    }
    const plain = renderToStaticMarkup(createElement(AppsScreen as never, { items: [], focusSearch: false }));
    assert.match(plain.match(/<a [^>]*data-apps-back=""[^>]*>/)?.[0] ?? "", /href="\/plan\/my"/, "값을 안 받으면 내 설정(예전 그대로)");
  });

  await rule("⑤ 옛 휴대폰 알림은 새 화면을 연다 — 옛 주소로 와도 vault=transfer&id 가 남는다", () => {
    assert.ok(entry, "lib/connect/apps-entry.ts 가 있다");
    assert.equal(transferLink("tr_5"), `https://oneulstart.com${APPS_HREF}?vault=transfer&id=tr_5`);
    const sent = new URL(`https://oneulstart.com${OLD}?vault=transfer&id=tr_5`);
    const moved = new URL(entry!.appsRedirectHref(Object.fromEntries(sent.searchParams)), "https://oneulstart.com");
    assert.equal(moved.pathname, APPS_HREF);
    assert.equal(entry!.vaultTransferId(Object.fromEntries(moved.searchParams)), "tr_5", "이미 보낸 알림도 승인 카드가 뜬다");
    // 로그인 전에 눌렀어도 로그인 뒤 같은 주소(값 포함)로 돌아온다 — 값이 떨어지면 승인 카드가 안 뜬다
    assert.match(readFileSync(new URL("../app/plan/my/apps/page.tsx", import.meta.url), "utf8"), /<TalkSideLogin title=\{APPS_TITLE\} next=\{appsRedirectHref\(await searchParams\)\} \/>/, "로그인 안내의 돌아올 주소가 주소 뒤의 값을 들고 있다");
  });

  if (failed) { console.log(`\nrule-apps-one-screen: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-apps-one-screen: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
