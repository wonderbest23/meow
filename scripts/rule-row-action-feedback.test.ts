import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { Window } from "happy-dom";

/*
 * 규칙: 대화 카드 안 줄 단추를 누른 결과(실패 · 거절 한 줄)는 누른 단추가 있는 그 줄 안(또는 그 단추 바로 아래)에 보인다 — 카드 끝의 공용 한 줄로 보내지 않는다.
 *   성공하면 그 줄의 한 줄은 지운다. 다른 줄을 누르면 한 줄이 그 줄로 옮겨 간다(카드 안 실패 줄은 하나). 카드 전체 단추([보내기 · 저장] · [로그인])의 결과는 그 단추 근처 그대로.
 * 2026-12-13 운영(iOS 앱 375px): 서류 카드(줄 6개쯤) 첫 줄을 펼쳐 [있어요]를 눌렀는데 실패 한 줄('서류 목록을 찾지 못했어요. 다시 물어봐 주세요.')이
 *   카드 맨 아래(data-talk-share-line — 화면 밖)에 떴다. 손님 눈에는 눌러도 아무 일도 없었다. 파일 크기 초과 · '잠시 뒤에 다시 눌러 주세요'도 같은 자리로 갔다.
 * 줄마다 단추가 있는 대화 카드(모두 이 규칙): 서류 카드([있어요] · [파일 올리기]) · 연결 카드 목록([연결하기]) · 선택지 카드(보기 줄 — 예약 확인 카드도 같은 부품) ·
 *   로그인 카드의 소셜 로그인 단추 줄. 새 카드는 7) 이 종류 장면(lib/talk/card-fixture-samples.json kinds)을 모두 눌러 본다.
 * '그 줄에 있다'를 문서 차례로 본다: 한 줄은 누른 단추 뒤에 있고, 누른 단추와 한 줄 사이에 다른 줄의 누를 것(단추 · 링크 · 펼침 줄 · 입력칸)이 없다.
 *   그 줄 = 누른 단추를 품은 목록 줄(li), 목록 줄이 아니면 그 단추 하나. 자리 · 375px 넘침은 화면 규칙 scripts/ui-rules.d/row-action-feedback.mjs 가 잰다.
 * 칸(크롬 · 실제 AI · DB 0 — happy-dom 에 React 로 그리고 누른다. 서버 답은 이 시험이 준다).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** 누를 것 — 다른 줄의 이것이 누른 단추와 한 줄 사이에 있으면 '그 줄'이 아니다 */
const PRESSABLE = "button, a[href], summary, input, select, textarea";
const label = (el: Element) => `<${el.tagName.toLowerCase()}>${(el.textContent ?? "").trim().slice(0, 14)}`;
/** 카드 안 문서 차례(앞에서부터 번호) — happy-dom 의 compareDocumentPosition 은 form 안에서 차례를 틀리게 준다(로그인 카드) */
const treeOrder = (card: Element) => { const all = [...card.querySelectorAll("*")]; return (el: Element) => all.indexOf(el); };
/** a 와 b 사이(앞뒤 상관없이)에 있는 누를 것 — skip 안의 것은 뺀다 */
function pressablesBetween(card: Element, a: Element, b: Element, skip: Element[] = []): Element[] {
  const at = treeOrder(card), [low, high] = [at(a), at(b)].sort((x, y) => x - y);
  return [...card.querySelectorAll(PRESSABLE)].filter((el) => { const n = at(el); return n > low! && n < high! && !a.contains(el) && !b.contains(el) && !skip.some((box) => box.contains(el)); });
}

/** 한 줄이 누른 줄에 있나 — 아니면 까닭 */
function misplaced(card: Element, pressed: Element, line: Element): string | null {
  // 떨어진 단추와는 문서 차례를 견줄 수 없다 — 그 줄의 단추는 누른 뒤에도 같은 것이어야 한다
  const at = treeOrder(card);
  if (!pressed.isConnected || at(pressed) < 0) return "누른 단추가 누른 뒤 카드에서 사라졌어요(줄을 새로 그렸어요) — 자리를 견줄 수 없어요";
  const li = pressed.closest("li");
  const row = li && at(li) >= 0 ? li : pressed;
  if (row.contains(line)) return null;
  if (at(line) < at(pressed)) return `한 줄 '${(line.textContent ?? "").slice(0, 20)}'이 누른 단추보다 앞에 있어요`;
  const between = pressablesBetween(card, pressed, line, [row]);
  return between.length ? `한 줄 '${(line.textContent ?? "").slice(0, 20)}'과 누른 단추 사이에 다른 줄의 누를 것 ${between.length}개(${between.slice(0, 2).map(label).join(" · ")}) — 카드 끝 공용 줄로 갔어요` : null;
}
/** 카드 안 결과 한 줄(실패 · 거절 · 알림) — 글이 있는 것만 */
const linesIn = (card: Element) => [...card.querySelectorAll('[role="alert"], [role="status"]')].filter((el) => (el.textContent ?? "").trim());

type Reply = (url: string, init?: { method?: string; body?: unknown }) => Promise<Response>;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function main() {
  const window = new Window({ url: "http://127.0.0.1/plan/talk" });
  process.emitWarning = (() => undefined) as typeof process.emitWarning;
  const g = globalThis as unknown as Record<string, unknown>;
  for (const key of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Text", "Event", "MouseEvent", "KeyboardEvent", "FocusEvent", "InputEvent", "SubmitEvent", "CustomEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "ResizeObserver", "IntersectionObserver", "localStorage", "sessionStorage", "location", "matchMedia", "DOMParser", "SVGElement", "HTMLInputElement", "HTMLFormElement", "FormData", "FileReader", "File", "Blob"]) {
    const value = (window as unknown as Record<string, unknown>)[key];
    if (value !== undefined && g[key] === undefined) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  // 폼 읽기는 화면 쪽 FormData 로(Node 의 것은 happy-dom 폼을 못 받는다 — 로그인 카드가 칸이 찼는지 본다)
  Object.defineProperty(globalThis, "FormData", { value: (window as unknown as { FormData: unknown }).FormData, configurable: true, writable: true });
  g.IS_REACT_ACT_ENVIRONMENT = true;
  // 브라우저처럼 self = window(링크 미리 읽기가 self.setTimeout 을 부른다 — 없으면 효과가 터져 카드 전체가 내려간다)
  g.self = window;
  // 링크를 눌러도 화면이 넘어가지 않게(카드가 막지 않은 링크 — React 가 먼저 받는다)
  window.addEventListener("click", (event) => { if ((event.target as unknown as Element | null)?.closest?.("a[href]")) event.preventDefault(); });
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  const req = Module.createRequire(import.meta.url);
  const React = req("react") as typeof import("react");
  const { createRoot } = req("react-dom/client") as typeof import("react-dom/client");
  const { TalkCardView } = req("../app/plan/talk/TalkCards") as typeof import("../app/plan/talk/TalkCards");
  const { TalkRestCard } = req("../components/talk-rest-cards") as typeof import("../components/talk-rest-cards");
  const { AgentChoiceCard } = req("../components/agent-choice-card") as typeof import("../components/agent-choice-card");
  const { AgentVaultLoginCard } = req("../components/agent-vault-login-card") as typeof import("../components/agent-vault-login-card");
  const { primeKindScenes } = req("../app/dev/talk-cards/prime") as typeof import("../app/dev/talk-cards/prime");
  const { documentsCard } = await import("../lib/talk/documents");
  const { requirementsCard, DOCUMENT_REFUSED } = await import("../lib/documents/card");
  const { requirements, requirementBoard } = await import("../lib/documents/requirements");
  const { ATTACH_REFUSED, TALK_ATTACH } = await import("../lib/talk/attach");
  const { SHARE_LINE } = await import("../lib/talk/share");
  type KindScene = import("../app/dev/talk-cards/prime").KindScene;
  type WorkBoard = import("../lib/work/types").WorkBoard;
  const NOW = new Date("2026-12-13T03:00:00Z");
  const noop = () => undefined;

  let reply: Reply = async () => { throw new TypeError("network"); };
  const asked: string[] = [];
  g.fetch = async (input: unknown, init?: { method?: string; body?: unknown }) => { const url = String(input); asked.push(`${init?.method ?? "GET"} ${url.split("?")[0]}`); return reply(url, init); };
  const settle = async () => { for (let i = 0; i < 4; i++) await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 15)); }); };
  const mount = async (element: import("react").ReactElement) => {
    const host = window.document.createElement("div");
    window.document.body.appendChild(host);
    const view = createRoot(host as unknown as HTMLElement);
    await React.act(async () => { view.render(element); });
    await settle();
    return { host: host as unknown as Element, done: async () => { await React.act(async () => view.unmount()); host.remove(); } };
  };
  const press = async (el: Element) => { await React.act(async () => { (el as unknown as HTMLElement).click(); }); await settle(); };
  /** 누르고 — 결과 한 줄이 그 줄에 하나 있는지(want: 기대 글) */
  const pressAndCheck = async (where: string, card: Element, pressed: Element, want: string) => {
    await press(pressed);
    const lines = linesIn(card);
    assert.ok(lines.length > 0, `${where}: 누른 뒤 한 줄이 보이지 않아요(눌러도 아무 일도 없는 것처럼)`);
    assert.ok(lines.some((line) => (line.textContent ?? "").includes(want)), `${where}: 한 줄 '${lines.map((line) => line.textContent).join(" / ")}' ≠ '${want}'`);
    assert.equal(lines.length, 1, `${where}: 카드 안 결과 한 줄이 ${lines.length}개 — 하나만(앞 줄의 한 줄은 지운다): ${lines.map((line) => line.textContent).join(" / ")}`);
    const why = misplaced(card, pressed, lines[0]!);
    assert.equal(why, null, `${where}: ${why}`);
  };

  /* ── 서류 카드(서류 표 체크리스트) — 음식점 · 카페 영업신고(운영에서 본 카드) ── */
  const food = requirements().find((entry) => entry.id === "food.report");
  assert.ok(food, "서류 표에 음식점 · 카페 영업신고가 있다");
  const docBoard = (id: string, ready = false): WorkBoard => {
    const fresh = requirementBoard(food, id, NOW);
    if (!ready) return fresh;
    const first = fresh.rows.find((entry) => entry.item.who !== "official")!;
    return { ...fresh, rows: fresh.rows.map((entry) => (entry === first ? { ...entry, status: "ready" as const, files: [{ id: "f-1", name: "a.pdf", from: "customer" as const }] } : entry)) };
  };
  const docCard = (board: WorkBoard) => documentsCard(`call-${board.id}`, requirementsCard(board, food));
  const docView = (board: WorkBoard) => React.createElement(TalkCardView, { card: docCard(board), live: true, hasPlan: false, onOpen: noop, onPlanReady: noop, onWork: noop, onSay: noop, onLine: noop, onApproved: noop, onKept: noop, onCall: noop } as never);
  /** 손이 있는 줄(공무원 확인 줄은 손이 없다) — 마지막 줄이 아닌 것부터 */
  const handRows = (card: Element) => [...card.querySelectorAll("[data-work-requirement]")].filter((row) => row.querySelector("[data-work-have]"));

  await rule("1) 서류 카드 [있어요] 실패 — 한 줄은 누른 줄 안 · 다른 줄을 누르면 옮겨 감 · 성공하면 지움", async () => {
    let fail = true;
    reply = async (url, init) => {
      if ((init?.method ?? "GET") === "GET") return json(404, { error: { code: "NOT_FOUND" } }); // 다시 열 때 읽기 — 저장본 없음(처음 카드 그대로)
      if (fail) return json(404, { error: { code: "no-board", message: DOCUMENT_REFUSED["no-board"] } });
      const body = JSON.parse(String(init?.body)) as { item: string };
      const board = docBoard("fx-rows");
      return json(200, { card: requirementsCard({ ...board, rows: board.rows.map((entry) => (entry.item.id === body.item ? { ...entry, has: true as const } : entry)) }, food) });
    };
    const shown = await mount(docView(docBoard("fx-rows")));
    try {
      const card = shown.host.querySelector("[data-work-card]")!;
      const rows = handRows(card);
      assert.ok(rows.length >= 3, `손이 있는 줄 ${rows.length}개(3개 이상이어야 '카드 끝'과 갈린다)`);
      await pressAndCheck("첫 줄 [있어요]", card, rows[0]!.querySelector("[data-work-have]")!, DOCUMENT_REFUSED["no-board"]);
      await pressAndCheck("둘째 줄 [있어요]", card, rows[1]!.querySelector("[data-work-have]")!, DOCUMENT_REFUSED["no-board"]);
      fail = false;
      await press(handRows(card)[1]!.querySelector("[data-work-have]")!);
      assert.deepEqual(linesIn(card).map((line) => line.textContent), [], "성공하면 그 줄의 한 줄을 지운다");
    } finally { await shown.done(); }
  });

  await rule("2) 서류 카드 [파일 올리기] — 크기 초과 거절 · 연결 실패 한 줄도 누른 줄 안", async () => {
    reply = async (_url, init) => {
      if ((init?.method ?? "GET") === "GET") return json(404, { error: { code: "NOT_FOUND" } });
      throw new TypeError("network");
    };
    const shown = await mount(docView(docBoard("fx-file")));
    try {
      const card = shown.host.querySelector("[data-work-card]")!;
      const choose = async (row: Element, file: unknown) => {
        const input = row.querySelector('input[type="file"]')!;
        Object.defineProperty(input, "files", { value: [file], configurable: true });
        await React.act(async () => { input.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event); });
        await settle();
      };
      const rows = handRows(card);
      const upload = rows[0]!.querySelector("[data-work-upload]")!;
      await choose(rows[0]!, { size: TALK_ATTACH.fileBytes + 1, name: "큰파일.pdf", type: "application/pdf" });
      let lines = linesIn(card);
      assert.equal(lines.length, 1, `크기 초과: 한 줄 ${lines.length}개`);
      assert.equal(lines[0]!.textContent, ATTACH_REFUSED.size, "크기 초과 문구는 그대로");
      assert.equal(misplaced(card, upload, lines[0]!), null, `크기 초과: ${misplaced(card, upload, lines[0]!)}`);
      const second = rows[1]!.querySelector("[data-work-upload]")!;
      await choose(rows[1]!, new window.File(["%PDF-1.4"], "영업신고.pdf", { type: "application/pdf" }));
      lines = linesIn(card);
      assert.equal(lines.length, 1, `연결 실패: 한 줄 ${lines.length}개(앞 줄의 거절 한 줄은 지운다)`);
      assert.equal(lines[0]!.textContent, SHARE_LINE.failed, "연결 실패 문구는 그대로");
      assert.equal(misplaced(card, second, lines[0]!), null, `연결 실패: ${misplaced(card, second, lines[0]!)}`);
    } finally { await shown.done(); }
  });

  await rule("3) 서류 카드 [보내기 · 저장](카드 전체 단추) 실패 — 한 줄은 그 단추 바로 곁 그대로", async () => {
    reply = async (url, init) => {
      if ((init?.method ?? "GET") === "GET" && url.includes("view=card")) return json(404, { error: { code: "NOT_FOUND" } });
      return json(503, { error: { message: SHARE_LINE.failed } });
    };
    const shown = await mount(docView(docBoard("fx-bundle", true)));
    try {
      const card = shown.host.querySelector("[data-work-card]")!;
      // 카드 아래 단추 — 줄 밖 마지막 단추(누른 뒤 다시 찾는다: 도는 동안 단추가 새로 그려질 수 있다)
      const cardPill = () => [...card.querySelectorAll("button")].filter((button) => !button.closest("[data-work-requirement]") && !button.closest("summary")).at(-1);
      assert.ok(cardPill(), "준비된 서류가 있으면 카드 아래 단추가 있다");
      await press(cardPill()!);
      const pill = cardPill()!;
      const lines = linesIn(card);
      assert.equal(lines.length, 1, `한 줄 ${lines.length}개`);
      const between = pressablesBetween(card, pill, lines[0]!);
      assert.deepEqual(between.map(label), [], "카드 전체 단추와 그 결과 한 줄 사이에 다른 누를 것이 없다");
    } finally { await shown.done(); }
  });

  await rule("4) 연결 카드 목록 [연결하기] 실패 — 한 줄은 누른 줄 바로 아래 · 다른 줄을 누르면 옮겨 감", async () => {
    const ids = ["naver", "coupang-wing", "baemin-ceo"];
    reply = async (url, init) => {
      if (url.startsWith("/api/agent/connections")) return json(200, { canConnect: true, items: ids.map((id) => ({ id, name: id, connected: false, connectedAt: null, lastUsedAt: null, login: null })) });
      if (url.startsWith("/api/agent/runs") && init?.method === "POST") throw new TypeError("network");
      return json(404, {});
    };
    const shown = await mount(React.createElement(TalkRestCard, { card: { kind: "connections", id: "rc-rows", title: "연결된 앱 및 서비스", line: "", planId: "p-preview", apps: ["네이버", "쿠팡 판매자센터", "배민 사장님"], ids }, state: { state: "waiting" }, onSay: noop }));
    try {
      const card = shown.host.querySelector('[data-rest-card="connections"]')!;
      const goes = () => [...card.querySelectorAll("[data-rest-con-row] a[href]")];
      assert.equal(goes().length, 3, "줄 셋에 [연결하기]");
      await pressAndCheck("첫 줄 [연결하기]", card, goes()[0]!, "지금은 시작하지 못했어요");
      await pressAndCheck("둘째 줄 [연결하기]", card, goes()[1]!, "지금은 시작하지 못했어요");
    } finally { await shown.done(); }
  });

  await rule("5) 선택지 카드 · 예약 확인 카드 — 보기 줄을 눌러 못 전하면 한 줄은 그 보기 줄 안 · 받아지면 지움", async () => {
    const options = [{ id: "o1", label: "강남점 안내" }, { id: "o2", label: "홍대점 안내" }, { id: "o3", label: "회원 가격" }];
    let ok = false;
    const shown = await mount(React.createElement(AgentChoiceCard, { view: { question: "어느 것을 볼까요?", options }, onChoose: async () => { if (ok) return { ok: true as const }; throw new Error("network"); } }));
    try {
      const card = shown.host.querySelector("[data-agent-choice]")!;
      const rows = () => [...card.querySelectorAll("[data-agent-choice-option]")];
      await pressAndCheck("첫 보기", card, rows()[0]!, "다시 눌러 주세요");
      await pressAndCheck("둘째 보기", card, rows()[1]!, "다시 눌러 주세요");
      ok = true;
      await press(rows()[0]!);
      assert.deepEqual(linesIn(card).map((line) => line.textContent), [], "받아지면 한 줄을 지운다");
    } finally { await shown.done(); }
    // 예약 확인 카드(같은 부품 — 서버 /api/talk/actions 가 못 받음)
    const samples = JSON.parse(read("lib/talk/card-fixture-samples.json")) as { kinds: KindScene[] };
    const schedule = samples.kinds.find((scene) => scene.card.kind === "schedule");
    assert.ok(schedule, "예약 확인 장면");
    primeKindScenes([schedule]);
    reply = async (url) => (url.startsWith("/api/talk/actions") ? json(409, { error: { message: "지금은 하지 못했어요. 잠시 후 다시 눌러 주세요." } }) : json(404, {}));
    const second = await mount(React.createElement(TalkCardView, { card: schedule.card, live: true, hasPlan: false, onOpen: noop, onPlanReady: noop, onWork: noop, onSay: noop, onLine: noop, onApproved: noop, onKept: noop, onCall: noop } as never));
    try {
      const card = second.host.querySelector("[data-agent-choice]")!;
      assert.ok(card, "예약 확인 카드가 선택지 부품으로 그려진다");
      await pressAndCheck("예약 확인 첫 보기", card, card.querySelectorAll("[data-agent-choice-option]")[0]!, "다시 눌러 주세요");
    } finally { await second.done(); }
  });

  await rule("6) 로그인 카드 소셜 단추 실패 — 한 줄은 누른 소셜 단추 바로 아래 · [로그인] 실패는 [로그인] 곁 그대로", async () => {
    const why = "지금은 전하지 못했어요. 다시 눌러 주세요.";
    const shown = await mount(React.createElement(AgentVaultLoginCard, { site: "shop.example.com", socials: [{ id: "s1", label: "카카오 로그인" }, { id: "s2", label: "네이버 로그인" }], onSocial: async () => ({ ok: false as const, why }), onSave: async () => ({ ok: false as const, why: "아이디나 비밀번호가 맞지 않아요." }) }));
    try {
      // 카드 틀은 감싼 칸으로 본다 — happy-dom 은 form 자신을 기준으로 한 품음(contains)을 틀리게 준다(카드는 이 칸에 하나뿐)
      const form = shown.host.querySelector('[data-vault-login-card="pending"]') as unknown as HTMLFormElement, card = shown.host;
      const socials = () => [...card.querySelectorAll("[data-vault-login-social]")];
      await pressAndCheck("첫 소셜 단추", card, socials()[0]!, why);
      await pressAndCheck("둘째 소셜 단추", card, socials()[1]!, why);
      // [로그인](카드 전체 단추) — 칸을 채우고 보낸다
      (form.querySelector('input[name="username"]') as HTMLInputElement).value = "tester";
      (form.querySelector('input[name="password"]') as HTMLInputElement).value = "pw-not-real";
      await React.act(async () => { form.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event); });
      await settle();
      await React.act(async () => { form.requestSubmit(); });
      await settle();
      const submit = card.querySelector("[data-vault-login-submit]")!; // 누른 뒤 다시 찾는다(도는 동안 단추가 새로 그려질 수 있다)
      const lines = linesIn(card);
      assert.equal(lines.length, 1, `[로그인] 뒤 한 줄 ${lines.length}개(소셜 단추의 한 줄은 지운다): ${lines.map((line) => line.textContent).join(" / ")}`);
      const at = treeOrder(card);
      assert.ok(at(lines[0]!) > at(submit), "[로그인] 결과 한 줄은 [로그인] 아래");
      const between = pressablesBetween(card, submit, lines[0]!);
      assert.deepEqual(between.map(label), [], `[로그인]과 그 결과 한 줄 사이에 다른 누를 것이 없다: ${between.map(label).join(" · ")}`);
    } finally { await shown.done(); }
  });

  await rule("7) 모든 종류 장면 — 목록 줄의 단추를 서버 실패로 누르면, 생긴 한 줄은 누른 줄에 있다(새 카드도 저절로)", async () => {
    const samples = JSON.parse(read("lib/talk/card-fixture-samples.json")) as { kinds: KindScene[] };
    const scenes = samples.kinds.filter((scene) => scene.live !== false);
    primeKindScenes(scenes);
    reply = async (url, init) => ((init?.method ?? "GET") === "GET" && !url.startsWith("/api/talk/actions") ? json(404, { error: { code: "NOT_FOUND" } }) : json(500, { error: { code: "INTERNAL", message: "지금은 하지 못했어요. 잠시 후 다시 눌러 주세요." } }));
    const draw = (scene: KindScene) => React.createElement(TalkCardView, { card: scene.card, live: true, hasPlan: false, onOpen: noop, onPlanReady: noop, onWork: noop, onSay: noop, onLine: noop, onApproved: noop, onKept: noop, onCall: noop } as never);
    /** 목록(줄 둘 이상) 첫 줄 · 둘째 줄의 단추 — 줄 밖 단추는 카드 전체 단추라 여기서 보지 않는다 */
    const rowButtons = (host: Element) => {
      const lists = new Set<Element>();
      for (const li of host.querySelectorAll("li")) if (li.parentElement && li.parentElement.children.length >= 2 && li.querySelector("button, a[href]")) lists.add(li.parentElement);
      return [...lists].flatMap((list) => [...list.children].slice(0, -1).map((li, row) => ({ list, row, button: li.querySelector("button, a[href]")! })).filter((item) => item.button));
    };
    let pressed = 0;
    const wrong: string[] = [];
    for (const scene of scenes) {
      const first = await mount(draw(scene));
      const count = rowButtons(first.host).length;
      await first.done();
      for (let at = 0; at < count; at++) {
        const shown = await mount(draw(scene));
        try {
          const item = rowButtons(shown.host)[at];
          if (!item || (item.button as HTMLButtonElement).disabled) continue;
          const before = new Set(linesIn(shown.host));
          await press(item.button);
          pressed++;
          for (const line of linesIn(shown.host).filter((el) => !before.has(el))) {
            const why = item.button.isConnected ? misplaced(shown.host, item.button, line) : null;
            if (why) wrong.push(`${scene.key} · 줄 ${item.row + 1}: ${why}`);
          }
        } finally { await shown.done(); }
      }
    }
    assert.ok(pressed >= 3, `종류 장면에서 누른 줄 단추 ${pressed}개(예약 확인 · 연락 방법 …)`);
    assert.deepEqual(wrong, [], `누른 줄 밖으로 간 한 줄 ${wrong.length}개: ${wrong.join(" / ")}`);
  });

  await window.happyDOM.close();
  if (failures.length) { console.log(`\nrule-row-action-feedback: ${failures.length}개 실패`); process.exit(1); }
  console.log("\nrule-row-action-feedback: 줄 단추 결과 한 줄 규칙 7개 통과");
  process.exit(0);
}
void main();
