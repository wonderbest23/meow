import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import Module from "node:module";
import { Window } from "happy-dom";

/*
 * 규칙: 확인 화면(/dev/talk-cards)의 카드 종류 장면은 서버가 어떤 답을 해도 같은 그림이다 — 화면 규칙이 재는 장면이 로그인 여부 · 앞 검사가 남긴 흔적에 따라 사라지지 않는다.
 * 2026-12-13 화면 규칙(#891~#896 내내 빨강): '검사 못 함: … 종류 장면 51/52' · '집중 값이 보이지 않아요(표: when)' — 예약 확인 카드(schedule-ask)가
 *   로그인한 검사(앞 규칙이 syn-1 로 들어감)에서는 서버에 초안을 물어 404 SCHEDULE_NOT_FOUND 를 받고 스스로 사라졌다. 로그인 없이 돌리면 0건(검사 문제 — 장면 준비가 서버 상태에 기댔다).
 * 칸(크롬 · 실제 AI · DB 0 — happy-dom 에 React 로 그리고 효과까지 돌린다):
 *   서버 답 = 연결 끊김 · 500 · 404 + 카드 소스가 아는 '…_NOT_FOUND' 갈래 하나하나 · 200 + 끝난 상태
 *   → 장면(lib/talk/card-fixture-samples.json kinds)마다 primeKindScenes(app/dev/talk-cards/prime.ts) 뒤 그림이 모든 답에서 같고 비지 않는다
 *   장면 자료 넣기(prime…)는 확인 화면(app/dev/talk-cards/prime.ts)만 부른다 — 진짜 대화의 카드는 늘 서버에 묻는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

/** 카드 소스(app/plan/talk · components 의 .tsx)가 갈래로 쓰는 '…_NOT_FOUND' 답 이름 — 새 갈래가 생기면 저절로 칸이 는다 */
function notFoundCodes() {
  const codes = new Set<string>();
  for (const dir of ["app/plan/talk/", "components/"]) for (const name of readdirSync(new URL(dir, root))) if (name.endsWith(".tsx")) for (const [, code] of read(`${dir}${name}`).matchAll(/"([A-Z][A-Z_]*_NOT_FOUND)"/g)) codes.add(code);
  return [...codes].sort();
}

type Answer = { name: string; reply: () => Promise<Response> };
const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function main() {
  const window = new Window({ url: "http://127.0.0.1/dev/talk-cards" });
  process.emitWarning = (() => undefined) as typeof process.emitWarning; // happy-dom 의 localStorage 실험 경고 줄 끄기

  const g = globalThis as unknown as Record<string, unknown>;
  for (const key of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Text", "Event", "MouseEvent", "KeyboardEvent", "FocusEvent", "CustomEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "ResizeObserver", "IntersectionObserver", "localStorage", "sessionStorage", "location", "matchMedia", "DOMParser", "SVGElement", "HTMLInputElement"]) {
    const value = (window as unknown as Record<string, unknown>)[key];
    if (value !== undefined && g[key] === undefined) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  g.IS_REACT_ACT_ENVIRONMENT = true;
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  const req = Module.createRequire(import.meta.url);
  const React = req("react") as typeof import("react");
  const { createRoot } = req("react-dom/client") as typeof import("react-dom/client");
  const { TalkCardView } = req("../app/plan/talk/TalkCards") as typeof import("../app/plan/talk/TalkCards");
  const { primeKindScenes } = req("../app/dev/talk-cards/prime") as typeof import("../app/dev/talk-cards/prime");
  const samples = JSON.parse(read("lib/talk/card-fixture-samples.json")) as { kinds: import("../app/dev/talk-cards/prime").KindScene[] };
  const scenes = samples.kinds;
  primeKindScenes(scenes);

  const codes = notFoundCodes();
  const answers: Answer[] = [
    { name: "연결 끊김", reply: async () => { throw new TypeError("network"); } },
    { name: "500", reply: json(500, { error: { code: "INTERNAL" } }) },
    { name: "404", reply: json(404, { error: { code: "TALK_FEATURE_CLOSED" } }) },
    ...codes.map((code) => ({ name: `404 ${code}`, reply: json(404, { error: { code } }) })),
    { name: "200 끝남", reply: json(200, { action: { status: "done" }, request: null }) },
  ];
  const noop = () => undefined;
  const draw = async (scene: (typeof scenes)[number], answer: Answer) => {
    const asked: string[] = [];
    g.fetch = async (input: unknown) => { asked.push(String(input)); return answer.reply(); };
    const host = window.document.createElement("div");
    window.document.body.appendChild(host);
    const view = createRoot(host as unknown as HTMLElement);
    await React.act(async () => { view.render(React.createElement(TalkCardView, { card: scene.card, live: scene.live !== false, hasPlan: false, onOpen: noop, onPlanReady: noop, onWork: noop, onSay: noop, onLine: noop, onApproved: noop, onKept: noop, onCall: noop } as never)); });
    await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    const html = host.innerHTML;
    await React.act(async () => view.unmount());
    host.remove();
    return { html, asked };
  };

  await rule("1) 서버 답 칸을 모두 세웠다(…_NOT_FOUND 갈래 · 장면)", () => {
    assert.ok(codes.includes("SCHEDULE_NOT_FOUND"), `카드 소스의 _NOT_FOUND 갈래(${codes.join(", ")})`);
    assert.ok(scenes.some((scene) => scene.card.kind === "schedule"), "예약 확인 장면이 있다");
    // 장면 표(data/talk/card-text.json kinds 의 'kind:…')와 장면 자료가 하나씩 맞는다 — 표에 있는 장면은 모두 이 규칙을 지난다
    const table = Object.values((JSON.parse(read("data/talk/card-text.json")) as { kinds: Record<string, unknown> }).kinds).flat().filter((name): name is string => typeof name === "string" && name.startsWith("kind:")).map((name) => name.slice(5)).sort();
    assert.deepEqual(scenes.map((scene) => scene.key).sort(), table, "장면 자료 = 장면 표의 kind:… 전부");
  });

  await rule("2) 종류 장면마다 서버가 어떤 답을 해도 같은 그림 · 비지 않음(primeKindScenes 뒤)", async () => {
    const moved: string[] = [];
    for (const scene of scenes) {
      const first = await draw(scene, answers[0]!);
      if (!first.html.trim()) moved.push(`${scene.key}: ${answers[0]!.name} 에서 비었다`);
      for (const answer of answers.slice(1)) {
        const next = await draw(scene, answer);
        if (next.html !== first.html) moved.push(`${scene.key}: '${answers[0]!.name}' 과 '${answer.name}' 그림이 다르다(${first.html.length} → ${next.html.length}자 · 물은 곳 ${next.asked.map((url) => url.split("?")[0]).join(", ") || "없음"})`);
      }
    }
    assert.deepEqual(moved, [], `서버 답에 따라 바뀐 장면 ${moved.length}개 — 장면 자료를 primeKindScenes 로 먼저 넣는다: ${moved.join(" / ")}`);
  });

  await rule("3) 장면 자료 넣기(대화 카드의 prime…)는 확인 화면만 부른다 — 진짜 대화의 카드는 늘 서버에 묻는다", () => {
    const primes = new Set<string>();
    for (const name of readdirSync(new URL("app/plan/talk/", root))) if (name.endsWith(".tsx")) for (const [, prime] of read(`app/plan/talk/${name}`).matchAll(/export (?:const|function) (prime[A-Z]\w*)\b/g)) primes.add(prime);
    assert.ok(primes.has("primeScheduleDraft") && primes.has("primeLinkPreview"), `대화 카드의 장면 자료 넣기(${[...primes].join(", ")})`);
    const callers: string[] = [];
    const walk = (dir: string) => { for (const entry of readdirSync(new URL(dir, root), { withFileTypes: true })) { const path = `${dir}${entry.name}`; if (entry.isDirectory()) walk(`${path}/`); else if (/\.(tsx?|mjs)$/.test(entry.name)) for (const [, name] of read(path).matchAll(/\b(prime[A-Z]\w*)\(/g)) if (primes.has(name) && !new RegExp(`export (?:const|function) ${name}\\b`).test(read(path))) callers.push(`${path}:${name}`); } };
    for (const dir of ["app/", "components/", "lib/"]) walk(dir);
    assert.ok(callers.length >= primes.size, `부르는 곳을 찾았다(${callers.join(", ")})`);
    const outside = callers.filter((caller) => !caller.startsWith("app/dev/talk-cards/"));
    assert.deepEqual(outside, [], `확인 화면 밖에서 부른다: ${outside.join(", ")}`);
  });

  await window.happyDOM.close();
  if (failures.length) { console.log(`\nrule-card-scenes-steady: ${failures.length}개 실패`); process.exit(1); }
  console.log("\nrule-card-scenes-steady: 확인 화면 종류 장면 규칙 3개 통과");
  process.exit(0);
}
void main();
