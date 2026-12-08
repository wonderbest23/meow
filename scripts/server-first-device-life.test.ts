import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentAction, Brain, RunState } from "../lib/agent/run/types";
import { FakeWeb } from "./agent-general-fake";

/*
 * 서버 먼저 · 휴대폰 안 일의 수명 — 2026-12-08 사장님 결정 '서버 먼저'(전수조사 ① · ⑪).
 *   1) 표의 기본은 서버   어디서 돌릴지 표(lib/agent/where.ts)의 마지막 줄(나머지 모두)은 서버. 휴대폰 안으로 보내는 줄은 이름 붙은 목록(DEVICE_ROWS)뿐 —
 *                         서버 브라우저를 막은 사이트 · 휴대폰 기능이 꼭 필요한 일. 카드로 안 되는 로그인(QR · 앱 넘김)은 표가 아니라 서버 일이 만나면 phoneNext 로 넘긴다.
 *                         목록 밖 줄이 device 로 보내면 빨강(새 줄을 휴대폰으로 보내려면 목록에 이름 붙여 더한다)
 *   2) 휴대폰 기능 칸      phoneOnly 칸이 참이면 휴대폰 안(그 사이트 휴대폰 칸이 열려 있을 때) · 대화가 그 칸을 표에 넘긴다
 *   3) 수명 — 앱 닫힘      휴대폰 안 일이 앱 닫힘 · 통로 끊김으로 멈추면 까닭 한 줄 '앱이 닫혀서 멈췄어요.'(실패 종류 device_gone) — '화면을 다루다가 문제가 생겨'로 뭉개지 않는다.
 *                         서버로는 잇지 않는다(로그인 상태가 휴대폰에만 있고 하다 만 걸음을 두 번 할 수 있다) — 그래서 까닭 한 줄로 끝낸다
 *   4) 같은 오류 한 가지    기기 드라이버가 던지는 오류와 엔진이 알아보는 오류가 같은 것(lib/agent/run/device-gone.ts)
 * 실제 AI · 실제 사이트 · 작업 서버 0.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");

const SHOP = "https://shop.example/";

async function main() {
  const where = await import("../lib/agent/where");
  const { WHERE_TABLE, DEVICE_ROWS, whereToRun, allWhereInputs, phoneCanTakeOver, DEVICE_GONE } = where;

  await rule("1) 표의 기본은 서버 · 휴대폰 안으로 보내는 줄은 이름 붙은 목록뿐", () => {
    const last = WHERE_TABLE[WHERE_TABLE.length - 1];
    assert.equal(last.where, "server", `마지막 줄(나머지 모두)은 서버: ${last.id}`);
    assert.equal(Object.keys(last.when).filter((key) => key !== "job").length, 0, "마지막 줄은 일 종류 말고는 조건이 없다(기본 줄)");
    const deviceRows = WHERE_TABLE.filter((row) => row.where === "device").map((row) => row.id);
    assert.deepEqual([...deviceRows].sort(), [...DEVICE_ROWS].sort(), "device 줄 = 이름 붙은 목록");
    assert.ok(!DEVICE_ROWS.includes(last.id as never), "기본 줄은 목록에 없다");
    let device = 0;
    for (const input of allWhereInputs()) {
      const answer = whereToRun(input);
      if (answer.where !== "device") continue;
      device++;
      assert.ok((DEVICE_ROWS as readonly string[]).includes(answer.row), `목록 밖 줄이 휴대폰으로: ${answer.row}`);
      assert.ok(phoneCanTakeOver(input), `휴대폰 칸은 모두 휴대폰이 받을 수 있는 칸: ${JSON.stringify(input)}`);
      assert.ok(input.serverBlocked || input.phoneOnly, `휴대폰 칸은 서버를 막았거나 휴대폰 기능이 필요한 일뿐: ${JSON.stringify(input)}`);
    }
    assert.ok(device > 0, "휴대폰 칸이 실제로 있다");
    // 서버를 막지도 않고 휴대폰 기능도 필요 없으면 — 저장된 로그인 · 문 · 일 종류와 상관없이 서버
    for (const input of allWhereInputs()) if (!input.serverBlocked && !input.phoneOnly) assert.equal(whereToRun(input).where, "server", JSON.stringify(input));
  });

  await rule("2) 휴대폰 기능이 꼭 필요한 일 — phoneOnly 칸이 휴대폰 안으로 · 대화가 그 칸을 표에 넘긴다", () => {
    const base = { inApp: true, door: true, job: "now" as const, serverLogin: false, serverBlocked: false, siteDevice: true };
    assert.equal(whereToRun({ ...base, phoneOnly: true }).where, "device");
    assert.equal(whereToRun({ ...base, phoneOnly: true }).row, "needs-phone");
    assert.equal(whereToRun({ ...base, phoneOnly: false }).where, "server");
    assert.equal(whereToRun({ ...base, phoneOnly: true, siteDevice: false }).where, "server", "그 사이트 휴대폰 칸이 닫혀 있으면 서버");
    assert.equal(whereToRun({ ...base, phoneOnly: true, job: "scheduled" }).where, "server", "예약한 일은 앱이 닫혀 있어도 돌아야 해서 서버");
    const tools = code("lib/talk/tools.ts");
    assert.match(tools, /const whereIn = context\.deviceBrowser \? \{[^}]*phoneOnly: [^,}]+[,}]/, "대화가 표에 phoneOnly 를 넘긴다");
    assert.match(code("lib/talk/continue.ts"), /whereToRun\(\{[^}]*phoneOnly: false[^}]*\}\)/, "막힌 뒤 이어 가기도 같은 칸 모양");
  });

  const { FAIL_KINDS, failLine } = await import("../lib/agent/run/fail-kinds");
  const { DeviceGoneError } = await import("../lib/agent/run/device-gone");
  const driverMod = await import("../lib/agent/device/driver");

  await rule("3) 수명 — 앱 닫힘 · 통로 끊김의 까닭 한 줄 '앱이 닫혀서 멈췄어요.'(device_gone) · 서버로 잇지 않음을 표에 적는다", async () => {
    assert.equal(FAIL_KINDS.device_gone.reason, "앱이 닫혀서 멈췄어요.");
    assert.equal(FAIL_KINDS.device_gone.ends, true, "일을 끝내는 줄 — 두뇌에게 가지 않는다");
    assert.ok(failLine("device_gone").startsWith("앱이 닫혀서 멈췄어요."));
    assert.equal(DEVICE_GONE.then, "stop");
    assert.equal(DEVICE_GONE.fail, "device_gone");
    assert.equal(DEVICE_GONE.serverContinue, false);

    const { AgentRun } = await import("../lib/agent/run/runner") as unknown as { AgentRun: new (opts: Record<string, unknown>) => { start(): Promise<RunState>; state: RunState } };
    const brain = (actions: AgentAction[]): Brain => { let n = 0; return { wantsScreenshot: false, async next() { return actions[Math.min(n++, actions.length - 1)]; } }; };
    const page = { [SHOP]: { text: "가게 첫 화면 주문 내역", elements: [{ label: "주문 내역", kind: "link" as const, to: SHOP }] } };
    const runWith = async (breakAt: "step" | "read") => {
      const web = new FakeWeb(page);
      let reads = 0;
      const driver = new Proxy(web, { get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        if (typeof value !== "function") return value;
        if (breakAt === "step" && (key === "click" || key === "goto") && reads > 0) return async () => { throw new driverMod.DeviceGoneError(); };
        if (breakAt === "read" && key === "read" && ++reads > 1) return async () => { throw new driverMod.DeviceGoneError(); };
        if (key === "read") reads++;
        return value.bind(target);
      } });
      const run = new AgentRun({ id: `run-${breakAt}`, task: { goal: "주문 내역 확인해 줘", start: SHOP }, vault: {}, brain: brain([{ kind: "navigate", url: SHOP }, { kind: "done", summary: "끝" }]), driver, allow: ["shop.example"], stepDelayMs: 0, sleep: async () => {} });
      return run.start();
    };
    for (const at of ["step", "read"] as const) {
      const state = await runWith(at);
      assert.equal(state.status, "failed", `${at}: 상태 ${state.status}`);
      assert.ok((state.ended ?? "").startsWith("앱이 닫혀서 멈췄어요."), `${at}: 까닭 한 줄 — ${state.ended}`);
    }
  });

  await rule("4) 같은 오류 한 가지 — 기기 드라이버가 던지는 것이 엔진이 알아보는 것", () => {
    assert.ok(new driverMod.DeviceGoneError() instanceof DeviceGoneError);
    assert.match(code("lib/agent/device/driver.ts"), /import \{ DeviceGoneError \} from "\.\.\/run\/device-gone";/);
    const runner = code("lib/agent/run/runner.ts");
    assert.ok((runner.match(/error instanceof DeviceGoneError \? failLine\("device_gone"\)/g) ?? []).length >= 2, "걸음 중 · 화면 읽기 중 두 자리 모두");
  });

  console.log(failures.length ? `\n${failures.length} rule(s) failed` : "\nall rules passed");
  if (failures.length) process.exitCode = 1;
}

void main();
