import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDeviceBridge, type DeviceBrowserPlugin, type DeviceOutgoing } from "../lib/agent/device/bridge";

/*
 * 규칙: 일 카드의 미리보기 자리는 보여 줄 그림이 있을 때만 그린다(빈 상자 금지).
 *   빈 자리를 잡아도 되는 것은 실시간 화면 그림이 곧 오는 진행 중 서버 브라우저 카드뿐이다.
 *   휴대폰 안 브라우저 일(where: device)에는 실시간 화면이 없다 — 마지막으로 찍은 화면이 있으면 그것을, 없으면 자리 자체를 없앤다.
 * 2026-12-07 운영 iOS 앱(375px): 휴대폰 안 브라우저로 돈 일이 손님 확인을 기다릴 때(needs_human) 대화의 일 카드(제목 · 1:05 · [열기]) 가운데가 빈 흰 상자였다.
 * 칸: 실행 길 2(서버 · 휴대폰) × 그림 2(있음 · 없음) × 카드 때 3(진행 중 · 만료 · 끝남) = 12 칸
 *     + 휴대폰 다리: 찍은 화면(빈 그림 아님)만 미리보기로 넘기고 빈 그림 · 실패한 찍기는 넘기지 않는다 + 작업 카드가 기기 일에 live=false 와 찍은 화면을 잇는다
 */
(Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) }; };
const load = Module.createRequire(import.meta.url);

const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");

const THUMB = "data:image/jpeg;base64,AAAA";
/** 다리가 넘기는 미리보기 — 그대로 그릴 수 있는 data 주소 */
const SHOT = "data:image/jpeg;base64,REAL";
const PATHS = ["server", "device"] as const;
const WHENS = ["running", "expired", "ended"] as const;
const noop = () => undefined;
const { AgentBrowserCard } = load("../components/agent-browser-card") as typeof import("../components/agent-browser-card");

/** 미리보기 자리 — 그림이든 빈 자리든 data-agent-browser-thumb 하나 */
const previewOf = (html: string) => {
  const img = html.match(/<img[^>]*data-agent-browser-thumb=""[^>]*>/);
  if (img) return { kind: "img" as const, src: img[0].match(/src="([^"]*)"/)?.[1] ?? "" };
  return html.includes("data-agent-browser-thumb") ? { kind: "empty" as const } : { kind: "none" as const };
};

function fakePlugin(shot: () => string | Promise<string>): DeviceBrowserPlugin {
  return {
    async open() { return { width: 375, height: 475 }; }, async navigate() { return { ok: true }; },
    async run() { return { result: "{\"ok\":true}" }; },
    async turn() {}, async pause() {}, async shot() { return { jpeg: await shot() }; }, async show() {}, async hide() {}, async close() {},
    addListener() { return { remove() {} }; },
  };
}
async function shotOf(bridge: ReturnType<typeof createDeviceBridge>, sent: DeviceOutgoing[], seq: number) {
  bridge.handle({ seq, op: "shot" });
  for (let i = 0; i < 50 && !sent.some((m) => "seq" in m && m.seq === seq); i++) await new Promise((ok) => setTimeout(ok, 1));
}

async function main() {
  await rule("1) 카드 12 칸(실행 길 × 그림 × 카드 때) — 그림이 있으면 그 그림, 없으면 자리 없음. 빈 자리는 진행 중 서버 카드에만", () => {
    let n = 0;
    for (const where of PATHS) for (const thumb of [true, false]) for (const when of WHENS) {
      const cell = `${where}/${thumb ? "그림" : "그림 없음"}/${when}`;
      const html = renderToStaticMarkup(createElement(AgentBrowserCard, {
        title: "장바구니 담기", line: "장바구니 버튼을 눌러 주세요", since: Date.now() - 65_000, live: where === "server", onOpen: noop,
        ...(thumb ? { thumb: THUMB } : {}), ...(when === "expired" ? { expired: true } : {}), ...(when === "ended" ? { ended: "done" } : {}),
      } as never));
      const preview = previewOf(html);
      if (thumb) assert.deepEqual(preview, { kind: "img", src: THUMB }, `${cell}: 그림이 있으면 그 그림`);
      else if (where === "server" && when === "running") assert.equal(preview.kind, "empty", `${cell}: 실시간 화면이 오는 서버 카드만 자리를 잡는다`);
      else assert.equal(preview.kind, "none", `${cell}: 보여 줄 그림이 없으면 자리 자체가 없다`);
      if (when === "running") assert.ok(html.includes("data-agent-browser-open"), `${cell}: [열기]는 그대로`);
      n++;
    }
    assert.equal(n, PATHS.length * 2 * WHENS.length, "칸 모두");
  });

  await rule("2) 휴대폰 다리 — 찍은 화면(빈 그림 아님)만 미리보기로 넘긴다 · 빈 그림 · 찍기 실패는 넘기지 않는다 · 두뇌에 가는 답은 그대로", async () => {
    const seen: string[] = [];
    let next: string | Error = "REAL";
    let blank = false;
    const sent: DeviceOutgoing[] = [];
    const bridge = createDeviceBridge(fakePlugin(() => { if (next instanceof Error) throw next; return next; }), (message) => sent.push(message), { shrink: null, blank: async () => blank, viewportWidth: () => 375, onShot: (src) => seen.push(src) });
    await shotOf(bridge, sent, 1);
    assert.deepEqual(seen, [SHOT], "찍은 화면을 넘긴다");
    assert.deepEqual((sent.find((m) => "seq" in m && m.seq === 1) as { result?: unknown }).result, { jpeg: "REAL" }, "두뇌에 가는 답은 그대로");
    blank = true; await shotOf(bridge, sent, 2);
    assert.deepEqual(seen, [SHOT], "빈 그림은 미리보기가 되지 않는다(마지막 진짜 화면이 남는다)");
    blank = false; next = new Error("boom"); await shotOf(bridge, sent, 3);
    assert.deepEqual(seen, [SHOT], "찍기 실패는 넘기지 않는다");
    next = ""; await shotOf(bridge, sent, 4);
    assert.deepEqual(seen, [SHOT], "빈 답은 넘기지 않는다");
    bridge.dispose();
  });

  await rule("3) 이어짐 — 작업 카드가 기기 일에는 live=false, 찍은 화면을 미리보기 · 기록 카드 그림(lastFrame)으로 쓴다", () => {
    const card = code(read("components/agent-run-card.tsx"));
    assert.match(card, /live=\{!deviceRun\}/, "브라우저 카드에 실시간 화면 여부를 넘긴다");
    assert.match(card, /createDeviceBridge\(plugin, [^\n]*onShot: \(src\) => \{ lastFrame\.current = src;/, "기기 다리의 찍은 화면이 lastFrame 으로");
    const browserCard = code(read("components/agent-browser-card.tsx"));
    assert.match(browserCard, /: expired \|\| !live \? null : <span/, "빈 자리는 live 이고 끝나지 않았을 때만");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\n미리보기 자리 규칙 모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
